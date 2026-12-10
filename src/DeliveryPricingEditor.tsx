import { useState } from 'react';
import {
  DELIVERY_COVERAGE_NAME_MAX_LENGTH,
  deliveryPresentation,
  deliveryZoneEnabled,
  publicDeliveryFee,
  type DeliverySettings,
} from '../shared/fulfillment';
import DeliveryInformation from './DeliveryInformation';
import { Field } from './components';

const pageSize = 12;
const defaultWindow = { start: '14:00', end: '20:00', published: false };
const pricePattern = '[0-9]{1,6}([.,][0-9]{1,2})?';
function cents(value: string) {
  if (!new RegExp('^' + pricePattern + '$').test(value)) return null;
  const price = Math.round(Number(value.replace(',', '.')) * 100);
  return price <= 10000000 ? price : null;
}

export default function DeliveryPricingEditor({
  delivery,
  onChange,
}: {
  delivery: DeliverySettings;
  onChange: (delivery: DeliverySettings) => void;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const patch = (fields: Partial<DeliverySettings>) => onChange({ ...delivery, ...fields });
  const mode = delivery.pricingMode ?? 'pending';
  const window = delivery.deliveryWindow ?? defaultWindow;
  const enabled = delivery.zones.filter(deliveryZoneEnabled);
  const filter = query.trim().toLocaleLowerCase('es-PE');
  const filtered = enabled.filter((zone) =>
    [zone.district, zone.province, zone.department]
      .join(' ')
      .toLocaleLowerCase('es-PE')
      .includes(filter),
  );
  const last = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, last);
  const previewZone = filtered[(current - 1) * pageSize] ?? enabled[0];
  const previewFee =
    mode === 'flat'
      ? delivery.flatRate?.publicFeeCents
      : previewZone && publicDeliveryFee(delivery, previewZone);
  return (
    <div className="form-stack">
      <Field
        label="Nombre de la zona de cobertura"
        hint="Aparece debajo de Delivery. Los distritos habilitados siguen delimitando la cobertura."
      >
        <input
          placeholder="Ej. Lima y Callao"
          maxLength={DELIVERY_COVERAGE_NAME_MAX_LENGTH}
          value={delivery.coverageName ?? ''}
          onChange={(event) => patch({ coverageName: event.target.value })}
        />
      </Field>
      <Field label="Modalidad de cobro">
        <select
          value={mode}
          onChange={(event) => {
            const pricingMode = event.target.value as NonNullable<DeliverySettings['pricingMode']>;
            patch({ pricingMode });
          }}
        >
          <option value="pending">Precio por confirmar</option>
          <option value="flat">Tarifa plana</option>
          <option value="district">Tarifa por distrito</option>
        </select>
      </Field>
      {mode === 'flat' && (
        <Field
          label="Tarifa plana en soles"
          hint="Este precio se publica para todos los distritos habilitados. Usa 0 para delivery gratis."
        >
          <input
            type="text"
            pattern={pricePattern}
            maxLength={9}
            inputMode="decimal"
            required={delivery.enabled}
            defaultValue={
              delivery.flatRate?.publicFeeCents == null
                ? ''
                : delivery.flatRate.publicFeeCents / 100
            }
            onChange={(event) =>
              patch({
                flatRate: {
                  enabled: delivery.flatRate?.enabled ?? false,
                  feeCents: delivery.flatRate?.feeCents ?? null,
                  publicFeeCents: cents(event.target.value),
                },
              })
            }
          />
        </Field>
      )}
      {mode === 'district' && (
        <details open>
          <summary>Precios para distritos habilitados</summary>
          <div className="form-stack">
            <p className="muted">
              {enabled.filter((zone) => zone.publicFeeCents == null).length} distritos sin precio.
              Usa 0 para delivery gratis.
            </p>
            <Field label="Buscar distrito para editar su precio">
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
              />
            </Field>
            {filtered.length === 0 && <p className="muted">No hay distritos que coincidan.</p>}
            <div className="form-grid">
              {filtered.slice((current - 1) * pageSize, current * pageSize).map((zone) => (
                <Field key={zone.id} label={`Precio en S/ · ${zone.district}, ${zone.province}`}>
                  <input
                    type="text"
                    pattern={pricePattern}
                    maxLength={9}
                    inputMode="decimal"
                    required={delivery.enabled}
                    defaultValue={zone.publicFeeCents == null ? '' : zone.publicFeeCents / 100}
                    onChange={(event) => {
                      const publicFeeCents = cents(event.target.value);
                      patch({
                        zones: delivery.zones.map((item) =>
                          item.id === zone.id ? { ...item, publicFeeCents } : item,
                        ),
                      });
                    }}
                  />
                </Field>
              ))}
            </div>
            {last > 1 && (
              <div className="v2-inline-heading">
                <button
                  type="button"
                  className="button secondary small"
                  disabled={current === 1}
                  onClick={() => setPage(current - 1)}
                >
                  Precios anteriores
                </button>
                <span>
                  Página {current} de {last}
                </span>
                <button
                  type="button"
                  className="button secondary small"
                  disabled={current === last}
                  onClick={() => setPage(current + 1)}
                >
                  Más precios
                </button>
              </div>
            )}
          </div>
        </details>
      )}
      <Field
        label="Mensaje de delivery (opcional)"
        hint="Aparece junto al precio cuando el comprador elige su distrito."
      >
        <textarea
          maxLength={300}
          rows={3}
          defaultValue={delivery.deliveryMessage ?? ''}
          onInput={(event) => patch({ deliveryMessage: event.currentTarget.value })}
        />
      </Field>
      <div className="form-grid">
        <Field label="Inicio de entregas (hora de Lima)">
          <input
            type="time"
            value={window.start}
            required
            onChange={(event) =>
              patch({ deliveryWindow: { ...window, start: event.target.value } })
            }
          />
        </Field>
        <Field label="Fin de entregas (hora de Lima)">
          <input
            type="time"
            value={window.end}
            required
            onChange={(event) => patch({ deliveryWindow: { ...window, end: event.target.value } })}
          />
        </Field>
      </div>
      <label className="check-label">
        <input
          type="checkbox"
          checked={window.published}
          onChange={(event) =>
            patch({ deliveryWindow: { ...window, published: event.target.checked } })
          }
        />
        <span>Mostrar horario en el formulario público</span>
      </label>
      <div>
        <small>
          Vista previa{mode === 'district' && previewZone ? ' · ' + previewZone.district : ''}
        </small>
        <p>Delivery{delivery.coverageName?.trim() ? ' — ' + delivery.coverageName.trim() : ''}</p>
        <DeliveryInformation fee={previewFee} presentation={deliveryPresentation(delivery)} />
      </div>
    </div>
  );
}
