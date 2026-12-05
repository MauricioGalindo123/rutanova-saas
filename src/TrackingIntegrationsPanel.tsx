import { useState, type FormEvent } from 'react';
import { Notice, Spinner, useLoad } from './components';
import { api, json } from './lib/api';
import LogisticsCatalogPanel from './LogisticsCatalogPanel';
import type { TrackingConfig, TrackingLimits } from '../shared/tracking';
import './tracking.css';

interface Monitor {
  config: TrackingConfig & { version: number };
  keyConfigured: boolean;
  webhookSecretConfigured: boolean;
  budget: { maxRequests: number; usedRequests: number; balanceCheckedAt: number | null };
  active: { globalActive: number; shalomActive: number; reconciliationPending: number };
  usage: { monthlyRequests: number };
  carrierCounts: { carrierId: string; active: number }[];
  activeByTenant: { tenantId: string; active: number; shalomActive: number }[];
  alerts: { metric: string; threshold: number; createdAt: string }[];
  events: { eventType: string; receivedAt: string }[];
  errors: { state: string; count: number }[];
}
const limitLabels: Record<keyof TrackingLimits, string> = {
  monthlyRequests: 'Consultas mensuales globales',
  requestsPerMinute: 'Solicitudes por minuto',
  globalActive: 'Seguimientos activos globales',
  shalomActive: 'Activos de Shalom globales',
  tenantProActive: 'Activos por empresa Pro',
  tenantProShalomActive: 'Shalom por empresa Pro',
  tenantMonthlyActivations: 'Activaciones mensuales por empresa Pro',
};
export default function TrackingIntegrationsPanel() {
  const monitor = useLoad<Monitor>('/api/admin/tracking');
  const [error, setError] = useState(''),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSaved(false);
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const limits = Object.fromEntries(
      Object.keys(limitLabels).map((key) => [key, Number(fields[key])]),
    );
    try {
      await api('/api/admin/tracking/settings', {
        method: 'PATCH',
        body: json({ version: monitor.data!.config.version, limits }),
      });
      setSaved(true);
      monitor.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (monitor.loading) return <Spinner />;
  if (!monitor.data || monitor.error)
    return <Notice kind="error">{monitor.error || 'No se pudo consultar la integración.'}</Notice>;
  const data = monitor.data;
  return (
    <section className="panel">
      <h2>Integraciones y seguimiento</h2>
      <p>
        {data.config.providerEnabled
          ? 'Proveedor habilitado por configuración'
          : 'Proveedor desactivado'}{' '}
        ·{' '}
        {data.config.liveReady
          ? 'Controles de habilitación configurados; requiere prueba real'
          : 'Conexión real pendiente de autorización y comprobaciones'}
      </p>
      <dl className="tracking-metrics">
        <div>
          <dt>API key</dt>
          <dd>{data.keyConfigured ? 'Configurada; valor oculto' : 'No configurada'}</dd>
        </div>
        <div>
          <dt>Firma de webhooks</dt>
          <dd>{data.webhookSecretConfigured ? 'Secreto configurado' : 'Pendiente'}</dd>
        </div>
        <div>
          <dt>Reserva local disponible</dt>
          <dd>
            {data.budget.balanceCheckedAt === null
              ? 'Sin reserva aprobada'
              : `${Math.max(0, data.budget.maxRequests - data.budget.usedRequests)} consultas; requiere aprobación vigente`}
          </dd>
        </div>
        <div>
          <dt>Solicitudes reservadas del mes</dt>
          <dd>
            {data.usage.monthlyRequests} / {data.config.limits.monthlyRequests}
          </dd>
        </div>
        <div>
          <dt>Seguimientos activos</dt>
          <dd>
            {data.active.globalActive} / {data.config.limits.globalActive}
          </dd>
        </div>
        <div>
          <dt>Activos Shalom</dt>
          <dd>
            {data.active.shalomActive} / {data.config.limits.shalomActive}
          </dd>
        </div>
        <div>
          <dt>Pendientes de reconciliación</dt>
          <dd>{data.active.reconciliationPending}</dd>
        </div>
      </dl>
      <p className="muted">
        El presupuesto autorizado vigente es distinto de los límites propuestos. Las visitas de
        compradores no llaman al proveedor. Aquí no se amplía el presupuesto anterior ni se contrata
        un plan.
      </p>
      <ul>
        {data.config.carriers.map((carrier) => (
          <li key={carrier.id}>
            {carrier.name}: {carrier.enabled ? 'Preparado' : 'Desactivado'} ·{' '}
            {carrier.certified ? 'Prueba real registrada' : 'Verificación real pendiente'} ·{' '}
            {data.carrierCounts.find((item) => item.carrierId === carrier.id)?.active || 0} activos
          </li>
        ))}
      </ul>
      <details>
        <summary>Cupos por empresa</summary>
        <ul>
          {data.activeByTenant.map((item) => (
            <li key={item.tenantId}>
              {item.tenantId}: {item.active} activos, {item.shalomActive} Shalom
            </li>
          ))}
        </ul>
        {!data.activeByTenant.length && <p>No hay seguimientos activos.</p>}
      </details>
      <details open={limitsOpen} onToggle={(event) => setLimitsOpen(event.currentTarget.open)}>
        <summary>Límites internos</summary>
        <p>
          Reducir límites no cancela seguimientos existentes. Aumentarlos requiere una aprobación
          independiente y la comprobación del plan; este formulario no concede esa autorización.
        </p>
        {error && <Notice kind="error">{error}</Notice>}
        {saved && <Notice kind="success">Límites guardados y auditados.</Notice>}
        <form className="tracking-form" onSubmit={save} key={data.config.version}>
          {(Object.keys(limitLabels) as (keyof TrackingLimits)[]).map((key) => (
            <label key={key}>
              {limitLabels[key]}
              <input
                type="number"
                name={key}
                min="1"
                step="1"
                inputMode="numeric"
                defaultValue={data.config.limits[key]}
                required
                disabled={busy}
              />
            </label>
          ))}
          <button className="button secondary" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar límites'}
          </button>
        </form>
      </details>
      <details>
        <summary>Alertas y eventos recientes</summary>
        {data.alerts.map((alert, index) => (
          <p key={'a' + index}>
            Alerta {alert.threshold} % · {alert.metric} · {alert.createdAt}
          </p>
        ))}
        {data.events.map((event, index) => (
          <p key={'e' + index}>
            {event.eventType} · {event.receivedAt}
          </p>
        ))}
        {data.errors.map((item, index) => (
          <p key={'r' + index}>
            {item.state}: {item.count}
          </p>
        ))}
        {!data.alerts.length && !data.events.length && !data.errors.length && (
          <p>Sin eventos registrados.</p>
        )}
      </details>
      <h3>Catálogo de agencias</h3>
      <p className="muted">
        La sincronización manual reutiliza el módulo existente y exige autorización documental y de
        presupuesto. No mezcla el Excel histórico.
      </p>
      <LogisticsCatalogPanel
        syncCarriers={data.config.carriers
          .filter((carrier) => carrier.enabled)
          .map((carrier) => carrier.id)}
      />
    </section>
  );
}
