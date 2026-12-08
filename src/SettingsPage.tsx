import { defaultReminders } from '../shared/operations';
import TenantCatalogPanel from './TenantCatalogPanel';
import ReminderSettingsEditor from './ReminderSettingsEditor';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { defaultFulfillment } from '../shared/fulfillment';
import FulfillmentSettingsEditor from './FulfillmentSettingsEditor';
import { Save, Upload, Building2 } from 'lucide-react';
import { useAuth } from './context';
import { Field, Notice, PageTitle, useLoad } from './components';
import { api, json, type Carrier } from './lib/api';
export default function SettingsPage() {
  const { session, refresh } = useAuth();
  const tenant = session!.tenant;
  const [enabled, setEnabled] = useState(tenant.enabledCarriers);
  const [fulfillment, setFulfillment] = useState(tenant.fulfillment || defaultFulfillment());
  const [reminders, setReminders] = useState(tenant.reminders || defaultReminders());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [logoVersion, setLogoVersion] = useState(0);
  const catalog = useLoad<{
    carriers: (Carrier & {
      selectable?: boolean;
      unavailableReason?: string;
      allowsUnknownPickup?: boolean;
    })[];
  }>('/api/catalog/carriers?scope=configuration');
  const unknownPickupCarriers = (catalog.data?.carriers || []).filter(
    (carrier) =>
      (carrier.id === 'shalom' || carrier.id === 'olva') &&
      (carrier.allowsUnknownPickup === true ||
        fulfillment.agencyPickupUnknown?.[carrier.id] === true),
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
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
    } catch (e) {
      setError((e as Error).message);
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
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (session!.membership.role !== 'admin')
    return <Notice kind="error">Solo un administrador puede configurar el negocio.</Notice>;
  return (
    <>
      <PageTitle
        eyebrow="DALE IDENTIDAD A TU ESPACIO"
        title="Configuración del negocio"
        description="Tu marca, tus datos y tus preferencias de recepción."
      />
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      <div className="settings-grid">
        <section className="panel settings-main">
          <div className="section-heading">
            <div>
              <h2>Información de tu empresa</h2>
              <p>Se usará en tu formulario y etiquetas internas.</p>
            </div>
            <Building2 size={22} />
          </div>
          <form className="form-stack panel-form" onSubmit={save}>
            <div className="form-grid">
              <Field label="Nombre comercial">
                <input
                  name="name"
                  defaultValue={tenant.name}
                  required
                  minLength={2}
                  maxLength={120}
                />
              </Field>
              <Field label="Razón social (opcional)">
                <input name="legalName" defaultValue={tenant.legalName} maxLength={160} />
              </Field>
              <Field label="RUC (opcional)">
                <input name="ruc" defaultValue={tenant.ruc} pattern="[0-9]{11}" maxLength={11} />
              </Field>
              <Field label="Teléfono comercial">
                <input
                  name="phone"
                  defaultValue={tenant.phone}
                  required
                  pattern="[+0-9 ()-]{7,20}"
                />
              </Field>
            </div>
            <Field
              label="Correo público (opcional)"
              hint="Solo este correo se mostrará a tus compradores; no se publica el correo de acceso."
            >
              <input
                name="publicEmail"
                type="email"
                defaultValue={tenant.publicEmail}
                maxLength={254}
              />
            </Field>
            <Field label="Dirección del remitente">
              <textarea
                name="senderAddress"
                defaultValue={tenant.senderAddress}
                maxLength={300}
                rows={2}
              />
            </Field>
            <label className="check-label">
              <input
                name="showPublicAddress"
                type="checkbox"
                defaultChecked={tenant.showPublicAddress}
              />
              <span>Mostrar la dirección del remitente como contacto público</span>
            </label>
            <Field
              label="Identificador del formulario"
              hint={
                'Tu enlace: ' +
                window.location.origin +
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
            <fieldset>
              <legend>Métodos de entrega: transportistas habilitados</legend>
              <div className="checkbox-cards">
                {catalog.data?.carriers.map((c) => (
                  <label key={c.id}>
                    <input
                      type="checkbox"
                      checked={enabled.includes(c.id)}
                      onChange={(e) =>
                        setEnabled(
                          e.target.checked ? [...enabled, c.id] : enabled.filter((v) => v !== c.id),
                        )
                      }
                    />
                    {c.name}
                    {c.unavailableReason && <small>{c.unavailableReason}</small>}
                  </label>
                ))}
              </div>
              {catalog.error && <Notice kind="error">{catalog.error}</Notice>}
            </fieldset>
            {unknownPickupCarriers.length > 0 && (
              <fieldset className="v2-settings-section">
                <legend>Agencias con recojo por confirmar</legend>
                <p className="muted">
                  La información desconocida no confirma ni prohíbe el recojo. Activa esta opción
                  sólo si tu negocio confirmará la disponibilidad con la agencia antes de coordinar
                  el envío.
                </p>
                {unknownPickupCarriers.map((carrier) => (
                  <label className="check-label" style={{ minHeight: 44 }} key={carrier.id}>
                    <input
                      type="checkbox"
                      checked={
                        fulfillment.agencyPickupUnknown?.[carrier.id as 'shalom' | 'olva'] === true
                      }
                      onChange={(event) =>
                        setFulfillment({
                          ...fulfillment,
                          agencyPickupUnknown: {
                            shalom: fulfillment.agencyPickupUnknown?.shalom === true,
                            olva: fulfillment.agencyPickupUnknown?.olva === true,
                            [carrier.id]: event.target.checked,
                          },
                        })
                      }
                    />
                    <span>
                      Permitir agencias de {carrier.id === 'olva' ? 'Olva Courier' : 'Shalom'} con
                      recojo por confirmar
                    </span>
                  </label>
                ))}
                <small>
                  El formulario mostrará el aviso de recojo pendiente de confirmación. Guarda la
                  configuración para aplicar esta preferencia únicamente a tu negocio.
                </small>
              </fieldset>
            )}
            <FulfillmentSettingsEditor
              value={fulfillment}
              onChange={setFulfillment}
              tenantName={tenant.name}
              slug={tenant.slug}
            />
            <ReminderSettingsEditor value={reminders} onChange={setReminders} />
            <Field
              label="Retención de registros (días)"
              hint="Entre 30 y 1825 días. Al cambiar el plazo se suspende la eliminación hasta volver a aprobar la política en Privacidad."
            >
              <input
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
            <button
              type="submit"
              className="button"
              disabled={busy || (!enabled.length && !fulfillment.delivery.enabled)}
            >
              <Save size={17} />
              {busy ? 'Guardando…' : 'Guardar configuración'}
            </button>
          </form>
        </section>
        <section className="panel logo-panel">
          <div className="section-heading">
            <div>
              <h2>El logo de tu negocio</h2>
              <p>Una identidad propia en tu formulario.</p>
            </div>
          </div>
          <form onSubmit={upload} className="form-stack panel-form">
            <div className="logo-upload-preview">
              {tenant.logoUrl ? (
                <img src={tenant.logoUrl + '?v=' + logoVersion} alt="Logo actual del negocio" />
              ) : (
                <Building2 size={45} />
              )}
            </div>
            <Field label="Seleccionar logo" hint="PNG, JPG o WebP. Máximo 2 MB.">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </Field>
            <button className="button secondary" disabled={!file || busy}>
              <Upload size={17} />
              Subir logo
            </button>
          </form>
          <div className="panel-note">
            El logo será público en el formulario de tu negocio. Los documentos privados no se
            almacenan en esta ruta.
          </div>
        </section>
      </div>
      <TenantCatalogPanel onChange={() => catalog.reload()} />
    </>
  );
}
