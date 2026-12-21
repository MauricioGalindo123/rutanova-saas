import { publicAppOrigin } from '../shared/production-domains';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Save,
  Upload,
  Building2,
  MessageCircle,
  Truck,
  CalendarDays,
  Bike,
  Paintbrush,
  Image,
  Bell,
  ShieldCheck,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react';
import { defaultReminders } from '../shared/operations';
import { defaultFulfillment, deliveryZoneEnabled } from '../shared/fulfillment';
import TenantCatalogPanel from './TenantCatalogPanel';
import ReminderSettingsEditor from './ReminderSettingsEditor';
import FulfillmentSettingsEditor from './FulfillmentSettingsEditor';
import { useAuth } from './context';
import { Field, Notice, PageTitle, useLoad } from './components';
import { api, json, ApiError, type Carrier } from './lib/api';
import './settings-page.css';

type SectionId =
  | 'business'
  | 'contact'
  | 'carriers'
  | 'agency-calendar'
  | 'delivery'
  | 'delivery-calendar'
  | 'form'
  | 'logo'
  | 'reminders'
  | 'privacy';
type SettingsControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const titles: Record<SectionId, string> = {
  business: 'Información del negocio',
  contact: 'Contacto y WhatsApp',
  carriers: 'Transportistas',
  'agency-calendar': 'Calendario de agencias',
  delivery: 'Delivery y cobertura',
  'delivery-calendar': 'Calendario de delivery',
  form: 'Personalización del formulario',
  logo: 'Logo del negocio',
  reminders: 'Recordatorios',
  privacy: 'Privacidad y opciones avanzadas',
};

function SettingsSection({
  id,
  icon: Icon,
  description,
  summary,
  open,
  error,
  onOpenChange,
  children,
}: {
  id: SectionId;
  icon: LucideIcon;
  description: string;
  summary?: string;
  open: boolean;
  error?: string;
  onOpenChange: (id: SectionId, open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <details
      className={'panel rn-settings-section' + (error ? ' has-error' : '')}
      data-settings-section={id}
      open={open}
    >
      <summary
        onClick={(event) => {
          event.preventDefault();
          onOpenChange(id, !open);
        }}
        aria-label={titles[id]}
        aria-describedby={
          'settings-' + id + '-description' + (error ? ' settings-' + id + '-error' : '')
        }
      >
        <span className="rn-settings-icon">
          <Icon size={20} aria-hidden="true" />
        </span>
        <span className="rn-settings-section-copy">
          <strong>{titles[id]}</strong>
          <span id={'settings-' + id + '-description'}>{description}</span>
          {summary && <small>{summary}</small>}
        </span>
        <ChevronDown className="rn-settings-chevron" size={19} aria-hidden="true" />
      </summary>
      <div className="rn-settings-section-body">
        {error && (
          <p id={'settings-' + id + '-error'} className="rn-settings-section-error" role="alert">
            {error}
          </p>
        )}
        {children}
      </div>
    </details>
  );
}

function issueSection(path: (string | number)[]): SectionId | undefined {
  const field = String(path[0] || '');
  if (field === 'fulfillment') {
    if (path[1] === 'dispatchSchedule') return 'agency-calendar';
    if (path[1] === 'whatsapp') return 'contact';
    if (path[1] === 'delivery') return path[2] === 'schedule' ? 'delivery-calendar' : 'delivery';
  }
  if (['name', 'legalName', 'ruc', 'senderAddress'].includes(field)) return 'business';
  if (['phone', 'publicEmail', 'showPublicAddress'].includes(field)) return 'contact';
  if (field === 'slug') return 'form';
  if (field === 'enabledCarriers') return 'carriers';
  if (field === 'reminders') return 'reminders';
  if (field === 'retentionDays') return 'privacy';
}

export default function SettingsPage() {
  const { session, refresh } = useAuth();
  const tenant = session!.tenant;
  const generatedId = useId().replace(/:/g, '');
  const formId = 'rn-settings-' + generatedId;
  const logoFormId = formId + '-logo';
  const root = useRef<HTMLDivElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);
  const focusQueued = useRef(false);
  const [enabled, setEnabled] = useState(tenant.enabledCarriers);
  const [fulfillment, setFulfillment] = useState(tenant.fulfillment || defaultFulfillment());
  const [reminders, setReminders] = useState(tenant.reminders || defaultReminders());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [logoVersion, setLogoVersion] = useState(0);
  const [openSections, setOpenSections] = useState<Set<SectionId>>(() => new Set(['business']));
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<SectionId, string>>>({});
  const catalog = useLoad<{
    carriers: (Carrier & { selectable?: boolean; unavailableReason?: string })[];
  }>('/api/catalog/carriers?scope=configuration');

  function setSectionOpen(id: SectionId, open: boolean) {
    setOpenSections((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }
  function revealControl(target: SettingsControl, problem: string, fallback?: SectionId) {
    const section = target.closest<HTMLElement>('[data-settings-section]');
    const id = (section?.dataset.settingsSection as SectionId | undefined) || fallback;
    if (id) {
      setSectionOpen(id, true);
      setSectionErrors((current) => ({ ...current, [id]: problem }));
    }
    let ancestor: HTMLElement | null = target.parentElement;
    while (ancestor && root.current?.contains(ancestor)) {
      if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
      ancestor = ancestor.parentElement;
    }
    target.setAttribute('aria-invalid', 'true');
    if (!focusQueued.current) {
      focusQueued.current = true;
      requestAnimationFrame(() => {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
        focusQueued.current = false;
      });
    }
  }
  function reportError(cause: unknown) {
    setError((cause as Error).message);
    const issue = cause instanceof ApiError ? cause.issues[0] : undefined;
    if (issue) {
      const section = issueSection(issue.path);
      const name = typeof issue.path[0] === 'string' ? issue.path[0] : '';
      const target = name
        ? root.current?.querySelector<SettingsControl>('[name="' + CSS.escape(name) + '"]')
        : null;
      if (target) {
        revealControl(target, issue.message, section);
        return;
      }
      if (section) {
        setSectionOpen(section, true);
        setSectionErrors((current) => ({ ...current, [section]: issue.message }));
        requestAnimationFrame(() => {
          const summary = root.current?.querySelector<HTMLElement>(
            '[data-settings-section="' + section + '"] > summary',
          );
          summary?.focus();
          summary?.scrollIntoView({ block: 'center' });
        });
        return;
      }
    }
    requestAnimationFrame(() => errorSummary.current?.focus());
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    setSectionErrors({});
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api('/api/tenant', {
        method: 'PATCH',
        body: json({
          ...fields,
          retentionDays: Number(fields.retentionDays),
          showPublicAddress: fields.showPublicAddress === 'on',
          reminders,
          enabledCarriers: enabled,
          fulfillment,
        }),
      });
      await refresh();
      setMessage('La configuración de tu negocio fue guardada.');
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(false);
    }
  }
  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    setMessage('');
    const body = new FormData();
    body.append('file', file);
    try {
      await api('/api/tenant/logo', { method: 'POST', body });
      await refresh();
      setLogoVersion(Date.now());
      setMessage('Logo actualizado.');
    } catch (cause) {
      setSectionOpen('logo', true);
      reportError(cause);
    } finally {
      setBusy(false);
    }
  }
  const sectionProps = (id: SectionId) => ({
    id,
    open: openSections.has(id),
    error: sectionErrors[id],
    onOpenChange: setSectionOpen,
  });
  const editorProps = {
    value: fulfillment,
    onChange: setFulfillment,
    tenantName: tenant.name,
    slug: tenant.slug,
  };
  const scheduleSummary = (delivery = false) => {
    const schedule = delivery ? fulfillment.delivery.schedule : fulfillment.dispatchSchedule;
    return schedule.weekdays.length + ' días habilitados · Corte ' + schedule.cutoffTime;
  };
  if (session!.membership.role !== 'admin')
    return <Notice kind="error">Solo un administrador puede configurar el negocio.</Notice>;

  return (
    <div
      className="rn-settings-page"
      ref={root}
      onInvalidCapture={(event) => {
        const target = event.target;
        if (!(
          target instanceof HTMLInputElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLTextAreaElement
        ))
          return;
        event.preventDefault();
        const label =
          target.labels?.[0]?.querySelector('span')?.textContent?.trim() || 'Este campo';
        const problem = target.validity.valueMissing
          ? 'Completa este dato.'
          : target.validity.typeMismatch
            ? 'Revisa el formato.'
            : target.validity.rangeOverflow || target.validity.rangeUnderflow
              ? 'Revisa el valor permitido.'
              : 'Revisa el formato y la longitud indicados.';
        revealControl(target, label + ': ' + problem);
      }}
      onChange={(event) => {
        const target = event.target;
        if (!(
          target instanceof HTMLInputElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLTextAreaElement
        ))
          return;
        if (target.validity.valid) target.removeAttribute('aria-invalid');
        const section = target.closest<HTMLElement>('[data-settings-section]');
        const id = section?.dataset.settingsSection as SectionId | undefined;
        if (id && !section?.querySelector('input:invalid,select:invalid,textarea:invalid'))
          setSectionErrors((current) => {
            if (!current[id]) return current;
            const next = { ...current };
            delete next[id];
            return next;
          });
      }}
    >
      <PageTitle
        eyebrow="DALE IDENTIDAD A TU ESPACIO"
        title="Configuración del negocio"
        description="Tu marca, tus datos y tus preferencias de recepción."
      />
      {error && (
        <div ref={errorSummary} tabIndex={-1} className="rn-settings-feedback">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {message && <Notice kind="success">{message}</Notice>}
      <div className="rn-settings-savebar">
        <span>Los cambios se aplican al guardar.</span>
        <button
          type="submit"
          form={formId}
          className="button"
          disabled={busy || (!enabled.length && !fulfillment.delivery.enabled)}
          onClick={() => setSectionErrors({})}
        >
          <Save size={17} aria-hidden="true" />
          {busy ? 'Guardando…' : 'Guardar configuración'}
        </button>
      </div>
      <form id={logoFormId} onSubmit={upload} />
      <form id={formId} className="rn-settings-form" onSubmit={save}>
        <SettingsSection
          {...sectionProps('business')}
          icon={Building2}
          description="Identificación y dirección de tu empresa."
          summary={tenant.name}
        >
          <div className="form-grid">
            <Field label="Nombre comercial">
              <input
                name="name"
                defaultValue={tenant.name}
                required
                minLength={2}
                maxLength={120}
                autoComplete="organization"
              />
            </Field>
            <Field label="Razón social (opcional)">
              <input name="legalName" defaultValue={tenant.legalName} maxLength={160} />
            </Field>
            <Field label="RUC (opcional)">
              <input
                name="ruc"
                defaultValue={tenant.ruc}
                pattern="[0-9]{11}"
                maxLength={11}
                inputMode="numeric"
              />
            </Field>
          </div>
          <Field label="Dirección del remitente">
            <textarea
              name="senderAddress"
              defaultValue={tenant.senderAddress}
              maxLength={300}
              rows={2}
              autoComplete="street-address"
            />
          </Field>
        </SettingsSection>
        <SettingsSection
          {...sectionProps('contact')}
          icon={MessageCircle}
          description="Contacto público y resumen de envíos por WhatsApp."
          summary={
            fulfillment.whatsapp.enabled
              ? 'Resumen por WhatsApp activo'
              : 'Resumen por WhatsApp desactivado'
          }
        >
          <div className="form-grid">
            <Field label="Teléfono comercial">
              <input
                name="phone"
                type="tel"
                inputMode="tel"
                defaultValue={tenant.phone}
                required
                pattern="[+0-9 ()-]{7,20}"
                autoComplete="tel"
              />
            </Field>
            <Field
              label="Correo público (opcional)"
              hint="Solo este correo se mostrará a tus compradores; no se publica el correo de acceso."
            >
              <input
                name="publicEmail"
                type="email"
                defaultValue={tenant.publicEmail}
                maxLength={254}
                autoComplete="email"
              />
            </Field>
          </div>
          <label className="check-label">
            <input
              name="showPublicAddress"
              type="checkbox"
              defaultChecked={tenant.showPublicAddress}
            />
            <span>Mostrar la dirección del remitente como contacto público</span>
          </label>
          <FulfillmentSettingsEditor {...editorProps} section="whatsapp" />
        </SettingsSection>
        <SettingsSection
          {...sectionProps('carriers')}
          icon={Truck}
          description="Elige los transportistas que ofrece tu negocio."
          summary={enabled.length + ' transportistas habilitados'}
        >
          <fieldset>
            <legend>Métodos de entrega: transportistas habilitados</legend>
            <div className="checkbox-cards rn-settings-carriers">
              {catalog.data?.carriers.map((carrier) => (
                <label key={carrier.id}>
                  <input
                    type="checkbox"
                    checked={enabled.includes(carrier.id)}
                    onChange={(event) =>
                      setEnabled(
                        event.target.checked
                          ? [...enabled, carrier.id]
                          : enabled.filter((value) => value !== carrier.id),
                      )
                    }
                  />
                  <span>
                    {carrier.name}
                    {carrier.unavailableReason && <small>{carrier.unavailableReason}</small>}
                  </span>
                </label>
              ))}
            </div>
            {catalog.error && <Notice kind="error">{catalog.error}</Notice>}
          </fieldset>
        </SettingsSection>
        <SettingsSection
          {...sectionProps('agency-calendar')}
          icon={CalendarDays}
          description="Días, horarios y excepciones para Shalom, Marvisur y Olva Courier."
          summary={scheduleSummary()}
        >
          <FulfillmentSettingsEditor {...editorProps} section="agency-calendar" />
        </SettingsSection>
        <SettingsSection
          {...sectionProps('delivery')}
          icon={Bike}
          description="Configura la cobertura, los precios de entrega y el aviso público."
          summary={
            fulfillment.delivery.enabled
              ? fulfillment.delivery.zones.filter(deliveryZoneEnabled).length + ' zonas activas'
              : 'Delivery desactivado'
          }
        >
          <FulfillmentSettingsEditor {...editorProps} section="delivery" />
        </SettingsSection>
        <SettingsSection
          {...sectionProps('delivery-calendar')}
          icon={CalendarDays}
          description="Programación independiente para tus entregas propias."
          summary={scheduleSummary(true)}
        >
          <FulfillmentSettingsEditor {...editorProps} section="delivery-calendar" />
        </SettingsSection>
        <SettingsSection
          {...sectionProps('form')}
          icon={Paintbrush}
          description="Identificador y enlace público de tu negocio."
          summary={'/form/' + tenant.slug}
        >
          <Field
            label="Identificador del formulario"
            hint={
              'Tu enlace: ' +
              publicAppOrigin(window.location.origin) +
              '/form/' +
              tenant.slug +
              '. Cambiarlo modifica el enlace público.'
            }
          >
            <input
              name="slug"
              defaultValue={tenant.slug}
              required
              minLength={3}
              maxLength={80}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
            />
          </Field>
          <a
            className="text-link"
            href={'/form/' + encodeURIComponent(tenant.slug)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ver formulario guardado
          </a>
        </SettingsSection>
        <SettingsSection
          {...sectionProps('logo')}
          icon={Image}
          description="Una identidad propia en tu formulario y etiquetas."
          summary={tenant.logoUrl ? 'Logo personalizado' : 'Sin logo personalizado'}
        >
          <div className="logo-upload-preview">
            {tenant.logoUrl ? (
              <img src={tenant.logoUrl + '?v=' + logoVersion} alt="Logo actual del negocio" />
            ) : (
              <Building2 size={45} aria-hidden="true" />
            )}
          </div>
          <Field label="Seleccionar logo" hint="PNG, JPG o WebP. Máximo 2 MB.">
            <input
              form={logoFormId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] || null)}
            />
          </Field>
          <button
            type="submit"
            form={logoFormId}
            className="button secondary"
            disabled={!file || busy}
          >
            <Upload size={17} aria-hidden="true" />
            Subir logo
          </button>
          <div className="panel-note">
            El logo será público en el formulario de tu negocio. Los documentos privados no se
            almacenan en esta ruta.
          </div>
        </SettingsSection>
        <SettingsSection
          {...sectionProps('reminders')}
          icon={Bell}
          description="Avisos internos para preparar y despachar a tiempo."
          summary={reminders.enabled ? 'Recordatorios activos' : 'Recordatorios desactivados'}
        >
          <ReminderSettingsEditor value={reminders} onChange={setReminders} />
        </SettingsSection>
      </form>
      <SettingsSection
        {...sectionProps('privacy')}
        icon={ShieldCheck}
        description="Retención, privacidad y administración avanzada del catálogo."
      >
        <Field
          label="Retención de registros (días)"
          hint="Entre 30 y 1825 días. Al cambiar el plazo se suspende la eliminación hasta volver a aprobar la política en Privacidad."
        >
          <input
            form={formId}
            name="retentionDays"
            type="number"
            min={30}
            max={1825}
            required
            defaultValue={tenant.retentionDays}
          />
        </Field>
        <Link className="text-link" to="/app/privacidad">
          Revisar política, simulación y solicitudes de privacidad
        </Link>
        <div className="rn-settings-advanced">
          <TenantCatalogPanel onChange={() => catalog.reload()} />
        </div>
      </SettingsSection>
    </div>
  );
}
