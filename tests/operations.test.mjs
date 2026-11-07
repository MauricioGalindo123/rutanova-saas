import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultSchedule,
  defaultFulfillment,
  scheduleSchema,
  availability,
} from '../shared/fulfillment.ts';
import {
  localInstant,
  dispatchInstant,
  urgency,
  readReminders,
  reminderSettingsSchema,
} from '../shared/operations.ts';
test('hora empresarial usa Lima por defecto y distingue despacho de corte', () => {
  const f = defaultFulfillment();
  f.dispatchSchedule.cutoffTime = '07:00';
  f.dispatchSchedule.dispatchTime = '08:30';
  assert.equal(dispatchInstant(f, '2026-11-10'), Date.parse('2026-11-10T13:30:00Z'));
  assert.equal(localInstant('2026-11-10', '07:00'), Date.parse('2026-11-10T12:00:00Z'));
  assert.deepEqual(scheduleSchema.parse(defaultSchedule()), defaultSchedule());
});
test('zona empresarial aplica día y corte locales sin alterar calendarios', () => {
  const s = { ...defaultSchedule(), cutoffTime: '07:00', timeZone: 'Europe/Madrid' };
  assert.equal(availability(s, '2026-11-10', new Date('2026-11-10T05:59:00Z')).available, true);
  assert.equal(availability(s, '2026-11-10', new Date('2026-11-10T06:01:00Z')).available, false);
  assert.equal(scheduleSchema.safeParse({ ...s, timeZone: 'no-existe' }).success, false);
  assert.equal(scheduleSchema.safeParse({ ...s, dispatchTime: '25:30' }).success, false);
});
test('conversión zona horaria verifica saltos DST y redondeo válido', () => {
  assert.equal(localInstant('2026-03-08', '02:30', 'America/New_York'), null);
  assert.equal(
    localInstant('2026-03-08', '03:30', 'America/New_York'),
    Date.parse('2026-03-08T07:30:00Z'),
  );
  assert.equal(
    localInstant('2026-11-10', '08:30', 'Europe/Madrid'),
    Date.parse('2026-11-10T07:30:00Z'),
  );
});
test('urgencia respeta estados, fechas ausentes y hora empresarial', () => {
  const f = defaultFulfillment();
  f.dispatchSchedule.dispatchTime = '08:30';
  const s = { status: 'recibido', scheduledDate: '2026-11-10' };
  assert.equal(urgency(f, s, Date.parse('2026-11-10T12:00:00Z')), 'Urgente');
  assert.equal(urgency(f, s, Date.parse('2026-11-10T14:00:00Z')), 'Vencido');
  assert.equal(urgency(f, { ...s, status: 'despachado' }), null);
  assert.equal(urgency(f, { ...s, status: 'cancelado' }), null);
  assert.equal(urgency(f, { status: 'recibido' }), null);
});
test('recordatorios son configurables, rechazando duplicados y valores peligrosos', () => {
  const d = readReminders('{}');
  assert.deepEqual(d.hoursBefore, [24, 12]);
  assert.equal(readReminders('{incorrecto').enabled, false);
  assert.equal(reminderSettingsSchema.safeParse({ ...d, hoursBefore: [24, 24] }).success, false);
  assert.equal(
    reminderSettingsSchema.safeParse({ ...d, hoursBefore: [1, 2, 3, 4, 5] }).success,
    false,
  );
  assert.equal(reminderSettingsSchema.safeParse({ ...d, cutoffMinutes: 241 }).success, false);
  assert.equal(
    reminderSettingsSchema.safeParse({
      ...d,
      enabled: false,
      hoursBefore: [48, 6],
      pendingHours: null,
    }).success,
    true,
  );
});
