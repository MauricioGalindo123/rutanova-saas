import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { TrackingPeruClient } from '../server/logistics.ts';
import {
  guideSchema,
  trackingConfig,
  verifyTrackingSignature,
  webhookSchema,
} from '../server/tracking-domain.ts';
import {
  activateAutomaticTracking,
  applyTrackingWebhook,
  disableAutomaticTracking,
  getShipmentTracking,
  issueTrackingLink,
  labelTrackingLinks,
  publicTracking,
  refreshTracking,
  reserveTrackingRequest,
  revokeTrackingLink,
  saveTrackingGuide,
  setManualTracking,
  trackingAdminStatus,
  trackingRetentionReport,
} from '../server/tracking-service.ts';
import { readTrackingSettings, updateTrackingSettings } from '../server/tracking-settings.ts';
import { fixture, at } from './tracking-fixture.mjs';
import { trackingMonth } from '../server/tracking-quota.ts';
import { reserveDirectRequest } from '../server/direct-logistics-quota.ts';
async function guide(f, id = 'one', p = f.p, carrierId = 'marvisur') {
  return saveTrackingGuide(
    f.env,
    p,
    id,
    { carrierId, trackingNumber: 'GUIDE-' + id, securityCode: 'DO-NOT-STORE-SECRET' },
    at,
  );
}
async function externalGuide(f, id = 'one', p = f.p) {
  return saveTrackingGuide(
    f.env,
    p,
    id,
    { carrierId: 'marvisur', trackingNumber: id === 'two' ? 'V999-0000002' : 'V999-0000001' },
    at,
  );
}
const expectCode = (action, code) => assert.rejects(action, (e) => e.code === code);
const live = (env) => {
  Object.assign(env, {
    TRACKING_PROVIDER_ENABLED: 'true',
    TRACKING_AUTOMATIC_ENABLED: 'true',
    TRACKING_WEBHOOKS_ENABLED: 'true',
    TRACKING_WEBHOOK_SECRET: 'synthetic-webhook-secret',
    TRACKING_PERU_API_KEY: 'synthetic-key',
  });
  env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify({
    approved: true,
    contractVerified: true,
    planVerified: true,
    lifecycleApproved: true,
    plan: 'plus',
    reference: 'Synthetic explicit plan lifecycle approval',
    balance: {
      id: 'tracking-test-budget',
      remaining: 20000,
      checkedAt: at.toISOString(),
      reference: 'Synthetic balance checked for local tests only',
    },
  });
};
test('monthly provider reservations use the Lima month and do not reset five hours early at UTC midnight', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f.env);
  const boundary = new Date('2027-01-01T01:00:00Z');
  const approval = JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION);
  approval.balance.checkedAt = boundary.toISOString();
  f.env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify(approval);
  await reserveTrackingRequest(f.env, 'query', boundary);
  assert.equal(f.db.prepare('SELECT month FROM tracking_provider_attempts').get().month, '2026-12');
  assert.equal(trackingMonth(new Date('2027-01-01T04:59:59Z')), '2026-12');
  assert.equal(trackingMonth(new Date('2027-01-01T05:00:00Z')), '2027-01');
  const status = await trackingAdminStatus(f.env, boundary);
  assert.equal(status.usage.monthlyRequests, 1);
});
function reserveSub(f, g, id = 'sub-one', provider = '4821', atDate = at) {
  f.db
    .prepare(
      "INSERT INTO tracking_subscriptions(id,tracking_id,tenant_id,guide_version,carrier_id,tracking_number,state,activation_month,created_at,updated_at) VALUES(?,?,?,?,?,?,'reserved',?,?,?)",
    )
    .run(
      id,
      g.id,
      g.tenant_id,
      g.version,
      g.carrier_id,
      g.tracking_number,
      atDate.toISOString().slice(0, 7),
      atDate.toISOString(),
      atDate.toISOString(),
    );
  f.db
    .prepare(
      "UPDATE tracking_subscriptions SET state='active',provider_subscription_id=? WHERE id=?",
    )
    .run(provider, id);
}

test('manual notes do not replace an active carrier snapshot or prevent later signed updates', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  const initial = f.db.prepare('SELECT * FROM shipment_tracking').get();
  reserveSub(f, initial);
  await setManualTracking(
    f.env,
    f.p,
    'one',
    { status: 'delivered' },
    new Date(at.getTime() + 1000),
  );
  const afterManual = f.db.prepare('SELECT * FROM shipment_tracking').get();
  assert.equal(afterManual.status, initial.status);
  assert.equal(afterManual.terminal, 0);
  assert.equal(
    f.db
      .prepare(
        "SELECT count(*) AS n FROM tracking_history WHERE source='manual' AND status='delivered'",
      )
      .get().n,
    1,
  );
  await apply(f, event());
  assert.equal(f.db.prepare('SELECT status FROM shipment_tracking').get().status, 'in_transit');
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    1,
  );
  const other = f.other;
  await guide(f, 'two', other);
  await setManualTracking(f.env, other, 'two', { status: 'delivered' }, at);
  assert.throws(
    () =>
      reserveSub(
        f,
        f.db.prepare("SELECT * FROM shipment_tracking WHERE shipment_id='two'").get(),
        'terminal-sub',
        'terminal-provider',
      ),
    /TRACKING_PRO_REQUIRED/,
  );
});
function event(overrides = {}) {
  const input = {
    id: 'event-one',
    event: 'tracking.updated',
    occurred_at: '2026-12-04T12:01:00Z',
    data: {
      subscription_id: 4821,
      carrier: 'marvisur',
      tracking_number: 'GUIDE-one',
      status: 'in_transit',
      terminal: false,
      delivered: false,
      shipment: {
        carrier: 'marvisur',
        tracking_number: 'GUIDE-one',
        status: 'in_transit',
        status_raw: 'PRIVATE RAW',
        terminal: false,
        delivered: false,
        events: [
          {
            seq: 2,
            status: 'in_transit',
            description: 'PRIVATE PERSON AND ADDRESS',
            location: { name: 'PRIVATE LOCATION' },
            occurred_at: '2026-12-04T12:01:00Z',
          },
        ],
      },
    },
    ...overrides,
  };
  return {
    raw: new TextEncoder().encode(JSON.stringify(input)),
    parsed: webhookSchema.parse(input),
    id: input.id,
    type: input.event,
  };
}
async function apply(f, e) {
  return applyTrackingWebhook(
    f.env,
    e.id,
    e.type,
    e.raw,
    e.parsed,
    new Date('2026-12-04T13:00:00Z'),
  );
}

test('tracking flags are closed by default, Olva metadata is uncertified, guide validation invents no carrier regex', () => {
  const config = trackingConfig({});
  for (const key of [
    'manualEnabled',
    'automaticEnabled',
    'publicEnabled',
    'providerEnabled',
    'webhooksEnabled',
    'liveReady',
  ])
    assert.equal(config[key], false);
  assert.equal(config.carriers.find((c) => c.id === 'olva').enabled, false);
  assert.equal(config.carriers.find((c) => c.id === 'olva').certified, false);
  assert.equal(
    guideSchema.safeParse({ carrierId: 'shalom', trackingNumber: 'A.12/XYZ_42' }).success,
    true,
  );
  for (const trackingNumber of ['', 'x\ny', 'á123', 'a'.repeat(121)])
    assert.equal(guideSchema.safeParse({ carrierId: 'shalom', trackingNumber }).success, false);
});

test('guide is shipment/tenant bound; Gratis and legacy Empresa receive no implicit new tracking grant', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  await expectCode(() => getShipmentTracking(f.env, f.other, 'one'), 'TRACKING_NOT_FOUND');
  await expectCode(
    () => saveTrackingGuide(f.env, f.p, 'one', { carrierId: 'shalom', trackingNumber: 'abc' }, at),
    'TRACKING_SHIPMENT_MISMATCH',
  );
  for (const plan of ['gratis', 'empresa'])
    await expectCode(
      () => getShipmentTracking(f.env, { ...f.p, subscription: { active: 1, plan } }, 'one'),
      'TRACKING_PRO_REQUIRED',
    );
  const denied = { ...f.p, membership: { ...f.p.membership, permissions: ['shipments:read'] } };
  await expectCode(
    () => setManualTracking(f.env, denied, 'one', { status: 'in_transit' }, at),
    'TRACKING_FORBIDDEN',
  );
  assert.equal(
    f.db.prepare("SELECT status FROM shipments WHERE id='one'").get().status,
    'recibido',
  );
  const row = f.db.prepare('SELECT * FROM shipment_tracking').get();
  assert.equal(JSON.stringify(row).includes('DO-NOT-STORE-SECRET'), false);
});

test('32-byte links are hashed, rotate/revoke/expire, and public DTO reveals no guide, recipient or private contact', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  await setManualTracking(
    f.env,
    f.p,
    'one',
    { status: 'in_transit' },
    new Date(at.getTime() + 1000),
  );
  const link = await issueTrackingLink(f.env, f.p, 'one', at);
  assert.match(link.token, /^[a-f0-9]{64}$/);
  const stored = f.db.prepare('SELECT token_hash FROM shipment_public_tracking').get().token_hash;
  assert.notEqual(stored, link.token);
  assert.equal(stored.length, 64);
  const dto = await publicTracking(f.env, link.token, undefined, at);
  assert.equal(dto.business.contactUrl, null);
  assert.equal(dto.shipmentReference, 'REF-one');
  for (const secret of [
    'GUIDE-one',
    'DO-NOT-STORE-SECRET',
    'PRIVATE RECIPIENT',
    '999111222',
    '12345678',
    'PRIVATE NOTES',
    '987654321',
    'tracking_id',
    'tenant_id',
  ])
    assert.equal(JSON.stringify(dto).includes(secret), false, secret);
  f.db
    .prepare('UPDATE tenants SET fulfillment_settings=? WHERE id=?')
    .run(
      JSON.stringify({ whatsapp: { enabled: true, countryCode: '51', number: '987123456' } }),
      'one',
    );
  assert.equal(
    (await publicTracking(f.env, link.token, undefined, at)).business.contactUrl,
    'https://wa.me/51987123456',
  );
  const newer = await issueTrackingLink(f.env, f.p, 'one', at);
  await expectCode(() => publicTracking(f.env, link.token, undefined, at), 'TRACKING_NOT_FOUND');
  await expectCode(
    () => publicTracking(f.env, newer.token, undefined, new Date(at.getTime() + 31 * 86400000)),
    'TRACKING_NOT_FOUND',
  );
  await revokeTrackingLink(f.env, f.p, 'one');
  await expectCode(() => publicTracking(f.env, newer.token, undefined, at), 'TRACKING_NOT_FOUND');
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM audit_events WHERE metadata LIKE '%" + newer.token + "%'")
      .get().n,
    0,
  );
});

test('label links reprint identically, expose only internal status without a guide and stay tenant scoped', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  assert.equal((await labelTrackingLinks(f.env, f.p, ['one'], at)).size, 0);
  const link = await issueTrackingLink(f.env, f.p, 'one', at);
  assert.equal((await labelTrackingLinks(f.env, f.p, ['one'], at)).get('one'), link.urlPath);
  assert.equal((await labelTrackingLinks(f.env, f.p, ['one'], at)).get('one'), link.urlPath);
  assert.equal((await labelTrackingLinks(f.env, f.other, ['one'], at)).size, 0);
  assert.equal(
    (await labelTrackingLinks(f.env, f.p, ['one'], new Date(at.getTime() + 31 * 86400000))).size,
    0,
  );
  const dto = await publicTracking(f.env, link.token, undefined, at);
  assert.equal(dto.internalOnly, true);
  assert.equal(dto.label, 'Pedido registrado');
  assert.equal(dto.shipmentReference, 'REF-one');
  assert.equal(dto.officialTrackingUrl, null);
  assert.doesNotMatch(JSON.stringify(dto), /PRIVATE|999111222|12345678|987654321/);
  await guide(f);
  assert.equal((await publicTracking(f.env, link.token, undefined, at)).internalOnly, undefined);
  assert.equal((await labelTrackingLinks(f.env, f.p, ['one'], at)).get('one'), link.urlPath);
});

test('guide correction revokes links and isolates history versions; terminal manual status cannot regress', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  await setManualTracking(
    f.env,
    f.p,
    'one',
    { status: 'delivered' },
    new Date(at.getTime() + 1000),
  );
  await expectCode(
    () =>
      setManualTracking(f.env, f.p, 'one', { status: 'in_transit' }, new Date(at.getTime() + 2000)),
    'TRACKING_TERMINAL',
  );
  const link = await issueTrackingLink(f.env, f.p, 'one', at);
  const changed = await saveTrackingGuide(
    f.env,
    f.p,
    'one',
    { carrierId: 'marvisur', trackingNumber: 'CORRECTED' },
    new Date(at.getTime() + 3000),
  );
  assert.equal(changed.tracking.status, 'unknown');
  assert.equal(changed.history.items.length, 0);
  await expectCode(() => publicTracking(f.env, link.token, undefined, at), 'TRACKING_NOT_FOUND');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1);
});

test('history is bounded and cursor pagination has no duplicate entries', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  for (let i = 0; i < 27; i++)
    await setManualTracking(
      f.env,
      f.p,
      'one',
      { status: i % 2 ? 'in_transit' : 'delayed' },
      new Date(at.getTime() + 1000 + i),
    );
  const first = await getShipmentTracking(f.env, f.p, 'one');
  assert.equal(first.history.items.length, 25);
  assert.ok(first.history.nextCursor);
  const last = await getShipmentTracking(f.env, f.p, 'one', first.history.nextCursor);
  assert.equal(last.history.items.length, 2);
  assert.equal(last.history.nextCursor, null);
  await expectCode(() => getShipmentTracking(f.env, f.p, 'one', -1), 'TRACKING_INVALID_CURSOR');
});

test('raw HMAC verifies timestamp.body bytes with constant-time WebCrypto verify and rejects tampering/replay', async () => {
  const raw = new TextEncoder().encode('{ "status": "in_transit" }');
  const seconds = at.getTime() / 1000;
  const signature = createHmac('sha256', 'synthetic-secret')
    .update(String(seconds) + '.')
    .update(raw)
    .digest('hex');
  const header = `t=${seconds},v1=${signature}`;
  assert.equal(await verifyTrackingSignature('synthetic-secret', header, raw, at.getTime()), true);
  assert.equal(
    await verifyTrackingSignature('synthetic-secret', header, raw, at.getTime() + 300000),
    true,
  );
  assert.equal(
    await verifyTrackingSignature('synthetic-secret', header, raw, at.getTime() + 300001),
    false,
  );
  assert.equal(
    await verifyTrackingSignature(
      'synthetic-secret',
      header,
      new TextEncoder().encode('{"status":"in_transit"}'),
      at.getTime(),
    ),
    false,
  );
  assert.equal(await verifyTrackingSignature('other-secret', header, raw, at.getTime()), false);
  assert.equal(
    await verifyTrackingSignature(
      'synthetic-secret',
      header + ',v1=' + signature,
      raw,
      at.getTime(),
    ),
    false,
  );
});

test('webhook dedup/association/order/terminal guards are atomic and persist only safe snapshots', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  const g = f.db.prepare('SELECT * FROM shipment_tracking').get();
  reserveSub(f, g);
  const e = event();
  await Promise.all([apply(f, e), apply(f, e)]);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_webhook_events').get().n, 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1);
  assert.equal((await getShipmentTracking(f.env, f.p, 'one')).tracking.status, 'in_transit');
  const wrong = event({ id: 'wrong', data: { ...e.parsed.data, subscription_id: 999 } });
  await apply(f, wrong);
  const stale = event({
    id: 'stale',
    occurred_at: '2026-12-04T12:00:00Z',
    data: {
      ...e.parsed.data,
      status: 'at_origin',
      shipment: { status: 'at_origin', events: [{ seq: 1, status: 'at_origin' }] },
    },
  });
  await apply(f, stale);
  const seqBack = event({
    id: 'sequence-back',
    occurred_at: '2026-12-04T12:02:00Z',
    data: {
      ...e.parsed.data,
      shipment: { status: 'at_origin', events: [{ seq: 1, status: 'at_origin' }] },
    },
  });
  await apply(f, seqBack);
  assert.equal((await getShipmentTracking(f.env, f.p, 'one')).tracking.status, 'in_transit');
  const delivered = event({
    id: 'delivered',
    event: 'tracking.delivered',
    occurred_at: '2026-12-04T12:03:00Z',
    data: {
      ...e.parsed.data,
      delivered: true,
      terminal: true,
      shipment: { status: 'delivered', events: [{ seq: 3, status: 'delivered' }] },
    },
  });
  await apply(f, delivered);
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    0,
  );
  await apply(f, event({ id: 'regress', occurred_at: '2026-12-04T12:04:00Z' }));
  assert.equal((await getShipmentTracking(f.env, f.p, 'one')).tracking.status, 'delivered');
  const dump = JSON.stringify([
    ...f.db.prepare('SELECT * FROM tracking_history').all(),
    ...f.db.prepare('SELECT * FROM tracking_webhook_events').all(),
  ]);
  for (const privateText of ['PRIVATE RAW', 'PRIVATE PERSON', 'PRIVATE LOCATION'])
    assert.equal(dump.includes(privateText), false);
});

test('local disable never calls undocumented cancellation nor frees remote slots; expiry releases capacity', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f.env);
  f.env.ENVIRONMENT = 'production';
  await guide(f);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  let calls = 0;
  const disabled = await disableAutomaticTracking(f.env, f.p, 'one', at, async () => {
    calls++;
    return new Response(null, { status: 204 });
  });
  assert.equal(calls, 0);
  assert.equal(disabled.tracking.automatic.state, 'disabled_pending');
  assert.equal(disabled.tracking.automatic.reservedSlot, true);
  await expectCode(
    () =>
      saveTrackingGuide(f.env, f.p, 'one', { carrierId: 'marvisur', trackingNumber: 'CHANGE' }, at),
    'TRACKING_RECONCILIATION_REQUIRED',
  );
  const status = disabled.tracking.status;
  await apply(f, event({ id: 'update-after-disabled' }));
  assert.equal((await getShipmentTracking(f.env, f.p, 'one')).tracking.status, status);
  await apply(f, event({ id: 'expired', event: 'tracking.expired' }));
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    0,
  );
});

test('automatic HTTP is impossible without verified flags/contract/plan/lifecycle/balance approval', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json({ id: 4821 });
  };
  await expectCode(
    () => activateAutomaticTracking(f.env, f.p, 'one', undefined, request, at),
    'TRACKING_AUTOMATIC_ENABLED_DISABLED',
  );
  f.env.TRACKING_AUTOMATIC_ENABLED = 'true';
  await expectCode(
    () => activateAutomaticTracking(f.env, f.p, 'one', undefined, request, at),
    'TRACKING_LIVE_APPROVAL_REQUIRED',
  );
  assert.equal(calls, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_subscriptions').get().n, 0);
});

test('the preserved legacy direct ledger still rejects resets independently of the operational paid ledger', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f.env);
  await reserveDirectRequest(
    f.env.DB,
    JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION).balance,
    at.getTime(),
  );
  const budget = f.db.prepare('SELECT * FROM tracking_direct_budget').get();
  assert.equal(budget.max_requests, 50);
  assert.equal(budget.used_requests, 1);
  const changed = JSON.parse(f.env.TRACKING_LIVE_AUTHORIZATION);
  changed.balance.id = 'different-plus-budget';
  f.env.TRACKING_LIVE_AUTHORIZATION = JSON.stringify(changed);
  await expectCode(
    () => reserveDirectRequest(f.env.DB, changed.balance, at.getTime()),
    'DIRECT_BUDGET_REVIEW_REQUIRED',
  );
  assert.equal(
    f.db.prepare('SELECT used_requests FROM tracking_direct_budget').get().used_requests,
    1,
  );
});

test('SQLite request reservation enforces configurable minute/month limits and alerts at 50/75/90 percent', (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  f.db.exec('UPDATE tracking_settings SET monthlyRequests=4,requestsPerMinute=2');
  const insert = f.db.prepare(
    "INSERT INTO tracking_provider_attempts(id,occurred_at,month,operation) VALUES(?,?,?,'query')",
  );
  insert.run('1', at.getTime(), '2026-12');
  insert.run('2', at.getTime(), '2026-12');
  assert.throws(() => insert.run('3', at.getTime(), '2026-12'), /TRACKING_MINUTE_REQUEST_LIMIT/);
  insert.run('3', at.getTime() + 60000, '2026-12');
  insert.run('4', at.getTime() + 60000, '2026-12');
  assert.throws(
    () => insert.run('5', at.getTime() + 120000, '2026-12'),
    /TRACKING_MONTHLY_REQUEST_LIMIT/,
  );
  assert.deepEqual(
    f.db
      .prepare(
        "SELECT threshold FROM tracking_alerts WHERE metric='monthly_requests' ORDER BY threshold",
      )
      .all()
      .map((r) => r.threshold),
    [50, 75, 90],
  );
});

test('atomic subscription admission obeys tenant/Shalom/global caps, monthly activation cap and retains pending slots', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  f.db.exec(
    'UPDATE tracking_settings SET globalActive=2,shalomActive=2,tenantProActive=2,tenantProShalomActive=1,tenantMonthlyActivations=2',
  );
  for (const [id, carrier] of [
    ['shalom1', 'shalom'],
    ['shalom2', 'shalom'],
    ['marvisur1', 'marvisur'],
  ]) {
    f.addShipment('one', id, carrier);
    await guide(f, id, f.p, carrier);
  }
  const get = (id) => f.db.prepare('SELECT * FROM shipment_tracking WHERE shipment_id=?').get(id);
  reserveSub(f, get('shalom1'), 's1', '1');
  assert.throws(() => reserveSub(f, get('shalom2'), 's2', '2'), /TRACKING_TENANT_SHALOM_LIMIT/);
  reserveSub(f, get('marvisur1'), 'm1', '3');
  assert.throws(() => reserveSub(f, get('one'), 'm2', '4'), /TRACKING_GLOBAL_ACTIVE_LIMIT/);
  f.db.exec("UPDATE tracking_subscriptions SET state='expired',reserved_slot=0");
  assert.throws(() => reserveSub(f, get('one'), 'm3', '5'), /TRACKING_MONTHLY_ACTIVATION_LIMIT/);
});

test('settings decrease is audited, increases require approved reference and immutable version; admin exposes no secrets', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  const initial = await readTrackingSettings(f.env);
  const lower = { ...initial.limits, globalActive: 20, shalomActive: 20 };
  const changed = await updateTrackingSettings(f.env, f.p, {
    version: initial.version,
    limits: lower,
  });
  assert.equal(changed.version, initial.version + 1);
  await expectCode(
    () => updateTrackingSettings(f.env, f.p, { version: initial.version, limits: lower }),
    'TRACKING_SETTINGS_CHANGED',
  );
  await expectCode(
    () => updateTrackingSettings(f.env, f.p, { version: changed.version, limits: initial.limits }),
    'TRACKING_PROVIDER_DISABLED',
  );
  const admin = await trackingAdminStatus(f.env, at);
  assert.equal(admin.config.limits.globalActive, 20);
  assert.equal(admin.budget.maxRequests, 0);
  assert.equal(admin.keyConfigured, false);
  assert.equal(
    f.db
      .prepare("SELECT count(*) AS n FROM audit_events WHERE action='tracking.settings_updated'")
      .get().n,
    1,
  );
});

test('existing client reuses official transport/headers and preserves certification metadata incl Olva', async () => {
  const calls = [];
  const client = new TrackingPeruClient('synthetic-key', async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json(
      calls.length === 1
        ? { carriers: [{ id: 'olva', requires_code: false, verified: { level: 'contract_only' } }] }
        : { id: 4821 },
    );
  });
  assert.equal((await client.carriers())[0].verified.level, 'contract_only');
  await client.tracking('shalom', 'A/01', 'SECRET');
  await client.subscribeTracking('shalom', 'A/01', 'SECRET');
  assert.equal(
    calls[1].url,
    'https://api.tracking-peru.com/v1/tracking?carrier=shalom&number=A%2F01&code=SECRET',
  );
  assert.equal(calls[2].options.method, 'POST');
  assert.equal(calls[2].options.headers['X-API-Key'], 'synthetic-key');
  assert.equal(calls[2].options.redirect, 'manual');
  assert.deepEqual(JSON.parse(calls[2].options.body), {
    carrier: 'shalom',
    number: 'A/01',
    code: 'SECRET',
  });
});

test('production migration equals local preparation and does not touch existing direct ledger or internal shipment statuses', () => {
  const sql = readFileSync(new URL('../migrations/0023_tracking.sql', import.meta.url), 'utf8');
  assert.equal(
    sql,
    readFileSync(new URL('../migrations-production/0023_tracking.sql', import.meta.url), 'utf8'),
  );
  assert.doesNotMatch(
    sql,
    /UPDATE\s+tracking_direct_budget|DELETE\s+FROM\s+tracking_direct|UPDATE\s+shipments\s+SET\s+status/i,
  );
});

test('stale snapshots backfill all canonical movements without regressing status, duplicating events or leaking raw fields', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  await apply(f, event());
  const movements = [
    {
      seq: 0,
      status: 'registered',
      occurred_at: '2026-12-04T11:00:00Z',
      description: 'PRIVATE ADDRESS',
    },
    {
      seq: 1,
      status: 'at_origin',
      occurred_at: '2026-12-04T11:30:00Z',
      location: { name: 'PRIVATE PERSON' },
    },
  ];
  await apply(
    f,
    event({
      id: 'backfill',
      occurred_at: '2026-12-04T11:31:00Z',
      data: { ...event().parsed.data, shipment: { status: 'at_origin', events: movements } },
    }),
  );
  await apply(
    f,
    event({
      id: 'same-movements-new-event',
      occurred_at: '2026-12-04T11:31:00Z',
      data: { ...event().parsed.data, shipment: { status: 'at_origin', events: movements } },
    }),
  );
  const current = await getShipmentTracking(f.env, f.p, 'one');
  assert.equal(current.tracking.status, 'in_transit');
  assert.deepEqual(
    current.history.items.map((e) => e.status),
    ['in_transit', 'at_origin', 'registered'],
  );
  assert.equal(JSON.stringify(current.history).includes('PRIVATE'), false);
});

test('manual provider refresh uses only saved guide and existing transport/quota; public reads never fetch', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await externalGuide(f);
  live(f.env);
  const calls = [];
  const provider = async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json({
      shipment: {
        carrier: 'marvisur',
        tracking_number: 'V999-0000001',
        status: 'at_destination',
        terminal: false,
        delivered: false,
        fetched_at: at.toISOString(),
        events: [
          {
            seq: 0,
            status: 'registered',
            occurred_at: '2026-12-04T11:00:00Z',
            description: 'PRIVATE RAW',
          },
          { seq: 1, status: 'at_destination', occurred_at: '2026-12-04T12:00:00Z' },
        ],
      },
    });
  };
  const result = await refreshTracking(f.env, f.p, 'one', undefined, provider, at);
  assert.equal(result.tracking.status, 'at_destination');
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /number=V999-0000001/);
  assert.equal(result.history.items.length, 2);
  assert.equal(
    f.db
      .prepare(
        "SELECT count(*) AS n FROM tracking_provider_attempts WHERE operation='query' AND outcome='success'",
      )
      .get().n,
    1,
  );
  const link = await issueTrackingLink(f.env, f.p, 'one', at);
  await publicTracking(f.env, link.token, undefined, at);
  assert.equal(calls.length, 1);
  const countBefore = f.db.prepare('SELECT count(*) AS n FROM tracking_provider_attempts').get().n;
  await expectCode(
    () => refreshTracking(f.env, f.other, 'one', undefined, provider, at),
    'TRACKING_NOT_FOUND',
  );
  assert.equal(
    f.db.prepare('SELECT count(*) AS n FROM tracking_provider_attempts').get().n,
    countBefore,
  );
});

test('automatic activation uses documented POST, associates provider subscription and retains uncertain failures', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await externalGuide(f);
  live(f.env);
  let calls = 0;
  const result = await activateAutomaticTracking(
    f.env,
    f.p,
    'one',
    undefined,
    async (url, options) => {
      calls++;
      assert.equal(String(url), 'https://api.tracking-peru.com/v1/tracking/subscriptions');
      assert.deepEqual(JSON.parse(options.body), { carrier: 'marvisur', number: 'V999-0000001' });
      return Response.json({ id: 4821 });
    },
    at,
  );
  assert.equal(calls, 1);
  assert.equal(result.tracking.automatic.state, 'active');
  assert.equal(
    f.db.prepare('SELECT provider_subscription_id FROM tracking_subscriptions').get()
      .provider_subscription_id,
    '4821',
  );
  await expectCode(
    () =>
      activateAutomaticTracking(
        f.env,
        f.p,
        'one',
        undefined,
        async () => {
          calls++;
          throw Error();
        },
        at,
      ),
    'TRACKING_ALREADY_RESERVED',
  );
  assert.equal(calls, 1);
  await externalGuide(f, 'two', f.other);
  await expectCode(
    () =>
      activateAutomaticTracking(
        f.env,
        f.other,
        'two',
        undefined,
        async () => {
          throw Error('PRIVATE NETWORK DETAILS');
        },
        at,
      ),
    'TRACKING_ACTIVATION_RECONCILIATION_REQUIRED',
  );
  const pending = f.db
    .prepare("SELECT state,reserved_slot FROM tracking_subscriptions WHERE tenant_id='two'")
    .get();
  assert.equal(pending.state, 'failed_pending');
  assert.equal(pending.reserved_slot, 1);
});

test('retention report is bounded, defaults to90 days and never deletes histories or webhook dedup receipts', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  await setManualTracking(f.env, f.p, 'one', { status: 'registered' }, at);
  f.env.TRACKING_HISTORY_RETENTION_DAYS = '30';
  const report = await trackingRetentionReport(f.env, new Date(at.getTime() + 31 * 86400000));
  assert.equal(report.historyCandidates, 1);
  assert.equal(report.deletionEnabled, false);
  assert.equal(report.mode, 'dry-run');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1);
  f.env.TRACKING_HISTORY_RETENTION_DAYS = '1';
  assert.equal((await trackingRetentionReport(f.env, at)).days, 90);
});

test('signed terminal proof releases its subscription even when a newer GET already made the snapshot terminal', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await externalGuide(f);
  live(f.env);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  const fetched = new Date('2026-12-04T12:05:00Z');
  await refreshTracking(
    f.env,
    f.p,
    'one',
    undefined,
    async () =>
      Response.json({
        shipment: {
          carrier: 'marvisur',
          tracking_number: 'V999-0000001',
          status: 'delivered',
          terminal: true,
          delivered: true,
          fetched_at: fetched.toISOString(),
          events: [],
        },
      }),
    fetched,
  );
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    1,
    'GET alone does not release a remote subscription',
  );
  await apply(
    f,
    event({
      id: 'terminal-proof-after-get',
      event: 'tracking.delivered',
      occurred_at: '2026-12-04T12:03:00Z',
      data: {
        ...event().parsed.data,
        tracking_number: 'V999-0000001',
        delivered: true,
        terminal: true,
        shipment: { status: 'delivered', carrier: 'marvisur', tracking_number: 'V999-0000001' },
      },
    }),
  );
  assert.equal(
    f.db.prepare('SELECT reserved_slot FROM tracking_subscriptions').get().reserved_slot,
    0,
  );
  const current = (await getShipmentTracking(f.env, f.p, 'one')).tracking;
  assert.equal(current.status, 'delivered');
  assert.equal(current.updatedAt, fetched.toISOString());
});

test('unsigned event-id header cannot change the signed body id or bypass replay deduplication', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  const e = event();
  await apply(f, e);
  await expectCode(
    () => applyTrackingWebhook(f.env, 'unsigned-replay-id', e.type, e.raw, e.parsed, at),
    'TRACKING_WEBHOOK_MISMATCH',
  );
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_webhook_events').get().n, 1);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1);
  assert.equal(
    webhookSchema.safeParse({
      event: e.type,
      occurred_at: e.parsed.occurred_at,
      data: e.parsed.data,
    }).success,
    false,
  );
});

test('public automatic availability reflects bound subscription and flags without exposing private identifiers', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  const link = await issueTrackingLink(f.env, f.p, 'one', at);
  const read = () => publicTracking(f.env, link.token, undefined, at);
  assert.equal((await read()).automaticUpdatesAvailable, false);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  assert.equal((await read()).automaticUpdatesAvailable, false);
  live(f.env);
  assert.equal((await read()).automaticUpdatesAvailable, true);
  await expectCode(
    () =>
      disableAutomaticTracking(
        f.env,
        f.p,
        'one',
        at,
        async () => new Response(null, { status: 503 }),
      ),
    'TRACKING_CANCELLATION_RECONCILIATION_REQUIRED',
  );
  assert.equal((await read()).automaticUpdatesAvailable, false);
  f.db.exec("UPDATE tracking_subscriptions SET state='active'");
  await apply(f, event({ id: 'availability-expired', event: 'tracking.expired' }));
  const expired = await read();
  assert.equal(expired.automaticUpdatesAvailable, false);
  assert.equal(JSON.stringify(expired).includes('4821'), false);
  assert.equal(JSON.stringify(expired).includes('GUIDE-one'), false);
});

test('1000 movements fit webhook body bounds and use constant-size atomic D1 batches for webhook and refresh', async (t) => {
  const movements = Array.from({ length: 1000 }, (_, seq) => ({
    seq,
    status: 'in_transit',
    occurred_at: new Date(at.getTime() - 3600000 + seq * 1000).toISOString(),
  }));
  const snapshot = {
    carrier: 'marvisur',
    tracking_number: 'GUIDE-one',
    status: 'in_transit',
    terminal: false,
    delivered: false,
    fetched_at: at.toISOString(),
    events: movements,
  };
  const f = fixture();
  t.after(() => f.db.close());
  await guide(f);
  reserveSub(f, f.db.prepare('SELECT * FROM shipment_tracking').get());
  const batchSizes = [],
    originalBatch = f.env.DB.batch.bind(f.env.DB);
  f.env.DB.batch = (statements) => {
    batchSizes.push(statements.length);
    return originalBatch(statements);
  };
  const large = event({ id: 'bulk-1000', data: { ...event().parsed.data, shipment: snapshot } });
  assert.ok(large.raw.byteLength <= 131072);
  await apply(f, large);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1001);
  assert.deepEqual(batchSizes, [4]);
  await apply(f, large);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n, 1001);
  assert.deepEqual(batchSizes, [4, 4]);

  const refreshFixture = fixture();
  t.after(() => refreshFixture.db.close());
  await externalGuide(refreshFixture);
  live(refreshFixture.env);
  const refreshSizes = [],
    refreshBatch = refreshFixture.env.DB.batch.bind(refreshFixture.env.DB);
  refreshFixture.env.DB.batch = (statements) => {
    refreshSizes.push(statements.length);
    return refreshBatch(statements);
  };
  const responseBody = JSON.stringify({
    shipment: { ...snapshot, tracking_number: 'V999-0000001' },
  });
  assert.ok(new TextEncoder().encode(responseBody).byteLength <= 131072);
  await refreshTracking(
    refreshFixture.env,
    refreshFixture.p,
    'one',
    undefined,
    async () => new Response(responseBody, { headers: { 'Content-Type': 'application/json' } }),
    at,
  );
  assert.equal(
    refreshFixture.db.prepare('SELECT count(*) AS n FROM tracking_history').get().n,
    1001,
  );
  // The separate direct-budget reservation uses two statements; timeline persistence always uses three.
  assert.deepEqual(refreshSizes, [2, 3]);
});

test('documented Marvisur format rejects invalid external guides before HTTP, quota or subscription reservation', async (t) => {
  const f = fixture();
  t.after(() => f.db.close());
  live(f.env);
  let calls = 0;
  const request = async () => {
    calls++;
    return Response.json({ id: 4821 });
  };
  for (const trackingNumber of [
    'GUIDE-one',
    'V000-0000001',
    'V12-1234567',
    'V123-',
    'v123-1234567',
    'V123-12345678',
  ]) {
    const captured = await saveTrackingGuide(
      f.env,
      f.p,
      'one',
      { carrierId: 'marvisur', trackingNumber },
      at,
    );
    assert.equal(
      captured.tracking.trackingNumber,
      trackingNumber,
      'historical guide capture remains flexible',
    );
    await expectCode(
      () => refreshTracking(f.env, f.p, 'one', undefined, request, at),
      'TRACKING_INVALID_PROVIDER_GUIDE',
    );
    await expectCode(
      () => activateAutomaticTracking(f.env, f.p, 'one', undefined, request, at),
      'TRACKING_INVALID_PROVIDER_GUIDE',
    );
  }
  assert.equal(calls, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_provider_attempts').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_direct_attempts').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_direct_budget').get().n, 0);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_subscriptions').get().n, 0);
});
