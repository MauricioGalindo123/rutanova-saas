import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultFulfillment,
  deliveryCoverageUpdateError,
  deliveryFee,
  deliveryZoneSchema,
  fulfillmentSchema,
} from '../shared/fulfillment.ts';
import { MAX_DELIVERY_ZONES, limaCoverage } from '../shared/delivery-coverage.ts';
import { PERU_UBIGEO_DISTRICTS, findUbigeo } from '../shared/peru-ubigeo.ts';

const zone = (record, overrides = {}) => ({
  id: 'pe-' + record.code,
  ubigeo: record.code,
  department: record.department,
  province: record.province,
  district: record.district,
  feeCents: null,
  ...overrides,
});
const settings = (zones) => {
  const config = defaultFulfillment();
  config.delivery.enabled = true;
  config.delivery.zones = zones;
  return config;
};

test('delivery nacional valida Lima43, Callao7 y distritos de Arequipa, Cusco y La Libertad por ubigeo', () => {
  assert.equal(PERU_UBIGEO_DISTRICTS.filter((row) => row.provinceCode === '1501').length, 43);
  assert.equal(PERU_UBIGEO_DISTRICTS.filter((row) => row.provinceCode === '0701').length, 7);
  for (const code of ['150122', '070101', '040101', '080101', '130101']) {
    const record = findUbigeo(code);
    assert.ok(record, code);
    const input = zone(record);
    assert.equal(deliveryZoneSchema.safeParse(input).success, true);
    assert.equal(deliveryCoverageUpdateError([input], []), null);
  }
  const lima = limaCoverage([]);
  assert.equal(lima.length, 43);
  assert.equal(deliveryCoverageUpdateError(lima, []), null);
});

test('ubicaciones legacy sin código conservan nombres, ID, ausencia de ubigeo y tarifas null/cero', () => {
  const legacy = {
    id: 'old-route',
    department: 'Departamento heredado',
    province: 'Provincia heredada',
    district: 'Zona heredada',
    feeCents: null,
  };
  const original = settings([legacy]);
  assert.deepEqual(fulfillmentSchema.parse(original), original);
  assert.equal(deliveryCoverageUpdateError([legacy], [legacy]), null);
  assert.equal(deliveryCoverageUpdateError([{ ...legacy, feeCents: 0 }], [legacy]), null);
  assert.equal(deliveryCoverageUpdateError([{ ...legacy, feeCents: 1850 }], [legacy]), null);
  assert.ok(deliveryCoverageUpdateError([legacy], []));
  assert.ok(deliveryCoverageUpdateError([{ ...legacy, id: 'new-route' }], [legacy]));
  assert.ok(deliveryCoverageUpdateError([{ ...legacy, district: 'Otra zona heredada' }], [legacy]));
  assert.ok(deliveryCoverageUpdateError([{ ...legacy, district: 'ZONA HEREDADA' }], [legacy]));
  const official = zone(findUbigeo('150122'));
  delete official.ubigeo;
  assert.equal(deliveryCoverageUpdateError([official], []), null);
  assert.deepEqual(fulfillmentSchema.parse(settings([official])).delivery.zones, [official]);
  assert.equal(Object.hasOwn(official, 'ubigeo'), false);
});

test('ubigeo desconocido, longitud incorrecta y nombres de otra localidad se rechazan', () => {
  const correct = zone(findUbigeo('150122'));
  for (const input of [
    { ...correct, ubigeo: '999999' },
    { ...correct, ubigeo: '70101' },
    { ...correct, ubigeo: 150122 },
    { ...correct, ubigeo: '040101' },
    { ...correct, department: 'Departamento inventado' },
    { ...correct, province: 'Provincia inventada' },
    { ...correct, district: 'Distrito inventado' },
  ])
    assert.equal(deliveryZoneSchema.safeParse(input).success, false);
  const uppercase = Object.fromEntries(
    Object.entries(correct).map(([key, value]) =>
      ['department', 'province', 'district'].includes(key)
        ? [key, value.toUpperCase()]
        : [key, value],
    ),
  );
  assert.equal(deliveryZoneSchema.safeParse(uppercase).success, true);
  const accented = zone(findUbigeo('150103'));
  for (const field of ['department', 'province', 'district'])
    accented[field] = accented[field].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  assert.equal(deliveryZoneSchema.safeParse(accented).success, true);
});

test('duplicados por código o geografía normalizada fallan aunque tengan IDs distintos', () => {
  const first = zone(findUbigeo('150122'));
  const second = { ...first, id: 'another-id', district: first.district.toUpperCase() };
  assert.equal(fulfillmentSchema.safeParse(settings([first, second])).success, false);
  delete second.ubigeo;
  assert.equal(fulfillmentSchema.safeParse(settings([first, second])).success, false);
  const accented = zone(findUbigeo('150102'));
  const plain = { ...accented, id: 'without-accent' };
  delete plain.ubigeo;
  plain.district = plain.district.normalize('NFD').replace(/\p{M}/gu, '');
  assert.equal(fulfillmentSchema.safeParse(settings([accented, plain])).success, false);
});

test('cobertura completa supera cien y cabe en la solicitud de3MiB; el límite sigue acotado', (t) => {
  const zones = PERU_UBIGEO_DISTRICTS.map((record) => zone(record));
  const config = settings(zones);
  assert.ok(zones.length > 100);
  assert.equal(MAX_DELIVERY_ZONES, zones.length + 100);
  assert.equal(fulfillmentSchema.safeParse(config).success, true);
  assert.equal(deliveryCoverageUpdateError(zones, []), null);
  const bytes = Buffer.byteLength(JSON.stringify({ fulfillment: config, enabledCarriers: [] }));
  assert.ok(bytes < 3 * 1024 * 1024, bytes + ' bytes');
  t.diagnostic(zones.length + ' distritos; configuración UTF8 de ' + bytes + ' bytes.');
  const legacy = Array.from({ length: 101 }, (_, index) => ({
    id: 'legacy-' + index,
    department: 'Legacy',
    province: 'Legacy',
    district: 'Legacy ' + index,
    feeCents: null,
  }));
  assert.equal(fulfillmentSchema.safeParse(settings([...zones, ...legacy])).success, false);
});

test('tarifa plana nacional no altera tarifas individuales null/cero/importe', () => {
  const config = settings([
    zone(findUbigeo('150122')),
    zone(findUbigeo('070101'), { feeCents: 0 }),
    zone(findUbigeo('040101'), { feeCents: 1750 }),
  ]);
  assert.deepEqual(
    config.delivery.zones.map((row) => deliveryFee(config.delivery, row)),
    [null, 0, 1750],
  );
  config.delivery.flatRate = { enabled: true, feeCents: 2100 };
  assert.equal(fulfillmentSchema.safeParse(config).success, true);
  assert.deepEqual(
    config.delivery.zones.map((row) => deliveryFee(config.delivery, row)),
    [2100, 2100, 2100],
  );
  assert.deepEqual(
    config.delivery.zones.map((row) => row.feeCents),
    [null, 0, 1750],
  );
  config.delivery.flatRate.enabled = false;
  assert.deepEqual(
    config.delivery.zones.map((row) => deliveryFee(config.delivery, row)),
    [null, 0, 1750],
  );
});

test('alias heredados con y sin tilde se leen y conservan; no permiten crear nuevas duplicaciones', () => {
  const previous = [
    { id: 'old-accented', department: 'Lima', province: 'Lima', district: 'Ancón', feeCents: null },
    { id: 'old-plain', department: 'Lima', province: 'Lima', district: 'Ancon', feeCents: 0 },
  ];
  const config = settings(previous);
  assert.deepEqual(fulfillmentSchema.parse(config).delivery.zones, previous);
  assert.equal(deliveryCoverageUpdateError(previous, previous), null);
  assert.equal(
    deliveryCoverageUpdateError([{ ...previous[0], feeCents: 1200 }, previous[1]], previous),
    null,
  );
  assert.ok(deliveryCoverageUpdateError(previous, []));
  assert.ok(
    deliveryCoverageUpdateError([previous[0], { ...previous[1], id: 'new-copy' }], previous),
  );
  assert.ok(
    deliveryCoverageUpdateError(
      [...previous, { ...previous[0], id: 'third-copy', district: 'ANCON' }],
      previous,
    ),
  );
  assert.equal(
    fulfillmentSchema.safeParse(settings([previous[0], { ...previous[0], id: 'same-name' }]))
      .success,
    false,
  );
});

test('espacios internos no permiten duplicar nuevos distritos y conservan alias históricos intactos', () => {
  const previous = [
    { id: 'old-one-space', department: 'Lima', province: 'Lima', district: 'San Luis', feeCents: null },
    { id: 'old-two-spaces', department: 'Lima', province: 'Lima', district: 'San  Luis', feeCents: 0 },
  ];
  assert.deepEqual(fulfillmentSchema.parse(settings(previous)).delivery.zones, previous);
  assert.equal(deliveryCoverageUpdateError(previous, previous), null);
  assert.ok(deliveryCoverageUpdateError(previous, []));
  assert.ok(deliveryCoverageUpdateError([previous[0], { ...previous[1], id: 'new-copy' }], previous));
  const coded = zone(findUbigeo('150134'));
  assert.equal(coded.district, 'SAN LUIS');
  assert.equal(
    deliveryZoneSchema.safeParse({ ...coded, district: 'SAN  LUIS' }).success,
    true,
  );
  assert.equal(
    fulfillmentSchema.safeParse(settings([coded, { ...previous[1], id: 'legacy-copy' }])).success,
    false,
  );
});
