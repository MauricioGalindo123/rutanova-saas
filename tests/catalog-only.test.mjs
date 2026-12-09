import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './tracking-fixture.mjs';
import { startCatalogSync, advanceCatalogSync, normalizeAgency } from '../server/logistics.ts';
import { agencyPage, configurableCarriers, initialCatalog } from '../server/catalog.ts';
import { reserveTrackingRequest, settleTrackingRequest } from '../server/tracking-quota.ts';
import { trackingProductionReady } from '../server/tracking-production.ts';

function catalogEnv(f) {
  return {
    ...f.env,
    ENVIRONMENT: 'production',
    TRACKING_PERU_API_KEY: 'synthetic-catalog-only-key',
    TRACKING_PROVIDER_ENABLED: 'true',
    TRACKING_CATALOG_SYNC_ENABLED: 'true',
    TRACKING_MANUAL_ENABLED: 'false',
    TRACKING_PUBLIC_ENABLED: 'false',
    TRACKING_AUTOMATIC_ENABLED: 'false',
    TRACKING_WEBHOOKS_ENABLED: 'false',
    LOGISTICS_CATALOG_CACHE_APPROVED: 'true',
    LOGISTICS_LICENSE_REFERENCE: 'Synthetic independent Basic catalogue consent',
    TRACKING_SYNC_AUTHORIZATION: JSON.stringify({
      storageApproved: true,
      publicDisplayApproved: true,
      planVerified: true,
      plan: 'basic',
      permissionReference: 'Synthetic independent Basic catalogue consent',
      minimumIntervalHours: 24,
    }),
  };
}
const agency = (id) => ({
  carrier: 'marvisur',
  id: String(id),
  name: 'Synthetic agency ' + id,
  location: {
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    address: 'Synthetic office address',
  },
  services: { pickup: true },
  active: true,
});

test('agencies with unknown pickup follow the carriers enabled by each business', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = { ...catalogEnv(f), TRACKING_UNCONFIRMED_PICKUP_ENABLED: 'true' };
  const enabled = ['shalom', 'marvisur', 'olva'];
  f.db
    .prepare('UPDATE tenants SET enabled_carriers=? WHERE id=?')
    .run(JSON.stringify(enabled), f.p.tenant.id);
  f.db
    .prepare('UPDATE tenants SET enabled_carriers=? WHERE id=?')
    .run(JSON.stringify(['marvisur']), f.other.tenant.id);
  f.db
    .prepare('UPDATE tenants SET fulfillment_settings=? WHERE id=?')
    .run(JSON.stringify({ agencyPickupUnknown: { shalom: true, olva: true } }), f.other.tenant.id);
  for (const [carrier, records] of [
    [
      'shalom',
      [
        ['open', null, true],
        ['missing', undefined, true],
        ['no', false, true],
        ['closed', null, false],
        ['unknown-state', null, undefined],
      ],
    ],
    ['olva', [['unknown', undefined, undefined]]],
    [
      'marvisur',
      [
        ['confirmed', true, true],
        ['restricted', null, true],
      ],
    ],
  ]) {
    for (const [id, pickup, active] of records) {
      const record = await normalizeAgency(
        {
          ...agency(id),
          carrier,
          services: { ...(pickup === undefined ? {} : { pickup }) },
          active,
        },
        carrier,
      );
      f.db
        .prepare(
          "INSERT INTO agencies(id,carrier_id,name,department,province,district,address,active,location_id,source,external_provider,external_id,services,license_reference) VALUES(?,?,?,?,?,?,?,?,'tracking-location','Synthetic only','tracking-peru',?,?,?)",
        )
        .run(
          record.id,
          carrier,
          record.name,
          record.department,
          record.province,
          record.district,
          record.address,
          Number(record.active),
          record.externalId,
          JSON.stringify(record.services),
          env.LOGISTICS_LICENSE_REFERENCE,
        );
    }
    f.db.prepare('UPDATE agencies SET active=0 WHERE id=?').run('tracking-agency-' + carrier);
  }
  const directory = (tenantId, carrierId, options = {}) => {
    const query = { carrierId, browse: '1' };
    const saved = f.db.prepare('SELECT enabled_carriers FROM tenants WHERE id=?').get(tenantId);
    return agencyPage(
      { env: { ...env, ...options }, req: { query: (key) => query[key] } },
      JSON.parse(saved.enabled_carriers),
      false,
      true,
      undefined,
      tenantId,
    );
  };
  const open = await directory(f.p.tenant.id, 'shalom');
  assert.deepEqual(
    open.agencies.map((row) => row.pickupStatus),
    ['unknown', 'unknown'],
  );
  assert.deepEqual(open.departments, ['LIMA']);
  assert.equal((await directory(f.other.tenant.id, 'shalom')).total, 0);
  assert.equal((await directory(f.other.tenant.id, 'olva')).total, 0);
  assert.equal(
    (await directory(f.p.tenant.id, 'shalom', { TRACKING_UNCONFIRMED_PICKUP_ENABLED: 'false' }))
      .total,
    0,
  );
  assert.equal(
    (await directory(f.p.tenant.id, 'shalom', { LOGISTICS_CATALOG_CACHE_APPROVED: 'false' })).total,
    0,
  );
  assert.equal((await directory(f.p.tenant.id, 'olva')).agencies[0]?.pickupStatus, 'unknown');
  assert.deepEqual(
    (await directory(f.p.tenant.id, 'marvisur')).agencies.map((row) => row.pickupStatus),
    ['confirmed'],
  );
  assert.equal((await initialCatalog(env, enabled, false, f.p.tenant.id)).carriers.length, 3);
  const settings = await configurableCarriers(env, f.other.tenant.id);
  assert.deepEqual(
    settings
      .filter((carrier) => carrier.selectable)
      .map(({ id }) => id)
      .sort(),
    ['marvisur', 'olva', 'shalom'],
  );
});
const provider =
  (records, calls = []) =>
  async (url) => {
    calls.push(String(url));
    const path = new URL(url);
    if (path.pathname === '/v1/carriers')
      return Response.json({ carriers: [{ id: 'marvisur', enabled: true }] });
    const page = Number(path.searchParams.get('page'));
    return Response.json({
      agencies: records.slice((page - 1) * 100, page * 100),
      pagination: {
        page,
        per_page: 100,
        total: records.length,
        total_pages: Math.ceil(records.length / 100),
      },
      meta: { sources: [{ carrier: 'marvisur', version_token: 'synthetic-catalog-v1' }] },
    });
  };
async function complete(env, run, request, start) {
  for (let i = 0; i < 10 && !['completed', 'failed'].includes(run.status); i++)
    run = await advanceCatalogSync(env, run.id, request, new Date(start.getTime() + i * 3000));
  return run;
}
test('catalogue-only production runs without lifecycle, webhook secret or billed balance and survives the Lima month change', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = catalogEnv(f),
    calls = [];
  assert.equal(trackingProductionReady(env), true);
  for (const at of [new Date('2027-01-31T08:00:00Z'), new Date('2027-02-01T08:00:00Z')]) {
    const run = await startCatalogSync(env, 'marvisur', f.p.user.id, at, { daily: true });
    assert.equal((await complete(env, run, provider([agency(1)], calls), at)).status, 'completed');
  }
  assert.equal(calls.length, 4);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_operational_balances').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_direct_attempts').get().n, 0);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM tracking_provider_attempts WHERE operation='query'").get()
      .n,
    0,
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) n FROM tracking_provider_attempts WHERE operation='catalog'")
      .get().n,
    4,
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT count(*) n FROM agencies WHERE external_provider='tracking-peru' AND carrier_id='marvisur'",
      )
      .get().n,
    1,
  );
  assert.equal(
    trackingProductionReady({ ...env, TRACKING_AUTOMATIC_ENABLED: 'true' }),
    false,
    'catalogue rights do not authorize guide lifecycle',
  );
});
test('catalogue-only activation requires its own verified plan, storage/display rights, real matching reference and flags before a job exists', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = catalogEnv(f),
    at = new Date('2026-12-07T08:00:00Z'),
    approval = JSON.parse(env.TRACKING_SYNC_AUTHORIZATION);
  for (const delta of [
    { planVerified: false },
    { plan: 'free' },
    { plan: undefined },
    { storageApproved: false },
    { publicDisplayApproved: false },
    { permissionReference: 'Different synthetic catalogue permission' },
  ]) {
    const invalid = {
      ...env,
      TRACKING_SYNC_AUTHORIZATION: JSON.stringify({ ...approval, ...delta }),
    };
    assert.equal(trackingProductionReady(invalid), false);
    await assert.rejects(
      startCatalogSync(invalid, 'marvisur', f.p.user.id, at),
      /LOGISTICS_SYNC_PERMISSION_REQUIRED/,
    );
  }
  for (const delta of [
    { TRACKING_PROVIDER_ENABLED: 'false' },
    { TRACKING_CATALOG_SYNC_ENABLED: 'false' },
  ])
    await assert.rejects(
      startCatalogSync({ ...env, ...delta }, 'marvisur', f.p.user.id, at),
      /LOGISTICS_SYNC_DISABLED/,
    );
  assert.equal(f.db.prepare('SELECT count(*) n FROM catalog_sync_runs').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_provider_attempts').get().n, 0);
  const legacyBalance = {
    ...env,
    TRACKING_SYNC_AUTHORIZATION: JSON.stringify({
      ...approval,
      balance: { remaining: 0, checkedAt: '2020-01-01' },
    }),
  };
  assert.equal(
    trackingProductionReady(legacyBalance),
    true,
    'obsolete balance metadata cannot block nonbillable catalogue access',
  );
});
test('catalogue HTTP shares the rolling rate limit with query attempts across the Lima month boundary', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = catalogEnv(f),
    at = new Date('2027-02-01T04:59:50Z');
  const insert = f.db.prepare(
    "INSERT INTO tracking_provider_attempts(id,occurred_at,month,operation) VALUES(?,?,'2027-01','query')",
  );
  for (let i = 0; i < 29; i++) insert.run('synthetic-old-query-' + i, at.getTime());
  const id = await reserveTrackingRequest(env, 'catalog', at);
  await settleTrackingRequest(env, id, new Response(null, { status: 200 }));
  await assert.rejects(
    reserveTrackingRequest(env, 'catalog', new Date(at.getTime() + 20000)),
    (e) => e.code === 'TRACKING_MINUTE_REQUEST_LIMIT',
  );
  await reserveTrackingRequest(env, 'catalog', new Date(at.getTime() + 61000));
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_provider_attempts').get().n, 31);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_operational_balances').get().n, 0);
});
test('daily catalogue scheduling resumes an active job and retries a failed catalogue only on a different Lima day', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = catalogEnv(f),
    first = new Date('2027-02-01T04:58:00Z');
  const run = await startCatalogSync(env, 'marvisur', f.p.user.id, first, { daily: true });
  assert.equal(
    (
      await startCatalogSync(env, 'marvisur', f.p.user.id, new Date(first.getTime() + 1000), {
        daily: true,
      })
    ).id,
    run.id,
  );
  f.db.prepare("UPDATE catalog_sync_runs SET status='failed' WHERE id=?").run(run.id);
  await assert.rejects(
    startCatalogSync(env, 'marvisur', f.p.user.id, new Date(first.getTime() + 1000), {
      daily: true,
    }),
    /SYNC_NOT_DUE/,
  );
  const next = await startCatalogSync(
    env,
    'marvisur',
    f.p.user.id,
    new Date('2027-02-01T08:00:00Z'),
    { daily: true },
  );
  assert.notEqual(
    next.id,
    run.id,
    'daily cadence is anchored to Lima day, not 24 hours after completion',
  );
});
test('identical cross-page duplicates cannot promote a partial catalogue or remove the last valid agencies', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const env = catalogEnv(f),
    first = new Date('2026-12-06T08:00:00Z'),
    second = new Date('2026-12-07T08:00:00Z');
  let run = await startCatalogSync(env, 'marvisur', f.p.user.id, first, { daily: true });
  assert.equal((await complete(env, run, provider([agency('old')]), first)).status, 'completed');
  const before = f.db
    .prepare("SELECT * FROM agencies WHERE external_provider='tracking-peru'")
    .all();
  const records = Array.from({ length: 101 }, (_, i) => agency(i + 1));
  records[100] = agency(1);
  run = await startCatalogSync(env, 'marvisur', f.p.user.id, second, { daily: true });
  const failed = await complete(env, run, provider(records), second);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error_code, 'PROVIDER_CATALOG_INCOMPLETE');
  assert.deepEqual(
    f.db.prepare("SELECT * FROM agencies WHERE external_provider='tracking-peru'").all(),
    before,
  );
  assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length, 0);
});
