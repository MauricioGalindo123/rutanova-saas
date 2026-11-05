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
export function Spinner() {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={26} />
      <span>Cargando información…</span>
    </div>
  );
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
