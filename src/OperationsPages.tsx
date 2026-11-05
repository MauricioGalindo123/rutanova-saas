import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, Download, Check, CreditCard, LockKeyhole, BarChart3 } from 'lucide-react';
import {
  Badge,
  Empty,
  Field,
  Notice,
  PageTitle,
  Spinner,
  useLoad,
  useDebouncedValue,
} from './components';
import { useAuth } from './context';
import {
  api,
  json,
  statusLabels,
  formatScheduledDate,
  type Carrier,
  type Shipment,
  type Tenant,
} from './lib/api';
import { type CommercialPlan, planFeatures } from './lib/plans';
import type { ShipmentList } from './ShipmentsPage';
export function PlanGate({ feature }: { feature: string }) {
  return (
    <div className="panel plan-gate">
      <div className="empty-icon">
        <LockKeyhole size={30} />
      </div>
      <h2>{feature} para tu siguiente etapa</h2>
      <p>
        Esta función requiere un plan habilitado y los permisos correspondientes. Puedes revisar las
        capacidades disponibles en tu suscripción.
      </p>
      <Link className="button secondary" to="/app/suscripcion">
        Ver mi suscripción
      </Link>
    </div>
  );
}
export function LabelsPage() {
  const { session } = useAuth();
  const [q, setQ] = useState('');
  const search = useDebouncedValue(q);
  const [page, setPage] = useState(1);
  const canPrint =
    session!.subscription.active &&
    session!.subscription.features.includes('labels') &&
    session!.membership.permissions.includes('labels:print');
  const query = new URLSearchParams({ q: search, page: String(page), pageSize: '25' });
  const list = useLoad<ShipmentList>(canPrint && q === search ? '/api/shipments?' + query : null);
  const { data, error } = list;
  const loading = list.loading || q !== search;
  const [ids, setIds] = useState<string[]>([]);
  const [prepared, setPrepared] = useState<{
    tenant: Tenant;
    shipments: Shipment[];
    disclaimer: string;
  } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function prepare() {
    if (!ids.length || busy) return;
    setBusy(true);
    setErr('');
    try {
      setPrepared(await api('/api/labels', { method: 'POST', body: json({ ids }) }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="screen-only">
        <PageTitle
          eyebrow="LISTO PARA PREPARAR"
          title="Etiquetas internas"
          description="Busca en todo tu historial y selecciona hasta 100 registros para preparar etiquetas."
        />
        {!canPrint ? (
          <PlanGate feature="Etiquetas" />
        ) : (
          <>
            <Notice>
              Estas etiquetas no son guías oficiales de transporte. La impresión y la opción Guardar
              como PDF se realizan desde el navegador.
            </Notice>
            {err && <Notice kind="error">{err}</Notice>}
            <section className="panel">
              <div className="section-heading">
                <h2>Selecciona tus registros</h2>
                <button className="button small" onClick={prepare} disabled={!ids.length || busy}>
                  {busy ? 'Preparando…' : 'Preparar ' + ids.length + ' etiquetas'}
                </button>
              </div>
              <div className="labels-search">
                <input
                  aria-label="Buscar registros para etiquetas"
                  placeholder="Buscar por nombre, teléfono o referencia…"
                  value={q}
                  onChange={(event) => {
                    setQ(event.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <div className="labels-selection">
                <span role="status">
                  {ids.length} de 100 seleccionados. La selección se conserva al cambiar de página.
                </span>
                {!!ids.length && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setIds([]);
                      setPrepared(null);
                    }}
                  >
                    Limpiar selección
                  </button>
                )}
              </div>
              {loading ? (
                <Spinner />
              ) : error ? (
                <Notice kind="error">{error}</Notice>
              ) : data?.shipments.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th />
                        <th>Destinatario</th>
                        <th>Referencia</th>
                        <th>Transportista</th>
                        <th>Programado</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.shipments.map((shipment) => (
                        <tr key={shipment.id}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={'Etiqueta ' + shipment.reference}
                              checked={ids.includes(shipment.id)}
                              disabled={!ids.includes(shipment.id) && ids.length >= 100}
                              onChange={(event) => {
                                setIds((current) =>
                                  event.target.checked
                                    ? [...new Set([...current, shipment.id])].slice(0, 100)
                                    : current.filter((id) => id !== shipment.id),
                                );
                                setPrepared(null);
                              }}
                            />
                          </td>
                          <td>{shipment.recipientName}</td>
                          <td>{shipment.reference}</td>
                          <td>
                            {shipment.deliveryMethod === 'delivery'
                              ? 'Delivery propio'
                              : shipment.carrierName}
                          </td>
                          <td>{formatScheduledDate(shipment.scheduledDate)}</td>
                          <td>
                            <Badge status={shipment.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title={q ? 'No hay registros con esta búsqueda' : 'No hay registros disponibles'}
                  description="Busca otro nombre o referencia para encontrar pedidos anteriores."
                />
              )}
              <div className="pagination">
                <span>
                  {data ? data.total + ' registros · Página ' + data.page : 'Cargando historial…'}
                </span>
                <div>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={loading || page <= 1}
                    onClick={() => setPage((current) => current - 1)}
                    aria-label="Página anterior de etiquetas"
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={loading || !data || page * 25 >= data.total}
                    onClick={() => setPage((current) => current + 1)}
                    aria-label="Página siguiente de etiquetas"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
        {prepared && (
          <div className="label-print-toolbar">
            <Notice kind="success">
              {prepared.shipments.length} etiquetas listas para imprimir.
            </Notice>
            <button className="button" onClick={() => window.print()}>
              <Printer size={17} />
              Imprimir / Guardar PDF
            </button>
          </div>
        )}
      </div>
      {prepared && (
        <section id="label-print" className="label-print">
          {prepared.shipments.map((s) => (
            <article className="shipping-label" key={s.id}>
              <div className="label-heading">
                <strong>RutaNova</strong>
                <span>{s.reference}</span>
              </div>
              <small>REMITENTE</small>
              <h3>{prepared.tenant.name}</h3>
              <p>{prepared.tenant.senderAddress || 'Dirección del remitente no configurada'}</p>
              <p>{prepared.tenant.phone}</p>
              <hr />
              <small>DESTINATARIO</small>
              <h2>{s.recipientName}</h2>
              <p>Tel. {s.phone}</p>
              <p>
                {s.department} / {s.province} / {s.district}
              </p>
              <div className="label-carrier">
                <strong>
                  {s.deliveryMethod === 'delivery' ? 'Delivery propio' : s.carrierName}
                </strong>
                <span>
                  {s.deliveryMethod === 'delivery' ? 'Zona: ' + s.district : s.agencyName}
                </span>
              </div>
              <p>
                {s.deliveryMethod === 'delivery'
                  ? 'Entrega programada: '
                  : 'Despacho a transportista: '}
                {formatScheduledDate(s.scheduledDate)}
              </p>
              {s.deliveryAddress && <p>Dirección: {s.deliveryAddress}</p>}
              {s.deliveryReference && <p>Referencia: {s.deliveryReference}</p>}
              {s.deliveryFeeCents != null && (
                <p>Tarifa: S/ {(s.deliveryFeeCents / 100).toFixed(2)}</p>
              )}
              {s.notes && <p>Observaciones: {s.notes}</p>}
              <footer>{prepared.disclaimer}</footer>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
export function ExportsPage() {
  const { session } = useAuth();
  const catalog = useLoad<{ carriers: Carrier[] }>('/api/catalog/carriers');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function download(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setDone(false);
    const params = new URLSearchParams(
      Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>,
    );
    try {
      const r = await fetch('/api/exports/shipments.csv?' + params, { credentials: 'include' });
      if (!r.ok) {
        const b = await r.json();
        throw new Error(b.error || 'No se pudo exportar');
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rutanova-envios.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow="TUS DATOS, A MANO"
        title="Exportaciones"
        description="Descarga tus registros en CSV, compatible con hojas de cálculo."
      />
      {!session!.subscription.active ||
      !session!.subscription.features.includes('exports') ||
      !session!.membership.permissions.includes('exports:read') ? (
        <PlanGate feature="Exportaciones" />
      ) : (
        <section className="panel export-panel">
          <div className="section-heading">
            <div>
              <h2>Exportar registros</h2>
              <p>Hasta 10 000 registros por archivo.</p>
            </div>
            <Download size={24} />
          </div>
          <form className="panel-form form-stack" onSubmit={download}>
            {error && <Notice kind="error">{error}</Notice>}
            {done && (
              <Notice kind="success">
                Archivo CSV generado. Revisa las descargas de tu navegador.
              </Notice>
            )}
            <div className="form-grid">
              <Field label="Modalidad">
                <select name="deliveryMethod">
                  <option value="">Agencia y Delivery</option>
                  <option value="agency">Envío por agencia</option>
                  <option value="delivery">Delivery propio</option>
                </select>
              </Field>
              <Field label="Fecha programada desde">
                <input name="scheduledFrom" type="date" />
              </Field>
              <Field label="Fecha programada hasta">
                <input name="scheduledTo" type="date" />
              </Field>
              <Field label="Creado desde">
                <input name="from" type="date" />
              </Field>
              <Field label="Creado hasta">
                <input name="to" type="date" />
              </Field>
              <Field label="Estado">
                <select name="status">
                  <option value="">Todos los estados</option>
                  {Object.entries(statusLabels).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Transportista">
                <select name="carrierId">
                  <option value="">Todos los transportistas</option>
                  {catalog.data?.carriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Notice>
              El archivo contiene datos personales. Compártelo únicamente con personas autorizadas y
              elimínalo cuando deje de ser necesario. No es un formato de carga oficial de
              transportistas.
            </Notice>
            <button className="button" disabled={busy}>
              <Download size={17} />
              {busy ? 'Generando…' : 'Descargar CSV'}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
export function StatisticsPage() {
  const { session } = useAuth();
  const { data, error, loading } = useLoad<{ daily: { date: string; count: number }[] }>(
    session!.subscription.active &&
      session!.subscription.features.includes('statistics') &&
      session!.membership.permissions.includes('statistics:read')
      ? '/api/statistics'
      : null,
  );
  return (
    <>
      <PageTitle
        eyebrow="ENTIENDE TU MOVIMIENTO"
        title="Estadísticas"
        description="Actividad real de tus registros durante los últimos 90 días."
      />
      {!session!.subscription.active ||
      !session!.subscription.features.includes('statistics') ||
      !session!.membership.permissions.includes('statistics:read') ? (
        <PlanGate feature="Estadísticas" />
      ) : loading ? (
        <Spinner />
      ) : error ? (
        <Notice kind="error">{error}</Notice>
      ) : (
        <section className="panel">
          <div className="section-heading">
            <h2>Registros por día</h2>
            <BarChart3 size={21} />
          </div>
          {data?.daily.length ? (
            <div className="daily-chart">
              {data.daily.map((d) => (
                <div key={d.date}>
                  <span>{d.date}</span>
                  <div className="bar-track">
                    <span
                      style={{
                        width: (d.count / Math.max(...data.daily.map((v) => v.count))) * 100 + '%',
                      }}
                    />
                  </div>
                  <strong>{d.count}</strong>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="Tu actividad contará una historia"
              description="Cuando recibas registros podrás ver aquí la distribución por día."
            />
          )}
        </section>
      )}
    </>
  );
}
export function SubscriptionPage() {
  const { session } = useAuth();
  const s = session!.subscription;
  const plans = useLoad<{ plans: CommercialPlan[] }>('/api/plans');
  return (
    <>
      <PageTitle
        eyebrow="CRECE A TU RITMO"
        title="Tu suscripción"
        description="Capacidad para tu operación, con control desde el servidor."
      />
      <section className="panel subscription-current">
        <div className="stat-icon orange">
          <CreditCard size={26} />
        </div>
        <div>
          <span>PLAN ACTUAL</span>
          <h2>{s.name}</h2>
          <p>
            {s.used} de {s.monthlyLimit} registros usados este mes · S/ {s.price} al mes
            (provisional)
          </p>
          <progress value={s.used} max={s.monthlyLimit} />
        </div>
        <span className="demo-tag">Sin cobros activos</span>
      </section>
      {plans.error && <Notice kind="error">No se pudieron cargar los planes: {plans.error}</Notice>}
      {plans.loading && <Spinner />}
      <div className="plans-grid app-plans">
        {plans.data?.plans.map((p) => (
          <article className={'plan ' + (p.id === s.plan ? 'current-plan' : '')} key={p.id}>
            <h3>{p.name}</h3>
            <div className="plan-price">
              <small>S/</small>
              {p.price}
              <span>/ mes</span>
            </div>
            <ul>
              {planFeatures(p).map((f) => (
                <li key={f}>
                  <Check size={16} />
                  {f}
                </li>
              ))}
            </ul>
            <strong className="plan-state">
              {p.id === s.plan ? 'Tu plan actual' : 'Habilitación por RutaNova'}
            </strong>
          </article>
        ))}
      </div>
      <Notice>
        Los precios y capacidades comerciales son provisionales. No se procesan pagos ni se activan
        cobros. Los cambios de plan los realiza el superadministrador; el panel muestra el límite
        efectivo de tu empresa.
      </Notice>
    </>
  );
}
