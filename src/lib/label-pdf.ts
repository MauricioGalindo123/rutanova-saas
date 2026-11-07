import type { Shipment, Tenant } from './api';
import { formatScheduledDate } from '../../shared/fulfillment';

export type LabelFormat = 'thermal' | 'a4';
export interface PreparedLabels {
  tenant: Tenant;
  shipments: Shipment[];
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

/** A QR is an authenticated application link, never a public tracking token. */
export function shipmentLabelUrl(origin: string, shipmentId: string): string {
  const base = new URL(origin);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password)
    throw new Error('El origen de la etiqueta no es válido.');
  if (!shipmentId || shipmentId.length > 200 || /[\u0000-\u001f\u007f]/.test(shipmentId))
    throw new Error('El identificador del pedido no es válido.');
  const result = new URL('/app/envios', base.origin);
  result.searchParams.set('pedido', shipmentId);
  return result.href;
}

export function labelPdfLayout(format: LabelFormat) {
  if (format === 'thermal')
    return {
      width: pt(100),
      height: pt(150),
      slots: [{ x: 0, y: 0, width: pt(100), height: pt(150) }],
    };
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
  qr: HTMLImageElement,
  logo: HTMLImageElement | null,
): { canvas: HTMLCanvasElement; truncated: boolean } {
  const canvas = document.createElement('canvas');
  canvas.width = LABEL_PIXELS.width;
  canvas.height = LABEL_PIXELS.height;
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
  const rule = (y: number) => {
    ctx.fillRect(48, y, 1085, 3);
  };
  text(tenant.name, 48, 43, logo ? 810 : 1085, 58, 2, true, 42);
  if (logo) {
    const ratio = Math.min(210 / logo.naturalWidth, 145 / logo.naturalHeight);
    ctx.drawImage(
      logo,
      1125 - logo.naturalWidth * ratio,
      43,
      logo.naturalWidth * ratio,
      logo.naturalHeight * ratio,
    );
  }
  text('REMITENTE', 48, 181, 1085, 23, 1, true);
  text(
    tenant.senderAddress || 'Dirección del remitente no configurada',
    48,
    215,
    1085,
    32,
    2,
    false,
    27,
  );
  text('Tel. ' + tenant.phone, 48, 291, 1085, 31, 1);
  rule(338);
  text(shipment.reference, 48, 365, 1085, 44, 1, true, 30);
  text('DESTINATARIO', 48, 430, 1085, 24, 1, true);
  text(shipment.recipientName, 48, 475, 1085, 57, 3, true, 37);
  text('Tel. ' + shipment.phone, 48, 675, 1085, 39, 1, true, 30);
  text(
    [shipment.department, shipment.province, shipment.district].filter(Boolean).join(' / '),
    48,
    739,
    1085,
    36,
    3,
    false,
    30,
  );
  rule(868);
  const delivery = shipment.deliveryMethod === 'delivery';
  text(delivery ? 'DELIVERY PROPIO' : shipment.carrierName, 48, 891, 1085, 40, 1, true, 30);
  text(
    delivery ? shipment.deliveryAddress || 'Dirección pendiente' : shipment.agencyName,
    48,
    956,
    1085,
    37,
    3,
    true,
    29,
  );
  const detail = delivery
    ? shipment.deliveryReference
      ? 'Referencia: ' + shipment.deliveryReference
      : ''
    : shipment.agencyAddress || '';
  if (detail) text(detail, 48, 1090, 1085, 31, 2, false, 25);
  text(delivery ? 'FECHA DE ENTREGA' : 'FECHA DE DESPACHO', 48, 1181, 1085, 24, 1, true);
  text(formatScheduledDate(shipment.scheduledDate), 48, 1220, 1085, 36, 1, true, 27);
  if (shipment.notes) text('Observaciones: ' + shipment.notes, 48, 1285, 1085, 30, 3, false, 25);
  rule(1400);
  ctx.drawImage(qr, 48, 1420, 300, 300);
  text('PEDIDO EN RUTANOVA', 390, 1455, 735, 30, 1, true);
  text(
    'Escanea para abrir el pedido. Requiere acceso autorizado al negocio.',
    390,
    1512,
    735,
    29,
    3,
  );
  text(disclaimer || LABEL_DISCLAIMER, 390, 1637, 735, 25, 3, false, 22);
  text(LABEL_DISCLAIMER, 48, 1734, 1085, 22, 1, false, 18);
  return { canvas, truncated };
}

export async function renderLabelPreviews(
  prepared: PreparedLabels,
  origin: string,
  onProgress?: (completed: number) => void,
  signal?: AbortSignal,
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
    const qrSource = await QRCode.toDataURL(shipmentLabelUrl(origin, shipment.id), {
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 300,
      color: { dark: '#000000', light: '#ffffff' },
    });
    const qr = await imageFromSource(qrSource);
    const { canvas, truncated } = labelCanvas(
      prepared.tenant,
      shipment,
      prepared.disclaimer,
      qr,
      logo,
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
