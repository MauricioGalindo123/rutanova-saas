import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectDemoReleaseConfig } from '../scripts/demo-release-check.mjs';
const config = () =>
  JSON.parse(readFileSync(new URL('../wrangler.demo.release.json', import.meta.url), 'utf8'));
test('release demo usa exclusivamente cuenta y D1 nuevas sin habilitar la configuración de preparación', () => {
  assert.deepEqual(inspectDemoReleaseConfig(config()), { safe: true, errors: [] });
  const preparation = JSON.parse(
    readFileSync(new URL('../wrangler.demo.json', import.meta.url), 'utf8'),
  );
  assert.equal(preparation.workers_dev, false);
  assert.equal(preparation.vars.DEMO_ENABLED, 'false');
  assert.equal(preparation.vars.DEMO_ORIGIN, '');
});
test('release rechaza cuenta antigua, D1 staging, bindings privados, secretos públicos, cron y assets sin gate', () => {
  const mutations = [
    (c) => (c.account_id = '55dfd9d16af8272ce9a973331b648c83'),
    (c) => (c.main = 'server/index.ts'),
    (c) => (c.d1_databases[0].database_id = '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1'),
    (c) => (c.d1_databases[0].binding = 'DB'),
    (c) => (c.vars.BETTER_AUTH_SECRET = 'synthetic-only'),
    (c) => (c.vars.DEMO_ORIGIN = 'https://rutanova-staging.tiendamm.workers.dev'),
    (c) => (c.r2_buckets = [{ binding: 'FILES' }]),
    (c) => (c.services = [{ binding: 'PRIVATE' }]),
    (c) => (c.triggers.crons = ['* * * * *']),
    (c) => (c.assets.run_worker_first = false),
    (c) => (c.assets.not_found_handling = 'single-page-application'),
    (c) => (c.preview_urls = true),
    (c) => (c.observability.enabled = true),
  ];
  for (const mutate of mutations) {
    const c = config();
    mutate(c);
    assert.equal(inspectDemoReleaseConfig(c).safe, false);
  }
});
