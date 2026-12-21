import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  domainCutoverPreparationReport,
  DOMAIN_CUTOVER_TARGET,
} from '../scripts/domain-cutover-check.mjs';
import { inspectProductionConfig } from '../scripts/production-check.mjs';
import { inspectLandingConfig } from '../scripts/landing-check.mjs';
import { handlePublicLanding, PUBLIC_LANDING_ORIGIN } from '../server/public-landing.ts';
import { productionFetch } from '../server/production-gate.ts';
import { verifyTurnstile } from '../server/turnstile.ts';
import { publicFormUrl } from '../shared/production-domains.ts';

const rootOrigin = DOMAIN_CUTOVER_TARGET.root,
  appOrigin = DOMAIN_CUTOVER_TARGET.app;
const config = (file) => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
test('todos los enlaces comerciales de formularios usan el dominio .com y conservan el slug', () => {
  const slug = 'negocio-sintetico-123';
  for (const origin of [
    'https://app.rutanovasaas.com',
    'https://rutanovasaas.com',
    'https://app.rutanova.org.pe',
    'https://rutanova.org.pe',
    'https://rutanova-app.rutanova-saas.workers.dev',
    'https://rutanova-public.rutanova-saas.workers.dev',
  ])
    assert.equal(publicFormUrl(origin, slug), `https://app.rutanovasaas.com/form/${slug}`);
  for (const origin of [
    'http://localhost:5180',
    'https://rutanova-staging.tiendamm.workers.dev',
    'https://rutanova-demo.rutanova-saas.workers.dev',
  ])
    assert.equal(publicFormUrl(origin, slug), `${origin}/form/${slug}`);
});
test('configuraciones separadas preparan sólo los dos dominios y conservan producción cerrada', () => {
  const report = domainCutoverPreparationReport();
  assert.equal(report.safe, true);
  assert.equal(report.onlyPlannedChanges, true);
  assert.equal(report.mode, 'locked');
  assert.equal(report.remoteChanges, false);
  assert.equal(report.readyToDeploy, false);
  assert.equal(inspectProductionConfig(config('wrangler.production.domain.json')).safe, false);
  assert.equal(inspectLandingConfig(config('wrangler.landing.domain.json')).safe, false);
});

test('guard de dominio rechaza wildcard, otro Worker/cuenta/D1 y apertura anticipada', () => {
  for (const mutate of [
    (c) => c.routes.push({ pattern: '*.rutanova.org.pe', custom_domain: true }),
    (c) => (c.routes[0].pattern = 'rutanova.org.pe'),
    (c) => (c.routes[0].custom_domain = false),
    (c) => (c.account_id = '55dfd9d16af8272ce9a973331b648c83'),
    (c) => (c.name = 'rutanova-demo'),
    (c) => (c.d1_databases[0].database_id = '905feac0-3da0-449a-a5f1-0a761634f864'),
    (c) => (c.vars.APP_ORIGIN = appOrigin + '.evil.test'),
    (c) => (c.vars.BETTER_AUTH_URL = rootOrigin),
    (c) => (c.vars.PRODUCTION_RELEASE_MODE = 'beta'),
    (c) => (c.vars.PRODUCTION_LEGAL_APPROVED = 'true'),
    (c) => (c.vars.TRACKING_DIRECT_MODE = 'live'),
  ]) {
    const c = config('wrangler.production.domain.json');
    mutate(c);
    assert.equal(
      inspectProductionConfig(c, {
        customDomain: true,
        expectedDatabaseId: DOMAIN_CUTOVER_TARGET.databaseId,
      }).safe,
      false,
      String(mutate),
    );
  }
  const c = config('wrangler.production.domain.json');
  assert.equal(inspectProductionConfig(c, { customDomain: true }).safe, false);
});

const publicFixture = () => ({
  ENVIRONMENT: 'production',
  PUBLIC_ORIGIN: rootOrigin,
  ASSETS: {
    fetch: async () =>
      new Response('<html>Synthetic public site</html>', {
        headers: { 'content-type': 'text/html' },
      }),
  },
});
test('landing del dominio raíz mantiene acceso sin contraseña y sin paneles ni cookies', async () => {
  for (const path of ['/', '/legal/privacidad', '/api/plans']) {
    const r = await handlePublicLanding(new Request(rootOrigin + path), publicFixture());
    assert.equal(r.status, path.startsWith('/legal/') ? 303 : 200);
    if (path.startsWith('/legal/')) assert.equal(r.headers.get('location'), appOrigin + path);
    assert.equal(r.headers.get('www-authenticate'), null);
    assert.equal(r.headers.get('set-cookie'), null);
  }
  for (const path of [
    '/login',
    '/registro',
    '/form/example',
    '/api/admin',
    '/api/auth/get-session',
  ]) {
    const r = await handlePublicLanding(new Request(rootOrigin + path), publicFixture());
    assert.equal(r.status, 404);
  }
});

test('canonical público sólo redirige lecturas del hostname anterior fijo', async () => {
  const r = await handlePublicLanding(
    new Request(PUBLIC_LANDING_ORIGIN + '/?utm_source=synthetic'),
    publicFixture(),
  );
  assert.equal(r.status, 307);
  assert.equal(r.headers.get('location'), rootOrigin + '/?utm_source=synthetic');
  const post = await handlePublicLanding(
    new Request(PUBLIC_LANDING_ORIGIN, { method: 'POST', body: 'synthetic' }),
    publicFixture(),
  );
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('location'), null);
  assert.equal(
    (await handlePublicLanding(new Request('https://evil.test/'), publicFixture())).status,
    404,
  );
  assert.equal(
    (
      await handlePublicLanding(new Request(rootOrigin), {
        ...publicFixture(),
        PUBLIC_ORIGIN: PUBLIC_LANDING_ORIGIN,
      })
    ).status,
    404,
  );
});

test('app continúa locked en ambos hostnames sin invocar aplicación o base de datos', async () => {
  let invoked = 0;
  const env = {
    ENVIRONMENT: 'production',
    APP_ORIGIN: appOrigin,
    BETTER_AUTH_URL: appOrigin,
    PRODUCTION_RELEASE_MODE: 'locked',
  };
  const next = async () => {
    invoked++;
    throw Error('must stay closed');
  };
  for (const origin of [appOrigin, 'https://rutanova-app.rutanova-saas.workers.dev'])
    for (const path of [
      '/login',
      '/registro',
      '/form/synthetic',
      '/api/legal/config',
      '/assets/synthetic.js',
    ])
      assert.equal((await productionFetch(new Request(origin + path), env, {}, next)).status, 503);
  assert.equal(invoked, 0);
});

test('Turnstile exige dominio comercial y action exactos para registro y envíos', async () => {
  const env = {
    ENVIRONMENT: 'production',
    TURNSTILE_SITE_KEY: 'synthetic-site',
    TURNSTILE_SECRET_KEY: 'synthetic-secret',
  };
  for (const action of ['registration', 'shipment']) {
    const context = {
      expectedHostname: 'app.rutanovasaas.com',
      expectedAction: action,
      idempotencyKey: 'fca1b699-bc87-459b-82f6-0823738c5b56',
      remoteIp: '192.0.2.1',
    };
    const valid = { success: true, hostname: context.expectedHostname, action };
    assert.equal(
      await verifyTurnstile(env, 'synthetic', context, async () => Response.json(valid)),
      null,
    );
    for (const reply of [
      { ...valid, hostname: 'rutanova.org.pe' },
      { ...valid, hostname: 'app.rutanova.org.pe.evil.test' },
      { ...valid, hostname: 'rutanova-demo.rutanova-saas.workers.dev' },
      { ...valid, action: action === 'shipment' ? 'registration' : 'shipment' },
    ])
      assert.equal(
        (await verifyTurnstile(env, 'synthetic', context, async () => Response.json(reply))).code,
        'CHALLENGE_INVALID',
      );
  }
});
test('old root redirects safely to the new root and preserves copied form and tracking URLs', async () => {
  const root = 'https://rutanova.org.pe';
  for (const [path, expected] of [
    ['/?utm_source=synthetic', rootOrigin + '/?utm_source=synthetic'],
    ['/form/synthetic?x=1', appOrigin + '/form/synthetic?x=1'],
    ['/seguimiento/' + 'a'.repeat(64), appOrigin + '/seguimiento/' + 'a'.repeat(64)],
  ]) {
    const r = await handlePublicLanding(new Request(root + path), publicFixture());
    assert.equal(r.status, 307);
    assert.equal(r.headers.get('location'), expected);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(
      (
        await handlePublicLanding(
          new Request(root + path, { method: 'POST', body: 'synthetic' }),
          publicFixture(),
        )
      ).status,
      405,
    );
  }
});
