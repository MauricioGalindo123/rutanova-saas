import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  availability,
  defaultFulfillment,
  fulfillmentSchema,
  limaNow,
} from '../shared/fulfillment.ts';

test('un calendario antiguo inicializa delivery sin alterar el objeto ni compartir referencias', () => {
  const legacy = defaultFulfillment();
  legacy.dispatchSchedule.weekdays = [1, 3, 5];
  legacy.dispatchSchedule.cutoffTime = '18:00';
  legacy.dispatchSchedule.blockedDates = ['2026-12-25'];
  delete legacy.delivery.schedule;
  const before = JSON.stringify(legacy);
  const parsed = fulfillmentSchema.parse(legacy);
  assert.deepEqual(parsed.delivery.schedule, parsed.dispatchSchedule);
  assert.equal(JSON.stringify(legacy), before);
  parsed.delivery.schedule.weekdays.push(7);
  assert.deepEqual(parsed.dispatchSchedule.weekdays, [1, 3, 5]);
});

test('los calendarios ya independientes y los pedidos históricos no necesitan migración', () => {
  const config = defaultFulfillment();
  config.dispatchSchedule.weekdays = [1, 3, 5];
  config.delivery.schedule.weekdays = [6, 7];
  const before = structuredClone(config);
  const parsed = fulfillmentSchema.parse(config);
  assert.deepEqual(parsed, before);
  const at = new Date('2026-12-07T15:00:00Z'); // Monday, 10:00 Lima.
  assert.equal(availability(parsed.dispatchSchedule, '2026-12-09', at).available, true);
  assert.equal(availability(parsed.delivery.schedule, '2026-12-09', at).available, false);
  assert.equal(availability(parsed.dispatchSchedule, '2026-12-12', at).available, false);
  assert.equal(availability(parsed.delivery.schedule, '2026-12-12', at).available, true);
});

test('la compatibilidad no acepta calendarios explícitos inválidos ni días repetidos', () => {
  for (const invalid of [null, { weekdays: [6, 6] }, {}]) {
    const config = defaultFulfillment();
    config.delivery.schedule = invalid;
    assert.equal(fulfillmentSchema.safeParse(config).success, false);
  }
  const config = defaultFulfillment();
  config.dispatchSchedule.weekdays = [];
  config.delivery.schedule.weekdays = [];
  const parsed = fulfillmentSchema.parse(config);
  assert.equal(
    availability(parsed.dispatchSchedule, '2026-12-09', new Date('2026-12-07T15:00:00Z')).available,
    false,
  );
});

mkdirSync(new URL('../.test-state/', import.meta.url), { recursive: true });
const entry = new URL('../.test-state/mode-schedules-server.mjs', import.meta.url);
await build({
  entryPoints: [fileURLToPath(new URL('../server/fulfillment.ts', import.meta.url))],
  outfile: fileURLToPath(entry),
  platform: 'node',
  format: 'esm',
  packages: 'external',
  bundle: true,
  logLevel: 'silent',
});
const { validateFulfillment } = await import(entry.href);

test('backend valida agencia/delivery y aislamiento de calendarios antes del destino', async () => {
  let destinations = 0;
  const source = defaultFulfillment();
  source.dispatchSchedule.weekdays = [1, 3, 5];
  source.delivery.schedule.weekdays = [6, 7];
  source.delivery.enabled = true;
  source.delivery.zones = [
    {
      id: 'private-zone',
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
      feeCents: null,
    },
  ];
  const tenant = { fulfillment_settings: JSON.stringify(source) };
  const other = structuredClone(source);
  other.dispatchSchedule.weekdays = [6, 7];
  other.delivery.schedule.weekdays = [1, 3, 5];
  const otherTenant = { fulfillment_settings: JSON.stringify(other) };
  const today = limaNow().date;
  const next = (weekday) => {
    const day = new Date(today + 'T12:00:00Z');
    do day.setUTCDate(day.getUTCDate() + 1);
    while ((day.getUTCDay() || 7) !== weekday);
    return day.toISOString().slice(0, 10);
  };
  const monday = next(1),
    saturday = next(6);
  const agency = {
    deliveryMethod: 'agency',
    scheduledDate: monday,
    carrierId: 'shalom',
    agencyId: 'synthetic',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
  };
  const delivery = {
    deliveryMethod: 'delivery',
    scheduledDate: saturday,
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    deliveryZoneId: 'private-zone',
    deliveryAddress: 'Dirección sintética 123',
  };
  const context = { env: {} };
  const validateDestination = async () => {
    destinations++;
  };
  const unavailable = (error) => error.status === 422;
  assert.deepEqual(await validateFulfillment(context, tenant, agency, validateDestination), {
    internal: null, published: null,
  });
  assert.deepEqual(await validateFulfillment(context, tenant, delivery), {
    internal: null, published: null,
  });
  await assert.rejects(
    validateFulfillment(
      context,
      tenant,
      { ...agency, scheduledDate: saturday },
      validateDestination,
    ),
    unavailable,
  );
  await assert.rejects(
    validateFulfillment(context, tenant, { ...delivery, scheduledDate: monday }),
    unavailable,
  );
  await assert.rejects(
    validateFulfillment(context, otherTenant, agency, validateDestination),
    unavailable,
  );
  await assert.rejects(validateFulfillment(context, otherTenant, delivery), unavailable);
  assert.equal(destinations, 1);
});
