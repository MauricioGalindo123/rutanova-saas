import {
  useEffect,
  useState,
  useRef,
  useId,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  LoaderCircle,
  PackageOpen,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { api, statusLabels, type Status } from './lib/api';
import { brand } from './lib/brand';
import { useFocusScope } from './lib/accessibility';
export function Logo({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <Link to="/" className={`logo ${light ? 'light' : ''}`} aria-label="RutaNova inicio">
      <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
        <rect width="40" height="40" rx="12" fill={brand.colors.orange} />
        <path
          d="M10 28V13h10a6 6 0 0 1 0 12h-4M21 20l9 9m-6 0h6v-6"
          stroke={brand.colors.white}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="28" r="2" fill={brand.colors.amber} />
      </svg>
      {!compact && (
        <span>
          Ruta<span className="logo-nova">Nova</span>
          <i>PE</i>
        </span>
      )}
    </Link>
  );
}
export function Spinner({ fullscreen = false }: { fullscreen?: boolean }) {
  return (
    <div className={'loading rn-loader' + (fullscreen ? ' is-fullscreen' : '')} role="status">
      <div className="rn-loader-road" aria-hidden="true">
        <span className="rn-loader-pin start" />
        <span className="rn-loader-line" />
        <span className="rn-loader-pin end" />
        <span className="rn-loader-truck">
          <svg viewBox="0 0 48 32" width="48" height="32" fill="none">
            <rect x="2" y="6" width="26" height="18" rx="4" fill={brand.colors.orange} />
            <path d="M28 12h9l7 7v5H28z" fill={brand.colors.graphite} />
            <path d="M31 14h5l4 5h-9z" fill={brand.colors.amber} />
            <circle cx="11" cy="26" r="4" fill={brand.colors.graphite} />
            <circle cx="11" cy="26" r="1.6" fill={brand.colors.white} />
            <circle cx="36" cy="26" r="4" fill={brand.colors.graphite} />
            <circle cx="36" cy="26" r="1.6" fill={brand.colors.white} />
            <path
              d="M8 12h12M8 17h8"
              stroke={brand.colors.white}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </div>
      <LoaderCircle className="spin rn-loader-fallback" size={26} aria-hidden="true" />
      <span>Cargando información…</span>
    </div>
  );
}
/** Anima un número desde 0 hasta su valor. Con movimiento reducido lo muestra directo. */
export function CountUp({
  value,
  pad = 0,
  duration = 900,
}: {
  value: number;
  pad?: number;
  duration?: number;
}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);
  return <>{pad ? String(shown).padStart(pad, '0') : shown}</>;
}
/**
 * Muestra con una transición suave los elementos con data-reveal cuando entran en pantalla.
 * Sin IntersectionObserver o con movimiento reducido se muestran de inmediato.
 */
export function useReveal(key: unknown = null) {
  useEffect(() => {
    const items = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-in)'));
    if (
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      items.forEach((item) => item.classList.add('is-in'));
      return;
    }
    document.documentElement.classList.add('rn-reveal-ready');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [key]);
}
export function Notice({
  children,
  kind = 'info',
}: {
  children: ReactNode;
  kind?: 'info' | 'error' | 'success';
}) {
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {kind === 'error' ? (
        <AlertCircle size={18} />
      ) : kind === 'success' ? (
        <CheckCircle2 size={18} />
      ) : (
        <PackageOpen size={18} />
      )}
      <div>{children}</div>
    </div>
  );
}
export function Field({
  label,
  children,
  hint,
  error,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  error?: string;
}) {
  const id = useId();
  const control =
    isValidElement(children) &&
    typeof children.type === 'string' &&
    ['input', 'select', 'textarea'].includes(children.type)
      ? cloneElement(children as ReactElement<Record<string, unknown>>, {
          'aria-labelledby': id,
          'aria-describedby':
            [hint ? id + '-hint' : '', error ? id + '-error' : ''].filter(Boolean).join(' ') ||
            undefined,
          'aria-invalid': error ? true : undefined,
        })
      : children;
  return (
    <label className="field">
      <span id={id}>{label}</span>
      {control}
      {hint && <small id={id + '-hint'}>{hint}</small>}
      {error && (
        <small className="v2-field-error" id={id + '-error'}>
          {error}
        </small>
      )}
    </label>
  );
}
export function Badge({ status }: { status: Status }) {
  return (
    <span className={`badge ${status}`}>
      <i />
      {statusLabels[status]}
    </span>
  );
}
export function Empty({
  title = 'Todo listo para tu primer envío',
  description = 'Comparte tu formulario con un cliente. Sus datos aparecerán aquí.',
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <span className="empty-orbit" aria-hidden="true" />
        <PackageOpen size={32} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function PageTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const scope = useRef<HTMLDivElement>(null);
  useFocusScope(scope, true, onClose);
  return (
    <div className="modal-backdrop" ref={scope} onClick={onClose}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-heading">
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Cerrar diálogo">
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api<T>(path, { signal: controller.signal })
      .then((v) => {
        if (alive) {
          setData(v);
          setLoadedPath(path);
        }
      })
      .catch((e) => {
        if (alive && e.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [path, tick]);
  return {
    data: loadedPath === path ? data : null,
    error: path ? error : '',
    loading: !!path && loading,
    reload: () => setTick((t) => t + 1),
    setData,
  };
}
export function ExternalArrow() {
  return <ArrowUpRight size={16} />;
}

export function useDebouncedValue<T>(value: T, delay = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
