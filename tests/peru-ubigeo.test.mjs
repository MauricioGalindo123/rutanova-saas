import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERU_UBIGEO_DISTRICTS,
  PERU_UBIGEO_METADATA,
  ubigeoDepartments,
  ubigeoProvinces,
  ubigeoDistricts,
  findUbigeo,
  findUbigeoByNames,
} from '../shared/peru-ubigeo.ts';
import {
  addUbigeoCoverage,
  removeUbigeoCoverage,
  coverageUbigeo,
  limaCoverage,
  enabledDeliveryZones,
} from '../shared/delivery-coverage.ts';

test('snapshot INEI mantiene jerarquía única, códigos de seis dígitos y nombres normalizados', () => {
  assert.equal(PERU_UBIGEO_METADATA.version, '2026-11-04');
  assert.equal(
    PERU_UBIGEO_METADATA.sourceSha256,
    '9ebf248eb8950bcbe6a11e95f01af8998cef3d644d5ac32f539af45f1d0564bc',
  );
  assert.equal(ubigeoDepartments().length, 25);
  assert.equal(ubigeoDepartments().flatMap((d) => ubigeoProvinces(d.code)).length, 196);
  assert.equal(PERU_UBIGEO_DISTRICTS.length, 1893);
  assert.equal(new Set(PERU_UBIGEO_DISTRICTS.map((d) => d.code)).size, 1893);
  for (const district of PERU_UBIGEO_DISTRICTS) {
    assert.match(district.code, /^\d{6}$/);
    assert.notEqual(district.code.slice(4), '00');
    assert.equal(district.code.slice(0, 2), district.departmentCode);
    assert.equal(district.code.slice(0, 4), district.provinceCode);
    assert.ok(
      ubigeoProvinces(district.departmentCode).some((p) => p.code === district.provinceCode),
    );
    assert.equal(findUbigeo(district.code), district);
    assert.equal(findUbigeoByNames(district), district);
    assert.equal(district.district, district.district.normalize('NFC').trim());
    assert.doesNotMatch(district.district, /\d+\/$/);
  }
  assert.equal(findUbigeo('120307').district, 'SANGANI');
  assert.equal(findUbigeo('130112').district, 'ALTO TRUJILLO');
});

test('departamento y provincia filtran catálogo: Lima43 y Callao7 nunca se mezclan', () => {
  assert.equal(ubigeoDistricts('1501').length, 43);
  assert.equal(ubigeoDistricts('0701').length, 7);
  assert.ok(
    ubigeoProvinces('15').every((p) => p.departmentCode === '15' && !p.code.startsWith('07')),
  );
  assert.deepEqual(ubigeoProvinces('unknown'), []);
  assert.deepEqual(ubigeoDistricts('unknown'), []);
  assert.equal(findUbigeo('000000'), undefined);
  const lima = limaCoverage([]);
  assert.equal(lima.length, 43);
  assert.ok(lima.every((zone) => coverageUbigeo(zone)?.startsWith('1501')));
});

test('agregar varias regiones es idempotente y conserva IDs, tarifas y nombres históricos', () => {
  const historical = {
    id: 'historical-miraflores',
    department: 'Lima',
    province: 'Lima',
    district: 'Miraflores',
    feeCents: 0,
  };
  const unknown = {
    id: 'pe-040101',
    department: 'Nombre anterior',
    province: 'Ruta anterior',
    district: 'Sector anterior',
    feeCents: 1250,
  };
  const existing = [historical, unknown];
  const saved = structuredClone(existing);
  const codes = ['150122', '070101', '040101', '080101', '130101', '200101'];
  const result = addUbigeoCoverage(existing, codes);
  assert.deepEqual(existing, saved);
  assert.equal(result.length, 7);
  assert.equal(result[0], historical);
  assert.equal(result[1], unknown);
  assert.ok(result.find((row) => row.ubigeo === '040101').id !== 'pe-040101');
  assert.ok(result.filter((row) => row.ubigeo).every((row) => row.feeCents === null));
  assert.deepEqual(addUbigeoCoverage(result, [...codes, ...codes]), result);
  assert.throws(() => addUbigeoCoverage(existing, ['000000']));
  assert.equal(
    findUbigeoByNames({
      department: 'lima',
      province: 'lima',
      district: '  SAN MARTIN DE PORRES  ',
    }).code,
    '150135',
  );
  const removed = removeUbigeoCoverage(result, ['070101']);
  assert.equal(removed.length, result.length, 'Desactivar no borra la configuración guardada.');
  assert.equal(enabledDeliveryZones(removed).length, 6);
  assert.ok(removed.includes(historical) && removed.includes(unknown));
  assert.equal(
    enabledDeliveryZones(removed).some((row) => coverageUbigeo(row) === '070101'),
    false,
  );
  assert.deepEqual(
    removed.find((row) => coverageUbigeo(row) === '070101'),
    { ...result.find((row) => coverageUbigeo(row) === '070101'), enabled: false },
  );
  assert.throws(() => removeUbigeoCoverage(result, ['unknown']));
});

test('departamentos con más de100 distritos pueden combinarse sin perder provincias previas', () => {
  let zones = [];
  for (const department of ['02', '04', '06', '08', '13', '15', '20']) {
    const districts = ubigeoProvinces(department).flatMap((p) => ubigeoDistricts(p.code));
    assert.ok(districts.length > 0);
    const before = zones.length;
    zones = addUbigeoCoverage(
      zones,
      districts.map((d) => d.code),
    );
    assert.equal(zones.length, before + districts.length);
  }
  assert.ok(zones.length > 100);
  const original = structuredClone(zones);
  const lima = ubigeoDistricts('1501').map((d) => d.code);
  zones = removeUbigeoCoverage(zones, lima);
  assert.equal(zones.length, original.length);
  assert.equal(enabledDeliveryZones(zones).length, original.length - 43);
  assert.deepEqual(
    enabledDeliveryZones(zones),
    original.filter((zone) => zone.ubigeo.slice(0, 4) !== '1501'),
  );
  assert.deepEqual(addUbigeoCoverage(zones, lima), original);
});
