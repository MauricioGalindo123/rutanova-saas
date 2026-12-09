import { useState } from 'react';
import { Plus, Trash2, MessageCircle, ExternalLink } from 'lucide-react';
import { Field } from './components';
import {
  buildShipmentSummary,
  buildWhatsAppUrl,
  type FulfillmentSettings,
  type Schedule,
} from '../shared/fulfillment';
import { limaCoverage, MAX_DELIVERY_ZONES, deliveryZoneEnabled } from '../shared/delivery-coverage';
import DeliveryCoverageEditor from './DeliveryCoverageEditor';

export function ScheduleEditor({
  label,
  delivery = false,
  value,
  onChange,
}: {
  label: string;
  delivery?: boolean;
  value: Schedule;
  onChange: (value: Schedule) => void;
}) {
  const [blocked, setBlocked] = useState('');
  const [extra, setExtra] = useState('');
  const patch = (fields: Partial<Schedule>) => onChange({ ...value, ...fields });
  function addDate(field: 'blockedDates' | 'extraDates', date: string) {
    if (date && !value[field].includes(date)) patch({ [field]: [...value[field], date].sort() });
  }
  return (
    <fieldset className="v2-schedule-editor">
      <legend>{label}</legend>
      <p className="muted">
        {delivery
          ? 'Estas fechas se aplican únicamente al delivery propio.'
          : 'Estas fechas se aplican a Shalom, Marvisur y Olva Courier. La fecha de despacho no garantiza la fecha de entrega.'}{' '}
        Zona horaria: {value.timeZone || 'America/Lima'}.
      </p>
      <div className="v2-weekdays">
        {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(
          (day, index) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={value.weekdays.includes(index + 1)}
                onChange={(event) =>
                  patch({
                    weekdays: event.target.checked
                      ? [...value.weekdays, index + 1].sort()
                      : value.weekdays.filter((day) => day !== index + 1),
                  })
                }
              />
              {day}
            </label>
          ),
        )}
      </div>
      <label className="check-label">
        <input
          type="checkbox"
          checked={value.allowSameDay}
          onChange={(event) => patch({ allowSameDay: event.target.checked })}
        />
        <span>Permitir programar para el mismo día</span>
      </label>
      <div className="form-grid">
        <Field label="Hora límite para el mismo día">
          <input
            type="time"
            required
            value={value.cutoffTime}
            onChange={(event) => patch({ cutoffTime: event.target.value })}
          />
        </Field>
        <Field
          label={delivery ? 'Hora programada de delivery' : 'Hora de despacho por agencia'}
          hint="Si se deja vacía, los recordatorios usan la hora límite actual."
        >
          <input
            type="time"
            value={value.dispatchTime || ''}
            onChange={(event) => patch({ dispatchTime: event.target.value || undefined })}
          />
        </Field>
        <Field label="Zona horaria">
          <select
            value={value.timeZone || 'America/Lima'}
            onChange={(event) => patch({ timeZone: event.target.value })}
          >
            {[
              ...new Set(
                [
                  'America/Lima',
                  'America/Bogota',
                  'America/Santiago',
                  'America/Mexico_City',
                  'Europe/Madrid',
                  value.timeZone,
                ].filter(Boolean),
              ),
            ].map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Anticipación mínima (días calendario)">
          <input
            type="number"
            required
            min={0}
            max={90}
            value={value.minLeadDays}
            onChange={(event) => patch({ minLeadDays: Number(event.target.value) })}
          />
        </Field>
        <Field label="Plazo máximo para programar (días)">
          <input
            type="number"
            required
            min={Math.max(1, value.minLeadDays)}
            max={365}
            value={value.maxAdvanceDays}
            onChange={(event) => patch({ maxAdvanceDays: Number(event.target.value) })}
          />
        </Field>
      </div>
      <div className="form-grid">
        <div>
          <Field label="Bloquear una fecha">
            <input
              type="date"
              value={blocked}
              onChange={(event) => setBlocked(event.target.value)}
            />
          </Field>
          <button
            type="button"
            className="button secondary small"
            disabled={!blocked}
            onClick={() => {
              addDate('blockedDates', blocked);
              setBlocked('');
            }}
          >
            <Plus size={14} />
            Bloquear fecha
          </button>
          <ul className="v2-date-list">
            {value.blockedDates.map((date) => (
              <li key={date}>
                <span>{date}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={'Quitar bloqueo ' + date}
                  onClick={() =>
                    patch({ blockedDates: value.blockedDates.filter((item) => item !== date) })
                  }
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <Field label="Habilitar una fecha excepcional">
            <input type="date" value={extra} onChange={(event) => setExtra(event.target.value)} />
          </Field>
          <button
            type="button"
            className="button secondary small"
            disabled={!extra}
            onClick={() => {
              addDate('extraDates', extra);
              setExtra('');
            }}
          >
            <Plus size={14} />
            Habilitar fecha
          </button>
          <ul className="v2-date-list">
            {value.extraDates.map((date) => (
              <li key={date}>
                <span>{date}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={'Quitar excepción ' + date}
                  onClick={() =>
                    patch({ extraDates: value.extraDates.filter((item) => item !== date) })
                  }
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <small>
        Las fechas excepcionales prevalecen sobre días semanales, bloqueos y vacaciones. Siempre
        respetan anticipación, plazo máximo y hora límite.
      </small>
      <div className="v2-inline-heading">
        <strong>Vacaciones y días sin atención</strong>
        <button
          type="button"
          className="button secondary small"
          disabled={value.vacations.length >= 24}
          onClick={() =>
            patch({ vacations: [...value.vacations, { from: '', to: '', label: '' }] })
          }
        >
          <Plus size={14} />
          Agregar período
        </button>
      </div>
      {value.vacations.map((vacation, index) => (
        <div className="v2-vacation" key={index}>
          <Field label="Desde">
            <input
              type="date"
              required
              value={vacation.from}
              onChange={(event) =>
                patch({
                  vacations: value.vacations.map((item, i) =>
                    i === index ? { ...item, from: event.target.value } : item,
                  ),
                })
              }
            />
          </Field>
          <Field label="Hasta">
            <input
              type="date"
              required
              min={vacation.from}
              value={vacation.to}
              onChange={(event) =>
                patch({
                  vacations: value.vacations.map((item, i) =>
                    i === index ? { ...item, to: event.target.value } : item,
                  ),
                })
              }
            />
          </Field>
          <Field label="Motivo (opcional)">
            <input
              maxLength={100}
              value={vacation.label || ''}
              onChange={(event) =>
                patch({
                  vacations: value.vacations.map((item, i) =>
                    i === index ? { ...item, label: event.target.value } : item,
                  ),
                })
              }
            />
          </Field>
          <button
            type="button"
            className="icon-button"
            aria-label={'Quitar período ' + (index + 1)}
            onClick={() => patch({ vacations: value.vacations.filter((_, i) => i !== index) })}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </fieldset>
  );
}

export default function FulfillmentSettingsEditor({
  value,
  onChange,
  tenantName,
  slug,
  section = 'all',
}: {
  value: FulfillmentSettings;
  onChange: (value: FulfillmentSettings) => void;
  tenantName: string;
  slug: string;
  section?: 'all' | 'whatsapp' | 'agency-calendar' | 'delivery' | 'delivery-calendar';
}) {
  const [manualPage, setManualPage] = useState(1);
  const [manualOpen, setManualOpen] = useState(
    () =>
      value.delivery.zones.filter((zone) => !zone.ubigeo).length > 0 &&
      value.delivery.zones.length <= 3,
  );
  const patchWhatsApp = (fields: Partial<FulfillmentSettings['whatsapp']>) =>
    onChange({ ...value, whatsapp: { ...value.whatsapp, ...fields } });
  const preview = buildShipmentSummary(tenantName, {
    reference: 'RN-EJEMPLO',
    recipientName: 'Cliente de ejemplo',
    phone: '999222333',
    deliveryMethod: 'delivery',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    deliveryAddress: 'Dirección de ejemplo 123',
    scheduledDate: '2026-11-23',
    status: 'recibido',
  });
  let previewUrl = '';
  let numberError = '';
  try {
    if (value.whatsapp.number)
      previewUrl = buildWhatsAppUrl(value.whatsapp.countryCode, value.whatsapp.number, preview);
  } catch (error) {
    numberError = (error as Error).message;
  }
  const delivery = value.delivery;
  const manualZones = delivery.zones.filter((zone) => !zone.ubigeo);
  const manualPageSize = 5;
  const lastManualPage = Math.max(1, Math.ceil(manualZones.length / manualPageSize));
  const currentManualPage = Math.min(manualPage, lastManualPage);
  const visibleManualZones = manualZones.slice(
    (currentManualPage - 1) * manualPageSize,
    currentManualPage * manualPageSize,
  );
  return (
    <>
      {(section === 'all' || section === 'whatsapp') && (
        <fieldset className="v2-settings-section">
          <legend>WhatsApp del negocio</legend>
          <p className="muted">
            Abre una conversación con el resumen preparado. El cliente confirma el envío en WhatsApp
            personal o Business.
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={value.whatsapp.enabled}
              onChange={(event) => patchWhatsApp({ enabled: event.target.checked })}
            />
            <span>Activar resumen por WhatsApp</span>
          </label>
          <div className="form-grid">
            <Field label="Código de país">
              <select
                value={value.whatsapp.countryCode}
                onChange={(event) => patchWhatsApp({ countryCode: event.target.value })}
              >
                <option value="51">Perú (+51)</option>
                <option value="54">Argentina (+54)</option>
                <option value="591">Bolivia (+591)</option>
                <option value="55">Brasil (+55)</option>
                <option value="56">Chile (+56)</option>
                <option value="57">Colombia (+57)</option>
                <option value="593">Ecuador (+593)</option>
                <option value="34">España (+34)</option>
                <option value="1">Estados Unidos / Canadá (+1)</option>
                <option value="52">México (+52)</option>
                <option value="598">Uruguay (+598)</option>
                <option value="58">Venezuela (+58)</option>
              </select>
            </Field>
            <Field
              label="Número de WhatsApp"
              hint="Sin código de país. Para Perú: celular de 9 dígitos."
            >
              <input
                type="tel"
                required={value.whatsapp.enabled}
                value={value.whatsapp.number}
                maxLength={30}
                placeholder="987654321"
                onChange={(event) => patchWhatsApp({ number: event.target.value })}
              />
            </Field>
          </div>
          {numberError && (
            <p className="v2-field-error" role="alert">
              {numberError}
            </p>
          )}
          <details>
            <summary>Ver ejemplo del mensaje</summary>
            <pre className="v2-summary-preview">{preview}</pre>
          </details>
          {previewUrl && (
            <a
              className="button secondary small"
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={16} />
              Probar enlace de WhatsApp
              <ExternalLink size={14} />
            </a>
          )}
          <small>
            Esta prueba abre un mensaje de ejemplo; tú decides si lo envías. La aplicación no
            confirma entrega del mensaje.
          </small>
        </fieldset>
      )}
      {(section === 'all' || section === 'agency-calendar') && (
        <ScheduleEditor
          label="Calendario de despachos por agencia"
          value={value.dispatchSchedule}
          onChange={(dispatchSchedule) => onChange({ ...value, dispatchSchedule })}
        />
      )}
      {(section === 'all' || section === 'delivery') && (
        <fieldset className="v2-settings-section">
          <legend>Delivery propio</legend>
          <label className="check-label">
            <input
              type="checkbox"
              checked={delivery.enabled}
              onChange={(event) =>
                onChange({ ...value, delivery: { ...delivery, enabled: event.target.checked } })
              }
            />
            <span>Activar Delivery propio</span>
          </label>
          <p className="muted">
            Habilita únicamente los distritos que atiendes. La cobertura pertenece a tu negocio;
            puedes combinar provincias de todo el Perú.
          </p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={delivery.flatRate?.enabled || false}
              onChange={(event) =>
                onChange({
                  ...value,
                  delivery: {
                    ...delivery,
                    flatRate: {
                      enabled: event.target.checked,
                      feeCents: delivery.flatRate?.feeCents ?? null,
                    },
                  },
                })
              }
            />
            <span>Usar tarifa plana interna para todos los distritos cubiertos</span>
          </label>
          {delivery.flatRate?.enabled && (
            <Field
              label="Tarifa plana en soles"
              hint="Sólo visible para tu negocio. Se conserva en cada solicitud nueva; no cambia los importes históricos ni se publica en el formulario."
            >
              <input
                type="number"
                min={0}
                max={100000}
                step="0.01"
                required
                value={delivery.flatRate.feeCents === null ? '' : delivery.flatRate.feeCents / 100}
                onChange={(event) =>
                  onChange({
                    ...value,
                    delivery: {
                      ...delivery,
                      flatRate: {
                        enabled: true,
                        feeCents:
                          event.target.value === ''
                            ? null
                            : Math.round(Number(event.target.value) * 100),
                      },
                    },
                  })
                }
              />
            </Field>
          )}
          <DeliveryCoverageEditor
            zones={delivery.zones}
            onChange={(zones) => onChange({ ...value, delivery: { ...delivery, zones } })}
          />
          <details>
            <summary>Cobertura opcional: provincia de Lima (43 distritos)</summary>
            <div className="form-stack">
              <button
                type="button"
                className="button secondary small"
                disabled={limaCoverage(delivery.zones).length > MAX_DELIVERY_ZONES}
                onClick={() =>
                  onChange({
                    ...value,
                    delivery: { ...delivery, zones: limaCoverage(delivery.zones) },
                  })
                }
              >
                Habilitar toda la provincia de Lima
              </button>
              <small>
                Habilita sus 43 distritos sin incluir Callao ni perder las zonas y tarifas
                guardadas. Puedes ajustar la selección en Cobertura por provincia.
              </small>
            </div>
          </details>
          <div className="v2-inline-heading">
            <strong>Zonas manuales</strong>
            <button
              type="button"
              className="button secondary small"
              disabled={delivery.zones.length >= MAX_DELIVERY_ZONES}
              onClick={() => {
                setManualPage(Math.ceil((manualZones.length + 1) / manualPageSize));
                setManualOpen(true);
                onChange({
                  ...value,
                  delivery: {
                    ...delivery,
                    zones: [
                      ...delivery.zones,
                      {
                        id: crypto.randomUUID(),
                        department: '',
                        province: '',
                        district: '',
                        feeCents: null,
                      },
                    ],
                  },
                });
              }}
            >
              <Plus size={14} />
              Agregar zona
            </button>
          </div>
          {delivery.enabled && !delivery.zones.some(deliveryZoneEnabled) && (
            <p className="v2-field-error">Habilita al menos una zona antes de guardar.</p>
          )}
          <details
            className="rn-delivery-legacy"
            open={manualOpen}
            onToggle={(event) => setManualOpen(event.currentTarget.open)}
          >
            <summary>Editar zonas y tarifas por distrito ({manualZones.length} manuales)</summary>
            <small>
              Las zonas manuales anteriores conservan sus identificadores y tarifas. Los distritos
              del directorio se administran en la selección por provincia.
            </small>
            {visibleManualZones.map((zone) => {
              const incompleteDraft = [zone.department, zone.province, zone.district].some(
                (name) => name.trim().length < 2,
              );
              const patchZone = (fields: Partial<typeof zone>) =>
                onChange({
                  ...value,
                  delivery: {
                    ...delivery,
                    zones: delivery.zones.map((item) =>
                      item.id === zone.id ? { ...item, ...fields } : item,
                    ),
                  },
                });
              return (
                <div className="v2-zone" key={zone.id}>
                  {!deliveryZoneEnabled(zone) && (
                    <small className="muted">Zona desactivada; su configuración se conserva.</small>
                  )}
                  <div className="form-grid">
                    <Field label="Departamento">
                      <input
                        value={zone.department}
                        required
                        minLength={2}
                        maxLength={100}
                        onChange={(event) => patchZone({ department: event.target.value })}
                      />
                    </Field>
                    <Field label="Provincia">
                      <input
                        value={zone.province}
                        required
                        minLength={2}
                        maxLength={100}
                        onChange={(event) => patchZone({ province: event.target.value })}
                      />
                    </Field>
                    <Field label="Distrito">
                      <input
                        value={zone.district}
                        required
                        minLength={2}
                        maxLength={100}
                        onChange={(event) => patchZone({ district: event.target.value })}
                      />
                    </Field>
                    <Field label="Tarifa en S/ (opcional)">
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        step="0.01"
                        defaultValue={zone.feeCents == null ? '' : zone.feeCents / 100}
                        onChange={(event) =>
                          patchZone({
                            feeCents:
                              event.target.value === ''
                                ? null
                                : Math.round(Number(event.target.value) * 100),
                          })
                        }
                      />
                    </Field>
                  </div>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() =>
                      onChange({
                        ...value,
                        delivery: {
                          ...delivery,
                          zones: incompleteDraft
                            ? delivery.zones.filter((item) => item.id !== zone.id)
                            : delivery.zones.map((item) =>
                                item.id === zone.id
                                  ? { ...item, enabled: !deliveryZoneEnabled(item) }
                                  : item,
                              ),
                        },
                      })
                    }
                  >
                    {incompleteDraft
                      ? 'Descartar borrador'
                      : deliveryZoneEnabled(zone)
                        ? 'Desactivar zona'
                        : 'Reactivar zona'}
                  </button>
                </div>
              );
            })}
            {manualZones.length > manualPageSize && (
              <div className="v2-inline-heading">
                <span>
                  Página {currentManualPage} de {lastManualPage}
                </span>
                <div className="v2-detail-actions">
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={currentManualPage <= 1}
                    onClick={() => setManualPage(currentManualPage - 1)}
                  >
                    Zonas manuales anteriores
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={currentManualPage >= lastManualPage}
                    onClick={() => setManualPage(currentManualPage + 1)}
                  >
                    Más zonas manuales
                  </button>
                </div>
              </div>
            )}
          </details>
          <a href={'/form/' + slug} target="_blank" rel="noopener noreferrer" className="text-link">
            Vista previa del formulario guardado
            <ExternalLink size={15} />
          </a>
        </fieldset>
      )}
      {(section === 'all' || section === 'delivery-calendar') && (
        <ScheduleEditor
          label="Calendario de delivery propio"
          delivery
          value={delivery.schedule}
          onChange={(schedule) => onChange({ ...value, delivery: { ...delivery, schedule } })}
        />
      )}
    </>
  );
}
