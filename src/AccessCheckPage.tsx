import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Logo, Notice, Spinner, useLoad } from './components';
import { useAuth } from './context';
import { api } from './lib/api';

export default function AccessCheckPage() {
  const { session, loading, setSession } = useAuth();
  const phase = useLoad<{ verification?: boolean }>('/api/production/status');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (loading || phase.loading) return <Spinner />;
  if (!session) return <Navigate to="/login" replace />;
  if (phase.error || !phase.data)
    return <Notice kind="error">No se pudo comprobar el acceso. Recarga la página.</Notice>;
  if (!phase.data.verification) return <Navigate to="/app" replace />;
  async function logout() {
    setBusy(true);
    setError('');
    try {
      await api('/api/auth/sign-out', { method: 'POST' });
      setSession(null);
    } catch {
      setError('No se pudo cerrar la sesión. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="legal-page">
      <Logo />
      <article>
        <span className="eyebrow orange-text">PRUEBA DE ACCESO AUTORIZADA</span>
        <h1>Sesión comprobada</h1>
        <Notice kind="success">Iniciaste sesión con tu correo verificado.</Notice>
        <div className="legal-text">
          <p>{session.user.email}</p>
          <p>
            Esta etapa permite comprobar tu acceso y recuperar tu contraseña. Los formularios, el
            panel del negocio y el registro general siguen cerrados.
          </p>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="form-stack">
          <Link className="button secondary" to="/recuperar">
            Probar recuperación de contraseña
          </Link>
          <button type="button" className="button" onClick={logout} disabled={busy}>
            {busy ? 'Cerrando sesión…' : 'Cerrar sesión'}
          </button>
          <Link className="text-link" to="/legal/privacidad">
            Consultar el aviso de privacidad
          </Link>
        </div>
      </article>
    </main>
  );
}
