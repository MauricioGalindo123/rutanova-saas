import { publicAppOrigin } from '../shared/production-domains';
import { useEffect, useRef, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import {
  createLabelsPdf,
  renderLabelPreviews,
  type LabelFormat,
  type PreparedLabels,
  type RenderedLabel,
} from './lib/label-pdf';
import './labels.css';

export function LabelOutput({ prepared }: { prepared: PreparedLabels }) {
  const [format, setFormat] = useState<LabelFormat>('thermal');
  const [rendered, setRendered] = useState<RenderedLabel[]>([]);
  const [completed, setCompleted] = useState(0);
  const [rendering, setRendering] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const batch = useRef(prepared);
  batch.current = prepared;

  useEffect(() => {
    const controller = new AbortController();
    setRendered([]);
    setCompleted(0);
    setRendering(true);
    setError('');
    renderLabelPreviews(
      prepared,
      publicAppOrigin(window.location.origin),
      (count) => {
        if (!controller.signal.aborted) setCompleted(count);
      },
      controller.signal,
      format,
    )
      .then((labels) => {
        if (!controller.signal.aborted) setRendered(labels);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : 'No se pudieron preparar las etiquetas.',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setRendering(false);
      });
    return () => controller.abort();
  }, [prepared, format]);

  async function download() {
    if (rendering || !rendered.length || downloading) return;
    const currentBatch = prepared;
    setDownloading(true);
    setError('');
    try {
      const bytes = await createLabelsPdf(rendered, format);
      if (batch.current !== currentBatch) return;
      const blob = new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `etiquetas-rutanova-${format === 'thermal' ? '100x150mm' : format === 'landscape' ? '150x100mm' : 'a4'}-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo descargar el PDF.');
    } finally {
      setDownloading(false);
    }
  }

  const withoutTracking = prepared.shipments.filter(
    (shipment) => !shipment.publicTrackingPath,
  ).length;
  const perPage = format === 'a4' ? 4 : 1;
  const sheets = Array.from({ length: Math.ceil(rendered.length / perPage) }, (_, index) =>
    rendered.slice(index * perPage, (index + 1) * perPage),
  );
  return (
    <>
      <div className="rn-label-controls screen-only">
        <label>
          Formato de etiqueta
          <select
            aria-label="Formato de etiqueta"
            value={format}
            onChange={(event) => setFormat(event.target.value as LabelFormat)}
          >
            <option value="thermal">Térmico 100 × 150 mm</option>
            <option value="landscape">Térmico horizontal 150 × 100 mm</option>
            <option value="a4">A4 — 4 etiquetas</option>
          </select>
        </label>
        <button
          className="button"
          disabled={rendering || downloading || !rendered.length}
          onClick={download}
        >
          {rendering || downloading ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Download size={17} />
          )}
          {downloading ? 'Generando PDF…' : 'Descargar PDF'}
        </button>
        <button
          className="button secondary"
          disabled={rendering || !rendered.length}
          onClick={() => window.print()}
        >
          Imprimir / Guardar PDF
        </button>
        <p>
          {withoutTracking > 0
            ? `${withoutTracking} ${withoutTracking === 1 ? 'rótulo se imprimirá' : 'rótulos se imprimirán'} sin QR porque el seguimiento público no está activo.`
            : 'El QR abre el seguimiento público del pedido mientras el enlace esté activo.'}
        </p>
        {rendering && (
          <p role="status">
            Preparando etiquetas: {completed} de {prepared.shipments.length}.
          </p>
        )}
        {error && (
          <p role="alert" className="rn-label-error">
            {error}
          </p>
        )}
        {rendered.some((label) => label.truncated) && (
          <p>
            Algunos textos extensos se acortan en la etiqueta. Consulta el pedido en Tus envíos para
            ver el dato completo.
          </p>
        )}
      </div>
      <style>{`@media print { @page { size: ${format === 'a4' ? 'A4' : format === 'landscape' ? '150mm 100mm' : '100mm 150mm'}; margin: 0; } }`}</style>
      <section
        id="label-print"
        className="label-print rn-label-output"
        data-format={format}
        aria-label="Vista previa de etiquetas"
      >
        {sheets.map((sheet, index) => (
          <div className="rn-label-sheet" key={index}>
            {sheet.map((label) => {
              const shipment = prepared.shipments.find((shipment) => shipment.id === label.id)!;
              return (
                <article className="shipping-label rn-label" key={label.id}>
                  <img
                    className="rn-label-artwork"
                    decoding="async"
                    src={label.png}
                    alt={`Etiqueta ${shipment.reference} de ${prepared.tenant.name} para ${shipment.recipientName}${shipment.publicTrackingPath ? '; incluye un QR de seguimiento público' : ''}.`}
                  />
                  <dl className="rn-label-accessible">
                    <dt>Remitente</dt>
                    <dd>{prepared.tenant.name}</dd>
                    <dt>Pedido</dt>
                    <dd>{shipment.reference}</dd>
                    <dt>Destinatario</dt>
                    <dd>
                      {shipment.recipientName}. {shipment.phone}
                      {shipment.deliveryMethod !== 'delivery' &&
                        shipment.documentNumber &&
                        ` · ${shipment.documentType || 'Documento'} ${shipment.documentNumber}`}
                    </dd>
                    <dt>Destino</dt>
                    <dd>
                      {shipment.department} / {shipment.province} / {shipment.district}
                    </dd>
                    <dt>Entrega</dt>
                    <dd>
                      {shipment.deliveryMethod === 'delivery' ? 'Delivery' : shipment.carrierName}.{' '}
                      {shipment.deliveryMethod === 'delivery'
                        ? shipment.deliveryAddress
                        : shipment.agencyName}
                      .{' '}
                      {shipment.deliveryMethod === 'delivery'
                        ? shipment.deliveryReference
                        : shipment.agencyAddress}
                    </dd>
                    <dt>Fecha programada</dt>
                    <dd>{shipment.scheduledDate || 'Sin fecha programada'}</dd>
                    <dt>Aviso</dt>
                    <dd>{prepared.disclaimer}</dd>
                  </dl>
                </article>
              );
            })}
          </div>
        ))}
      </section>
    </>
  );
}
