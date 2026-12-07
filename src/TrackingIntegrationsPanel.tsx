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
  pilotOverrides?: {
    tenantId: string;
    businessName: string;
    version: number;
    maxActive: number;
    maxShalom: number;
    monthlyActivations: number;
    active: number;
    expiresAt: string;
  }[];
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
  const [pilotOpen, setPilotOpen] = useState(false);
  const [pilotBusy, setPilotBusy] = useState(false),
    [pilotMessage, setPilotMessage] = useState(''),
    [pilotError, setPilotError] = useState('');
  async function savePilot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPilotBusy(true);
    setPilotMessage('');
    setPilotError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(
        '/api/admin/tracking/tenants/' +
          encodeURIComponent(String(values.tenantId).trim()) +
          '/limits',
        {
          method: 'PATCH',
          body: json({
            version: Number(values.version),
            maxActive: Number(values.maxActive),
            maxShalom: Number(values.maxShalom),
            monthlyActivations: Number(values.monthlyActivations),
            active: values.active === 'true',
            reason: values.reason,
          }),
        },
      );
      setPilotMessage('Excepción guardada y auditada. Vence con el piloto.');
      monitor.reload();
    } catch (e) {
      setPilotError((e as Error).message);
    } finally {
      setPilotBusy(false);
    }
  }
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
        compradores no llaman al proveedor. El historial del presupuesto de pruebas se conserva;
        únicamente los rastreos directos exitosos consumen el cupo mensual del proveedor. Los
        resultados inciertos mantienen una reserva local. Este panel no contrata servicios.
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
      <details open={pilotOpen} onToggle={(event) => setPilotOpen(event.currentTarget.open)}>
        <summary>Excepciones para pilotos Pro</summary>
        <p>
          Solo para pilotos vigentes. La excepción vence con el piloto y conserva los topes
          globales; no cancela seguimientos ya activos.
        </p>
        {(data.pilotOverrides || []).map((item) => (
          <p key={item.tenantId}>
            {item.businessName} · {item.tenantId} · versión {item.version} · {item.maxActive}{' '}
            activos ({item.maxShalom} Shalom), {item.monthlyActivations} altas al mes ·{' '}
            {item.active ? 'habilitada' : 'desactivada'} hasta {item.expiresAt}
          </p>
        ))}
        {pilotError && <Notice kind="error">{pilotError}</Notice>}
        {pilotMessage && <Notice kind="success">{pilotMessage}</Notice>}
        <form className="tracking-form" onSubmit={savePilot}>
          <label>
            ID de empresa
            <input name="tenantId" required maxLength={160} disabled={pilotBusy} />
          </label>
          <label>
            Versión actual (0 para crear)
            <input
              name="version"
              type="number"
              min="0"
              step="1"
              defaultValue={0}
              required
              disabled={pilotBusy}
            />
          </label>
          <label>
            Activos del piloto
            <input
              name="maxActive"
              type="number"
              min="1"
              max={data.config.limits.globalActive}
              defaultValue={data.config.limits.tenantProActive}
              required
              disabled={pilotBusy}
            />
          </label>
          <label>
            Activos Shalom del piloto
            <input
              name="maxShalom"
              type="number"
              min="1"
              max={data.config.limits.shalomActive}
              defaultValue={data.config.limits.tenantProShalomActive}
              required
              disabled={pilotBusy}
            />
          </label>
          <label>
            Altas mensuales del piloto
            <input
              name="monthlyActivations"
              type="number"
              min="1"
              max="200"
              defaultValue={data.config.limits.tenantMonthlyActivations}
              required
              disabled={pilotBusy}
            />
          </label>
          <label>
            Estado
            <select name="active" defaultValue="true" disabled={pilotBusy}>
              <option value="true">Habilitada</option>
              <option value="false">Desactivada</option>
            </select>
          </label>
          <label>
            Motivo (sin datos personales)
            <input name="reason" minLength={10} maxLength={300} required disabled={pilotBusy} />
          </label>
          <button className="button secondary" disabled={pilotBusy}>
            {pilotBusy ? 'Guardando…' : 'Guardar excepción del piloto'}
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
