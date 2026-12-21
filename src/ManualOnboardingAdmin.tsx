import { publicAppOrigin } from '../shared/production-domains';
import { useState, type FormEvent } from 'react';
import { api, json, formatDate } from './lib/api';
import { Field, Notice, Spinner, useLoad } from './components';

interface Authorization {
  id: string;
  email: string;
  expiresAt: string;
  revokedAt: string | null;
  version: number;
}
export default function ManualOnboardingAdmin() {
  const list = useLoad<{ authorizations: Authorization[] }>('/api/admin/production/onboarding');
  const [selected, setSelected] = useState<Authorization | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const registrationUrl = new URL('/registro', publicAppOrigin(window.location.origin)).href;
  async function authorize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/admin/production/onboarding', {
        method: 'POST',
        body: json({
          email: String(values.get('email') || '').trim(),
          days: Number(values.get('days')),
          reason: String(values.get('reason') || '').trim(),
        }),
      });
      form.reset();
      list.reload();
      setMessage(
        'Correo autorizado. Comparte el enlace: el cliente creará su cuenta y verificará su correo. No se ha enviado ningún mensaje.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const reason = String(new FormData(event.currentTarget).get('reason') || '').trim();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/api/admin/production/onboarding/' + encodeURIComponent(selected.id) + '/revoke', {
        method: 'POST',
        body: json({ version: selected.version, reason }),
      });
      setSelected(null);
      list.reload();
      setMessage(
        'Autorización de registro revocada. Las cuentas que ya se crearon no se modifican.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="form-stack">
      <h3>Incorporar un cliente</h3>
      <p>
        Autoriza su correo y comparte el registro. El cliente elige su contraseña, acepta los avisos
        y verifica el correo; después puedes habilitar su prueba Pro.
      </p>
      {(error || list.error) && <Notice kind="error">{error || list.error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <form className="form-stack" onSubmit={authorize}>
        <Field label="Correo del administrador del nuevo negocio">
          <input name="email" type="email" maxLength={254} required disabled={busy} />
        </Field>
        <Field
          label="Vigencia para crear la cuenta (días)"
          hint="Recomendado: 7 días. Máximo: 30. No es la duración de la prueba Pro."
        >
          <input
            name="days"
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            defaultValue={7}
            required
            disabled={busy}
          />
        </Field>
        <Field
          label="Motivo de autorización"
          hint="Queda auditado. No incluyas DNI ni datos bancarios."
        >
          <textarea
            name="reason"
            minLength={10}
            maxLength={300}
            rows={2}
            required
            disabled={busy}
          />
        </Field>
        <button className="button" disabled={busy}>
          {busy ? 'Guardando…' : 'Autorizar registro privado'}
        </button>
      </form>
      <Field label="Enlace para compartir con el cliente">
        <input value={registrationUrl} readOnly onFocus={(e) => e.currentTarget.select()} />
      </Field>
      <button
        type="button"
        className="button secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(registrationUrl);
            setMessage('Enlace copiado. Sólo el correo autorizado podrá crear la cuenta.');
          } catch {
            setError('Selecciona y copia el enlace del campo anterior.');
          }
        }}
      >
        Copiar enlace de registro
      </button>
      {list.loading && <Spinner />}
      {list.data?.authorizations.map((row) => (
        <article className="panel-note" key={row.id}>
          <strong>{row.email}</strong>
          <p>
            {row.revokedAt
              ? 'Revocada'
              : Date.parse(row.expiresAt) <= Date.now()
                ? 'Vencida'
                : 'Vigente'}{' '}
            · Hasta {formatDate(row.expiresAt)}
          </p>
          {!row.revokedAt && (
            <button
              type="button"
              className="button secondary small"
              disabled={busy}
              aria-label={'Revocar autorización de ' + row.email}
              onClick={() => setSelected(row)}
            >
              Revocar autorización
            </button>
          )}
        </article>
      ))}
      {selected && (
        <form className="form-stack" key={selected.id} onSubmit={revoke}>
          <Field label={'Motivo de revocación: ' + selected.email}>
            <textarea
              name="reason"
              minLength={10}
              maxLength={300}
              rows={2}
              required
              disabled={busy}
            />
          </Field>
          <div className="form-actions">
            <button className="button" disabled={busy}>
              Confirmar revocación
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
      <small>
        Revocar impide crear la cuenta; no suspende negocios ya registrados. El registro general
        continúa cerrado.
      </small>
    </div>
  );
}
