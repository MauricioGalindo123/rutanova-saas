import { useState, type FormEvent } from 'react';
import { Field, Notice, Spinner, useLoad } from './components';
import { useAuth } from './context';
import { api, formatDate, json } from './lib/api';

interface Closure {
  id: string;
  reference: string;
  tenantId: string;
  status: string;
  reason: string;
  createdAt: string;
  authorityVerifiedAt?: string;
  exportDisposition?: string;
  exportReference?: string;
  retentionDecision?: string;
  backupDecision?: string;
  notes?: string;
}
interface Incident {
  id: string;
  reference: string;
  summary: string;
  severity: string;
  status: string;
  assignedTo: string;
  detectedAt: string;
  reviewDueAt: string;
  authorityNotification: string;
  notificationReason: string;
  communicationReference: string;
}
const closureNames: Record<string, string> = {
  requested: 'Solicitado',
  in_review: 'En revisión',
  suspended: 'Acceso suspendido sin borrar datos',
  cancelled: 'Cancelado',
};
const incidentNames: Record<string, string> = {
  reported: 'Registrado',
  reviewing: 'En revisión',
  escalated: 'Escalado',
  closed: 'Cerrado',
};

export function PrivacyOperations() {
  const { session } = useAuth();
  const operator = session?.user.role === 'superadmin';
  const closures = useLoad<{ requests: Closure[] }>('/api/privacy/closure');
  const operatorClosures = useLoad<{ requests: Closure[] }>(
    operator ? '/api/admin/privacy/closures' : null,
  );
  const incidents = useLoad<{ incidents: Incident[] }>('/api/privacy/incidents');
  const responsibles = useLoad<{ users: { id: string; name: string }[] }>(
    '/api/privacy/responsibles',
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  async function submit(
    event: FormEvent<HTMLFormElement>,
    kind: 'closure' | 'incident' | 'closure-review' | 'incident-review',
    id?: string,
  ) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    const form = event.currentTarget,
      values = Object.fromEntries(new FormData(form));
    let url = '/api/privacy/closure',
      method = 'POST',
      data: Record<string, unknown> = { reason: values.reason, acknowledge: values.acknowledge };
    if (kind === 'incident') {
      url = '/api/privacy/incidents';
      data = {
        summary: values.summary,
        severity: values.severity,
        detectedAt: new Date(String(values.detectedAt)).toISOString(),
        assignedTo: values.assignedTo,
      };
    } else if (kind === 'closure-review') {
      url = '/api/admin/privacy/closures/' + encodeURIComponent(id!);
      method = 'PATCH';
      data = {
        status: values.status,
        authorityVerified: values.authorityVerified === 'on',
        exportDisposition: values.exportDisposition || undefined,
        exportReference: values.exportReference || '',
        retentionDecision: values.retentionDecision || '',
        backupDecision: values.backupDecision || '',
        notes: values.notes,
        acknowledgement: values.acknowledgement || undefined,
      };
    } else if (kind === 'incident-review') {
      url = '/api/privacy/incidents/' + encodeURIComponent(id!);
      method = 'PATCH';
      data = {
        status: values.status,
        assignedTo: values.assignedTo,
        authorityNotification: values.authorityNotification,
        notificationReason: values.notificationReason,
        communicationReference: values.communicationReference || '',
      };
    }
    try {
      await api(url, { method, body: json(data) });
      setMessage(
        kind === 'closure'
          ? 'Solicitud de cierre recibida. El operador revisará representación, devolución, conservación y copias antes de suspender accesos.'
          : kind === 'closure-review'
            ? 'Revisión de cierre guardada; no se han borrado datos.'
            : 'Incidente actualizado. Las comunicaciones se realizan manualmente por el canal autorizado.',
      );
      if (kind === 'closure' || kind === 'incident') form.reset();
      closures.reload();
      if (operator) operatorClosures.reload();
      incidents.reload();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const users = responsibles.data?.users || [{ id: session!.user.id, name: session!.user.name }];
  return (
    <section className="panel panel-form form-stack" aria-busy={busy}>
      <h2>Cierre de cuenta e incidentes</h2>
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <details>
        <summary>Solicitar cierre de la empresa</summary>
        <div className="form-stack">
          <Notice>
            El cierre requiere revisión humana. La solicitud no borra pedidos ni respaldos y no
            suspende accesos de inmediato. Antes de resolverla se documentarán la devolución de
            datos, la conservación aplicable y las copias. Puedes solicitar atención por el canal
            oficial aunque la suscripción venza.
          </Notice>
          <form className="form-stack" onSubmit={(event) => submit(event, 'closure')}>
            <Field
              label="Motivo y alcance solicitado"
              hint="No incluyas contraseñas ni documentos de identidad."
            >
              <textarea name="reason" minLength={10} maxLength={1500} rows={3} required />
            </Field>
            <Field label="Confirmación" hint="Escribe SOLICITAR CIERRE.">
              <input name="acknowledge" required autoComplete="off" />
            </Field>
            <button className="button secondary" disabled={busy}>
              Solicitar revisión de cierre
            </button>
          </form>
          {closures.loading ? (
            <Spinner />
          ) : closures.error ? (
            <Notice kind="error">{closures.error}</Notice>
          ) : (
            <ul>
              {closures.data?.requests.map((row) => (
                <li key={row.id}>
                  {row.reference} · {closureNames[row.status]} · {formatDate(row.createdAt)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
      {operator && (
        <details>
          <summary>Operador: revisar solicitudes de cierre</summary>
          {operatorClosures.loading ? (
            <Spinner />
          ) : operatorClosures.error ? (
            <Notice kind="error">{operatorClosures.error}</Notice>
          ) : (
            operatorClosures.data?.requests.map((row) => (
              <article className="form-stack" key={row.id + row.status}>
                <h3>
                  {row.reference} · {closureNames[row.status]}
                </h3>
                <p>{row.reason}</p>
                {['requested', 'in_review'].includes(row.status) && (
                  <form
                    className="form-stack"
                    onSubmit={(event) => submit(event, 'closure-review', row.id)}
                  >
                    <Field label="Resultado de revisión">
                      <select name="status" defaultValue="in_review">
                        <option value="in_review">En revisión</option>
                        <option value="suspended">Suspender acceso sin borrar datos</option>
                        <option value="cancelled">Cancelar solicitud</option>
                      </select>
                    </Field>
                    <label className="check-label">
                      <input
                        name="authorityVerified"
                        type="checkbox"
                        defaultChecked={!!row.authorityVerifiedAt}
                      />
                      <span>Representación y alcance verificados por el canal autorizado.</span>
                    </label>
                    <Field label="Devolución de información">
                      <select name="exportDisposition" defaultValue={row.exportDisposition || ''}>
                        <option value="">Pendiente</option>
                        <option value="delivered">Entrega segura confirmada</option>
                        <option value="not_needed">
                          No solicitada o no procedente, según revisión
                        </option>
                      </select>
                    </Field>
                    <Field label="Referencia de entrega o decisión">
                      <input
                        name="exportReference"
                        maxLength={300}
                        defaultValue={row.exportReference || ''}
                      />
                    </Field>
                    <Field
                      label="Conservación revisada"
                      hint="Define datos, fundamento, plazo o fecha de revisión y responsable."
                    >
                      <textarea
                        name="retentionDecision"
                        maxLength={1500}
                        rows={3}
                        defaultValue={row.retentionDecision || ''}
                      />
                    </Field>
                    <Field
                      label="Tratamiento de respaldos"
                      hint="Identifica copias, acceso, rotación y reconciliación de supresiones tras restaurar."
                    >
                      <textarea
                        name="backupDecision"
                        maxLength={1500}
                        rows={3}
                        defaultValue={row.backupDecision || ''}
                      />
                    </Field>
                    <Field label="Nota de revisión">
                      <textarea
                        name="notes"
                        minLength={10}
                        maxLength={1500}
                        required
                        rows={2}
                        defaultValue={row.notes || ''}
                      />
                    </Field>
                    <Field
                      label="Confirmación para suspender"
                      hint="Sólo al finalizar la revisión: SUSPENDER EMPRESA SIN BORRAR."
                    >
                      <input name="acknowledgement" autoComplete="off" />
                    </Field>
                    <button className="button secondary" disabled={busy}>
                      Guardar revisión de cierre
                    </button>
                  </form>
                )}
              </article>
            ))
          )}
        </details>
      )}
      <details>
        <summary>Registrar y atender un incidente</summary>
        <div className="form-stack">
          <Notice>
            El registro facilita seguimiento y escalamiento; no envía comunicaciones. El
            recordatorio inicial de 48 horas exige evaluar el supuesto aplicable, destinatarios,
            urgencia y medidas. No esperes al recordatorio si procede actuar antes.
          </Notice>
          <form className="form-stack" onSubmit={(event) => submit(event, 'incident')}>
            <Field
              label="Descripción breve"
              hint="Describe alcance y medidas iniciales sin copiar documentos, contraseñas o registros completos."
            >
              <textarea name="summary" minLength={10} maxLength={1500} rows={3} required />
            </Field>
            <Field label="Gravedad inicial">
              <select name="severity">
                <option value="low">Baja</option>
                <option value="medium">Media</option>
                <option value="high">Alta</option>
                <option value="critical">Crítica</option>
              </select>
            </Field>
            <Field label="Momento de detección">
              <input name="detectedAt" type="datetime-local" required />
            </Field>
            <Field label="Responsable">
              <select name="assignedTo" defaultValue={session?.user.id}>
                {users.map((user) => (
                  <option value={user.id} key={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </Field>
            <button className="button secondary" disabled={busy}>
              Registrar incidente
            </button>
          </form>
          {incidents.loading ? (
            <Spinner />
          ) : incidents.error ? (
            <Notice kind="error">{incidents.error}</Notice>
          ) : (
            incidents.data?.incidents.map((row) => (
              <article className="form-stack" key={row.id + row.status}>
                <h3>
                  {row.reference} · {incidentNames[row.status]}
                </h3>
                <p>{row.summary}</p>
                <small>
                  Recordatorio inicial: {formatDate(row.reviewDueAt)}. Requiere evaluación humana.
                </small>
                {row.status !== 'closed' && (
                  <form
                    className="form-stack"
                    onSubmit={(event) => submit(event, 'incident-review', row.id)}
                  >
                    <Field label="Estado">
                      <select
                        name="status"
                        defaultValue={row.status === 'reported' ? 'reviewing' : row.status}
                      >
                        <option value="reviewing">En revisión</option>
                        <option value="escalated">Escalado</option>
                        <option value="closed">Cerrar con evidencia</option>
                      </select>
                    </Field>
                    <Field label="Responsable">
                      <select name="assignedTo" defaultValue={row.assignedTo}>
                        {users.map((user) => (
                          <option value={user.id} key={user.id}>
                            {user.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Evaluación de comunicaciones obligatorias">
                      <select name="authorityNotification" defaultValue={row.authorityNotification}>
                        <option value="pending">Pendiente de evaluación</option>
                        <option value="required">Requeridas según evaluación</option>
                        <option value="not_required">
                          No requeridas según evaluación documentada
                        </option>
                      </select>
                    </Field>
                    <Field label="Fundamento y actuación">
                      <textarea
                        name="notificationReason"
                        minLength={10}
                        maxLength={1500}
                        rows={3}
                        required
                        defaultValue={row.notificationReason}
                      />
                    </Field>
                    <Field label="Referencia de comunicación manual y evidencia">
                      <input
                        name="communicationReference"
                        maxLength={300}
                        defaultValue={row.communicationReference}
                      />
                    </Field>
                    <button className="button secondary" disabled={busy}>
                      Guardar revisión del incidente
                    </button>
                  </form>
                )}
              </article>
            ))
          )}
        </div>
      </details>
    </section>
  );
}
