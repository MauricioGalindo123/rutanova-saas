import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { availability, limaNow, type Schedule } from '../shared/fulfillment';
import { formatScheduledDate } from './lib/api';

export default function FulfillmentCalendar({
  schedule,
  value,
  onChange,
  now,
  delivery = false,
  error,
  onUnavailable,
}: {
  schedule: Schedule;
  value: string;
  onChange: (date: string) => void;
  now: Date;
  delivery?: boolean;
  error?: string;
  onUnavailable?: (reason: string) => void;
}) {
  const id = useId();
  const today = limaNow(now, schedule.timeZone || 'America/Lima').date;
  const calendar = useRef<HTMLDivElement>(null);
  const [focusDate, setFocusDate] = useState('');
  const [navigationMessage, setNavigationMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((value || today).slice(0, 7));
  useEffect(() => {
    if (value) {
      const rule = availability(schedule, value, now);
      if (!rule.available) {
        onChange('');
        onUnavailable?.(rule.reason);
      }
    }
  }, [schedule, value, now, onChange, onUnavailable]);
  useEffect(() => {
    if (open && focusDate)
      calendar.current
        ?.querySelector<HTMLButtonElement>('[data-date="' + focusDate + '"]')
        ?.focus();
  }, [open, focusDate, month]);
  function goToNext() {
    for (let offset = 0; offset <= schedule.maxAdvanceDays; offset++) {
      const next = new Date(today + 'T12:00:00Z');
      next.setUTCDate(next.getUTCDate() + offset);
      const date = next.toISOString().slice(0, 10);
      if (availability(schedule, date, now).available) {
        setMonth(date.slice(0, 7));
        setFocusDate(date);
        setOpen(true);
        setNavigationMessage(
          'Fecha disponible: ' +
            formatScheduledDate(date) +
            '. Presiona el día para seleccionarlo.',
        );
        return;
      }
    }
    setNavigationMessage(
      'No hay fechas disponibles dentro del plazo permitido. Contacta al negocio.',
    );
  }
  const first = new Date(month + '-01T12:00:00Z');
  const offset = (first.getUTCDay() + 6) % 7;
  const length = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const max = new Date(today + 'T12:00:00Z');
  max.setUTCDate(max.getUTCDate() + schedule.maxAdvanceDays);
  const maxMonth = max.toISOString().slice(0, 7);
  function move(delta: number) {
    const date = new Date(first);
    date.setUTCMonth(date.getUTCMonth() + delta);
    setMonth(date.toISOString().slice(0, 7));
  }
  const availableCount = Array.from(
    { length },
    (_, index) => month + '-' + String(index + 1).padStart(2, '0'),
  ).filter((date) => availability(schedule, date, now).available).length;
  return (
    <div className="v2-calendar-field">
      <span id={id + '-label'} className="v2-field-label">
        {delivery ? 'Selecciona tu fecha de entrega' : 'Selecciona tu fecha de despacho'}
      </span>
      <button
        type="button"
        className="v2-calendar-trigger"
        aria-labelledby={id + '-label'}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={[id + '-help', error ? id + '-error' : ''].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined}
        data-field="scheduledDate"
        onClick={() => setOpen(!open)}
      >
        <span>{value ? formatScheduledDate(value) : 'Elegir una fecha disponible'}</span>
        <CalendarDays size={19} />
      </button>
      <input type="hidden" name="scheduledDate" value={value} />
      <button type="button" className="text-link" onClick={goToNext}>
        Ir a la próxima fecha disponible
      </button>
      {navigationMessage && <small role="status">{navigationMessage}</small>}
      {error && (
        <small className="v2-field-error" id={id + '-error'}>
          {error}
        </small>
      )}
      <small id={id + '-help'}>
        {delivery
          ? 'Entrega programada por el negocio, sujeta a confirmación.'
          : 'Es la fecha de entrega del paquete a la transportista; no es la fecha de llegada a destino.'}{' '}
        Zona horaria: {schedule.timeZone || 'America/Lima'}.
      </small>
      {open && (
        <div
          id={id}
          ref={calendar}
          className="v2-calendar"
          role="group"
          aria-label="Calendario de fechas disponibles"
        >
          <div className="v2-calendar-header">
            <button
              type="button"
              className="icon-button"
              aria-label="Mes anterior"
              disabled={month <= today.slice(0, 7)}
              onClick={() => move(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <strong aria-live="polite">
              {new Intl.DateTimeFormat('es-PE', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              }).format(first)}
            </strong>
            <button
              type="button"
              className="icon-button"
              aria-label="Mes siguiente"
              disabled={month >= maxMonth}
              onClick={() => move(1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="v2-calendar-grid">
            {['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'].map((day, index) => (
              <span className="v2-weekday" key={index}>
                {day}
              </span>
            ))}
            {Array.from({ length: offset }, (_, index) => (
              <span key={'blank-' + index} />
            ))}
            {Array.from({ length }, (_, index) => {
              const date = month + '-' + String(index + 1).padStart(2, '0');
              const rule = availability(schedule, date, now);
              return (
                <button
                  key={date}
                  data-date={date}
                  type="button"
                  disabled={!rule.available}
                  aria-pressed={value === date}
                  aria-label={formatScheduledDate(date) + '. ' + rule.reason}
                  title={rule.reason}
                  className={value === date ? 'selected' : ''}
                  onClick={() => {
                    onChange(date);
                    setOpen(false);
                  }}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
          <p className="v2-calendar-note" role="status">
            {availableCount
              ? 'Los días en gris no están disponibles. Selecciona un día habilitado.'
              : 'No hay fechas disponibles en este mes. Revisa el mes siguiente o consulta con el negocio.'}
          </p>
        </div>
      )}
    </div>
  );
}
