import test from 'node:test';
import assert from 'node:assert/strict';
import { trackingProductionReady } from '../server/tracking-production.ts';
test('production provider remains closed without exact plan/contract/balance approval; old off defaults unchanged', () => {
  assert.equal(trackingProductionReady({}), true);
  for (const input of [
    { TRACKING_PERU_API_KEY: 'synthetic-only-key' },
    { TRACKING_PROVIDER_ENABLED: 'true' },
    { TRACKING_AUTOMATIC_ENABLED: 'true' },
    { LOGISTICS_CATALOG_CACHE_APPROVED: 'true' },
    { TRACKING_CATALOG_SYNC_ENABLED: 'true' },
  ])
    assert.equal(trackingProductionReady(input), false);
  const now = new Date().toISOString(),
    balance = {
      id: 'synthetic-budget',
      remaining: 20,
      checkedAt: now,
      reference: 'SYNTHETIC BALANCE ONLY',
    };
  const env = {
    ENVIRONMENT: 'production',
    TRACKING_PERU_API_KEY: 'synthetic-only-key',
    TRACKING_PROVIDER_ENABLED: 'true',
    TRACKING_LIVE_AUTHORIZATION: JSON.stringify({
      approved: true,
      contractVerified: true,
      planVerified: true,
      lifecycleApproved: true,
      plan: 'plus',
      reference: 'SYNTHETIC APPROVAL ONLY',
      balance,
    }),
  };
  assert.equal(trackingProductionReady(env), true);
  assert.equal(trackingProductionReady({ ...env, TRACKING_AUTOMATIC_ENABLED: 'true' }), false);
  assert.equal(
    trackingProductionReady({
      ...env,
      TRACKING_AUTOMATIC_ENABLED: 'true',
      TRACKING_WEBHOOKS_ENABLED: 'true',
      TRACKING_WEBHOOK_SECRET: 'synthetic-secret-only',
    }),
    true,
  );
  assert.equal(
    trackingProductionReady({ ...env, LOGISTICS_CATALOG_CACHE_APPROVED: 'true' }),
    false,
  );
  assert.equal(trackingProductionReady({ ...env, TRACKING_LIVE_AUTHORIZATION: '{}' }), false);
});
