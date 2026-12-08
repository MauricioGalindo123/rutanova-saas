import { useEffect, useState } from 'react';

const messages = [
  'Ordenando tus pedidos…',
  'Ubicando agencias…',
  'Preparando etiquetas…',
  '¡Listo para despachar!',
];

/**
 * Pantalla de carga de marca. Se muestra al abrir la app con una duración mínima para que
 * se lea (más larga la primera vez de la sesión) y sale con un telón hacia arriba.
 */
export default function BootSplash() {
  const reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [firstVisit] = useState(() => {
    try {
      return sessionStorage.getItem('rutanova:boot') !== 'seen';
    } catch {
      return true;
    }
  });
  // Los clientes que abren un formulario o un seguimiento no esperan: carga breve.
  const customerPage =
    typeof window !== 'undefined' && /^\/(form|seguimiento)\//.test(window.location.pathname);
  const total = reduced ? 400 : customerPage ? 600 : firstVisit ? 2300 : 1100;
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<'run' | 'exit' | 'done'>('run');

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    let frame = 0;
    const start = performance.now();
    const tick = (time: number) => {
      const t = Math.min(1, (time - start) / total);
      setProgress(Math.round(100 * (1 - Math.pow(1 - t, 2.2))));
      if (t < 1) frame = requestAnimationFrame(tick);
      else {
        try {
          sessionStorage.setItem('rutanova:boot', 'seen');
        } catch {
          /* sin almacenamiento */
        }
        setPhase('exit');
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [total]);

  useEffect(() => {
    if (phase !== 'exit') return;
    const timer = window.setTimeout(
      () => {
        document.body.style.overflow = '';
        setPhase('done');
      },
      reduced ? 50 : 850,
    );
    return () => window.clearTimeout(timer);
  }, [phase, reduced]);

  if (phase === 'done') return null;
  const message =
    messages[Math.min(messages.length - 1, Math.floor((progress / 100) * messages.length))];
  return (
    <div
      className={'rn-splash' + (phase === 'exit' ? ' is-exit' : '')}
      role="status"
      aria-label="Cargando RutaNova"
    >
      <div className="rn-splash-glow" aria-hidden="true" />
      <div className="rn-splash-grid" aria-hidden="true" />
      <div className="rn-splash-center">
        <div className="rn-splash-logo" aria-hidden="true">
          <span className="rn-splash-ring" />
          <span className="rn-splash-ring two" />
          <svg viewBox="0 0 40 40" fill="none">
            <rect width="40" height="40" rx="12" fill="#F97316" />
            <path
              className="rn-splash-mark"
              d="M10 28V13h10a6 6 0 0 1 0 12h-4M21 20l9 9m-6 0h6v-6"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="12" cy="28" r="2" fill="#FBBF24" />
          </svg>
        </div>
        <h1 className="rn-splash-name">
          Ruta<span>Nova</span>
        </h1>
        <p className="rn-splash-slogan">Tus envíos, en orden.</p>
        <svg className="rn-splash-route" viewBox="0 0 320 70" fill="none" aria-hidden="true">
          <path
            className="rn-splash-path-bg"
            d="M12 52 C 60 52, 70 18, 118 20 S 190 58, 230 44 S 290 14, 308 18"
          />
          <path
            className="rn-splash-path"
            d="M12 52 C 60 52, 70 18, 118 20 S 190 58, 230 44 S 290 14, 308 18"
            pathLength={100}
            style={{ strokeDashoffset: 100 - progress }}
          />
          {[
            [12, 52, 0],
            [118, 20, 34],
            [230, 44, 70],
            [308, 18, 99],
          ].map(([x, y, at]) => (
            <g key={x} className={'rn-splash-stop' + (progress >= at ? ' on' : '')}>
              <circle cx={x} cy={y} r="9" />
              <circle cx={x} cy={y} r="4" />
            </g>
          ))}
        </svg>
        <div className="rn-splash-meta">
          <span key={message}>{message}</span>
          <strong>{progress}%</strong>
        </div>
      </div>
    </div>
  );
}
