import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import {
  directMode,
  directPolicy,
  directAgencyPage,
  resolveDirectSelection,
  selectedAgencyStatements,
  syntheticDirectFetch,
} from '../server/direct-logistics.ts';
const now = Date.now();
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let values = [];
    return {
      sql,
      get values() {
        return values;
      },
      bind(...v) {
        values = v;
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
    async batch(ss) {
      db.exec('BEGIN');
      try {
        const r = ss.map((s) => ({ results: db.prepare(s.sql).all(...s.values) }));
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const balance = {
    id: 'synthetic-unit-50',
    remaining: 100,
    checkedAt: new Date(now).toISOString(),
    reference: 'Synthetic test balance, not an actual provider confirmation',
  };
  const env = {
    DB,
    ENVIRONMENT: 'development',
    BETTER_AUTH_SECRET: 'synthetic-secret-for-selection-signing-only',
    TRACKING_DIRECT_MODE: 'synthetic',
    TRACKING_DIRECT_AUTHORIZATION: JSON.stringify({ balance }),
  };
  return {
    db,
    env,
    balance,
    count: () =>
      db
        .prepare(
          "SELECT count(*) AS n FROM agencies WHERE external_provider='tracking-peru-direct'",
        )
        .get().n,
    used: () =>
      db.prepare('SELECT used_requests AS n FROM tracking_direct_budget WHERE id=1').get()?.n || 0,
  };
}
const query = { carrierId: 'shalom', page: '1', pageSize: '20' };
async function selected(env, carrier = 'shalom', time = now) {
  const page = await directAgencyPage(
    env,
    'tenant-a',
    '198.18.0.1',
    ['shalom', 'marvisur'],
    { ...query, carrierId: carrier },
    undefined,
    time,
  );
  const a = page.agencies[0];
  return { ...a, agencyId: a.id, carrierId: a.carrierId, agencySelectionToken: a.selectionToken };
}
const reject = async (action, code) => assert.rejects(action, (e) => e.code === code);
test('directo apagado por defecto, sintético imposible en producción y live bloqueado sin permiso/saldo', async () => {
  const { db, env, count } = fixture();
  try {
    assert.equal(directMode({}), null);
    assert.throws(
      () => directPolicy({ ...env, TRACKING_DIRECT_MODE: 'live' }),
      /DIRECT_PERMISSION_REQUIRED/,
    );
    assert.throws(
      () => directMode({ ...env, ENVIRONMENT: 'production' }),
      /DIRECT_SYNTHETIC_FORBIDDEN/,
    );
    assert.equal(count(), 0);
  } finally {
    db.close();
  }
});
test('página directa no copia catálogo, solo muestra recojo true y no inventa distrito ni facetas nacionales', async () => {
  const { db, env, count, used } = fixture();
  try {
    let url;
    const page = await directAgencyPage(
      env,
      'tenant-a',
      '198.18.0.1',
      ['shalom'],
      query,
      async (u, o) => {
        url = new URL(u);
        assert.equal(o.headers['X-API-Key'], 'synthetic-direct-no-real-key');
        return syntheticDirectFetch(u, o);
      },
      now,
    );
    assert.equal(page.total, 3);
    assert.equal(page.agencies.length, 1);
    assert.equal(page.catalog.filterScope, 'page');
    assert.equal(page.catalog.excludedOnPage, 2);
    assert.equal(page.agencies[0].district, '');
    assert.equal(page.agencies[0].isDemo, true);
    assert.equal(page.agencies[0].services.pickup, true);
    assert.ok(page.agencies[0].selectionToken);
    assert.equal(count(), 0);
    assert.equal(used(), 1);
    assert.deepEqual([...url.searchParams.keys()].sort(), ['carrier', 'page', 'per_page']);
    await reject(
      () => directAgencyPage(env, 'tenant-a', 'x', ['marvisur'], query, undefined, now),
      'DIRECT_CARRIER_NOT_ENABLED',
    );
    assert.equal(used(), 1);
  } finally {
    db.close();
  }
});
test('selección firmada rechaza otro negocio/IP, ID, transportista, geografía y vencimiento', async () => {
  const { db, env, used } = fixture();
  try {
    const data = await selected(env);
    for (const [tenant, ip, patch, at, code] of [
      ['tenant-b', '198.18.0.1', {}, now, 'DIRECT_SELECTION_INVALID'],
      ['tenant-a', 'other-ip', {}, now, 'DIRECT_SELECTION_INVALID'],
      ['tenant-a', '198.18.0.1', { agencyId: 'other' }, now, 'DIRECT_SELECTION_INVALID'],
      ['tenant-a', '198.18.0.1', { carrierId: 'marvisur' }, now, 'DIRECT_SELECTION_INVALID'],
      ['tenant-a', '198.18.0.1', {}, now + 300001, 'DIRECT_SELECTION_INVALID'],
    ])
      await reject(
        () =>
          resolveDirectSelection(
            env,
            tenant,
            ip,
            ['shalom', 'marvisur'],
            { ...data, ...patch },
            undefined,
            at,
          ),
        code,
      );
    assert.equal(used(), 1, 'Tokens inválidos no consultan al proveedor.');
    await reject(
      () =>
        resolveDirectSelection(
          env,
          'tenant-a',
          '198.18.0.1',
          ['shalom'],
          { ...data, district: 'Inventado' },
          undefined,
          now,
        ),
      'DIRECT_SELECTION_CHANGED',
    );
  } finally {
    db.close();
  }
});
test('registro prepara solo la agencia elegida, ID estable, y transacción fallida revierte fila', async () => {
  const { db, env, count } = fixture();
  try {
    const data = await selected(env);
    const resolved = await resolveDirectSelection(
      env,
      'tenant-a',
      '198.18.0.1',
      ['shalom'],
      data,
      undefined,
      now,
    );
    const ss = await selectedAgencyStatements(env, resolved);
    await env.DB.batch(ss);
    assert.equal(count(), 1);
    await env.DB.batch(await selectedAgencyStatements(env, resolved));
    assert.equal(count(), 1);
    const a = db.prepare('SELECT * FROM agencies WHERE id=?').get(data.agencyId);
    assert.equal(a.is_demo, 1);
    assert.equal(a.district, '');
    assert.equal(a.external_id, resolved.agency.externalId);
    const mar = await selected(env, 'marvisur', now + 1000);
    const mr = await resolveDirectSelection(
      env,
      'tenant-a',
      '198.18.0.1',
      ['marvisur'],
      mar,
      undefined,
      now + 1000,
    );
    await assert.rejects(
      env.DB.batch([
        ...(await selectedAgencyStatements(env, mr)),
        env.DB.prepare("INSERT INTO carriers(id,name) VALUES ('shalom','Conflict')"),
      ]),
    );
    assert.equal(count(), 1);
  } finally {
    db.close();
  }
});
test('almacenamiento live bloqueado antes de HTTP si falta permiso independiente de retención', async () => {
  const { db, env, balance, count } = fixture();
  try {
    const live = {
      ...env,
      TRACKING_DIRECT_MODE: 'live',
      TRACKING_PERU_API_KEY: 'synthetic-server-test-key',
      TRACKING_DIRECT_AUTHORIZATION: JSON.stringify({
        displayApproved: true,
        displayReference: 'Synthetic display permission only',
        retentionApproved: false,
        cache: { approved: false },
        balance,
      }),
    };
    let calls = 0;
    await reject(
      () =>
        resolveDirectSelection(
          live,
          'tenant-a',
          'ip',
          ['shalom'],
          { agencySelectionToken: 'fake', department: 'LIMA', province: 'LIMA', district: '' },
          async () => {
            calls++;
            throw Error();
          },
          now,
        ),
      'DIRECT_RETENTION_PERMISSION_REQUIRED',
    );
    assert.equal(calls, 0);
    assert.equal(count(), 0);
  } finally {
    db.close();
  }
});
test('caché de página solo con autorización explícita y revocación evita reutilizarla', async () => {
  const { db, env, balance, used, count } = fixture();
  try {
    const policy = {
      displayApproved: true,
      displayReference: 'Synthetic display permission for tests',
      balance,
      cache: { approved: true, reference: 'Synthetic cache permission for tests', ttlSeconds: 60 },
    };
    env.TRACKING_DIRECT_MODE = 'live';
    env.TRACKING_PERU_API_KEY = 'synthetic-live-test-only';
    env.TRACKING_DIRECT_AUTHORIZATION = JSON.stringify(policy);
    let calls = 0;
    const provider = async (...args) => {
      calls++;
      return syntheticDirectFetch(...args);
    };
    await directAgencyPage(env, 'tenant-a', 'ip', ['shalom'], query, provider, now);
    await directAgencyPage(env, 'tenant-b', 'ip2', ['shalom'], query, provider, now + 1000);
    assert.equal(calls, 1);
    assert.equal(used(), 1);
    assert.equal(count(), 0);
    delete policy.cache;
    env.TRACKING_DIRECT_AUTHORIZATION = JSON.stringify(policy);
    await directAgencyPage(env, 'tenant-a', 'ip', ['shalom'], query, provider, now + 2000);
    assert.equal(calls, 2);
    env.TRACKING_DIRECT_AUTHORIZATION = JSON.stringify({ ...policy, displayApproved: false });
    await reject(
      () => directAgencyPage(env, 'tenant-a', 'ip', ['shalom'], query, provider, now + 3000),
      'DIRECT_PERMISSION_REQUIRED',
    );
    assert.equal(calls, 2);
  } finally {
    db.close();
  }
});
test('429 detiene ráfagas globales, no reintenta ni expone respuesta o clave', async () => {
  const { db, env, used } = fixture();
  try {
    let calls = 0;
    const provider = async () => {
      calls++;
      return new Response('PRIVATE_BODY', { status: 429, headers: { 'retry-after': '30' } });
    };
    await reject(
      () => directAgencyPage(env, 'tenant-a', 'ip', ['shalom'], query, provider, now),
      'DIRECT_PROVIDER_RATE_LIMITED',
    );
    await reject(
      () => directAgencyPage(env, 'tenant-b', 'ip2', ['shalom'], query, provider, now + 1000),
      'DIRECT_RATE_LIMITED',
    );
    assert.equal(calls, 1);
    assert.equal(used(), 1);
  } finally {
    db.close();
  }
});

test('el módulo corta el intento51 antes del HTTP y nunca almacena las páginas', async () => {
  const { db, env, used, count } = fixture();
  try {
    let calls = 0;
    const provider = async (...args) => {
      calls++;
      return syntheticDirectFetch(...args);
    };
    for (let i = 0; i < 50; i++)
      await directAgencyPage(env, 'tenant-a', 'ip', ['shalom'], query, provider, now + i * 3001);
    await reject(
      () => directAgencyPage(env, 'tenant-b', 'ip2', ['shalom'], query, provider, now + 50 * 3001),
      'DIRECT_BUDGET_EXHAUSTED',
    );
    assert.equal(calls, 50);
    assert.equal(used(), 50);
    assert.equal(count(), 0);
  } finally {
    db.close();
  }
});

test('colisión de identidad concurrente aborta el upsert sin sustituir otra agencia', async () => {
  const { db, env } = fixture();
  try {
    const data = await selected(env);
    const selection = await resolveDirectSelection(
      env,
      'tenant-a',
      '198.18.0.1',
      ['shalom'],
      data,
      undefined,
      now,
    );
    const statements = await selectedAgencyStatements(env, selection);
    db.prepare(
      "INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,is_demo,source) VALUES (?,'marvisur','DEMO otra agencia','demo-location','DEMO','DEMO','DEMO','Dirección ficticia diferente',1,'Fixture concurrente')",
    ).run(data.agencyId);
    await assert.rejects(env.DB.batch(statements));
    assert.equal(
      db.prepare('SELECT name FROM agencies WHERE id=?').get(data.agencyId).name,
      'DEMO otra agencia',
    );
  } finally {
    db.close();
  }
});
