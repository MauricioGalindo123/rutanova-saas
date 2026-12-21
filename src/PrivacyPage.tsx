import { CustomerMemoryPrivacyControls } from './CustomerMemoryControls';
import { publicFormUrl } from '../shared/production-domains';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Field, Logo, Notice, PageTitle, Spinner, useLoad } from './components';
import { useAuth } from './context';
import { api, json, formatDate } from './lib/api';
import { PrivacyOperations } from './PrivacyOperations';
import { LegalAcceptancePanel } from './ApprovedLegalDocument';

export interface LegalConfig {
  production?: boolean;
  emailProvider?: 'resend' | 'brevo';
  legalVersion?: string;
  operator: {
    name?: string;
    ruc?: string;
    address?: string;
    contactEmail?: string;
    contactUrl?: string;
  };
  configured: boolean;
  consentVersion: string;
  retention: { mode: 'dry-run' | 'delete' };
  pendingFields: string[];
}
const typeNames: Record<string, string> = {
  access: 'Acceso',
  rectification: 'Rectificación',
  erasure: 'Eliminación',
  objection: 'Oposición',
  information: 'Información',
};
const statusNames: Record<string, string> = {
  pending_verification: 'Pendiente de verificar identidad',
  in_progress: 'En atención',
  completed: 'Atendida',
  rejected: 'Rechazada',
};
interface PrivacyRequest {
  id: string;
  reference: string;
  type: string;
  email: string;
  name?: string;
  details: string;
  status: string;
  identityVerifiedAt: string | null;
  shipmentReference?: string;
  createdAt: string;
  updatedAt?: string;
  assignedTo?: string | null;
  dueDate?: string | null;
  deadlineConfirmedAt?: string | null;
  deadlineNotes?: string;
  responseAt?: string | null;
  responseChannel?: string | null;
  responseReference?: string;
  notes?: string;
}
interface RetentionPolicy {
  retentionDays: number;
  enabled: boolean;
}

export default function PrivacyPage() {
  const { session } = useAuth();
  const allowed = session?.membership.role === 'admin';
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const requests = useLoad<{
    requests: PrivacyRequest[];
    total: number;
    page: number;
    pageSize: number;
  }>(
    allowed
      ? '/api/privacy/requests?' +
          new URLSearchParams({ page: String(page), pageSize: '20', status })
      : null,
  );
  const policy = useLoad<RetentionPolicy>(allowed ? '/api/privacy/retention' : null);
  const legal = useLoad<LegalConfig>('/api/legal/config');
  const responsibles = useLoad<{ users: { id: string; name: string }[] }>(
    allowed ? '/api/privacy/responsibles' : null,
  );
  const [days, setDays] = useState(365);
  const [enabled, setEnabled] = useState(false);
  const [acknowledgement, setAcknowledgement] = useState('');
  const [preview, setPreview] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (policy.data) {
      setDays(policy.data.retentionDays);
      setEnabled(policy.data.enabled);
    }
  }, [policy.data]);
  async function saveRetention(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    if (enabled && acknowledgement !== 'CONFIRMAR RETENCION') {
      setError('Escribe CONFIRMAR RETENCION para confirmar la política.');
      return;
    }
    if (
      enabled &&
      !window.confirm(
        '¿Confirmas este plazo y la habilitación de la política? La eliminación solo podrá ejecutarse cuando el operador autorice el modo de eliminación.',
      )
    )
      return;
    setBusy(true);
    try {
      await api('/api/privacy/retention', {
        method: 'PATCH',
        body: json({ retentionDays: days, enabled, ...(enabled ? { acknowledgement } : {}) }),
      });
      setMessage('Política de retención guardada.');
      setAcknowledgement('');
      setPreview(null);
      policy.reload();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function simulateRetention() {
    setBusy(true);
    setError('');
    try {
      const result = await api<{ eligible: number }>('/api/privacy/retention/preview', {
        method: 'POST',
        body: json({}),
      });
      setPreview(result.eligible);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function updateRequest(event: FormEvent<HTMLFormElement>, request: PrivacyRequest) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api('/api/privacy/requests/' + request.id, {
        method: 'PATCH',
        body: json({
          status: values.status,
          identityVerified: values.identityVerified === 'on',
          notes: values.notes || undefined,
          assignedTo: values.assignedTo || undefined,
          ...(values.deadlineConfirmed === 'on'
            ? {
                dueDate: values.dueDate || undefined,
                deadlineConfirmed: true,
                deadlineNotes: values.deadlineNotes || '',
              }
            : {}),
          ...(values.responseAt
            ? { responseAt: new Date(String(values.responseAt)).toISOString() }
            : {}),
          ...(values.responseReference
            ? {
                responseChannel: values.responseChannel,
                responseReference: values.responseReference,
              }
            : {}),
        }),
      });
      setMessage('Estado de la solicitud actualizado. Este cambio no elimina ni exporta pedidos.');
      requests.reload();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!allowed)
    return <Notice kind="error">Esta sección requiere administración de la empresa.</Notice>;
  return (
    <>
      <PageTitle
        eyebrow="DATOS BAJO TU CONTROL"
        title="Privacidad y retención"
        description="Atiende solicitudes verificadas y configura la conservación de los pedidos de tu empresa."
      />
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {legal.data?.production && <LegalAcceptancePanel />}
      <section className="panel">
        <div className="section-heading">
          <h2>Política de retención</h2>
        </div>
        {policy.loading ? (
          <Spinner />
        ) : policy.error ? (
          <Notice kind="error">{policy.error}</Notice>
        ) : (
          <form className="panel-form form-stack" onSubmit={saveRetention}>
            <Notice>
              {legal.data?.retention.mode === 'delete'
                ? 'El operador ha configurado el modo de eliminación. Revisa y autoriza el plazo de tu empresa antes de habilitar la política.'
                : 'El mantenimiento está en modo de simulación. No elimina pedidos; permite revisar el alcance antes de autorizar una política efectiva.'}
            </Notice>
            <Field
              label="Plazo de retención (días)"
              hint="Define el plazo según tu operación y obligaciones aplicables; esta pantalla no fija un plazo legal."
            >
              <input
                type="number"
                min={30}
                max={1825}
                required
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
              />
            </Field>
            <label className="check-label">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              <span>
                He revisado el plazo y autorizo habilitar la política de retención de mi empresa.
              </span>
            </label>
            {enabled && (
              <Field
                label="Confirmación de la política"
                hint="Escribe exactamente CONFIRMAR RETENCION."
              >
                <input
                  value={acknowledgement}
                  onChange={(event) => setAcknowledgement(event.target.value)}
                  required
                  autoComplete="off"
                />
              </Field>
            )}
            <div className="button-row">
              <button className="button" disabled={busy}>
                Guardar política
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={simulateRetention}
              >
                Simular política guardada
              </button>
            </div>
            {preview !== null && (
              <Notice>
                {preview} registros cumplen el plazo guardado. Esta simulación no ha eliminado
                datos.
              </Notice>
            )}
          </form>
        )}
      </section>
      <section className="panel privacy-requests">
        <div className="section-heading">
          <h2>Solicitudes de titulares</h2>
          <select
            aria-label="Filtrar solicitudes de privacidad"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Todos los estados</option>
            {Object.entries(statusNames).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Notice>
          Verifica la identidad y el alcance por un canal adecuado antes de responder. Cambiar el
          estado no realiza una exportación, rectificación o eliminación automática.
        </Notice>
        {requests.loading ? (
          <Spinner />
        ) : requests.error ? (
          <Notice kind="error">{requests.error}</Notice>
        ) : !requests.data?.requests.length ? (
          <p className="panel-form">No hay solicitudes con estos filtros.</p>
        ) : (
          requests.data.requests.map((request) => (
            <article className="privacy-request panel-form" key={request.id + request.updatedAt}>
              <h3>
                {typeNames[request.type] || request.type} · {request.reference}
              </h3>
              <p>
                {request.name ? request.name + ' · ' : ''}
                {request.email}
              </p>
              <small>{formatDate(request.createdAt)}</small>
              <p className="privacy-request-details">{request.details}</p>
              <p>
                Vencimiento: {request.dueDate || 'Pendiente de revisar'} ·{' '}
                {request.deadlineConfirmedAt
                  ? 'Plazo revisado por el responsable'
                  : 'Estimación provisional; revisar feriados y circunstancias aplicables'}
              </p>
              <form className="form-stack" onSubmit={(event) => updateRequest(event, request)}>
                <Field label="Responsable de atención">
                  <select name="assignedTo" defaultValue={request.assignedTo || session?.user.id}>
                    {(
                      responsibles.data?.users || [
                        { id: session!.user.id, name: session!.user.name },
                      ]
                    ).map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Estado de la solicitud">
                  <select name="status" defaultValue={request.status}>
                    {Object.entries(statusNames).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="check-label">
                  <input
                    type="checkbox"
                    name="identityVerified"
                    defaultChecked={!!request.identityVerifiedAt}
                  />
                  <span>
                    La identidad del titular fue verificada mediante el procedimiento autorizado.
                  </span>
                </label>
                <Field
                  label="Nota de atención (opcional)"
                  hint="No pegues documentos de identidad ni datos innecesarios."
                >
                  <textarea
                    name="notes"
                    maxLength={1000}
                    rows={2}
                    defaultValue={request.notes || ''}
                  />
                </Field>
                <details>
                  <summary>Revisar plazo y registrar respuesta manual</summary>
                  <div className="form-stack">
                    <Notice>
                      La estimación excluye fines de semana. Revisa feriados y cualquier ampliación
                      o suspensión legal justificada. RutaNova no envía la respuesta ni adjunta
                      evidencia automáticamente.
                    </Notice>
                    <Field label="Fecha de vencimiento revisada">
                      <input type="date" name="dueDate" defaultValue={request.dueDate || ''} />
                    </Field>
                    <label className="check-label">
                      <input type="checkbox" name="deadlineConfirmed" />
                      <span>
                        He revisado el plazo, los feriados y las circunstancias aplicables.
                      </span>
                    </label>
                    <Field
                      label="Fundamento del plazo revisado"
                      hint="Obligatorio al confirmar o cambiar el plazo. No incluyas documentos de identidad."
                    >
                      <textarea
                        name="deadlineNotes"
                        maxLength={1000}
                        rows={2}
                        defaultValue={request.deadlineNotes || ''}
                      />
                    </Field>
                    <Field label="Fecha y hora de la respuesta enviada">
                      <input type="datetime-local" name="responseAt" />
                    </Field>
                    {request.responseAt && (
                      <small>Respuesta registrada: {formatDate(request.responseAt)}</small>
                    )}
                    <Field label="Canal de respuesta">
                      <select
                        name="responseChannel"
                        defaultValue={request.responseChannel || 'email'}
                      >
                        <option value="email">Correo</option>
                        <option value="postal">Postal</option>
                        <option value="other">Otro canal autorizado</option>
                      </select>
                    </Field>
                    <Field
                      label="Referencia de la evidencia de respuesta"
                      hint="Referencia de la comunicación conservada por canal seguro; no pegues DNI, enlaces con tokens ni el contenido de la respuesta."
                    >
                      <input
                        name="responseReference"
                        maxLength={300}
                        defaultValue={request.responseReference || ''}
                      />
                    </Field>
                  </div>
                </details>
                <button className="button secondary" disabled={busy}>
                  Actualizar solicitud
                </button>
              </form>
              <PrivacyActions requestId={request.id} />
            </article>
          ))
        )}
        <div className="pagination">
          <span>
            {requests.data ? requests.data.total + ' solicitudes · Página ' + page : 'Solicitudes'}
          </span>
          <div>
            <button
              className="button secondary small"
              disabled={requests.loading || page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              Anterior
            </button>
            <button
              className="button secondary small"
              disabled={requests.loading || !requests.data || page * 20 >= requests.data.total}
              onClick={() => setPage((value) => value + 1)}
            >
              Siguiente
            </button>
          </div>
        </div>
      </section>
      <PrivacyOperations />
      <p className="footnote">
        Comparte el{' '}
        <a
          className="text-link"
          href={publicFormUrl(window.location.origin, session!.tenant.slug) + '/privacidad'}
          target="_blank"
          rel="noopener noreferrer"
        >
          formulario de solicitudes de privacidad de tu empresa
        </a>
        .
      </p>
    </>
  );
}

function PrivacyActions({ requestId }: { requestId: string }) {
  const [open, setOpen] = useState(false);
  const actions = useLoad<{
    actions: { id: string; kind: string; status: string; note: string; createdAt: string }[];
  }>(open ? '/api/privacy/requests/' + encodeURIComponent(requestId) + '/actions' : null);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Historial de actuaciones</summary>
      {open &&
        (actions.loading ? (
          <Spinner />
        ) : actions.error ? (
          <Notice kind="error">{actions.error}</Notice>
        ) : (
          <ol>
            {actions.data?.actions.map((action) => (
              <li key={action.id}>
                <strong>
                  {formatDate(action.createdAt)} · {statusNames[action.status] || action.status}
                </strong>
                <p>{action.note || 'Revisión registrada sin nota adicional.'}</p>
              </li>
            ))}
          </ol>
        ))}
    </details>
  );
}

export function PrivacyRequestPage() {
  const { slug } = useParams();
  const productionBuild = import.meta.env.VITE_PRODUCTION_APP === 'true';
  const business = useLoad<{ tenant: { name: string } }>(
    '/api/public/' + encodeURIComponent(slug || '') + '/privacy-config',
  );
  const legal = useLoad<LegalConfig>('/api/legal/config');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ reference: string; message: string } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !legal.data ||
      legal.error ||
      ((productionBuild || legal.data.production) &&
        (!legal.data.production || !legal.data.configured))
    ) {
      setError(
        'El aviso y el canal de atención no están disponibles. Intenta nuevamente antes de enviar tus datos.',
      );
      return;
    }
    setBusy(true);
    setError('');
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      setResult(
        await api('/api/public/' + encodeURIComponent(slug || '') + '/privacy-requests', {
          method: 'POST',
          body: json({
            type: values.type,
            email: values.email,
            name: values.name || undefined,
            reference: values.reference || undefined,
            details: values.details,
            privacyAccepted: values.privacyAccepted === 'on',
            website: values.website || '',
          }),
        }),
      );
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="public-page">
      <div className="public-top">
        <Logo />
      </div>
      <section className="public-card">
        <h1>Solicitud sobre tus datos</h1>
        {business.loading || legal.loading ? (
          <Spinner />
        ) : !business.data ? (
          <Notice kind="error">{business.error || 'El negocio no está disponible.'}</Notice>
        ) : legal.error ||
          !legal.data ||
          ((productionBuild || legal.data.production) &&
            (!legal.data.production || !legal.data.configured)) ? (
          <Notice kind="error">
            El aviso y el canal de atención todavía no están disponibles. No envíes información
            personal hasta que el negocio confirme el canal habilitado.
          </Notice>
        ) : (
          <>
            <p className="public-description">
              Dirigida a {business.data.tenant.name}. Facilita únicamente los datos necesarios para
              que el negocio contacte contigo y verifique tu solicitud.
            </p>
            {result ? (
              <Notice kind="success">
                {result.message} Conserva tu referencia: <strong>{result.reference}</strong>. La
                recepción no confirma tu identidad ni la eliminación de registros.
              </Notice>
            ) : (
              <form className="form-stack" onSubmit={submit}>
                {error && <Notice kind="error">{error}</Notice>}
                <Field label="Tipo de solicitud">
                  <select name="type" required>
                    {Object.entries(typeNames).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Correo para responder">
                  <input name="email" type="email" autoComplete="email" maxLength={254} required />
                </Field>
                <Field label="Nombre (opcional)">
                  <input name="name" autoComplete="name" minLength={2} maxLength={120} />
                </Field>
                <Field label="Referencia del envío (opcional)">
                  <input name="reference" maxLength={100} />
                </Field>
                <Field
                  label="Describe tu solicitud"
                  hint="No incluyas DNI, contraseñas ni copias de documentos."
                >
                  <textarea name="details" required minLength={10} maxLength={1000} rows={4} />
                </Field>
                <div className="honeypot" aria-hidden="true">
                  <label>
                    Sitio web
                    <input name="website" tabIndex={-1} autoComplete="off" />
                  </label>
                </div>
                <label className="check-label">
                  <input type="checkbox" name="privacyAccepted" required />
                  <span>
                    He leído la{' '}
                    <Link className="text-link" to="/legal/privacidad" target="_blank">
                      información de privacidad
                    </Link>{' '}
                    y autorizo el uso de estos datos para atender esta solicitud.
                  </span>
                </label>
                <button className="button full" disabled={busy}>
                  {busy ? 'Registrando…' : 'Registrar solicitud'}
                </button>
                <p className="footnote">
                  Versión del aviso: {legal.data?.consentVersion || 'Pendiente de cargar'}. La
                  atención requiere verificar identidad y evaluar el alcance correspondiente.
                </p>
              </form>
            )}
          </>
        )}
        {business.data && (
          <CustomerMemoryPrivacyControls key={slug} slug={slug || ''} disabled={busy} />
        )}
        <a className="text-link" href={publicFormUrl(window.location.origin, slug || '')}>
          Volver al formulario del negocio
        </a>
      </section>
    </main>
  );
}
