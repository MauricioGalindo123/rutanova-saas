import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultFulfillment,
  deliveryCoverageUpdateError,
  fulfillmentSchema,
  publicDeliveryZones,
} from '../shared/fulfillment.ts';
import {
  addUbigeoCoverage,
  removeUbigeoCoverage,
  enabledDeliveryZones,
  deliveryZoneEnabled,
  coverageUbigeo,
  limaCoverage,
  MAX_DELIVERY_ZONES,
} from '../shared/delivery-coverage.ts';
import { PERU_UBIGEO_DISTRICTS, findUbigeo } from '../shared/peru-ubigeo.ts';

const zone = (code, feeCents = null) => {
  const row = findUbigeo(code);
  return {
    id: 'historical-' + code,
    ubigeo: code,
    department: row.department,
    province: row.province,
    district: row.district,
    feeCents,
  };
};

test('zonas sin flag conservan su semántica histórica y el estado desactivado exige booleano', () => {
  const existing = [zone('150122'), zone('070101', 0), zone('040101', 2750)];
  const settings = defaultFulfillment();
  settings.delivery.enabled = true;
  settings.delivery.zones = existing;
  assert.deepEqual(fulfillmentSchema.parse(settings).delivery.zones, existing);
  assert.equal(existing.every(deliveryZoneEnabled), true);
  for (const enabled of ['false', 0, null]) {
    const invalid = structuredClone(settings);
    invalid.delivery.zones[0].enabled = enabled;
    assert.equal(fulfillmentSchema.safeParse(invalid).success, false);
  }
});

test('desactivar y reactivar conserva IDs, nombres, códigos y tarifas null/cero/importe', () => {
  const original = [zone('150122'), zone('070101', 0), zone('040101', 2750)];
  const before = structuredClone(original);
  const codes = original.map((row) => row.ubigeo);
  const disabled = removeUbigeoCoverage(original, codes);
  assert.deepEqual(original, before, 'No se modifican los objetos de la configuración previa.');
  assert.equal(disabled.length, original.length);
  assert.equal(enabledDeliveryZones(disabled).length, 0);
  assert.deepEqual(
    disabled,
    original.map((row) => ({ ...row, enabled: false })),
  );
  assert.deepEqual(removeUbigeoCoverage(disabled, codes), disabled);
  const restored = addUbigeoCoverage(disabled, codes);
  assert.deepEqual(restored, original);
  assert.deepEqual(
    restored.map((row) => row.feeCents),
    [null, 0, 2750],
  );
  assert.equal(new Set(restored.map((row) => row.id)).size, original.length);
  assert.equal(deliveryCoverageUpdateError(disabled, original), null);
  assert.equal(deliveryCoverageUpdateError(restored, disabled), null);
});

test('la proyección pública omite zonas inactivas, estados internos y todo importe', () => {
  const first = zone('150122', 1500);
  const disabled = { ...zone('070101', 0), enabled: false };
  const another = { ...zone('040101'), enabled: true };
  const result = publicDeliveryZones([first, disabled, another]);
  assert.deepEqual(
    result.map((row) => row.id),
    [first.id, another.id],
  );
  for (const row of result) {
    assert.equal(Object.hasOwn(row, 'feeCents'), false);
    assert.equal(Object.hasOwn(row, 'enabled'), false);
  }
  assert.deepEqual(disabled, { ...zone('070101', 0), enabled: false });
});

test('una cobertura completamente desactivada se guarda con delivery apagado y sin perder filas', () => {
  const settings = defaultFulfillment();
  settings.delivery.zones = [{ ...zone('150122'), enabled: false }];
  assert.deepEqual(fulfillmentSchema.parse(settings).delivery.zones, settings.delivery.zones);
  settings.delivery.enabled = true;
  assert.equal(fulfillmentSchema.safeParse(settings).success, false);
  settings.delivery.zones = addUbigeoCoverage(settings.delivery.zones, ['150122']);
  assert.equal(fulfillmentSchema.safeParse(settings).success, true);
  const duplicated = structuredClone(settings);
  duplicated.delivery.zones.push({ ...settings.delivery.zones[0], id: 'new-copy', enabled: false });
  assert.equal(fulfillmentSchema.safeParse(duplicated).success, false);
});

test('seleccionar todos reactiva dentro del límite completo sin crear duplicados ni mezclar Callao', () => {
  const all = PERU_UBIGEO_DISTRICTS.map((row) => zone(row.code));
  const legacy = Array.from({ length: MAX_DELIVERY_ZONES - all.length }, (_, index) => ({
    id: 'legacy-' + index,
    department: 'Anterior',
    province: 'Anterior',
    district: 'Ruta ' + index,
    feeCents: index === 0 ? 0 : null,
  }));
  const original = [...all, ...legacy];
  const lima = all.filter((row) => row.ubigeo.startsWith('1501')).map((row) => row.ubigeo);
  assert.equal(lima.length, 43);
  const disabled = removeUbigeoCoverage(original, lima);
  assert.equal(disabled.length, MAX_DELIVERY_ZONES);
  assert.equal(enabledDeliveryZones(disabled).length, original.length - 43);
  assert.deepEqual(addUbigeoCoverage(disabled, lima), original);
  assert.deepEqual(
    disabled.filter((row) => coverageUbigeo(row)?.startsWith('0701')),
    original.filter((row) => coverageUbigeo(row)?.startsWith('0701')),
  );
});

test('el preset Lima43 reactiva zonas históricas y deja Callao desactivado aparte', () => {
  const lima = limaCoverage([]).map((row, index) => ({
    ...row,
    feeCents: index === 0 ? 0 : index === 1 ? 1750 : null,
  }));
  const callao = { ...zone('070101', 3200), enabled: false };
  const all = [...lima.map((row) => ({ ...row, enabled: false })), callao];
  const restored = limaCoverage(all);
  assert.deepEqual(restored.slice(0, 43), lima);
  assert.deepEqual(restored.at(-1), callao);
  assert.equal(enabledDeliveryZones(restored).length, 43);
});
