import {
  chooseDeliveryMethod,
  chooseDeliveryDistrict,
  chooseAgency,
  agencySearch,
  agencyOption,
  openAgencyFilters,
} from './lib/public-form-browser.mjs';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { resolve, join, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareDemoInvitation } from '../server/demo.ts';
import { DEMO_SLUG, DEMO_PROFILES } from '../shared/demo.ts';
import { checkDemoTour } from './lib/demo-tour-browser.mjs';

const root = resolve(import.meta.dirname, '..');
const origin = 'http://127.0.0.1:8799';
const folder = join(root, '.test-state', 'demo-browser-' + randomUUID());
assert.ok(folder.startsWith(root + sep));
mkdirSync(folder, { recursive: true });
mkdirSync(join(root, 'test-results'), { recursive: true });
const reportFolder = join(root, '.local-backups', 'public-security-20261107');
mkdirSync(reportFolder, { recursive: true });
const configFile = join(folder, 'wrangler.json');
const persist = join(folder, 'state');
const cli = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const childEnv = {
  ...process.env,
  CI: 'true',
  NODE_USE_SYSTEM_CA: '1',
  WRANGLER_SEND_METRICS: 'false',
  CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
};
for (const key of Object.keys(childEnv))
  if (
    /SECRET|TOKEN|PASSWORD|API_KEY|TRACKING_PERU|STAGING_|EMAIL_|BETTER_AUTH|CLOUDFLARE_ACCOUNT|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY/i.test(
      key,
    )
  )
    delete childEnv[key];
const report = {
  localOnly: true,
  workerAndD1RealLocal: true,
  remoteResourcesCreated: false,
  realProviderRequests: 0,
  realMessagesSent: 0,
  realTurnstileVerified: false,
  turnstileMode: 'explicit local development without credentials; production remains required',
  realMobileDevice: false,
  mobileEmulation: true,
  browserAutomation: true,
  normalProfile: 'not used; non-persistent isolated contexts only',
  persistentProfilesUsed: false,
  normalBrowserManualPending: true,
  incognitoContexts: true,
  apiStatus: [],
  cases: [],
  passed: false,
};
const tokensInMemory = [];
const javascriptErrors = [];
let phase = 'setup';
let worker;
let normal;
let privateBrowser;
let activePage;
let unexpectedPopups = 0;

function local(args) {
  assert.ok(args.includes('--local'), 'LOCAL_FLAG_REQUIRED');
  const result = spawnSync(
    process.execPath,
    [cli, ...args, '--config', configFile, '--persist-to', persist],
    {
      cwd: root,
      env: childEnv,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  if (result.status !== 0) throw Error('DEMO_LOCAL_CLI_FAILED');
  return result.stdout;
}
function sql(statement) {
  return local([
    'd1',
    'execute',
    'rutanova-demo-browser-db',
    '--local',
    '--json',
    '--command',
    statement,
  ]);
}
function rows(statement) {
  return JSON.parse(sql(statement)).flatMap((result) => result.results || []);
}
async function seedInvitation() {
  const value = await prepareDemoInvitation();
  tokensInMemory.push(value.token);
  assert.match(value.hash, /^[a-f0-9]{64}$/);
  assert.equal(value.tenantId, DEMO_SLUG);
  assert.equal(value.expiresAt - value.createdAt, 86400000);
  sql(
    `INSERT INTO demo_invites(id,tenant_id,created_at,expires_at) VALUES('${value.hash}','${DEMO_SLUG}',${value.createdAt},${value.expiresAt});`,
  );
  return value;
}
async function ready() {
  for (let n = 0; n < 90; n++) {
    try {
      const response = await fetch(origin + '/form/' + DEMO_SLUG, {
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return;
    } catch {
      /* Wait only for the explicitly local Worker. */
    }
    await delay(500);
  }
  throw Error('DEMO_LOCAL_SERVER_TIMEOUT');
}
async function check(response, expected = 200) {
  assert.ok(response, 'DEMO_API_RESPONSE_MISSING');
  assert.equal(response.status(), expected, 'DEMO_API_STATUS');
  assert.equal(
    response.headers()['www-authenticate'],
    undefined,
    'DEMO_MUST_NOT_CHALLENGE_BASIC_AUTH',
  );
  return response.json();
}
async function guardContext(context, ip) {
  await context.setExtraHTTPHeaders({ 'CF-Connecting-IP': ip });
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin) return route.continue();
    report.realProviderRequests++;
    return route.abort();
  });
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (tokensInMemory.some((token) => request.url().includes(token)))
        javascriptErrors.push('INVITATION_IN_HTTP_URL');
      if (request.headers().authorization) javascriptErrors.push('ADMIN_AUTHORIZATION_USED');
    }
  });
  context.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin !== origin || !url.pathname.startsWith('/api/') || report.apiStatus.length >= 60)
      return;
    const operation =
      {
        '/api/demo/exchange': 'invitation-exchange',
        '/api/demo/session': 'demo-session',
        ['/api/public/' + DEMO_SLUG]: 'form-configuration',
        ['/api/public/' + DEMO_SLUG + '/challenge']: 'form-challenge',
        ['/api/public/' + DEMO_SLUG + '/shipments']: 'synthetic-submission',
      }[url.pathname] ||
      (url.pathname.startsWith('/api/public/') ? 'other-public-route' : 'private-route');
    // Record only allowlisted labels and numeric status, never URLs, tokens or response bodies.
    report.apiStatus.push({ phase, operation, status: response.status() });
  });
  context.on('page', (page) => {
    page.on('pageerror', () => javascriptErrors.push('DEMO_JAVASCRIPT_ERROR'));
    page.on('popup', () => unexpectedPopups++);
  });
}
async function pageFor(context) {
  const page = context.pages()[0] || (await context.newPage());
  page.setDefaultTimeout(30000);
  page.on('pageerror', () => javascriptErrors.push('DEMO_JAVASCRIPT_ERROR'));
  page.on('popup', () => unexpectedPopups++);
  activePage = page;
  return page;
}
async function noOverflow(page) {
  await page.evaluate(
    () =>
      new Promise((resolveFrame) =>
        requestAnimationFrame(() => requestAnimationFrame(resolveFrame)),
      ),
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'DEMO_BODY_OVERFLOW',
  );
}
async function capture(page, filename) {
  const url = new URL(page.url());
  if (url.origin !== origin || url.hash || url.search) throw Error('DEMO_CAPTURE_URL_NOT_SAFE');
  await page.bringToFront();
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await noOverflow(page);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.screenshot({
        path: join(root, 'test-results', filename),
        fullPage: true,
        animations: 'disabled',
        timeout: 15000,
      });
      return;
    } catch (error) {
      if (attempt || error.name !== 'TimeoutError') throw error;
      await page.bringToFront();
    }
  }
}
async function openInvitation(page, invitation, label) {
  const responseFor = (path, method = 'GET') =>
    page
      .waitForResponse(
        (response) =>
          new URL(response.url()).pathname === path && response.request().method() === method,
      )
      .catch(() => null);
  const exchanged = responseFor('/api/demo/exchange', 'POST');
  const session = responseFor('/api/demo/session');
  const configuration = responseFor('/api/public/' + DEMO_SLUG);
  phase = label + '-navigation';
  await page.bringToFront();
  const response = await page.goto(origin + '/form/' + DEMO_SLUG + '#invite=' + invitation.token);
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['www-authenticate'], undefined);
  phase = label + '-exchange';
  await check(await exchanged);
  phase = label + '-session';
  await check(await session);
  phase = label + '-configuration';
  await check(await configuration);
  phase = label + '-render';
  await page
    .locator('.pf-business-name')
    .filter({ hasText: 'Negocio DEMO — datos ficticios' })
    .waitFor();
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  assert.equal(new URL(page.url()).search, '');
  assert.equal(await page.evaluate(() => location.hash), '');
}
function scheduledDate() {
  const date = new Date(Date.now() - 5 * 3600000);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
async function chooseDate(page, date) {
  await page.getByRole('button', { name: 'Selecciona tu fecha de entrega', exact: true }).click();
  const calendar = page.getByRole('group', { name: 'Calendario de fechas disponibles' });
  const readable = new Intl.DateTimeFormat('es-PE', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date + 'T12:00:00Z'));
  const target = calendar.getByRole('button', { name: new RegExp('^' + readable + '[.]') });
  for (let n = 0; n < 13 && (await target.count()) === 0; n++)
    await calendar.getByRole('button', { name: 'Mes siguiente', exact: true }).click();
  await expect(target).toBeEnabled();
  await target.click();
  await expect(page.locator('[name=scheduledDate]')).toHaveValue(date);
}
async function registerSynthetic(page, profile, label) {
  phase = label + '-readonly-profile';
  await page.getByLabel('Ficha sintética', { exact: true }).selectOption(profile.id);
  await expect(page.locator('[name=recipientName]')).toHaveValue(profile.recipientName);
  await expect(page.locator('[name=phone]')).toHaveValue(profile.phone);
  assert.equal(
    await page.locator('[name=recipientName]').evaluate((element) => element.readOnly),
    true,
  );
  assert.equal(await page.locator('[name=phone]').evaluate((element) => element.readOnly), true);
  await expect(page.locator('[name=documentType]')).toHaveCount(0);
  await expect(page.locator('[name=documentNumber]')).toHaveCount(0);
  assert.equal(await page.locator('[name=notes]').evaluate((element) => element.readOnly), true);
  await expect(page.locator('[name=notes]')).toHaveValue('');
  phase = label + '-location';
  await chooseDeliveryMethod(page, 'delivery');
  await chooseDeliveryDistrict(page, 'MIRAFLORES');
  await expect(page.locator('[name=deliveryAddress]')).toHaveValue(profile.deliveryAddress);
  await expect(page.locator('[name=deliveryReference]')).toHaveValue(profile.deliveryReference);
  assert.equal(
    await page.locator('[name=deliveryAddress]').evaluate((element) => element.readOnly),
    true,
  );
  assert.equal(
    await page.locator('[name=deliveryReference]').evaluate((element) => element.readOnly),
    true,
  );
  phase = label + '-calendar';
  await chooseDate(page, scheduledDate());
  await page.getByRole('checkbox', { name: /Autorizo/ }).check();
  assert.doesNotMatch(await page.locator('body').innerText(), /S\/\s*\d|Tarifa de entrega/);
  phase = label + '-submit';
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/public/' + DEMO_SLUG + '/shipments' &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
  const response = await pending;
  const saved = await check(response, 201);
  assert.equal(saved.whatsapp.enabled, false);
  assert.equal(saved.whatsapp.url, null);
  phase = label + '-confirmation';
  await page.getByRole('heading', { name: '¡Envío registrado!', exact: true }).waitFor();
  await expect(page.locator('.demo-session-banner')).toContainText('4 registros disponibles');
  const body = response.request().postDataJSON();
  const key = response.request().headers()['idempotency-key'];
  assert.ok(key && body.formToken && body.demoProfileId === profile.id);
  return { body, key, reference: saved.shipment.reference };
}

try {
  assert.ok(existsSync(join(root, 'server', 'demo-entry.ts')), 'DEMO_WORKER_ENTRY_REQUIRED');
  assert.ok(existsSync(join(root, 'dist-demo', 'index.html')), 'DEMO_BUILD_REQUIRED');
  writeFileSync(
    configFile,
    JSON.stringify(
      {
        name: 'rutanova-demo-browser-local',
        main: join(root, 'server', 'demo-entry.ts'),
        compatibility_date: '2026-10-28',
        compatibility_flags: ['nodejs_compat'],
        assets: { directory: join(root, 'dist-demo'), binding: 'ASSETS', run_worker_first: true },
        d1_databases: [
          {
            binding: 'DEMO_DB',
            database_name: 'rutanova-demo-browser-db',
            database_id: '00000000-0000-0000-0000-000000000073',
            migrations_dir: join(root, 'migrations-demo'),
          },
        ],
        vars: { ENVIRONMENT: 'development', DEMO_ENABLED: 'true', DEMO_ORIGIN: origin },
        triggers: { crons: [] },
      },
      null,
      2,
    ),
  );
  // Wrangler treats this generated, ignored test-only value as a secret, never a public vars value.
  writeFileSync(
    join(folder, '.dev.vars'),
    'DEMO_SESSION_SECRET=' + randomBytes(48).toString('hex') + String.fromCharCode(10),
  );
  phase = 'local-migrations';
  local(['d1', 'migrations', 'apply', 'rutanova-demo-browser-db', '--local']);
  const invitationA = await seedInvitation();
  const invitationB = await seedInvitation();
  phase = 'local-worker';
  worker = spawn(
    process.execPath,
    [
      cli,
      'dev',
      '--local',
      '--config',
      configFile,
      '--persist-to',
      persist,
      '--ip',
      '127.0.0.1',
      '--port',
      '8799',
    ],
    { cwd: root, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  worker.stdout.resume();
  worker.stderr.resume();
  await ready();
  phase = 'browser-launch';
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
    privateBrowser = await chromium.launch({ channel, ...launchOptions });
  } catch {
    channel = 'msedge';
    privateBrowser = await chromium.launch({ channel, ...launchOptions });
  }
  normal = await privateBrowser.newContext({ viewport: { width: 1440, height: 1000 } });
  report.browserChannel = channel;
  phase = 'anonymous-commercial-tour';
  report.tourCases = await checkDemoTour(privateBrowser, origin, root);
  await guardContext(normal, '198.18.242.1');
  const anonymous = await privateBrowser.newContext({ viewport: { width: 1440, height: 1000 } });
  await guardContext(anonymous, '198.18.242.2');
  const phone = await privateBrowser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await guardContext(phone, '198.18.242.3');

  phase = 'anonymous-shell';
  const anonymousPage = await pageFor(anonymous);
  const shell = await anonymousPage.goto(origin + '/form/' + DEMO_SLUG);
  assert.equal(shell.status(), 200);
  assert.equal(shell.headers()['www-authenticate'], undefined);
  await anonymousPage
    .getByRole('heading', { name: 'Demostración de RutaNova', exact: true })
    .waitFor();
  await expect(anonymousPage.getByText(/Necesitas una invitación vigente/)).toBeVisible();
  await expect(anonymousPage.locator('[name=recipientName]')).toHaveCount(0);
  await check(await anonymous.request.get(origin + '/api/public/' + DEMO_SLUG), 401);
  await capture(anonymousPage, 'demo-without-invitation-desktop.png');
  report.cases.push({
    name: 'anonymous-shell',
    basicAuthAbsent: true,
    businessConfigurationDenied: true,
    formFieldsAbsent: true,
  });

  phase = 'normal-desktop-invitation';
  const normalPage = await pageFor(normal);
  await openInvitation(normalPage, invitationA, 'desktop-invitation');
  phase = 'desktop-session-cookie';
  const cookies = await normal.cookies(origin);
  const cookie = cookies.find((value) => value.name === 'rutanova_demo_local');
  assert.equal(cookies.length === 1, true, 'DEMO_COOKIE_COUNT_INVALID');
  assert.ok(cookie && cookie.httpOnly && cookie.sameSite === 'Strict' && !cookie.secure);
  assert.equal(
    cookie?.domain === '127.0.0.1' && cookie?.path === '/',
    true,
    'DEMO_COOKIE_SCOPE_INVALID',
  );
  assert.ok(cookie.expires > Date.now() / 1000 && cookie.expires <= Date.now() / 1000 + 86400);
  assert.equal(
    await normalPage.evaluate(() => document.cookie === ''),
    true,
    'DEMO_SCRIPT_VISIBLE_COOKIE_PRESENT',
  );
  phase = 'desktop-public-assets';
  const assets = await normalPage.evaluate(() =>
    [...document.querySelectorAll('script[src],link[rel=stylesheet],link[rel=icon]')].map(
      (element) => element.src || element.href,
    ),
  );
  assert.ok(
    assets.length > 0 && assets.every((value) => new URL(value).origin === origin),
    'DEMO_ASSET_ORIGINS',
  );
  for (const url of assets) assert.equal((await normal.request.get(url)).status(), 200);
  await expect(
    normalPage.getByRole('img', { name: 'Logo de Negocio DEMO — datos ficticios', exact: true }),
  ).toHaveJSProperty('naturalWidth', 160);
  const registeredA = await registerSynthetic(normalPage, DEMO_PROFILES[1], 'desktop-registration');
  phase = 'desktop-confirmation-capture';
  await capture(normalPage, 'demo-confirmation-desktop.png');
  await check(
    await normal.request.post(origin + '/api/public/' + DEMO_SLUG + '/shipments', {
      headers: { Origin: origin, 'Idempotency-Key': registeredA.key },
      data: registeredA.body,
    }),
    200,
  );
  const pii = await check(
    await normal.request.post(origin + '/api/public/' + DEMO_SLUG + '/shipments', {
      headers: { Origin: origin, 'Idempotency-Key': randomUUID() },
      data: { ...registeredA.body, recipientName: 'Dato ajeno no autorizado' },
    }),
    422,
  );
  assert.equal(pii.code, 'DEMO_DATA_INVALID');
  assert.equal(rows(`SELECT used FROM demo_invites WHERE id='${invitationA.hash}'`)[0].used, 1);
  report.cases.push({
    name: 'normal-desktop',
    invitationFragmentRetired: true,
    isolatedNonPersistentContext: true,
    httpOnlyCookie: true,
    sameSiteStrictCookie: true,
    localDevelopmentCookieWithoutSecure: true,
    productionCookieVerifiedSeparatelyByUnitTests: true,
    assetsLoaded: true,
    calendarPreserved: true,
    noPublicDeliveryPrice: true,
    readonlySyntheticFields: true,
    syntheticRegistration: true,
    remaining: 4,
    idempotency: true,
    realDataRejected: true,
  });

  phase = 'private-routes-denied';
  for (const path of [
    '/app',
    '/login',
    '/registro',
    '/api/me',
    '/api/users',
    '/api/auth/get-session',
    '/api/admin/tenants',
    '/api/shipments',
    '/api/labels',
    '/api/exports/shipments.xlsx',
    '/api/public/another-tenant',
    '/assets/private-module.js.map',
  ]) {
    const response = await normal.request.get(origin + path);
    assert.equal(response.status(), 404, 'DEMO_PRIVATE_ROUTE_NOT_BLOCKED');
    assert.equal(response.headers()['www-authenticate'], undefined);
  }
  await check(
    await anonymous.request.post(origin + '/api/demo/exchange', {
      headers: { Origin: origin },
      data: { invitation: invitationA.token },
    }),
    401,
  );
  assert.equal(
    (await anonymous.cookies(origin)).length === 0,
    true,
    'DEMO_ANONYMOUS_COOKIE_PRESENT',
  );
  report.cases.push({
    name: 'private-routes',
    administrativeRoutes404: true,
    sessionNotAnAdminCredential: true,
    consumedInviteCannotStartNewSession: true,
    incognitoUnauthenticated: true,
  });

  phase = 'revocation';
  sql(`UPDATE demo_invites SET revoked_at=${Date.now()} WHERE id='${invitationA.hash}';`);
  await check(await normal.request.get(origin + '/api/demo/session'), 401);
  await check(
    await normal.request.post(origin + '/api/public/' + DEMO_SLUG + '/shipments', {
      headers: { Origin: origin, 'Idempotency-Key': registeredA.key },
      data: registeredA.body,
    }),
    401,
  );
  await normalPage.reload();
  await normalPage
    .getByRole('heading', { name: 'Demostración de RutaNova', exact: true })
    .waitFor();
  await expect(normalPage.locator('[name=recipientName]')).toHaveCount(0);
  await capture(normalPage, 'demo-revoked-desktop.png');
  report.cases.push({
    name: 'revocation',
    refreshDenied: true,
    oldRetryDenied: true,
    noAdditionalQuotaConsumption: true,
  });

  phase = 'incognito-mobile';
  const phonePage = await pageFor(phone);
  await openInvitation(phonePage, invitationB, 'mobile-invitation');
  phase = 'mobile-invited-capture';
  await expect(phonePage.locator('.demo-session-banner')).toContainText('5 registros disponibles');
  await capture(phonePage, 'demo-invited-mobile.png');
  await registerSynthetic(phonePage, DEMO_PROFILES[0], 'mobile-registration');
  phase = 'mobile-confirmation-capture';
  await capture(phonePage, 'demo-confirmation-mobile.png');
  assert.equal(rows(`SELECT used FROM demo_invites WHERE id='${invitationB.hash}'`)[0].used, 1);
  assert.equal(rows('SELECT COUNT(*) n FROM demo_shipments')[0].n, 2);
  const isolated = await phone.request.get(origin + '/api/shipments');
  assert.equal(isolated.status(), 404);
  report.cases.push({
    name: 'incognito-mobile',
    independentInvitation: true,
    mobileFormAndCalendar: true,
    noPageOverflow: true,
    syntheticRegistration: true,
    otherInviteRevocationDoesNotAffectSession: true,
  });

  phase = 'expiration';
  sql(`UPDATE demo_invites SET expires_at=created_at+1 WHERE id='${invitationB.hash}';`);
  await check(await phone.request.get(origin + '/api/demo/session'), 401);
  await phonePage.reload();
  await phonePage.getByRole('heading', { name: 'Demostración de RutaNova', exact: true }).waitFor();
  await expect(phonePage.locator('[name=recipientName]')).toHaveCount(0);
  await capture(phonePage, 'demo-expired-mobile.png');
  report.cases.push({
    name: 'expiration',
    existingCookieDenied: true,
    formUnavailableAfterExpiry: true,
  });
  assert.deepEqual(javascriptErrors, []);
  assert.equal(unexpectedPopups, 0);
  assert.equal(report.realProviderRequests, 0);
  report.passed = true;
} catch (error) {
  // Deliberately omit raw Playwright errors: they can contain the invitation fragment or cookies.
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
  report.errorCode = error?.name === 'TimeoutError' ? 'DEMO_BROWSER_TIMEOUT' : 'DEMO_CHECK_FAILED';
  if (activePage && !activePage.isClosed()) {
    try {
      await capture(activePage, 'demo-failure.png');
    } catch {
      /* Never capture a fragment-bearing error page. */
    }
  }
  process.exitCode = 1;
} finally {
  await normal?.close().catch(() => {});
  await privateBrowser?.close().catch(() => {});
  if (worker && worker.exitCode === null) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    else worker.kill('SIGTERM');
    worker.stdout.destroy();
    worker.stderr.destroy();
  }
  writeFileSync(join(reportFolder, 'browser-demo.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
