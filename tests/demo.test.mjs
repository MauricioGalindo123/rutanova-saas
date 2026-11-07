import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { demoFetch, prepareDemoInvitation, demoDigest } from '../server/demo.ts';
import { DEMO_SLUG, DEMO_PROFILES, DEMO_ZONE } from '../shared/demo.ts';
const minute = 60000;
function fixture({ production = false, keys = false, verifyFetch } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations-demo/0001_demo.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let args = [];
    return {
      bind(...v) {
        args = v;
        return this;
      },
      async first() {
        return db.prepare(sql).get(...args) || null;
      },
      async all() {
        return { results: db.prepare(sql).all(...args) };
      },
      async run() {
        return { meta: db.prepare(sql).run(...args) };
      },
    };
  };
  const origin = production ? 'https://rutanova-demo.example.test' : 'http://127.0.0.1:5197';
  let now = Date.parse('2026-11-07T15:00:00Z'),
    providerCalls = 0;
  const env = {
    DEMO_DB: { prepare },
    DEMO_ENABLED: 'true',
    ENVIRONMENT: production ? 'production' : 'development',
    DEMO_ORIGIN: origin,
    DEMO_SESSION_SECRET: 'Synthetically_generated_demo_secret_2026_only',
    ...(keys || production
      ? { TURNSTILE_SITE_KEY: 'synthetic-site-key', TURNSTILE_SECRET_KEY: 'synthetic-secret-key' }
      : {}),
    ASSETS: {
      async fetch(request) {
        return new Response(
          new URL(request.url).pathname === '/index.html'
            ? '<html>Isolated demo shell</html>'
            : 'asset',
          {
            headers: {
              'Content-Type':
                new URL(request.url).pathname === '/index.html'
                  ? 'text/html'
                  : 'application/javascript',
            },
          },
        );
      },
    },
  };
  const options = {
    now: () => now,
    verifyFetch: async (...args) => {
      providerCalls++;
      return verifyFetch
        ? verifyFetch(...args)
        : new Response(
            JSON.stringify({
              success: true,
              hostname: new URL(origin).hostname,
              action: 'shipment',
            }),
            { headers: { 'Content-Type': 'application/json' } },
          );
    },
  };
  const request = (
    path,
    { method = 'GET', data, cookie, ip = '198.18.20.1', headers = {}, raw } = {},
  ) =>
    demoFetch(
      new Request(origin + path, {
        method,
        headers: {
          Origin: origin,
          'CF-Connecting-IP': ip,
          ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
        body: raw ?? (data === undefined ? undefined : JSON.stringify(data)),
      }),
      env,
      options,
    );
  async function invite({ hours = 24, ip } = {}) {
    const i = await prepareDemoInvitation({ now, ttlHours: hours });
    db.prepare('INSERT INTO demo_invites(id,tenant_id,created_at,expires_at)VALUES(?,?,?,?)').run(
      i.hash,
      i.tenantId,
      i.createdAt,
      i.expiresAt,
    );
    const response = await request('/api/demo/exchange', {
      method: 'POST',
      data: { invitation: i.token },
      ip,
    });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('Set-Cookie').split(';')[0];
    return { ...i, cookie, response };
  }
  async function challenge(i, ip) {
    const response = await request(`/api/public/${DEMO_SLUG}/challenge`, { cookie: i.cookie, ip });
    assert.equal(response.status, 200);
    return response.json();
  }
  function payload(ticket, profile = DEMO_PROFILES[0]) {
    return {
      demoProfileId: profile.id,
      ...profile,
      department: DEMO_ZONE.department,
      province: DEMO_ZONE.province,
      district: DEMO_ZONE.district,
      deliveryMethod: 'delivery',
      deliveryZoneId: DEMO_ZONE.id,
      scheduledDate: new Date(now + 86400000 - 18000000).toISOString().slice(0, 10),
      privacyAccepted: true,
      formToken: ticket.formToken,
      notes: '',
      website: '',
      documentType: '',
      turnstileToken: keys || production ? 'synthetic-token' : undefined,
    };
  }
  // UI profile IDs are selected separately, not part of an input named id.
  const clean = (data) => {
    const { id, ...v } = data;
    return v;
  };
  async function submit(i, t, { key = crypto.randomUUID(), profile, changes = {}, ip } = {}) {
    return request(`/api/public/${DEMO_SLUG}/shipments`, {
      method: 'POST',
      cookie: i.cookie,
      ip,
      data: { ...clean(payload(t, profile)), ...changes },
      headers: { 'Idempotency-Key': key },
    });
  }
  return {
    db,
    env,
    request,
    invite,
    challenge,
    payload: (t) => clean(payload(t)),
    submit,
    advance: (ms) => (now += ms),
    setTime: (v) => (now = v),
    time: () => now,
    calls: () => providerCalls,
  };
}
async function code(response, status, expected) {
  assert.equal(response.status, status);
  const body = await response.json();
  if (expected) assert.equal(body.code, expected);
  return body;
}
test('demo prepara tokens criptográficos hash-only y TTL máximo24h, esquema no toca tablas SaaS', async () => {
  const f = fixture();
  const a = await prepareDemoInvitation({ now: f.time() }),
    b = await prepareDemoInvitation({ now: f.time() });
  assert.match(a.token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.hash, await demoDigest(a.token));
  assert.notEqual(a.token, b.token);
  assert.equal(a.expiresAt - a.createdAt, 86400000);
  for (const ttlHours of [0, 25, -1, Infinity])
    await assert.rejects(prepareDemoInvitation({ ttlHours }));
  assert.deepEqual(
    f.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name)
      .sort(),
    ['demo_day_usage', 'demo_invites', 'demo_limits', 'demo_meta', 'demo_shipments'],
  );
  assert.throws(() =>
    f.db
      .prepare('INSERT INTO demo_invites(id,created_at,expires_at)VALUES(?,?,?)')
      .run(a.hash, 1, 86400002),
  );
});
test('shell abre sin BasicAuth; configuración/sesión requieren invitación y rutas privadas nunca caen en SPA', async () => {
  const f = fixture();
  const shell = await f.request('/form/rutanova-demo');
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.has('WWW-Authenticate'), false);
  assert.match(await shell.text(), /Isolated demo/);
  for (const path of [
    '/api/demo/session',
    '/api/public/rutanova-demo',
    '/api/public/rutanova-demo/challenge',
    '/api/public/rutanova-demo/agencies',
  ])
    await code(await f.request(path), 401, 'DEMO_INVITATION_REQUIRED');
  for (const path of [
    '/app',
    '/login',
    '/registro',
    '/api/me',
    '/api/admin/tenants',
    '/api/shipments',
    '/api/exports/shipments.xlsx',
    '/api/auth/get-session',
    '/api/public/other-tenant',
    '/form/other-tenant',
    '/assets/leak.js.map',
  ]) {
    const response = await f.request(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.has('WWW-Authenticate'), false);
  }
  assert.equal((await f.request('/form/rutanova-demo?invite=bad')).status, 404);
  f.env.ASSETS = {
    async fetch() {
      return new Response('<html>SPA fallback</html>', {
        headers: { 'Content-Type': 'text/html' },
      });
    },
  };
  assert.equal((await f.request('/assets/private-module.js')).status, 404);
});
test('canje único, cookie host-only y secreto independiente; replay/forjado/expirado/revocado fallan', async () => {
  const f = fixture({ production: true });
  const i = await f.invite();
  const cookie = i.response.headers.get('Set-Cookie');
  assert.match(cookie, /^__Host-rutanova-demo=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /Path=\//);
  assert.doesNotMatch(cookie, /Domain=/i);
  assert.equal(
    (await (await f.request('/api/demo/session', { cookie: i.cookie })).json()).remaining,
    5,
  );
  await code(
    await f.request('/api/demo/exchange', { method: 'POST', data: { invitation: i.token } }),
    401,
  );
  await code(
    await f.request('/api/demo/exchange', { method: 'POST', data: { invitation: 'X'.repeat(43) } }),
    401,
  );
  f.db.prepare('UPDATE demo_invites SET revoked_at=? WHERE id=?').run(f.time(), i.hash);
  await code(await f.request('/api/demo/session', { cookie: i.cookie }), 401);
  assert.equal(
    JSON.stringify(f.db.prepare('SELECT * FROM demo_invites').all()).includes(i.token),
    false,
  );
  const b = await f.invite({ ip: '198.18.20.2', hours: 1 });
  f.advance(3600001);
  await code(await f.request('/api/demo/session', { cookie: b.cookie, ip: '198.18.20.2' }), 401);
});
test('cookies duplicadas o de staging y configuración insegura no autorizan demo', async () => {
  const f = fixture();
  const i = await f.invite();
  await code(await f.request('/api/demo/session', { cookie: i.cookie + '; ' + i.cookie }), 401);
  await code(
    await f.request('/api/demo/session', { cookie: 'rutanova.session_token=synthetic' }),
    401,
  );
  for (const change of [
    { DEMO_ENABLED: 'false' },
    { ENVIRONMENT: 'production' },
    { DEMO_SESSION_SECRET: 'short' },
    { DEMO_ORIGIN: 'https://another.example.test' },
    { DB: {} },
    { BETTER_AUTH_SECRET: 'synthetic' },
  ]) {
    const old = { ...f.env };
    Object.assign(f.env, change);
    assert.equal((await f.request('/api/demo/session', { cookie: i.cookie })).status, 503);
    for (const key of Object.keys(f.env)) delete f.env[key];
    Object.assign(f.env, old);
  }
});
test('PublicForm obtiene solo fixtures sintéticos, sin tarifas, correo, WhatsApp ni agencias reales', async () => {
  const f = fixture();
  const i = await f.invite();
  const data = await (await f.request('/api/public/rutanova-demo', { cookie: i.cookie })).json();
  assert.equal(data.tenant.slug, DEMO_SLUG);
  assert.deepEqual(data.carriers, []);
  assert.deepEqual(data.agencies, []);
  assert.equal(data.tenant.fulfillment.whatsapp.enabled, false);
  assert.equal(data.tenant.fulfillment.delivery.zones[0].feeCents, undefined);
  assert.equal(data.tenant.publicContact.whatsapp, null);
  assert.deepEqual(data.demo.profiles, DEMO_PROFILES);
  assert.equal(data.submissionProtection.turnstileSiteKey, null);
  assert.equal(data.tenant.phone, '');
});
test('registro sintético válido, reintento idempotente y nonce de un solo uso conservan cupo', async () => {
  const f = fixture();
  const i = await f.invite();
  const t = await f.challenge(i),
    key = crypto.randomUUID();
  await code(await f.submit(i, t, { key }), 422, 'FORM_TOO_FAST');
  f.advance(1100);
  const first = await code(await f.submit(i, t, { key }), 201);
  const again = await code(await f.submit(i, t, { key }), 200);
  assert.equal(first.shipment.reference, again.shipment.reference);
  assert.equal(first.whatsapp.enabled, false);
  assert.equal(first.whatsapp.url, null);
  assert.equal(f.db.prepare('SELECT used FROM demo_invites WHERE id=?').get(i.hash).used, 1);
  assert.equal(f.db.prepare('SELECT count(*) n FROM demo_shipments').get().n, 1);
  await code(await f.submit(i, t, { key, profile: DEMO_PROFILES[1] }), 409, 'IDEMPOTENCY_CONFLICT');
  await code(await f.submit(i, t), 409, 'FORM_TOKEN_REPLAY');
  assert.equal(f.calls(), 0);
});
test('servidor rechaza datos reales, campos inyectados, documentos, precios y perfil mixto', async () => {
  const f = fixture();
  const i = await f.invite(),
    t = await f.challenge(i);
  f.advance(1100);
  for (const changes of [
    { recipientName: 'Persona real' },
    { phone: '999123456' },
    { deliveryAddress: 'Una dirección real' },
    { deliveryReference: 'Referencia personal' },
    { notes: 'datos privados' },
    { documentType: 'DNI', documentNumber: '12345678' },
    { deliveryFeeCents: 0 },
    { tenantId: 'other' },
    { carrierId: 'shalom', agencyId: 'real' },
    { demoProfileId: 'demo-b' },
    { department: 'AREQUIPA' },
    { privacyAccepted: false },
  ]) {
    f.advance(60000);
    await code(await f.submit(i, t, { changes }), 422, 'DEMO_DATA_INVALID');
  }
  assert.equal(f.db.prepare('SELECT count(*) n FROM demo_shipments').get().n, 0);
});
test('tickets están firmados, ligados a invitación/IP, vencen y se verifica antes de guardar', async () => {
  const f = fixture();
  const a = await f.invite(),
    b = await f.invite({ ip: '198.18.20.2' }),
    t = await f.challenge(a);
  f.advance(1100);
  await code(
    await f.submit(a, t, { changes: { formToken: t.formToken.slice(0, -1) + 'x' } }),
    422,
    'FORM_TOKEN_INVALID',
  );
  await code(await f.submit(b, t, { ip: '198.18.20.2' }), 422, 'FORM_TOKEN_INVALID');
  await code(await f.submit(a, t, { ip: '198.18.20.3' }), 422, 'FORM_TOKEN_INVALID');
  f.advance(1800000);
  await code(await f.submit(a, t), 422, 'FORM_TOKEN_INVALID');
  assert.equal(f.db.prepare('SELECT count(*) n FROM demo_shipments').get().n, 0);
});
test('revocación/expiración se comprueban también antes de devolver un reintento guardado', async () => {
  const f = fixture();
  const a = await f.invite(),
    t = await f.challenge(a),
    key = crypto.randomUUID();
  f.advance(1100);
  await code(await f.submit(a, t, { key }), 201);
  f.db.prepare('UPDATE demo_invites SET revoked_at=? WHERE id=?').run(f.time(), a.hash);
  await code(await f.submit(a, t, { key }), 401, 'DEMO_INVITATION_REQUIRED');
  const b = await f.invite({ hours: 1, ip: '198.18.20.2' }),
    tb = await f.challenge(b, '198.18.20.2');
  f.advance(1100);
  await code(await f.submit(b, tb, { key, ip: '198.18.20.2' }), 201);
  f.advance(3600000);
  await code(await f.submit(b, tb, { key, ip: '198.18.20.2' }), 401);
});
test('concurrencia limita cinco solicitudes por invitación sin dobles consumos', async () => {
  const f = fixture();
  const a = await f.invite();
  const tickets = [];
  for (let i = 0; i < 10; i++) tickets.push(await f.challenge(a));
  f.advance(1100);
  const responses = await Promise.all(tickets.map((t) => f.submit(a, t)));
  assert.equal(responses.filter((r) => r.status === 201).length, 5);
  assert.equal(responses.filter((r) => r.status === 429).length, 5);
  assert.equal(f.db.prepare('SELECT used FROM demo_invites WHERE id=?').get(a.hash).used, 5);
  assert.equal(f.db.prepare('SELECT SUM(used) n FROM demo_day_usage').get().n, 5);
  assert.equal(
    (await (await f.request('/api/demo/session', { cookie: a.cookie })).json()).remaining,
    0,
  );
});
test('cupo global veinte/día es atómico entre invitaciones y se renueva con el día de Lima', async () => {
  const f = fixture();
  for (let index = 0; index < 4; index++) {
    const ip = '198.18.21.' + (index + 1),
      a = await f.invite({ ip });
    for (let n = 0; n < 5; n++) {
      const t = await f.challenge(a, ip);
      f.advance(1100);
      await code(await f.submit(a, t, { ip }), 201);
    }
  }
  const ip = '198.18.22.1',
    a = await f.invite({ ip });
  const t = await f.challenge(a, ip);
  f.advance(1100);
  await code(await f.submit(a, t, { ip }), 429, 'DEMO_QUOTA_EXHAUSTED');
  assert.equal(f.db.prepare('SELECT SUM(used) n FROM demo_day_usage').get().n, 20);
  f.advance(86400000);
  const b = await f.invite({ ip }),
    tb = await f.challenge(b, ip);
  f.advance(1100);
  await code(await f.submit(b, tb, { ip }), 201);
  assert.equal(f.db.prepare('SELECT SUM(used) n FROM demo_day_usage').get().n, 21);
});
test('rate limit por IP y global almacena solo claves derivadas y no excede presupuesto de escritura', async () => {
  const f = fixture();
  for (let n = 0; n < 5; n++)
    await code(
      await f.request('/api/demo/exchange', {
        method: 'POST',
        data: { invitation: 'X'.repeat(43) },
      }),
      401,
    );
  await code(
    await f.request('/api/demo/exchange', { method: 'POST', data: { invitation: 'X'.repeat(43) } }),
    429,
    'DEMO_RATE_LIMIT',
  );
  const rows = f.db.prepare('SELECT id,count,expires_at FROM demo_limits').all();
  assert.ok(rows.every((r) => !r.id.includes('198.18') && /^[A-Za-z0-9_-]{43}$/.test(r.id)));
  assert.ok(rows.every((r) => r.count <= 1000));
  f.advance(900000);
  await code(
    await f.request('/api/demo/exchange', { method: 'POST', data: { invitation: 'X'.repeat(43) } }),
    401,
  );
});
test('origen, tipo y tamaño se validan sin exponer cabeceras sensibles ni admitir APIs administrativas', async () => {
  const f = fixture();
  const i = await f.invite();
  for (const headers of [
    { Origin: 'https://evil.example.test' },
    { Origin: '' },
    { 'Sec-Fetch-Site': 'cross-site' },
  ])
    await code(
      await f.request('/api/demo/exchange', {
        method: 'POST',
        data: { invitation: i.token },
        headers,
      }),
      403,
    );
  await code(
    await f.request('/api/demo/exchange', {
      method: 'POST',
      raw: '{}',
      headers: { 'Content-Type': 'text/plain' },
    }),
    415,
  );
  await code(
    await f.request('/api/demo/exchange', {
      method: 'POST',
      raw: 'x'.repeat(16385),
      headers: { 'Content-Type': 'application/json' },
    }),
    413,
  );
  await code(
    await f.request('/api/demo/exchange', {
      method: 'POST',
      raw: '{bad',
      headers: { 'Content-Type': 'application/json' },
    }),
    422,
  );
  assert.equal((await f.request('/api/demo/session', { method: 'POST', data: {} })).status, 405);
  const response = await f.request('/api/demo/session');
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal(response.headers.has('WWW-Authenticate'), false);
});
test('Turnstile usa Siteverify real por defecto; dobles explícitos validan hostname/action sin fuga', async () => {
  let received;
  const f = fixture({
    production: true,
    verifyFetch: async (url, options) => {
      received = { url, payload: new URLSearchParams(options.body) };
      return new Response(
        JSON.stringify({
          success: true,
          hostname: 'rutanova-demo.example.test',
          action: 'shipment',
        }),
      );
    },
  });
  const i = await f.invite(),
    t = await f.challenge(i);
  f.advance(1100);
  await code(await f.submit(i, t), 201);
  assert.equal(f.calls(), 1);
  assert.equal(received.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  assert.equal(received.payload.get('response'), 'synthetic-token');
  assert.match(received.payload.get('idempotency_key'), /^[0-9a-f-]{36}$/);
  for (const result of [
    { success: false },
    { success: true, hostname: 'evil.example.test', action: 'shipment' },
    { success: true, hostname: 'rutanova-demo.example.test', action: 'login' },
  ]) {
    const g = fixture({
      production: true,
      verifyFetch: async () => new Response(JSON.stringify(result)),
    });
    const a = await g.invite(),
      ta = await g.challenge(a);
    g.advance(1100);
    const response = await g.submit(a, ta);
    await code(response, 422, 'CHALLENGE_INVALID');
    assert.equal(g.db.prepare('SELECT COUNT(*) n FROM demo_shipments').get().n, 0);
  }
  const absent = fixture({ production: true });
  delete absent.env.TURNSTILE_SECRET_KEY;
  assert.equal((await absent.request('/form/rutanova-demo')).status, 503);
});
test('revocación concurrente durante Siteverify impide el INSERT y no consume cupo', async () => {
  let f;
  f = fixture({
    production: true,
    verifyFetch: async () => {
      f.db.prepare('UPDATE demo_invites SET revoked_at=?').run(f.time());
      return new Response(
        JSON.stringify({
          success: true,
          hostname: 'rutanova-demo.example.test',
          action: 'shipment',
        }),
      );
    },
  });
  const a = await f.invite(),
    t = await f.challenge(a);
  f.advance(1100);
  await code(await f.submit(a, t), 401, 'DEMO_INVITATION_REQUIRED');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM demo_shipments').get().n, 0);
});

test('sesión está ligada al secreto exclusivo: rotarlo invalida el cookie sin reutilizar credenciales', async () => {
  const f = fixture();
  const i = await f.invite();
  f.env.DEMO_SESSION_SECRET = 'Another_exclusive_synthetic_secret_2026_rotated';
  await code(
    await f.request('/api/demo/session', { cookie: i.cookie }),
    401,
    'DEMO_INVITATION_REQUIRED',
  );
});
test('reintentos concurrentes idénticos crean una sola fila y consumen un solo cupo', async () => {
  const f = fixture();
  const a = await f.invite(),
    t = await f.challenge(a),
    key = crypto.randomUUID();
  f.advance(1100);
  const responses = await Promise.all(Array.from({ length: 8 }, () => f.submit(a, t, { key })));
  assert.equal(responses.filter((r) => r.status === 201).length, 1);
  assert.equal(responses.filter((r) => r.status === 200).length, 7);
  const bodies = await Promise.all(responses.map((r) => r.json()));
  assert.equal(new Set(bodies.map((b) => b.shipment.reference)).size, 1);
  assert.equal(f.db.prepare('SELECT used FROM demo_invites WHERE id=?').get(a.hash).used, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM demo_shipments').get().n, 1);
});
test('si vence invitación durante Siteverify no se guarda ni se consume el cupo', async () => {
  let f;
  f = fixture({
    production: true,
    verifyFetch: async () => {
      f.advance(3000);
      return new Response(
        JSON.stringify({
          success: true,
          hostname: 'rutanova-demo.example.test',
          action: 'shipment',
        }),
      );
    },
  });
  const a = await f.invite({ hours: 0.001 }),
    t = await f.challenge(a);
  f.advance(1100);
  await code(await f.submit(a, t), 401, 'DEMO_INVITATION_REQUIRED');
  assert.equal(f.db.prepare('SELECT used FROM demo_invites WHERE id=?').get(a.hash).used, 0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM demo_shipments').get().n, 0);
});
test('corte local se revalida después de Siteverify para evitar registrar fuera de hora', async () => {
  let f;
  f = fixture({
    production: true,
    verifyFetch: async () => {
      f.advance(2000);
      return new Response(
        JSON.stringify({
          success: true,
          hostname: 'rutanova-demo.example.test',
          action: 'shipment',
        }),
      );
    },
  });
  f.setTime(Date.parse('2026-11-07T04:58:58Z'));
  const a = await f.invite(),
    t = await f.challenge(a);
  f.advance(1100);
  await code(
    await f.submit(a, t, { changes: { scheduledDate: '2026-11-06' } }),
    422,
    'DATE_UNAVAILABLE',
  );
  assert.equal(f.calls(), 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM demo_shipments').get().n, 0);
});
