import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Logo, Notice, Spinner, useLoad } from './components';
import { api } from './lib/api';
import type { TrackingHistoryItem, TrackingPublicDTO } from '../shared/tracking';
import './tracking.css';

export default function PublicTrackingPage() {
  const { token = '' } = useParams();
  const path = '/api/public/tracking/' + encodeURIComponent(token);
  const result = useLoad<TrackingPublicDTO>(/^[A-Za-z0-9_-]{40,100}$/.test(token) ? path : null);
  const [older, setOlder] = useState<TrackingHistoryItem[]>([]);
  const [cursor, setCursor] = useState<number | null | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pagination = useRef<AbortController | null>(null);
  useEffect(() => {
    document.title = 'Seguimiento de tu pedido · RutaNova';
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex,nofollow,noarchive';
    document.head.append(robots);
    const referrer = document.createElement('meta');
    referrer.name = 'referrer';
    referrer.content = 'no-referrer';
    document.head.append(referrer);
    return () => {
      robots.remove();
      referrer.remove();
    };
  }, []);
  useEffect(() => {
    setOlder([]);
    setCursor(undefined);
    setBusy(false);
    setError('');
    return () => pagination.current?.abort();
  }, [token]);
  const data = result.data;
  const next = cursor === undefined ? data?.history.nextCursor : cursor;
  async function loadOlder() {
    if (next === null || next === undefined) return;
    setBusy(true);
    setError('');
    const controller = new AbortController();
    pagination.current = controller;
    try {
      const page = await api<TrackingPublicDTO>(path + '?cursor=' + encodeURIComponent(next), {
        credentials: 'omit',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setOlder((items) => [...items, ...page.history.items]);
      setCursor(page.history.nextCursor);
    } catch {
      if (!controller.signal.aborted)
        setError('No pudimos cargar más movimientos. Inténtalo nuevamente.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <main className="tracking-public">
      <header>
        <Logo compact />
        <span>Seguimiento de tu pedido</span>
      </header>
      {result.loading ? (
        <Spinner />
      ) : !data ? (
        <section className="panel">
          <h1>Seguimiento no disponible</h1>
          <p>Este enlace no está activo. Solicita un enlace nuevo al negocio.</p>
        </section>
      ) : (
        <>
          <section className="panel tracking-business">
            {data.business.logoUrl && (
              <img
                src={data.business.logoUrl}
                alt={`Logo de ${data.business.name}`}
                width="72"
                height="72"
              />
            )}
            <p>{data.business.name}</p>
            <h1>Pedido {data.shipmentReference}</h1>
            <p>
              {
                (
                  {
                    shalom: 'Shalom',
                    marvisur: 'Expreso Marvisur',
                    olva: 'Olva Courier',
                    delivery: 'Delivery',
                  } as const
                )[data.carrierId ?? 'delivery']
              }
            </p>
            <div className="tracking-status">
              <h2>{data.label}</h2>
              <p>
                {data.delivered
                  ? 'Entrega registrada.'
                  : data.terminal
                    ? 'El seguimiento terminó.'
                    : 'Información guardada; puede haber novedades posteriores.'}
              </p>
            </div>
            <p className="muted">
              Última actualización:{' '}
              {new Date(data.updatedAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })}
            </p>
            {data.internalOnly ? (
              <p className="muted">Estado informado por el negocio.</p>
            ) : (
              !data.automaticUpdatesAvailable && (
                <Notice>
                  La actualización automática no está disponible. Mostramos la última información
                  guardada.
                </Notice>
              )
            )}
            <div className="tracking-actions">
              {data.business.contactUrl && (
                <a
                  className="button"
                  href={data.business.contactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Contactar al negocio
                </a>
              )}
              {data.officialTrackingUrl && (
                <a
                  className="button secondary"
                  href={data.officialTrackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Seguimiento oficial
                </a>
              )}
            </div>
          </section>
          {!data.internalOnly && (
            <section className="panel">
              <h2>Movimientos</h2>
              <ol className="tracking-history">
                {[...data.history.items, ...older].map((item, index) => (
                  <li key={`${item.occurredAt}-${index}`}>
                    <strong>{item.label}</strong>
                    <span>
                      {new Date(item.occurredAt).toLocaleString('es-PE', {
                        timeZone: 'America/Lima',
                      })}
                    </span>
                    <small>
                      {item.source === 'manual'
                        ? 'Actualización del negocio'
                        : 'Información del transportista'}
                    </small>
                  </li>
                ))}
              </ol>
              {!data.history.items.length && <p>Aún no hay movimientos confirmados.</p>}
              {error && <Notice kind="error">{error}</Notice>}
              {next !== null && next !== undefined && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void loadOlder()}
                >
                  {busy ? 'Cargando…' : 'Ver movimientos anteriores'}
                </button>
              )}
            </section>
          )}
          <footer>
            <Logo compact />
            <p>
              RutaNova · Información logística de Tracking Perú cuando corresponde.{' '}
              <a href="/legal/privacidad">Privacidad y datos</a>
            </p>
          </footer>
        </>
      )}
    </main>
  );
}
