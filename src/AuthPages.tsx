import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowLeft, Check, ShieldCheck, Eye, EyeOff, Route } from 'lucide-react';
import { Logo, Field, Notice } from './components';
import { api, json, type Session } from './lib/api';
import { useAuth } from './context';
export function AuthPage({ mode }: { mode: 'login' | 'register' | 'forgot' | 'reset' }) {
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refresh, setSession } = useAuth();
  const title =
    mode === 'register'
      ? 'Tu siguiente etapa empieza aquí.'
      : mode === 'login'
        ? 'Qué bueno tenerte de vuelta.'
        : mode === 'forgot'
          ? 'Recupera tu acceso.'
          : 'Elige una nueva contraseña.';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const d = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (mode === 'register') {
        const s = await api<Session>('/api/register', {
          method: 'POST',
          body: json({ ...d, termsAccepted: d.termsAccepted === 'on' }),
        });
        setSession(s);
        navigate('/app');
      } else if (mode === 'login') {
        await api('/api/auth/sign-in/email', {
          method: 'POST',
          body: json({ email: d.email, password: d.password }),
        });
        await refresh();
        navigate('/app');
      } else if (mode === 'forgot') {
        await api('/api/auth/request-password-reset', {
          method: 'POST',
          body: json({ email: d.email, redirectTo: window.location.origin + '/restablecer' }),
        });
        setSuccess(true);
      } else {
        const token = params.get('token');
        if (!token) throw new Error('El enlace no contiene un token válido. Solicita uno nuevo.');
        await api('/api/auth/reset-password', {
          method: 'POST',
          body: json({ token, newPassword: d.password }),
        });
        setSuccess(true);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <aside className="auth-aside">
        <Logo light />
        <div>
          <div className="eyebrow orange-text">TU NEGOCIO, EN MOVIMIENTO</div>
          <h2>
            Una ruta más clara.
            <br />
            Un negocio
            <br />
            <span>más conectado.</span>
          </h2>
          <p>Deja atrás los datos dispersos y dale a tus envíos el espacio que merecen.</p>
          <ul>
            <li>
              <Check />
              Tu marca, tu formulario, tu espacio.
            </li>
            <li>
              <Check />
              Pedidos organizados desde el primer día.
            </li>
            <li>
              <Check />
              Pensado para negocios peruanos.
            </li>
          </ul>
          <div className="auth-route">
            <Route size={72} />
            <span>
              Menos pasos.
              <br />
              <strong>Más posibilidades.</strong>
            </span>
          </div>
        </div>
        <small>Tus envíos, en orden. Tu negocio, en movimiento.</small>
      </aside>
      <section className="auth-main">
        <Link className="back-link" to="/">
          <ArrowLeft size={16} /> Volver al inicio
        </Link>
        <div className="auth-box">
          <div className="auth-mobile-logo">
            <Logo />
          </div>
          <span className="eyebrow orange-text">
            {mode === 'register' ? 'CREA TU ESPACIO' : 'BIENVENIDO A RUTANOVA'}
          </span>
          <h1>{title}</h1>
          <p>
            {mode === 'register'
              ? 'Empieza con 30 registros al mes, sin tarjeta.'
              : mode === 'login'
                ? 'Ingresa a tu cuenta y sigue avanzando.'
                : 'Te ayudamos a volver a tu espacio de trabajo.'}
          </p>
          {error && <Notice kind="error">{error}</Notice>}
          {success ? (
            <Notice kind="success">
              {mode === 'forgot' ? (
                <>
                  Si el correo tiene una cuenta, recibirás las instrucciones. En desarrollo local
                  puedes revisar la bandeja{' '}
                  <a href="/api/dev/mail" target="_blank" rel="noreferrer">
                    de pruebas
                  </a>
                  . El enlace vence en 30 minutos.
                </>
              ) : (
                <>
                  Tu contraseña fue actualizada. <Link to="/login">Iniciar sesión</Link>
                </>
              )}
            </Notice>
          ) : (
            <form onSubmit={submit} className="form-stack">
              {mode === 'register' && (
                <>
                  <Field label="Nombre del responsable">
                    <input
                      name="name"
                      autoComplete="name"
                      minLength={2}
                      maxLength={100}
                      required
                      placeholder="Tu nombre y apellido"
                    />
                  </Field>
                  <Field label="Nombre comercial">
                    <input
                      name="businessName"
                      minLength={2}
                      maxLength={120}
                      required
                      placeholder="¿Cómo se llama tu negocio?"
                    />
                  </Field>
                </>
              )}
              {mode !== 'reset' && (
                <Field label="Correo electrónico">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    placeholder="nombre@tunegocio.com"
                  />
                </Field>
              )}
              {mode !== 'forgot' && (
                <Field
                  label="Contraseña"
                  hint={
                    mode === 'login'
                      ? undefined
                      : 'Mínimo 12 caracteres. Usa una frase larga y única.'
                  }
                >
                  <div className="password-field">
                    <input
                      name="password"
                      type={show ? 'text' : 'password'}
                      minLength={12}
                      maxLength={128}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      placeholder={
                        mode === 'login' ? 'Tu contraseña' : 'Crea una contraseña segura'
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {show ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </Field>
              )}
              {mode === 'register' && (
                <>
                  <div className="form-grid">
                    <Field label="Teléfono comercial">
                      <input
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        pattern="[+0-9 ()-]{7,20}"
                        required
                        placeholder="999 123 456"
                      />
                    </Field>
                    <Field label="RUC (opcional)">
                      <input
                        name="ruc"
                        inputMode="numeric"
                        pattern="[0-9]{11}"
                        placeholder="11 dígitos"
                        maxLength={11}
                      />
                    </Field>
                  </div>
                  <label className="check-label">
                    <input type="checkbox" name="termsAccepted" required />
                    <span>
                      Acepto los{' '}
                      <Link to="/legal/terminos" target="_blank">
                        términos
                      </Link>{' '}
                      y la{' '}
                      <Link to="/legal/privacidad" target="_blank">
                        política de privacidad
                      </Link>
                      , identificados como borradores pendientes de revisión legal.
                    </span>
                  </label>
                </>
              )}
              {mode === 'login' && (
                <Link className="forgot-link" to="/recuperar">
                  Olvidé mi contraseña
                </Link>
              )}
              <button disabled={busy} className="button full" type="submit">
                {busy
                  ? 'Procesando…'
                  : mode === 'register'
                    ? 'Crear mi cuenta gratis'
                    : mode === 'login'
                      ? 'Iniciar sesión'
                      : mode === 'forgot'
                        ? 'Enviar instrucciones'
                        : 'Guardar contraseña'}
                <ArrowRight size={18} />
              </button>
            </form>
          )}
          <div className="auth-switch">
            {mode === 'register' ? (
              <>
                ¿Ya tienes una cuenta? <Link to="/login">Inicia sesión</Link>
              </>
            ) : mode === 'login' ? (
              <>
                ¿Tu negocio aún no está aquí? <Link to="/registro">Regístrate gratis</Link>
              </>
            ) : (
              <Link to="/login">Volver al inicio de sesión</Link>
            )}
          </div>
          <div className="auth-security">
            <ShieldCheck size={16} /> Sesiones protegidas. Un espacio para cada negocio.
          </div>
        </div>
      </section>
    </main>
  );
}
