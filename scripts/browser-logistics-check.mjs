import {
  chooseDeliveryMethod,
  chooseAgency,
  agencySearch,
  agencyOption,
  openAgencyFilters,
} from './lib/public-form-browser.mjs';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { defaultFulfillment } from '../shared/fulfillment.ts';
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Solo se permiten pruebas locales con datos sintéticos.');
mkdirSync('test-results', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const config = defaultFulfillment();
config.dispatchSchedule = {
  ...config.dispatchSchedule,
  weekdays: [1, 3, 5],
  cutoffTime: '18:00',
  allowSameDay: true,
};
let submitted;
try {
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    for (const carrier of ['shalom', 'marvisur']) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.install({ time: new Date('2026-11-02T22:00:00Z') });
      const agency = {
        id: 'synthetic-' + carrier,
        carrierId: carrier,
        name: 'DEMO Agencia sintética ' + carrier,
        department: 'LIMA',
        province: 'LIMA',
        district: carrier === 'shalom' ? '' : 'MIRAFLORES',
        address: 'Dirección sintética 123',
        active: true,
        isDemo: false,
        source: 'Fixture UI explícito, no catálogo real',
        services: { pickup: true },
      };
      await page.route('**/api/me', (route) =>
        route.fulfill({ status: 401, json: { error: 'Sin sesión sintética' } }),
      );
      await page.route('**/api/public/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/shipments')) {
          submitted = route.request().postDataJSON();
          await route.fulfill({
            json: {
              shipment: { id: 'synthetic', reference: 'RN-UI-SYNTHETIC' },
              whatsapp: { enabled: false, url: null, message: 'Registro sintético, no enviar.' },
            },
          });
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
              districts: carrier === 'shalom' ? [] : ['MIRAFLORES'],
              catalog: { lastSyncedAt: '2026-11-02T20:00:00Z' },
            },
          });
          return;
        }
        const serverNow = await page.evaluate(() => new Date().toISOString());
        await route.fulfill({
          json: {
            tenant: {
              name: 'Negocio sintético UI',
              slug: 'browser-logistics',
              phone: '999111222',
              fulfillment: config,
            },
            serverNow,
            carriers: [
              { id: carrier, name: carrier === 'shalom' ? 'Shalom' : 'Marvisur', active: true },
            ],
            agencies: [],
            submissionProtection: {
              formToken: 'synthetic-ui-only',
              expiresAt: '2026-11-03T22:59:59Z',
              minimumSubmitAt: '2026-11-02T22:00:00Z',
              turnstileSiteKey: null,
            },
          },
        });
      });
      await page.goto(base + '/form/browser-logistics');
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await chooseDeliveryMethod(page, carrier);
      await chooseAgency(page, agency.id);
      await expect(page.getByText('Hora de corte: 18:00', { exact: false })).toBeVisible();
      if (agency.district)
        await expect(page.locator('.rn-agency-selected')).toContainText(agency.district);
      if (carrier === 'shalom')
        await expect(
          page.getByText('Este punto no informa un distrito.', { exact: false }),
        ).toBeVisible();
      await page
        .getByRole('button', { name: 'Selecciona tu fecha de despacho', exact: true })
        .click();
      await page.locator('[data-date="2026-11-02"]').click();
      assert.equal(await page.locator('[name=scheduledDate]').inputValue(), '2026-11-02');
      await page.clock.pauseAt(new Date('2026-11-02T22:59:59Z'));
      // The UI uses the server clock offset measured after fixture delivery.
      // Allow delivery latency; exact cutoff boundaries are covered by fulfillment unit tests.
      await page.clock.fastForward(5000);
      await expect(page.locator('[name=scheduledDate]')).toHaveValue('');
      await expect(
        page.getByText('La fecha seleccionada dejó de estar disponible', { exact: false }),
      ).toBeVisible();
      await page
        .getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true })
        .click();
      assert.equal(await page.locator('[name=scheduledDate]').inputValue(), '');
      await expect(page.locator('[data-date="2026-11-04"]')).toBeFocused();
      await page.locator('[data-date="2026-11-04"]').click();
      const promotion = page.getByRole('complementary', { name: 'Conoce RutaNova' });
      await expect(promotion.getByText('Potenciado por RutaNova', { exact: true })).toBeVisible();
      const href = await promotion
        .getByRole('link', { name: 'Consultar por WhatsApp a RutaNova' })
        .getAttribute('href');
      assert.equal(new URL(href).pathname, '/51924868826');
      assert.ok(
        new URL(href).searchParams.get('text').startsWith('Hola, vi RutaNova en un formulario'),
      );
      assert.ok(!href.includes('999111222'));
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Cliente sintético UI');
      await page.locator('[name=privacyAccepted]').check();
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await page.getByText('RN-UI-SYNTHETIC', { exact: true }).waitFor();
      assert.equal(submitted.district, agency.district);
      assert.equal(submitted.carrierId, carrier);
      assert.equal(submitted.province, 'LIMA');
      assert.equal(submitted.agencyId, agency.id);
      assert.equal(submitted.scheduledDate, '2026-11-04');
      assert.ok(!href.includes('999222333'));
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      assert.deepEqual(errors, []);
      await page.screenshot({
        path: 'test-results/logistics-' + carrier + '-' + view + '.png',
        fullPage: true,
      });
      await context.close();
    }
  }
  console.log(
    'OK: Shalom y Marvisur con recojo confirmado solo en fixtures sintéticos, en escritorio/móvil; distrito ausente sin inventar, corte de Lima con página abierta, nueva fecha confirmada, WhatsApp comercial separado sin datos del comprador y sin mensajes reales. No prueba un catálogo autorizado real.',
  );
} finally {
  await browser.close();
}
