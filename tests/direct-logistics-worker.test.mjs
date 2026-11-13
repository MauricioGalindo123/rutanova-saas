import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { availability } from '../shared/fulfillment.ts';
const root = resolve(import.meta.dirname, '..'),
  origin = 'http://127.0.0.1:8794',
  folder = join(root, '.test-state', 'direct-' + randomUUID()),
  state = mkdtempSync(join(tmpdir(), 'rutanova-direct-')),
  cli = join(root, 'node_modules/wrangler/bin/wrangler.js');
mkdirSync(folder, { recursive: true });
const config = join(folder, 'wrangler.json'),
  password = 'Synthetic_direct_password_2026!';
writeFileSync(
  config,
  JSON.stringify({
    name: 'rutanova-direct-worker-test',
    main: join(root, 'server/index.ts'),
    compatibility_date: '2026-10-28',
    compatibility_flags: ['nodejs_compat'],
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'direct-test-db',
        database_id: '00000000-0000-0000-0000-000000000094',
        migrations_dir: join(root, 'migrations'),
      },
    ],
    vars: {
      ENVIRONMENT: 'development',
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
      TRACKING_DIRECT_MODE: 'synthetic',
      TRACKING_PERU_API_KEY: 'synthetic-key-must-never-be-used',
      TRACKING_DIRECT_AUTHORIZATION: JSON.stringify({
        balance: {
          id: 'synthetic-worker-50',
          remaining: 50,
          checkedAt: new Date().toISOString(),
          reference: 'Synthetic local worker balance fixture only',
        },
      }),
    },
  }),
);
const env = {
  ...process.env,
  CI: 'true',
  WRANGLER_SEND_METRICS: 'false',
  NODE_USE_SYSTEM_CA: '1',
  CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  NO_COLOR: '1',
};
let child,
  output = '',
  a,
  b;
function wrangler(args) {
  const r = spawnSync(
    process.execPath,
    ['--use-system-ca', cli, ...args, '--config', config, '--persist-to', state],
    { cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: 120000 },
  );
  if (r.status !== 0) {
    writeFileSync(join(folder, 'cli-failure.txt'), r.stdout + '\n' + r.stderr);
    throw Error('DIRECT_LOCAL_CLI_FAILED');
  }
  return r.stdout;
}
const sql = (s) => wrangler(['d1', 'execute', 'direct-test-db', '--local', '--command', s]);
const quote = (s) => "'" + String(s).replaceAll("'", "''") + "'";
async function api(path, { method = 'GET', data, cookie = '', ip = '198.18.0.1', key } = {}) {
  const r = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      'CF-Connecting-IP': ip,
      ...(data ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    redirect: 'manual',
  });
  const text = await r.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return {
    status: r.status,
    body,
    cookie: r.headers
      .getSetCookie()
      .map((s) => s.split(';')[0])
      .join('; '),
  };
}
function good(r, status = 200) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
}
async function register(suffix) {
  const email = 'direct-' + suffix + '@example.test';
  good(
    await api('/api/register', {
      method: 'POST',
      data: {
        name: 'Responsable sintético',
        email,
        password,
        businessName: 'Directo negocio ' + suffix,
        phone: '999111222',
        termsAccepted: true,
      },
    }),
    201,
  );
  const messages = good(await api('/api/dev/mail')).messages;
  const u = new URL(messages.find((m) => m.recipient === email).url);
  const verified = await api(u.pathname + u.search);
  assert.ok([200, 302, 303].includes(verified.status));
  const login = await api('/api/auth/sign-in/email', { method: 'POST', data: { email, password } });
  good(login);
  return { ...good(await api('/api/me', { cookie: login.cookie })), cookie: login.cookie, email };
}
async function page(owner, carrier, ip) {
  return good(
    await api(
      '/api/public/' + owner.tenant.slug + '/agencies?carrierId=' + carrier + '&page=1&pageSize=20',
      { ip },
    ),
  );
}
async function form(owner, ip) {
  return good(await api('/api/public/' + owner.tenant.slug, { ip }));
}
function date(schedule) {
  for (let i = 1; i < 20; i++) {
    const d = new Date(Date.now() - 18000000);
    d.setUTCDate(d.getUTCDate() + i);
    const value = d.toISOString().slice(0, 10);
    if (availability(schedule, value).available) return value;
  }
  throw Error('NO_SYNTHETIC_TEST_DATE');
}
async function attempt(owner, agency, ip, key = randomUUID(), extra = {}) {
  const f = await form(owner, ip);
  await delay(1100);
  const payload = {
    recipientName: 'Comprador sintético directo',
    phone: '999222333',
    documentType: 'DNI',
    documentNumber: '12345678',
    deliveryMethod: 'agency',
    scheduledDate: date(f.tenant.fulfillment.dispatchSchedule),
    carrierId: agency.carrierId,
    agencyId: agency.id,
    department: agency.department,
    province: agency.province,
    district: agency.district,
    agencySelectionToken: agency.selectionToken,
    notes: 'Ensayo local sin API real',
    privacyAccepted: true,
    website: '',
    formToken: f.submissionProtection.formToken,
    ...extra,
  };
  return {
    result: await api('/api/public/' + owner.tenant.slug + '/shipments', {
      method: 'POST',
      data: payload,
      ip,
      key,
    }),
    payload,
    key,
  };
}
const status = async () => good(await api('/api/admin/logistics/direct', { cookie: a.cookie }));
const stored = async () =>
  good(await api('/api/admin/agencies?q=DEMO%20Agencia%20local', { cookie: a.cookie }));
before(
  async () => {
    wrangler(['d1', 'migrations', 'apply', 'direct-test-db', '--local']);
    child = spawn(
      process.execPath,
      [
        '--use-system-ca',
        cli,
        'dev',
        '--config',
        config,
        '--persist-to',
        state,
        '--ip',
        '127.0.0.1',
        '--port',
        '8794',
      ],
      { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (c) => (output = (output + c.toString()).slice(-20000)));
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(origin + '/api/health')).ok) {
          ready = true;
          break;
        }
      } catch {}
      if (child.exitCode !== null) break;
      await delay(300);
    }
    assert.ok(ready, 'El Worker local debe iniciar.');
    a = await register('a');
    b = await register('b');
    sql("UPDATE user SET role='superadmin' WHERE email=" + quote(a.email));
  },
  { timeout: 180000 },
);
after(() => {
  writeFileSync(join(folder, 'worker-output.txt'), output);
  if (child && child.exitCode === null) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    else child.kill('SIGTERM');
  }
  child?.stdout.destroy();
  child?.stderr.destroy();
});
test('Worker directo sintético: selección Shalom/Marvisur, solo fila elegida, idempotencia y snapshot histórico', async () => {
  good(await api('/api/admin/logistics/direct'), 401);
  good(await api('/api/admin/logistics/direct', { cookie: b.cookie }), 403);
  assert.equal((await form(a, '198.18.0.1')).logisticsMode, 'direct-synthetic');
  assert.equal((await stored()).total, 0);
  const sh = await page(a, 'shalom', '198.18.0.1'),
    mar = await page(a, 'marvisur', '198.18.0.2');
  assert.equal(sh.total, 3);
  assert.equal(sh.agencies.length, 1);
  assert.equal(sh.catalog.excludedOnPage, 2);
  assert.equal(mar.agencies.length, 2);
  assert.equal((await stored()).total, 0);
  const submitted = await attempt(a, sh.agencies[0], '198.18.0.1');
  const first = good(submitted.result, 201).shipment;
  assert.equal(first.agencyId, sh.agencies[0].id);
  assert.equal(first.district, '');
  assert.equal((await stored()).total, 1);
  const renewed = await page(a, 'shalom', '198.18.0.1');
  const beforeRetry = (await status()).budget.usedRequests;
  const retry = await api('/api/public/' + a.tenant.slug + '/shipments', {
    method: 'POST',
    data: { ...submitted.payload, agencySelectionToken: renewed.agencies[0].selectionToken },
    ip: '198.18.0.1',
    key: submitted.key,
  });
  assert.equal(good(retry).shipment.id, first.id);
  assert.equal((await status()).budget.usedRequests, beforeRetry);
  const m = await attempt(a, mar.agencies[0], '198.18.0.2');
  good(m.result, 201);
  assert.equal((await stored()).total, 2);
  good(await api('/api/shipments/' + first.id, { cookie: b.cookie }), 404);
  sql(
    "UPDATE agencies SET name='DEMO cambio posterior',address='Dirección ficticia nueva' WHERE id=" +
      quote(first.agencyId),
  );
  const historical = good(await api('/api/shipments/' + first.id, { cookie: a.cookie })).shipment;
  assert.equal(historical.agencyName, sh.agencies[0].name);
  assert.equal(historical.agencyAddress, sh.agencies[0].address);
  // Synthetic policy cannot authorize reuse of a row flagged as real, even through private PATCH.
  sql('UPDATE agencies SET is_demo=0 WHERE id=' + quote(first.agencyId));
  good(
    await api('/api/shipments/' + first.id, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { scheduledDate: first.scheduledDate },
    }),
    422,
  );
  good(
    await api('/api/shipments/' + first.id, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { notes: 'Actualización sintética de notas conservada' },
    }),
  );
  sql('UPDATE agencies SET is_demo=1 WHERE id=' + quote(first.agencyId));
  const privateStatus = await status();
  assert.equal(privateStatus.configuredMaximum, 50);
  assert.equal(privateStatus.persistentCatalogSyncEnabled, false);
  assert.ok(!JSON.stringify(privateStatus).includes('synthetic-key-must-never-be-used'));
});
test('Worker rechaza selección de otro negocio/IP y transportista sin crear pedidos ni agotar HTTP', async () => {
  const sh = await page(a, 'shalom', '198.18.0.3');
  const before = (await status()).budget.usedRequests;
  const foreign = await attempt(b, sh.agencies[0], '198.18.0.3');
  good(foreign.result, 422);
  const wrongIp = await attempt(a, sh.agencies[0], '198.18.0.4');
  good(wrongIp.result, 422);
  const changed = await attempt(a, sh.agencies[0], '198.18.0.3', randomUUID(), {
    carrierId: 'marvisur',
  });
  good(changed.result, 422);
  assert.equal((await status()).budget.usedRequests, before);
});
