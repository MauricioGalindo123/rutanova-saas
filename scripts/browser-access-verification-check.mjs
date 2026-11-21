import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { APPROVED_LEGAL_VERSION, APPROVED_LEGAL_DOCUMENTS } from '../shared/approved-legal.ts';

// Local UI only. No real account, challenge, credential or external request is used.
const root = new URL('../', import.meta.url),
  base = 'http://127.0.0.1:5193';
const output = new URL('../test-results/access-verification/', import.meta.url);
const requests = [],
  errors = [],
  screenshots = [];
let vite, browser;
const session = {
  user: {
    id: 'fixture-owner',
    name: 'Responsable ficticio',
    email: 'owner@example.test',
    role: 'user',
  },
  tenant: { id: 'fixture-business', name: 'Negocio ficticio' },
  membership: { role: 'admin', permissions: [] },
  subscription: { active: true },
};
async function start() {
  try {
    await fetch(base);
    throw Error('LOCAL_TEST_PORT_ALREADY_USED');
  } catch (error) {
    if (error.message === 'LOCAL_TEST_PORT_ALREADY_USED') throw error;
  }
  vite = spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      '--config',
      'vite.production.config.ts',
      '--host',
      '127.0.0.1',
      '--port',
      '5193',
      '--strictPort',
    ],
    { cwd: root, windowsHide: true, stdio: 'ignore' },
  );
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(base)).ok) return;
    } catch {}
    await pause(100);
  }
  throw Error('LOCAL_TEST_SERVER_UNAVAILABLE');
}
try {
  await mkdir(output, { recursive: true });
  await start();
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      serviceWorkers: 'block',
    });
    let signedIn = false;
    await context.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin === 'https://challenges.cloudflare.com')
        return route.fulfill({
          contentType: 'application/javascript',
          body: 'window.turnstile={render:function(node,opts){if(opts.action!=="registration")throw Error("wrong action");queueMicrotask(()=>opts.callback("synthetic-token"));return "synthetic-widget";},remove:function(){}};',
        });
      if (url.origin !== base) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const record = { method: req.method(), path: url.pathname };
      requests.push(record);
      const send = (data, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (url.pathname === '/api/me')
        return signedIn ? send(session) : send({ error: 'Inicia sesión.' }, 401);
      if (url.pathname === '/api/production/status')
        return send({
          beta: false,
          verification: true,
          paymentsEnabled: false,
          turnstileSiteKey: 'synthetic-site',
        });
      if (url.pathname === '/api/register') {
        const data = req.postDataJSON();
        assert.equal(data.turnstileToken, 'synthetic-token');
        assert.equal(data.email, 'owner@example.test');
        assert.equal(data.termsAccepted, true);
        assert.equal(data.dpaAccepted, true);
        assert.equal(data.authorityConfirmed, true);
        assert.equal(data.legalVersion, APPROVED_LEGAL_VERSION);
        assert.equal(data.legalDigest, 'a'.repeat(64));
        return send({ requiresVerification: true, email: data.email }, 201);
      }
      if (url.pathname === '/api/legal/documents')
        return send({
          version: APPROVED_LEGAL_VERSION,
          effectiveAt: '2026-11-20T17:00:00.000Z',
          digest: 'a'.repeat(64),
          documents: APPROVED_LEGAL_DOCUMENTS.map((doc) => ({ ...doc, sha256: 'b'.repeat(64) })),
          operator: {
            name: 'Operador ficticio',
            address: 'Dirección ficticia',
            email: 'owner@example.test',
          },
        });
      if (url.pathname === '/api/auth/sign-in/email') {
        signedIn = true;
        return send({ user: session.user });
      }
      if (url.pathname === '/api/auth/sign-out') {
        signedIn = false;
        return send({ success: true });
      }
      if (url.pathname === '/api/auth/request-password-reset') {
        assert.equal(req.postDataJSON().email, 'owner@example.test');
        return send({ status: true });
      }
      errors.push('Unexpected local API ' + url.pathname);
      return send({ error: 'Fuera del ensayo.' }, 500);
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base + '/registro');
    await expect(
      page.getByText(/Prueba de acceso disponible sólo para cuentas autorizadas/),
    ).toBeVisible();
    await page.locator('[name="name"]').fill('Responsable ficticio');
    await page.locator('[name="businessName"]').fill('Negocio ficticio');
    await page.locator('[name="email"]').fill('owner@example.test');
    await page.locator('[name="password"]').fill('Synthetic_Password_2026!');
    await page.locator('[name="phone"]').fill('999111222');
    await page.locator('[name="termsAccepted"]').check();
    await page.locator('[name="dpaAccepted"]').check();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/verificar-correo\?/);
    await page.goto(base + '/login');
    await page.locator('[name="email"]').fill('owner@example.test');
    await page.locator('[name="password"]').fill('Synthetic_Password_2026!');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(base + '/comprobacion');
    await expect(page.getByRole('heading', { name: 'Sesión comprobada' })).toBeVisible();
    await expect(page.getByText('owner@example.test', { exact: true })).toBeVisible();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
    );
    const filename = 'session-' + width + '.png';
    await page.screenshot({
      path: new URL(filename, output).pathname.replace(/^\/(\w:)/, '$1'),
      fullPage: true,
      animations: 'disabled',
    });
    screenshots.push(filename);
    await page.getByRole('link', { name: 'Probar recuperación de contraseña' }).click();
    await page.locator('[name="email"]').fill('owner@example.test');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText(/Si el correo tiene una cuenta/)).toBeVisible();
    await page.goto(base + '/comprobacion');
    await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
    await expect(page).toHaveURL(base + '/login');
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.equal(
    requests.some((row) => /^\/api\/(?:public|users|admin|billing|shipments)/.test(row.path)),
    false,
  );
  const report = {
    passed: true,
    syntheticOnly: true,
    externalNetworkRequests: 0,
    viewports: [1440, 390],
    checks: [
      'Turnstile sintético con acción registration',
      'registro y aviso de verificación',
      'login lleva a comprobación sin cargar panel',
      'recuperación sin revelar existencia',
      'logout y ausencia de desbordamiento horizontal',
    ],
    screenshots,
  };
  await writeFile(new URL('RESULTS.json', output), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  vite?.kill('SIGTERM');
}
