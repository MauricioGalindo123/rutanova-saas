import type { Shipment, Tenant } from './api';
import { formatScheduledDate } from '../../shared/fulfillment';

export type LabelFormat = 'thermal' | 'landscape' | 'a4';
export type LabelShipment = Shipment & { publicTrackingPath?: string | null };
export interface PreparedLabels {
  tenant: Tenant;
  shipments: LabelShipment[];
  canManageTracking?: boolean;
  disclaimer: string;
}
export interface RenderedLabel {
  id: string;
  png: string;
  truncated: boolean;
}
export const LABEL_PIXELS = { width: 1181, height: 1772 } as const;
export const LABEL_DISCLAIMER = 'Etiqueta interna. No es una guía oficial del transportista.';
const pt = (millimetres: number) => (millimetres * 72) / 25.4;

export function shipmentLabelUrl(
  origin: string,
  publicTrackingPath: string | null | undefined,
): string | null {
  if (!publicTrackingPath || !/^\/seguimiento\/[a-f0-9]{64}$/.test(publicTrackingPath)) return null;
  const base = new URL(origin);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) return null;
  return new URL(publicTrackingPath, base.origin).href;
}

export function labelPdfLayout(format: LabelFormat) {
  if (format === 'thermal' || format === 'landscape') {
    const width = pt(format === 'landscape' ? 150 : 100);
    const height = pt(format === 'landscape' ? 100 : 150);
    return { width, height, slots: [{ x: 0, y: 0, width, height }] };
  }
  if (format !== 'a4') throw new Error('El formato de etiqueta no es válido.');
  return {
    width: pt(210),
    height: pt(297),
    slots: [0, 1, 2, 3].map((index) => ({
      x: pt(15 + (index % 2) * 90),
      y: pt(13.5 + (index < 2 ? 135 : 0)),
      width: pt(90),
      height: pt(135),
    })),
  };
}

function imageFromSource(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo leer la imagen de la etiqueta.'));
    image.src = source;
  });
}

/** Logos come only from RutaNova's own endpoint; session credentials accompany the request. */
async function tenantLogo(tenant: Tenant): Promise<HTMLImageElement | null> {
  if (!tenant.logoUrl) return null;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  let objectUrl: string | undefined;
  try {
    const response = await fetch('/api/logos/' + encodeURIComponent(tenant.id), {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (
      !response.ok ||
      !/^image\/(png|jpeg|webp)(?:;|$)/i.test(response.headers.get('content-type') || '')
    )
      return null;
    const blob = await response.blob();
    if (blob.size > 3 * 1024 * 1024) return null;
    objectUrl = URL.createObjectURL(blob);
    return await imageFromSource(objectUrl);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeout);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function linesFor(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? line + ' ' + word : word;
      if (ctx.measureText(candidate).width <= width) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const character of Array.from(word)) {
        if (line && ctx.measureText(line + character).width > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function labelCanvas(
  tenant: Tenant,
  shipment: Shipment,
  disclaimer: string,
  qr: HTMLImageElement | null,
  logo: HTMLImageElement | null,
  format: LabelFormat,
): { canvas: HTMLCanvasElement; truncated: boolean } {
  const canvas = document.createElement('canvas');
  const horizontal = format === 'landscape';
  canvas.width = horizontal ? LABEL_PIXELS.height : LABEL_PIXELS.width;
  canvas.height = horizontal ? LABEL_PIXELS.width : LABEL_PIXELS.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El navegador no permite generar las etiquetas.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';
  let truncated = false;
  const text = (
    value: string,
    x: number,
    y: number,
    width: number,
    size = 34,
    count = 2,
    bold = false,
    minimumSize = size,
  ) => {
    let lines: string[];
    do {
      ctx.font = `${bold ? 700 : 400} ${size}px Arial, sans-serif`;
      lines = linesFor(ctx, value, width);
      if (lines.length <= count || size <= minimumSize) break;
      size = Math.max(minimumSize, size - 2);
    } while (true);
    if (lines.length > count) {
      truncated = true;
      let last = lines[count - 1];
      while (last && ctx.measureText(last + '…').width > width)
        last = Array.from(last).slice(0, -1).join('');
      lines[count - 1] = last + '…';
    }
    lines.slice(0, count).forEach((line, index) => ctx.fillText(line, x, y + index * size * 1.15));
  };
  const padding = 65;
  const inner = canvas.width - padding * 2;
  const rule = (y: number) => ctx.fillRect(padding, y, inner, 3);
  const center = (
    value: string,
    x: number,
    y: number,
    width: number,
    size: number,
    count = 1,
    bold = false,
  ) => {
    ctx.textAlign = 'center';
    text(value, x + width / 2, y, width, size, count, bold, size - 8);
    ctx.textAlign = 'left';
  };
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 3;
  ctx.strokeRect(25, 25, canvas.width - 50, canvas.height - 50);
  if (logo) {
    const ratio = Math.min((horizontal ? 590 : 460) / logo.naturalWidth, 164 / logo.naturalHeight);
    const width = logo.naturalWidth * ratio;
    const height = logo.naturalHeight * ratio;
    ctx.drawImage(logo, (canvas.width - width) / 2, 55 + (164 - height) / 2, width, height);
    // Print business logos in monochrome while preserving transparency.
    const y = 55;
    const image = ctx.getImageData(padding, y, inner, 164);
    for (let i = 0; i < image.data.length; i += 4) {
      const gray = Math.round(
        0.2126 * image.data[i] + 0.7152 * image.data[i + 1] + 0.0722 * image.data[i + 2],
      );
      image.data[i] = image.data[i + 1] = image.data[i + 2] = gray;
    }
    ctx.putImageData(image, padding, y);
  } else {
    center(tenant.name, padding, 78, inner, 66, 2, true);
  }
  rule(254);

  const delivery = shipment.deliveryMethod === 'delivery';
  const colWidth = horizontal ? (qr ? 1025 : inner) : inner;
  const location = [
    ...new Set([shipment.district, shipment.province, shipment.department].filter(Boolean)),
  ].join(' / ');
  text(delivery ? 'DELIVERY' : shipment.carrierName, padding, 294, colWidth, 41, 1, true, 30);
  text(shipment.reference, padding, 355, colWidth, 35, 1, true, 30);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(padding + 15, 441, 6, 0, Math.PI * 2);
  ctx.moveTo(padding + 3, 461);
  ctx.quadraticCurveTo(padding + 15, 446, padding + 27, 461);
  ctx.stroke();
  text('DESTINATARIO', padding + 42, 432, colWidth - 42, 26, 1, true);
  text(shipment.recipientName, padding, 482, colWidth, 59, 2, true, 35);
  const contact = [
    shipment.phone && 'Tel. ' + shipment.phone,
    !delivery &&
      shipment.documentNumber &&
      (shipment.documentType || 'Documento') + ' ' + shipment.documentNumber,
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (contact) text(contact, padding, 625, colWidth, 35, 2, false, 31);
  ctx.fillRect(padding, 707, colWidth, 2);
  text(
    delivery ? shipment.deliveryAddress || '' : shipment.agencyName || '',
    padding,
    732,
    colWidth,
    40,
    2,
    true,
    30,
  );
  const detail = delivery
    ? shipment.deliveryReference && 'Referencia: ' + shipment.deliveryReference
    : shipment.agencyAddress;
  if (detail) text(detail, padding, 829, colWidth, 34, 2, false, 27);
  if (location) text(location, padding, detail ? 915 : 836, colWidth, 32, 2, false, 26);
  if (shipment.scheduledDate)
    text(
      (delivery ? 'Entrega: ' : 'Despacho: ') + formatScheduledDate(shipment.scheduledDate),
      padding,
      detail ? 1000 : 934,
      colWidth,
      32,
      1,
      true,
      25,
    );
  const foot = canvas.height - 124;
  if (qr) {
    const qrSize = horizontal ? 455 : 420;
    const qrX = horizontal ? canvas.width - padding - qrSize - 12 : (canvas.width - qrSize) / 2;
    const qrY = horizontal ? 404 : 1121;
    if (horizontal) ctx.fillRect(qrX - 78, 321, 3, 647);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qrX, qrY, qrSize, qrSize);
    center('Escanea para seguir tu pedido', qrX - 40, qrY + qrSize + 19, qrSize + 80, 32, 2, true);
  } else if (!horizontal) {
    center('Seguimiento público no disponible', padding, 1330, inner, 31, 1);
  }
  rule(foot);
  center('Gracias por confiar en ' + tenant.name, padding, foot + 17, inner, 34, 1, true);
  center(disclaimer || LABEL_DISCLAIMER, padding, foot + 65, inner, 23);
  return { canvas, truncated };
}

export async function renderLabelPreviews(
  prepared: PreparedLabels,
  origin: string,
  onProgress?: (completed: number) => void,
  signal?: AbortSignal,
  format: LabelFormat = 'thermal',
): Promise<RenderedLabel[]> {
  if (!prepared.shipments.length || prepared.shipments.length > 100)
    throw new Error('Selecciona entre 1 y 100 pedidos para preparar etiquetas.');
  const [{ default: QRCode }, logo] = await Promise.all([
    import('qrcode'),
    tenantLogo(prepared.tenant),
  ]);
  const result: RenderedLabel[] = [];
  for (const shipment of prepared.shipments) {
    if (signal?.aborted) throw new DOMException('Preparación cancelada', 'AbortError');
    const url = shipmentLabelUrl(origin, shipment.publicTrackingPath);
    const qr = url
      ? await imageFromSource(
          await QRCode.toDataURL([{ data: url, mode: 'byte' }], {
            errorCorrectionLevel: 'M',
            margin: 4,
            width: 455,
            color: { dark: '#000000', light: '#ffffff' },
          }),
        )
      : null;
    const { canvas, truncated } = labelCanvas(
      prepared.tenant,
      shipment,
      prepared.disclaimer,
      qr,
      logo,
      format,
    );
    result.push({ id: shipment.id, png: canvas.toDataURL('image/png'), truncated });
    canvas.width = 0;
    canvas.height = 0;
    onProgress?.(result.length);
    // Yield between labels so a large selection does not block the interface.
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }
  return result;
}

/** Embeds the same 300 dpi label artwork used by the preview and browser print. */
export async function createLabelsPdf(
  labels: RenderedLabel[],
  format: LabelFormat,
): Promise<Uint8Array> {
  if (!labels.length || labels.length > 100)
    throw new Error('No hay etiquetas válidas para descargar.');
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle('Etiquetas internas de envío');
  pdf.setCreator('RutaNova');
  pdf.setSubject(LABEL_DISCLAIMER);
  const layout = labelPdfLayout(format);
  for (let offset = 0; offset < labels.length; offset += layout.slots.length) {
    const page = pdf.addPage([layout.width, layout.height]);
    for (let slot = 0; slot < layout.slots.length && offset + slot < labels.length; slot++) {
      const image = await pdf.embedPng(labels[offset + slot].png);
      page.drawImage(image, layout.slots[slot]);
    }
  }
  return pdf.save();
}
