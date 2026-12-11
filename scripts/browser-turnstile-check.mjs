import {
  chooseDeliveryMethod,
  chooseAgency,
  agencySearch,
  agencyOption,
} from './lib/public-form-browser.mjs';
import { chromium, webkit, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Solo pruebas locales con datos sintéticos.');
const useWebKit = process.argv.includes('--webkit');
const browser = useWebKit
  ? await webkit.launch({ headless: true })
  : await chromium.launch({ channel: 'msedge', headless: true });
const fulfillment = defaultFulfillment();
fulfillment.dispatchSchedule.allowSameDay = true;
fulfillment.dispatchSchedule.weekdays = [1, 2, 3, 4, 5, 6, 7];
const agency = {
  id: 'synthetic-turnstile-agency',
  carrierId: 'shalom',
  name: 'Agencia sintética de prueba',
  department: 'LIMA',
  province: 'LIMA',
  district: '',
  address: 'Dirección sintética',
  active: true,
  isDemo: false,
  source: 'Fixture explícito; no catálogo real',
};
try {
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    if (useWebKit && view !== 'mobile') continue;
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: view === 'mobile',
      hasTouch: view === 'mobile',
    });
    // Faithful SDK double: default response-field=true injects cf-turnstile-response.
    // It never obtains real tokens or contacts Cloudflare.
    await context.addInitScript(() => {
      window.fixtureRenderCount = 0;
      window.turnstile = {
        render(element, options) {
          window.fixtureOptions = options;
          window.fixtureRenderCount++;
          if (options['response-field'] !== false) {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = 'cf-turnstile-response';
            input.value = 'synthetic-default-sdk-field';
            element.append(input);
          }
          return String(window.fixtureRenderCount);
        },
        remove() {},
      };
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.clock.install({ time: new Date('2026-11-05T15:00:00Z') });
    await page.route('https://challenges.cloudflare.com/**', (route) => route.abort());
    await page.route('**/api/me', (route) =>
      route.fulfill({ status: 401, json: { error: 'Sin sesión' } }),
    );
    const posts = [];
    await page.route('**/api/public/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/shipments')) {
        posts.push(route.request().postDataJSON());
        await route.fulfill(
          posts.length === 1
            ? {
                status: 422,
                json: { error: 'Token sintético vencido.', code: 'CHALLENGE_INVALID' },
              }
            : {
                json: {
                  shipment: { reference: 'RN-TURNSTILE-SYNTHETIC' },
                  whatsapp: { enabled: false, url: null, message: 'Prueba sintética' },
                },
              },
        );
        return;
      }
      if (url.pathname.endsWith('/agencies')) {
        await route.fulfill({
          json: {
            agencies: [agency],
            total: 1,
            page: 1,
            pageSize: 50,
            departments: ['LIMA'],
            provinces: ['LIMA'],
            districts: [],
            catalog: { lastSyncedAt: '2026-11-05T14:00:00Z' },
          },
        });
        return;
      }
      const protection = {
        formToken: 'synthetic-form-ticket',
        expiresAt: '2026-11-05T15:30:00Z',
        minimumSubmitAt: '2026-11-05T15:00:00Z',
        turnstileSiteKey: 'synthetic-public-site-key',
      };
      await route.fulfill({
        json: url.pathname.endsWith('/challenge')
          ? protection
          : {
              tenant: {
                name: 'Negocio sintético Turnstile',
                slug: 'turnstile-test',
                phone: '999111222',
                fulfillment,
              },
              serverNow: '2026-11-05T15:00:00Z',
              carriers: [{ id: 'shalom', name: 'Shalom', active: true }],
              agencies: [],
              submissionProtection: protection,
            },
      });
    });
    await page.goto(base + '/form/turnstile-test', { waitUntil: 'commit' });
    const phone = page.locator('[name=phone]');
    await phone.click();
    await phone.pressSequentially('999222333');
    await expect(phone).toHaveValue('999222333');
    await page.locator('[name=recipientName]').fill('Persona sintética');
    await chooseDeliveryMethod(page, 'shalom');
    await chooseAgency(page, agency.id);
    await expect(
      page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }),
    ).toBeHidden();
    await page
      .getByRole('button', { name: 'Selecciona tu fecha de despacho', exact: true })
      .click();
    await page.locator('[data-date="2026-11-06"]').click();
    await page.locator('[name=privacyAccepted]').check();
    await expect.poll(() => page.evaluate(() => window.fixtureRenderCount)).toBeGreaterThan(0);
    assert.deepEqual(
      await page.evaluate(() => ({
        action: window.fixtureOptions.action,
        responseField: window.fixtureOptions['response-field'],
        sitekey: window.fixtureOptions.sitekey,
      })),
      { action: 'shipment', responseField: false, sitekey: 'synthetic-public-site-key' },
    );
    assert.equal(await page.locator('[name=cf-turnstile-response]').count(), 0);
    const submit = page.getByRole('button', { name: 'Agendar y ver resumen', exact: true });
    await submit.click();
    assert.equal(posts.length, 0, 'Sin token no debe enviarse el formulario.');
    await expect(
      page.getByText('Completa la verificación contra registros automatizados.', { exact: true }),
    ).toBeVisible();
    await page.evaluate(() => window.fixtureOptions.callback('synthetic-token-expiring'));
    await page.evaluate(() => window.fixtureOptions['expired-callback']());
    await submit.click();
    assert.equal(posts.length, 0, 'Un token expirado no debe enviarse.');
    await page.evaluate(() => window.fixtureOptions.callback('synthetic-token-rejected'));
    const previousRender = await page.evaluate(() => window.fixtureRenderCount);
    await submit.click();
    await expect
      .poll(() => page.evaluate(() => window.fixtureRenderCount))
      .toBeGreaterThan(previousRender);
    await expect(page.locator('[name=recipientName]')).toHaveValue('Persona sintética');
    await expect(page.locator('[name=scheduledDate]')).toHaveValue('2026-11-06');
    await page.evaluate(() => window.fixtureOptions.callback('synthetic-token-accepted'));
    await submit.click();
    await expect(page.getByText('RN-TURNSTILE-SYNTHETIC', { exact: true })).toBeVisible();
    assert.equal(posts.length, 2);
    assert.equal(posts[0].turnstileToken, 'synthetic-token-rejected');
    assert.equal(posts[1].turnstileToken, 'synthetic-token-accepted');
    assert.ok(posts.every((body) => !Object.hasOwn(body, 'cf-turnstile-response')));
    assert.ok(posts.every((body) => !Object.hasOwn(body, 'TURNSTILE_SECRET_KEY')));
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      'OK Turnstile UI ' +
        view +
        ': falta/expiración, rechazo, reintento y datos conservados; SDK y API simulados.',
    );
    await context.close();
  }
} finally {
  await browser.close();
}
