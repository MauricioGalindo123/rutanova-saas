import { probeTrackingPeru } from '../scripts/lib/tracking-probe.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import {
  TrackingPeruClient,
  normalizeAgency,
  startCatalogSync,
  advanceCatalogSync,
} from '../server/logistics.ts';
import { agencyPage, getCarriers } from '../server/catalog.ts';
import { reserveDirectRequest } from '../server/direct-logistics-quota.ts';
import { reserveTrackingRequest } from '../server/tracking-quota.ts';
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((x) => x.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,created_at,updated_at) VALUES ('operator','Prueba sintética','sync@example.test',1,1)",
  );
  const prepare = (sql) => {
    let values = [];
    return {
      sql,
      bind(...args) {
        values = args;
        return this;
      },
      async first() {
        return db.prepare(sql).get(...values) || null;
      },
      async all() {
        return { results: db.prepare(sql).all(...values) };
      },
      async run() {
        return { meta: db.prepare(sql).run(...values) };
      },
    };
  };
  const DB = {
    prepare,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.all());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return {
    db,
    env: {
      DB,
      TRACKING_PERU_API_KEY: 'synthetic-server-only-key',
      LOGISTICS_CATALOG_CACHE_APPROVED: 'true',
      LOGISTICS_LICENSE_REFERENCE: 'Autorización sintética solo para pruebas',
      ENVIRONMENT: 'development',
    },
  };
}
const sample = (id, overrides = {}) => ({
  carrier: 'shalom',
  id: String(id),
  name: 'Agencia sintética ' + id,
  location: {
    department: id % 2 ? 'LIMA' : 'AREQUIPA',
    province: id % 2 ? 'LIMA' : 'AREQUIPA',
    address: 'Dirección sintética ' + id,
  },
  services: { pickup: true },
  synced_at: '2026-11-05T12:00:00Z',
  ...overrides,
});
function provider(records, calls = []) {
  return async (url, options) => {
    calls.push({ url: String(url), key: options.headers['X-API-Key'] });
    const parsed = new URL(url);
    if (parsed.pathname === '/v1/carriers')
      return Response.json({
        carriers: [
          { id: 'shalom', enabled: true },
          { id: 'marvisur', enabled: true },
        ],
      });
    const page = Number(parsed.searchParams.get('page'));
    return Response.json({
      agencies: records.slice((page - 1) * 100, page * 100),
      pagination: {
        page,
        per_page: 100,
        total: records.length,
        total_pages: Math.ceil(records.length / 100),
      },
      meta: {
        sources: [{ carrier: records[0]?.carrier || 'shalom', version_token: 'synthetic-v1' }],
      },
    });
  };
}
async function complete(env, run, request, clockStart = Date.parse('2026-11-05T15:00:00Z')) {
  let state = run;
  for (let i = 0; i < 220 && !['completed', 'failed'].includes(state.status); i++)
    state = await advanceCatalogSync(env, run.id, request, new Date(clockStart + i * 3000));
  return state;
}

test('normalización no inventa distrito/coordenadas y conserva IDs externos estables', async () => {
  const first = await normalizeAgency(sample('1'), 'shalom');
  const later = await normalizeAgency(
    sample('1', { name: 'Nombre sintético modificado' }),
    'shalom',
  );
  assert.equal(first.id, later.id);
  assert.equal(first.district, '');
  assert.equal(first.latitude, null);
  assert.equal(first.longitude, null);
  assert.equal(first.externalId, '1');
  assert.equal(first.carrierId, 'shalom');
  await assert.rejects(
    normalizeAgency(sample('1', { carrier: 'marvisur' }), 'shalom'),
    /PROVIDER_INVALID_AGENCY/,
  );
  await assert.rejects(
    normalizeAgency(sample('1', { geo: { lat: 100, lng: 0 } }), 'shalom'),
    /PROVIDER_INVALID_AGENCY/,
  );
  const locality = await normalizeAgency(
    sample('2', { extra: { ciudad: 'Localidad sintética' } }),
    'shalom',
  );
  assert.equal(locality.locality, 'Localidad sintética');
  assert.equal(locality.district, '');
});

test('cliente limita origen/ruta y mantiene la clave en headers, nunca en URL ni datos normalizados', async () => {
  const calls = [];
  const client = new TrackingPeruClient('synthetic-secret', provider([sample(1)], calls));
  await client.carriers();
  const response = await client.page('shalom', 1);
  assert.ok(calls.every((c) => c.url.startsWith('https://api.tracking-peru.com/v1/')));
  assert.ok(
    calls.every((c) => c.key === 'synthetic-secret' && !c.url.includes('synthetic-secret')),
  );
  assert.ok(!JSON.stringify(response).includes('synthetic-secret'));
});

test('proveedor 401/403/429/5xx y caída se manejan sin exponer respuestas o credenciales', async () => {
  for (const [status, code] of [
    [401, 'PROVIDER_UNAUTHORIZED'],
    [403, 'PROVIDER_FORBIDDEN'],
    [429, 'PROVIDER_RATE_LIMITED'],
    [503, 'PROVIDER_UNAVAILABLE'],
  ]) {
    const client = new TrackingPeruClient(
      'synthetic-secret',
      async () =>
        new Response('sensitive upstream text', { status, headers: { 'retry-after': '50' } }),
    );
    await assert.rejects(
      client.carriers(),
      (e) =>
        e.code === code &&
        !e.message.includes('sensitive') &&
        (![429, 503].includes(status) || e.retryAfterSeconds === 50),
    );
  }
  await assert.rejects(
    new TrackingPeruClient('synthetic-secret', async () => {
      throw Error('private network details');
    }).carriers(),
    /PROVIDER_UNAVAILABLE/,
  );
});

test('licencia y clave ausentes impiden crear trabajos o contactar al proveedor', async () => {
  const { db, env } = fixture();
  try {
    await assert.rejects(
      startCatalogSync({ ...env, TRACKING_PERU_API_KEY: '' }, 'shalom', 'operator'),
      /LOGISTICS_KEY_MISSING/,
    );
    await assert.rejects(
      startCatalogSync({ ...env, LOGISTICS_CATALOG_CACHE_APPROVED: 'false' }, 'shalom', 'operator'),
      /LOGISTICS_LICENSE_NOT_APPROVED/,
    );
    assert.equal(db.prepare('SELECT count(*) AS n FROM catalog_sync_runs').get().n, 0);
  } finally {
    db.close();
  }
});

test('sincroniza todas las páginas (>100), publica atómicamente y mantiene el catálogo previo durante la descarga', async () => {
  const { db, env } = fixture();
  try {
    const rows = Array.from({ length: 201 }, (_, i) => sample(i + 1));
    const calls = [];
    const run = await startCatalogSync(env, 'shalom', 'operator');
    await advanceCatalogSync(env, run.id, provider(rows, calls), new Date('2026-11-05T15:00:00Z'));
    await advanceCatalogSync(env, run.id, provider(rows, calls), new Date('2026-11-05T15:00:03Z'));
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      0,
    );
    const state = await complete(
      env,
      run,
      provider(rows, calls),
      Date.parse('2026-11-05T15:00:06Z'),
    );
    assert.equal(state.status, 'completed');
    assert.equal(state.unique_count, 201);
    assert.equal(state.received, 201);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      201,
    );
    assert.deepEqual(
      calls
        .filter((c) => c.url.includes('/agencies?'))
        .map((c) => new URL(c.url).searchParams.get('page')),
      ['1', '2', '3'],
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const secretInDb = db
      .prepare(
        "SELECT count(*) AS n FROM catalog_sync_runs WHERE license_reference LIKE '%synthetic-server-only-key%'",
      )
      .get().n;
    assert.equal(secretInDb, 0);
  } finally {
    db.close();
  }
});

test('sincronización conserva referencias y snapshots históricos ante cambios y bajas, sin borrar agencias', async () => {
  const { db, env } = fixture();
  try {
    const run = await startCatalogSync(env, 'shalom', 'operator');
    let state = await complete(env, run, provider([sample(1), sample(2)]));
    assert.equal(state.status, 'completed');
    const agency = await normalizeAgency(sample(1), 'shalom');
    db.exec(
      "INSERT INTO tenants(id,name,slug,phone) VALUES('tenant','Empresa sintética','synthetic','999111222');INSERT INTO subscriptions(tenant_id,plan_id) VALUES('tenant','gratis')",
    );
    db.prepare(
      "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash) VALUES('history','tenant','RN-SYNTH','Cliente sintético','999222333',?,?,?,'shalom',?,'test','key-synthetic','hash')",
    ).run(agency.department, agency.province, agency.district, agency.id);
    const next = await startCatalogSync(env, 'shalom', 'operator');
    state = await complete(
      env,
      next,
      provider([sample(1, { name: 'Nueva sede sintética' })]),
      Date.parse('2026-11-05T16:00:00Z'),
    );
    assert.equal(state.status, 'completed');
    assert.equal(
      db.prepare('SELECT name FROM agencies WHERE id=?').get(agency.id).name,
      'Nueva sede sintética',
    );
    assert.equal(
      db
        .prepare(
          "SELECT carrier_name_snapshot,agency_name_snapshot FROM shipments WHERE id='history'",
        )
        .get().agency_name_snapshot,
      'Agencia sintética 1',
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      2,
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru' AND active=1",
        )
        .get().n,
      1,
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});

test('duplicados idénticos se deduplican y duplicados contradictorios no publican cambios parciales', async () => {
  const { db, env } = fixture();
  try {
    let run = await startCatalogSync(env, 'shalom', 'operator');
    let state = await complete(env, run, provider([sample(1), sample(1)]));
    assert.equal(state.status, 'completed');
    assert.equal(state.unique_count, 1);
    run = await startCatalogSync(env, 'shalom', 'operator');
    state = await complete(
      env,
      run,
      provider([sample(1), sample(1, { name: 'Conflicto sintético' })]),
      Date.parse('2026-11-05T16:00:00Z'),
    );
    assert.equal(state.status, 'failed');
    assert.equal(state.error_code, 'PROVIDER_DUPLICATE_CONFLICT');
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      1,
    );
  } finally {
    db.close();
  }
});

test('429 conserva catálogo y estado retomable; lease y ritmo global evitan llamadas concurrentes', async () => {
  const { db, env } = fixture();
  try {
    const run = await startCatalogSync(env, 'shalom', 'operator');
    const request = async () =>
      new Response('error', { status: 429, headers: { 'retry-after': '30' } });
    const at = new Date('2026-11-05T15:00:00Z');
    let state = await advanceCatalogSync(env, run.id, request, at);
    assert.equal(state.status, 'retrying');
    assert.equal(state.error_code, 'PROVIDER_RATE_LIMITED');
    let calls = 0;
    state = await advanceCatalogSync(
      env,
      run.id,
      async () => {
        calls++;
        throw Error('should not run');
      },
      new Date(at.getTime() + 1000),
    );
    assert.equal(calls, 0);
    const good = provider([sample(1)]);
    const both = await Promise.all([
      advanceCatalogSync(
        env,
        run.id,
        async (...args) => {
          calls++;
          return good(...args);
        },
        new Date(at.getTime() + 31000),
      ),
      advanceCatalogSync(
        env,
        run.id,
        async (...args) => {
          calls++;
          return good(...args);
        },
        new Date(at.getTime() + 31000),
      ),
    ]);
    assert.equal(calls, 1);
    assert.ok(both.every((r) => ['pending', 'running'].includes(r.status)));
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      0,
    );
  } finally {
    db.close();
  }
});

test('catálogo flexible permite distrito ausente y búsqueda por localidad; producción excluye DEMO y transportistas ajenos', async () => {
  const { db, env } = fixture();
  try {
    const run = await startCatalogSync(env, 'shalom', 'operator');
    await complete(
      env,
      run,
      provider([
        sample(1, { extra: { ciudad: 'Localidad sintética' } }),
        sample(2, {
          location: {
            department: 'LIMA',
            province: 'LIMA',
            district: 'MIRAFLORES',
            address: 'Dirección sintética 2',
          },
        }),
      ]),
    );
    const context = (query, prod = false) => ({
      env: { ...env, ENVIRONMENT: prod ? 'production' : 'development' },
      req: { query: (name) => query[name] },
    });
    const first = await agencyPage(
      context({ carrierId: 'shalom', browse: '1', department: 'LIMA' }),
      ['shalom'],
      false,
      true,
    );
    assert.equal(first.total, 2);
    assert.equal(first.agencies.find((a) => !a.district).district, '');
    const search = await agencyPage(
      context({ carrierId: 'shalom', browse: '1', q: 'Localidad sintética' }),
      ['shalom'],
      false,
      true,
    );
    assert.equal(search.total, 1);
    assert.equal(
      (await agencyPage(context({ carrierId: 'shalom', browse: '1' }), ['marvisur'], false, true))
        .total,
      0,
    );
    const live = await agencyPage(
      context({ carrierId: 'shalom', browse: '1' }, true),
      ['shalom'],
      false,
      true,
    );
    assert.ok(live.agencies.every((a) => !a.isDemo));
    assert.equal(live.total, 2);
    assert.equal(
      (await getCarriers({ ...env, ENVIRONMENT: 'production' }, ['marvisur'])).length,
      0,
    );
  } finally {
    db.close();
  }
});

test('Marvisur recorre páginas y conserva provincia o coordenadas ausentes como desconocidas', async () => {
  const { db, env } = fixture();
  try {
    const records = Array.from({ length: 101 }, (_, i) =>
      sample(i + 1, {
        carrier: 'marvisur',
        location: { department: 'PUNO', address: 'Dirección sintética sin provincia' },
        extra: { ciudad: 'JULIACA' },
      }),
    );
    const run = await startCatalogSync(env, 'marvisur', 'operator');
    const state = await complete(env, run, provider(records));
    assert.equal(state.status, 'completed');
    assert.equal(state.unique_count, 101);
    const row = db
      .prepare(
        "SELECT province,district,latitude,longitude,locality FROM agencies WHERE external_provider='tracking-peru' LIMIT 1",
      )
      .get();
    assert.equal(row.province, '');
    assert.equal(row.district, '');
    assert.equal(row.latitude, null);
    assert.equal(row.longitude, null);
    assert.equal(row.locality, 'JULIACA');
  } finally {
    db.close();
  }
});

test('paginación inconsistente, catálogo cambiante o página incompleta abortan sin sustituir el último catálogo', async () => {
  const client = new TrackingPeruClient('synthetic', async () =>
    Response.json({
      agencies: [sample(1)],
      pagination: { page: 1, per_page: 100, total: 101, total_pages: 2 },
    }),
  );
  await assert.rejects(client.page('shalom', 1), /PROVIDER_INCOMPLETE_PAGE/);
  const { db, env } = fixture();
  try {
    const rows = Array.from({ length: 101 }, (_, i) => sample(i + 1));
    const normal = provider(rows);
    const request = async (url, options) => {
      const response = await normal(url, options);
      if (String(url).includes('page=2&')) {
        const data = await response.json();
        data.meta.sources[0].version_token = 'changed';
        return Response.json(data);
      }
      return response;
    };
    const run = await startCatalogSync(env, 'shalom', 'operator');
    const state = await complete(env, run, request);
    assert.equal(state.status, 'failed');
    assert.equal(state.error_code, 'PROVIDER_CATALOG_CHANGED');
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru'").get()
        .n,
      0,
    );
  } finally {
    db.close();
  }
});

test('detalle documentado codifica ID externo y valida transportista sin enviar datos de compradores', async () => {
  let called;
  const client = new TrackingPeruClient('synthetic-secret', async (url, options) => {
    called = { url: String(url), options };
    return Response.json(sample('external/id'));
  });
  const agency = await client.agency('shalom', 'external/id');
  assert.equal(agency.externalId, 'external/id');
  assert.equal(called.url, 'https://api.tracking-peru.com/v1/agencies/shalom/external%2Fid');
  assert.equal(called.options.headers['X-API-Key'], 'synthetic-secret');
  assert.equal(called.options.body, undefined);
});

test('muestra de agencias usa página pequeña y acepta muchos resultados sin descargar el catálogo', async () => {
  const calls = [];
  const client = new TrackingPeruClient('synthetic-read-only-key', async (url) => {
    calls.push(new URL(url));
    return Response.json({
      agencies: Array.from({ length: 5 }, (_, i) => sample(i + 1)),
      pagination: { page: 1, per_page: 5, total: 1500, total_pages: 300 },
    });
  });
  const page = await client.page('shalom', 1, 5);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pathname, '/v1/agencies');
  assert.equal(calls[0].searchParams.get('per_page'), '5');
  assert.equal(page.pagination.total, 1500);
  assert.equal(page.agencies.length, 5);
  for (const size of [0, 101, 1.5, NaN])
    await assert.rejects(client.page('shalom', 1, size), /PROVIDER_INVALID_PAGINATION/);
  assert.equal(calls.length, 1, 'Los parámetros inválidos no consumen consultas.');
});

test('cliente rechaza tamaño de página distinto al solicitado y no reintenta la consulta', async () => {
  let calls = 0;
  const client = new TrackingPeruClient('synthetic-read-only-key', async () => {
    calls++;
    return Response.json({
      agencies: [sample(1)],
      pagination: { page: 1, per_page: 100, total: 1, total_pages: 1 },
    });
  });
  await assert.rejects(client.page('shalom', 1, 5), /PROVIDER_INVALID_PAGINATION/);
  assert.equal(calls, 1);
});

test('sondeo de lectura limita a tres GET y resume calidad sin persistir ni revelar agencias o claves', async () => {
  const calls = [];
  const report = await probeTrackingPeru('synthetic-private-probe-key', async (url, options) => {
    calls.push(String(url));
    assert.equal(options.headers['X-API-Key'], 'synthetic-private-probe-key');
    assert.equal(options.redirect, 'manual');
    assert.ok(!String(url).includes('synthetic-private-probe-key'));
    const u = new URL(url);
    if (u.pathname === '/v1/carriers')
      return Response.json({
        carriers: [
          { id: 'shalom', enabled: true },
          { id: 'marvisur', enabled: true },
        ],
      });
    const carrier = u.searchParams.get('carrier');
    return Response.json(
      {
        agencies: Array.from({ length: 5 }, (_, i) => sample(i + 1, { carrier })),
        pagination: { page: 1, per_page: 5, total: 500, total_pages: 100 },
      },
      {
        headers: { 'x-ratelimit-remaining': '17', 'x-quota-secret': 'synthetic-private-probe-key' },
      },
    );
  });
  assert.equal(calls.length, 3);
  assert.equal(report.authenticated, true);
  assert.equal(report.estimatedQuotaConsumed, 3);
  assert.equal(report.catalogStored, false);
  assert.equal(report.syncActivated, false);
  assert.equal(report.carriers[0].missingInSample.district, 5);
  assert.equal(report.carriers[0].sampleSize, 5);
  assert.equal(report.requests[1].quotaHeaders['x-ratelimit-remaining'], 17);
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes('synthetic-private-probe-key'));
  assert.ok(!serialized.includes('Dirección sintética'));
  assert.ok(!serialized.includes('Agencia sintética'));
});

test('sondeo no reintenta 429 ni continúa con otro transportista y no cuenta fallos como consumo', async () => {
  let calls = 0;
  const report = await probeTrackingPeru('synthetic-key', async () => {
    calls++;
    if (calls === 1)
      return Response.json({
        carriers: [
          { id: 'shalom', enabled: true },
          { id: 'marvisur', enabled: true },
        ],
      });
    return Response.json(
      { error: { message: 'Respuesta privada no publicable' } },
      { status: 429 },
    );
  });
  assert.equal(calls, 2);
  assert.equal(report.successfulResponses, 1);
  assert.equal(report.estimatedQuotaConsumed, 1);
  assert.equal(report.error, 'PROVIDER_RATE_LIMITED');
  assert.ok(!JSON.stringify(report).includes('Respuesta privada'));
});

test('sondeo con clave inválida se detiene en descubrimiento sin imprimir respuesta del proveedor', async () => {
  let calls = 0;
  const report = await probeTrackingPeru('synthetic-key', async () => {
    calls++;
    return Response.json({ debug: 'PRIVATE_VALUE' }, { status: 401 });
  });
  assert.equal(calls, 1);
  assert.equal(report.authenticated, false);
  assert.equal(report.estimatedQuotaConsumed, 0);
  assert.equal(report.error, 'PROVIDER_UNAUTHORIZED');
  assert.ok(!JSON.stringify(report).includes('PRIVATE_VALUE'));
});

test('Shalom con recojo desconocido o falso no se publica ni se interpreta active como verificación', async () => {
  const { db, env } = fixture();
  try {
    const run = await startCatalogSync(env, 'shalom', 'operator');
    await complete(
      env,
      run,
      provider([
        sample(1, { services: undefined }),
        sample(2, { services: { pickup: false } }),
        sample(3),
      ]),
    );
    const c = {
      env,
      req: { query: (n) => ({ carrierId: 'shalom', browse: '1', q: 'Agencia sintética' })[n] },
    };
    const visible = await agencyPage(c, ['shalom'], false, true);
    assert.equal(visible.total, 1);
    assert.equal(visible.agencies[0].services.pickup, true);
    assert.equal(
      (await agencyPage(c, ['shalom'], true)).total,
      3,
      'El catálogo privado conserva datos pendientes.',
    );
    const unknown = await normalizeAgency(sample(1, { services: undefined }), 'shalom');
    assert.equal(unknown.services.pickup, undefined);
    assert.equal('verified' in unknown, false);
    assert.equal(unknown.active, true, 'Activo no equivale a recojo verificado.');
    const empty = { ...env, ENVIRONMENT: 'production' };
    db.exec("UPDATE agencies SET services='{}' WHERE external_provider='tracking-peru'");
    assert.equal((await getCarriers(empty, ['shalom'])).length, 0);
  } finally {
    db.close();
  }
});

const productionApproval = (env, at, changes = {}) => ({
  ...env,
  ENVIRONMENT: 'production',
  TRACKING_PROVIDER_ENABLED: 'true',
  TRACKING_CATALOG_SYNC_ENABLED: 'true',
  TRACKING_LIVE_AUTHORIZATION: JSON.stringify({
    approved: true,
    contractVerified: true,
    planVerified: true,
    lifecycleApproved: true,
    plan: 'basic',
    reference: 'Synthetic explicit paid Basic approval',
    balance: {
      id: 'synthetic-sync-' + at.getTime(),
      remaining: 300,
      checkedAt: at.toISOString(),
      reference: 'Panel sintético: saldo confirmado exclusivamente para esta prueba',
    },
  }),
  TRACKING_SYNC_AUTHORIZATION: JSON.stringify({
    storageApproved: true,
    publicDisplayApproved: true,
    permissionReference: env.LOGISTICS_LICENSE_REFERENCE,
    minimumIntervalHours: 168,
    balance: {
      id: 'synthetic-sync-' + at.getTime(),
      remaining: 300,
      checkedAt: at.toISOString(),
      reference: 'Panel sintético: saldo confirmado exclusivamente para esta prueba',
    },
    ...changes,
  }),
});

test('sin permisos y plan/saldo válidos la sincronización productiva no crea trabajos ni consulta al proveedor', async () => {
  const { db, env } = fixture(),
    at = new Date('2026-11-23T12:00:00Z');
  try {
    const valid = productionApproval(env, at);
    const policy = JSON.parse(valid.TRACKING_SYNC_AUTHORIZATION);
    for (const candidate of [
      { ...env, ENVIRONMENT: 'production' },
      productionApproval(env, at, { storageApproved: false }),
      productionApproval(env, at, { publicDisplayApproved: false }),
      productionApproval(env, at, { permissionReference: 'Otra autorización sintética' }),
      productionApproval(env, at, { balance: { ...policy.balance, remaining: 0 } }),
      productionApproval(env, at, {
        balance: { ...policy.balance, checkedAt: '2026-11-24T12:00:00Z' },
      }),
      productionApproval(env, at, {
        balance: { ...policy.balance, reference: env.TRACKING_PERU_API_KEY },
      }),
    ])
      await assert.rejects(
        startCatalogSync(candidate, 'shalom', 'operator', at),
        /LOGISTICS_SYNC_PERMISSION_REQUIRED/,
      );
    for (const candidate of [
      { ...valid, TRACKING_PROVIDER_ENABLED: 'false' },
      { ...valid, TRACKING_CATALOG_SYNC_ENABLED: 'false' },
    ])
      await assert.rejects(
        startCatalogSync(candidate, 'shalom', 'operator', at),
        /LOGISTICS_SYNC_DISABLED/,
      );
    const expired = JSON.parse(valid.TRACKING_LIVE_AUTHORIZATION);
    expired.balance.checkedAt = '2026-10-21T12:00:00Z';
    for (const candidate of [
      { ...valid, TRACKING_LIVE_AUTHORIZATION: '{}' },
      { ...valid, TRACKING_LIVE_AUTHORIZATION: JSON.stringify(expired) },
    ])
      await assert.rejects(
        startCatalogSync(candidate, 'shalom', 'operator', at),
        /LOGISTICS_SYNC_PLAN_APPROVAL_REQUIRED/,
      );
    assert.equal(db.prepare('SELECT COUNT(*) n FROM catalog_sync_runs').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tracking_direct_attempts').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tracking_provider_attempts').get().n, 0);
  } finally {
    db.close();
  }
});

test('sincronización autorizada respeta intervalo semanal y conserva la última copia si pierde configuración', async () => {
  const { db, env } = fixture(),
    at = new Date('2026-11-23T12:00:00Z');
  try {
    const authorized = productionApproval(env, at),
      calls = [];
    const run = await startCatalogSync(authorized, 'shalom', 'operator', at);
    assert.equal(
      (await complete(authorized, run, provider([sample(1)], calls), at.getTime())).status,
      'completed',
    );
    assert.equal(calls.length, 2);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tracking_direct_attempts').get().n, 0);
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='query'").get()
        .n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='catalog'")
        .get().n,
      2,
    );
    const nextDay = new Date(at.getTime() + 86400000);
    await assert.rejects(
      startCatalogSync(productionApproval(env, nextDay), 'shalom', 'operator', nextDay),
      /SYNC_NOT_DUE/,
    );
    const visible = {
      env: { ...authorized, TRACKING_PERU_API_KEY: '' },
      req: { query: (n) => ({ carrierId: 'shalom', browse: '1' })[n] },
    };
    assert.equal(
      (await agencyPage(visible, ['shalom'])).total,
      1,
      'La copia con permiso mantiene disponibilidad sin depender de una llamada por visitante.',
    );
    const noPermission = {
      ...visible,
      env: { ...visible.env, LOGISTICS_CATALOG_CACHE_APPROVED: 'false' },
    };
    assert.equal((await agencyPage(noPermission, ['shalom'])).total, 0);
    const nextWeek = new Date(at.getTime() + 169 * 3600000);
    assert.equal(
      (await startCatalogSync(productionApproval(env, nextWeek), 'shalom', 'operator', nextWeek))
        .status,
      'pending',
    );
  } finally {
    db.close();
  }
});

test('el límite HTTP del plan Básico se comparte entre catálogos y conserva intacto el ledger histórico de 50', async () => {
  const { db, env } = fixture(),
    at = new Date('2026-11-23T12:00:00Z');
  try {
    const authorized = productionApproval(env, at),
      policy = JSON.parse(authorized.TRACKING_SYNC_AUTHORIZATION);
    for (let i = 0; i < 50; i++)
      await reserveDirectRequest(env.DB, policy.balance, at.getTime() + i * 60000);
    const legacyBefore = db.prepare('SELECT * FROM tracking_direct_budget WHERE id=1').get();
    const clock = new Date(at.getTime() + 51 * 60000),
      calls = [];
    // These conservative reservations represent earlier HTTP work in the same minute, not rastreos.
    for (let i = 0; i < 29; i++) await reserveTrackingRequest(authorized, 'catalog', clock);
    const runA = await startCatalogSync(authorized, 'shalom', 'operator', clock);
    await advanceCatalogSync(authorized, runA.id, provider([], calls), clock);
    assert.equal(calls.length, 1);
    const later = new Date(clock.getTime() + 2300);
    const runB = await startCatalogSync(authorized, 'marvisur', 'operator', later);
    const result = await advanceCatalogSync(authorized, runB.id, provider([], calls), later);
    assert.equal(result.status, 'retrying');
    assert.equal(result.error_code, 'TRACKING_MINUTE_REQUEST_LIMIT');
    assert.equal(
      calls.length,
      1,
      'La solicitud HTTP 31 del minuto no llega al proveedor, aunque cambie el transportista.',
    );
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tracking_direct_attempts').get().n, 50);
    assert.equal(
      db.prepare('SELECT used_requests FROM tracking_direct_budget WHERE id=1').get().used_requests,
      50,
    );
    assert.deepEqual(
      db.prepare('SELECT * FROM tracking_direct_budget WHERE id=1').get(),
      legacyBefore,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='query'").get()
        .n,
      0,
    );
    assert.equal(
      db
        .prepare("SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='catalog'")
        .get().n,
      30,
    );
    const retried = await advanceCatalogSync(
      authorized,
      runB.id,
      provider([], calls),
      new Date(clock.getTime() + 63000),
    );
    assert.equal(retried.status, 'pending');
    assert.equal(
      calls.length,
      2,
      'El catálogo reanuda al liberarse la ventana, sin reiniciar ninguno de los ledgers.',
    );
    assert.deepEqual(
      db.prepare('SELECT * FROM tracking_direct_budget WHERE id=1').get(),
      legacyBefore,
    );
  } finally {
    db.close();
  }
});

test('quota_exceeded del proveedor no se reintenta ni reemplaza el catálogo anterior', async () => {
  const { db, env } = fixture(),
    at = new Date('2026-11-23T12:00:00Z');
  try {
    const authorized = productionApproval(env, at),
      prior = new Date(at.getTime() - 8 * 86400000);
    const oldEnv = productionApproval(env, prior),
      oldRun = await startCatalogSync(oldEnv, 'shalom', 'operator', prior);
    assert.equal(
      (await complete(oldEnv, oldRun, provider([sample(1)]), prior.getTime())).status,
      'completed',
    );
    const previous = db
      .prepare("SELECT * FROM agencies WHERE external_provider='tracking-peru'")
      .all();
    assert.equal(previous.length, 1);
    const run = await startCatalogSync(authorized, 'shalom', 'operator', at);
    let calls = 0;
    const request = async () => {
      calls++;
      return Response.json(
        { error: { code: 'quota_exceeded', message: 'Detalle privado que no debe salir' } },
        { status: 429, headers: { 'retry-after': '60' } },
      );
    };
    const failed = await advanceCatalogSync(authorized, run.id, request, at);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error_code, 'PROVIDER_QUOTA_EXCEEDED');
    assert.equal(failed.next_attempt_at, null);
    await advanceCatalogSync(authorized, run.id, request, new Date(at.getTime() + 120000));
    assert.equal(calls, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM tracking_direct_attempts').get().n, 0);
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='catalog' AND outcome='rejected'",
        )
        .get().n,
      1,
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM tracking_provider_attempts WHERE operation='query'").get()
        .n,
      0,
    );
    assert.ok(!JSON.stringify(failed).includes('Detalle privado'));
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM agencies WHERE external_provider='tracking-peru'").get().n,
      1,
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM agencies WHERE external_provider='tracking-peru'").all(),
      previous,
    );
  } finally {
    db.close();
  }
});
