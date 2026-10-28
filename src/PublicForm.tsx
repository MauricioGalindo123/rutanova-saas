import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CircleCheck,
  ShieldCheck,
  PackageCheck,
  MapPin,
} from 'lucide-react';
import { Field, Logo, Notice, Spinner, useLoad } from './components';
import { api, json, type Agency, type Carrier } from './lib/api';
interface PublicData {
  tenant: { name: string; slug: string; phone: string; logoUrl?: string };
  carriers: Carrier[];
  agencies: Agency[];
}
export default function PublicForm() {
  const { slug } = useParams();
  const { data, error, loading, reload } = useLoad<PublicData>(
    '/api/public/' + encodeURIComponent(slug || ''),
  );
  const [location, setLocation] = useState({
    department: '',
    province: '',
    district: '',
    carrierId: '',
    agencyId: '',
  });
  const [documentType, setDocumentType] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const retry = useRef({ signature: '', key: crypto.randomUUID() });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setSubmitError('');
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const body = { ...fields, ...location, privacyAccepted: fields.privacyAccepted === 'on' };
    const signature = json(body);
    if (retry.current.signature !== signature)
      retry.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await api<{ shipment: { reference: string } }>(
        '/api/public/' + slug + '/shipments',
        { method: 'POST', headers: { 'Idempotency-Key': retry.current.key }, body: signature },
      );
      setConfirmation(result.shipment.reference);
    } catch (e) {
      setSubmitError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading) return <Spinner />;
  if (error || !data)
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
  const agencies = data.agencies;
  const values = (field: 'department' | 'province' | 'district', rows: Agency[]) =>
    [...new Set(rows.map((a) => a[field]))].sort();
  const provinces = agencies.filter((a) => a.department === location.department);
  const districts = provinces.filter((a) => a.province === location.province);
  const destinations = districts.filter(
    (a) => a.district === location.district && a.carrierId === location.carrierId,
  );
  return (
    <main className="public-page">
      <div className="public-top">
        <Logo />
        <span>
          <ShieldCheck size={15} /> Formulario del negocio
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
            <h2>¡Datos recibidos!</h2>
            <p>El negocio ya tiene la información de tu envío.</p>
            <div className="reference-box">
              <small>TU REFERENCIA INTERNA</small>
              <strong>{confirmation}</strong>
            </div>
            <p>
              Esta confirmación no genera una guía oficial. El negocio coordinará contigo los
              siguientes pasos.
            </p>
            <button
              className="button secondary"
              onClick={() => {
                setConfirmation('');
                setDocumentType('');
                setLocation({
                  department: '',
                  province: '',
                  district: '',
                  carrierId: '',
                  agencyId: '',
                });
                retry.current = { signature: '', key: crypto.randomUUID() };
              }}
            >
              Registrar otro destinatario <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <>
            <p className="public-description">
              Completa tus datos para que el negocio pueda preparar tu despacho. No necesitas crear
              una cuenta.
            </p>
            {agencies.some((a) => a.isDemo) && (
              <Notice>
                Catálogo de demostración: las agencias identificadas como DEMO son ficticias. Este
                formulario permite probar el registro de datos.
              </Notice>
            )}
            {submitError && <Notice kind="error">{submitError}</Notice>}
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
                    onChange={(e) => setDocumentType(e.target.value)}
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
                  <h2>¿Cuál es el destino?</h2>
                  <p>Ubicación y agencia de recepción</p>
                </div>
              </div>
              <Field label="Departamento">
                <select
                  required
                  value={location.department}
                  onChange={(e) =>
                    setLocation({
                      ...location,
                      department: e.target.value,
                      province: '',
                      district: '',
                      agencyId: '',
                    })
                  }
                >
                  <option value="">Selecciona un departamento</option>
                  {values('department', agencies).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <div className="form-grid">
                <Field label="Provincia">
                  <select
                    required
                    disabled={!location.department}
                    value={location.province}
                    onChange={(e) =>
                      setLocation({
                        ...location,
                        province: e.target.value,
                        district: '',
                        agencyId: '',
                      })
                    }
                  >
                    <option value="">Selecciona una provincia</option>
                    {values('province', provinces).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Distrito">
                  <select
                    required
                    disabled={!location.province}
                    value={location.district}
                    onChange={(e) =>
                      setLocation({ ...location, district: e.target.value, agencyId: '' })
                    }
                  >
                    <option value="">Selecciona un distrito</option>
                    {values('district', districts).map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Transportista">
                <select
                  required
                  value={location.carrierId}
                  onChange={(e) =>
                    setLocation({ ...location, carrierId: e.target.value, agencyId: '' })
                  }
                >
                  <option value="">Selecciona un transportista</option>
                  {data.carriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Agencia de destino">
                <select
                  required
                  disabled={!location.district || !location.carrierId}
                  value={location.agencyId}
                  onChange={(e) => setLocation({ ...location, agencyId: e.target.value })}
                >
                  <option value="">Selecciona una agencia</option>
                  {destinations.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
              {location.agencyId && (
                <div className="agency-address">
                  <MapPin size={17} />
                  {destinations.find((a) => a.id === location.agencyId)?.address}
                </div>
              )}
              {!destinations.length && location.district && location.carrierId && (
                <Notice>
                  No hay agencias disponibles para esta ubicación y transportista. Consulta con el
                  negocio.
                </Notice>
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
              <button className="button full" disabled={busy || !destinations.length} type="submit">
                {busy ? 'Enviando datos…' : 'Enviar mis datos'}
                <ArrowRight size={18} />
              </button>
              <small className="public-disclaimer">
                <PackageCheck size={16} /> Se registra una solicitud interna. No crea una guía
                oficial.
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
        Organizado con <Logo /> <Link to="/legal/privacidad">Privacidad</Link>
      </div>
    </main>
  );
}
