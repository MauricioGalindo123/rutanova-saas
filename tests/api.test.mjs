import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

// Integration tests execute the actual Worker, Better Auth, D1 SQLite and R2 bindings.
// They never connect to a remote database or reuse the developer's local D1 data.
const root = resolve(import.meta.dirname, '..');
const cli = join(root, 'node_modules/wrangler/bin/wrangler.js');
const origin = 'http://127.0.0.1:8791';
const state = mkdtempSync(join(tmpdir(), 'rutanova-tests-'));
const configDir = join(root, '.test-state', randomUUID());
mkdirSync(configDir, { recursive: true });
const config = join(configDir, 'wrangler.json');
writeFileSync(
  config,
  JSON.stringify({
    name: 'rutanova-integration-tests',
    main: join(root, 'server/index.ts'),
    compatibility_date: '2026-10-28',
    compatibility_flags: ['nodejs_compat'],
    d1_databases: [
      {
        binding: 'DB',
        database_name: 'rutanova-test-db',
        database_id: '00000000-0000-0000-0000-000000000001',
        migrations_dir: join(root, 'migrations'),
      },
    ],
    r2_buckets: [{ binding: 'FILES', bucket_name: 'rutanova-test-files' }],
    vars: {
      ENVIRONMENT: 'development',
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
    },
  }),
);
const childEnv = {
  ...process.env,
  NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || '1',
  WRANGLER_SEND_METRICS: 'false',
  CI: 'true',
  NO_COLOR: '1',
};
let worker,
  output = '',
  a,
  b,
  shipmentA,
  shipmentB;
const password = 'RutaNova_Pruebas_2026!';
function wrangler(args) {
  const result = spawnSync(
    process.execPath,
    [cli, ...args, '--config', config, '--persist-to', state],
    { cwd: root, env: childEnv, encoding: 'utf8', timeout: 120000 },
  );
  assert.equal(result.status, 0, `Wrangler falló: ${result.stdout}\n${result.stderr}`);
  return result.stdout;
}
function sql(statement) {
  return wrangler(['d1', 'execute', 'rutanova-test-db', '--local', '--command', statement]);
}
async function api(path, { method = 'GET', data, cookie, headers = {}, raw } = {}) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      Origin: origin,
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: raw ?? (data !== undefined ? JSON.stringify(data) : undefined),
    redirect: 'manual',
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  const cookies = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  return { status: response.status, body, headers: response.headers, cookie: cookies };
}
function good(result, status = 200) {
  assert.equal(result.status, status, JSON.stringify(result.body));
  return result;
}
function invalid(result) {
  assert.ok([400, 422].includes(result.status), JSON.stringify(result));
}
async function register(email, businessName) {
  const result = good(
    await api('/api/register', {
      method: 'POST',
      data: {
        name: 'Responsable de prueba',
        email,
        password,
        businessName,
        phone: '999111222',
        termsAccepted: true,
      },
    }),
    201,
  );
  assert.ok(result.cookie, 'El registro debe crear una sesión.');
  assert.match(result.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(result.headers.get('set-cookie'), /SameSite=Lax/i);
  const me = good(await api('/api/me', { cookie: result.cookie })).body;
  return { ...me, cookie: result.cookie };
}
const payload = (name = 'Destinatario de prueba') => ({
  recipientName: name,
  phone: '999222333',
  department: 'DEMO — departamento',
  province: 'DEMO — provincia',
  district: 'DEMO — distrito',
  carrierId: 'shalom',
  agencyId: 'demo-shalom',
  notes: 'Registro sintético para prueba automatizada',
  privacyAccepted: true,
  website: '',
});
const submit = (owner, data = payload(), key = randomUUID()) =>
  api(`/api/public/${owner.tenant.slug}/shipments`, {
    method: 'POST',
    data,
    headers: { 'Idempotency-Key': key },
  });

before(
  async () => {
    wrangler(['d1', 'migrations', 'apply', 'rutanova-test-db', '--local']);
    worker = spawn(
      process.execPath,
      [
        cli,
        'dev',
        '--config',
        config,
        '--persist-to',
        state,
        '--ip',
        '127.0.0.1',
        '--port',
        '8791',
      ],
      { cwd: root, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    for (const stream of [worker.stdout, worker.stderr])
      stream.on('data', (chunk) => {
        output = (output + chunk.toString()).slice(-12000);
      });
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        if ((await fetch(origin + '/api/health')).ok) return;
      } catch {}
      if (worker.exitCode !== null) throw new Error(`Worker terminó: ${output}`);
      await delay(500);
    }
    throw new Error(`No inició el Worker: ${output}`);
  },
  { timeout: 180000 },
);
after(async () => {
  if (worker && worker.exitCode === null) {
    // Wrangler launches a child Node process and workerd. Stop only our own tree.
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], { stdio: 'ignore' });
    else worker.kill('SIGTERM');
    worker.stdout.destroy();
    worker.stderr.destroy();
    await Promise.race([new Promise((resolve) => worker.once('exit', resolve)), delay(3000)]);
  }
});

test('API y recursos privados requieren autenticación', async () => {
  good(await api('/api/health'));
  for (const path of [
    '/api/me',
    '/api/tenant',
    '/api/shipments',
    '/api/dashboard',
    '/api/catalog',
    '/api/users',
    '/api/admin/overview',
    '/api/exports/shipments.csv',
  ])
    good(await api(path), 401);
  good(await api('/api/tenant', { method: 'PATCH', data: { name: 'Ataque' } }), 401);
});
test('registro valida términos, contraseña y datos antes de crear una empresa', async () => {
  invalid(
    await api('/api/register', {
      method: 'POST',
      data: {
        name: 'Prueba',
        email: 'malo',
        password: '123',
        businessName: 'Prueba',
        phone: 'abc',
        termsAccepted: false,
      },
    }),
  );
  const blocked = await api('/api/auth/sign-up/email', {
    method: 'POST',
    data: { name: 'Ataque', email: 'ataque@example.test', password, role: 'superadmin' },
  });
  assert.ok([403, 404].includes(blocked.status), JSON.stringify(blocked.body));
});
test('registro crea dos empresas y sesiones independientes en D1', async () => {
  a = await register('empresa-a@example.test', 'Tienda A de pruebas');
  b = await register('empresa-b@example.test', 'Tienda B de pruebas');
  assert.notEqual(a.tenant.id, b.tenant.id);
  assert.notEqual(a.tenant.slug, b.tenant.slug);
  assert.equal(a.membership.role, 'admin');
  assert.equal(a.user.role, 'user');
  assert.equal(a.subscription.plan, 'gratis');
  assert.equal(a.subscription.monthlyLimit, 30);
});
test('inicio de sesión rechaza contraseñas incorrectas y acepta credenciales válidas', async () => {
  good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: a.user.email, password: 'Contraseña_incorrecta123' },
    }),
    401,
  );
  const login = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: a.user.email, password },
    }),
  );
  assert.ok(login.cookie);
  good(await api('/api/me', { cookie: login.cookie }));
});
test('catálogo público solo contiene agencias demostrativas identificadas', async () => {
  const result = good(await api(`/api/public/${a.tenant.slug}`)).body;
  assert.equal(result.tenant.name, a.tenant.name);
  assert.equal(result.carriers.length, 3);
  assert.ok(
    result.agencies.every((item) => item.isDemo && item.source && item.name.includes('DEMO')),
  );
  assert.equal(result.tenant.ruc, undefined);
  assert.equal(result.tenant.senderAddress, undefined);
  good(await api('/api/public/no-existe'), 404);
});
test('formulario valida consentimiento, datos, honeypot y relación agencia/transportista', async () => {
  invalid(await submit(a, { ...payload(), privacyAccepted: false }));
  invalid(await submit(a, { ...payload(), phone: 'incorrecto' }));
  invalid(await submit(a, { ...payload(), recipientName: '' }));
  assert.ok((await submit(a, { ...payload(), agencyId: 'demo-olva' })).status >= 400);
  assert.ok((await submit(a, { ...payload(), website: 'spam.example.test' })).status >= 400);
  const missingKey = await api(`/api/public/${a.tenant.slug}/shipments`, {
    method: 'POST',
    data: payload(),
  });
  invalid(missingKey);
});
test('envíos se guardan realmente y los reintentos no crean duplicados', async () => {
  const key = randomUUID();
  const first = good(await submit(a, payload(), key), 201);
  shipmentA = first.body.shipment;
  assert.ok(shipmentA.id && shipmentA.reference);
  assert.equal(shipmentA.status, 'recibido');
  const retry = await submit(a, payload(), key);
  assert.ok([200, 201].includes(retry.status));
  assert.equal(retry.body.shipment.id, shipmentA.id);
  good(await submit(a, payload('Otro destinatario'), key), 409);
  shipmentB = good(await submit(b), 201).body.shipment;
  assert.equal(good(await api('/api/shipments', { cookie: a.cookie })).body.shipments.length, 1);
  assert.equal(good(await api('/api/shipments', { cookie: b.cookie })).body.shipments.length, 1);
});
test('aislamiento multiempresa impide leer, editar o eliminar envíos ajenos', async () => {
  for (const method of ['GET', 'PATCH', 'DELETE'])
    good(
      await api(`/api/shipments/${shipmentA.id}`, {
        method,
        cookie: b.cookie,
        ...(method === 'PATCH' ? { data: { status: 'cancelado' } } : {}),
      }),
      404,
    );
  const attack = await api('/api/shipments?tenant_id=' + a.tenant.id, { cookie: b.cookie });
  assert.deepEqual(
    good(attack).body.shipments.map((row) => row.id),
    [shipmentB.id],
  );
  const mass = await api('/api/shipments/bulk-status', {
    method: 'POST',
    cookie: b.cookie,
    data: { ids: [shipmentB.id, shipmentA.id], status: 'cancelado' },
  });
  assert.ok([403, 404, 422].includes(mass.status));
  assert.equal(
    good(await api(`/api/shipments/${shipmentB.id}`, { cookie: b.cookie })).body.shipment.status,
    'recibido',
  );
});
test('edición, filtros, estados y dashboard funcionan con datos propios', async () => {
  good(
    await api(`/api/shipments/${shipmentA.id}`, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { status: 'preparacion', notes: 'Preparando pedido' },
    }),
  );
  let list = good(
    await api('/api/shipments?status=preparacion&q=Destinatario&sort=recipientName&direction=asc', {
      cookie: a.cookie,
    }),
  ).body.shipments;
  assert.equal(list.length, 1);
  assert.equal(list[0].notes, 'Preparando pedido');
  assert.equal(
    good(await api('/api/shipments?status=cancelado', { cookie: a.cookie })).body.shipments.length,
    0,
  );
  invalid(
    await api(`/api/shipments/${shipmentA.id}`, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { status: 'estado-inventado' },
    }),
  );
  good(
    await api('/api/shipments/bulk-status', {
      method: 'POST',
      cookie: a.cookie,
      data: { ids: [shipmentA.id], status: 'empaquetado' },
    }),
  );
  const dashboard = good(await api('/api/dashboard', { cookie: a.cookie })).body;
  assert.equal(dashboard.counts.empaquetado, 1);
  assert.equal(dashboard.counts.total, 1);
});
test('origen externo y asignación de roles/tenant desde el cliente son rechazados', async () => {
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { name: 'Ataque CSRF' },
      headers: { Origin: 'https://evil.example' },
    }),
    403,
  );
  const injection = await api('/api/tenant', {
    method: 'PATCH',
    cookie: a.cookie,
    data: { tenant_id: b.tenant.id, role: 'superadmin' },
  });
  invalid(injection);
  good(await api('/api/admin/overview', { cookie: a.cookie }), 403);
});
test('configuración de empresa y archivos R2 validan permisos y tipo', async () => {
  const updated = good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        senderAddress: 'Dirección de prueba 123',
        legalName: 'Tienda A pruebas',
        retentionDays: 90,
        enabledCarriers: ['shalom', 'olva'],
      },
    }),
  );
  assert.equal(updated.body.tenant.retentionDays, 90);
  assert.equal(good(await api('/api/public/' + a.tenant.slug)).body.carriers.length, 2);
  const unsafe = new FormData();
  unsafe.append(
    'file',
    new Blob(['<svg onload="alert(1)"></svg>'], { type: 'image/svg+xml' }),
    'malicioso.svg',
  );
  assert.ok(
    (await api('/api/tenant/logo', { method: 'POST', cookie: a.cookie, raw: unsafe })).status >=
      400,
  );
  const image = new FormData();
  image.append(
    'file',
    new Blob(
      [
        Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j98sAAAAASUVORK5CYII=',
          'base64',
        ),
      ],
      { type: 'image/png' },
    ),
    'logo.png',
  );
  good(await api('/api/tenant/logo', { method: 'POST', cookie: a.cookie, raw: image }));
  const logo = await fetch(origin + '/api/logos/' + a.tenant.id);
  assert.equal(logo.status, 200);
  assert.match(logo.headers.get('content-type'), /image\/png/);
  good(await api('/api/logos/no-existe'), 404);
});
test('límites de plan se verifican en servidor y son atómicos ante solicitudes simultáneas', async () => {
  good(await api('/api/exports/shipments.csv', { cookie: a.cookie }), 402);
  sql(`UPDATE monthly_usage SET used=29 WHERE tenant_id='${a.tenant.id}'`);
  const results = await Promise.all([
    submit(a, payload('Límite prueba 1')),
    submit(a, payload('Límite prueba 2')),
  ]);
  assert.deepEqual(
    results.map((r) => r.status).sort((x, y) => x - y),
    [201, 402],
  );
  assert.equal(good(await api('/api/me', { cookie: a.cookie })).body.subscription.used, 30);
});
test('superadministrador gestiona catálogo y planes sin cobrar y queda auditado', async () => {
  sql(`UPDATE user SET role='superadmin' WHERE id='${a.user.id}'`);
  const overview = good(await api('/api/admin/overview', { cookie: a.cookie })).body;
  assert.ok(overview);
  good(
    await api(`/api/admin/tenants/${a.tenant.id}/subscription`, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { plan: 'empresa' },
    }),
  );
  const carrier = good(
    await api('/api/admin/carriers', {
      method: 'POST',
      cookie: a.cookie,
      data: { name: 'Transportista DEMO QA', active: true },
    }),
    201,
  ).body;
  assert.ok(carrier);
  good(
    await api('/api/admin/agencies/demo-shalom', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { active: false },
    }),
  );
  assert.ok((await submit(b)).status >= 400);
  good(
    await api('/api/admin/agencies/demo-shalom', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { active: true },
    }),
  );
  good(
    await api('/api/admin/carriers', {
      method: 'POST',
      cookie: b.cookie,
      data: { name: 'No autorizado' },
    }),
    403,
  );
  const header = 'id,carrierId,name,department,province,district,address\n';
  const validRow =
    'import-demo,shalom,"DEMO, prueba CSV",DEMO departamento,DEMO provincia,DEMO distrito,"Dirección ficticia, 123"';
  const importBody = {
    csv: header + validRow,
    source: 'Datos ficticios de pruebas automatizadas',
    authorized: true,
    isDemo: true,
  };
  const badImport = await api('/api/admin/agencies/import', {
    method: 'POST',
    cookie: a.cookie,
    data: {
      ...importBody,
      csv:
        importBody.csv +
        '\nimport-error,no-existe,DEMO inválida,DEMO departamento,DEMO provincia,DEMO distrito,DEMO dirección',
    },
  });
  invalid(badImport);
  let directory = good(await api('/api/admin/agencies', { cookie: a.cookie })).body;
  assert.ok(
    !directory.agencies.some((item) => item.id === 'import-demo'),
    'Una importación fallida no debe insertar filas parciales.',
  );
  assert.equal(
    good(
      await api('/api/admin/agencies/import', {
        method: 'POST',
        cookie: a.cookie,
        data: importBody,
      }),
      201,
    ).body.imported,
    1,
  );
  directory = good(await api('/api/admin/agencies', { cookie: a.cookie })).body;
  assert.equal(
    directory.agencies.find((item) => item.id === 'import-demo').name,
    'DEMO, prueba CSV',
  );
  const audit = good(await api('/api/admin/audit', { cookie: a.cookie })).body.events;
  assert.ok(audit.some((event) => event.action === 'platform.agency_import'));
  assert.ok(audit.some((event) => event.action === 'platform.subscription_update'));
});
test('colaboradores solo acceden a funciones autorizadas y se pueden desactivar', async () => {
  const created = good(
    await api('/api/users', {
      method: 'POST',
      cookie: a.cookie,
      data: {
        name: 'Colaborador prueba',
        email: 'colaborador@example.test',
        password,
        permissions: ['shipments:read'],
      },
    }),
    201,
  ).body;
  const login = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: 'colaborador@example.test', password },
    }),
  );
  const me = good(await api('/api/me', { cookie: login.cookie })).body;
  assert.equal(me.tenant.id, a.tenant.id);
  assert.equal(me.membership.role, 'collaborator');
  good(await api('/api/shipments', { cookie: login.cookie }));
  good(
    await api(`/api/shipments/${shipmentA.id}`, {
      method: 'PATCH',
      cookie: login.cookie,
      data: { status: 'despachado' },
    }),
    403,
  );
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: login.cookie,
      data: { name: 'No autorizado' },
    }),
    403,
  );
  good(await api('/api/users', { cookie: login.cookie }), 403);
  const userId = created.user?.id ?? me.user.id;
  good(
    await api('/api/users/' + userId, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { active: false },
    }),
  );
  assert.ok([401, 403].includes((await api('/api/shipments', { cookie: login.cookie })).status));
});
test('exportación escapa fórmulas y etiquetas solo admiten recursos propios', async () => {
  good(
    await api(`/api/shipments/${shipmentA.id}`, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { recipientName: '=SUM(1+1)' },
    }),
  );
  const csv = good(await api('/api/exports/shipments.csv', { cookie: a.cookie }));
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.body, /'=SUM/);
  assert.ok(!csv.body.includes(shipmentB.id));
  const foreign = await api('/api/labels', {
    method: 'POST',
    cookie: a.cookie,
    data: { ids: [shipmentB.id] },
  });
  assert.ok([403, 404, 422].includes(foreign.status));
  good(
    await api('/api/labels', { method: 'POST', cookie: a.cookie, data: { ids: [shipmentA.id] } }),
  );
});
test('restablecimiento de contraseña usa token de un solo uso y revoca sesiones', async () => {
  const reset = good(
    await api('/api/auth/request-password-reset', {
      method: 'POST',
      data: { email: b.user.email, redirectTo: origin + '/restablecer' },
    }),
  );
  assert.ok(reset.body);
  const mailbox = good(await api('/api/dev/mail', { cookie: b.cookie })).body;
  const messages = Array.isArray(mailbox) ? mailbox : (mailbox.messages ?? mailbox.mail ?? []);
  const message = messages.find((item) => item.recipient === b.user.email) ?? messages[0];
  assert.ok(message?.url, JSON.stringify(mailbox));
  const resetUrl = new URL(message.url);
  const token = resetUrl.searchParams.get('token') ?? resetUrl.pathname.split('/').pop();
  const newPassword = 'NuevaClave_RutaNova_2026!';
  good(await api('/api/auth/reset-password', { method: 'POST', data: { token, newPassword } }));
  assert.ok(
    (await api('/api/auth/reset-password', { method: 'POST', data: { token, newPassword } }))
      .status >= 400,
  );
  good(await api('/api/me', { cookie: b.cookie }), 401);
  good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: b.user.email, password: newPassword },
    }),
  );
});
test('cerrar sesión invalida la cookie en el servidor', async () => {
  good(await api('/api/auth/sign-out', { method: 'POST', cookie: a.cookie, data: {} }));
  good(await api('/api/me', { cookie: a.cookie }), 401);
});
test('limitación de solicitudes persiste en D1 y devuelve Retry-After', async () => {
  let result;
  for (let attempt = 0; attempt < 12; attempt++) {
    result = await api('/api/register', { method: 'POST', data: {} });
    if (result.status === 429) break;
    invalid(result);
  }
  assert.equal(result.status, 429);
  assert.ok(Number(result.headers.get('retry-after')) > 0);
});
