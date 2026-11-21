import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile } from '../server/turnstile.ts';

const env = {
  ENVIRONMENT: 'production',
  TURNSTILE_SITE_KEY: 'synthetic-site-key',
  TURNSTILE_SECRET_KEY: 'synthetic-private-key',
};
const context = {
  expectedHostname: 'rutanova-staging.tiendamm.workers.dev',
  idempotencyKey: 'c4ec075a-022c-4df0-a5e2-6048d9bacd12',
  remoteIp: '192.0.2.1',
};
const valid = { success: true, hostname: context.expectedHostname, action: 'shipment' };
const reply = (result) => async () => Response.json(result);
const noNetwork = async () => {
  throw Error('No debe realizar una petición.');
};

test('Turnstile de registro exige action registration y no acepta tokens de envíos', async () => {
  const registration = { ...context, expectedAction: 'registration' };
  assert.equal(
    await verifyTurnstile(
      env,
      'synthetic-token',
      registration,
      reply({ ...valid, action: 'registration' }),
    ),
    null,
  );
  assert.equal(
    (await verifyTurnstile(env, 'synthetic-token', registration, reply(valid))).code,
    'CHALLENGE_INVALID',
  );
});

test('Turnstile usa Siteverify backend con secreto, token, nonce e IP; no devuelve datos privados', async () => {
  let calls = 0;
  const result = await verifyTurnstile(env, 'synthetic-token', context, async (url, options) => {
    calls++;
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'manual');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(Object.fromEntries(options.body), {
      secret: env.TURNSTILE_SECRET_KEY,
      response: 'synthetic-token',
      idempotency_key: context.idempotencyKey,
      remoteip: '192.0.2.1',
    });
    return Response.json(valid);
  });
  assert.equal(calls, 1);
  assert.equal(result, null);
});

test('producción rechaza ambas claves ausentes, configuración parcial y entorno indefinido', async () => {
  for (const patch of [
    { TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined },
    { TURNSTILE_SITE_KEY: undefined },
    { TURNSTILE_SECRET_KEY: undefined },
    { ENVIRONMENT: undefined, TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined },
  ]) {
    const result = await verifyTurnstile(
      { ...env, ...patch },
      'synthetic-token',
      context,
      noNetwork,
    );
    assert.equal(result.status, 503);
    assert.equal(result.code, 'CHALLENGE_NOT_CONFIGURED');
  }
});

test('solo desarrollo explícito permite omitir ambas claves; configuración parcial sigue bloqueada', async () => {
  assert.equal(
    await verifyTurnstile({ ENVIRONMENT: 'development' }, undefined, context, noNetwork),
    null,
  );
  assert.equal(
    (
      await verifyTurnstile(
        { ...env, ENVIRONMENT: 'development', TURNSTILE_SECRET_KEY: undefined },
        undefined,
        context,
        noNetwork,
      )
    ).code,
    'CHALLENGE_NOT_CONFIGURED',
  );
});

test('tokens ausentes, vacíos o demasiado largos se rechazan antes de llamar al proveedor', async () => {
  for (const token of [undefined, '', '   ']) {
    const result = await verifyTurnstile(env, token, context, noNetwork);
    assert.equal(result.code, 'CHALLENGE_REQUIRED');
    assert.equal(result.status, 422);
  }
  assert.equal(
    (await verifyTurnstile(env, 'x'.repeat(2049), context, noNetwork)).code,
    'CHALLENGE_INVALID',
  );
});

test('solo success booleano true, hostname exacto y action shipment autorizan el envío', async () => {
  for (const result of [
    null,
    [],
    {},
    false,
    { ...valid, success: false },
    { ...valid, success: 'true' },
    { ...valid, success: 'false' },
    { ...valid, success: 1 },
    { ...valid, hostname: 'mm-barber-supply.tiendamm.workers.dev' },
    { ...valid, hostname: context.expectedHostname + '.example.test' },
    { ...valid, hostname: undefined },
    { ...valid, action: 'login' },
    { ...valid, action: undefined },
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { success: false, 'error-codes': ['invalid-input-response'] },
  ]) {
    const failure = await verifyTurnstile(env, 'synthetic-token', context, reply(result));
    assert.equal(failure.status, 422);
    assert.equal(failure.code, 'CHALLENGE_INVALID');
    assert.ok(!JSON.stringify(failure).includes(env.TURNSTILE_SECRET_KEY));
    assert.ok(!JSON.stringify(failure).includes('synthetic-token'));
  }
});

test('fallos HTTP, timeout, red y JSON ilegible bloquean el envío sin filtrar el error del proveedor', async () => {
  for (const request of [
    async () =>
      new Response(JSON.stringify(valid), {
        status: 302,
        headers: { Location: 'https://untrusted.example.test/' },
      }),
    async () => new Response('provider private detail', { status: 500 }),
    async () => new Response('not-json'),
    async () => {
      throw Error(env.TURNSTILE_SECRET_KEY);
    },
    async () => {
      throw new DOMException('timeout', 'TimeoutError');
    },
  ]) {
    const result = await verifyTurnstile(env, 'synthetic-token', context, request);
    assert.equal(result.status, 503);
    assert.equal(result.code, 'CHALLENGE_UNAVAILABLE');
    assert.ok(!JSON.stringify(result).includes(env.TURNSTILE_SECRET_KEY));
  }
});

test('IP opcional ausente no se inventa ni se sustituye por cabeceras no confiables', async () => {
  const { remoteIp, ...withoutIp } = context;
  assert.equal(
    await verifyTurnstile(env, 'synthetic-token', withoutIp, async (url, options) => {
      assert.equal(options.body.has('remoteip'), false);
      return Response.json(valid);
    }),
    null,
  );
});
