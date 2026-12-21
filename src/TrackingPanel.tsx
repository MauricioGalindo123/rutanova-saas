import { publicAppOrigin } from '../shared/production-domains';
import { useEffect, useState, type FormEvent } from 'react';
import { api, json, type Shipment } from './lib/api';
import { Notice, useLoad } from './components';
import {
  trackingLabels,
  trackingStatuses,
  type TrackingConfig,
  type TrackingPrivateDTO,
  type TrackingHistoryPage,
} from '../shared/tracking';
import { buildWhatsAppUrl } from '../shared/fulfillment';
import { useAuth } from './context';
import './tracking.css';

export default function TrackingPanel({
  shipment,
  canWrite,
}: {
  shipment: Shipment;
  canWrite: boolean;
}) {
  const { session } = useAuth();
  const trackingPlan = session?.subscription.plan === 'pro' && session.subscription.active;
  const config = useLoad<TrackingConfig>(
    shipment.deliveryMethod === 'delivery' ? null : '/api/tracking/config',
  );
  const enabled = config.data?.manualEnabled || config.data?.automaticEnabled;
  const path = '/api/shipments/' + encodeURIComponent(shipment.id) + '/tracking';
  const [historyCursor, setHistoryCursor] = useState<number | undefined>();
  const state = useLoad<{ tracking: TrackingPrivateDTO | null; history: TrackingHistoryPage }>(
    enabled && trackingPlan ? path + (historyCursor ? '?cursor=' + historyCursor : '') : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [publicUrl, setPublicUrl] = useState('');
  const [guideCarrier, setGuideCarrier] = useState(shipment.carrierId);
  useEffect(() => {
    setGuideCarrier(state.data?.tracking?.carrierId || shipment.carrierId);
  }, [state.data?.tracking?.carrierId, shipment.carrierId]);
  async function mutate(suffix: string, method: string, value?: unknown) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<{ urlPath?: string }>(path + suffix, {
        method,
        ...(value === undefined ? {} : { body: json(value) }),
      });
      if (result.urlPath) {
        const url = new URL(result.urlPath, publicAppOrigin(window.location.origin));
        if (
          url.origin !== publicAppOrigin(window.location.origin) ||
          !url.pathname.startsWith('/seguimiento/')
        )
          throw Error('No se pudo preparar el enlace.');
        setPublicUrl(url.href);
      } else if (suffix === '/public-link' || suffix === '') setPublicUrl('');
      setHistoryCursor(undefined);
      state.reload();
      setMessage('Cambio guardado.');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveGuide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      fields = Object.fromEntries(new FormData(form));
    if (!fields.securityCode) delete fields.securityCode;
    if (await mutate('', 'PUT', fields)) form.reset();
  }
  if (!enabled || shipment.deliveryMethod === 'delivery') return null;
  const current = state.data?.tracking;
  const carriers = config.data!.carriers.filter((carrier) => carrier.enabled);
  const carrier = config.data!.carriers.find(
    (item) => item.id === (current?.carrierId || shipment.carrierId),
  );
  if (!trackingPlan)
    return (
      <section className="tracking-panel">
        <h3>Seguimiento oficial</h3>
        <p>Consulta la información disponible en el sitio oficial del transportista.</p>
        {carrier?.officialTrackingUrl && (
          <a
            className="button secondary"
            href={carrier.officialTrackingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Consultar sitio oficial
          </a>
        )}
      </section>
    );
  const clientWhatsApp =
    publicUrl && shipment.status === 'despachado' && /^9\d{8}$/.test(shipment.phone)
      ? buildWhatsAppUrl(
          '51',
          shipment.phone,
          `📦 ¡Tu pedido ya fue despachado!\n\n🚚 Transportista: ${carrier?.name || shipment.carrierName}\n\n🔎 Puedes consultar el estado de tu pedido aquí:\n\n${publicUrl}\n\nGracias por tu compra.`,
        )
      : '';
  return (
    <section className="tracking-panel" aria-label="Seguimiento del pedido">
      <h3>Seguimiento del envío</h3>
      <p className="muted">
        La guía se registra después del despacho. El estado del transportista es independiente de la
        preparación del pedido.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {state.error && <Notice kind="error">{state.error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {state.loading && <p role="status">Cargando seguimiento…</p>}
      {current && (
        <>
          <strong>{current.label}</strong>
          <p>
            Última actualización:{' '}
            {new Date(current.updatedAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })}
          </p>
          {current.automatic?.reconciliationPending && (
            <Notice>
              La actualización automática está detenida; su cupo permanece reservado hasta confirmar
              el cierre con el proveedor.
            </Notice>
          )}
          <ol className="tracking-history">
            {state.data?.history.items.map((item, index) => (
              <li key={`${item.occurredAt}-${index}`}>
                <strong>{item.label}</strong>
                <span>
                  {new Date(item.occurredAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })}{' '}
                  · {item.source === 'manual' ? 'Actualización del negocio' : 'Transportista'}
                </span>
              </li>
            ))}
          </ol>
          <div className="tracking-actions">
            {historyCursor && (
              <button
                className="button secondary"
                disabled={state.loading}
                onClick={() => setHistoryCursor(undefined)}
              >
                Ver últimos movimientos
              </button>
            )}
            {state.data?.history.nextCursor !== null &&
              state.data?.history.nextCursor !== undefined && (
                <button
                  className="button secondary"
                  disabled={state.loading}
                  onClick={() => setHistoryCursor(state.data!.history.nextCursor!)}
                >
                  Ver movimientos anteriores
                </button>
              )}
          </div>
        </>
      )}
      {canWrite && config.data!.manualEnabled && (
        <form onSubmit={saveGuide} className="tracking-form" key={current?.id || 'new-guide'}>
          <label>
            Transportista
            <select
              name="carrierId"
              value={guideCarrier}
              onChange={(event) => setGuideCarrier(event.target.value)}
              required
              disabled={busy}
            >
              {carriers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Número de guía
            <input
              name="trackingNumber"
              defaultValue={current?.trackingNumber || ''}
              maxLength={100}
              autoComplete="off"
              required
              disabled={busy}
            />
          </label>
          {guideCarrier === 'shalom' && (
            <>
              <label>
                Código adicional de Shalom
                <input
                  name="securityCode"
                  type="password"
                  autoComplete="off"
                  maxLength={100}
                  required
                  disabled={busy}
                />
              </label>
              <small>No se guarda ni se incluye en el enlace público.</small>
            </>
          )}
          <button className="button secondary" disabled={busy || !carriers.length}>
            {busy ? 'Guardando…' : current ? 'Corregir guía' : 'Guardar guía'}
          </button>
        </form>
      )}
      {canWrite && current && config.data!.manualEnabled && (
        <form
          className="tracking-form"
          onSubmit={(event) => {
            event.preventDefault();
            void mutate('/manual', 'POST', Object.fromEntries(new FormData(event.currentTarget)));
          }}
        >
          <label>
            Estado informado por el negocio
            <select name="status" defaultValue="unknown" disabled={busy}>
              {trackingStatuses.map((status) => (
                <option value={status} key={status}>
                  {trackingLabels[status]}
                </option>
              ))}
            </select>
          </label>
          <button className="button secondary" disabled={busy}>
            Guardar actualización manual
          </button>
        </form>
      )}
      {current && carrier?.officialTrackingUrl && (
        <a
          className="button secondary"
          href={carrier.officialTrackingUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Consultar sitio oficial
        </a>
      )}
      {canWrite && current && config.data!.manualEnabled && config.data!.providerEnabled && (
        <form
          className="tracking-form"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = Object.fromEntries(new FormData(event.currentTarget));
            if (!fields.securityCode) delete fields.securityCode;
            void mutate('/refresh', 'POST', fields);
          }}
        >
          {current.requiresCode && (
            <label>
              Código adicional de Shalom
              <input
                name="securityCode"
                type="password"
                autoComplete="off"
                required
                maxLength={100}
                disabled={busy}
              />
            </label>
          )}
          <button className="button secondary" disabled={busy || !config.data!.liveReady}>
            Consultar estado del transportista
          </button>
        </form>
      )}
      {canWrite && current && config.data!.publicEnabled && (
        <div className="tracking-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => {
              if (
                !current.hasPublicLink ||
                window.confirm('¿Revocar el enlace anterior y generar uno nuevo?')
              )
                void mutate('/public-link', 'POST');
            }}
          >
            {current.hasPublicLink ? 'Regenerar enlace' : 'Crear enlace para el cliente'}
          </button>
          {current.hasPublicLink && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                if (window.confirm('¿Revocar el enlace de seguimiento?'))
                  void mutate('/public-link', 'DELETE');
              }}
            >
              Revocar enlace
            </button>
          )}
          {publicUrl && (
            <>
              <label>
                Enlace de seguimiento
                <input readOnly value={publicUrl} aria-label="Enlace de seguimiento" />
              </label>
              <button
                className="button secondary"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(publicUrl)
                    .then(() => setMessage('Enlace copiado.'))
                    .catch(() => setError('Selecciona y copia el enlace manualmente.'));
                }}
              >
                Copiar enlace
              </button>
            </>
          )}
          {publicUrl && shipment.status !== 'despachado' && (
            <p className="muted">
              El mensaje de despacho estará disponible cuando marques el pedido como Despachado.
            </p>
          )}
          {clientWhatsApp && (
            <a className="button" href={clientWhatsApp} target="_blank" rel="noopener noreferrer">
              Compartir seguimiento por WhatsApp
            </a>
          )}
        </div>
      )}
      {canWrite && current && config.data!.automaticEnabled && (
        <div className="tracking-actions">
          {!config.data!.liveReady && (
            <Notice>
              La actualización automática todavía no está habilitada. Puedes consultar la
              información guardada y el sitio oficial.
            </Notice>
          )}
          <form
            className="tracking-form"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = Object.fromEntries(new FormData(event.currentTarget));
              void mutate('/automatic', 'POST', fields);
            }}
          >
            {current.requiresCode && (
              <label>
                Código adicional de Shalom
                <input
                  name="securityCode"
                  type="password"
                  autoComplete="off"
                  required
                  maxLength={100}
                  disabled={busy}
                />
              </label>
            )}
            <button className="button secondary" disabled={busy || !config.data!.liveReady}>
              Activar actualización automática
            </button>
          </form>
          {current.automatic && (
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    '¿Detener las actualizaciones? El cupo no se libera hasta confirmar el cierre con el proveedor.',
                  )
                )
                  void mutate('/automatic', 'DELETE');
              }}
            >
              Detener actualización
            </button>
          )}
        </div>
      )}
    </section>
  );
}
