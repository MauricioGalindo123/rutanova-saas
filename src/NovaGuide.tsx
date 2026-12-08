import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Lightbulb, Map as MapIcon, RefreshCw, X } from 'lucide-react';

/** Robot "Nova": la mascota que guía y aconseja dentro del panel. Dibujo original en SVG. */
export function NovaBot({ size = 56, waving = false }: { size?: number; waving?: boolean }) {
  return (
    <svg
      className={'nova-bot' + (waving ? ' is-waving' : '')}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <path
        className="nova-antenna-stick"
        d="M32 11V5"
        stroke="#111827"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle className="nova-antenna" cx="32" cy="4.5" r="3.4" fill="#F97316" />
      <rect x="6" y="22" width="5.5" height="13" rx="2.75" fill="#F97316" />
      <rect x="52.5" y="22" width="5.5" height="13" rx="2.75" fill="#F97316" />
      <rect
        x="10"
        y="10"
        width="44"
        height="35"
        rx="15"
        fill="#FFFFFF"
        stroke="#E5E7EB"
        strokeWidth="1.5"
      />
      <rect x="16" y="18" width="32" height="19" rx="9.5" fill="#111827" />
      <g className="nova-eyes">
        <ellipse cx="25.5" cy="26.5" rx="3.3" ry="3.8" fill="#FBBF24" />
        <ellipse cx="38.5" cy="26.5" rx="3.3" ry="3.8" fill="#FBBF24" />
      </g>
      <path d="M28.5 32.2q3.5 2.6 7 0" stroke="#FBBF24" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="20" y="47" width="24" height="13" rx="6.5" fill="#F97316" />
      <path
        d="M27 51.5h7a2.5 2.5 0 0 1 0 5h-2"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        className="nova-arm"
        d="M44 52l7-6"
        stroke="#F97316"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M20 52l-6-3" stroke="#F97316" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

type Step = { target?: string; title: string; text: string; adminOnly?: boolean };

const tourSteps: Step[] = [
  {
    title: '¡Hola! Soy Nova 👋',
    text: 'Te acompaño en tu panel. En menos de un minuto te muestro dónde está todo para que despaches tus pedidos sin enredos.',
  },
  {
    target: 'copy-link',
    title: 'Todo empieza con tu enlace',
    text: 'Copia este enlace y compártelo por WhatsApp o en tu Instagram. Tus clientes llenan sus datos de envío solos, sin que tengas que pedírselos uno por uno.',
  },
  {
    target: 'stats',
    title: 'Tus pedidos, por estado',
    text: 'Cada pedido avanza de Recibido a Despachado. Aquí ves de un vistazo cuántos tienes en cada paso.',
  },
  {
    target: 'nav-envios',
    title: 'Envíos: tu bandeja de pedidos',
    text: 'Aquí llega cada registro. Búscalo, revisa los datos y muévelo de estado mientras lo preparas.',
  },
  {
    target: 'nav-formularios',
    title: 'Tu formulario, con tu marca',
    text: 'Revisa cómo lo ven tus clientes y ábrelo para hacer una prueba antes de compartirlo.',
  },
  {
    target: 'nav-etiquetas',
    title: 'Etiquetas en segundos',
    text: 'Elige varios pedidos y descarga sus etiquetas en PDF, en formato térmico o A4.',
  },
  {
    target: 'nav-configuracion',
    adminOnly: true,
    title: 'Configura tu negocio',
    text: 'Sube tu logo, elige tus transportistas y define tus días de despacho y de delivery.',
  },
  {
    target: 'plan-meter',
    title: 'Tu consumo del mes',
    text: 'Aquí ves cuántos pedidos llevas este mes y qué incluye tu plan.',
  },
  {
    target: 'nova',
    title: 'Estoy aquí cuando me necesites',
    text: 'Tócame en cualquier pantalla y te daré consejos para esa sección. ¡A despachar!',
  },
];

const tips: Record<string, string[]> = {
  '': [
    'Fija tu enlace en tu WhatsApp Business o en la bio de Instagram: tus clientes lo encontrarán siempre a la mano.',
    'Revisa "Próximos despachos" cada mañana para saber qué preparar primero.',
    'Haz un pedido de prueba con tu propio formulario: así sabes exactamente qué verán tus clientes.',
  ],
  envios: [
    'Cambia a la vista Tablero para mover pedidos de estado de un vistazo.',
    'Filtra por transportista para preparar juntos todos los paquetes de la misma agencia.',
    'Exporta a Excel con los filtros activos para tu control del día.',
  ],
  formularios: [
    'Abre tu formulario como si fueras cliente y llénalo una vez: es la mejor forma de detectar dudas.',
    'Con tu logo y tu nombre comercial, tus clientes confían más al dejar sus datos.',
  ],
  transportistas: [
    'Busca por distrito para confirmar que tu cliente eligió la agencia correcta.',
    'Las agencias abren y cierran sedes: revisa el directorio antes de despachar a un destino nuevo.',
  ],
  etiquetas: [
    'Puedes seleccionar pedidos de varias páginas: la selección se conserva.',
    'Usa formato térmico si tienes ticketera; A4 si imprimes en una impresora común.',
  ],
  exportaciones: ['Exporta tus registros al cerrar el mes para cuadrar con tus ventas.'],
  estadisticas: ['Fíjate qué días recibes más pedidos y organiza tu despacho según eso.'],
  usuarios: ['Agrega como colaborador a quien empaca o despacha: solo verá lo que tú autorices.'],
  suscripcion: [
    'Con Pro no tienes límite mensual de pedidos y sumas etiquetas, exportaciones y estadísticas.',
  ],
  configuracion: [
    'Activa el resumen por WhatsApp para que tu cliente te confirme el pedido al terminar el formulario.',
    'Define tus días y hora límite de despacho: tus clientes solo podrán elegir fechas que sí atiendes.',
  ],
  privacidad: ['Aquí atiendes las solicitudes de tus clientes sobre sus datos personales.'],
};

function section(pathname: string) {
  return pathname.replace(/^\/app\/?/, '').split('/')[0] ?? '';
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
}

function visibleTarget(name: string) {
  const el = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  // Fuera de pantalla (por ejemplo, el menú lateral cerrado en celular).
  if (rect.right <= 0 || rect.left >= window.innerWidth) return null;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || el.closest('[inert]')) return null;
  return el;
}

export default function NovaGuide({
  userId,
  userName,
  isAdmin,
}: {
  userId: string;
  userName: string;
  isAdmin: boolean;
}) {
  const storageKey = 'rutanova:nova:' + userId;
  const location = useLocation();
  const navigate = useNavigate();
  const current = section(location.pathname);
  const pageTips = useMemo(() => tips[current] ?? tips[''], [current]);
  const [open, setOpen] = useState(false);
  const [tipIndex, setTipIndex] = useState(0);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [tour, setTour] = useState<number | null>(null);
  const steps = useMemo(() => tourSteps.filter((s) => isAdmin || !s.adminOnly), [isAdmin]);

  useEffect(() => setTipIndex(0), [current]);

  // Primera visita: el tour arranca solo en el Inicio.
  useEffect(() => {
    let done = false;
    try {
      done = localStorage.getItem(storageKey) === 'tour-done';
    } catch {
      done = true;
    }
    if (done || current !== '') return;
    const timer = window.setTimeout(() => setTour(0), 1100);
    return () => window.clearTimeout(timer);
    // Solo al montar: no relanzar al navegar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishTour = useCallback(() => {
    setTour(null);
    try {
      localStorage.setItem(storageKey, 'tour-done');
    } catch {
      /* almacenamiento no disponible: no se recuerda */
    }
  }, [storageKey]);

  function startTour() {
    setOpen(false);
    if (current !== '') navigate('/app');
    window.setTimeout(() => setTour(0), current !== '' ? 450 : 50);
  }

  function toggle() {
    setOpen((value) => !value);
    setSeen((value) => new Set(value).add(current));
  }

  const hasNews = !seen.has(current) && tour === null;

  return (
    <>
      <div className={'nova-dock' + (open ? ' is-open' : '')}>
        {open && (
          <section className="nova-panel" role="dialog" aria-label="Consejos de Nova">
            <header>
              <NovaBot size={42} waving />
              <div>
                <strong>
                  {greeting()}, {userName}
                </strong>
                <small>Nova · tu guía en RutaNova</small>
              </div>
              <button
                className="nova-icon"
                onClick={() => setOpen(false)}
                aria-label="Cerrar consejos"
              >
                <X size={16} />
              </button>
            </header>
            <div className="nova-tip" key={current + tipIndex}>
              <span>
                <Lightbulb size={15} /> Consejo para esta sección
              </span>
              <p>{pageTips[tipIndex % pageTips.length]}</p>
            </div>
            <div className="nova-actions">
              {pageTips.length > 1 && (
                <button className="nova-link" onClick={() => setTipIndex((i) => i + 1)}>
                  <RefreshCw size={14} /> Otro consejo
                </button>
              )}
              <button className="nova-cta" onClick={startTour}>
                <MapIcon size={15} /> Ver el tour del panel
              </button>
            </div>
          </section>
        )}
        <button
          className="nova-launcher"
          data-tour="nova"
          onClick={toggle}
          aria-expanded={open}
          aria-label={open ? 'Cerrar a Nova' : 'Abrir a Nova, tu guía'}
        >
          <NovaBot size={50} />
          {hasNews && !open && <span className="nova-ping" aria-hidden="true" />}
        </button>
      </div>
      {tour !== null && <Tour steps={steps} index={tour} onIndex={setTour} onClose={finishTour} />}
    </>
  );
}

function Tour({
  steps,
  index,
  onIndex,
  onClose,
}: {
  steps: Step[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}) {
  const step = steps[index];
  const [rect, setRect] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ w: 340, h: 200 });

  // Si el objetivo no está visible (por ejemplo, menú oculto en celular), se salta el paso.
  useEffect(() => {
    if (!step?.target) return;
    if (!visibleTarget(step.target)) {
      const forward = steps.findIndex(
        (s, i) => i > index && (!s.target || visibleTarget(s.target)),
      );
      if (forward === -1) onClose();
      else onIndex(forward);
    }
  }, [step, index, steps, onIndex, onClose]);

  const measure = useCallback(() => {
    const el = step?.target ? visibleTarget(step.target) : null;
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    const el = step?.target ? visibleTarget(step.target) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 70 || r.bottom > window.innerHeight - 40)
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    measure();
    const again = window.setTimeout(measure, 380);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(again);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure, step]);

  useLayoutEffect(() => {
    if (card.current) setCardSize({ w: card.current.offsetWidth, h: card.current.offsetHeight });
    card.current?.focus();
  }, [index]);

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') next();
      if (event.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  function next() {
    if (index >= steps.length - 1) onClose();
    else onIndex(index + 1);
  }

  if (!step) return null;
  const pad = 8;
  const gap = 16;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let style: CSSProperties;
  if (!rect) {
    style = { left: Math.max(12, (vw - cardSize.w) / 2), top: Math.max(12, (vh - cardSize.h) / 2) };
  } else if (rect.right + gap + cardSize.w < vw - 12) {
    style = {
      left: rect.right + pad + gap,
      top: Math.min(
        Math.max(12, rect.top + rect.height / 2 - cardSize.h / 2),
        vh - cardSize.h - 12,
      ),
    };
  } else if (rect.left - gap - cardSize.w > 12) {
    style = {
      left: rect.left - pad - gap - cardSize.w,
      top: Math.min(
        Math.max(12, rect.top + rect.height / 2 - cardSize.h / 2),
        vh - cardSize.h - 12,
      ),
    };
  } else {
    const below = rect.bottom + pad + gap;
    style = {
      left: Math.min(
        Math.max(12, rect.left + rect.width / 2 - cardSize.w / 2),
        vw - cardSize.w - 12,
      ),
      top: below + cardSize.h < vh - 12 ? below : Math.max(12, rect.top - pad - gap - cardSize.h),
    };
  }

  return (
    <div className="nova-tour" role="dialog" aria-modal="true" aria-label="Tour de RutaNova">
      <button
        className="nova-tour-shade"
        onClick={onClose}
        aria-label="Salir del tour"
        tabIndex={-1}
      />
      {rect ? (
        <div
          className="nova-spotlight"
          style={{
            left: rect.left - pad,
            top: rect.top - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      ) : (
        <div className="nova-spotlight is-empty" />
      )}
      <div className="nova-tour-card" style={style} ref={card} tabIndex={-1} key={index}>
        <div className="nova-tour-head">
          <NovaBot size={46} waving={index === 0 || index === steps.length - 1} />
          <span>
            Paso {index + 1} de {steps.length}
          </span>
          <button className="nova-icon" onClick={onClose} aria-label="Cerrar tour">
            <X size={16} />
          </button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div className="nova-progress" aria-hidden="true">
          {steps.map((s, i) => (
            <i key={s.title} className={i <= index ? 'on' : ''} />
          ))}
        </div>
        <div className="nova-tour-actions">
          {index === 0 ? (
            <button className="nova-link" onClick={onClose}>
              Ahora no
            </button>
          ) : (
            <button className="nova-link" onClick={() => onIndex(index - 1)}>
              <ArrowLeft size={14} /> Atrás
            </button>
          )}
          <button className="nova-cta" onClick={next}>
            {index === 0 ? 'Empezar' : index === steps.length - 1 ? '¡Listo!' : 'Siguiente'}
            {index < steps.length - 1 && <ArrowRight size={15} />}
          </button>
        </div>
      </div>
    </div>
  );
}
