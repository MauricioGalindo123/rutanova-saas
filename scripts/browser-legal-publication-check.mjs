import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { handlePublicLanding } from '../server/public-landing.ts';
import { publicLegalResponse } from '../server/public-legal.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

// Browser rendering of real local handlers/build, all remote requests intercepted.
// Domains here describe the intended routing, not evidence of a remote deployment.
const root = resolve(import.meta.dirname, '..');
const output = join(root, 'test-results/legal-publication');
const appOrigin = 'https://app.rutanova.org.pe',
  landingOrigin = 'https://rutanova.org.pe';
const env = {
  ENVIRONMENT: 'production',
  APP_ORIGIN: appOrigin,
  PRODUCTION_RELEASE_MODE: 'locked',
  PRODUCTION_LEGAL_APPROVED: 'true',
  PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
  PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
  LEGAL_OPERATOR_NAME: 'Operador ficticio de pruebas',
  LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia para ensayo local',
  LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
  DB: {
    prepare() {
      throw Error('LEGAL_BROWSER_DB_ACCESS');
    },
  },
};
const mimes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
const assets = {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    assert.ok(
      /^\/(?:index\.html|assets\/[A-Za-z0-9_.-]+|favicon\.svg|rutanova-mapa-integrado\.webp)$/.test(
        path,
      ),
    );
    return new Response(await readFile(join(root, 'dist-landing', path.slice(1))), {
      headers: { 'Content-Type': mimes[extname(path)] },
    });
  },
};
let browser;
const report = {
  localOnly: true,
  remoteRequests: 0,
  remoteChanges: 0,
  syntheticIdentity: true,
  version: APPROVED_LEGAL_VERSION,
  cases: [],
  screenshots: [],
  errors: [],
};
try {
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  for (const width of [360, 390, 430, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      serviceWorkers: 'block',
    });
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const input = new Request(url, { method: request.method() });
      let response;
      if (url.origin === landingOrigin)
        response = await handlePublicLanding(input, {
          ENVIRONMENT: 'production',
          PUBLIC_ORIGIN: landingOrigin,
          ASSETS: assets,
        });
      else if (url.origin === appOrigin) response = await publicLegalResponse(input, env);
      if (!response) {
        report.errors.push('UNEXPECTED_REQUEST_BLOCKED');
        return route.abort();
      }
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    page.on('pageerror', () => report.errors.push('PAGE_ERROR'));
    await page.goto(landingOrigin);
    await page.locator('.marketing-footer').scrollIntoViewIfNeeded();
    const links = page.locator('.marketing-footer a[href^="/legal/"]');
    await expect(links).toHaveCount(3);
    await links.filter({ hasText: 'Privacidad' }).click();
    await page.waitForURL(appOrigin + '/legal/privacidad');
    for (const [id, title] of [
      ['privacidad', 'Aviso de privacidad de RutaNova'],
      ['terminos', 'Condiciones del servicio de RutaNova'],
      ['tratamiento', 'Tratamiento de datos por cuenta del negocio'],
    ]) {
      await page.goto(appOrigin + '/legal/' + id);
      const heading = page.locator('h1');
      await expect(heading).toContainText(title);
      await expect(
        page.getByText('Versión: ' + APPROVED_LEGAL_VERSION, { exact: true }),
      ).toBeVisible();
      assert.equal(await page.locator('form,input,script').count(), 0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      assert.equal(overflow, false, width + ':' + id);
      await expect(page.locator('time')).toHaveAttribute(
        'datetime',
        env.PRODUCTION_LEGAL_EFFECTIVE_AT,
      );
      const body = await page.locator('body').innerText();
      assert.doesNotMatch(body, /Tracking Perú|Proveedor de catálogo|BORRADOR PRIVADO/);
      for (const target of ['privacidad', 'terminos', 'tratamiento'])
        await expect(page.locator('nav a[href="/legal/' + target + '"]')).toHaveCount(1);
      await page.locator('nav a').first().focus();
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'A');
      const name = width + '-' + id + '.png';
      if ([390, 1440].includes(width)) {
        await page.screenshot({ path: join(output, name) });
        report.screenshots.push('test-results/legal-publication/' + name);
      }
      report.cases.push({
        width,
        document: id,
        visible: true,
        horizontalOverflow: false,
        exactVersion: true,
        keyboardNavigation: true,
      });
    }
    await context.close();
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await browser?.close();
  await writeFile(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report));
