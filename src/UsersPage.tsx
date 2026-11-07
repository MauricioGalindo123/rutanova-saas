import { useState, type FormEvent } from 'react';
import { UserPlus, Save, UserCheck, UserX } from 'lucide-react';
import { Field, Modal, Notice, PageTitle, Spinner, useLoad } from './components';
import { api, json } from './lib/api';
import { useAuth } from './context';
import { PlanGate } from './OperationsPages';
interface TeamUser {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions: string[];
  active: boolean;
}
const permissionLabels: Record<string, string> = {
  'shipments:read': 'Ver envíos',
  'shipments:write': 'Editar envíos y estados',
  'labels:print': 'Preparar etiquetas',
  'exports:read': 'Exportar registros',
  'statistics:read': 'Ver estadísticas',
};
export default function UsersPage() {
  const { session } = useAuth();
  const { data, error, loading, reload } = useLoad<{ users: TeamUser[] }>('/api/users');
  const collaboratorsEnabled =
    session!.subscription.active && session!.subscription.features.includes('collaborators');
  const [edit, setEdit] = useState<TeamUser | 'new' | null>(null);
  const [permissions, setPermissions] = useState<string[]>(['shipments:read']);
  const [err, setErr] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  function open(u: TeamUser | 'new') {
    setEdit(u);
    setPermissions(u === 'new' ? ['shipments:read'] : u.permissions);
    setErr('');
    setMessage('');
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      const result = await api<{
        requiresVerification?: boolean;
        emailDelivered?: boolean;
        requestAccepted?: boolean;
      }>(edit === 'new' ? '/api/users' : '/api/users/' + (edit as TeamUser).id, {
        method: edit === 'new' ? 'POST' : 'PATCH',
        body: json(edit === 'new' ? { ...fields, permissions } : { permissions }),
      });
      setMessage(
        edit === 'new'
          ? result.requestAccepted
            ? 'Solicitud procesada. Si corresponde, el colaborador recibirá instrucciones para verificar su correo. Revisa la lista y no compartas contraseñas.'
            : result.emailDelivered === false
              ? 'La cuenta del colaborador fue creada, pero no se pudo enviar el enlace de activación. Puede solicitar otro desde la opción de verificación al iniciar sesión.'
              : 'Colaborador creado. Debe abrir el enlace de activación de su correo antes de iniciar sesión.'
          : 'Permisos del colaborador actualizados.',
      );
      reload();
      setEdit(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function toggle(u: TeamUser) {
    setErr('');
    try {
      await api('/api/users/' + u.id, { method: 'PATCH', body: json({ active: !u.active }) });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  if (session!.membership.role !== 'admin')
    return <Notice kind="error">Esta sección requiere un administrador.</Notice>;
  return (
    <>
      <PageTitle
        eyebrow="UN EQUIPO, UNA DIRECCIÓN"
        title="Usuarios del negocio"
        description="Cada colaborador accede únicamente a las funciones que autorices."
        action={
          collaboratorsEnabled && (
            <button className="button" onClick={() => open('new')}>
              <UserPlus size={17} />
              Agregar colaborador
            </button>
          )
        }
      />
      {err && !edit && <Notice kind="error">{err}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {!collaboratorsEnabled && <PlanGate feature="Colaboradores" />}
      {loading ? (
        <Spinner />
      ) : error ? (
        <Notice kind="error">{error}</Notice>
      ) : (
        <section className="panel">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Permisos</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data?.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong className="cell-title">{u.name}</strong>
                      <small className="cell-sub">{u.email}</small>
                    </td>
                    <td>{u.role === 'admin' ? 'Administrador' : 'Colaborador'}</td>
                    <td>
                      {u.role === 'admin'
                        ? 'Administración del negocio'
                        : u.permissions.map((p) => permissionLabels[p]).join(', ') ||
                          'Sin permisos'}
                    </td>
                    <td>{u.active ? 'Activo' : 'Desactivado'}</td>
                    <td>
                      {u.role !== 'admin' && collaboratorsEnabled && (
                        <div className="button-row">
                          <button className="button secondary small" onClick={() => open(u)}>
                            Permisos
                          </button>
                          <button
                            className="icon-button"
                            onClick={() => toggle(u)}
                            aria-label={u.active ? 'Desactivar usuario' : 'Activar usuario'}
                          >
                            {u.active ? <UserX size={17} /> : <UserCheck size={17} />}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {edit && (
        <Modal
          title={edit === 'new' ? 'Nuevo colaborador' : 'Permisos de ' + edit.name}
          onClose={() => setEdit(null)}
        >
          {err && <Notice kind="error">{err}</Notice>}
          <form className="form-stack" onSubmit={save}>
            {edit === 'new' && (
              <>
                <Field label="Nombre del colaborador">
                  <input name="name" required minLength={2} maxLength={100} />
                </Field>
                <Field label="Correo del colaborador">
                  <input type="email" name="email" required />
                </Field>
                <Field
                  label="Contraseña inicial"
                  hint="Mínimo 12 caracteres. Compártela por un canal seguro; el correo de activación no incluye la contraseña."
                >
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </Field>
              </>
            )}
            <fieldset>
              <legend>Funciones autorizadas</legend>
              <div className="permission-options">
                {Object.entries(permissionLabels).map(([v, label]) => (
                  <label className="check-label" key={v}>
                    <input
                      type="checkbox"
                      checked={permissions.includes(v)}
                      onChange={(e) =>
                        setPermissions(
                          e.target.checked
                            ? [...permissions, v]
                            : permissions.filter((p) => p !== v),
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="button" disabled={busy}>
              <Save size={17} />
              {busy ? 'Guardando…' : 'Guardar colaborador'}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
