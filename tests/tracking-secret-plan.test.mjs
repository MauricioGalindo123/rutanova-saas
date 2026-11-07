import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareTrackingSecret } from '../scripts/lib/tracking-secret-plan.mjs';
const config = () =>
  JSON.parse(readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'));
const vars = {
  TRACKING_PERU_API_KEY: 'synthetic-secret-not-a-real-api-key',
  LOGISTICS_CATALOG_CACHE_APPROVED: 'false',
};
const git = { ignored: true, untracked: true };
test('preparación del secreto solo genera comando de versión sin despliegue ni valor privado', () => {
  const plan = prepareTrackingSecret(config(), vars, git);
  assert.equal(plan.worker, 'rutanova-staging');
  assert.equal(plan.requiresUserAuthorization, true);
  assert.equal(plan.deploy, false);
  assert.equal(plan.sync, false);
  assert.equal(plan.remoteOperationExecuted, false);
  assert.deepEqual(plan.command.slice(3, 6), ['versions', 'secret', 'put']);
  assert.ok(!JSON.stringify(plan).includes(vars.TRACKING_PERU_API_KEY));
});
test('preparación rechaza otra cuenta, Worker, D1 o entorno sin protección', () => {
  for (const mutate of [
    (c) => (c.name = 'mm-barber'),
    (c) => (c.account_id = 'other-account'),
    (c) => (c.d1_databases[0].database_id = '22222222-3333-4444-5555-666666666666'),
    (c) => (c.vars.STAGING_HTTP_GATE = 'false'),
    (c) => (c.r2_buckets = [{ binding: 'FILES', bucket_name: 'not-allowed' }]),
  ]) {
    const c = config();
    mutate(c);
    assert.throws(() => prepareTrackingSecret(c, vars, git), /TARGET_REJECTED/);
  }
});
test('preparación rechaza Git inseguro, clave ausente, alias VITE o sincronización activa', () => {
  assert.throws(
    () => prepareTrackingSecret(config(), vars, { ignored: false, untracked: true }),
    /PRIVATE_FILE_UNSAFE/,
  );
  assert.throws(
    () => prepareTrackingSecret(config(), vars, { ignored: true, untracked: false }),
    /PRIVATE_FILE_UNSAFE/,
  );
  assert.throws(() => prepareTrackingSecret(config(), {}, git), /MISSING/);
  assert.throws(
    () => prepareTrackingSecret(config(), { ...vars, VITE_LEAK: vars.TRACKING_PERU_API_KEY }, git),
    /PUBLIC_ALIAS/,
  );
  assert.throws(
    () =>
      prepareTrackingSecret(config(), { ...vars, LOGISTICS_CATALOG_CACHE_APPROVED: 'true' }, git),
    /SYNC_MUST_REMAIN_DISABLED/,
  );
  const c = config();
  c.vars.LOGISTICS_LICENSE_REFERENCE = 'Synthetic permission';
  assert.throws(() => prepareTrackingSecret(c, vars, git), /SYNC_MUST_REMAIN_DISABLED/);
});
