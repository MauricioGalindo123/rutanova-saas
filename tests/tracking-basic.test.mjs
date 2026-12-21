import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fixture, at } from './tracking-fixture.mjs';
import { reserveDirectRequest } from '../server/direct-logistics-quota.ts';
import { reserveTrackingRequest, settleTrackingRequest } from '../server/tracking-quota.ts';
import { trackingLiveApproval } from '../server/tracking-domain.ts';
import { trackingProductionReady } from '../server/tracking-production.ts';
import { updateTrackingTenantLimits } from '../server/tracking-settings.ts';
import {
  saveTrackingGuide,
  activateAutomaticTracking,
  disableAutomaticTracking,
  trackingAdminStatus,
} from '../server/tracking-service.ts';
const live = (f) => {
  Object.assign(f.env, {
    TRACKING_PROVIDER_ENABLED: 'true',
    TRACKING_AUTOMATIC_ENABLED: 'true',
    TRACKING_WEBHOOKS_ENABLED: 'true',
    TRACKING_WEBHOOK_SECRET: 'synthetic-signing-only',
    TRACKING_PERU_API_KEY: 'synthetic-api-key-only',
  });
  f.env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify({
    approved: true,
    contractVerified: true,
    planVerified: true,
    lifecycleApproved: true,
    plan: 'basic',
    reference: 'Synthetic Basic entitlement only',
    balance: {
      id: 'basic-test-snapshot',
      remaining: 5000,
      checkedAt: at.toISOString(),
      reference: 'Synthetic Basic balance only',
    },
  });
  f.env.TRACKING_CATALOG_SYNC_ENABLED = 'true';
  f.env.LOGISTICS_CATALOG_CACHE_APPROVED = 'true';
  f.env.LOGISTICS_LICENSE_REFERENCE = 'Synthetic separate catalog permission';
  f.env.TRACKING_SYNC_AUTHORIZATION = JSON.stringify({
    storageApproved: true,
    publicDisplayApproved: true,
    planVerified: true,
    plan: 'basic',
    permissionReference: f.env.LOGISTICS_LICENSE_REFERENCE,
    minimumIntervalHours: 24,
  });
};
const code = (fn, expected) => assert.rejects(fn, (e) => e.code === expected);

test('Basic operational budget preserves legacy charges and separates billable success, uncertain, rejected and catalog HTTP', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  const balance = JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION).balance;
  await reserveDirectRequest(f.env.DB, balance, at.getTime());
  const legacy = f.db.prepare('SELECT * FROM tracking_direct_budget').get();
  const q1 = await reserveTrackingRequest(f.env, 'query', at);
  await settleTrackingRequest(f.env, q1, new Response(null, { status: 200 }));
  const q2 = await reserveTrackingRequest(f.env, 'query', at);
  await settleTrackingRequest(f.env, q2, new Response(null, { status: 422 }));
  await reserveTrackingRequest(f.env, 'query', at); // transport outcome unknown, reserve conservatively
  for (const operation of ['catalog', 'subscribe', 'webhook']) {
    const id = await reserveTrackingRequest(f.env, operation, at);
    await settleTrackingRequest(f.env, id, new Response(null, { status: 200 }));
  }
  const status = await trackingAdminStatus(f.env, at);
  assert.equal(status.usage.successfulDirectQueries, 1);
  assert.equal(status.usage.pendingDirectQueries, 1);
  assert.equal(status.usage.monthlyRequests, 2);
  assert.equal(status.usage.catalogRequests, 1);
  assert.equal(status.usage.subscriptionRequests, 1);
  assert.equal(status.usage.webhookRegistrationRequests, 1);
  assert.deepEqual(f.db.prepare('SELECT * FROM tracking_direct_budget').get(), legacy);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_direct_attempts').get().n, 1);
  assert.equal(status.config.limits.monthlyRequests, 4000);
  assert.equal(status.config.limits.requestsPerMinute, 30);
  assert.equal(status.config.limits.globalActive, 40);
  assert.equal(status.config.limits.tenantProActive, 5);
  assert.equal(status.config.limits.tenantMonthlyActivations, 20);
});

test('Basic concurrent admission is atomic; nonbillable operations survive monthly query exhaustion, and snapshots cannot reset it', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  f.db.exec('UPDATE tracking_settings SET monthlyRequests=2');
  const requests = await Promise.allSettled(
    Array.from({ length: 8 }, () => reserveTrackingRequest(f.env, 'query', at)),
  );
  assert.equal(requests.filter((r) => r.status === 'fulfilled').length, 2);
  assert.ok(
    requests
      .filter((r) => r.status === 'rejected')
      .every((r) => r.reason.code === 'TRACKING_MONTHLY_REQUEST_LIMIT'),
  );
  await reserveTrackingRequest(f.env, 'catalog', at);
  await reserveTrackingRequest(f.env, 'subscribe', at);
  const changed = JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION);
  changed.balance.id = 'another-basic-snapshot';
  f.env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify(changed);
  await code(() => reserveTrackingRequest(f.env, 'query', at), 'TRACKING_MONTHLY_REQUEST_LIMIT');
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_provider_attempts').get().n, 4);
});

test('Basic counts all outgoing requests for the 30/minute guard; failures never remove attempt history', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  const results = await Promise.allSettled(
    Array.from({ length: 35 }, () => reserveTrackingRequest(f.env, 'catalog', at)),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 30);
  assert.ok(
    results
      .filter((r) => r.status === 'rejected')
      .every((r) => r.reason.code === 'TRACKING_MINUTE_REQUEST_LIMIT'),
  );
});

test('manual remote disable uses only the bound subscription DELETE, releases only 2xx, is idempotent and tenant-isolated', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  await saveTrackingGuide(
    f.env,
    f.p,
    'one',
    { carrierId: 'marvisur', trackingNumber: 'V999-1' },
    at,
  );
  await activateAutomaticTracking(
    f.env,
    f.p,
    'one',
    undefined,
    async () => Response.json({ subscription: { id: 4821 } }),
    at,
  );
  let calls = 0;
  const deleted = await disableAutomaticTracking(f.env, f.p, 'one', at, async (url, options) => {
    calls++;
    assert.equal(String(url), 'https://api.tracking-peru.com/v1/tracking/subscriptions/4821');
    assert.equal(options.method, 'DELETE');
    return new Response(null, { status: 204 });
  });
  assert.equal(deleted.tracking.automatic.state, 'disabled');
  assert.equal(deleted.tracking.automatic.reservedSlot, false);
  await disableAutomaticTracking(f.env, f.p, 'one', at, async () => {
    calls++;
    throw Error('must not call');
  });
  await code(
    () =>
      disableAutomaticTracking(f.env, f.other, 'one', at, async () => {
        calls++;
        throw Error();
      }),
    'TRACKING_NOT_FOUND',
  );
  assert.equal(calls, 1);
  assert.equal(
    f.db
      .prepare("SELECT count(*) n FROM audit_events WHERE action='tracking.automatic_cancelled'")
      .get().n,
    1,
  );
  assert.equal((await trackingAdminStatus(f.env, at)).usage.successfulDirectQueries, 0);
});

test('unknown DELETE or 404 retains reserved capacity; no invented success or duplicate activation', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  await saveTrackingGuide(
    f.env,
    f.p,
    'one',
    { carrierId: 'marvisur', trackingNumber: 'V0011' },
    at,
  );
  await activateAutomaticTracking(
    f.env,
    f.p,
    'one',
    undefined,
    async () => Response.json({ subscription: { id: 9 } }),
    at,
  );
  await code(
    () =>
      disableAutomaticTracking(
        f.env,
        f.p,
        'one',
        at,
        async () => new Response(null, { status: 404 }),
      ),
    'TRACKING_CANCELLATION_RECONCILIATION_REQUIRED',
  );
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    1,
  );
  await code(
    () =>
      disableAutomaticTracking(f.env, f.p, 'one', at, async () => {
        throw Error('timeout');
      }),
    'TRACKING_CANCELLATION_RECONCILIATION_REQUIRED',
  );
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    1,
  );
});

test('migration snapshots the old trial budget without changing its rows or resetting attempts', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((n) => n.endsWith('.sql') && n < '0024')
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  const existing = fixture();
  t.after(() => existing.db.close());
  const b = {
    id: 'legacy-before-transition',
    remaining: 1000,
    checkedAt: at.toISOString(),
    reference: 'Synthetic legacy trial approval',
  };
  await reserveDirectRequest(existing.env.DB, b, at.getTime());
  const row = existing.db.prepare('SELECT * FROM tracking_direct_budget').get();
  const columns = Object.keys(row),
    values = Object.values(row);
  db.prepare(
    `INSERT INTO tracking_direct_budget(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
  ).run(...values);
  db.exec(readFileSync(new URL('../migrations/0024_tracking_basic.sql', import.meta.url), 'utf8'));
  assert.deepEqual(db.prepare('SELECT * FROM tracking_direct_budget').get(), row);
  const snapshot = db.prepare('SELECT * FROM tracking_budget_transitions').get();
  assert.equal(snapshot.legacy_used_requests, row.used_requests);
  assert.equal(snapshot.legacy_max_requests, 50);
  assert.equal(snapshot.legacy_approval_id, b.id);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('a local quota denial never creates phantom remote slots or consumes a monthly activation', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  await saveTrackingGuide(
    f.env,
    f.p,
    'one',
    { carrierId: 'marvisur', trackingNumber: 'V001-1' },
    at,
  );
  f.db.exec('UPDATE tracking_settings SET requestsPerMinute=1');
  await reserveTrackingRequest(f.env, 'catalog', at);
  let external = 0;
  await code(
    () =>
      activateAutomaticTracking(
        f.env,
        f.p,
        'one',
        undefined,
        async () => {
          external++;
          return Response.json({ id: 1 });
        },
        at,
      ),
    'TRACKING_MINUTE_REQUEST_LIMIT',
  );
  assert.equal(external, 0);
  const row = f.db.prepare('SELECT * FROM tracking_subscriptions').get();
  assert.equal(row.reserved_slot, 0);
  assert.equal(row.activation_charged, 0);
  assert.equal(row.ended_reason, 'local_denied');
});

test('an expired balance blocks provider calls without making unrelated production routes unready', (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  f.env.ENVIRONMENT = 'production';
  const prior = JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION);
  prior.balance.checkedAt = '2026-10-01T00:00:00Z';
  f.env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify(prior);
  assert.throws(
    () => trackingLiveApproval(f.env, new Date('2026-12-07T00:00:00Z')),
    (e) => e.code === 'TRACKING_LIVE_APPROVAL_REQUIRED',
  );
  assert.equal(trackingProductionReady(f.env), true);
});

function pilot(f, tenantId = 'one') {
  f.db.prepare('UPDATE user SET email_verified=1 WHERE id=?').run('owner-' + tenantId);
  f.db
    .prepare(
      "INSERT INTO production_pilots(tenant_id,starts_at,ends_at,active,granted_by,reason,trial_plan_id) VALUES(?,'2026-12-01T00:00:00.000Z','2026-12-20T00:00:00.000Z',1,?,'Synthetic pilot permission','pro')",
    )
    .run(tenantId, 'owner-' + tenantId);
}
test('pilot quota exceptions are verified-superadmin only, require a live Pro pilot, use CAS and audit exactly once', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  pilot(f);
  const input = {
    version: 0,
    maxActive: 6,
    maxShalom: 4,
    monthlyActivations: 30,
    active: true,
    reason: 'Synthetic controlled pilot exception',
  };
  const user = { ...f.p, user: { ...f.p.user, role: 'user' } };
  await code(() => updateTrackingTenantLimits(f.env, user, 'one', input, at), 'TRACKING_FORBIDDEN');
  f.db.prepare("UPDATE user SET role='user',email_verified=1 WHERE id=?").run(f.other.user.id);
  await code(
    () => updateTrackingTenantLimits(f.env, f.other, 'one', input, at),
    'TRACKING_FORBIDDEN',
  );
  await code(
    () => updateTrackingTenantLimits(f.env, f.p, 'two', input, at),
    'TRACKING_PILOT_REQUIRED',
  );
  await code(
    () => updateTrackingTenantLimits(f.env, f.p, 'one', { ...input, maxActive: 41 }, at),
    'TRACKING_PLAN_LIMIT',
  );
  const initial = await updateTrackingTenantLimits(f.env, f.p, 'one', input, at);
  assert.equal(initial.version, 1);
  assert.equal(initial.expiresAt, '2026-12-20T00:00:00.000Z');
  const updates = await Promise.allSettled(
    [1, 2].map(() =>
      updateTrackingTenantLimits(f.env, f.p, 'one', { ...input, version: 1, maxActive: 7 }, at),
    ),
  );
  assert.equal(updates.filter((x) => x.status === 'fulfilled').length, 1);
  assert.ok(
    updates
      .filter((x) => x.status === 'rejected')
      .every((x) => x.reason.code === 'TRACKING_SETTINGS_CHANGED'),
  );
  assert.equal(
    f.db
      .prepare("SELECT count(*) n FROM audit_events WHERE action='tracking.pilot_limits_updated'")
      .get().n,
    2,
  );
  f.db
    .prepare("UPDATE production_pilots SET ends_at='2026-12-03T00:00:00Z' WHERE tenant_id='one'")
    .run();
  await code(
    () => updateTrackingTenantLimits(f.env, f.p, 'one', { ...input, version: 2 }, at),
    'TRACKING_PILOT_REQUIRED',
  );
});

test('pilot admission uses its own override atomically, isolates another company and never exceeds the unchanged global limit', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f);
  // Seed orders before the historical pilot: the production insert trigger uses real time,
  // while this test exercises tracking reservations at its fixed synthetic instant.
  f.addShipment('one', 'one-extra');
  f.addShipment('one', 'one-overflow');
  f.addShipment('two', 'two-overflow');
  pilot(f);
  f.db.exec(
    'UPDATE tracking_settings SET globalActive=3,shalomActive=3,tenantProActive=1,tenantProShalomActive=1',
  );
  await updateTrackingTenantLimits(
    f.env,
    f.p,
    'one',
    {
      version: 0,
      maxActive: 2,
      maxShalom: 2,
      monthlyActivations: 5,
      active: true,
      reason: 'Synthetic limited company exception',
    },
    at,
  );
  for (const [tenantId, id, p] of [
    ['one', 'one', f.p],
    ['one', 'one-extra', f.p],
    ['one', 'one-overflow', f.p],
    ['two', 'two', f.other],
    ['two', 'two-overflow', f.other],
  ]) {
    await saveTrackingGuide(
      f.env,
      p,
      id,
      {
        carrierId: 'marvisur',
        trackingNumber:
          'V001-' +
          (id === 'one'
            ? 1
            : id === 'one-extra'
              ? 2
              : id === 'one-overflow'
                ? 3
                : id === 'two'
                  ? 4
                  : 5),
      },
      at,
    );
  }
  let remoteId = 100;
  const request = async () => Response.json({ subscription: { id: ++remoteId } });
  await activateAutomaticTracking(f.env, f.p, 'one', undefined, request, at);
  await activateAutomaticTracking(f.env, f.p, 'one-extra', undefined, request, at);
  await code(
    () => activateAutomaticTracking(f.env, f.p, 'one-overflow', undefined, request, at),
    'TRACKING_TENANT_ACTIVE_LIMIT',
  );
  await activateAutomaticTracking(f.env, f.other, 'two', undefined, request, at);
  await code(
    () => activateAutomaticTracking(f.env, f.other, 'two-overflow', undefined, request, at),
    'TRACKING_GLOBAL_ACTIVE_LIMIT',
  );
  assert.equal(
    f.db.prepare('SELECT count(*) n FROM tracking_subscriptions WHERE reserved_slot=1').get().n,
    3,
  );
  assert.equal(
    f.db
      .prepare(
        "SELECT count(*) n FROM tracking_subscriptions WHERE reserved_slot=1 AND tenant_id='two'",
      )
      .get().n,
    1,
  );
  assert.equal(f.db.prepare('SELECT globalActive FROM tracking_settings').get().globalActive, 3);
});
