import CsvCatalogImportPanel from './CsvCatalogImportPanel';
import { useEffect, useRef, useState } from 'react';
import { api, json } from './lib/api';
import { Notice, useLoad } from './components';
import { carrierDisplayName } from '../shared/carriers';
interface CatalogState {
  configured: boolean;
  keyConfigured: boolean;
  cacheApproved: boolean;
  syncAuthorization?: {
    ready: boolean;
    minimumIntervalHours: number | null;
    maximumControlledRequests: number;
    balanceCheckedAt: string | null;
  };
  counts: { carrierId: string; active: number; syncedAt: string | null }[];
  runs: {
    id: string;
    carrierId: string;
    status: string;
    received: number;
    expectedTotal: number | null;
    errorCode: string | null;
    completedAt?: string | null;
  }[];
}
interface Step {
  runId: string;
  status: string;
  received: number;
  total: number | null;
  errorCode: string | null;
  nextAttemptAt: string | null;
}
export default function LogisticsCatalogPanel({
  syncCarriers = ['shalom', 'marvisur'],
}: {
  syncCarriers?: string[];
}) {
  const catalog = useLoad<CatalogState>('/api/admin/logistics');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const active = useRef(true);
  const stop = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      stop.current = true;
    };
  }, []);
  async function sync(carrier: string) {
    setBusy(true);
    setError('');
    setMessage('Preparando sincronización de ' + carrier + '…');
    stop.current = false;
    try {
      const run = await api<{ runId: string }>('/api/admin/logistics/sync', {
        method: 'POST',
        body: json({ carrier, confirm: true }),
      });
      for (let step = 0; step < 250 && active.current && !stop.current; step++) {
        const result = await api<Step>(
          '/api/admin/logistics/sync/' + encodeURIComponent(run.runId) + '/advance',
          { method: 'POST' },
        );
        if (!active.current) return;
        setMessage(
          carrier +
            ': ' +
            result.received +
            ' / ' +
            (result.total ?? 'por determinar') +
            ' registros recibidos.',
        );
        if (result.status === 'completed') {
          setMessage('Catálogo de ' + carrier + ' sincronizado.');
          break;
        }
        if (result.status === 'failed')
          throw new Error(
            'La actualización se detuvo: ' +
              (result.errorCode || 'error del proveedor') +
              '. Se conserva el catálogo anterior.',
          );
        const wait = Math.max(2300, Date.parse(result.nextAttemptAt || '') - Date.now());
        if (wait > 60000) {
          setMessage(
            'El proveedor solicita esperar. Puedes continuar más tarde; el catálogo anterior se conserva.',
          );
          break;
        }
        await new Promise((resolve) =>
          window.setTimeout(resolve, Number.isFinite(wait) ? wait : 2300),
        );
      }
    } catch (error) {
      if (active.current) setError((error as Error).message);
    } finally {
      if (active.current) {
        setBusy(false);
        catalog.reload();
      }
    }
  }
  return (
    <>
      <CsvCatalogImportPanel />
      <div className="section-card">
        <h3>Sincronización de agencias</h3>
        <p>
          Tracking Perú es un proveedor independiente. Solo se publica una actualización cuando se
          reciben y validan todas sus páginas. No crea guías ni contrata transporte.
        </p>
        <p className="footnote">
          El catálogo es una copia sincronizada; no confirma la disponibilidad actual de cada
          oficina.
        </p>
        {catalog.error && <Notice kind="error">{catalog.error}</Notice>}
        {catalog.data && !catalog.data.configured && (
          <Notice>
            Integración preparada, sin activar. Faltan{' '}
            {!catalog.data.keyConfigured ? 'la clave privada del proveedor' : ''}
            {!catalog.data.keyConfigured && !catalog.data.cacheApproved ? ' y ' : ''}
            {!catalog.data.cacheApproved
              ? 'la autorización documentada de almacenamiento y uso del catálogo'
              : ''}
            {catalog.data.syncAuthorization?.ready === false
              ? ' · permiso de consulta y presupuesto actualizado (máximo 50 solicitudes de prueba)'
              : ''}
            . El operador debe completar estos requisitos de forma segura.
          </Notice>
        )}
        {syncCarriers.map((carrier) => {
          const latest = catalog.data?.runs.find((run) => run.carrierId === carrier);
          return latest?.status === 'failed' ? (
            <Notice kind="error" key={carrier}>
              La última actualización de {carrier} falló. No se publicaron cambios parciales; revisa
              el permiso, la cuota y el estado del proveedor antes de reintentar.
            </Notice>
          ) : null;
        })}
        <div className="button-row">
          {syncCarriers.map((carrier) => (
            <button
              type="button"
              className="button secondary small"
              key={carrier}
              disabled={busy || !catalog.data?.configured}
              onClick={() => sync(carrier)}
            >
              Sincronizar {carrierDisplayName(carrier)}
            </button>
          ))}
          {busy && (
            <button
              type="button"
              className="text-link"
              onClick={() => {
                stop.current = true;
                setMessage('Sincronización pausada. Puedes continuar con el mismo botón.');
              }}
            >
              Pausar al terminar esta página
            </button>
          )}
        </div>
        {message && <Notice>{message}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        {catalog.data?.counts.map((row) => (
          <p key={row.carrierId}>
            {row.carrierId}: {row.active} destinos habilitados en el catálogo ·{' '}
            {row.syncedAt
              ? new Date(row.syncedAt).toLocaleString('es-PE', { timeZone: 'America/Lima' })
              : 'Sin sincronización verificada'}
          </p>
        ))}
        {catalog.data?.runs.slice(0, 3).map((run) => (
          <small className="cell-sub" key={run.id}>
            {run.carrierId}: {run.status} · {run.received}/{run.expectedTotal ?? '—'}
            {run.errorCode ? ' · ' + run.errorCode : ''}
          </small>
        ))}
      </div>
    </>
  );
}
