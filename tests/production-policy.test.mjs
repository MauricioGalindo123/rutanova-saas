import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMERCIAL_APP_ORIGIN,
  LEGACY_APP_ORIGIN,
  publicAppOrigin,
} from '../shared/production-domains.ts';
import { canonicalAuthMailUrl } from '../server/config.ts';
import { productionFetch } from '../server/production-gate.ts';
const entry = {
  fetch: (r, e, c) =>
    productionFetch(r, e, c, async () => {
      throw Error('unexpected application call');
    }),
};
import {
  productionReady,
  betaEmails,
  productionEmailAdmitted,
  pilotDays,
  productionPilot,
  PRODUCTION_ORIGIN,
  PLANNED_PRODUCTION_ORIGIN,
  publicRegistrationEnabled,
  productionRegistrationAdmitted,
} from '../server/production-policy.ts';

test('registro público comercial requiere flag independiente; verificación y beta conservan lista autorizada', async () => {
  for (const mode of ['locked', 'verification', 'beta', 'commercial']) {
    for (const flag of [undefined, 'false', 'true']) {
      const env = {
        ...fixture(),
        DB: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
        PRODUCTION_RELEASE_MODE: mode,
        PRODUCTION_PUBLIC_REGISTRATION: flag,
        PRODUCTION_BETA_EMAILS: '["owner@example.test"]',
      };
      const enabled = mode === 'commercial' && flag === 'true';
      assert.equal(publicRegistrationEnabled(env), enabled);
      assert.equal(productionRegistrationAdmitted(env, 'new@example.test'), enabled);
      assert.equal(productionRegistrationAdmitted(env, 'owner@example.test'), true);
      assert.equal(await productionEmailAdmitted(env, 'unknown@example.test'), enabled);
      if (flag === 'true' && mode !== 'commercial') assert.equal(productionReady(env), false);
    }
  }
});

test('dominio previsto sólo se admite al configurar ambos orígenes y nunca redirige cuerpos o a hosts externos', async () => {
  const env = {
    ...fixture(),
    APP_ORIGIN: PLANNED_PRODUCTION_ORIGIN,
    BETTER_AUTH_URL: PLANNED_PRODUCTION_ORIGIN,
    DB: {
      prepare() {
        return {
          async first() {
            return { purpose: 'rutanova-production-v1' };
          },
        };
      },
    },
  };
  assert.equal(productionReady(env), true);
  assert.equal(productionReady({ ...env, BETTER_AUTH_URL: PRODUCTION_ORIGIN }), false);
  assert.equal(
    productionReady({
      ...env,
      APP_ORIGIN: 'https://untrusted.example.test',
      BETTER_AUTH_URL: 'https://untrusted.example.test',
    }),
    false,
  );
  const response = await productionFetch(
    new Request(PRODUCTION_ORIGIN + '/api/auth/verify-email?token=synthetic-token'),
    env,
    {},
    async () => {
      throw Error('must redirect');
    },
  );
  assert.equal(response.status, 303);
  assert.equal(
    response.headers.get('location'),
    PLANNED_PRODUCTION_ORIGIN + '/api/auth/verify-email?token=synthetic-token',
  );
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const post = await productionFetch(
    new Request(PRODUCTION_ORIGIN + '/api/register', { method: 'POST', body: 'synthetic' }),
    env,
    {},
    async () => {
      throw Error('must not forward');
    },
  );
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('location'), null);
});

const fixture = () => ({
  ENVIRONMENT: 'production',
  APP_ORIGIN: PRODUCTION_ORIGIN,
  BETTER_AUTH_URL: PRODUCTION_ORIGIN,
  BETTER_AUTH_SECRET: 'synthetic-only-production-secret-for-unit-tests',
  PRODUCTION_RELEASE_MODE: 'beta',
  PRODUCTION_LEGAL_APPROVED: 'true',
  PRODUCTION_LEGAL_VERSION: '2026-12-22-commercial-v8',
  PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
  LEGAL_OPERATOR_NAME: 'Operador ficticio',
  LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia para prueba',
  LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
  PRODUCTION_EMAIL_APPROVED: 'true',
  EMAIL_PROVIDER: 'resend',
  EMAIL_FROM: 'auth@example.test',
  EMAIL_API_URL: 'https://api.resend.com/emails',
  EMAIL_API_TOKEN: 'synthetic-not-a-real-key',
  TURNSTILE_SITE_KEY: 'synthetic-site',
  TURNSTILE_SECRET_KEY: 'synthetic-secret',
  PRODUCTION_BETA_EMAILS: '["owner@example.test"]',
  PRODUCTION_LOGO_STORAGE: 'd1',
  PAID_SUBSCRIPTIONS_ENABLED: 'false',
  RETENTION_MODE: 'dry-run',
  REMINDERS_JOB_ENABLED: 'false',
});
test('producción cerrada sin publicación legal aprobada no sirve SPA, documentos ni APIs aunque ASSETS esté disponible', async () => {
  let reads = 0;
  const env = {
    ...fixture(),
    PRODUCTION_RELEASE_MODE: 'locked',
    PRODUCTION_LEGAL_APPROVED: 'false',
    ASSETS: {
      fetch() {
        reads++;
        throw Error('must not serve');
      },
    },
  };
  for (const path of [
    '/',
    '/registro',
    '/legal/privacidad',
    '/.env',
    '/api/register',
    '/api/auth/sign-in/email',
  ]) {
    const r = await entry.fetch(new Request(PRODUCTION_ORIGIN + path), env, {});
    assert.equal(r.status, 503);
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.doesNotMatch(await r.text(), /synthetic-only-production-secret/);
  }
  assert.equal(reads, 0);
  assert.equal(
    (await entry.fetch(new Request(PRODUCTION_ORIGIN + '/api/health'), env, {})).status,
    200,
  );
});
test('abrir la aplicación requiere versión exacta y fecha legal válida no futura', () => {
  assert.equal(productionReady(fixture()), true);
  for (const override of [
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '' },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '2999-11-20T17:00:00.000Z' },
    { PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-02-30T17:00:00.000Z' },
    { PRODUCTION_LEGAL_VERSION: 'otra-version' },
  ])
    assert.equal(productionReady({ ...fixture(), ...override }), false);
});
test('beta requiere correo, claves, avisos aprobados y no hereda bindings ni flags de staging', () => {
  const env = fixture();
  assert.equal(productionReady(env), true);
  for (const change of [
    { PRODUCTION_LEGAL_APPROVED: 'false' },
    { PRODUCTION_LEGAL_VERSION: 'draft-v1' },
    { LEGAL_OPERATOR_ADDRESS: '' },
    { EMAIL_FROM: 'onboarding@resend.dev' },
    { EMAIL_API_TOKEN: '' },
    { PRODUCTION_EMAIL_APPROVED: 'false' },
    { EMAIL_API_URL: 'https://example.test/steal' },
    { TURNSTILE_SECRET_KEY: '' },
    { PRODUCTION_BETA_EMAILS: '[]' },
    { STAGING_RESTRICTED: 'true' },
    { FILES: {} },
    { PAID_SUBSCRIPTIONS_ENABLED: 'true' },
    { TRACKING_DIRECT_MODE: 'live' },
    { TRACKING_PERU_API_KEY: 'must-not-be-used' },
    { REMINDERS_JOB_ENABLED: 'true' },
    { RETENTION_MODE: 'delete' },
    { PRODUCTION_PILOT_DAYS: '0' },
  ])
    assert.equal(productionReady({ ...env, ...change }), false, JSON.stringify(change));
});
test('D1 de otra finalidad o sin metadata bloquea producción antes de servir contenido', async () => {
  const env = {
    ...fixture(),
    DB: {
      prepare() {
        return {
          async first() {
            return { purpose: 'rutanova-invitation-demo-v1' };
          },
        };
      },
    },
    ASSETS: {
      async fetch() {
        throw Error('must not serve');
      },
    },
  };
  assert.equal(
    (await entry.fetch(new Request(PRODUCTION_ORIGIN + '/registro'), env, {})).status,
    503,
  );
});
test('lista privada normalizada no admite formatos ambiguos y los pilotos tienen vigencia', async () => {
  assert.deepEqual(betaEmails({ PRODUCTION_BETA_EMAILS: '["OWNER@example.test"]' }), []);
  assert.deepEqual(betaEmails({ PRODUCTION_BETA_EMAILS: '{"owner@example.test":true}' }), []);
  assert.equal(pilotDays({}), 14);
  assert.throws(() => pilotDays({ PRODUCTION_PILOT_DAYS: '91' }));
  let record = { starts_at: '2026-11-01T00:00:00Z', ends_at: '2026-12-01T00:00:00Z', active: 1 };
  const env = {
    ...fixture(),
    DB: {
      prepare() {
        return {
          bind() {
            return this;
          },
          async first() {
            return record;
          },
        };
      },
    },
  };
  assert.equal((await productionPilot(env, 'tenant-a', '2026-11-18T00:00:00Z')).effective, true);
  assert.equal((await productionPilot(env, 'tenant-a', '2026-12-01T00:00:00Z')).effective, false);
  record = { ...record, active: 0 };
  assert.equal((await productionPilot(env, 'tenant-a', '2026-11-18T00:00:00Z')).effective, false);
  assert.equal(await productionEmailAdmitted(env, 'owner@example.test'), true);
});

test('beta sirve sólo rutas previstas con cabeceras privadas y sin Basic Auth', async () => {
  const env = {
    ...fixture(),
    DB: {
      prepare() {
        return {
          async first() {
            return { purpose: 'rutanova-production-v1' };
          },
        };
      },
    },
  };
  let calls = 0;
  const next = async (request) => {
    calls++;
    assert.equal(new URL(request.url).pathname, '/index.html');
    return new Response('SPA sintética', { headers: { 'Content-Type': 'text/html' } });
  };
  const response = await productionFetch(
    new Request(PRODUCTION_ORIGIN + '/form/negocio-sintetico'),
    env,
    {},
    next,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.has('WWW-Authenticate'), false);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(
    response.headers.get('content-security-policy'),
    /https:\/\/challenges.cloudflare.com/,
  );
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('permissions-policy'), /geolocation=\(self\)/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(
    (await productionFetch(new Request(PRODUCTION_ORIGIN + '/.env'), env, {}, next)).status,
    404,
  );
  assert.equal(
    (await productionFetch(new Request('https://other.example.test/registro'), env, {}, next))
      .status,
    503,
  );
  assert.equal(calls, 1);
});

test('Resend rechaza remitentes gratuitos; Brevo requiere su endpoint explícito', () => {
  assert.equal(productionReady({ ...fixture(), EMAIL_FROM: 'rutanovasaas@gmail.com' }), false);
  assert.equal(
    productionReady({
      ...fixture(),
      EMAIL_PROVIDER: 'brevo',
      EMAIL_FROM: 'rutanovasaas@gmail.com',
    }),
    false,
  );
  assert.equal(
    productionReady({
      ...fixture(),
      EMAIL_PROVIDER: 'brevo',
      EMAIL_FROM: 'rutanovasaas@gmail.com',
      EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
    }),
    true,
  );
});
test('new production and the exact previous application host retain independent cookies and webhook POST bodies', async () => {
  const env = {
    ...fixture(),
    APP_ORIGIN: COMMERCIAL_APP_ORIGIN,
    BETTER_AUTH_URL: COMMERCIAL_APP_ORIGIN,
    DB: { prepare: () => ({ first: async () => ({ purpose: 'rutanova-production-v1' }) }) },
  };
  assert.equal(productionReady(env), true);
  for (const origin of [COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN]) {
    for (const path of [
      '/form/synthetic',
      '/seguimiento/' + 'a'.repeat(64),
      '/api/auth/get-session',
      '/api/auth/verify-email?token=synthetic',
    ]) {
      const response = await productionFetch(
        new Request(origin + path, { headers: { Cookie: 'synthetic=existing' } }),
        env,
        {},
        async (request, scoped) => {
          assert.equal(scoped.APP_ORIGIN, origin);
          assert.equal(scoped.BETTER_AUTH_URL, origin);
          assert.equal(request.headers.get('cookie'), 'synthetic=existing');
          assert.equal(new URL(request.url).origin, origin);
          return new Response('synthetic working');
        },
      );
      assert.equal(response.status, 200);
    }
    const hook = await productionFetch(
      new Request(origin + '/api/integrations/tracking-peru/webhook', {
        method: 'POST',
        body: 'signed-synthetic-body',
      }),
      env,
      {},
      async (request, scoped) => {
        assert.equal(scoped.APP_ORIGIN, origin);
        assert.equal(await request.text(), 'signed-synthetic-body');
        return new Response('accepted by synthetic handler');
      },
    );
    assert.equal(hook.status, 200);
  }
  const bad = await productionFetch(
    new Request(COMMERCIAL_APP_ORIGIN + '.evil.test/api/auth/get-session'),
    env,
    {},
    async () => {
      throw Error('must not forward');
    },
  );
  assert.equal(bad.status, 503);
  assert.equal(publicAppOrigin(LEGACY_APP_ORIGIN), COMMERCIAL_APP_ORIGIN);
  assert.equal(publicAppOrigin('http://localhost:5180'), 'http://localhost:5180');
  const mail = new URL(
    canonicalAuthMailUrl(
      { ...env, APP_ORIGIN: LEGACY_APP_ORIGIN, CANONICAL_APP_ORIGIN: COMMERCIAL_APP_ORIGIN },
      LEGACY_APP_ORIGIN +
        '/api/auth/verify-email?token=synthetic&callbackURL=' +
        encodeURIComponent(LEGACY_APP_ORIGIN + '/verificar-correo'),
    ),
  );
  assert.equal(mail.origin, COMMERCIAL_APP_ORIGIN);
  assert.equal(mail.searchParams.get('token'), 'synthetic');
  assert.equal(mail.searchParams.get('callbackURL'), COMMERCIAL_APP_ORIGIN + '/verificar-correo');
  assert.equal(env.APP_ORIGIN, COMMERCIAL_APP_ORIGIN);
});
