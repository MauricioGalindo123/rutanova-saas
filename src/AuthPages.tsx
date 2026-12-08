import { useState, useEffect, type FormEvent } from 'react';
import { TurnstileChallenge } from './TurnstileChallenge';
import { Link, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  ArrowLeft,
  Check,
  ShieldCheck,
  Eye,
  EyeOff,
  Route,
  ClipboardList,
  Package,
  Truck,
} from 'lucide-react';
import { NovaBot } from './NovaGuide';
import { Logo, Field, Notice, useLoad } from './components';
import type { LegalPacket } from './ApprovedLegalDocument';
import { api, json, ApiError } from './lib/api';
import { useAuth } from './context';
export function AuthPage({ mode }: { mode: 'login' | 'register' | 'forgot' | 'reset' }) {
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState('');
  const [productionStatus, setProductionStatus] = useState<{
    beta?: boolean;
    verification?: boolean;
    commercial?: boolean;
    turnstileSiteKey?: string;
    pilotDays?: number;
  }>({});
  const [challenge, setChallenge] = useState('');
  const [challengeAttempt, setChallengeAttempt] = useState(0);
  const challengeRequired = Boolean(
    import.meta.env.VITE_PRODUCTION_APP === 'true' ||
    productionStatus.beta ||
    productionStatus.verification ||
    productionStatus.commercial,
  );
  const legal = useLoad<LegalPacket>(
    mode === 'register' && challengeRequired ? '/api/legal/documents' : null,
  );
  useEffect(() => {
    if (mode !== 'register') return;
    let alive = true;
    api<typeof productionStatus>('/api/production/status')
      .then((data) => {
        if (alive) setProductionStatus(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [mode]);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh } = useAuth();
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
        const registration = await api<{
          requiresVerification: boolean;
          email: string;
          emailDelivered?: boolean;
        }>('/api/register', {
          method: 'POST',
          body: json({
            ...d,
            termsAccepted: d.termsAccepted === 'on',
            ...(challengeRequired && legal.data
              ? {
                  legalVersion: legal.data.version,
                  legalDigest: legal.data.digest,
                  dpaAccepted: d.dpaAccepted === 'on',
                  authorityConfirmed: d.dpaAccepted === 'on',
                }
              : {}),
            ...(challengeRequired ? { turnstileToken: challenge } : {}),
          }),
        });
        navigate(
          '/verificar-correo?email=' +
            encodeURIComponent(registration.email || String(d.email)) +
            (registration.emailDelivered === false ? '&delivery=pending' : ''),
        );
      } else if (mode === 'login') {
        await api('/api/auth/sign-in/email', {
          method: 'POST',
          body: json({ email: d.email, password: d.password }),
        });
        await refresh();
        const phase = await api<{ verification?: boolean }>('/api/production/status').catch(
          () => null,
        );
        if (!phase && import.meta.env.VITE_PRODUCTION_APP === 'true')
          throw new Error('No se pudo comprobar el acceso. Intenta iniciar sesión nuevamente.');
        const target = location.state?.returnTo;
        navigate(
          phase?.verification
            ? '/comprobacion'
            : typeof target === 'string' &&
                /^\/app(?:\/|\?|$)/.test(target) &&
                !target.includes('\\')
              ? target
              : '/app',
          { replace: true },
        );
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
      if (mode === 'register' && challengeRequired) {
        setChallenge('');
        setChallengeAttempt((value) => value + 1);
      }
      if (
        e instanceof ApiError &&
        mode === 'login' &&
        (e.status === 401 || e.code === 'EMAIL_NOT_VERIFIED' || e.status === 403)
      )
        setVerificationEmail(String(d.email || ''));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={'auth-page rn-auth is-' + mode}>
      <aside className="auth-aside">
        <div className="rn-auth-aurora" aria-hidden="true">
          <i />
          <i />
        </div>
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
          <div className="rn-auth-stack" aria-hidden="true">
            {[
              {
                icon: ClipboardList,
                title: 'Pedido recibido',
                text: 'Arequipa · Shalom',
                cls: 'one',
              },
              { icon: Package, title: 'Empaquetado', text: 'Trujillo · Olva Courier', cls: 'two' },
              { icon: Truck, title: 'Despachado', text: 'Cusco · Marvisur', cls: 'three' },
            ].map((card) => (
              <div key={card.cls} className={'rn-auth-card ' + card.cls}>
                <span>
                  <card.icon size={17} />
                </span>
                <div>
                  <strong>{card.title}</strong>
                  <small>{card.text}</small>
                </div>
                <Check size={16} />
              </div>
            ))}
          </div>
          <div className="auth-route">
            <Route size={72} />
            <span>
              Menos pasos.
              <br />
              <strong>Más posibilidades.</strong>
            </span>
          </div>
        </div>
        <div className="rn-auth-nova" aria-hidden="true">
          <NovaBot size={58} waving />
          <p>
            {mode === 'register'
              ? '¡Bienvenido! Te acompaño en tus primeros envíos.'
              : mode === 'login'
                ? '¡Hola de nuevo! Tus pedidos te esperan.'
                : 'Tranquilo, recuperamos tu acceso en un momento.'}
          </p>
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
              ? productionStatus.verification
                ? 'Prueba de acceso disponible sólo para cuentas autorizadas. El registro general permanece cerrado.'
                : productionStatus.beta
                  ? `Piloto gratuito de ${productionStatus.pilotDays || 14} días, disponible por invitación y sin cobros.`
                  : 'Empieza con el plan gratuito, sin tarjeta.'
              : mode === 'login'
                ? 'Ingresa a tu cuenta y sigue avanzando.'
                : 'Te ayudamos a volver a tu espacio de trabajo.'}
          </p>
          {error && <Notice kind="error">{error}</Notice>}
          {verificationEmail && (
            <Link
              className="text-link"
              to={'/verificar-correo?email=' + encodeURIComponent(verificationEmail)}
            >
              Verificar mi correo o reenviar el enlace
            </Link>
          )}
          {success ? (
            <Notice kind="success">
              {mode === 'forgot' ? (
                <>
                  Si el correo tiene una cuenta, recibirás las instrucciones. El enlace vence en 30
                  minutos.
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
                      {challengeRequired
                        ? '.'
                        : ', identificados como borradores pendientes de revisión legal.'}
                    </span>
                  </label>
                  {challengeRequired && (
                    <>
                      {legal.error && (
                        <Notice kind="error">
                          No se pudieron cargar los documentos. Reintenta antes de crear la cuenta.
                        </Notice>
                      )}
                      <label className="check-label">
                        <input type="checkbox" name="dpaAccepted" required disabled={!legal.data} />
                        <span>
                          Declaro que represento al negocio y acepto específicamente el{' '}
                          <Link to="/legal/tratamiento" target="_blank">
                            acuerdo de tratamiento de datos
                          </Link>
                          .{' '}
                          {legal.data
                            ? 'Versión: ' + legal.data.version + '.'
                            : 'Cargando documentos…'}
                        </span>
                      </label>
                    </>
                  )}
                </>
              )}
              {mode === 'register' && challengeRequired && productionStatus.turnstileSiteKey && (
                <TurnstileChallenge
                  key={challengeAttempt}
                  siteKey={productionStatus.turnstileSiteKey}
                  action="registration"
                  onToken={setChallenge}
                />
              )}
              {mode === 'login' && (
                <Link className="forgot-link" to="/recuperar">
                  Olvidé mi contraseña
                </Link>
              )}
              <button
                disabled={
                  busy || (mode === 'register' && challengeRequired && (!challenge || !legal.data))
                }
                className="button full"
                type="submit"
              >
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

export function EmailVerificationPage() {
  const [params] = useSearchParams();
  const verified = params.get('verified') === '1';
  const deliveryPending = params.get('delivery') === 'pending';
  const [email, setEmail] = useState(params.get('email') || '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(
    params.has('error') ? 'El enlace no es válido o ha vencido. Solicita uno nuevo.' : '',
  );
  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSent(false);
    try {
      await api('/api/auth/send-verification-email', {
        method: 'POST',
        body: json({ email, callbackURL: window.location.origin + '/verificar-correo?verified=1' }),
      });
      setSent(true);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page verification-page">
      <section className="auth-main">
        <div className="auth-box">
          <Logo />
          <h1>{verified ? 'Tu correo está verificado.' : 'Verifica tu correo.'}</h1>
          <p>
            {verified
              ? 'Ya puedes iniciar sesión y acceder a tu negocio.'
              : deliveryPending
                ? 'Tu cuenta quedó registrada. El envío del enlace de activación está pendiente de habilitación por el operador. No necesitas repetir el registro.'
                : 'Si corresponde, recibirás instrucciones de activación. Revisa también spam; no se inicia sesión antes de verificar el correo.'}
          </p>
          {verified ? (
            <Link className="button full" to="/login">
              Iniciar sesión
            </Link>
          ) : (
            <>
              {error && <Notice kind="error">{error}</Notice>}
              {sent && (
                <Notice kind="success">
                  Si hay una cuenta pendiente para este correo, recibirás un nuevo enlace de
                  activación.
                </Notice>
              )}
              <form className="form-stack" onSubmit={resend}>
                <Field label="Correo electrónico">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </Field>
                <button className="button full" disabled={busy}>
                  {busy ? 'Enviando…' : 'Reenviar enlace de activación'}
                </button>
              </form>
              <p>
                El enlace tiene vencimiento. Si no llega, revisa spam o vuelve a solicitarlo después
                de unos minutos.
              </p>
              <Link className="text-link" to="/login">
                Volver al inicio de sesión
              </Link>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
