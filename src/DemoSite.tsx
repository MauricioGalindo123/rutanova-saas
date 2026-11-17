import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes, Link, useParams } from 'react-router-dom';
import DemoShowcase from './DemoShowcase';
import PublicForm from './PublicForm';
import LegalPage from './LegalPage';
import { Logo, Notice, Spinner } from './components';
import { api, json } from './lib/api';
import { DEMO_SLUG } from '../shared/demo';
interface DemoSession {
  authorized: boolean;
  expiresAt: string;
  remaining: number;
}
let inviteInMemory: string | null = null;
// The fragment is never part of HTTP requests and is removed before mounting Turnstile.
export function captureDemoInvitation() {
  const fragment = new URLSearchParams(location.hash.slice(1));
  inviteInMemory = fragment.get('invite');
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);
}
function DemoForm() {
  const [session, setSession] = useState<DemoSession | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  async function refresh() {
    try {
      setSession(await api<DemoSession>('/api/demo/session'));
      setError('');
    } catch {
      setSession(null);
      setError(
        'Necesitas una invitación vigente para probar este formulario. Solicítala al operador de RutaNova.',
      );
    }
  }
  useEffect(() => {
    let alive = true;
    async function start() {
      try {
        const invitation = inviteInMemory;
        inviteInMemory = null;
        if (invitation) {
          await api('/api/demo/exchange', { method: 'POST', body: json({ invitation }) });
          try {
            for (const suffix of [':reference', ':deliveryMethod', ':retry'])
              sessionStorage.removeItem('rutanova:public:' + DEMO_SLUG + suffix);
          } catch {
            /* Private storage may be unavailable. */
          }
        }
        if (alive) await refresh();
      } catch {
        if (alive)
          setError('La invitación no es válida, venció o ya fue utilizada. Solicita una nueva.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    void start();
    return () => {
      alive = false;
    };
  }, []);
  if (loading) return <Spinner />;
  if (!session)
    return (
      <main className="public-page">
        <div className="public-card">
          <Logo />
          <Link className="button secondary small" to="/">
            Volver al recorrido de ejemplo
          </Link>
          <h1>Demostración de RutaNova</h1>
          <Notice>{error}</Notice>
          <p>Acceso por invitación individual, sin credenciales administrativas.</p>
          <a
            className="button"
            href="https://wa.me/51924868826"
            target="_blank"
            rel="noopener noreferrer"
          >
            Solicitar una demostración
          </a>
        </div>
      </main>
    );
  return (
    <>
      <div className="demo-session-banner" role="status">
        DEMO · Solo datos ficticios · {session.remaining} registros disponibles de cinco. Invitación
        de hasta 24 horas. <Link to="/">Volver al recorrido de ejemplo</Link>
      </div>
      <PublicForm demoMode onDemoRegistered={() => void refresh()} />
    </>
  );
}
function DemoRoute() {
  const { slug } = useParams();
  // PublicForm shares the SaaS router contract and reads this validated parameter.
  return slug === DEMO_SLUG ? (
    <DemoForm />
  ) : (
    <main>
      <h1>Página no disponible</h1>
    </main>
  );
}
export default function DemoSite() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DemoShowcase />} />
        <Route path="/form/:slug" element={<DemoRoute />} />
        <Route path="/legal/:document" element={<LegalPage publicMode />} />
        <Route
          path="*"
          element={
            <main>
              <h1>Página no disponible</h1>
            </main>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
