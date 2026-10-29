import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  ShieldCheck,
  PackageCheck,
  MapPin,
  MessageCircle,
  Copy,
} from 'lucide-react';
import { Field, Logo, Notice, Spinner, useLoad } from './components';
import { api, json, type Agency, type Carrier, type WhatsAppSummary } from './lib/api';
import { availability, defaultFulfillment, type FulfillmentSettings } from '../shared/fulfillment';
import FulfillmentCalendar from './FulfillmentCalendar';
interface PublicData {
  tenant: {
    name: string;
    slug: string;
    phone: string;
    logoUrl?: string;
    fulfillment: FulfillmentSettings;
  };
  serverNow: string;
  carriers: Carrier[];
  agencies: Agency[];
}
const emptyLocation = { department: '', province: '', district: '', carrierId: '', agencyId: '' };
function storedReference(key: string): string {
  try {
    return sessionStorage.getItem(key + ':reference') || '';
  } catch {
    return '';
  }
}
function storedRetry(key: string): { signature: string; key: string } {
  try {
    const stored = JSON.parse(sessionStorage.getItem(key + ':retry') || 'null');
    if (stored && typeof stored.signature === 'string' && typeof stored.key === 'string')
      return stored;
  } catch {
    /* Private browser storage may be unavailable. */
  }
  return { signature: '', key: crypto.randomUUID() };
}
export default function PublicForm() {
  const { slug } = useParams();
  const storageKey = 'rutanova:public:' + slug;
  const { data, error, loading, reload } = useLoad<PublicData>(
    '/api/public/' + encodeURIComponent(slug || ''),
  );
  const [location, setLocation] = useState(emptyLocation);
  const [method, setMethod] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmation, setConfirmation] = useState(() => storedReference(storageKey));
  const [summary, setSummary] = useState<WhatsAppSummary | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const retry = useRef(storedRetry(storageKey));
  useEffect(() => {
    setConfirmation(storedReference(storageKey));
    setSummary(null);
    setLocation(emptyLocation);
    setMethod('');
    setScheduledDate('');
    retry.current = storedRetry(storageKey);
  }, [storageKey]);
  const offset = useRef(0);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    if (data?.serverNow) {
      offset.current = Date.parse(data.serverNow) - Date.now();
      setNow(new Date(Date.now() + offset.current));
    }
  }, [data?.serverNow]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date(Date.now() + offset.current)), 30000);
    const refresh = () => {
      setNow(new Date(Date.now() + offset.current));
      reload();
    };
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const fulfillment = data?.tenant.fulfillment || defaultFulfillment();
  const isDelivery = method === 'delivery';
  const schedule = isDelivery ? fulfillment.delivery.schedule : fulfillment.dispatchSchedule;
  useEffect(() => {
    if (!data || !method) return;
    if (
      method === 'delivery'
        ? !fulfillment.delivery.enabled
        : !data.carriers.some((carrier) => carrier.id === method)
    ) {
      setMethod('');
      setLocation(emptyLocation);
      setScheduledDate('');
    }
  }, [data, method, fulfillment.delivery.enabled]);
  const zone = fulfillment.delivery.zones.find(
    (item) =>
      item.department === location.department &&
      item.province === location.province &&
      item.district === location.district,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || confirmation) return;
    setSubmitError('');
    if (
      !method ||
      (isDelivery
        ? !fulfillment.delivery.enabled || !zone
        : !data?.carriers.some((carrier) => carrier.id === method) || !location.agencyId)
    ) {
      setSubmitError('Selecciona un método y destino disponibles.');
      return;
    }
    const rule = availability(schedule, scheduledDate, now);
    if (!rule.available) {
      setSubmitError(
        scheduledDate ? rule.reason : 'Selecciona una fecha disponible en el calendario.',
      );
      return;
    }
    busyRef.current = true;
    setBusy(true);
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const body = {
      ...fields,
      ...location,
      deliveryMethod: isDelivery ? 'delivery' : 'agency',
      ...(isDelivery
        ? { carrierId: undefined, agencyId: undefined, deliveryZoneId: zone!.id }
        : {}),
      scheduledDate,
      privacyAccepted: fields.privacyAccepted === 'on',
    };
    const serialized = json(body);
    try {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
      const signature = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      if (retry.current.signature !== signature)
        retry.current = { signature, key: crypto.randomUUID() };
      try {
        sessionStorage.setItem(storageKey + ':retry', json(retry.current));
      } catch {
        /* Keep the retry key in memory. */
      }
      const result = await api<{ shipment: { reference: string }; whatsapp: WhatsAppSummary }>(
        '/api/public/' + encodeURIComponent(slug || '') + '/shipments',
        { method: 'POST', headers: { 'Idempotency-Key': retry.current.key }, body: serialized },
      );
      setConfirmation(result.shipment.reference);
      setSummary(result.whatsapp);
      try {
        sessionStorage.setItem(storageKey + ':reference', result.shipment.reference);
      } catch {
        /* The saved record remains valid without browser storage. */
      }
      if (result.whatsapp.enabled && result.whatsapp.url)
        window.open(result.whatsapp.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setSubmitError((error as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function restart() {
    try {
      sessionStorage.removeItem(storageKey + ':reference');
      sessionStorage.removeItem(storageKey + ':retry');
    } catch {
      /* Memory state is sufficient to start a new request. */
    }
    setConfirmation('');
    setSummary(null);
    setCopyStatus('');
    setDocumentType('');
    setMethod('');
    setLocation(emptyLocation);
    setScheduledDate('');
    retry.current = { signature: '', key: crypto.randomUUID() };
  }
  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary!.message);
      setCopyStatus('Resumen copiado');
    } catch {
      setCopyStatus('Selecciona y copia el resumen que aparece debajo.');
    }
  }
  if (loading && !data) return <Spinner />;
  if (!data)
    return (
      <main className="public-page">
        <Logo />
        <div className="public-card">
          <Notice kind="error">{error || 'Formulario no disponible.'}</Notice>
          <button onClick={reload} className="button secondary">
            Reintentar
          </button>
        </div>
      </main>
    );
  const agencies = data.agencies.filter((agency) => agency.carrierId === method);
  const rows = isDelivery ? fulfillment.delivery.zones : agencies;
  const values = (
    field: 'department' | 'province' | 'district',
    list: { department: string; province: string; district: string }[],
  ) => [...new Set(list.map((row) => row[field]))].sort();
  const provinces = rows.filter((row) => row.department === location.department);
  const districts = provinces.filter((row) => row.province === location.province);
  const destinations = agencies.filter(
    (agency) =>
      agency.department === location.department &&
      agency.province === location.province &&
      agency.district === location.district,
  );
  return (
    <main className="public-page">
      <div className="public-top">
        <Logo />
        <span>
          <ShieldCheck size={15} />
          Formulario del negocio
        </span>
      </div>
      <div className="public-card">
        <div className="public-business">
          {data.tenant.logoUrl ? (
            <img src={data.tenant.logoUrl} alt={'Logo de ' + data.tenant.name} />
          ) : (
            <div className="business-placeholder">{data.tenant.name.slice(0, 2).toUpperCase()}</div>
          )}
          <div>
            <span className="eyebrow">ENVÍA TUS DATOS A</span>
            <h1>{data.tenant.name}</h1>
          </div>
        </div>
        {confirmation ? (
          <div className="confirmation">
            <div className="success-icon">
              <CircleCheck size={40} />
            </div>
            <h2>¡Envío registrado!</h2>
            <p>El negocio ya tiene la información de tu envío.</p>
            <div className="reference-box">
              <small>TU CÓDIGO DE REGISTRO</small>
              <strong>{confirmation}</strong>
            </div>
            <p>
              El registro está guardado aunque cierres WhatsApp sin enviar el mensaje. Esta
              confirmación no genera una guía oficial.
            </p>
            {summary?.enabled && summary.url && (
              <>
                <a
                  className="button full v2-whatsapp-button"
                  href={summary.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={18} />
                  Enviar resumen por WhatsApp
                </a>
                <p>
                  Si WhatsApp no se abrió, usa este botón. Revisa el mensaje y presiona enviar en
                  WhatsApp; RutaNova no puede confirmar su entrega.
                </p>
              </>
            )}
            {summary?.message && (
              <>
                <button type="button" className="button secondary" onClick={copySummary}>
                  <Copy size={16} />
                  {copyStatus || 'Copiar resumen'}
                </button>
                <details className="v2-confirmation-summary">
                  <summary>Ver resumen registrado</summary>
                  <pre className="v2-summary-preview">{summary.message}</pre>
                </details>
              </>
            )}
            {!summary && (
              <Notice>
                Tu código se recuperó en este navegador. Para proteger tus datos, el resumen
                personal no se guarda en el navegador al recargar. El negocio puede consultarlo
                desde su panel.
              </Notice>
            )}
            <button type="button" className="button secondary" onClick={restart}>
              Registrar otro destinatario
              <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <>
            <p className="public-description">
              Completa tus datos para que el negocio pueda preparar tu despacho. No necesitas crear
              una cuenta.
            </p>
            {agencies.some((agency) => agency.isDemo) && (
              <Notice>
                Catálogo de demostración: las agencias identificadas como DEMO son ficticias. Este
                formulario permite probar el registro de datos.
              </Notice>
            )}
            {error && (
              <Notice kind="error">
                No se pudo actualizar la configuración: {error}. El servidor volverá a validar tu
                registro.
              </Notice>
            )}
            {submitError && <Notice kind="error">{submitError}</Notice>}
            {!data.carriers.length && !fulfillment.delivery.enabled && (
              <Notice>
                Este negocio no tiene métodos de entrega disponibles. Contacta al negocio.
              </Notice>
            )}
            <form onSubmit={submit} className="form-stack">
              <div className="form-section-title">
                <span>01</span>
                <div>
                  <h2>¿Quién recibe el envío?</h2>
                  <p>Datos del destinatario</p>
                </div>
              </div>
              <Field label="Nombre completo del destinatario">
                <input
                  name="recipientName"
                  autoComplete="name"
                  required
                  minLength={3}
                  maxLength={140}
                  placeholder="Nombres y apellidos"
                />
              </Field>
              <Field label="Número de teléfono">
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  required
                  pattern="[+0-9 ()-]{7,20}"
                  placeholder="999 123 456"
                />
              </Field>
              <div className="form-grid">
                <Field label="Tipo de documento (opcional)">
                  <select
                    name="documentType"
                    value={documentType}
                    onChange={(event) => setDocumentType(event.target.value)}
                  >
                    <option value="">No requerido</option>
                    <option>DNI</option>
                    <option>CE</option>
                    <option>PASAPORTE</option>
                    <option>RUC</option>
                  </select>
                </Field>
                <Field label="Número de documento">
                  <input
                    name="documentNumber"
                    disabled={!documentType}
                    required={!!documentType}
                    pattern={
                      documentType === 'DNI'
                        ? '[0-9]{8}'
                        : documentType === 'RUC'
                          ? '[0-9]{11}'
                          : '[A-Za-z0-9-]{1,20}'
                    }
                    maxLength={20}
                  />
                </Field>
              </div>
              <div className="form-section-title">
                <span>02</span>
                <div>
                  <h2>¿Cómo recibirás tu pedido?</h2>
                  <p>Métodos habilitados por este negocio</p>
                </div>
              </div>
              <Field label="Método de entrega">
                <select
                  required
                  value={method}
                  onChange={(event) => {
                    const next = event.target.value;
                    setMethod(next);
                    setLocation({ ...emptyLocation, carrierId: next === 'delivery' ? '' : next });
                    setScheduledDate('');
                  }}
                >
                  <option value="">Selecciona un método de entrega</option>
                  {data.carriers.map((carrier) => (
                    <option value={carrier.id} key={carrier.id}>
                      {carrier.name}
                    </option>
                  ))}
                  {fulfillment.delivery.enabled && (
                    <option value="delivery">Delivery propio</option>
                  )}
                </select>
              </Field>
              {method && (
                <>
                  <div className="form-section-title">
                    <span>03</span>
                    <div>
                      <h2>¿Cuál es el destino?</h2>
                      <p>
                        {isDelivery
                          ? 'Zona y dirección de entrega'
                          : 'Ubicación y agencia de recepción'}
                      </p>
                    </div>
                  </div>
                  <Field label="Departamento">
                    <select
                      required
                      value={location.department}
                      onChange={(event) => {
                        setLocation({
                          ...location,
                          department: event.target.value,
                          province: '',
                          district: '',
                          agencyId: '',
                        });
                        setScheduledDate('');
                      }}
                    >
                      <option value="">Selecciona un departamento</option>
                      {values('department', rows).map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </Field>
                  <div className="form-grid">
                    <Field label="Provincia">
                      <select
                        required
                        disabled={!location.department}
                        value={location.province}
                        onChange={(event) =>
                          setLocation({
                            ...location,
                            province: event.target.value,
                            district: '',
                            agencyId: '',
                          })
                        }
                      >
                        <option value="">Selecciona una provincia</option>
                        {values('province', provinces).map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Distrito">
                      <select
                        required
                        disabled={!location.province}
                        value={location.district}
                        onChange={(event) =>
                          setLocation({ ...location, district: event.target.value, agencyId: '' })
                        }
                      >
                        <option value="">Selecciona un distrito</option>
                        {values('district', districts).map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {isDelivery ? (
                    <>
                      <Field label="Dirección de entrega">
                        <input
                          name="deliveryAddress"
                          required
                          minLength={5}
                          maxLength={300}
                          autoComplete="street-address"
                          placeholder="Calle, número, interior o departamento"
                        />
                      </Field>
                      <Field label="Referencia del domicilio (opcional)">
                        <input
                          name="deliveryReference"
                          maxLength={300}
                          placeholder="Un punto de referencia para encontrar tu domicilio"
                        />
                      </Field>
                      {zone && (
                        <Notice>
                          {zone.feeCents == null
                            ? 'Este negocio coordinará contigo el costo de delivery.'
                            : 'Tarifa de delivery para esta zona: S/ ' +
                              (zone.feeCents / 100).toFixed(2)}
                        </Notice>
                      )}
                    </>
                  ) : (
                    <>
                      <Field label="Agencia de destino">
                        <select
                          required
                          disabled={!location.district}
                          value={location.agencyId}
                          onChange={(event) =>
                            setLocation({ ...location, agencyId: event.target.value })
                          }
                        >
                          <option value="">Selecciona una agencia</option>
                          {destinations.map((agency) => (
                            <option key={agency.id} value={agency.id}>
                              {agency.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      {location.agencyId && (
                        <div className="agency-address">
                          <MapPin size={17} />
                          {destinations.find((agency) => agency.id === location.agencyId)?.address}
                        </div>
                      )}
                      {!destinations.length && location.district && (
                        <Notice>
                          No hay agencias disponibles para esta ubicación y transportista. Consulta
                          con el negocio.
                        </Notice>
                      )}
                    </>
                  )}
                  <div className="form-section-title">
                    <span>04</span>
                    <div>
                      <h2>{isDelivery ? 'Programa tu entrega' : 'Programa tu despacho'}</h2>
                      <p>Fechas disponibles según el negocio</p>
                    </div>
                  </div>
                  <FulfillmentCalendar
                    key={method}
                    schedule={schedule}
                    value={scheduledDate}
                    onChange={setScheduledDate}
                    now={now}
                    delivery={isDelivery}
                  />
                </>
              )}
              <Field label="Observaciones (opcional)">
                <textarea
                  name="notes"
                  maxLength={1000}
                  rows={3}
                  placeholder="Algún detalle que el negocio deba conocer"
                />
              </Field>
              <div className="honeypot" aria-hidden="true">
                <label>
                  Sitio web
                  <input name="website" autoComplete="off" tabIndex={-1} />
                </label>
              </div>
              <label className="check-label">
                <input name="privacyAccepted" type="checkbox" required />
                <span>
                  Autorizo a {data.tenant.name} a tratar estos datos para preparar y coordinar mi
                  envío. He leído la{' '}
                  <Link to="/legal/privacidad" target="_blank">
                    información de privacidad
                  </Link>{' '}
                  (borrador).
                </span>
              </label>
              <button
                className="button full"
                disabled={
                  busy || !method || !scheduledDate || (isDelivery ? !zone : !location.agencyId)
                }
                type="submit"
              >
                {busy ? 'Registrando envío…' : 'Registrar envío'}
                <ArrowRight size={18} />
              </button>
              <small className="public-disclaimer">
                <PackageCheck size={16} />
                Se registra una solicitud interna. No crea una guía oficial.
              </small>
            </form>
          </>
        )}
        <div className="public-help">
          Contacto del negocio:{' '}
          <a href={'tel:' + data.tenant.phone.replace(/[^+0-9]/g, '')}>
            {data.tenant.phone}
            <ArrowUpRight size={13} />
          </a>
        </div>
      </div>
      <div className="public-footer">
        Organizado con <Logo />
        <Link to="/legal/privacidad">Privacidad</Link>
      </div>
    </main>
  );
}
