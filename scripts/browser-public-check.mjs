import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectLandingBuild, inspectLandingConfig } from './landing-check.mjs';
import { brand } from '../src/lib/brand.ts';

const root = resolve(import.meta.dirname, '..');
const origin = 'http://127.0.0.1:8798';
const folder = join(root, '.test-state', 'public-browser-' + randomUUID());
const reportFolder = join(root, '.local-backups', 'public-security-20261107');
mkdirSync(folder, { recursive: true });
mkdirSync(reportFolder, { recursive: true });
mkdirSync(join(root, 'test-results'), { recursive: true });
const report = {
  localOnly: true,
  realPublicWorkerAndAssets: true,
  remoteResourcesChanged: false,
  personalBrowserProfilesUsed: false,
  persistentProfilesUsed: false,
  normalBrowserManualPending: true,
  automatedContexts: 'non-persistent incognito contexts; synthetic local storage only',
  realProviderRequests: 0,
  realMessagesSent: 0,
  cases: [],
  passed: false,
};
let worker,
  normal,
  browser,
  phase = 'build-check';
const contexts = [],
  errors = [],
  cspErrors = [],
  external = [],
  assetErrors = [],
  observedAssets = new Set();

function safeHeaders(response) {
  const headers = response.headers();
  assert.equal(headers['www-authenticate'], undefined);
  assert.equal(headers['set-cookie'], undefined);
  assert.equal(headers['access-control-allow-origin'], undefined);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(headers['content-security-policy'], /form-action 'none'/);
}
async function ready() {
  for (let attempt = 0; attempt < 90; attempt++) {
    if (worker.exitCode !== null || report.localWorkerSpawnError)
      throw new Error('PUBLIC_LOCAL_WORKER_EXITED');
    try {
      const response = await fetch(origin + '/api/plans', {
        signal: AbortSignal.timeout(1000),
        redirect: 'manual',
      });
      if (response.ok && Array.isArray((await response.json()).plans)) return;
    } catch {
      /* Wait only for this script's own local Worker. */
    }
    await delay(500);
  }
  throw new Error('PUBLIC_LOCAL_WORKER_TIMEOUT');
}
async function watchContext(context) {
  contexts.push(context);
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin) return route.continue();
    external.push('PUBLIC_EXTERNAL_REQUEST_BLOCKED');
    return route.abort();
  });
  context.on('page', (page) => {
    page.on('pageerror', () => errors.push('PUBLIC_JAVASCRIPT_ERROR'));
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        /content security policy|violates.*directive|refused to (?:load|execute|apply)/i.test(
          message.text(),
        )
      )
        cspErrors.push('PUBLIC_CSP_VIOLATION');
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (
        url.origin === origin &&
        /\/assets\/|rutanova-mapa-integrado\.webp|favicon\.svg/.test(url.pathname)
      ) {
        observedAssets.add(url.pathname);
        if (response.status() !== 200 || response.headers()['www-authenticate'])
          assetErrors.push({
            code: 'PUBLIC_ASSET_FAILURE',
            status: response.status(),
            basicAuth: !!response.headers()['www-authenticate'],
          });
      }
    });
  });
}
async function capture(page, name) {
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Landing pública con desbordamiento horizontal.',
  );
  await page.screenshot({
    path: join(root, 'test-results', name),
    fullPage: true,
    animations: 'disabled',
  });
}
async function view(context, mode, viewport, seededStorage) {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  const response = await page.goto(origin + '/');
  assert.equal(response.status(), 200);
  safeHeaders(response);
  await page.getByRole('heading', { name: /Menos desorden/ }).waitFor();
  await expect(page.locator('.plans-grid article')).toHaveCount(3);
  const map = page.getByRole('img', {
    name: 'Mapa de rutas de envíos de RutaNova en Perú',
    exact: true,
  });
  await expect(map).toBeVisible();
  await expect
    .poll(() => map.evaluate((image) => image.complete && image.naturalWidth > 0))
    .toBe(true);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(
    await page.evaluate(() =>
      [...document.fonts].some(
        (font) => font.family.replace(/['"]/g, '') === 'Inter' && font.status === 'loaded',
      ),
    ),
    true,
    'Las fuentes locales deben cargarse.',
  );
  const links = await page
    .locator('a[href]')
    .evaluateAll((elements) =>
      elements.map((element) => ({ href: element.href, target: element.target, rel: element.rel })),
    );
  const commercial = links.filter((link) => new URL(link.href).hostname === 'wa.me');
  assert.ok(commercial.length >= 7);
  for (const link of commercial) {
    const url = new URL(link.href);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.pathname, '/51924868826');
    assert.equal(link.target, '_blank');
    assert.match(link.rel, /noopener/);
    assert.match(link.rel, /noreferrer/);
  }
  for (const link of links) {
    const url = new URL(link.href);
    if (url.origin === origin)
      assert.ok(!/^\/(?:login|registro|app|form|api)(?:\/|$)/.test(url.pathname));
    else assert.equal(url.origin, 'https://wa.me');
  }
  assert.equal(await page.getByRole('link', { name: 'Iniciar sesión', exact: true }).count(), 0);
  assert.equal(await page.locator('form, input[type=password]').count(), 0);
  const storage = await page.evaluate(() => Object.keys(localStorage));
  assert.deepEqual(storage, seededStorage ? ['rutanova-public-synthetic-test'] : []);
  assert.equal((await context.cookies(origin)).length === 0, true, 'PUBLIC_ORIGIN_COOKIE_PRESENT');
  if (viewport.width === 390) {
    await page.getByRole('button', { name: 'Abrir navegación', exact: true }).click();
    await expect(
      page
        .getByRole('navigation', { name: 'Navegación principal', exact: true })
        .getByRole('link', { name: 'Cómo funciona', exact: true }),
    ).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Navegación principal', exact: true })
      .getByRole('link', { name: 'Cómo funciona', exact: true })
      .click();
    await expect(page.locator('nav[aria-label="Navegación principal"]')).not.toHaveClass(
      /\bopen\b/,
    );
  }
  const name = viewport.width === 390 ? 'mobile' : viewport.width === 768 ? 'tablet' : 'desktop';
  await capture(page, `public-${mode}-${name}.png`);
  const legal = await page.goto(origin + '/legal/privacidad');
  assert.equal(legal.status(), 200);
  safeHeaders(legal);
  await page
    .getByRole('heading', { name: 'Política de privacidad de RutaNova', exact: true })
    .waitFor();
  await expect(
    page.getByText('Documento pendiente de revisión legal.', { exact: false }),
  ).toBeVisible();
  assert.equal(
    await page.getByRole('heading', { name: 'Operador y canal de contacto', exact: true }).count(),
    0,
  );
  if (viewport.width === 1440) await capture(page, `public-legal-${mode}-desktop.png`);
  report.cases.push({
    mode,
    view: name,
    anonymous200: true,
    noBasicAuthOrCookies: true,
    commercialCtasOnly: true,
    localFontsAndMap: true,
    legalDraftVisible: true,
    noOverflow: true,
  });
  await page.close();
}
async function endpointChecks(context) {
  const plans = await context.request.get(origin + '/api/plans');
  assert.equal(plans.status(), 200);
  safeHeaders(plans);
  const payload = await plans.json();
  assert.deepEqual(
    payload.plans.map(({ id, name, price }) => ({ id, name, price })),
    brand.plans.map(({ id, name, price }) => ({ id, name, price })),
  );
  for (const path of [
    '/',
    '/legal/privacidad',
    '/legal/terminos',
    '/legal/tratamiento',
    '/api/plans',
    '/rutanova-mapa-integrado.webp',
    '/favicon.svg',
  ]) {
    const response = await context.request.head(origin + path);
    assert.equal(response.status(), 200);
    assert.equal(await response.text(), '');
    safeHeaders(response);
  }
  const paths = [
    '/app',
    '/app/envios',
    '/app/admin',
    '/login',
    '/registro',
    '/form/demo',
    '/demo',
    '/api/me',
    '/api/auth/sign-in/email',
    '/api/auth/verify-email?token=synthetic-only',
    '/api/dev/mail',
    '/api/notifications',
    '/api/shipments',
    '/api/admin/overview',
    '/api/legal/config',
    '/api/logos/synthetic',
    '/api/plans/private',
    '/index.html',
    '/src/App.tsx',
    '/src/main.tsx',
    '/server/index.ts',
    '/.dev.vars',
    '/.git/config',
    '/legal/desconocido',
    '/api%2fme',
    '/api%5cme',
    '/%252e%252e/app',
    '//app',
    '/%3Cscript%3E',
    '/assets/index.js.map',
  ];
  for (const path of paths) {
    const response = await context.request.get(origin + path, { maxRedirects: 0 });
    assert.equal(response.status(), 404, 'Debe permanecer aislada: ' + path);
    safeHeaders(response);
    assert.doesNotMatch(
      await response.text(),
      /stack|sqlite|example\.test|API_KEY|PASSWORD|PUBLIC_ONLY|<html/i,
    );
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await context.request.fetch(origin + '/', { method });
    assert.equal(response.status(), 405);
    safeHeaders(response);
  }
  const auth = await context.request.post(origin + '/api/auth/sign-in/email', {
    data: { email: 'synthetic@example.test', password: 'synthetic-unused' },
  });
  assert.equal(auth.status(), 404);
  safeHeaders(auth);
  report.cases.push({
    name: 'public-http-boundary',
    plansMatchApprovedBrand: true,
    headResponses: true,
    privateAndEncodedPaths404: paths.length,
    mutationMethodsDenied: true,
    noPrivateErrorDetails: true,
  });
}

try {
  const configuration = JSON.parse(readFileSync(join(root, 'wrangler.landing.json'), 'utf8'));
  assert.equal(inspectLandingConfig(configuration).safe, true);
  const built = await inspectLandingBuild();
  assert.equal(built.safe, true, built.unsafe.join(' '));
  let portInUse = false;
  try {
    await fetch(origin, { signal: AbortSignal.timeout(700), redirect: 'manual' });
    portInUse = true;
  } catch {
    /* No response means this local test port is not serving HTTP. */
  }
  if (portInUse) throw new Error('PUBLIC_TEST_PORT_IN_USE');
  const localConfig = join(folder, 'wrangler.json');
  writeFileSync(
    localConfig,
    JSON.stringify(
      {
        name: 'rutanova-public-local',
        main: join(root, 'server/public-entry.ts'),
        compatibility_date: '2026-10-28',
        workers_dev: false,
        preview_urls: false,
        assets: {
          directory: join(root, 'dist-landing'),
          binding: 'ASSETS',
          not_found_handling: 'none',
          run_worker_first: true,
        },
        vars: { ENVIRONMENT: 'development', PUBLIC_ORIGIN: origin },
        observability: { enabled: false },
      },
      null,
      2,
    ),
  );
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (
      /SECRET|TOKEN|PASSWORD|API_KEY|TRACKING_PERU|STAGING_|EMAIL_|BETTER_AUTH|CLOUDFLARE_ACCOUNT|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY/i.test(
        key,
      )
    )
      delete env[key];
  Object.assign(env, {
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
  });
  phase = 'local-worker';
  worker = spawn(
    process.execPath,
    [
      join(root, 'node_modules/wrangler/bin/wrangler.js'),
      'dev',
      '--local',
      '--config',
      localConfig,
      '--persist-to',
      join(folder, 'state'),
      '--ip',
      '127.0.0.1',
      '--port',
      '8798',
    ],
    { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  worker.on('error', () => {
    report.localWorkerSpawnError = true;
  });
  worker.stdout.resume();
  worker.stderr.resume();
  await ready();
  phase = 'isolated-browser-context';
  let channel = 'chrome';
  const launchOptions = {
    headless: true,
    args: [
      '--disable-background-networking',
      '--disable-sync',
      '--disable-extensions',
      '--disable-features=msSingleSignOn,msEdgeAccountSync,msImplicitSignin,msEdgeSignin',
    ],
  };
  try {
    browser = await chromium.launch({ channel, ...launchOptions });
  } catch {
    channel = 'msedge';
    browser = await chromium.launch({ channel, ...launchOptions });
  }
  normal = await browser.newContext();
  report.browserChannel = channel;
  await watchContext(normal);
  await normal.addInitScript((expectedOrigin) => {
    if (location.origin === expectedOrigin)
      localStorage.setItem('rutanova-public-synthetic-test', 'synthetic-only-no-credentials');
  }, origin);
  await endpointChecks(normal);
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ])
    await view(normal, 'emulated-session', viewport, true);
  phase = 'incognito-contexts';
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({ viewport });
    await watchContext(context);
    await view(context, 'incognito', viewport, false);
    await context.close();
  }
  assert.ok(observedAssets.has('/rutanova-mapa-integrado.webp'));
  assert.ok([...observedAssets].some((path) => /\.woff2?$/.test(path)));
  assert.ok([...observedAssets].some((path) => /\.css$/.test(path)));
  assert.ok([...observedAssets].some((path) => /\.js$/.test(path)));
  assert.deepEqual(errors, []);
  assert.deepEqual(cspErrors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(assetErrors, []);
  report.assetsObserved = observedAssets.size;
  report.mapUnchanged = built.mapUnchanged;
  report.passed = true;
} catch (error) {
  report.failedAt = phase;
  report.errorName = [
    'Error',
    'AssertionError',
    'TimeoutError',
    'TypeError',
    'TargetClosedError',
    'ProtocolError',
  ].includes(error?.name)
    ? error.name
    : 'Error';
  report.errorCode =
    report.errorName === 'TimeoutError' ? 'PUBLIC_BROWSER_TIMEOUT' : 'PUBLIC_CHECK_FAILED';
  process.exitCode = 1;
} finally {
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close().catch(() => {});
  if (worker && worker.exitCode === null) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    else worker.kill('SIGTERM');
  }
  worker?.stdout.destroy();
  worker?.stderr.destroy();
  report.browserErrors = errors;
  report.cspErrors = cspErrors;
  report.blockedExternalRequests = external;
  report.assetErrors = assetErrors;
  writeFileSync(join(reportFolder, 'browser-public.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
