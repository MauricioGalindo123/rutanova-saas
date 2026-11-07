import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { Hono } from 'hono';
const local = new URL('../', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (
      context.parentURL?.startsWith(local) &&
      /^\.\.?\//.test(specifier) &&
      !/\.[^/]+$/.test(specifier)
    )
      return next(specifier + '.ts', context);
    return next(specifier, context);
  },
});
const {
  reserveAuthMail,
  limitSignInAccount,
  registrationReply,
  normalizeSignInFailure,
  passwordChangeBody,
  securePasswordChange,
} = await import('../server/auth-guards.ts');
function fixture(environment = 'production', restricted = true) {
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE rate_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires_at INTEGER NOT NULL)',
  );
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
    };
  };
  const env = {
    DB: { prepare },
    ENVIRONMENT: environment,
    STAGING_RESTRICTED: restricted ? 'true' : 'false',
    BETTER_AUTH_SECRET: 'Exclusive_synthetic_auth_rate_budget_key_2026',
  };
  const app = new Hono();
  app.post('/reserve/:action', async (c) => {
    const data = await c.req.json();
    await reserveAuthMail(c, c.req.param('action'), data.email);
    return c.json({ accepted: true });
  });
  app.post('/login', async (c) => {
    const data = await c.req.json();
    await limitSignInAccount(c, data.email);
    return c.json({ accepted: true });
  });
  const request = (path, { email = 'synthetic@example.test', ip = '198.18.1.1' } = {}) =>
    app.request(
      'https://auth.example.test' + path,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
        body: JSON.stringify({ email }),
      },
      env,
    );
  return { db, env, request };
}
test('correo por destinatario y acción se limita entre IPs y normaliza mayúsculas/espacios', async () => {
  const f = fixture();
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await f.request('/reserve/verification', {
          email: i % 2 ? ' SYNTHETIC@example.test ' : 'synthetic@example.test',
          ip: '198.18.1.' + (i + 1),
        })
      ).status,
      200,
    );
  const denied = await f.request('/reserve/verification', { ip: '198.18.99.99' });
  assert.equal(denied.status, 429);
  assert.equal((await denied.json()).code, 'RATE_LIMITED');
  assert.equal((await f.request('/reserve/reset', { ip: '198.18.99.99' })).status, 200);
});
test('cuota de destinatario agotada no consume más reservas globales', async () => {
  const f = fixture();
  for (let i = 0; i < 3; i++) await f.request('/reserve/reset');
  const countsBefore = f.db.prepare('SELECT count FROM rate_limits ORDER BY count').all();
  assert.equal(countsBefore.filter((r) => r.count === 3).length, 2);
  for (let i = 0; i < 4; i++)
    assert.equal((await f.request('/reserve/reset', { ip: '198.18.2.' + i })).status, 429);
  assert.deepEqual(
    f.db.prepare('SELECT count FROM rate_limits ORDER BY count').all(),
    countsBefore,
  );
});
test('registro e invitación de colaborador no consumen el límite de reenvío por destinatario', async () => {
  const f = fixture();
  assert.equal((await f.request('/reserve/register')).status, 200);
  assert.equal((await f.request('/reserve/collaborator')).status, 200);
  for (let i = 0; i < 3; i++) assert.equal((await f.request('/reserve/verification')).status, 200);
  assert.equal((await f.request('/reserve/verification')).status, 429);
});
test('staging reserva como máximo20 correos al día globalmente, atómico y entre acciones/IPs', async () => {
  const f = fixture();
  const responses = await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      f.request('/reserve/' + (i % 2 ? 'register' : 'collaborator'), {
        email: `synthetic-${i}@example.test`,
        ip: `198.18.3.${i + 1}`,
      }),
    ),
  );
  assert.equal(responses.filter((r) => r.status === 200).length, 20);
  assert.equal(responses.filter((r) => r.status === 429).length, 10);
  assert.deepEqual(
    f.db
      .prepare('SELECT count FROM rate_limits')
      .all()
      .map((r) => r.count),
    [20],
  );
});
test('presupuesto prod general80 y desarrollo1000 conservan límites explícitos sin servicios externos', async () => {
  const production = fixture('production', false);
  for (let i = 0; i < 80; i++)
    assert.equal(
      (
        await production.request('/reserve/register', {
          email: `synthetic-${i}@example.test`,
          ip: `198.18.4.${(i % 250) + 1}`,
        })
      ).status,
      200,
    );
  assert.equal((await production.request('/reserve/register', { ip: '198.18.5.1' })).status, 429);
  const development = fixture('development', true);
  for (let i = 0; i < 1000; i++)
    assert.equal(
      (await development.request('/reserve/register', { ip: `198.18.6.${(i % 250) + 1}` })).status,
      200,
    );
  assert.equal((await development.request('/reserve/register')).status, 429);
});
test('signin cuenta máximo10/15min independientemente de IP y correo desconocido', async () => {
  const f = fixture();
  for (let i = 0; i < 10; i++)
    assert.equal(
      (
        await f.request('/login', {
          email: i % 2 ? ' SYNTHETIC@example.test ' : 'synthetic@example.test',
          ip: `198.18.7.${i + 1}`,
        })
      ).status,
      200,
    );
  assert.equal((await f.request('/login', { ip: '198.18.8.1' })).status, 429);
  assert.equal(
    (await f.request('/login', { email: 'another-unknown@example.test', ip: '198.18.8.1' })).status,
    200,
  );
});
test('claves persistidas son hashes; no conservan email, IP ni nombres de acciones', async () => {
  const f = fixture();
  await f.request('/reserve/verification');
  await f.request('/login');
  const keys = f.db
    .prepare('SELECT key FROM rate_limits')
    .all()
    .map((r) => r.key);
  assert.ok(keys.length === 3 && keys.every((key) => /^[0-9a-f]{64}$/.test(key)));
  assert.ok(!JSON.stringify(keys).includes('synthetic@example.test'));
  assert.ok(!JSON.stringify(keys).includes('198.18'));
});
test('respuesta de registro omite diferencias de envío y no añade sesión ni datos privados', () => {
  assert.deepEqual(registrationReply('synthetic@example.test'), {
    requiresVerification: true,
    email: 'synthetic@example.test',
  });
  assert.equal(Object.hasOwn(registrationReply('synthetic@example.test'), 'emailDelivered'), false);
});
test('credenciales erróneas y correo sin activar comparten status/body sincookies ni pistas del proveedor', async () => {
  const bodies = [];
  for (const status of [401, 403]) {
    const response = normalizeSignInFailure(
      new Response(
        JSON.stringify({ code: status === 401 ? 'BAD_PASSWORD' : 'EMAIL_NOT_VERIFIED' }),
        {
          status,
          headers: {
            'Set-Cookie': 'sensitive-session=do-not-copy',
            Location: '/private',
            'WWW-Authenticate': 'Basic',
            'X-Better-Auth-Error': 'sensitive',
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Strict-Transport-Security': 'max-age=31536000',
            'X-Request-Id': 'synthetic-request',
            Vary: 'Origin',
          },
        },
      ),
    );
    assert.equal(response.status, 401);
    assert.equal(response.headers.has('Set-Cookie'), false);
    assert.equal(response.headers.has('Location'), false);
    assert.equal(response.headers.has('WWW-Authenticate'), false);
    assert.equal(response.headers.has('X-Better-Auth-Error'), false);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Cross-Origin-Resource-Policy'), 'same-origin');
    assert.equal(response.headers.get('X-Request-Id'), 'synthetic-request');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    bodies.push(await response.json());
  }
  assert.deepEqual(bodies[0], bodies[1]);
  assert.equal(bodies[0].code, 'LOGIN_FAILED');
  for (const status of [200, 400, 422, 429, 503]) {
    const response = new Response('unchanged', { status });
    assert.equal(normalizeSignInFailure(response), response);
  }
});
test('cambio de contraseña fuerza revocar sesiones y conserva autenticación/cuerpo original sin modificarlo', async () => {
  for (const flag of [undefined, false, true]) {
    const original = new Request('https://auth.example.test/api/auth/change-password', {
      method: 'POST',
      headers: {
        Cookie: 'synthetic-cookie',
        'Content-Type': 'application/json',
        Origin: 'https://auth.example.test',
        'X-Request-Id': 'synthetic',
      },
      body: JSON.stringify({
        currentPassword: 'synthetic-old',
        newPassword: 'synthetic-new',
        ...(flag === undefined ? {} : { revokeOtherSessions: flag }),
      }),
    });
    const result = await passwordChangeBody(original);
    assert.deepEqual(await result.json(), {
      currentPassword: 'synthetic-old',
      newPassword: 'synthetic-new',
      revokeOtherSessions: true,
    });
    assert.equal(result.headers.get('Cookie'), 'synthetic-cookie');
    assert.equal(result.headers.get('Origin'), 'https://auth.example.test');
    assert.equal(result.headers.get('Content-Length'), null);
    assert.equal((await original.json()).revokeOtherSessions, flag);
  }
  assert.equal(securePasswordChange, passwordChangeBody);
  for (const raw of ['{bad', 'null', '[]', '"not-an-object"'])
    await assert.rejects(
      passwordChangeBody(
        new Request('https://auth.example.test/api/auth/change-password', {
          method: 'POST',
          body: raw,
        }),
      ),
      /AUTH_JSON_INVALID/,
    );
});
