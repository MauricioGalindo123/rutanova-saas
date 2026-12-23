import {
  sourceRecord,
  workbookBytes,
  largeSyntheticCatalogue,
} from './helpers/catalog-workbook.mjs';
import { CATALOG_CSV_HEADERS, catalogCsvText } from '../shared/catalog-csv.ts';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomBytes, randomUUID, createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { zipSync, strToU8 } from 'fflate';

// Integration tests execute the actual Worker, Better Auth, D1 SQLite and R2 bindings.
// They never connect to a remote database or reuse the developer's local D1 data.
const root = resolve(import.meta.dirname, '..');
const cli = join(root, 'node_modules/wrangler/bin/wrangler.js');
const origin = 'http://127.0.0.1:8791';
const state = mkdtempSync(join(tmpdir(), 'rutanova-tests-'));
const configDir = join(root, '.test-state', randomUUID());
mkdirSync(configDir, { recursive: true });
const config = join(configDir, 'wrangler.json');
const authSecret = randomBytes(48).toString('hex');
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
      BETTER_AUTH_SECRET: authSecret,
      // This legacy integration fixture explicitly exercises synthetic Olva records.
      // Runtime defaults and production remain OFF, covered by olva-existing-flows.
      OLVA_ENABLED: 'true',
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
async function wrangler(args) {
  // Keep the test loop responsive while the separate local Worker serves D1.
  const result = await new Promise((resolveResult) =>
    execFile(
      process.execPath,
      [cli, ...args, '--config', config, '--persist-to', state],
      { cwd: root, env: childEnv, encoding: 'utf8', timeout: 120000, windowsHide: true },
      (error, stdout, stderr) =>
        resolveResult({
          status: error ? error.code || error.signal || 'EXEC_FAILED' : 0,
          stdout,
          stderr,
        }),
    ),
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
      // Synchronous Wrangler SQL can outlast the local server's keep-alive timeout.
      // Use a fresh connection instead of retrying requests that may write data.
      Connection: 'close',
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: raw ?? (data !== undefined ? JSON.stringify(data) : undefined),
    redirect: 'manual',
  }).catch((error) => {
    throw new Error('Petición local fallida: ' + method + ' ' + path, { cause: error });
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
async function register(email, businessName, clientIp) {
  const headers = clientIp ? { 'CF-Connecting-IP': clientIp } : {};
  const result = good(
    await api('/api/register', {
      method: 'POST',
      headers,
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
  assert.equal(result.body.requiresVerification, true);
  assert.equal(result.cookie, '', 'El alta no crea una sesión antes de verificar el correo.');
  good(
    await api('/api/auth/sign-in/email', { method: 'POST', data: { email, password }, headers }),
    401,
  );
  await verifyEmail(email, headers);
  const login = good(
    await api('/api/auth/sign-in/email', { method: 'POST', data: { email, password }, headers }),
  );
  assert.ok(login.cookie, 'Solo el correo verificado puede iniciar sesión.');
  assert.match(login.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(login.headers.get('set-cookie'), /SameSite=Lax/i);
  const me = good(await api('/api/me', { cookie: login.cookie })).body;
  return { ...me, cookie: login.cookie };
}
async function verifyEmail(email, headers = {}) {
  const mailbox = good(await api('/api/dev/mail', { headers })).body.messages;
  const message = mailbox.find(
    (item) => item.recipient === email && new URL(item.url).pathname === '/api/auth/verify-email',
  );
  assert.ok(message, 'Debe existir un enlace de verificación sintético.');
  const url = new URL(message.url);
  const result = await api(url.pathname + url.search, { headers });
  assert.ok([200, 302, 303].includes(result.status), JSON.stringify(result.body));
  assert.equal(result.cookie, '', 'Verificar el correo no inicia sesión automáticamente.');
}

function localDate(offset = 1) {
  const lima = new Date(Date.now() - 5 * 60 * 60 * 1000);
  lima.setUTCDate(lima.getUTCDate() + offset);
  return lima.toISOString().slice(0, 10);
}
const payload = (name = 'Destinatario de prueba') => ({
  recipientName: name,
  deliveryMethod: 'agency',
  scheduledDate: localDate(),
  phone: '999222333',
  documentType: 'DNI',
  documentNumber: '12345678',
  department: 'DEMO — departamento',
  province: 'DEMO — provincia',
  district: 'DEMO — distrito',
  carrierId: 'shalom',
  agencyId: 'demo-shalom',
  notes: 'Registro sintético para prueba automatizada',
  privacyAccepted: true,
  website: '',
});
let submissionClient = 0;
const submissions = new Map();
async function submit(owner, data = payload(), key = randomUUID()) {
  const cacheKey = owner.tenant.slug + ':' + key;
  if (!submissions.has(cacheKey)) {
    submissions.set(
      cacheKey,
      (async () => {
        const number = ++submissionClient;
        const client = '198.18.' + Math.floor(number / 250) + '.' + ((number % 250) + 1);
        const headers = { 'CF-Connecting-IP': client };
        const ticket = good(
          await api('/api/public/' + owner.tenant.slug + '/challenge', { headers }),
        ).body;
        await delay(1100);
        return { ticket, headers };
      })(),
    );
  }
  const { ticket, headers } = await submissions.get(cacheKey);
  return api('/api/public/' + owner.tenant.slug + '/shipments', {
    method: 'POST',
    data: { ...data, formToken: ticket.formToken },
    headers: { ...headers, 'Idempotency-Key': key },
  });
}

before(
  async () => {
    await wrangler(['d1', 'migrations', 'apply', 'rutanova-test-db', '--local']);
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
  writeFileSync(join(configDir, 'worker-output.txt'), output);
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
  await sql(`UPDATE monthly_usage SET used=29 WHERE tenant_id='${a.tenant.id}'`);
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
  await sql(`UPDATE user SET role='superadmin' WHERE id='${a.user.id}'`);
  const overview = good(await api('/api/admin/overview', { cookie: a.cookie })).body;
  assert.ok(overview);
  good(
    await api(`/api/admin/tenants/${a.tenant.id}/subscription`, {
      method: 'PATCH',
      cookie: a.cookie,
      data: { plan: 'pro' },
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
test('CSV verificable: permisos, licencia, D1 real, concurrencia, procedencia y recojo sin Tracking Perú', async () => {
  const row = {
    transportista: 'shalom',
    id_agencia: 'api-stable-csv',
    origen_identificador: 'local_rutanova',
    nombre_agencia: 'DEMO CSV API',
    departamento: 'CSV DEPARTAMENTO',
    provincia: 'CSV PROVINCIA',
    distrito: '',
    localidad: 'Localidad CSV sintética',
    direccion: 'Dirección sintética CSV 123',
    referencia: 'Punto de referencia sintético',
    latitud: '',
    longitud: '',
    tipo_servicio: 'envio_y_recojo',
    permite_envio: 'si',
    permite_recojo: 'si',
    estado_agencia: 'activa',
    estado_verificacion: 'verificada',
    url_fuente: 'https://example.test/agencias.csv',
    fecha_consulta: localDate(0),
    observaciones: 'Fixture explícito para API local',
  };
  const content = (data) =>
    catalogCsvText([CATALOG_CSV_HEADERS, CATALOG_CSV_HEADERS.map((h) => data[h])]);
  const path = '/api/admin/logistics/import-csv';
  const data = { csv: content(row), isDemo: true, dryRun: true };
  good(await api(path, { method: 'POST', data }), 401);
  good(await api(path, { method: 'POST', cookie: b.cookie, data }), 403);
  good(await api('/api/admin/logistics/csv', { cookie: b.cookie }), 403);
  const preview = good(await api(path, { method: 'POST', cookie: a.cookie, data })).body;
  assert.equal(preview.canImport, true);
  const commit = {
    ...data,
    dryRun: false,
    confirm: true,
    revision: preview.revision,
    expectedDigest: preview.digest,
  };
  const requests = await Promise.all([
    api(path, { method: 'POST', cookie: a.cookie, data: commit }),
    api(path, { method: 'POST', cookie: a.cookie, data: commit }),
  ]);
  assert.deepEqual(requests.map((r) => r.status).sort(), [200, 201]);
  const imported = requests.find((r) => r.status === 201).body;
  assert.equal(imported.applied, true);
  const directory = good(
    await api('/api/admin/agencies?q=DEMO%20CSV%20API', { cookie: a.cookie }),
  ).body;
  assert.equal(directory.total, 1);
  const agency = directory.agencies[0];
  assert.equal(agency.sourceUrl, row.url_fuente);
  assert.equal(agency.consultedAt, row.fecha_consulta);
  const form = {
    ...payload('Cliente CSV sintético'),
    department: 'CSV DEPARTAMENTO',
    province: 'CSV PROVINCIA',
    district: '',
    agencyId: agency.id,
  };
  const shipment = good(await submit(a, form), 201).body;
  const closed = { ...row, estado_agencia: 'cerrada' };
  const checked = good(
    await api(path, { method: 'POST', cookie: a.cookie, data: { ...data, csv: content(closed) } }),
  ).body;
  good(
    await api(path, {
      method: 'POST',
      cookie: a.cookie,
      data: {
        ...commit,
        csv: content(closed),
        revision: checked.revision,
        expectedDigest: checked.digest,
      },
    }),
    201,
  );
  await sql("UPDATE agencies SET active=1 WHERE id='" + agency.id + "'");
  invalid(await submit(a, form));
  const publicList = good(
    await api(
      '/api/public/' + a.tenant.slug + '/agencies?carrierId=shalom&browse=1&q=DEMO%20CSV%20API',
    ),
  ).body;
  assert.equal(
    publicList.total,
    0,
    'Tampoco un ID directo o active forzado puede publicar una agencia cerrada.',
  );
  good(await api('/api/shipments/' + shipment.shipment.id, { cookie: a.cookie }));
  await sql("UPDATE agencies SET active=0 WHERE id='" + agency.id + "'");
  const realCsv = content({ ...row, url_fuente: 'https://shalom.com.pe/agencias' });
  const unlicensed = good(
    await api(path, {
      method: 'POST',
      cookie: a.cookie,
      data: { csv: realCsv, isDemo: false, dryRun: true },
    }),
  ).body;
  assert.equal(unlicensed.canImport, false);
  good(
    await api(path, {
      method: 'POST',
      cookie: a.cookie,
      data: {
        csv: realCsv,
        isDemo: false,
        dryRun: false,
        confirm: true,
        revision: unlicensed.revision,
        expectedDigest: unlicensed.digest,
      },
    }),
    403,
  );
  good(
    await api('/api/admin/agencies/import', {
      method: 'POST',
      cookie: a.cookie,
      data: {
        csv: 'carrierId,name,department,province,district,address\nshalom,Sin permiso,LIMA,LIMA,LIMA,Dirección',
        source: 'Prueba sin licencia',
        authorized: true,
        isDemo: false,
      },
    }),
    403,
  );
  // Generic JSON create/update cannot bypass documentary CSV permissions either.
  for (const carrierId of ['shalom', 'marvisur']) {
    const agencyPath = '/api/admin/agencies';
    const fixture = {
      id: 'license-guard-' + carrierId,
      carrierId,
      name: 'DEMO guardia licencia ' + carrierId,
      department: 'GUARD DEPARTAMENTO',
      province: 'GUARD PROVINCIA',
      district: 'GUARD DISTRITO',
      address: 'Dirección sintética para probar permisos 456',
      source: 'Fixture sintético de seguridad local',
      active: true,
      isDemo: false,
    };
    const denied = good(
      await api(agencyPath, { method: 'POST', cookie: a.cookie, data: fixture }),
      403,
    );
    assert.equal(denied.body.code, 'CSV_LICENSE_REQUIRED');
    good(
      await api(agencyPath, {
        method: 'POST',
        cookie: a.cookie,
        data: { ...fixture, active: false },
      }),
      201,
    );
    const itemPath = agencyPath + '/' + fixture.id;
    good(await api(itemPath, { method: 'PATCH', cookie: a.cookie, data: { active: true } }), 403);
    good(
      await api(itemPath, {
        method: 'PATCH',
        cookie: a.cookie,
        data: { active: true, isDemo: true },
      }),
    );
    good(await api(itemPath, { method: 'PATCH', cookie: a.cookie, data: { isDemo: false } }), 403);
    const directory = good(
      await api(agencyPath + '?q=' + encodeURIComponent(fixture.name), { cookie: a.cookie }),
    ).body;
    assert.equal(directory.total, 1);
    assert.equal(
      directory.agencies[0].isDemo,
      true,
      'El PATCH rechazado conserva el carácter DEMO.',
    );
    good(await api(itemPath, { method: 'PATCH', cookie: a.cookie, data: { active: false } }));
    good(await api(itemPath, { method: 'PATCH', cookie: a.cookie, data: { isDemo: false } }));
    good(await api(itemPath, { method: 'PATCH', cookie: a.cookie, data: { active: true } }), 403);
  }
  assert.equal(
    good(await api('/api/admin/logistics', { cookie: a.cookie })).body.configured,
    false,
  );
});
async function ensureWorkbookActors() {
  if (!a) a = await register('workbook-operator@example.test', 'Operador XLSX sintético');
  if (!b) b = await register('workbook-other@example.test', 'Otra empresa XLSX sintética');
  await sql("UPDATE user SET role='superadmin' WHERE id='" + a.user.id + "'");
}
function workbookForm(bytes, fields = {}) {
  const form = new FormData();
  form.append(
    'file',
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'agencias-sinteticas.xlsx',
  );
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  return form;
}
test('XLSX: superadmin importa760 en D1 local con cuarentena, metadatos y reimportación sin duplicados', async () => {
  await ensureWorkbookActors();
  const path = '/api/admin/logistics/import-workbook';
  const bytes = workbookBytes(largeSyntheticCatalogue());
  const options = { isDemo: false, dryRun: true, quarantine: true };
  good(await api(path, { method: 'POST', raw: workbookForm(bytes, options) }), 401);
  good(
    await api(path, { method: 'POST', cookie: b.cookie, raw: workbookForm(bytes, options) }),
    403,
  );
  assert.equal(
    good(await api('/api/admin/logistics/csv', { cookie: a.cookie })).body.quarantineAllowed,
    true,
  );
  const preview = good(
    await api(path, { method: 'POST', cookie: a.cookie, raw: workbookForm(bytes, options) }),
  ).body;
  assert.equal(preview.uniqueRecords, 760);
  assert.equal(preview.activeRecords, 0);
  assert.equal(preview.workbookSummary.published, 704);
  assert.equal(preview.workbookSummary.candidateDestinations, 676);
  const commit = {
    ...options,
    dryRun: false,
    confirm: true,
    revision: preview.revision,
    expectedDigest: preview.digest,
  };
  good(
    await api(path, { method: 'POST', cookie: a.cookie, raw: workbookForm(bytes, commit) }),
    201,
  );
  const repeated = good(
    await api(path, { method: 'POST', cookie: a.cookie, raw: workbookForm(bytes, commit) }),
  ).body;
  assert.equal(repeated.alreadyImported, true);
  const inventory = good(
    await api('/api/admin/agencies?q=DEMO%20Shalom&pageSize=100', { cookie: a.cookie }),
  ).body;
  assert.equal(inventory.total, 565);
  assert.equal(
    inventory.agencies.every((row) => row.active === false && row.isDemo === false),
    true,
  );
  const publicList = good(
    await api(
      '/api/public/' + a.tenant.slug + '/agencies?carrierId=shalom&browse=1&q=DEMO%20Shalom',
    ),
  ).body;
  assert.equal(publicList.total, 0);
  const malformed = workbookForm(bytes, options);
  malformed.append('dryRun', 'false');
  good(await api(path, { method: 'POST', cookie: a.cookie, raw: malformed }), 422);
});
test('XLSX: selección y cercanía reales locales respetan flags, transportistas, geografía e historial multiempresa', async () => {
  await ensureWorkbookActors();
  const owner = await register('workbook-integration@example.test', 'Empresa XLSX sintética');
  const base = {
    departamento: 'WORKBOOK DEPARTAMENTO',
    provincia: 'WORKBOOK PROVINCIA',
    distrito: 'WORKBOOK CENTRO',
  };
  const published = [
    sourceRecord({
      ...base,
      id_agencia: 'shalom_api_workbook_valid',
      nombre_agencia: 'DEMO XLSX API válida',
      direccion: 'Dirección sintética XLSX válida 123',
      distrito: 'WORKBOOK VECINO',
      latitud: '-12.1001',
      longitud: '-77.0001',
    }),
    sourceRecord({
      ...base,
      id_agencia: 'shalom_api_workbook_review',
      nombre_agencia: 'DEMO XLSX API revisión',
      requiere_revision: '1',
    }),
    sourceRecord({
      ...base,
      id_agencia: 'marvisur_api_workbook_valid',
      operador: 'Marvisur',
      nombre_agencia: 'DEMO XLSX API Marvisur',
      direccion: 'Dirección sintética XLSX Marvisur 456',
    }),
  ];
  const unpublished = [
    sourceRecord({
      ...base,
      id_agencia: 'shalom_api_workbook_unpublished',
      nombre_agencia: 'DEMO XLSX API no publicada',
      visible_en_directorio: '0',
      requiere_revision: '1',
    }),
  ];
  const bytes = workbookBytes({ published, unpublished });
  const path = '/api/admin/logistics/import-workbook';
  const preview = good(
    await api(path, {
      method: 'POST',
      cookie: a.cookie,
      raw: workbookForm(bytes, { isDemo: true, dryRun: true }),
    }),
  ).body;
  good(
    await api(path, {
      method: 'POST',
      cookie: a.cookie,
      raw: workbookForm(bytes, {
        isDemo: true,
        dryRun: false,
        confirm: true,
        revision: preview.revision,
        expectedDigest: preview.digest,
      }),
    }),
    201,
  );
  const prefix = '/api/public/' + owner.tenant.slug + '/agencies';
  const shalom = good(await api(prefix + '?carrierId=shalom&browse=1&q=DEMO%20XLSX%20API')).body;
  assert.equal(shalom.total, 1);
  const agency = shalom.agencies[0];
  assert.equal(agency.district, 'WORKBOOK VECINO');
  const nearby = good(
    await api(
      prefix + '/nearby?carrierId=shalom&browse=1&district=WORKBOOK%20CENTRO&q=DEMO%20XLSX%20API',
      { method: 'POST', data: { latitude: -12.1, longitude: -77 } },
    ),
  );
  assert.match(nearby.headers.get('cache-control'), /no-store/);
  assert.equal(nearby.body.agencies[0].id, agency.id);
  assert.ok(nearby.body.agencies[0].distanceKm < 0.1);
  good(
    await api(prefix + '/nearby?carrierId=shalom&browse=1', {
      method: 'POST',
      data: { latitude: 91, longitude: 0 },
    }),
    422,
  );
  const row = {
    ...payload('Destinatario XLSX sintético'),
    department: agency.department,
    province: agency.province,
    district: agency.district,
    agencyId: agency.id,
  };
  const registered = good(await submit(owner, row), 201).body;
  good(await api('/api/shipments/' + registered.shipment.id, { cookie: b.cookie }), 404);
  const privateRows = good(
    await api('/api/admin/agencies?q=DEMO%20XLSX%20API&pageSize=100', { cookie: a.cookie }),
  ).body.agencies;
  const blocked = privateRows.filter(
    (item) => item.externalId.includes('review') || item.externalId.includes('unpublished'),
  );
  assert.equal(blocked.length, 2);
  for (const item of blocked) {
    await sql("UPDATE agencies SET active=1 WHERE id='" + item.id + "'");
    invalid(await submit(owner, { ...row, agencyId: item.id, district: item.district }));
    await sql("UPDATE agencies SET active=0 WHERE id='" + item.id + "'");
  }
  const marvisur = good(await api(prefix + '?carrierId=marvisur&browse=1&q=DEMO%20XLSX%20API')).body
    .agencies[0];
  good(
    await submit(owner, {
      ...row,
      carrierId: 'marvisur',
      agencyId: marvisur.id,
      district: marvisur.district,
    }),
    201,
  );
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { enabledCarriers: ['shalom'] },
    }),
  );
  assert.equal(
    good(
      await api(prefix + '/nearby?carrierId=marvisur&browse=1', {
        method: 'POST',
        data: { latitude: -12.1, longitude: -77 },
      }),
    ).body.total,
    0,
  );
  invalid(
    await submit(owner, {
      ...row,
      carrierId: 'marvisur',
      agencyId: marvisur.id,
      district: marvisur.district,
    }),
  );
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
  await verifyEmail('colaborador@example.test');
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
const allDays = () => ({
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  cutoffTime: '23:59',
  minLeadDays: 0,
  maxAdvanceDays: 90,
  allowSameDay: true,
  blockedDates: [],
  extraDates: [],
  vacations: [],
});
const settings = () => ({
  whatsapp: { enabled: true, countryCode: '51', number: '999444555' },
  dispatchSchedule: allDays(),
  delivery: {
    enabled: true,
    zones: [
      {
        id: 'qa-lima',
        department: 'Lima',
        province: 'Lima',
        district: 'Miraflores',
        feeCents: null,
      },
      {
        id: 'qa-surco',
        department: 'Lima',
        province: 'Lima',
        district: 'Santiago de Surco',
        feeCents: 1250,
      },
      {
        id: 'qa-barranco',
        department: 'Lima',
        province: 'Lima',
        district: 'Barranco',
        feeCents: 0,
      },
    ],
    schedule: allDays(),
  },
});
async function configure(owner, fulfillment, enabledCarriers = ['shalom']) {
  return good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { fulfillment, enabledCarriers },
    }),
  ).body.tenant;
}
const deliveryPayload = (zoneId = 'qa-lima') => ({
  recipientName: 'Destinatario Delivery QA',
  phone: '999555666',
  deliveryMethod: 'delivery',
  scheduledDate: localDate(),
  deliveryZoneId: zoneId,
  department: 'Lima',
  province: 'Lima',
  district:
    zoneId === 'qa-surco'
      ? 'Santiago de Surco'
      : zoneId === 'qa-barranco'
        ? 'Barranco'
        : 'Miraflores',
  deliveryAddress: 'Dirección sintética 123',
  deliveryReference: 'Referencia sintética',
  notes: 'Datos sintéticos de delivery',
  privacyAccepted: true,
  website: '',
});

test('V2: WhatsApp y calendarios se guardan por empresa con validación de configuración', async () => {
  const bBefore = good(await api('/api/tenant', { cookie: b.cookie })).body.tenant;
  const configured = await configure(a, settings());
  assert.equal(configured.fulfillment.whatsapp.enabled, true);
  assert.equal(configured.fulfillment.whatsapp.number, '999444555');
  assert.deepEqual(configured.fulfillment.delivery.zones, settings().delivery.zones);
  const bAfter = good(await api('/api/tenant', { cookie: b.cookie })).body.tenant;
  assert.deepEqual(bAfter.fulfillment, bBefore.fulfillment);
  assert.notDeepEqual(bAfter.fulfillment, configured.fulfillment);
  for (const malformed of [
    { ...settings(), whatsapp: { enabled: true, countryCode: '51', number: 'abc' } },
    { ...settings(), dispatchSchedule: { ...allDays(), weekdays: [8] } },
    { ...settings(), dispatchSchedule: { ...allDays(), cutoffTime: '25:90' } },
    {
      ...settings(),
      delivery: {
        ...settings().delivery,
        zones: [{ ...settings().delivery.zones[0], feeCents: -10 }],
      },
    },
  ])
    invalid(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { fulfillment: malformed },
      }),
    );
});

test('delivery: configuración pública omite precios y configuración interna conserva null, cero e importe', async () => {
  const config = good(await api('/api/public/' + a.tenant.slug)).body.tenant.fulfillment;
  assert.equal(config.delivery.zones.length, 3);
  for (const zone of config.delivery.zones) {
    assert.equal(Object.hasOwn(zone, 'feeCents'), false);
    assert.ok(zone.id && zone.department && zone.province && zone.district);
  }
  const internal = good(await api('/api/tenant', { cookie: a.cookie })).body.tenant.fulfillment;
  assert.deepEqual(
    internal.delivery.zones.map((zone) => zone.feeCents),
    [null, 1250, 0],
  );
});
test('V2: wa.me usa registro persistido, conserva DNI y codifica Unicode sin enlaces privados', async () => {
  const result = good(
    await submit(a, {
      ...payload('Cliente Álvarez & Ñahui'),
      documentType: 'DNI',
      documentNumber: '00123456',
    }),
    201,
  ).body;
  const saved = good(await api('/api/shipments/' + result.shipment.id, { cookie: a.cookie })).body
    .shipment;
  assert.equal(saved.recipientName, 'Cliente Álvarez & Ñahui');
  assert.equal(saved.scheduledDate, localDate());
  assert.equal(result.whatsapp.enabled, true);
  const link = new URL(result.whatsapp.url);
  assert.equal(link.origin, 'https://wa.me');
  assert.equal(link.pathname, '/51999444555');
  const message = link.searchParams.get('text');
  assert.equal(message, result.whatsapp.message);
  for (const expected of [saved.recipientName, saved.phone, saved.agencyName, 'Shalom'])
    assert.ok(message.includes(expected), `Falta ${expected} en resumen persistido.`);
  assert.ok(!message.includes(saved.reference));
  assert.ok(!message.includes(a.tenant.name));
  assert.equal(saved.documentNumber, '00123456');
  assert.ok(message.includes('🪪 DNI: 00123456'));
  assert.doesNotMatch(message, /\n\n/);
  assert.ok(!/https?:\/\//.test(message));
  assert.ok(!/WhatsApp (enviado|entregado)/i.test(message));
  const manual = good(await api(`/api/shipments/${saved.id}/whatsapp`, { cookie: a.cookie })).body;
  assert.equal((manual.whatsapp ?? manual).message, message);
  good(await api(`/api/shipments/${saved.id}/whatsapp`, { cookie: b.cookie }), 404);
  good(await api(`/api/shipments/${saved.id}/whatsapp`), 401);
  assert.equal(result.shipment.documentNumber, undefined, 'El documento sólo aparece en el resumen de negocio.');
});

test('V2: cerrar WhatsApp, recuperar resumen y reintentar no recrea ni pierde el envío', async () => {
  const countBefore = good(await api('/api/shipments', { cookie: a.cookie })).body.total;
  const key = randomUUID();
  const data = payload('Cliente regreso WhatsApp');
  const first = good(await submit(a, data, key), 201).body;
  // No se visita wa.me: representa cerrar/cancelar WhatsApp sin enviar mensaje.
  const retry = good(await submit(a, data, key)).body;
  assert.equal(retry.shipment.id, first.shipment.id);
  assert.equal(retry.whatsapp.message, first.whatsapp.message);
  good(await api(`/api/shipments/${first.shipment.id}/whatsapp`, { cookie: a.cookie }));
  const after = good(await api('/api/shipments', { cookie: a.cookie })).body;
  assert.equal(after.total, countBefore + 1);
  assert.equal(after.shipments.find((row) => row.id === first.shipment.id).status, 'recibido');
});

test('V2: backend rechaza fechas pasadas, bloqueos, vacaciones, anticipación y excepciones', async () => {
  invalid(await submit(a, { ...payload(), scheduledDate: localDate(-1) }));
  invalid(await submit(a, { ...payload(), scheduledDate: '2026-02-30' }));
  invalid(await submit(a, { ...payload(), scheduledDate: localDate(91) }));
  const blocked = settings();
  blocked.dispatchSchedule.blockedDates = [localDate()];
  await configure(a, blocked);
  invalid(await submit(a));
  blocked.dispatchSchedule.extraDates = [localDate()];
  await configure(a, blocked);
  good(await submit(a, payload('Excepción autorizada')), 201);
  const vacation = settings();
  vacation.dispatchSchedule.vacations = [
    { from: localDate(), to: localDate(3), label: 'Vacaciones QA' },
  ];
  await configure(a, vacation);
  invalid(await submit(a));
  const advance = settings();
  advance.dispatchSchedule.minLeadDays = 3;
  await configure(a, advance);
  invalid(await submit(a));
  good(await submit(a, { ...payload('Anticipación válida'), scheduledDate: localDate(3) }), 201);
  const weekdays = settings();
  const tomorrowDay = new Date(localDate() + 'T12:00:00Z').getUTCDay() || 7;
  weekdays.dispatchSchedule.weekdays = [tomorrowDay === 7 ? 1 : tomorrowDay + 1];
  await configure(a, weekdays);
  invalid(await submit(a));
  await configure(a, settings());
});

test('V2: delivery conserva null, cero e importe internamente y confirma costo pendiente sin precios públicos', async () => {
  const unknown = good(await submit(a, deliveryPayload()), 201).body;
  const paid = good(await submit(a, deliveryPayload('qa-surco')), 201).body;
  const zero = good(await submit(a, deliveryPayload('qa-barranco')), 201).body;
  const pending = 'Costo del delivery: pendiente de confirmación por el negocio';
  for (const [created, fee] of [
    [unknown, null],
    [zero, 0],
    [paid, 1250],
  ]) {
    const saved = good(await api('/api/shipments/' + created.shipment.id, { cookie: a.cookie }))
      .body.shipment;
    assert.equal(saved.deliveryMethod, 'delivery');
    assert.equal(saved.carrierId, null);
    assert.equal(saved.agencyId, null);
    assert.equal(saved.deliveryAddress, 'Dirección sintética 123');
    assert.equal(saved.deliveryFeeCents, fee);
    assert.equal(Object.hasOwn(created.shipment, 'deliveryFeeCents'), false);
    assert.ok(created.whatsapp.message.includes('📦 NUEVO ENVÍO (DELIVERY)'));
    assert.ok(!created.whatsapp.message.includes(pending));
    assert.doesNotMatch(created.whatsapp.message, /S\/|12[.,]50|0[.,]00|Agencia:/);
    assert.equal(new URL(created.whatsapp.url).searchParams.get('text'), created.whatsapp.message);
    const recovered = good(
      await api('/api/shipments/' + saved.id + '/whatsapp', { cookie: a.cookie }),
    ).body;
    assert.equal(recovered.message, created.whatsapp.message);
  }
  const key = randomUUID();
  const first = good(await submit(a, deliveryPayload('qa-barranco'), key), 201).body;
  const retry = good(await submit(a, deliveryPayload('qa-barranco'), key)).body;
  assert.equal(retry.shipment.id, first.shipment.id);
  assert.equal(Object.hasOwn(retry.shipment, 'deliveryFeeCents'), false);
  assert.equal(retry.whatsapp.message, first.whatsapp.message);
  invalid(await submit(a, deliveryPayload('no-existe')));
  invalid(await submit(a, { ...deliveryPayload(), district: 'Distrito fuera de cobertura' }));
  invalid(await submit(a, { ...deliveryPayload(), carrierId: 'shalom', agencyId: 'demo-shalom' }));
  invalid(
    await submit(a, {
      ...payload(),
      deliveryZoneId: 'qa-lima',
      deliveryAddress: 'Mezcla inválida',
    }),
  );
  // The internal editing path preserves real zero and unknown instead of coalescing them.
  const path = '/api/shipments/' + paid.shipment.id;
  good(await api(path, { method: 'PATCH', cookie: a.cookie, data: { status: 'preparacion' } }));
  assert.equal(good(await api(path, { cookie: a.cookie })).body.shipment.deliveryFeeCents, 1250);
  for (const [zoneId, district, expected] of [
    ['qa-barranco', 'Barranco', 0],
    ['qa-lima', 'Miraflores', null],
  ]) {
    good(
      await api(path, {
        method: 'PATCH',
        cookie: a.cookie,
        data: { deliveryZoneId: zoneId, district },
      }),
    );
    assert.equal(
      good(await api(path, { cookie: a.cookie })).body.shipment.deliveryFeeCents,
      expected,
    );
  }
});

test('delivery: el cliente no puede introducir ni convertir una tarifa desconocida en cero', async () => {
  for (const field of ['feeCents', 'deliveryFeeCents'])
    invalid(await submit(a, { ...deliveryPayload(), [field]: 0 }));
});

test('V2: calendarios por modalidad y métodos habilitados se aplican en servidor y público', async () => {
  const split = settings();
  split.dispatchSchedule.blockedDates = [localDate()];
  await configure(a, split, []);
  const publicConfig = good(await api('/api/public/' + a.tenant.slug)).body;
  assert.equal(publicConfig.carriers.length, 0);
  assert.equal(publicConfig.tenant.fulfillment.delivery.enabled, true);
  invalid(await submit(a));
  good(await submit(a, deliveryPayload()), 201);
  split.delivery.enabled = false;
  await configure(a, split, ['shalom']);
  invalid(await submit(a, deliveryPayload()));
  split.dispatchSchedule.blockedDates = [];
  await configure(a, split, ['shalom']);
  invalid(await submit(a, { ...payload(), carrierId: 'marvisur', agencyId: 'demo-marvisur' }));
  good(await submit(a, payload('Solo agencia habilitada')), 201);
  const disabledWA = good(await submit(a, payload('Sin WhatsApp')), 201).body;
  // La configuración de WhatsApp se cambia explícitamente; guardar nunca depende del enlace.
  split.whatsapp.enabled = false;
  await configure(a, split);
  const savedNoWA = good(await submit(a, payload('WhatsApp desactivado')), 201).body;
  assert.equal(savedNoWA.whatsapp.enabled, false);
  assert.ok(!savedNoWA.whatsapp.url);
  assert.ok(disabledWA.shipment.id && savedNoWA.shipment.id);
  await configure(a, settings());
});

test('V2: listado filtra por modalidad y fecha programada y conserva aislamiento', async () => {
  const delivery = good(
    await api(
      '/api/shipments?deliveryMethod=delivery&scheduledFrom=' +
        localDate() +
        '&scheduledTo=' +
        localDate(),
      { cookie: a.cookie },
    ),
  ).body;
  assert.ok(delivery.shipments.length >= 3);
  assert.ok(
    delivery.shipments.every(
      (row) => row.deliveryMethod === 'delivery' && row.scheduledDate === localDate(),
    ),
  );
  const agency = good(
    await api('/api/shipments?deliveryMethod=agency&carrierId=shalom', { cookie: a.cookie }),
  ).body;
  assert.ok(
    agency.shipments.every((row) => row.deliveryMethod === 'agency' && row.carrierId === 'shalom'),
  );
  assert.equal(
    good(
      await api('/api/shipments?scheduledFrom=' + localDate(88) + '&scheduledTo=' + localDate(88), {
        cookie: a.cookie,
      }),
    ).body.total,
    0,
  );
  const foreign = good(
    await api('/api/shipments?deliveryMethod=delivery&tenant_id=' + a.tenant.id, {
      cookie: b.cookie,
    }),
  ).body;
  assert.equal(foreign.total, 0);
});
test('proximidad ordena todos los envíos antes de paginar y conserva filtros, CSV y aislamiento', async () => {
  const marker = 'Proximidad ' + randomUUID();
  const near = '2026-10-30';
  const quote = (value) =>
    value == null ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'";
  const fixture = (label, scheduledDate, extra = {}) => ({
    id: randomUUID(),
    label,
    scheduledDate,
    tenantId: a.tenant.id,
    carrierId: 'shalom',
    agencyId: 'demo-shalom',
    deliveryMethod: 'agency',
    status: 'recibido',
    ...extra,
  });
  const legacy = fixture('histórico sin fecha', null);
  const pastFar = fixture('anterior lejano', '2026-01-01');
  const futureFar = fixture('posterior lejano', '2030-01-01');
  const yesterday = fixture('anterior cercano', '2026-10-29');
  const exactOlder = fixture('fecha elegida antiguo 100%_\\', near);
  const future = Array.from({ length: 26 }, (_, index) => {
    const date = new Date('2026-10-30T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + index + 1);
    return fixture('posterior ' + (index + 1), date.toISOString().slice(0, 10));
  });
  const exactNewer = fixture('fecha elegida reciente', near);
  const undatedNewer = fixture('sin fecha reciente', null);
  const main = [
    legacy,
    pastFar,
    futureFar,
    yesterday,
    exactOlder,
    ...future,
    exactNewer,
    undatedNewer,
  ];
  const cancelled = fixture('cancelado', near, { status: 'cancelado' });
  const otherCarrier = fixture('otro transportista', near, {
    carrierId: 'olva',
    agencyId: 'demo-olva',
  });
  const delivery = fixture('delivery', near, {
    deliveryMethod: 'delivery',
    carrierId: null,
    agencyId: null,
  });
  const foreign = fixture('otra empresa', near, { tenantId: b.tenant.id });
  const fixtures = [...main, cancelled, otherCarrier, delivery, foreign];
  const previousUsage = new Map();
  for (const owner of [a, b])
    previousUsage.set(
      owner.tenant.id,
      good(await api('/api/me', { cookie: owner.cookie })).body.subscription.used,
    );
  const inserts = fixtures.map((row, index) => {
    const createdAt = '2026-10-01T00:00:' + String(index).padStart(2, '0') + '.000Z';
    const columns = [
      'id',
      'tenant_id',
      'reference',
      'recipient_name',
      'phone',
      'department',
      'province',
      'district',
      'carrier_id',
      'agency_id',
      'notes',
      'status',
      'privacy_version',
      'idempotency_key',
      'request_hash',
      'created_at',
      'updated_at',
      'delivery_method',
      'scheduled_date',
      'delivery_zone_id',
      'delivery_address',
    ];
    const values = [
      row.id,
      row.tenantId,
      'RN-PROX-' + row.id,
      marker + ' ' + row.label,
      '999222333',
      'Lima',
      'Lima',
      'Miraflores',
      row.carrierId,
      row.agencyId,
      'Fixture de proximidad',
      row.status,
      'qa',
      row.id,
      row.id,
      createdAt,
      createdAt,
      row.deliveryMethod,
      row.scheduledDate,
      row.deliveryMethod === 'delivery' ? 'qa-lima' : null,
      row.deliveryMethod === 'delivery' ? 'Dirección sintética 123' : null,
    ].map(quote);
    if (row.deliveryMethod === 'agency') {
      for (const [offset, column] of [
        [5, 'department'],
        [6, 'province'],
        [7, 'district'],
      ])
        values[offset] =
          '(SELECT ' + column + ' FROM agencies WHERE id=' + quote(row.agencyId) + ')';
    }
    return 'INSERT INTO shipments(' + columns.join(',') + ') VALUES(' + values.join(',') + ');';
  });
  const base = { q: marker, status: 'recibido', carrierId: 'shalom', deliveryMethod: 'agency' };
  const path = (params) => '/api/shipments?' + new URLSearchParams(params);
  const ids = (rows) => rows.map((row) => row.id);
  const expected = [
    exactNewer,
    exactOlder,
    ...future,
    futureFar,
    yesterday,
    pastFar,
    undatedNewer,
    legacy,
  ];
  try {
    const fixturePath = join(configDir, 'proximity-fixtures.sql');
    writeFileSync(fixturePath, inserts.join('\n'));
    await wrangler(['d1', 'execute', 'rutanova-test-db', '--local', '--file', fixturePath]);
    const pages = [];
    for (const page of [1, 2]) {
      const response = good(
        await api(path({ ...base, scheduledNear: near, page, pageSize: 25 }), { cookie: a.cookie }),
      ).body;
      assert.equal(
        response.total,
        main.length,
        'La proximidad no elimina fechas diferentes ni registros históricos.',
      );
      assert.equal(response.page, page);
      assert.equal(response.pageSize, 25);
      pages.push(...response.shipments);
    }
    assert.deepEqual(
      ids(pages),
      ids(expected),
      'Fecha elegida, todas las posteriores, anteriores cercanas y sin fecha al final, incluso entre páginas.',
    );
    assert.equal(
      new Set(ids(pages)).size,
      main.length,
      'Las páginas no repiten ni pierden registros.',
    );
    const habitual = good(await api(path(base), { cookie: a.cookie })).body.shipments;
    const cleared = good(await api(path({ ...base, scheduledNear: '' }), { cookie: a.cookie })).body
      .shipments;
    assert.deepEqual(ids(habitual), ids([...main].reverse()));
    assert.deepEqual(
      ids(cleared),
      ids(habitual),
      'Limpiar la fecha recupera el orden habitual por creación.',
    );
    const alphabetic = good(
      await api(path({ ...base, scheduledNear: near, sort: 'recipientName', direction: 'asc' }), {
        cookie: a.cookie,
      }),
    ).body.shipments;
    assert.deepEqual(
      ids(alphabetic.slice(0, 2)),
      [exactOlder.id, exactNewer.id],
      'El orden habitual resuelve los empates de fecha.',
    );
    const nameOrder = { ...base, sort: 'recipientName', direction: 'asc' };
    const namedHabitual = good(await api(path(nameOrder), { cookie: a.cookie })).body.shipments;
    const namedCleared = good(
      await api(path({ ...nameOrder, scheduledNear: '' }), { cookie: a.cookie }),
    ).body.shipments;
    assert.deepEqual(ids(namedCleared), ids(namedHabitual), 'Limpiar conserva el orden elegido.');
    const longSearch = (marker + ' ' + exactOlder.label).toUpperCase();
    assert.ok(
      Buffer.byteLength(longSearch, 'utf8') > 50,
      'La búsqueda supera el límite de LIKE de D1.',
    );
    for (const [filter, row] of [
      [{ status: 'cancelado' }, cancelled],
      [{ carrierId: 'olva' }, otherCarrier],
      [{ deliveryMethod: 'delivery' }, delivery],
      [{ q: longSearch }, exactOlder],
    ]) {
      const response = await api(path({ q: marker, scheduledNear: near, ...filter }), {
        cookie: a.cookie,
      });
      assert.equal(response.status, 200, JSON.stringify({ filter, body: response.body }));
      const filtered = response.body;
      assert.equal(filtered.total, 1);
      assert.deepEqual(ids(filtered.shipments), [row.id]);
    }
    const otherTenant = good(
      await api(path({ q: marker, scheduledNear: near, tenant_id: a.tenant.id }), {
        cookie: b.cookie,
      }),
    ).body;
    assert.equal(otherTenant.total, 1);
    assert.deepEqual(ids(otherTenant.shipments), [foreign.id]);
    const csv = good(
      await api(
        '/api/exports/shipments.csv?' + new URLSearchParams({ ...base, scheduledNear: near }),
        { cookie: a.cookie },
      ),
    );
    const references = csv.body
      .split('\r\n')
      .slice(1)
      .map((line) => line.split(',')[0].replaceAll('"', ''));
    assert.deepEqual(
      references,
      expected.map((row) => 'RN-PROX-' + row.id),
      'La exportación conserva el mismo orden completo.',
    );
  } finally {
    await sql(
      'DELETE FROM shipments WHERE id IN (' +
        fixtures.map((row) => quote(row.id)).join(',') +
        ');' +
        [...previousUsage]
          .map(
            ([tenantId, used]) =>
              'UPDATE monthly_usage SET used=' +
              used +
              ' WHERE tenant_id=' +
              quote(tenantId) +
              " AND month=strftime('%Y-%m','now','-5 hours');",
          )
          .join(''),
    );
  }
});

test('proximidad rechaza fechas inexistentes, formatos ambiguos e intentos de SQL', async () => {
  for (const scheduledNear of [
    '2026-02-30',
    '2026-13-01',
    '30/10/2026',
    '2026-10-30T00:00:00Z',
    "2026-10-30' OR 1=1--",
  ]) {
    const query = new URLSearchParams({ scheduledNear });
    good(await api('/api/shipments?' + query, { cookie: a.cookie }), 422);
    good(await api('/api/exports/shipments.csv?' + query, { cookie: a.cookie }), 422);
  }
});

function xlsxFixture(rows, formula = false) {
  const escape = (value) =>
    String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const sheet = rows
    .map(
      (row, rowIndex) =>
        `<row r="${rowIndex + 1}">${row
          .map((value, column) => {
            const cell = String.fromCharCode(65 + column) + (rowIndex + 1);
            return formula && rowIndex === 1 && column === 2
              ? `<c r="${cell}"><f>HYPERLINK("https://example.invalid")</f><v>1</v></c>`
              : `<c r="${cell}" t="inlineStr"><is><t>${escape(value)}</t></is></c>`;
          })
          .join('')}</row>`,
    )
    .join('');
  const files = {
    '[Content_Types].xml':
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Agencias" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>`,
  };
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, contents]) => [name, strToU8(contents)])),
  );
}
test('V2: importación Excel autorizada conserva catálogo y rechaza fórmulas sin escrituras parciales', async () => {
  const header = ['id', 'carrierId', 'name', 'department', 'province', 'district', 'address'];
  const row = [
    'xlsx-demo',
    'shalom',
    'DEMO — agencia Excel QA',
    'DEMO departamento',
    'DEMO provincia',
    'DEMO distrito',
    'Dirección ficticia Excel',
  ];
  async function importExcel(rows, cookie = a.cookie, formula = false) {
    const form = new FormData();
    form.append(
      'file',
      new Blob([xlsxFixture(rows, formula)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      'directorio.xlsx',
    );
    form.append('source', 'Directorio ficticio autorizado para pruebas');
    form.append('authorized', 'true');
    form.append('isDemo', 'true');
    return api('/api/admin/agencies/import-excel', { method: 'POST', cookie, raw: form });
  }
  good(await importExcel([header, row], b.cookie), 403);
  const invalidRow = ['xlsx-invalid', 'no-existe', ...row.slice(2)];
  invalid(await importExcel([header, row, invalidRow]));
  let directory = good(await api('/api/admin/agencies', { cookie: a.cookie })).body;
  assert.ok(!directory.agencies.some((agency) => agency.id === 'xlsx-demo'));
  const imported = good(await importExcel([header, row]), 201).body;
  assert.equal(imported.imported, 1);
  directory = good(await api('/api/admin/agencies', { cookie: a.cookie })).body;
  assert.equal(directory.agencies.find((agency) => agency.id === 'xlsx-demo').name, row[2]);
  invalid(await importExcel([header, ['formula-demo', ...row.slice(1)]], a.cookie, true));
  directory = good(await api('/api/admin/agencies', { cookie: a.cookie })).body;
  assert.ok(!directory.agencies.some((agency) => agency.id === 'formula-demo'));
});
const quoteSql = (value) =>
  value === null ? 'NULL' : "'" + String(value).replaceAll("'", "''") + "'";
async function sqlFile(statement, name = 'hardening') {
  const path = join(configDir, name + '.sql');
  writeFileSync(path, statement);
  await wrangler(['d1', 'execute', 'rutanova-test-db', '--local', '--file', path]);
}
function syntheticShipmentStatements(owner, ids, marker = 'QA historial') {
  return ids
    .map(
      (
        id,
        index,
      ) => `INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash,created_at)
    VALUES (${[id, owner.tenant.id, 'RN-QA-' + id, marker + ' ' + String(index).padStart(3, '0'), '999222333', 'DEMO — departamento', 'DEMO — provincia', 'DEMO — distrito', 'shalom', 'demo-shalom', 'qa', id, id, new Date(Date.now() - index * 60000).toISOString()].map(quoteSql).join(',')});`,
    )
    .join('\n');
}
const usage = async (owner) =>
  good(await api('/api/me', { cookie: owner.cookie })).body.subscription.used;

test('lotes y etiquetas admiten 1/50/97/98/99/100, historial >100 y fallan sin cambios parciales', async () => {
  const marker = 'Lotes ' + randomUUID();
  const ids = Array.from({ length: 105 }, () => randomUUID());
  const used = await usage(a);
  await sqlFile(syntheticShipmentStatements(a, ids, marker));
  try {
    for (const size of [1, 50, 97, 98, 99, 100]) {
      const result = good(
        await api('/api/shipments/bulk-status', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: ids.slice(0, size), status: 'preparacion' },
        }),
      );
      assert.equal(result.body.updated, size);
      const labels = good(
        await api('/api/labels', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: ids.slice(0, size) },
        }),
      ).body;
      assert.equal(labels.shipments.length, size);
    }
    assert.equal(
      good(
        await api('/api/shipments/bulk-status', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: [ids[0], ids[0]], status: 'empaquetado' },
        }),
      ).body.updated,
      1,
    );
    assert.equal(
      good(
        await api('/api/labels', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: [ids[0], ids[0]] },
        }),
      ).body.shipments.length,
      1,
    );
    for (const unavailable of [randomUUID(), shipmentB.id]) {
      good(
        await api('/api/shipments/bulk-status', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: [ids[0], unavailable], status: 'despachado' },
        }),
        404,
      );
      assert.equal(
        good(await api('/api/shipments/' + ids[0], { cookie: a.cookie })).body.shipment.status,
        'empaquetado',
      );
      good(
        await api('/api/labels', {
          method: 'POST',
          cookie: a.cookie,
          data: { ids: [ids[0], unavailable] },
        }),
        404,
      );
    }
    invalid(
      await api('/api/shipments/bulk-status', {
        method: 'POST',
        cookie: a.cookie,
        data: { ids: ids.slice(0, 101), status: 'cancelado' },
      }),
    );
    invalid(
      await api('/api/labels', {
        method: 'POST',
        cookie: a.cookie,
        data: { ids: ids.slice(0, 101) },
      }),
    );
    const all = [];
    for (let page = 1; page <= 5; page++) {
      const result = good(
        await api('/api/shipments?' + new URLSearchParams({ q: marker, page, pageSize: 25 }), {
          cookie: a.cookie,
        }),
      ).body;
      assert.equal(result.total, 105);
      all.push(...result.shipments.map((row) => row.id));
    }
    assert.equal(new Set(all).size, 105);
    assert.ok(all.includes(ids.at(-1)));
    good(
      await api('/api/labels', { method: 'POST', cookie: a.cookie, data: { ids: [all.at(-1)] } }),
    );
    await sql(
      "UPDATE memberships SET active=1 WHERE user_id=(SELECT id FROM user WHERE email='colaborador@example.test')",
    );
    const collaborator = good(
      await api('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email: 'colaborador@example.test', password },
      }),
    ).cookie;
    for (const [path, data] of [
      ['/api/shipments/bulk-status', { ids: [ids[0]], status: 'despachado' }],
      ['/api/labels', { ids: [ids[0]] }],
      [
        '/api/shipments/' + ids[0] + '/spam',
        { confirm: true, reason: 'Revisión sintética autorizada' },
      ],
    ])
      good(await api(path, { method: 'POST', cookie: collaborator, data }), 403);
    good(await api('/api/privacy/requests', { cookie: collaborator }), 403);
  } finally {
    await sqlFile(
      'DELETE FROM shipments WHERE id IN (' +
        ids.map(quoteSql).join(',') +
        ');' +
        `UPDATE monthly_usage SET used=${used} WHERE tenant_id=${quoteSql(a.tenant.id)} AND month=strftime('%Y-%m','now','-5 hours');` +
        "UPDATE memberships SET active=0 WHERE user_id=(SELECT id FROM user WHERE email='colaborador@example.test');",
      'bulk-cleanup',
    );
  }
});

test('nombres y dirección históricos permanecen al editar catálogo; nuevos envíos toman el cambio', async () => {
  const ids = [randomUUID(), randomUUID()];
  const used = await usage(a);
  const initial = good(await api('/api/shipments/' + shipmentA.id, { cookie: a.cookie })).body
    .shipment;
  await sqlFile(syntheticShipmentStatements(a, [ids[0]], 'Snapshot anterior'));
  const renamed = {
    name: 'DEMO — agencia renombrada QA',
    address: 'Dirección ficticia actualizada QA',
  };
  try {
    good(
      await api('/api/admin/carriers/shalom', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { name: 'Shalom DEMO QA renombrado' },
      }),
    );
    good(
      await api('/api/admin/agencies/demo-shalom', {
        method: 'PATCH',
        cookie: a.cookie,
        data: renamed,
      }),
    );
    const historical = good(await api('/api/shipments/' + shipmentA.id, { cookie: a.cookie })).body
      .shipment;
    assert.equal(historical.carrierName, initial.carrierName);
    assert.equal(historical.agencyName, initial.agencyName);
    assert.equal(historical.agencyAddress, initial.agencyAddress);
    const label = good(
      await api('/api/labels', { method: 'POST', cookie: a.cookie, data: { ids: [shipmentA.id] } }),
    ).body.shipments[0];
    assert.equal(label.agencyName, initial.agencyName);
    assert.equal(label.agencyAddress, initial.agencyAddress);
    await sqlFile(syntheticShipmentStatements(a, [ids[1]], 'Snapshot posterior'));
    const current = good(await api('/api/shipments/' + ids[1], { cookie: a.cookie })).body.shipment;
    assert.equal(current.carrierName, 'Shalom DEMO QA renombrado');
    assert.equal(current.agencyName, renamed.name);
    assert.equal(current.agencyAddress, renamed.address);
  } finally {
    good(
      await api('/api/admin/carriers/shalom', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { name: initial.carrierName },
      }),
    );
    good(
      await api('/api/admin/agencies/demo-shalom', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { name: initial.agencyName, address: initial.agencyAddress },
      }),
    );
    await sqlFile(
      'DELETE FROM shipments WHERE id IN (' +
        ids.map(quoteSql).join(',') +
        ');' +
        `UPDATE monthly_usage SET used=${used} WHERE tenant_id=${quoteSql(a.tenant.id)} AND month=strftime('%Y-%m','now','-5 hours');`,
      'snapshot-cleanup',
    );
  }
});

test('catálogo público progresa por ubicación, pagina y respeta transportistas habilitados', async () => {
  const base = '/api/public/' + a.tenant.slug + '/agencies?';
  const query = {
    carrierId: 'shalom',
    department: 'DEMO — departamento',
    province: 'DEMO — provincia',
    district: 'DEMO — distrito',
    pageSize: 1,
  };
  const initial = good(await api(base + new URLSearchParams({ carrierId: 'shalom' }))).body;
  assert.equal(initial.agencies.length, 0);
  assert.ok(initial.departments.includes(query.department));
  assert.equal(initial.provinces.length, 0);
  const department = good(
    await api(base + new URLSearchParams({ carrierId: 'shalom', department: query.department })),
  ).body;
  assert.ok(department.provinces.includes(query.province));
  const first = good(await api(base + new URLSearchParams(query))).body;
  assert.ok(first.total >= 1);
  assert.equal(first.agencies.length, 1);
  const last = good(await api(base + new URLSearchParams({ ...query, page: 100000 }))).body;
  assert.equal(last.agencies.length, 0);
  assert.equal(last.total, first.total);
  assert.equal(
    good(await api(base + new URLSearchParams({ ...query, carrierId: 'olva' }))).body.total,
    0,
  );
  const literal = good(
    await api(base + new URLSearchParams({ ...query, q: "%_' OR 1=1 --" })),
  ).body;
  assert.equal(literal.total, 0);
  const privatePage = good(await api('/api/catalog?pageSize=1&page=2', { cookie: a.cookie })).body;
  assert.equal(privatePage.pageSize, 1);
  assert.equal(privatePage.page, 2);
  assert.ok(privatePage.agencies.length <= 1);
  const adminPage = good(
    await api('/api/admin/agencies?pageSize=1&page=2', { cookie: a.cookie }),
  ).body;
  assert.equal(adminPage.page, 2);
  assert.ok(adminPage.agencies.length <= 1);
  await sql(`UPDATE tenants SET active=0 WHERE id=${quoteSql(a.tenant.id)}`);
  try {
    good(await api(base), 404);
  } finally {
    await sql(`UPDATE tenants SET active=1 WHERE id=${quoteSql(a.tenant.id)}`);
  }
});

test('planes públicos y administración usan los mismos valores persistidos sin alterar cobros', async () => {
  const before = good(await api('/api/plans')).body.plans.find((plan) => plan.id === 'pro');
  const changed = {
    name: 'Pro QA sintético',
    price: before.price + 1,
    maxUsers: before.maxUsers,
    features: before.features,
  };
  try {
    good(await api('/api/admin/plans/pro', { method: 'PATCH', cookie: a.cookie, data: changed }));
    const publicPlan = good(await api('/api/plans')).body.plans.find((plan) => plan.id === 'pro');
    const adminPlan = good(await api('/api/admin/plans', { cookie: a.cookie })).body.plans.find(
      (plan) => plan.id === 'pro',
    );
    assert.deepEqual(publicPlan, adminPlan);
    for (const [key, value] of Object.entries(changed)) assert.deepEqual(publicPlan[key], value);
    assert.equal(publicPlan.monthlyLimit, null);
    assert.equal(publicPlan.unlimitedShipments, true);
    good(
      await api('/api/admin/plans/pro', { method: 'PATCH', cookie: b.cookie, data: { price: 0 } }),
      403,
    );
  } finally {
    const { id, monthlyLimit, ...original } = before;
    good(await api('/api/admin/plans/pro', { method: 'PATCH', cookie: a.cookie, data: original }));
  }
});

const signed = (data, secret = authSecret) => {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
};
async function challenge(owner, client) {
  const headers = { 'CF-Connecting-IP': client };
  const ticket = good(
    await api('/api/public/' + owner.tenant.slug + '/challenge', { headers }),
  ).body;
  return {
    headers,
    ticket,
    parsed: JSON.parse(Buffer.from(ticket.formToken.split('.')[0], 'base64url').toString()),
  };
}
const protectedSubmit = (owner, ticket, headers, key = randomUUID(), data = payload()) =>
  api('/api/public/' + owner.tenant.slug + '/shipments', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': key },
    data: { ...data, formToken: ticket.formToken },
  });

test('tickets de formulario rechazan manipulación, vencimiento, otro tenant/IP y envío instantáneo sin consumir cupo', async () => {
  const used = await usage(a);
  const { headers, ticket, parsed } = await challenge(a, '198.19.10.1');
  assert.equal((await protectedSubmit(a, ticket, headers)).body.code, 'FORM_TOO_FAST');
  await delay(1100);
  const variants = [
    { formToken: ticket.formToken.slice(0, -8) + 'invalidx' },
    {
      formToken: signed({
        ...parsed,
        issued: Date.now() - 31 * 60000,
        expires: Date.now() - 60000,
      }),
    },
    { formToken: signed({ ...parsed, tenant: b.tenant.id }) },
    { formToken: signed({ ...parsed, client: 'different-client' }) },
  ];
  for (const variant of variants) {
    const result = good(await protectedSubmit(a, variant, headers), 422);
    assert.equal(result.body.code, 'FORM_TOKEN_INVALID');
  }
  assert.equal(
    (await protectedSubmit(a, ticket, { 'CF-Connecting-IP': '198.19.10.2' })).body.code,
    'FORM_TOKEN_INVALID',
  );
  assert.equal(await usage(a), used);
  const missingKey = good(
    await api('/api/public/' + a.tenant.slug + '/shipments', {
      method: 'POST',
      headers,
      data: { ...payload(), formToken: ticket.formToken },
    }),
    422,
  );
  assert.equal(missingKey.body.code, 'IDEMPOTENCY_REQUIRED');
});

test('nonce único y reintentos simultáneos conservan un registro y un solo consumo de cupo', async () => {
  const before = await usage(a);
  const { headers, ticket } = await challenge(a, '198.19.11.1');
  await delay(1100);
  const results = await Promise.all([
    protectedSubmit(a, ticket, headers),
    protectedSubmit(a, ticket, headers),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  assert.equal(await usage(a), before + 1);
  const second = await challenge(a, '198.19.11.2');
  await delay(1100);
  const key = randomUUID();
  const retries = await Promise.all([
    protectedSubmit(a, second.ticket, second.headers, key),
    protectedSubmit(a, second.ticket, second.headers, key),
  ]);
  assert.ok(
    retries.every((result) => [200, 201].includes(result.status)),
    JSON.stringify(retries),
  );
  assert.equal(retries[0].body.shipment.id, retries[1].body.shipment.id);
  assert.equal(await usage(a), before + 2);
});

test('límite persistente de ráfaga por IP en plan gratis protege cuota y deja auditoría sin datos personales', async () => {
  const used = await usage(b);
  const challenges = await Promise.all(
    Array.from({ length: 4 }, () => challenge(b, '198.19.12.1')),
  );
  await delay(1100);
  const results = await Promise.all(
    challenges.map(({ headers, ticket }) => protectedSubmit(b, ticket, headers)),
  );
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 201, 201, 429]);
  const limited = results.find((result) => result.status === 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal(await usage(b), used + 3);
  const events = good(await api('/api/admin/audit', { cookie: a.cookie })).body.events.filter(
    (event) => event.action === 'public.submission_limited',
  );
  assert.ok(events.length >= 1);
  assert.ok(events.every((event) => !JSON.stringify(event.metadata).includes('999222333')));
});

test('recuperar cupo por spam exige revisión, es atómico y respeta identidad, estado y tope mensual', async () => {
  const ids = Array.from({ length: 5 }, () => randomUUID());
  const used = await usage(b);
  const reason = 'Spam confirmado mediante revisión sintética';
  await sqlFile(syntheticShipmentStatements(b, ids, 'Spam sintético'));
  try {
    invalid(
      await api('/api/shipments/' + ids[0] + '/spam', {
        method: 'POST',
        cookie: b.cookie,
        data: { confirm: false, reason },
      }),
    );
    good(
      await api('/api/shipments/' + ids[0] + '/spam', {
        method: 'POST',
        cookie: a.cookie,
        data: { confirm: true, reason },
      }),
      404,
    );
    const results = await Promise.all(
      [1, 2].map(() =>
        api('/api/shipments/' + ids[0] + '/spam', {
          method: 'POST',
          cookie: b.cookie,
          data: { confirm: true, reason },
        }),
      ),
    );
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    assert.ok(
      results.every((result) => [200, 409, 422].includes(result.status)),
      JSON.stringify(results),
    );
    assert.equal(await usage(b), used + ids.length - 1);
    assert.equal(
      good(await api('/api/shipments/' + ids[0], { cookie: b.cookie })).body.shipment.status,
      'cancelado',
    );
    for (const id of ids.slice(1, 3))
      good(
        await api('/api/shipments/' + id + '/spam', {
          method: 'POST',
          cookie: b.cookie,
          data: { confirm: true, reason },
        }),
      );
    const cap = good(
      await api('/api/shipments/' + ids[3] + '/spam', {
        method: 'POST',
        cookie: b.cookie,
        data: { confirm: true, reason },
      }),
      409,
    );
    assert.equal(cap.body.code, 'SPAM_REFUND_REVIEW_REQUIRED');
    good(
      await api('/api/shipments/' + ids[4], {
        method: 'PATCH',
        cookie: b.cookie,
        data: { status: 'despachado' },
      }),
    );
    const state = good(
      await api('/api/shipments/' + ids[4] + '/spam', {
        method: 'POST',
        cookie: b.cookie,
        data: { confirm: true, reason },
      }),
      422,
    );
    assert.equal(state.body.code, 'SPAM_REFUND_INELIGIBLE');
  } finally {
    await sqlFile(
      'DELETE FROM quota_adjustments WHERE shipment_id IN (' +
        ids.map(quoteSql).join(',') +
        ');DELETE FROM shipments WHERE id IN (' +
        ids.map(quoteSql).join(',') +
        ');' +
        `UPDATE monthly_usage SET used=${used} WHERE tenant_id=${quoteSql(b.tenant.id)} AND month=strftime('%Y-%m','now','-5 hours');`,
      'spam-cleanup',
    );
  }
});

test('privacidad aísla solicitudes y exige verificación de identidad y aprobación expresa de retención', async () => {
  const legal = good(await api('/api/legal/config')).body;
  assert.equal(legal.configured, false);
  assert.equal(legal.operator.ruc, '');
  assert.ok(legal.pendingFields.includes('name'));
  const data = {
    type: 'access',
    email: 'titular-sintetico@example.test',
    details: 'Solicitud sintética de acceso a datos personales',
    privacyAccepted: true,
  };
  invalid(
    await api('/api/public/' + a.tenant.slug + '/privacy-requests', {
      method: 'POST',
      data: { ...data, privacyAccepted: false },
    }),
  );
  const created = good(
    await api('/api/public/' + a.tenant.slug + '/privacy-requests', { method: 'POST', data }),
    201,
  ).body;
  assert.equal(created.status, 'pending_verification');
  const list = good(await api('/api/privacy/requests', { cookie: a.cookie })).body;
  const row = list.requests.find((request) => request.reference === created.reference);
  assert.ok(row?.acceptedAt);
  assert.equal(row.consentVersion, legal.consentVersion);
  assert.equal(
    good(await api('/api/privacy/requests', { cookie: b.cookie })).body.requests.length,
    0,
  );
  good(
    await api('/api/privacy/requests/' + row.id, {
      method: 'PATCH',
      cookie: b.cookie,
      data: { status: 'completed', identityVerified: true },
    }),
    404,
  );
  const blocked = good(
    await api('/api/privacy/requests/' + row.id, {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        status: 'completed',
        identityVerified: false,
        responseAt: new Date().toISOString(),
        responseChannel: 'email',
        responseReference: 'Respuesta sintética enviada por canal autorizado',
      },
    }),
    422,
  );
  assert.equal(blocked.body.code, 'IDENTITY_VERIFICATION_REQUIRED');
  good(
    await api('/api/privacy/requests/' + row.id, {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        status: 'in_progress',
        identityVerified: true,
        notes: 'Identidad comprobada en escenario sintético.',
      },
    }),
  );
  good(
    await api('/api/privacy/requests/' + row.id, {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        status: 'completed',
        identityVerified: false,
        responseAt: new Date().toISOString(),
        responseChannel: 'email',
        responseReference: 'Respuesta sintética enviada por canal autorizado',
      },
    }),
  );
  const initial = good(await api('/api/privacy/retention', { cookie: a.cookie })).body;
  assert.equal(initial.mode, 'dry-run');
  assert.equal(initial.enabled, false);
  const policy = { retentionDays: 90, enabled: true };
  const unapproved = good(
    await api('/api/privacy/retention', { method: 'PATCH', cookie: a.cookie, data: policy }),
    422,
  );
  assert.equal(unapproved.body.code, 'RETENTION_APPROVAL_REQUIRED');
  const enabled = good(
    await api('/api/privacy/retention', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { ...policy, acknowledgement: 'CONFIRMAR RETENCION' },
    }),
  ).body;
  assert.equal(enabled.enabled, true);
  assert.ok(enabled.approvedAt);
  assert.equal(enabled.automaticDeletionActive, false);
  const preview = good(
    await api('/api/privacy/retention/preview', { method: 'POST', cookie: a.cookie }),
  ).body;
  assert.equal(preview.deleted, 0);
  assert.equal(preview.simulation, true);
  good(
    await api('/api/tenant', { method: 'PATCH', cookie: a.cookie, data: { retentionDays: 91 } }),
  );
  const changed = good(await api('/api/privacy/retention', { cookie: a.cookie })).body;
  assert.equal(changed.enabled, false);
  assert.equal(changed.approvedAt, null);
  good(
    await api('/api/privacy/retention', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { retentionDays: initial.retentionDays, enabled: false },
    }),
  );
});

test('correo exige activación válida, rechaza token vencido/manipulado y limita reenvíos sin crear sesión', async () => {
  const email = 'activacion-controlada@example.test';
  good(
    await api('/api/register', {
      method: 'POST',
      data: {
        name: 'Activación sintética',
        email,
        password,
        businessName: 'Verificación QA',
        phone: '999111222',
        termsAccepted: true,
      },
      headers: { 'CF-Connecting-IP': '198.19.20.1' },
    }),
    201,
  );
  const mail = good(await api('/api/dev/mail')).body.messages.find(
    (message) => message.recipient === email,
  );
  assert.ok(mail);
  const url = new URL(mail.url);
  const token = url.searchParams.get('token');
  const jwtPayload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
  const jwt = (payload) => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const raw = header + '.' + body;
    return raw + '.' + createHmac('sha256', authSecret).update(raw).digest('base64url');
  };
  for (const invalidToken of [
    token.slice(0, -10) + 'bad-tokenx',
    jwt({ ...jwtPayload, exp: Math.floor(Date.now() / 1000) - 60 }),
  ]) {
    const response = await api('/api/auth/verify-email?token=' + encodeURIComponent(invalidToken));
    assert.ok(response.status >= 400, JSON.stringify(response.body));
    assert.equal(response.cookie, '');
  }
  good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email, password },
      headers: { 'CF-Connecting-IP': '198.19.20.1' },
    }),
    401,
  );
  for (let index = 0; index < 3; index++)
    good(
      await api('/api/auth/send-verification-email', {
        method: 'POST',
        data: { email, callbackURL: origin + '/verificar-correo?verified=1' },
        headers: { 'CF-Connecting-IP': '198.19.20.1' },
      }),
    );
  const limited = good(
    await api('/api/auth/send-verification-email', {
      method: 'POST',
      data: { email },
      headers: { 'CF-Connecting-IP': '198.19.20.1' },
    }),
    429,
  );
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  await verifyEmail(email);
  const login = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email, password },
      headers: { 'CF-Connecting-IP': '198.19.20.1' },
    }),
  );
  assert.ok(login.cookie);
  await sql(`UPDATE user SET email_verified=0 WHERE email=${quoteSql(email)}`);
  const denied = good(await api('/api/me', { cookie: login.cookie }), 403);
  assert.equal(denied.body.code, 'EMAIL_NOT_VERIFIED');
});

test('integración preparada protege sincronización y permite agencias sin distrito sin inventar ubicación', async () => {
  const status = good(await api('/api/admin/logistics', { cookie: a.cookie })).body;
  assert.equal(status.configured, false);
  assert.equal(status.keyConfigured, false);
  good(await api('/api/admin/logistics', { cookie: b.cookie }), 403);
  const denied = good(
    await api('/api/admin/logistics/sync', {
      method: 'POST',
      cookie: a.cookie,
      data: { carrier: 'shalom', confirm: true },
    }),
    503,
  );
  assert.equal(denied.body.code, 'LOGISTICS_KEY_MISSING');
  assert.equal(
    good(await api('/api/admin/logistics', { cookie: a.cookie })).body.runs.length,
    status.runs.length,
  );
  const contact = good(
    await api('/api/platform/contact?recipient=private-value&phone=999222333'),
  ).body;
  assert.ok(!JSON.stringify(contact).includes('private-value'));
  assert.ok(!JSON.stringify(contact).includes('999222333'));
  const used = await usage(a);
  const agencyId = 'synthetic-no-district';
  let saved;
  await sqlFile(
    "INSERT INTO locations(id,department,province,district) VALUES ('synthetic-location-empty','LIMA','LIMA','');INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,is_demo,source,locality) VALUES ('synthetic-no-district','shalom','Agencia sintética sin distrito','synthetic-location-empty','LIMA','LIMA','','Dirección sintética de prueba',0,'Fixture explícito sin proveedor real','Ciudad sintética');",
  );
  try {
    const list = good(
      await api(
        '/api/public/' +
          a.tenant.slug +
          '/agencies?carrierId=shalom&browse=1&q=Ciudad%20sint%C3%A9tica',
      ),
    ).body;
    assert.equal(list.total, 1);
    assert.equal(list.agencies[0].district, '');
    const data = {
      ...payload('Cliente sintético sin distrito'),
      department: 'LIMA',
      province: 'LIMA',
      district: '',
      agencyId,
    };
    saved = good(await submit(a, data), 201).body.shipment;
    assert.equal(saved.district, '');
    assert.equal(saved.agencyId, agencyId);
    invalid(await submit(a, { ...data, district: 'DISTRITO INVENTADO' }));
    // Provider pickup must be explicit, even if someone sets active=1 directly.
    for (const services of [{}, { pickup: false }]) {
      await sqlFile(
        "UPDATE agencies SET external_provider='tracking-peru',services=" +
          quoteSql(JSON.stringify(services)) +
          " WHERE id='synthetic-no-district'",
      );
      const pending = good(
        await api(
          '/api/public/' +
            a.tenant.slug +
            '/agencies?carrierId=shalom&browse=1&q=Ciudad%20sint%C3%A9tica',
        ),
      ).body;
      assert.equal(pending.total, 0);
      invalid(await submit(a, data));
      good(await api('/api/shipments/' + saved.id, { cookie: a.cookie }));
    }
    await sqlFile(
      "UPDATE agencies SET services='{' || char(34) || 'pickup' || char(34) || ':true}' WHERE id='synthetic-no-district'",
    );
    const confirmed = good(
      await api(
        '/api/public/' +
          a.tenant.slug +
          '/agencies?carrierId=shalom&browse=1&q=Ciudad%20sint%C3%A9tica',
      ),
    ).body;
    assert.equal(confirmed.total, 1);
    invalid(await submit(a, { ...data, carrierId: 'marvisur' }));
  } finally {
    await sqlFile(
      (saved ? 'DELETE FROM shipments WHERE id=' + quoteSql(saved.id) + ';' : '') +
        "DELETE FROM agencies WHERE id='synthetic-no-district';DELETE FROM locations WHERE id='synthetic-location-empty';" +
        'UPDATE monthly_usage SET used=' +
        used +
        ' WHERE tenant_id=' +
        quoteSql(a.tenant.id) +
        " AND month=strftime('%Y-%m','now','-5 hours');",
    );
  }
});

test('listado conserva total y paginación con filtros de destino, agencia e identificador', async () => {
  const all = good(await api('/api/shipments?pageSize=1000', { cookie: a.cookie })).body.shipments;
  assert.ok(all.length > 0);
  const destination = all.find((s) => s.district)?.district;
  assert.ok(destination);
  const match = (s) =>
    [s.department, s.province, s.district, s.deliveryAddress ?? s.agencyAddress ?? ''].some((v) =>
      String(v || '')
        .toLowerCase()
        .includes(destination.toLowerCase()),
    );
  const filtered = good(
    await api('/api/shipments?pageSize=1&destination=' + encodeURIComponent(destination), {
      cookie: a.cookie,
    }),
  ).body;
  assert.equal(filtered.total, all.filter(match).length);
  assert.equal(filtered.shipments.length, 1);
  assert.ok(match(filtered.shipments[0]));
  const agency = all.find((s) => s.agencyName)?.agencyName;
  if (agency) {
    const byAgency = good(
      await api('/api/shipments?pageSize=1&agency=' + encodeURIComponent(agency), {
        cookie: a.cookie,
      }),
    ).body;
    assert.equal(
      byAgency.total,
      all.filter((s) =>
        String(s.agencyName || '')
          .toLowerCase()
          .includes(agency.toLowerCase()),
      ).length,
    );
  }
  const byId = good(
    await api('/api/shipments?q=' + encodeURIComponent(all[0].id), { cookie: a.cookie }),
  ).body;
  assert.equal(byId.total, 1);
  assert.equal(byId.shipments[0].id, all[0].id);
});

test('personalización pública es explícita y aislada; no divulga correo de acceso ni dirección privada', async () => {
  const before = good(await api('/api/tenant', { cookie: a.cookie })).body.tenant;
  const bBefore = good(await api('/api/public/' + b.tenant.slug)).body.tenant;
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        publicEmail: 'contacto-sintetico@example.test',
        showPublicAddress: false,
        senderAddress: 'Dirección sintética reservada 123',
        reminders: { enabled: false, hoursBefore: [24, 12], cutoffMinutes: 60, pendingHours: 2 },
      },
    }),
  );
  let pub = good(await api('/api/public/' + a.tenant.slug)).body.tenant;
  assert.equal(pub.publicContact.email, 'contacto-sintetico@example.test');
  assert.equal(pub.publicContact.address, null);
  assert.equal(JSON.stringify(pub).includes('Dirección sintética reservada'), false);
  assert.equal(JSON.stringify(pub).includes(a.user.email), false);
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { showPublicAddress: true },
    }),
  );
  pub = good(await api('/api/public/' + a.tenant.slug)).body.tenant;
  assert.equal(pub.publicContact.address, 'Dirección sintética reservada 123');
  assert.deepEqual(good(await api('/api/public/' + b.tenant.slug)).body.tenant, bBefore);
  invalid(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: { publicEmail: 'correo-invalido' },
    }),
  );
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: a.cookie,
      data: {
        publicEmail: before.publicEmail,
        showPublicAddress: before.showPublicAddress,
        senderAddress: before.senderAddress,
        reminders: before.reminders,
      },
    }),
  );
});

test('auditoría: registro duplicado y login fallido no revelan existencia ni crean sesiones', async () => {
  const email = 'audit-enumeration@example.test',
    headers = { 'CF-Connecting-IP': '198.18.249.1' };
  const data = {
    name: 'Operador sintético',
    businessName: 'Empresa sintética auditoría',
    email,
    password,
    phone: '000000000',
    termsAccepted: true,
  };
  const first = good(await api('/api/register', { method: 'POST', data, headers }), 201);
  const duplicate = good(
    await api('/api/register', {
      method: 'POST',
      data: { ...data, businessName: 'No debe crearse otra empresa' },
      headers,
    }),
    201,
  );
  assert.deepEqual(duplicate.body, first.body);
  assert.equal(duplicate.cookie, '');
  assert.equal(first.body.emailDelivered, undefined);
  const pending = good(
    await api('/api/auth/sign-in/email', { method: 'POST', data: { email, password }, headers }),
    401,
  );
  const unknown = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: 'audit-unknown@example.test', password },
      headers,
    }),
    401,
  );
  const invalid = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: a.user.email, password: 'Contraseña_incorrecta123' },
      headers,
    }),
    401,
  );
  assert.deepEqual(pending.body, unknown.body);
  assert.deepEqual(pending.body, invalid.body);
  assert.equal(pending.cookie, '');
  for (let i = 0; i < 3; i++)
    good(
      await api('/api/auth/send-verification-email', {
        method: 'POST',
        data: { email },
        headers: { 'CF-Connecting-IP': '198.18.249.' + (10 + i) },
      }),
    );
  good(
    await api('/api/auth/send-verification-email', {
      method: 'POST',
      data: { email },
      headers: { 'CF-Connecting-IP': '198.18.249.99' },
    }),
    429,
  );
});
test('auditoría: cambiar contraseña revoca otra sesión aunque el cliente lo desactive', async () => {
  const email = 'audit-session@example.test',
    headers = { 'CF-Connecting-IP': '198.18.248.1' };
  good(
    await api('/api/register', {
      method: 'POST',
      headers,
      data: {
        name: 'Operador sintético',
        businessName: 'Empresa sintética sesión',
        email,
        password,
        phone: '000000000',
        termsAccepted: true,
      },
    }),
    201,
  );
  await verifyEmail(email);
  const one = good(
    await api('/api/auth/sign-in/email', { method: 'POST', headers, data: { email, password } }),
  ).cookie;
  const two = good(
    await api('/api/auth/sign-in/email', { method: 'POST', headers, data: { email, password } }),
  ).cookie;
  const next = 'Nueva_Clave_Sintetica_2026!';
  good(
    await api('/api/auth/change-password', {
      method: 'POST',
      cookie: one,
      headers,
      data: { currentPassword: password, newPassword: next, revokeOtherSessions: false },
    }),
  );
  good(await api('/api/me', { cookie: two }), 401);
  good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      headers,
      data: { email, password: next },
    }),
  );
  good(
    await api('/api/auth/sign-in/email', { method: 'POST', headers, data: { email, password } }),
    401,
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
test('seguridad documental: sólo el detalle y las etiquetas autorizadas muestran el DNI de agencia', async () => {
  const owner = await register(
    'privacy-doc-' + randomUUID() + '@example.test',
    'Negocio sintético privacidad documental',
    '198.18.247.10',
  );
  await sql("UPDATE subscriptions SET plan_id='pro' WHERE tenant_id=" + quoteSql(owner.tenant.id));
  const shipment = good(await submit(owner, payload('Destinatario sintético privacidad')), 201).body
    .shipment;
  const detail = good(await api('/api/shipments/' + shipment.id, { cookie: owner.cookie })).body
    .shipment;
  assert.equal(detail.documentType, 'DNI');
  assert.equal(detail.documentNumber, '12345678');
  const list = good(await api('/api/shipments', { cookie: owner.cookie })).body.shipments;
  const dashboard = good(await api('/api/dashboard', { cookie: owner.cookie })).body;
  const labels = good(
    await api('/api/labels', {
      method: 'POST',
      cookie: owner.cookie,
      data: { ids: [shipment.id] },
    }),
  ).body.shipments;
  assert.equal(labels[0].documentNumber, detail.documentNumber);
  assert.equal(labels[0].documentType, detail.documentType);
  for (const rows of [list, dashboard.recent, dashboard.upcoming]) {
    assert.ok(rows.some((row) => row.id === shipment.id));
    for (const row of rows) {
      assert.equal(Object.hasOwn(row, 'documentNumber'), false);
      assert.equal(Object.hasOwn(row, 'documentType'), false);
    }
  }
  good(await api('/api/shipments/' + shipment.id), 401);
});

test('seguridad documental: PATCH conserva reglas del transportista, delivery e históricos sin documento', async () => {
  const owner = await register(
    'patch-doc-' + randomUUID() + '@example.test',
    'Negocio sintético edición documental',
    '198.18.247.11',
  );
  await configure(owner, settings(), ['shalom', 'marvisur']);
  const shipment = good(await submit(owner, payload()), 201).body.shipment;
  const path = '/api/shipments/' + shipment.id;
  for (const data of [
    { documentType: '', documentNumber: '' },
    { documentType: 'CE', documentNumber: '123456789' },
    { documentType: 'PASAPORTE', documentNumber: 'AB123456' },
    { documentNumber: '1234567' },
  ]) {
    const rejected = good(await api(path, { method: 'PATCH', cookie: owner.cookie, data }), 422);
    assert.equal(rejected.body.code, 'RECIPIENT_DOCUMENT_INVALID');
    assert.equal(
      good(await api(path, { cookie: owner.cookie })).body.shipment.documentNumber,
      '12345678',
    );
  }
  good(
    await api(path, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: {
        carrierId: 'marvisur',
        agencyId: 'demo-marvisur',
        documentType: 'CE',
        documentNumber: '123456789',
      },
    }),
  );
  good(
    await api(path, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { carrierId: 'shalom', agencyId: 'demo-shalom' },
    }),
    422,
  );
  assert.equal(good(await api(path, { cookie: owner.cookie })).body.shipment.carrierId, 'marvisur');
  good(
    await api(path, { method: 'PATCH', cookie: owner.cookie, data: { documentNumber: '123' } }),
    422,
  );

  const historicalId = randomUUID();
  await sqlFile(
    syntheticShipmentStatements(owner, [historicalId], 'Histórico sintético sin DNI'),
    'document-history',
  );
  const historicalPath = '/api/shipments/' + historicalId;
  good(
    await api(historicalPath, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { status: 'preparacion', notes: 'Edición operativa conservada' },
    }),
  );
  const historical = good(await api(historicalPath, { cookie: owner.cookie })).body.shipment;
  assert.equal(historical.documentNumber, null);
  assert.equal(historical.status, 'preparacion');
  good(
    await api(historicalPath, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { carrierId: 'marvisur', agencyId: 'demo-marvisur' },
    }),
    422,
  );

  const delivery = good(await submit(owner, deliveryPayload()), 201).body.shipment;
  const deliveryPath = '/api/shipments/' + delivery.id;
  good(
    await api(deliveryPath, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { documentType: 'DNI', documentNumber: '12345678' },
    }),
    422,
  );
  const savedDelivery = good(await api(deliveryPath, { cookie: owner.cookie })).body.shipment;
  assert.equal(savedDelivery.documentNumber, null);
  assert.equal(savedDelivery.documentType, null);
  good(
    await api(deliveryPath, {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { status: 'preparacion' },
    }),
  );
});

// Run these before the final test restarts this disposable Worker in restricted staging mode.
test('lanzamiento: documentos por transportista y delivery sin documento se validan y persisten en D1', async () => {
  const owner = await register(
    'launch-doc-' + randomUUID() + '@example.test',
    'Negocio prueba documentos',
    '198.18.247.1',
  );
  await sql(
    "UPDATE subscriptions SET plan_id='empresa' WHERE tenant_id=" + quoteSql(owner.tenant.id),
  );
  const config = structuredClone(owner.tenant.fulfillment);
  config.delivery.enabled = true;
  config.delivery.zones = [
    {
      id: 'launch-miraflores',
      department: 'Lima',
      province: 'Lima',
      district: 'Miraflores',
      feeCents: null,
    },
    {
      id: 'launch-barranco',
      department: 'Lima',
      province: 'Lima',
      district: 'Barranco',
      feeCents: 0,
    },
  ];
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { fulfillment: config, enabledCarriers: ['shalom', 'marvisur'] },
    }),
  );
  for (const [type, number] of [
    [undefined, undefined],
    ['DNI', '123'],
    ['DNI', '1234567a'],
    ['RUC', '20123456789'],
    ['CE', '123456789'],
  ]) {
    const result = await submit(owner, {
      ...payload(),
      documentType: type,
      documentNumber: number,
    });
    invalid(result);
    assert.equal(result.body.code, 'RECIPIENT_DOCUMENT_INVALID');
  }
  for (const [type, number] of [
    ['DNI', '12345678'],
    ['CE', '123456789'],
    ['PASAPORTE', 'AB123456'],
  ]) {
    const saved = good(
      await submit(owner, {
        ...payload(),
        carrierId: 'marvisur',
        agencyId: 'demo-marvisur',
        documentType: type,
        documentNumber: number,
      }),
      201,
    ).body;
    assert.equal(saved.shipment.documentNumber, undefined);
    assert.ok(saved.whatsapp.message.includes(`🪪 ${type}: ${number}`));
  }
  const delivery = {
    ...deliveryPayload(),
    deliveryZoneId: 'launch-miraflores',
    documentType: 'DNI',
    documentNumber: '12345678',
  };
  const deliveryReceipt = good(await submit(owner, delivery), 201).body;
  assert.doesNotMatch(deliveryReceipt.whatsapp.message, /DNI|12345678/);
  const initial = deliveryReceipt.shipment;
  const internal = good(await api('/api/shipments/' + initial.id, { cookie: owner.cookie })).body
    .shipment;
  assert.equal(internal.documentNumber, null);
  assert.equal(internal.documentType, null);
  assert.equal(internal.deliveryFeeCents, null);
  config.delivery.flatRate = { enabled: true, feeCents: 2000 };
  good(
    await api('/api/tenant', {
      method: 'PATCH',
      cookie: owner.cookie,
      data: { fulfillment: config },
    }),
  );
  const published = good(await api('/api/public/' + owner.tenant.slug)).body.tenant.fulfillment
    .delivery;
  assert.equal(published.flatRate, undefined);
  assert.ok(published.zones.every((z) => !Object.hasOwn(z, 'feeCents')));
  for (const zone of config.delivery.zones) {
    const saved = good(
      await submit(owner, { ...delivery, deliveryZoneId: zone.id, district: zone.district }),
      201,
    ).body;
    assert.equal(saved.shipment.deliveryFeeCents, undefined);
    assert.equal(
      good(await api('/api/shipments/' + saved.shipment.id, { cookie: owner.cookie })).body.shipment
        .deliveryFeeCents,
      2000,
    );
  }
  assert.equal(
    good(await api('/api/shipments/' + initial.id, { cookie: owner.cookie })).body.shipment
      .deliveryFeeCents,
    null,
    'La tarifa nueva no reescribe el pedido histórico.',
  );
  for (const phone of ['000000000', '899222333', '51999222333'])
    invalid(await submit(owner, { ...payload(), phone }));
  invalid(await submit(owner, { ...delivery, deliveryZoneId: 'outside', district: 'Callao' }));
  invalid(await submit(owner, { ...delivery, deliveryAddress: undefined }));
  for (const carriers of [['shalom'], ['marvisur'], ['shalom', 'marvisur'], []]) {
    good(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: owner.cookie,
        data: { enabledCarriers: carriers },
      }),
    );
    const publicForm = good(await api('/api/public/' + owner.tenant.slug)).body;
    assert.deepEqual(publicForm.carriers.map((c) => c.id).sort(), [...carriers].sort());
    if (!carriers.includes('shalom')) invalid(await submit(owner, payload()));
  }
  const configured = good(
    await api('/api/catalog/carriers?scope=configuration', { cookie: owner.cookie }),
  ).body.carriers;
  assert.ok(configured.some((c) => c.id === 'shalom'));
  assert.ok(configured.some((c) => c.id === 'marvisur'));
  good(await api('/api/catalog/carriers?scope=configuration'), 401);
});

test('lanzamiento: API de pago manual no activa por reporte, aísla negocios y aplica vencimiento en acceso y registros', async () => {
  const owner = await register(
    'launch-plan-' + randomUUID() + '@example.test',
    'Negocio prueba suscripción',
    '198.18.247.2',
  );
  const other = await register(
    'launch-other-' + randomUUID() + '@example.test',
    'Otro negocio prueba suscripción',
    '198.18.247.3',
  );
  const request = good(
    await api('/api/billing/requests', {
      method: 'POST',
      cookie: owner.cookie,
      headers: { 'Idempotency-Key': randomUUID() },
      data: { planId: 'pro', months: 1 },
    }),
  ).body;
  const requestId = request.id || request.request?.id;
  assert.ok(requestId);
  good(await api('/api/admin/billing/requests', { cookie: owner.cookie }), 403);
  good(
    await api('/api/billing/requests/' + requestId + '/payment', {
      method: 'POST',
      cookie: other.cookie,
      data: { method: 'yape', reference: 'synthetic-' + randomUUID(), amountCents: 4500 },
    }),
    404,
  );
  good(
    await api('/api/billing/requests/' + requestId + '/payment', {
      method: 'POST',
      cookie: owner.cookie,
      data: { method: 'yape', reference: 'synthetic-' + randomUUID(), amountCents: 4500 },
    }),
  );
  assert.equal(
    good(await api('/api/me', { cookie: owner.cookie })).body.subscription.plan,
    'gratis',
  );
  await sql("UPDATE user SET role='superadmin' WHERE id=" + quoteSql(other.user.id));
  const starts = new Date(Date.now() - 60000).toISOString(),
    ends = new Date(Date.now() + 30 * 86400000).toISOString();
  good(
    await api('/api/admin/billing/requests/' + requestId + '/review', {
      method: 'POST',
      cookie: other.cookie,
      data: {
        decision: 'approve',
        startsAt: starts,
        endsAt: ends,
        note: 'Verificación sintética local',
        confirmedExternally: true,
      },
    }),
  );
  assert.equal(good(await api('/api/me', { cookie: owner.cookie })).body.subscription.plan, 'pro');
  assert.equal(
    Boolean(good(await api('/api/me', { cookie: owner.cookie })).body.subscription.active),
    true,
  );
  const saved = good(await submit(owner, payload()), 201).body.shipment;
  const collaboratorEmail = 'launch-collaborator-' + randomUUID() + '@example.test';
  good(
    await api('/api/users', {
      method: 'POST',
      cookie: owner.cookie,
      data: {
        name: 'Colaborador de prueba manual',
        email: collaboratorEmail,
        password,
        permissions: ['shipments:read'],
      },
    }),
    201,
  );
  await verifyEmail(collaboratorEmail);
  const collaborator = good(
    await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: collaboratorEmail, password },
    }),
  ).cookie;
  good(await api('/api/me', { cookie: collaborator }));

  good(
    await api('/api/admin/billing/periods/' + requestId + '/suspend', {
      method: 'POST',
      cookie: other.cookie,
      data: { note: 'Suspensión sintética de prueba' },
    }),
  );
  assert.equal(
    Boolean(good(await api('/api/me', { cookie: owner.cookie })).body.subscription.active),
    false,
  );
  good(await api('/api/me', { cookie: collaborator }), 403);
  good(await api('/api/shipments', { cookie: collaborator }), 403);
  const blocked = await submit(owner, payload());
  good(blocked, 402);
  assert.equal(blocked.body.code, 'SUBSCRIPTION_INACTIVE');
  good(await api('/api/shipments/' + saved.id, { cookie: owner.cookie }));
  good(await api('/api/shipments/' + saved.id, { cookie: other.cookie }), 404);
  assert.equal(good(await api('/api/billing', { cookie: owner.cookie })).body.requests.length, 1);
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

test(
  'delivery nacional: guarda el país completo, conserva Lima43, separa Callao7 y mantiene tarifas históricas por empresa',
  { timeout: 180000 },
  async (t) => {
    const { PERU_UBIGEO_DISTRICTS, findUbigeo } = await import('../shared/peru-ubigeo.ts');
    const { defaultFulfillment } = await import('../shared/fulfillment.ts');
    const { limaCoverage, coverageKey } = await import('../shared/delivery-coverage.ts');
    const owner = await register(
      'national-delivery-a@example.test',
      'Delivery nacional A',
      '198.19.10.1',
    );
    const other = await register(
      'national-delivery-b@example.test',
      'Delivery nacional B',
      '198.19.10.2',
    );
    const bBefore = good(await api('/api/tenant', { cookie: other.cookie })).body.tenant
      .fulfillment;
    const config = defaultFulfillment();
    config.delivery.enabled = true;
    config.delivery.zones = limaCoverage([]);
    const miraflores = config.delivery.zones.find((row) => row.district === 'Miraflores');
    miraflores.feeCents = 1250;
    const limaSaved = await configure(owner, config, []);
    assert.equal(limaSaved.fulfillment.delivery.zones.length, 43);
    assert.deepEqual(
      good(await api('/api/tenant', { cookie: other.cookie })).body.tenant.fulfillment,
      bBefore,
    );
    const officialZone = (record) => ({
      id: 'pe-' + record.code,
      ubigeo: record.code,
      department: record.department,
      province: record.province,
      district: record.district,
      feeCents: null,
    });
    const retained = new Map(config.delivery.zones.map((row) => [coverageKey(row), row]));
    config.delivery.zones = PERU_UBIGEO_DISTRICTS.map(
      (record) => retained.get(coverageKey(record)) || officialZone(record),
    );
    const callao = config.delivery.zones.find((row) => row.ubigeo === '070101');
    callao.feeCents = 0;
    const jsonBytes = Buffer.byteLength(
      JSON.stringify({ fulfillment: config, enabledCarriers: [] }),
    );
    assert.ok(jsonBytes < 3 * 1024 * 1024);
    const saved = await configure(owner, config, []);
    assert.ok(saved.fulfillment.delivery.zones.length > 100);
    assert.equal(saved.fulfillment.delivery.zones.length, PERU_UBIGEO_DISTRICTS.length);
    assert.deepEqual(
      saved.fulfillment.delivery.zones.find((row) => row.id === miraflores.id),
      miraflores,
    );
    assert.equal(
      saved.fulfillment.delivery.zones.filter((row) => row.ubigeo?.startsWith('0701')).length,
      7,
    );
    for (const code of ['040101', '080101', '130101'])
      assert.ok(saved.fulfillment.delivery.zones.some((row) => row.ubigeo === code));
    const publicConfig = good(await api('/api/public/' + owner.tenant.slug)).body.tenant.fulfillment
      .delivery;
    assert.equal(publicConfig.zones.length, PERU_UBIGEO_DISTRICTS.length);
    assert.equal(publicConfig.flatRate, undefined);
    assert.ok(publicConfig.zones.every((row) => !Object.hasOwn(row, 'feeCents')));
    const buyer = (zone) => ({
      recipientName: 'Comprador sintético nacional',
      phone: '999222333',
      deliveryMethod: 'delivery',
      scheduledDate: localDate(),
      deliveryZoneId: zone.id,
      department: zone.department,
      province: zone.province,
      district: zone.district,
      deliveryAddress: 'Dirección sintética nacional 123',
      privacyAccepted: true,
      website: '',
    });
    const historical = good(await submit(owner, buyer(miraflores)), 201).body.shipment;
    const zero = good(await submit(owner, buyer(callao)), 201).body.shipment;
    assert.equal(
      good(await api('/api/shipments/' + historical.id, { cookie: owner.cookie })).body.shipment
        .deliveryFeeCents,
      1250,
    );
    assert.equal(
      good(await api('/api/shipments/' + zero.id, { cookie: owner.cookie })).body.shipment
        .deliveryFeeCents,
      0,
    );
    good(await api('/api/shipments/' + historical.id, { cookie: other.cookie }), 404);
    const regional = officialZone(findUbigeo('080101'));
    invalid(await submit(other, buyer(regional)));
    const bConfig = defaultFulfillment();
    bConfig.delivery.enabled = true;
    bConfig.delivery.zones = [officialZone(findUbigeo('070101'))];
    await configure(other, bConfig, []);
    invalid(await submit(other, buyer(regional)));
    assert.equal(
      good(await api('/api/tenant', { cookie: owner.cookie })).body.tenant.fulfillment.delivery
        .zones.length,
      PERU_UBIGEO_DISTRICTS.length,
    );
    for (const invalidZone of [
      { ...regional, ubigeo: '999999' },
      { ...regional, district: 'Distrito ajeno al ubigeo' },
      {
        id: 'new-unknown',
        department: 'Departamento inventado',
        province: 'Provincia inventada',
        district: 'Distrito inventado',
        feeCents: null,
      },
    ]) {
      const bad = structuredClone(config);
      bad.delivery.zones = [invalidZone];
      invalid(
        await api('/api/tenant', {
          method: 'PATCH',
          cookie: owner.cookie,
          data: { fulfillment: bad },
        }),
      );
    }
    const duplicate = structuredClone(config);
    duplicate.delivery.zones = [regional, { ...regional, id: 'duplicate-geo' }];
    invalid(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: owner.cookie,
        data: { fulfillment: duplicate },
      }),
    );
    config.delivery.flatRate = { enabled: true, feeCents: 2300 };
    await configure(owner, config, []);
    const newOrder = good(await submit(owner, buyer(regional)), 201).body.shipment;
    assert.equal(Object.hasOwn(newOrder, 'deliveryFeeCents'), false);
    assert.equal(
      good(await api('/api/shipments/' + newOrder.id, { cookie: owner.cookie })).body.shipment
        .deliveryFeeCents,
      2300,
    );
    good(
      await api('/api/shipments/' + historical.id, {
        method: 'PATCH',
        cookie: owner.cookie,
        data: { status: 'preparacion', notes: 'Edición sin recotizar' },
      }),
    );
    const unchanged = good(await api('/api/shipments/' + historical.id, { cookie: owner.cookie }))
      .body.shipment;
    assert.equal(unchanged.deliveryFeeCents, 1250);
    assert.equal(unchanged.deliveryZoneId, miraflores.id);
    assert.equal(unchanged.district, miraflores.district);
    t.diagnostic(
      PERU_UBIGEO_DISTRICTS.length +
        ' zonas guardadas en D1 local; JSON UTF8 ' +
        jsonBytes +
        ' bytes.',
    );
  },
);

test(
  'delivery: desactivar una zona preserva configuración e historia pero rechaza su ID público',
  { timeout: 90000 },
  async () => {
    const { defaultFulfillment } = await import('../shared/fulfillment.ts');
    const owner = await register(
      'disabled-zone@example.test',
      'Cobertura conservada',
      '198.19.11.1',
    );
    const config = defaultFulfillment();
    config.delivery.enabled = true;
    config.delivery.zones = [
      {
        id: 'kept-miraflores',
        ubigeo: '150122',
        department: 'Lima',
        province: 'Lima',
        district: 'Miraflores',
        feeCents: 1250,
      },
      {
        id: 'active-cercado',
        ubigeo: '150101',
        department: 'Lima',
        province: 'Lima',
        district: 'Lima',
        feeCents: null,
      },
    ];
    await configure(owner, config, []);
    const buyer = (zone) => ({
      recipientName: 'Destinatario sintético',
      phone: '999222333',
      deliveryMethod: 'delivery',
      deliveryZoneId: zone.id,
      department: zone.department,
      province: zone.province,
      district: zone.district,
      deliveryAddress: 'Dirección ficticia 123',
      scheduledDate: localDate(),
      privacyAccepted: true,
      website: '',
    });
    const historical = good(await submit(owner, buyer(config.delivery.zones[0])), 201).body
      .shipment;
    config.delivery.zones[0].enabled = false;
    const saved = await configure(owner, config, []);
    assert.deepEqual(saved.fulfillment.delivery.zones[0], config.delivery.zones[0]);
    const publicZones = good(await api('/api/public/' + owner.tenant.slug)).body.tenant.fulfillment
      .delivery.zones;
    assert.deepEqual(
      publicZones.map((zone) => zone.id),
      ['active-cercado'],
    );
    assert.ok(
      publicZones.every(
        (zone) => !Object.hasOwn(zone, 'feeCents') && !Object.hasOwn(zone, 'enabled'),
      ),
    );
    invalid(await submit(owner, buyer(config.delivery.zones[0])));
    const accepted = good(await submit(owner, buyer(config.delivery.zones[1])), 201).body.shipment;
    assert.equal(accepted.deliveryFeeCents, undefined);
    const record = good(await api('/api/shipments/' + accepted.id, { cookie: owner.cookie })).body
      .shipment;
    assert.equal(record.documentNumber, null);
    assert.equal(record.deliveryFeeCents, null);
    const old = good(await api('/api/shipments/' + historical.id, { cookie: owner.cookie })).body
      .shipment;
    assert.equal(old.deliveryFeeCents, 1250);
    assert.equal(old.deliveryZoneId, 'kept-miraflores');
    config.delivery.zones[0].enabled = true;
    await configure(owner, config, []);
    assert.equal(
      good(await api('/api/public/' + owner.tenant.slug)).body.tenant.fulfillment.delivery.zones
        .length,
      2,
    );
  },
);

test(
  'delivery nacional: la ubicación legacy desconocida se puede conservar pero no copiar ni cambiar de geografía',
  { timeout: 90000 },
  async () => {
    const { defaultFulfillment } = await import('../shared/fulfillment.ts');
    const owner = await register(
      'national-legacy-a@example.test',
      'Delivery legacy A',
      '198.19.10.3',
    );
    const other = await register(
      'national-legacy-b@example.test',
      'Delivery legacy B',
      '198.19.10.4',
    );
    const legacy = defaultFulfillment();
    legacy.delivery.enabled = true;
    legacy.delivery.zones = [
      {
        id: 'historical-custom-area',
        department: 'Departamento heredado',
        province: 'Provincia heredada',
        district: 'Zona heredada',
        feeCents: null,
      },
    ];
    // Existing saved configuration is a synthetic fixture in the isolated test database only.
    await sql(
      'UPDATE tenants SET fulfillment_settings=' +
        quoteSql(JSON.stringify(legacy)) +
        ' WHERE id=' +
        quoteSql(owner.tenant.id),
    );
    const existing = good(await api('/api/tenant', { cookie: owner.cookie })).body.tenant
      .fulfillment;
    assert.deepEqual(existing, legacy, 'La lectura no debe sustituir el legado por defaults.');
    legacy.delivery.zones[0].feeCents = 0;
    const saved = await configure(owner, legacy);
    assert.deepEqual(saved.fulfillment.delivery.zones, legacy.delivery.zones);
    assert.equal(Object.hasOwn(saved.fulfillment.delivery.zones[0], 'ubigeo'), false);
    invalid(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: other.cookie,
        data: { fulfillment: legacy },
      }),
    );
    for (const changed of [
      { ...legacy.delivery.zones[0], id: 'new-area-id' },
      { ...legacy.delivery.zones[0], district: 'Zona modificada' },
    ]) {
      const bad = structuredClone(legacy);
      bad.delivery.zones = [changed];
      invalid(
        await api('/api/tenant', {
          method: 'PATCH',
          cookie: owner.cookie,
          data: { fulfillment: bad },
        }),
      );
    }
    assert.deepEqual(
      good(await api('/api/tenant', { cookie: owner.cookie })).body.tenant.fulfillment.delivery
        .zones,
      legacy.delivery.zones,
    );
  },
);

test(
  'delivery nacional: alias históricos no rompen lectura ni guardado y no permiten nuevas duplicaciones',
  { timeout: 90000 },
  async () => {
    const { defaultFulfillment } = await import('../shared/fulfillment.ts');
    const owner = await register(
      'national-alias-owner@example.test',
      'Delivery alias heredados',
      '198.19.10.5',
    );
    const config = defaultFulfillment();
    config.delivery.enabled = true;
    config.delivery.zones = [
      {
        id: 'old-accented',
        department: 'Lima',
        province: 'Lima',
        district: 'Ancón',
        feeCents: null,
      },
      { id: 'old-plain', department: 'Lima', province: 'Lima', district: 'Ancon', feeCents: 0 },
    ];
    await sql(
      'UPDATE tenants SET fulfillment_settings=' +
        quoteSql(JSON.stringify(config)) +
        ' WHERE id=' +
        quoteSql(owner.tenant.id),
    );
    assert.deepEqual(
      good(await api('/api/tenant', { cookie: owner.cookie })).body.tenant.fulfillment,
      config,
    );
    config.delivery.flatRate = { enabled: true, feeCents: 2200 };
    assert.deepEqual(
      (await configure(owner, config)).fulfillment.delivery.zones,
      config.delivery.zones,
    );
    const changed = structuredClone(config);
    changed.delivery.zones.push({
      ...changed.delivery.zones[0],
      id: 'new-duplicate',
      district: 'ANCON',
    });
    invalid(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: owner.cookie,
        data: { fulfillment: changed },
      }),
    );
    const renamed = structuredClone(config);
    renamed.delivery.zones[1].id = 'renamed-copy';
    invalid(
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: owner.cookie,
        data: { fulfillment: renamed },
      }),
    );
    assert.deepEqual(
      good(await api('/api/tenant', { cookie: owner.cookie })).body.tenant.fulfillment,
      config,
    );
  },
);

test(
  'staging restringido conserva verificación y bloquea altas, sesiones, tokens antiguos y formularios de terceros',
  { timeout: 180000 },
  async () => {
    const isolatedHeaders = { 'CF-Connecting-IP': '198.19.77.19' };
    const check = (path, options = {}) =>
      api(path, { ...options, headers: { ...isolatedHeaders, ...options.headers } });
    const foreignSession = good(
      await check('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email: b.user.email, password: 'NuevaClave_RutaNova_2026!' },
      }),
    ).cookie;
    good(
      await check('/api/auth/request-password-reset', {
        method: 'POST',
        data: { email: b.user.email, redirectTo: origin + '/restablecer' },
      }),
    );
    const oldMail = good(await check('/api/dev/mail')).body.messages.find(
      (item) =>
        item.recipient === b.user.email &&
        new URL(item.url).pathname.startsWith('/api/auth/reset-password'),
    );
    assert.ok(oldMail);
    const foreignReset = new URL(oldMail.url).pathname.split('/').pop();
    const jwt = (email, patch = {}) => {
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
        'base64url',
      );
      const payload = Buffer.from(
        JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + 3600, ...patch }),
      ).toString('base64url');
      const raw = header + '.' + payload;
      return raw + '.' + createHmac('sha256', authSecret).update(raw).digest('base64url');
    };
    // Restart only this test's Worker, keeping the isolated synthetic D1 state.
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], { stdio: 'ignore' });
    else worker.kill('SIGTERM');
    worker.stdout.destroy();
    worker.stderr.destroy();
    await delay(700);
    const restrictedConfig = JSON.parse((await import('node:fs')).readFileSync(config, 'utf8'));
    restrictedConfig.vars.STAGING_RESTRICTED = 'true';
    restrictedConfig.vars.STAGING_ALLOWED_EMAIL = a.user.email;
    writeFileSync(config, JSON.stringify(restrictedConfig));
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
      {
        cwd: root,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    for (const stream of [worker.stdout, worker.stderr])
      stream.on('data', (chunk) => {
        output = (output + chunk.toString()).slice(-12000);
      });
    let started = false;
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        if ((await fetch(origin + '/api/health')).ok) {
          started = true;
          break;
        }
      } catch {}
      if (worker.exitCode !== null) throw Error('No inició el Worker local restringido.');
      await delay(500);
    }
    assert.equal(started, true);

    const denied = (result, status = 403) => {
      good(result, status);
      if (status === 403) assert.equal(result.body.code, 'STAGING_ACCESS_RESTRICTED');
    };
    denied(
      await check('/api/register', {
        method: 'POST',
        data: {
          name: 'Tercero sintético',
          email: 'outsider@example.test',
          password,
          businessName: 'Prueba no autorizada',
          phone: '999111222',
          termsAccepted: true,
        },
      }),
    );
    for (const path of ['/sign-in/email', '/send-verification-email', '/request-password-reset'])
      denied(
        await check('/api/auth' + path, {
          method: 'POST',
          data: { email: b.user.email, password, redirectTo: origin + '/restablecer' },
        }),
      );
    for (const path of ['/api/me', '/api/auth/get-session'])
      denied(await check(path, { cookie: foreignSession }));
    for (const path of ['/change-password', '/update-user'])
      denied(
        await check('/api/auth' + path, {
          method: 'POST',
          cookie: foreignSession,
          data: {
            name: 'Rechazado',
            currentPassword: 'NuevaClave_RutaNova_2026!',
            newPassword: password,
          },
        }),
      );
    for (const path of [
      '/api/auth/verify-email?token=' + jwt(b.user.email),
      '/api/auth/verify-email?token=' + jwt(a.user.email, { updateTo: b.user.email }),
      '/api/auth/reset-password/' +
        foreignReset +
        '?callbackURL=' +
        encodeURIComponent(origin + '/restablecer'),
    ])
      denied(await check(path));
    denied(
      await check('/api/auth/reset-password', {
        method: 'POST',
        data: { token: foreignReset, newPassword: password },
      }),
    );
    denied(
      await check('/api/auth/reset-password?token=' + foreignReset, {
        method: 'POST',
        data: { newPassword: password },
      }),
    );

    for (const suffix of ['', '/challenge', '/agencies']) {
      denied(await check('/api/public/' + a.tenant.slug + suffix), 401);
      denied(await check('/api/public/' + a.tenant.slug + suffix, { cookie: foreignSession }));
    }
    denied(
      await check('/api/public/' + a.tenant.slug + '/shipments', {
        method: 'POST',
        data: {},
        headers: { 'Idempotency-Key': randomUUID() },
      }),
      401,
    );

    const owner = good(
      await check('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email: a.user.email, password },
      }),
    ).cookie;
    good(await check('/api/me', { cookie: owner }));
    good(await check('/api/public/' + a.tenant.slug, { cookie: owner }));
    good(await check('/api/public/' + a.tenant.slug + '/challenge', { cookie: owner }));
    denied(await check('/api/public/' + b.tenant.slug, { cookie: owner }));
    const collaborator = await check('/api/users', {
      method: 'POST',
      cookie: owner,
      data: {
        name: 'Colaborador sintético',
        email: 'outsider@example.test',
        password,
        permissions: [],
      },
    });
    assert.ok(collaborator.status >= 400);

    // Activation is still mandatory; legitimate operator tokens still go through Better Auth.
    await sql('UPDATE user SET email_verified=0 WHERE email=' + quoteSql(a.user.email));
    assert.equal((await check('/api/me', { cookie: owner })).body.code, 'EMAIL_NOT_VERIFIED');
    const verified = await check('/api/auth/verify-email?token=' + jwt(a.user.email));
    assert.ok([200, 302, 303].includes(verified.status));
    good(await check('/api/me', { cookie: owner }));
    good(
      await check('/api/auth/request-password-reset', {
        method: 'POST',
        data: { email: a.user.email, redirectTo: origin + '/restablecer' },
      }),
    );
    const mail = good(await check('/api/dev/mail')).body.messages.find(
      (item) =>
        item.recipient === a.user.email &&
        new URL(item.url).pathname.startsWith('/api/auth/reset-password'),
    );
    const reset = new URL(mail.url).pathname.split('/').pop();
    good(
      await check('/api/auth/reset-password', {
        method: 'POST',
        data: { token: reset, newPassword: 'Operador_Pruebas_2026!' },
      }),
    );
    good(await check('/api/me', { cookie: owner }), 401);
    assert.ok(
      (
        await check('/api/auth/reset-password', {
          method: 'POST',
          data: { token: reset, newPassword: password },
        })
      ).status >= 400,
    );
  },
);
