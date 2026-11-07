import { z } from 'zod';
import { type Schedule, type FulfillmentSettings, limaNow, TIME_ZONE } from './fulfillment.ts';
export const reminderSettingsSchema = z
  .object({
    enabled: z.boolean(),
    hoursBefore: z
      .array(z.number().int().min(1).max(168))
      .max(4)
      .refine((v) => new Set(v).size === v.length, 'Horas repetidas.'),
    cutoffMinutes: z.number().int().min(0).max(240),
    pendingHours: z.number().int().min(1).max(168).nullable(),
  })
  .strict();
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;
export const defaultReminders = (): ReminderSettings => ({
  enabled: true,
  hoursBefore: [24, 12],
  cutoffMinutes: 60,
  pendingHours: 2,
});
export function readReminders(raw?: string | null) {
  try {
    return reminderSettingsSchema.parse(raw && raw !== '{}' ? JSON.parse(raw) : defaultReminders());
  } catch {
    return { ...defaultReminders(), enabled: false };
  }
}
/** Converts a company wall clock to UTC, checking the round trip rather than assuming a fixed offset. */
export function localInstant(
  date: string,
  time: string,
  timeZone = TIME_ZONE as string,
): number | null {
  const [y, m, d] = date.split('-').map(Number),
    [h, min] = time.split(':').map(Number);
  const desired = Date.UTC(y, m - 1, d, h, min);
  if (!Number.isFinite(desired)) return null;
  let utc = desired;
  for (let i = 0; i < 4; i++) {
    const p = limaNow(new Date(utc), timeZone);
    const [py, pm, pd] = p.date.split('-').map(Number);
    const actual = Date.UTC(py, pm - 1, pd, Math.floor(p.minuteOfDay / 60), p.minuteOfDay % 60);
    const difference = desired - actual;
    if (!difference) return utc;
    utc += difference;
  }
  return null;
}
export function dispatchInstant(
  settings: FulfillmentSettings,
  date: string | null | undefined,
  method = 'agency',
) {
  if (!date) return null;
  const schedule = method === 'delivery' ? settings.delivery.schedule : settings.dispatchSchedule;
  return localInstant(
    date,
    schedule.dispatchTime || schedule.cutoffTime,
    schedule.timeZone || TIME_ZONE,
  );
}
export function urgency(
  settings: FulfillmentSettings,
  shipment: { scheduledDate?: string | null; deliveryMethod?: string; status: string },
  now = Date.now(),
) {
  if (['despachado', 'cancelado'].includes(shipment.status)) return null;
  const at = dispatchInstant(settings, shipment.scheduledDate, shipment.deliveryMethod);
  if (at === null) return null;
  const hours = (at - now) / 3600000;
  return hours < 0 ? 'Vencido' : hours <= 12 ? 'Urgente' : hours <= 24 ? 'Próximo despacho' : null;
}
export function scheduleZone(schedule: Schedule) {
  return schedule.timeZone || TIME_ZONE;
}
