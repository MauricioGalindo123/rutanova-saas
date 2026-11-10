import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagingGate, privateStagingResponse } from '../server/staging-gate.ts';
const env = {
  ENVIRONMENT: 'production',
  STAGING_RESTRICTED: 'true',
  STAGING_ALLOWED_EMAIL: 'owner@example.test',
  STAGING_HTTP_GATE: 'true',
  STAGING_HTTP_PASSWORD: 'synthetic-private-password-with-more-than-32-characters',
};
const base = 'https://rutanova-staging.tiendamm.workers.dev';
const basic = (email = env.STAGING_ALLOWED_EMAIL, password = env.STAGING_HTTP_PASSWORD) =>
  'Basic ' + Buffer.from(email + ':' + password).toString('base64');
test('gate rechaza documentos, mapa, assets, formularios y API antes de servirlos, incluso HEAD/OPTIONS', async () => {
  for (const path of [
    '/',
    '/form/synthetic',
    '/assets/app.js',
    '/rutanova-mapa-integrado.webp',
    '/api/health',
    '/favicon.ico',
  ])
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const response = await stagingGate(new Request(base + path, { method }), env);
      assert.equal(response.status, 401);
      assert.match(response.headers.get('www-authenticate'), /^Basic /);
      assert.match(response.headers.get('cache-control'), /no-store/);
      if (method === 'HEAD') assert.equal(await response.text(), '');
    }
});
test('gate solo admite pareja exacta, no cookies, bearer, query ni encabezados malformados', async () => {
  for (const auth of [
    '',
    basic('other@example.test'),
    basic(undefined, 'wrong'),
    'Bearer synthetic',
    'Basic !!!',
    'Basic ' + Buffer.from('without-colon').toString('base64'),
  ]) {
    const response = await stagingGate(
      new Request(base + '/?token=synthetic', {
        headers: { Authorization: auth, Cookie: 'session=synthetic' },
      }),
      env,
    );
    assert.equal(response.status, 401);
  }
  assert.equal(
    await stagingGate(new Request(base, { headers: { Authorization: basic() } }), env),
    null,
  );
});
test('producción falla cerrada sin gate, correo o contraseña y rechaza HTTP', async () => {
  for (const patch of [
    { STAGING_HTTP_GATE: undefined },
    { STAGING_HTTP_PASSWORD: undefined },
    { STAGING_HTTP_PASSWORD: 'short' },
    { STAGING_ALLOWED_EMAIL: '' },
    { STAGING_RESTRICTED: 'false' },
  ])
    assert.equal((await stagingGate(new Request(base), { ...env, ...patch })).status, 503);
  assert.equal(
    (
      await stagingGate(
        new Request('http://example.test', { headers: { Authorization: basic() } }),
        env,
      )
    ).status,
    403,
  );
  assert.equal(
    await stagingGate(
      new Request('http://localhost:8793', { headers: { Authorization: basic() } }),
      { ...env, ENVIRONMENT: 'development' },
    ),
    null,
  );
  assert.equal(
    await stagingGate(new Request('http://localhost:8787'), { ENVIRONMENT: 'development' }),
    null,
  );
});
test('respuestas autorizadas conservan cookies y cuerpo, pero nunca caché pública', async () => {
  const original = new Response('private', {
    headers: { 'Set-Cookie': 'synthetic=1; HttpOnly', 'Cache-Control': 'public,max-age=300' },
  });
  const response = privateStagingResponse(original, env);
  assert.equal(await response.text(), 'private');
  assert.equal(response.headers.get('set-cookie'), 'synthetic=1; HttpOnly');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('vary'), /Authorization/);
});

test('geolocalización sólo se permite en documentos del formulario tras el gate; APIs/admin y errores siguen bloqueados', () => {
  for (const path of [
    '/',
    '/login',
    '/app',
    '/api/public/synthetic/agencies',
    '/form/encoded%2Fother',
  ]) {
    const response = privateStagingResponse(
      new Response('private', { headers: { 'Content-Type': 'text/html' } }),
      env,
      new Request('https://rutanova-staging.tiendamm.workers.dev' + path),
    );
    assert.match(response.headers.get('Permissions-Policy'), /geolocation=\(\)/);
  }
  const form = privateStagingResponse(
    new Response('<html></html>', { headers: { 'Content-Type': 'text/html;charset=utf-8' } }),
    env,
    new Request('https://rutanova-staging.tiendamm.workers.dev/form/synthetic'),
  );
  assert.match(form.headers.get('Permissions-Policy'), /geolocation=\(self\)/);
  assert.match(form.headers.get('Cache-Control'), /no-store/);
  const denied = privateStagingResponse(
    new Response('denied', { status: 401, headers: { 'Content-Type': 'text/html' } }),
    env,
    new Request('https://rutanova-staging.tiendamm.workers.dev/form/synthetic'),
  );
  assert.match(denied.headers.get('Permissions-Policy'), /geolocation=\(\)/);
});
