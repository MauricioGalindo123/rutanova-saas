import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedStagingEmail,
  stagingEmailAllowed,
  stagingVerificationAllowed,
} from '../server/staging-access.ts';
import { validateEnvironment, sendAuthMail } from '../server/config.ts';
const restricted = {
  ENVIRONMENT: 'production',
  APP_ORIGIN: 'https://rutanova-staging.tiendamm.workers.dev',
  BETTER_AUTH_URL: 'https://rutanova-staging.tiendamm.workers.dev',
  BETTER_AUTH_SECRET: 'synthetic-auth-secret-at-least-32-characters',
  STAGING_RESTRICTED: 'true',
  STAGING_HTTP_GATE: 'true',
  STAGING_HTTP_PASSWORD: 'synthetic-private-password-at-least-32-characters',
  STAGING_ALLOWED_EMAIL: 'owner@example.test',
  EMAIL_API_URL: 'https://api.resend.com/emails',
  EMAIL_API_TOKEN: 'synthetic-provider-secret',
  EMAIL_FROM: 'onboarding@resend.dev',
};
const token = (payload) =>
  'header.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.signature';

test('staging restringido exige un único correo y rechaza flag incorrecto o lista vacía', () => {
  assert.doesNotThrow(() => validateEnvironment(restricted));
  for (const patch of [
    { STAGING_RESTRICTED: 'TRUE' },
    { STAGING_RESTRICTED: '' },
    { STAGING_ALLOWED_EMAIL: undefined },
    { STAGING_ALLOWED_EMAIL: '' },
    { STAGING_ALLOWED_EMAIL: 'owner@example.test,other@example.test' },
    { STAGING_ALLOWED_EMAIL: 'Owner <owner@example.test>' },
  ])
    assert.throws(() => validateEnvironment({ ...restricted, ...patch }));
});

test('allowlist usa correo exacto y rechaza aliases, nombres de dominio parecidos y tipos no válidos', () => {
  assert.equal(allowedStagingEmail(restricted), 'owner@example.test');
  assert.equal(stagingEmailAllowed(restricted, ' OWNER@EXAMPLE.TEST '), true);
  for (const email of [
    undefined,
    null,
    1,
    [],
    'owner+alias@example.test',
    'other@example.test',
    'owner@example.test.attacker.test',
  ])
    assert.equal(stagingEmailAllowed(restricted, email), false);
  assert.equal(stagingEmailAllowed({}, 'other@example.test'), true);
});

test('filtro de verificación rechaza terceros y updateTo ajeno sin sustituir la firma de Better Auth', () => {
  assert.equal(
    stagingVerificationAllowed(restricted, token({ email: restricted.STAGING_ALLOWED_EMAIL })),
    true,
  );
  for (const value of [
    undefined,
    'bad-token',
    'a.!bad.b',
    token({}),
    token(null),
    token({ email: 'other@example.test' }),
    token({ email: restricted.STAGING_ALLOWED_EMAIL, updateTo: 'other@example.test' }),
  ])
    assert.equal(Boolean(stagingVerificationAllowed(restricted, value)), false);
});

test('el guard de correo impide tanto fetch como buzón local para destinatarios ajenos', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw Error('No debe enviar.');
  });
  const DB = {
    prepare() {
      throw Error('No debe guardar enlaces.');
    },
  };
  for (const patch of [{}, { ENVIRONMENT: 'development', EMAIL_API_TOKEN: undefined, DB }])
    await assert.rejects(
      sendAuthMail(
        { ...restricted, ...patch },
        'other@example.test',
        'https://example.test/synthetic',
        'Prueba',
      ),
      /STAGING_ACCESS_RESTRICTED/,
    );
  assert.equal(calls, 0);
});

test('adaptador de Resend envía únicamente al operador con Bearer backend y timeout', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-provider-secret');
    const payload = JSON.parse(options.body);
    assert.equal(payload.to, 'owner@example.test');
    assert.equal(payload.from, 'onboarding@resend.dev');
    assert.ok(payload.text.includes('https://example.test/synthetic'));
    assert.ok(!payload.text.includes(restricted.EMAIL_API_TOKEN));
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json({ id: 'synthetic-id' });
  });
  await sendAuthMail(
    restricted,
    'owner@example.test',
    'https://example.test/synthetic',
    'Prueba sintética',
  );
  assert.equal(calls, 1);
});

test('fallo del proveedor no expone su respuesta privada ni cambia al buzón de desarrollo', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('private provider diagnostic', { status: 403 }),
  );
  await assert.rejects(
    sendAuthMail(restricted, 'owner@example.test', 'https://example.test/synthetic', 'Prueba'),
    (error) => {
      assert.equal(error.message, 'EMAIL_DELIVERY_FAILED');
      assert.ok(!error.message.includes('private'));
      return true;
    },
  );
});
