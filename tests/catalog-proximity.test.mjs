import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { haversineKm, rankAgenciesByDistance, validCoordinates } from '../shared/proximity.ts';
import { agencyPage } from '../server/catalog.ts';
const origin = { latitude: -12.1, longitude: -77 };
function fixture(query = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  db.exec('UPDATE agencies SET active=0');
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
      };
    },
    async batch(statements) {
      return Promise.all(statements.map((s) => s.all()));
    },
  };
  function agency(
    id,
    name,
    lat,
    lng,
    { active = 1, carrier = 'shalom', district = 'MIRAFLORES', department = 'LIMA' } = {},
  ) {
    const location = 'near-location-' + id;
    db.prepare('INSERT INTO locations(id,department,province,district)VALUES(?,?,?,?)').run(
      location,
      department,
      'SINTETICA ' + id,
      district,
    );
    db.prepare(
      "INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,latitude,longitude)VALUES(?,?,?,?,?,?,?, ?,?,1,'synthetic',?,?)",
    ).run(
      id,
      carrier,
      name,
      location,
      department,
      'SINTETICA ' + id,
      district,
      'Dirección DEMO ' + id,
      active,
      lat,
      lng,
    );
  }
  return {
    db,
    agency,
    c: {
      env: { DB, ENVIRONMENT: 'development' },
      req: { query: (key) => ({ carrierId: 'shalom', browse: '1', ...query })[key] },
    },
  };
}
test('Haversine calcula cero, simetría, antípodas y distancia aproximada sin confundirla con ruta', () => {
  assert.equal(haversineKm(origin, origin), 0);
  const london = { latitude: 51.5074, longitude: -0.1278 },
    paris = { latitude: 48.8566, longitude: 2.3522 };
  assert.ok(Math.abs(haversineKm(london, paris) - 343.56) < 1);
  assert.ok(Math.abs(haversineKm(london, paris) - haversineKm(paris, london)) < 1e-10);
  assert.ok(
    Math.abs(
      haversineKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 }) - 20015.114,
    ) < 0.01,
  );
  for (const pair of [
    [null, 0],
    [NaN, 0],
    [91, 0],
    [0, 181],
    ['0', 0],
  ])
    assert.equal(validCoordinates(...pair), false);
  assert.throws(() => haversineKm(origin, { latitude: Infinity, longitude: 0 }), RangeError);
});
test('ranking preserva null y cero reales y coloca coordenadas ausentes al final con desempate estable', () => {
  const rows = [
    { id: 'missing', name: 'A', latitude: null, longitude: null },
    { id: 'zero', name: 'C', latitude: 0, longitude: 0 },
    { id: 'same-b', name: 'B', ...origin },
    { id: 'same-a', name: 'A', ...origin },
  ];
  const ranked = rankAgenciesByDistance(rows, origin);
  assert.deepEqual(
    ranked.map((r) => r.id),
    ['same-a', 'same-b', 'zero', 'missing'],
  );
  assert.equal(ranked[3].distanceKm, null);
  assert.equal(rows[0].latitude, null);
});
test('proximidad se calcula antes de paginar todo el catálogo autorizado e incluye distritos vecinos', async () => {
  const f = fixture({
    pageSize: '1',
    department: 'LIMA',
    province: 'SELECCION_PREVIA',
    district: 'MIRAFLORES',
  });
  try {
    for (let n = 0; n < 60; n++) f.agency('far-' + n, 'A lejos ' + n, -10, -75);
    f.agency('nearest', 'Z cercana', -12.101, -77.001, { district: 'BARRANCO' });
    f.agency('unknown', 'Sin coordenadas', null, null);
    f.agency('inactive', 'Más cerca deshabilitada', origin.latitude, origin.longitude, {
      active: 0,
    });
    f.agency('foreign-carrier', 'Otro transportista', origin.latitude, origin.longitude, {
      carrier: 'marvisur',
    });
    const page = await agencyPage(f.c, ['shalom'], false, true, origin);
    assert.equal(page.total, 62);
    assert.equal(page.agencies[0].id, 'nearest');
    assert.equal(page.agencies[0].district, 'BARRANCO');
    assert.ok(page.agencies[0].distanceKm < 1);
    assert.equal(page.proximity.coordinatesMissing, 1);
    f.c.req.query = (key) => ({ carrierId: 'shalom', browse: '1', pageSize: '1', page: '62' })[key];
    const last = await agencyPage(f.c, ['shalom'], false, true, origin);
    assert.equal(last.agencies[0].id, 'unknown');
    assert.equal(last.agencies[0].distanceKm, null);
    const denied = await agencyPage(f.c, ['marvisur'], false, true, origin);
    assert.equal(denied.total, 0);
  } finally {
    f.db.close();
  }
});
test('búsqueda conserva nombre/dirección/geografía; filtros manuales siguen exactos y no modifican datos', async () => {
  const f = fixture({ q: 'Dirección DEMO target' });
  try {
    f.agency('target', 'Agencia DEMO Única', -12.101, -77.001, { district: 'BARRANCO' });
    f.agency('other', 'Otra DEMO', -12.2, -77.1);
    assert.equal((await agencyPage(f.c, ['shalom'], false, true, origin)).agencies[0].id, 'target');
    f.c.req.query = (key) => ({ carrierId: 'shalom', browse: '1', q: 'unica' })[key];
    assert.equal((await agencyPage(f.c, ['shalom'], false, true)).agencies[0].id, 'target');
    f.c.req.query = (key) => ({ carrierId: 'shalom', browse: '1', district: 'MIRAFLORES' })[key];
    const manual = await agencyPage(f.c, ['shalom'], false, true);
    assert.deepEqual(
      manual.agencies.map((a) => a.id),
      ['other'],
    );
    assert.equal('proximity' in manual, false);
    assert.equal(
      f.db.prepare("SELECT district FROM agencies WHERE id='target'").get().district,
      'BARRANCO',
    );
  } finally {
    f.db.close();
  }
});
test('conjunto excesivo e inputs inválidos se rechazan sin devolver un orden parcial', async () => {
  const f = fixture();
  try {
    f.db.exec('BEGIN');
    for (let n = 0; n < 2001; n++) f.agency('overflow-' + n, 'DEMO ' + n, -12, -77);
    f.db.exec('COMMIT');
    await assert.rejects(
      agencyPage(f.c, ['shalom'], false, true, origin),
      (error) => error.status === 503,
    );
    await assert.rejects(
      agencyPage(f.c, ['shalom'], false, true, { latitude: 99, longitude: 0 }),
      (error) => error.status === 422,
    );
  } finally {
    f.db.close();
  }
});

test('búsqueda nacional: 760 agencias sintéticas con filtros completos, paginación y rendimiento local acotado', async (t) => {
  const query = { pageSize: '20' };
  const f = fixture(query);
  const departments = ['LIMA', 'AREQUIPA', 'LA LIBERTAD', 'CUSCO', 'PIURA', 'JUNIN'];
  try {
    f.db.exec('BEGIN');
    for (let i = 0; i < 760; i++)
      f.agency('nation-' + i, 'DEMO destino ' + i, -12, -77, {
        department: departments[i % 6],
        district: 'DISTRITO DEMO ' + i,
        carrier: i % 2 ? 'marvisur' : 'shalom',
      });
    f.db.exec('COMMIT');
    const timings = [];
    for (const carrier of ['shalom', 'marvisur']) {
      query.carrierId = carrier;
      const all = await agencyPage(f.c, [carrier], false, true);
      assert.equal(all.total, 380);
      assert.equal(all.agencies.length, 20);
      query.page = '2';
      const next = await agencyPage(f.c, [carrier], false, true);
      assert.equal(next.total, 380);
      assert.equal(next.agencies.length, 20);
      assert.equal(
        next.agencies.some((a) => all.agencies.some((b) => b.id === a.id)),
        false,
      );
      delete query.page;
      for (const department of departments) {
        query.department = department;
        let start = performance.now();
        const selected = await agencyPage(f.c, [carrier], false, true);
        timings.push(performance.now() - start);
        assert.ok(
          selected.agencies.every((a) => a.department === department && a.carrierId === carrier),
        );
        if (selected.agencies.length) {
          const a = selected.agencies[0];
          query.province = a.province;
          query.district = a.district;
          query.q = a.address;
          start = performance.now();
          const exact = await agencyPage(f.c, [carrier], false, true);
          timings.push(performance.now() - start);
          assert.equal(exact.total, 1);
          assert.equal(exact.agencies[0].id, a.id);
          delete query.province;
          delete query.district;
          delete query.q;
        }
      }
      delete query.department;
    }
    const sorted = timings.sort((a, b) => a - b),
      p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
    assert.ok(
      p95 < 2000,
      'Búsqueda local p95 por encima del presupuesto de regresión de 2 segundos.',
    );
    t.diagnostic(
      JSON.stringify({
        syntheticOnly: true,
        records: 760,
        queries: timings.length,
        p95ms: Number(p95.toFixed(2)),
        scope: 'SQLite local, no benchmark de Cloudflare ni cobertura real',
      }),
    );
  } finally {
    f.db.close();
  }
});
