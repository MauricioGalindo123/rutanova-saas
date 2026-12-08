import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  handlePublicLanding,
  PUBLIC_LANDING_ORIGIN,
  PUBLIC_PLANS,
  PUBLIC_LEGAL_PATHS,
} from '../server/public-landing.ts';
import { inspectLandingConfig } from '../scripts/landing-check.mjs';

function fixture(overrides = {}) {
  const calls = [];
  return {
    calls,
    ENVIRONMENT: 'production',
    PUBLIC_ORIGIN: PUBLIC_LANDING_ORIGIN,
    ASSETS: {
      async fetch(request) {
        calls.push(request);
        const path = new URL(request.url).pathname;
        const mime =
          path === '/index.html'
            ? 'text/html'
            : path.endsWith('.js')
              ? 'text/javascript'
              : path.endsWith('.css')
                ? 'text/css'
                : path.endsWith('.webp')
                  ? 'image/webp'
                  : path.endsWith('.svg')
                    ? 'image/svg+xml'
                    : 'font/woff2';
        return new Response(path === '/index.html' ? '<html>PUBLIC_ONLY</html>' : 'PUBLIC_ASSET', {
          headers: {
            'Content-Type': mime,
            'Set-Cookie': 'synthetic=never-forward',
            'WWW-Authenticate': 'Basic realm="never-forward"',
            'Access-Control-Allow-Origin': '*',
          },
        });
      },
    },
    ...overrides,
  };
}
function request(path, options) {
  return new Request(PUBLIC_LANDING_ORIGIN + path, options);
}
function protectedHeaders(response) {
  assert.equal(response.headers.get('www-authenticate'), null);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(response.headers.get('content-security-policy'), /form-action 'none'/);
  assert.match(response.headers.get('strict-transport-security'), /max-age=31536000/);
}

test('landing y documentos legales son públicos sin autenticación ni cookies', async () => {
  const env = fixture();
  for (const path of ['/', ...PUBLIC_LEGAL_PATHS]) {
    const response = await handlePublicLanding(
      request(path, {
        headers: { Authorization: 'Basic synthetic-only', Cookie: 'synthetic-cookie=private' },
      }),
      env,
    );
    assert.equal(response.status, path === '/' ? 200 : 303);
    if (path === '/') assert.match(await response.text(), /PUBLIC_ONLY/);
    else {
      assert.equal(response.headers.get('location'), 'https://app.rutanova.org.pe' + path);
      assert.equal(await response.text(), '');
    }
    protectedHeaders(response);
  }
  assert.equal(env.calls.length, 1);
  for (const called of env.calls) {
    assert.equal(new URL(called.url).pathname, '/index.html');
    assert.equal(called.headers.get('authorization'), null);
    assert.equal(called.headers.get('cookie'), null);
  }
});

test('catálogo comercial estático conserva planes aprobados y HEAD no entrega cuerpo', async () => {
  const env = fixture();
  const response = await handlePublicLanding(request('/api/plans?utm_source=synthetic'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { plans: PUBLIC_PLANS });
  protectedHeaders(response);
  assert.deepEqual(
    PUBLIC_PLANS.map((plan) => [plan.id, plan.price, plan.monthlyLimit]),
    [
      ['gratis', 0, 30],
      ['pro', 59, null],
    ],
  );
  assert.equal(PUBLIC_PLANS.find((plan) => plan.id === 'pro').annualPriceCents, 59000);
  for (const path of ['/', '/legal/terminos', '/api/plans', '/favicon.svg']) {
    const head = await handlePublicLanding(request(path, { method: 'HEAD' }), env);
    assert.equal(head.status, path.startsWith('/legal/') ? 303 : 200);
    assert.equal(await head.text(), '');
    protectedHeaders(head);
  }
});

test('acceso comercial público está cerrado por defecto y sólo se anuncia por flag explícito, sin caché ni secretos', async () => {
  for (const [flag, enabled] of [
    [undefined, false],
    ['closed', false],
    ['true', false],
    ['open', true],
  ]) {
    const env = fixture({ PUBLIC_APP_ACCESS: flag });
    const r = await handlePublicLanding(request('/api/site-config'), env);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { appAccessEnabled: enabled });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    protectedHeaders(r);
    assert.equal(env.calls.length, 0);
  }
  const head = await handlePublicLanding(
    request('/api/site-config', { method: 'HEAD' }),
    fixture(),
  );
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await handlePublicLanding(
    request('/api/site-config', { method: 'POST' }),
    fixture(),
  );
  assert.equal(post.status, 405);
});

test('guard de landing requiere autorización explícita para preparar los botones abiertos', async () => {
  const config = JSON.parse(
    await readFile(new URL('../wrangler.landing.json', import.meta.url), 'utf8'),
  );
  assert.equal(config.vars.PUBLIC_APP_ACCESS, 'closed');
  config.vars.PUBLIC_APP_ACCESS = 'open';
  assert.equal(inspectLandingConfig(config).safe, false);
  assert.equal(inspectLandingConfig(config, {}, { allowAppAccess: true }).safe, true);
});

test('rutas privadas y alias nunca reciben index.html ni Basic Auth', async () => {
  const env = fixture();
  const paths = [
    '/app',
    '/app/envios',
    '/login',
    '/registro',
    '/form/demo',
    '/demo',
    '/api/me',
    '/api/auth/sign-in/email',
    '/api/auth/verify-email?token=synthetic',
    '/api/shipments',
    '/api/admin/overview',
    '/api/legal/config',
    '/api/logos/demo',
    '/index.html',
    '/src/main.tsx',
    '/src/public-main.tsx',
    '/.dev.vars',
    '/wrangler.landing.json',
    '/legal/desconocido',
    '/legal/terminos/',
    '//app',
    '/api%2Fme',
    '/assets/%2e%2e/api/me',
    '/assets/private.js.map',
  ];
  for (const path of paths)
    for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
      const response = await handlePublicLanding(request(path, { method }), env);
      assert.equal(response.status, 404, method + ' ' + path);
      protectedHeaders(response);
      assert.doesNotMatch(await response.text(), /PUBLIC_ONLY|synthetic-cookie/);
    }
  assert.equal(env.calls.length, 0);
});

test('solo lectura y origen canónico; configuración incorrecta falla cerrada', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await handlePublicLanding(request('/', { method }), fixture());
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
    protectedHeaders(response);
  }
  const redirected = await handlePublicLanding(
    new Request(PUBLIC_LANDING_ORIGIN.replace('https:', 'http:') + '/legal/privacidad'),
    fixture(),
  );
  assert.equal(redirected.status, 308);
  assert.equal(redirected.headers.get('location'), PUBLIC_LANDING_ORIGIN + '/legal/privacidad');
  assert.equal(
    (await handlePublicLanding(new Request('https://other.example/'), fixture())).status,
    404,
  );
  for (const options of [
    { ENVIRONMENT: undefined },
    { PUBLIC_ORIGIN: undefined },
    { PUBLIC_ORIGIN: 'https://rutanova-staging.tiendamm.workers.dev' },
    { PUBLIC_ORIGIN: PUBLIC_LANDING_ORIGIN + '/private' },
    { PUBLIC_ORIGIN: 'https://user:password@rutanova-public.rutanova-saas.workers.dev' },
  ])
    assert.equal((await handlePublicLanding(request('/'), fixture(options))).status, 503);
  const local = fixture({ ENVIRONMENT: 'development', PUBLIC_ORIGIN: 'http://127.0.0.1:8794' });
  assert.equal(
    (await handlePublicLanding(new Request('http://127.0.0.1:8794/'), local)).status,
    200,
  );
  assert.equal(
    (await handlePublicLanding(new Request('https://external.example/'), local)).status,
    404,
  );
});

test('assets limitados y MIME validado; errores no filtran datos ni redirects externos', async () => {
  const env = fixture();
  for (const path of [
    '/assets/public-ABC123.js',
    '/assets/index-ABC123.css',
    '/assets/inter-latin-400-a1.woff2',
    '/rutanova-mapa-integrado.webp',
    '/favicon.svg',
  ]) {
    const response = await handlePublicLanding(request(path), env);
    assert.equal(response.status, 200);
    protectedHeaders(response);
  }
  const wrongMime = fixture({
    ASSETS: {
      fetch: async () =>
        new Response('PRIVATE_DEBUG', { headers: { 'Content-Type': 'text/html' } }),
    },
  });
  const mismatch = await handlePublicLanding(request('/assets/public-ABC123.js'), wrongMime);
  assert.equal(mismatch.status, 502);
  assert.doesNotMatch(await mismatch.text(), /PRIVATE_DEBUG/);
  const failure = await handlePublicLanding(
    request('/'),
    fixture({
      ASSETS: {
        fetch: async () => {
          throw Error('PRIVATE_DEBUG');
        },
      },
    }),
  );
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /PRIVATE_DEBUG/);
  const redirect = await handlePublicLanding(
    request('/'),
    fixture({ ASSETS: { fetch: async () => Response.redirect('https://other.example') } }),
  );
  assert.equal(redirect.status, 404);
  assert.equal(redirect.headers.get('location'), null);
});

test('configuración propuesta no contiene SaaS bindings, secretos ni fallback SPA', async () => {
  const config = JSON.parse(
    await readFile(new URL('../wrangler.landing.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(inspectLandingConfig(config), { safe: true, unsafe: [] });
  assert.equal(config.main, 'server/public-entry.ts');
  assert.equal(inspectLandingConfig({ ...config, main: 'server/public-landing.ts' }).safe, false);
  for (const key of [
    'd1_databases',
    'r2_buckets',
    'services',
    'triggers',
    'kv_namespaces',
    'durable_objects',
    'queues',
  ])
    assert.equal(inspectLandingConfig({ ...config, [key]: [] }).safe, false);
  assert.equal(
    inspectLandingConfig({
      ...config,
      vars: { ...config.vars, TRACKING_PERU_API_KEY: 'synthetic-only' },
    }).safe,
    false,
  );
  assert.equal(
    inspectLandingConfig({ ...config, assets: { ...config.assets, run_worker_first: false } }).safe,
    false,
  );
  assert.equal(inspectLandingConfig({ ...config, account_id: 'wrong' }).safe, false);
});

test('landing fijada a la cuenta exclusiva y al origen público de RutaNova', async () => {
  const config = JSON.parse(
    await readFile(new URL('../wrangler.landing.json', import.meta.url), 'utf8'),
  );
  assert.equal(config.account_id, '43eac60afc061c365125e19982232791');
  assert.equal(PUBLIC_LANDING_ORIGIN, 'https://rutanova-public.rutanova-saas.workers.dev');
  assert.equal(
    inspectLandingConfig(config, { CLOUDFLARE_ACCOUNT_ID: config.account_id }).safe,
    true,
  );
  for (const account of ['55dfd9d16af8272ce9a973331b648c83', 'unexpected-account']) {
    assert.equal(inspectLandingConfig({ ...config, account_id: account }).safe, false);
    assert.equal(inspectLandingConfig(config, { CLOUDFLARE_ACCOUNT_ID: account }).safe, false);
  }
});

test('landing rechaza el origen anterior tanto en configuración como en solicitudes', async () => {
  const oldOrigin = 'https://rutanova-public.tiendamm.workers.dev';
  const config = JSON.parse(
    await readFile(new URL('../wrangler.landing.json', import.meta.url), 'utf8'),
  );
  assert.equal(
    inspectLandingConfig({ ...config, vars: { ...config.vars, PUBLIC_ORIGIN: oldOrigin } }).safe,
    false,
  );
  assert.equal(
    (await handlePublicLanding(request('/'), fixture({ PUBLIC_ORIGIN: oldOrigin }))).status,
    503,
  );
  const env = fixture();
  const response = await handlePublicLanding(new Request(oldOrigin + '/'), env);
  assert.equal(response.status, 404);
  assert.equal(env.calls.length, 0);
  protectedHeaders(response);
});
test('login para clientes piloto no abre el registro general ni crea una dependencia de D1', async () => {
  const r = await handlePublicLanding(
    request('/api/site-config'),
    fixture({ PUBLIC_APP_ACCESS: 'closed', PUBLIC_LOGIN_ACCESS: 'true' }),
  );
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { appAccessEnabled: false, loginAccessEnabled: true });
  protectedHeaders(r);
});
