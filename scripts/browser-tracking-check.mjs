import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5194');
assert.equal(base.protocol, 'http:');
assert(['127.0.0.1', 'localhost'].includes(base.hostname));
assert.equal(base.pathname, '/');
const token = 'a'.repeat(64),
  browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
  });
const results = [];
let external = 0,
  providerCalls = 0;
mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
try {
  for (const width of [360, 390, 430, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      serviceWorkers: 'block',
    });
    let calls = 0;
    const errors = [];
    const packet = {
      shipmentReference: 'RN-SYNTHETIC',
      business: {
        name: 'Negocio de prueba',
        logoUrl: null,
        contactUrl: 'https://wa.me/51999111222',
      },
      carrierId: 'marvisur',
      status: 'at_destination',
      label: 'En destino',
      terminal: false,
      delivered: false,
      automaticUpdatesAvailable: false,
      updatedAt: '2026-12-04T12:00:00Z',
      officialTrackingUrl: 'https://www.expresomarvisur.com/',
      history: {
        items: [
          {
            status: 'at_destination',
            label: 'En destino',
            occurredAt: '2026-12-04T12:00:00Z',
            source: 'provider',
          },
        ],
        nextCursor: 20,
      },
    };
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) {
        external++;
        if (/tracking-peru/.test(url.hostname)) providerCalls++;
        return route.abort();
      }
      if (url.pathname.startsWith('/api/public/tracking/')) {
        calls++;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return route.fulfill({
          status: 200,
          json: url.searchParams.has('cursor')
            ? {
                ...packet,
                history: {
                  items: [
                    {
                      status: 'registered',
                      label: 'Recibido por el transportista',
                      occurredAt: '2026-12-03T12:00:00Z',
                      source: 'provider',
                    },
                  ],
                  nextCursor: null,
                },
              }
            : packet,
        });
      }
      if (url.pathname.startsWith('/api/'))
        return route.fulfill({ status: 401, json: { error: 'Synthetic unauthenticated fixture' } });
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    for (let visit = 0; visit < 3; visit++) {
      await page.goto(base.origin + '/seguimiento/' + token);
      await expect(page.getByRole('heading', { name: 'Pedido RN-SYNTHETIC' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'En destino' })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Ver movimientos anteriores' }).click();
    await expect(page.getByText('Recibido por el transportista', { exact: true })).toBeVisible();
    assert.equal(
      await page.evaluate(() => document.querySelector('meta[name="robots"]').content),
      'noindex,nofollow,noarchive',
    );
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.equal(
      await page.getByRole('link', { name: 'Contactar al negocio' }).getAttribute('href'),
      'https://wa.me/51999111222',
    );
    assert(
      !/DNI|PRIVATE RECIPIENT|securityCode|API_KEY/.test(await page.locator('main').innerText()),
    );
    await page.screenshot({
      path: new URL('../test-results/tracking-' + width + '.png', import.meta.url).pathname.replace(
        /^\/([A-Za-z]:)/,
        '$1',
      ),
      fullPage: true,
    });
    const priorCalls = calls;
    await page.goto(base.origin + '/seguimiento/invalid');
    await expect(page.getByRole('heading', { name: 'Seguimiento no disponible' })).toBeVisible();
    assert.equal(calls, priorCalls);
    assert.deepEqual(errors, []);
    results.push({
      width,
      visits: 3,
      pagination: true,
      overflow: false,
      invalidLink: true,
      apiRequests: calls,
    });
    await context.close();
  }
  assert.equal(external, 0);
  assert.equal(providerCalls, 0);
  const report = { localSyntheticOnly: true, providerCalls, external, results, passed: true };
  writeFileSync(
    new URL('../test-results/browser-tracking.json', import.meta.url),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
