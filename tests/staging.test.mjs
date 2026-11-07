import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  inspectStagingConfig,
  verifyStagingDatabase,
  checkRemoteStaging,
  STAGING_ACCOUNT_ID,
} from '../scripts/lib/staging.mjs';
const baseline = () =>
  JSON.parse(readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'));
const id = '22222222-3333-4444-5555-666666666666';
function ready() {
  const config = baseline();
  config.d1_databases[0].database_id = id;
  return config;
}

test('staging fija cuenta y gate privado, sin previews, rutas personalizadas ni cron', () => {
  const config = baseline();
  const status = inspectStagingConfig(config);
  assert.equal(config.account_id, STAGING_ACCOUNT_ID);
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, []);
  assert.deepEqual(config.triggers.crons, []);
  assert.deepEqual(status.unsafe, []);
  assert.equal(config.r2_buckets, undefined);
  assert.equal(config.vars.STAGING_FILES_MODE, 'd1');
});
test('staging rechaza otra cuenta, recursos ajenos y exposición pública accidental', () => {
  const changes = [
    (c) => (c.account_id = 'another-account'),
    (c) => (c.name = 'other-project'),
    (c) => (c.d1_databases[0].database_name = 'other-project'),
    (c) => (c.r2_buckets = [{ binding: 'FILES', bucket_name: 'other-project' }]),
    (c) => (c.assets.run_worker_first = ['/api/*']),
    (c) => (c.vars.STAGING_HTTP_GATE = undefined),
    (c) => (c.workers_dev = undefined),
    (c) => (c.preview_urls = true),
    (c) => (c.routes = ['example.test/*']),
    (c) => (c.triggers.crons = ['0 * * * *']),
    (c) => (c.vars.RETENTION_MODE = 'delete'),
    (c) => (c.vars.STAGING_RESTRICTED = 'false'),
  ];
  for (const change of changes) {
    const config = baseline();
    change(config);
    assert.ok(inspectStagingConfig(config).unsafe.length > 0);
  }
  assert.ok(
    inspectStagingConfig(baseline(), { CLOUDFLARE_ACCOUNT_ID: 'other-account' }).unsafe.length > 0,
  );
});
test('UUID D1 ajeno se rechaza antes de consultar secretos o ejecutar SQL', async () => {
  const config = ready();
  const calls = [];
  const inventory = [
    { uuid: id, name: 'unrelated-project' },
    { uuid: '77777777-8888-9999-aaaa-bbbbbbbbbbbb', name: 'rutanova-staging-db' },
  ];
  assert.equal(verifyStagingDatabase(config, inventory), false);
  const result = await checkRemoteStaging(config, async (args) => {
    calls.push(args);
    return { status: 0, stdout: JSON.stringify(inventory) };
  });
  assert.equal(result.databaseVerified, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], 'list');
});
test('fallo del Worker o falta de secretos detienen el preflight antes de SQL', async () => {
  for (const secretResult of [
    { status: 1, stdout: '' },
    { status: 0, stdout: '[]' },
  ]) {
    const calls = [];
    const result = await checkRemoteStaging(ready(), async (args) => {
      calls.push(args);
      return calls.length === 1
        ? { status: 0, stdout: JSON.stringify([{ uuid: id, name: 'rutanova-staging-db' }]) }
        : secretResult;
    });
    assert.equal(result.databaseVerified, true);
    assert.ok(result.pending.length > 0);
    assert.equal(calls.length, 2);
    assert.ok(!calls.some((args) => args.includes('execute')));
  }
});
test('SQL del preflight solo se dirige a D1 staging tras verificar inventario y secretos', async () => {
  const calls = [];
  const names = [
    'STAGING_ALLOWED_EMAIL',
    'STAGING_HTTP_PASSWORD',
    'BETTER_AUTH_SECRET',
    'TRACKING_PERU_API_KEY',
    'TURNSTILE_SITE_KEY',
    'TURNSTILE_SECRET_KEY',
    'EMAIL_API_URL',
    'EMAIL_API_TOKEN',
    'EMAIL_FROM',
  ].map((name) => ({ name }));
  const result = await checkRemoteStaging(ready(), async (args) => {
    calls.push(args);
    return {
      status: 0,
      stdout: JSON.stringify(
        calls.length === 1
          ? [{ uuid: id, name: 'rutanova-staging-db' }]
          : calls.length === 2
            ? names
            : [
                {
                  results: [
                    { carrier_id: 'shalom', n: 2 },
                    { carrier_id: 'marvisur', n: 2 },
                  ],
                },
              ],
      ),
    };
  });
  assert.equal(result.databaseVerified, true);
  assert.deepEqual(result.pending, []);
  assert.equal(calls[2][2], 'rutanova-staging-db');
  assert.ok(calls[2].includes('--remote'));
  assert.match(calls[2].at(-1), /^SELECT /);
  assert.doesNotMatch(calls[2].at(-1), /UPDATE|DELETE|DROP|INSERT/);
});

test('configuración pública de staging rechaza valores de secretos backend en vars', () => {
  for (const name of [
    'BETTER_AUTH_SECRET',
    'TURNSTILE_SECRET_KEY',
    'EMAIL_API_TOKEN',
    'TRACKING_PERU_API_KEY',
  ]) {
    const config = baseline();
    config.vars[name] = 'synthetic-private-value';
    assert.ok(inspectStagingConfig(config).unsafe.some((item) => item.includes(name)));
  }
  const config = baseline();
  config.vars.TURNSTILE_SITE_KEY = 'synthetic-public-site-key';
  assert.deepEqual(inspectStagingConfig(config).unsafe, []);
});

test('preflight impide autorización directa pública y modo sintético en staging', () => {
  const c = baseline();
  c.vars.TRACKING_DIRECT_AUTHORIZATION = 'synthetic-test-policy';
  assert.ok(
    inspectStagingConfig(c).unsafe.some((s) => s.includes('TRACKING_DIRECT_AUTHORIZATION')),
  );
  delete c.vars.TRACKING_DIRECT_AUTHORIZATION;
  c.vars.TRACKING_DIRECT_MODE = 'synthetic';
  assert.ok(inspectStagingConfig(c).unsafe.some((s) => s.includes('sintético')));
});
