import { useState } from 'react';
import type { ReminderSettings } from '../shared/operations';
import { Field } from './components';
export default function ReminderSettingsEditor({
  value,
  onChange,
}: {
  value: ReminderSettings;
  onChange: (v: ReminderSettings) => void;
}) {
  const [customHour, setCustomHour] = useState('');
  const h = Number(customHour);
  const validHour =
    Number.isInteger(h) &&
    h >= 1 &&
    h <= 168 &&
    value.hoursBefore.length < 4 &&
    !value.hoursBefore.includes(h);
  return (
    <fieldset>
      <legend>Recordatorios internos</legend>
      <p className="muted">
        Avisos dentro del panel; no envían mensajes ni correos. En staging requieren activar el
        proceso programado.
      </p>
      <label className="check-label">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
        />
        Activar recordatorios para este negocio
      </label>
      <div className="form-grid">
        <Field label="Horas antes del despacho" hint="Selecciona los avisos que necesitas.">
          <div className="rn-actions">
            {[...new Set([24, 12, ...value.hoursBefore])]
              .sort((a, b) => b - a)
              .map((h) => (
                <label className="check-label" key={h}>
                  <input
                    type="checkbox"
                    checked={value.hoursBefore.includes(h)}
                    disabled={!value.hoursBefore.includes(h) && value.hoursBefore.length >= 4}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        hoursBefore: e.target.checked
                          ? [...value.hoursBefore, h]
                          : value.hoursBefore.filter((v) => v !== h),
                      })
                    }
                  />
                  {h} h
                </label>
              ))}
          </div>
        </Field>
        <Field label="Añadir anticipación (horas)" hint="De 1 a 168 horas. Hasta cuatro avisos.">
          <div className="rn-actions">
            <input
              type="number"
              min={1}
              max={168}
              value={customHour}
              onChange={(e) => setCustomHour(e.target.value)}
            />
            <button
              type="button"
              className="button secondary small"
              disabled={!validHour}
              onClick={() => {
                if (validHour) {
                  onChange({ ...value, hoursBefore: [...value.hoursBefore, h] });
                  setCustomHour('');
                }
              }}
            >
              Añadir aviso
            </button>
          </div>
        </Field>
        <Field label="Minutos antes del corte" hint="0 desactiva este aviso.">
          <input
            type="number"
            min={0}
            max={240}
            required
            value={value.cutoffMinutes}
            onChange={(e) => onChange({ ...value, cutoffMinutes: Number(e.target.value) })}
          />
        </Field>
        <Field label="Pedido recibido sin preparar (horas)">
          <select
            value={value.pendingHours ?? ''}
            onChange={(e) =>
              onChange({ ...value, pendingHours: e.target.value ? Number(e.target.value) : null })
            }
          >
            <option value="">Desactivado</option>
            {[
              ...new Set(
                [1, 2, 4, 8, 12, 24, value.pendingHours].filter((h): h is number => h !== null),
              ),
            ].map((h) => (
              <option key={h} value={h}>
                {h} horas
              </option>
            ))}
          </select>
        </Field>
      </div>
    </fieldset>
  );
}
