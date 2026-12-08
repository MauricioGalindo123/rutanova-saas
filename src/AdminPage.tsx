import LogisticsCatalogPanel from './LogisticsCatalogPanel';
import TrackingIntegrationsPanel from './TrackingIntegrationsPanel';
import ManualSubscriptionsAdminPanel from './ManualSubscriptionsAdminPanel';
import { useState, type FormEvent } from 'react';
import { Save, Plus, Upload } from 'lucide-react';
import { Field, Modal, Notice, PageTitle, Spinner, useLoad, useDebouncedValue } from './components';
import { api, json, type Carrier, type Agency, formatDate } from './lib/api';
import { useAuth } from './context';
import BillingCyclePicker from './BillingCyclePicker';
import { type BillingCycle } from '../shared/plan-pricing';
import { subscriptionPlanName } from './lib/subscription-display';
interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  active: number;
  plan: string;
  used: number;
  monthlyLimit: number | null;
  userCount: number;
  subscriptionActive: number;
}
interface Plan {
  id: string;
  name: string;
  price: number;
  annualPriceCents: number | null;
  monthlyLimit: number | null;
  unlimitedShipments: boolean;
  commerciallyAvailable: boolean;
  maxUsers: number;
  features: string[];
}
interface Overview {
  counts: { tenants: number; users: number; shipments: number; agencies: number };
  tenants: PlatformTenant[];
  plans: Plan[];
}
export default function AdminPage() {
  const { session, refresh } = useAuth();
  const allowed = session?.user.role === 'superadmin';
  const deployment = useLoad<{ beta: boolean; commercial?: boolean; verification?: boolean }>(
    allowed ? '/api/production/status' : null,
  );
  const isBeta = deployment.data?.beta !== false;
  const directPlanAssignmentBlocked =
    import.meta.env.VITE_PRODUCTION_APP === 'true' ||
    deployment.data?.commercial ||
    deployment.data?.verification;
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const overview = useLoad<Overview>(allowed ? '/api/admin/overview' : null);
  const carriers = useLoad<{ carriers: Carrier[] }>(
    allowed ? '/api/admin/carriers?pageSize=1' : null,
  );
  const [tab, setTab] = useState('empresas');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<'carrier' | 'agency' | 'import' | Plan | null>(null);
  const [directoryQuery, setDirectoryQuery] = useState('');
  const search = useDebouncedValue(directoryQuery);
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directoryCarrier, setDirectoryCarrier] = useState('');
  const directoryParams = new URLSearchParams({
    q: search,
    carrierId: directoryCarrier,
    page: String(directoryPage),
    pageSize: '25',
  });
  const directory = useLoad<{
    carriers: Carrier[];
    agencies: Agency[];
    total: number;
    page: number;
    pageSize: number;
  }>(
    allowed && tab === 'agencias' && directoryQuery === search
      ? '/api/admin/agencies?' + directoryParams
      : null,
  );
  const directoryLoading = directory.loading || directoryQuery !== search;

  const [isDemo, setIsDemo] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  async function mutate(path: string, body: unknown, method = 'PATCH') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(path, { method, body: body instanceof FormData ? body : json(body) });
      overview.reload();
      directory.reload();
      carriers.reload();
      await refresh();
      setMessage('Cambios guardados y auditados.');
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    let ok = false;
    if (modal === 'carrier') ok = await mutate('/api/admin/carriers', fields, 'POST');
    else if (modal === 'agency')
      ok = await mutate('/api/admin/agencies', { ...fields, isDemo }, 'POST');
    else if (modal === 'import') {
      if (!file) {
        setError('Selecciona un archivo CSV o Excel (.xlsx).');
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        setError('El archivo no debe superar 2 MB.');
        return;
      }
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const upload = new FormData();
        upload.append('file', file);
        upload.append('source', String(fields.source));
        upload.append('authorized', String(fields.authorized === 'on'));
        upload.append('isDemo', String(isDemo));
        ok = await mutate('/api/admin/agencies/import-excel', upload, 'POST');
      } else {
        ok = await mutate(
          '/api/admin/agencies/import',
          {
            csv: await file.text(),
            source: fields.source,
            authorized: fields.authorized === 'on',
            isDemo,
          },
          'POST',
        );
      }
    } else if (modal)
      ok = await mutate('/api/admin/plans/' + modal.id, {
        name: fields.name,
        price: Number(fields.price),
        annualPriceCents: Math.round(Number(fields.annualPrice) * 100),
        ...(modal.monthlyLimit === null ? {} : { monthlyLimit: Number(fields.monthlyLimit) }),
        maxUsers: Number(fields.maxUsers),
      });
    if (ok) setModal(null);
  }
  if (session!.user.role !== 'superadmin')
    return <Notice kind="error">Acceso exclusivo del superadministrador.</Notice>;
  return (
    <>
      <PageTitle
        eyebrow="ADMINISTRACIÓN RUTANOVA"
        title="Panel de la plataforma"
        description="Empresas, planes y directorios. Cada cambio sensible queda auditado."
      />
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <ManualSubscriptionsAdminPanel tenants={overview.data?.tenants ?? []} />
      {overview.loading ? (
        <Spinner />
      ) : overview.error ? (
        <Notice kind="error">{overview.error}</Notice>
      ) : (
        overview.data && (
          <>
            <div className="stats-grid">
              {Object.entries({
                Empresas: overview.data.counts.tenants,
                Usuarios: overview.data.counts.users,
                Registros: overview.data.counts.shipments,
                Agencias: overview.data.counts.agencies,
              }).map(([label, n]) => (
                <article className="stat-card" key={label}>
                  <span>{label}</span>
                  <strong>{n}</strong>
                  <small>Actividad de la plataforma</small>
                </article>
              ))}
            </div>
            <div className="tabs">
              {['empresas', 'planes', 'transportistas', 'agencias', 'integraciones'].map((t) => (
                <button className={tab === t ? 'active' : ''} key={t} onClick={() => setTab(t)}>
                  {t}
                </button>
              ))}
            </div>
            {tab === 'integraciones' && <TrackingIntegrationsPanel />}
            {tab === 'empresas' && (
              <section className="panel">
                <div className="section-heading">
                  <h2>Empresas registradas</h2>
                  <span className="muted">Sin acceso a destinatarios ajenos</span>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Empresa</th>
                        <th>Uso mensual</th>
                        <th>Usuarios</th>
                        <th>Plan</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.data.tenants.map((t) => (
                        <tr key={t.id}>
                          <td>
                            <strong>{t.name}</strong>
                            <small className="cell-sub">{t.slug}</small>
                          </td>
                          <td>
                            {t.monthlyLimit === null
                              ? `${t.used} · Ilimitado`
                              : `${t.used} / ${t.monthlyLimit}`}
                          </td>
                          <td>{t.userCount}</td>
                          <td>
                            <select
                              aria-label={'Plan de ' + t.name}
                              value={t.plan}
                              disabled={busy || isBeta || directPlanAssignmentBlocked}
                              onChange={(e) =>
                                mutate('/api/admin/tenants/' + t.id + '/subscription', {
                                  plan: e.target.value,
                                  active: true,
                                })
                              }
                            >
                              {overview
                                .data!.plans.filter(
                                  (p) => p.commerciallyAvailable || p.id === t.plan,
                                )
                                .map((p) => (
                                  <option value={p.id} key={p.id}>
                                    {subscriptionPlanName(p.id, p.name)}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td>
                            <button
                              className="button secondary small"
                              disabled={busy || t.id === session!.tenant.id}
                              onClick={() =>
                                mutate('/api/admin/tenants/' + t.id, { active: !t.active })
                              }
                            >
                              {t.active ? 'Desactivar' : 'Activar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="panel-note">
                  {directPlanAssignmentBlocked
                    ? 'Para activar o cambiar un plan, utiliza Planes y pagos manuales: requiere verificar el ingreso y aprobar la solicitud. '
                    : 'Cambiar de plan no procesa un pago. '}
                  El propio negocio del operador no se desactiva desde esta pantalla.
                </div>
              </section>
            )}
            {tab === 'planes' && (
              <>
                <BillingCyclePicker value={billingCycle} onChange={setBillingCycle} />
                <div className="plans-grid">
                  {overview.data.plans
                    .filter((plan) => plan.commerciallyAvailable)
                    .map((p) => (
                      <article className="plan" key={p.id}>
                        <h3>
                          {p.name}
                          {!p.commerciallyAvailable && ' · Histórico'}
                        </h3>
                        <div className="plan-price">
                          <small>S/</small>
                          {billingCycle === 'annual'
                            ? p.annualPriceCents == null
                              ? '—'
                              : p.annualPriceCents / 100
                            : p.price}
                          <span>{billingCycle === 'annual' ? '/ año' : '/ mes'}</span>
                        </div>
                        <p>
                          {p.monthlyLimit === null
                            ? 'Pedidos ilimitados'
                            : `${p.monthlyLimit} pedidos válidos al mes`}{' '}
                          · {p.maxUsers} usuarios
                        </p>
                        <p className="muted">
                          Capacidades: {p.features.join(', ') || 'Gestión básica'}
                        </p>
                        <button
                          className="button secondary"
                          disabled={isBeta}
                          onClick={() => setModal(p)}
                        >
                          Configurar plan
                        </button>
                      </article>
                    ))}
                </div>
              </>
            )}
            {tab === 'transportistas' && (
              <section className="panel">
                <div className="section-heading">
                  <h2>Transportistas</h2>
                  <button className="button small" onClick={() => setModal('carrier')}>
                    <Plus size={16} />
                    Nuevo
                  </button>
                </div>
                {carriers.error && <Notice kind="error">{carriers.error}</Notice>}
                <div className="agency-list">
                  {carriers.data?.carriers.map((c) => (
                    <article key={c.id}>
                      <div className="grow">
                        <h3>{c.name}</h3>
                        <small>{c.id}</small>
                      </div>
                      <button
                        className="button secondary small"
                        disabled={busy}
                        onClick={() => mutate('/api/admin/carriers/' + c.id, { active: !c.active })}
                      >
                        {c.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            )}
            {tab === 'agencias' && (
              <section className="panel">
                <LogisticsCatalogPanel />
                <div className="section-heading">
                  <h2>Directorio central</h2>
                  <div className="button-row">
                    <button
                      className="button secondary small"
                      onClick={() => {
                        setModal('import');
                        setIsDemo(true);
                      }}
                    >
                      <Upload size={16} />
                      Importar CSV / Excel
                    </button>
                    <button
                      className="button small"
                      onClick={() => {
                        setModal('agency');
                        setIsDemo(true);
                      }}
                    >
                      <Plus size={16} />
                      Agencia
                    </button>
                  </div>
                </div>
                <div className="labels-search">
                  <Field label="Buscar en el catálogo central">
                    <input
                      value={directoryQuery}
                      placeholder="Nombre, destino o dirección…"
                      onChange={(event) => {
                        setDirectoryQuery(event.target.value);
                        setDirectoryPage(1);
                      }}
                    />
                  </Field>
                  <Field label="Transportista del directorio">
                    <select
                      value={directoryCarrier}
                      onChange={(event) => {
                        setDirectoryCarrier(event.target.value);
                        setDirectoryPage(1);
                      }}
                    >
                      <option value="">Todos los transportistas</option>
                      {carriers.data?.carriers.map((carrier) => (
                        <option key={carrier.id} value={carrier.id}>
                          {carrier.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {directoryLoading && <Spinner />}
                {directory.error && <Notice kind="error">{directory.error}</Notice>}
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Agencia</th>
                        <th>Ubicación</th>
                        <th>Fuente / actualización</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {directory.data?.agencies.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <strong>{a.name}</strong>
                            {a.isDemo && <span className="demo-tag">DEMO</span>}
                          </td>
                          <td>
                            {a.department} / {a.district}
                          </td>
                          <td>
                            <small>
                              {a.source}
                              <br />
                              {formatDate(a.updatedAt)}
                            </small>
                          </td>
                          <td>
                            <button
                              disabled={busy}
                              className="button secondary small"
                              onClick={() =>
                                mutate('/api/admin/agencies/' + a.id, { active: !a.active })
                              }
                            >
                              {a.active ? 'Desactivar' : 'Activar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!directoryLoading && directory.data?.agencies.length === 0 && (
                  <p className="panel-form">No hay agencias con estos filtros.</p>
                )}
                <div className="pagination">
                  <span>
                    {directory.data
                      ? directory.data.total + ' agencias · Página ' + directoryPage
                      : 'Directorio central'}
                  </span>
                  <div>
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={directoryLoading || directoryPage <= 1}
                      onClick={() => setDirectoryPage((page) => page - 1)}
                    >
                      Anterior
                    </button>
                    <button
                      type="button"
                      className="button secondary small"
                      disabled={
                        directoryLoading ||
                        !directory.data ||
                        directoryPage * 25 >= directory.data.total
                      }
                      onClick={() => setDirectoryPage((page) => page + 1)}
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              </section>
            )}
          </>
        )
      )}
      {modal && (
        <Modal
          title={
            typeof modal === 'object'
              ? 'Configurar plan'
              : modal === 'carrier'
                ? 'Nuevo transportista'
                : modal === 'agency'
                  ? 'Nueva agencia'
                  : 'Importar directorio autorizado'
          }
          onClose={() => setModal(null)}
        >
          {error && <Notice kind="error">{error}</Notice>}
          <form onSubmit={submit} className="form-stack">
            {typeof modal === 'object' ? (
              <>
                <Field label="Nombre del plan">
                  <input name="name" required minLength={2} defaultValue={modal.name} />
                </Field>
                <div className="form-grid">
                  <Field label="Precio mensual S/">
                    <input
                      name="price"
                      type="number"
                      min={0}
                      max={100000}
                      required
                      defaultValue={modal.price}
                    />
                  </Field>
                  <Field label="Precio anual S/">
                    <input
                      name="annualPrice"
                      type="number"
                      min={0}
                      max={1200000}
                      step="0.01"
                      required
                      defaultValue={
                        modal.annualPriceCents == null ? '' : modal.annualPriceCents / 100
                      }
                    />
                  </Field>
                  <Field label="Límite mensual">
                    <input
                      name="monthlyLimit"
                      type="number"
                      min={1}
                      max={1000000}
                      required={modal.monthlyLimit !== null}
                      disabled={modal.monthlyLimit === null}
                      placeholder={modal.monthlyLimit === null ? 'Pedidos ilimitados' : undefined}
                      defaultValue={modal.monthlyLimit ?? ''}
                    />
                  </Field>
                </div>
                <Field label="Máximo de usuarios">
                  <input
                    name="maxUsers"
                    type="number"
                    min={1}
                    max={1000}
                    required
                    defaultValue={modal.maxUsers}
                  />
                </Field>
              </>
            ) : (
              <>
                {modal !== 'import' && (
                  <Field label="Nombre">
                    <input name="name" required minLength={3} maxLength={160} />
                  </Field>
                )}
                {modal === 'agency' && (
                  <>
                    <Field label="Transportista">
                      <select name="carrierId" required>
                        {directory.data?.carriers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="form-grid">
                      {[
                        ['department', 'Departamento'],
                        ['province', 'Provincia'],
                        ['district', 'Distrito'],
                        ['address', 'Dirección'],
                      ].map(([key, label]) => (
                        <Field key={key} label={label}>
                          <input
                            name={key}
                            required
                            minLength={key === 'address' ? 3 : 2}
                            maxLength={key === 'address' ? 300 : 100}
                          />
                        </Field>
                      ))}
                    </div>
                  </>
                )}
                {modal === 'import' && (
                  <>
                    <Notice>
                      CSV UTF-8 o Excel .xlsx (primera hoja), máximo 500 filas y 2 MB. Cabecera:
                      carrierId,name,department,province,district,address. id es opcional. Solo
                      directorios autorizados; no se usan APIs privadas.
                    </Notice>
                    <Field label="Archivo CSV o Excel">
                      <input
                        type="file"
                        accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        required
                        onChange={(e) => setFile(e.target.files?.[0] || null)}
                      />
                    </Field>
                    <label className="check-label">
                      <input name="authorized" type="checkbox" required />
                      Confirmo que tengo autorización para usar este directorio.
                    </label>
                  </>
                )}
                {modal !== 'carrier' && (
                  <>
                    <Field label="Fuente de los datos">
                      <input
                        name="source"
                        required
                        minLength={5}
                        maxLength={300}
                        placeholder="Origen autorizado y fecha de verificación"
                      />
                    </Field>
                    <label className="check-label">
                      <input
                        type="checkbox"
                        checked={isDemo}
                        onChange={(e) => setIsDemo(e.target.checked)}
                      />
                      Datos ficticios de demostración (DEMO)
                    </label>
                  </>
                )}
              </>
            )}
            <button className="button" disabled={busy}>
              <Save size={17} />
              {busy ? 'Guardando…' : 'Guardar'}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
