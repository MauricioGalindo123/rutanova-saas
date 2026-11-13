import {
  chooseDeliveryMethod,
  chooseAgency,
  agencySearch,
  agencyOption,
  openAgencyFilters,
} from './lib/public-form-browser.mjs';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { defaultFulfillment } from '../shared/fulfillment.ts';
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('LOCAL_SYNTHETIC_ONLY');
mkdirSync('test-results', { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const report = { localOnly: true, syntheticFixtures: true, realProviderRequests: 0, cases: [] };
try {
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    for (const scenario of ['shalom', 'marvisur', 'shalom-unknown', 'quota-error']) {
      const carrier = scenario === 'marvisur' ? 'marvisur' : 'shalom';
      const unknown = scenario === 'shalom-unknown';
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const errors = [],
        calls = [];
      let submitted;
      page.on('pageerror', (e) => errors.push(e.message));
      await page.clock.install({ time: new Date('2026-11-02T22:00:00Z') });
      const config = defaultFulfillment();
      config.dispatchSchedule = {
        ...config.dispatchSchedule,
        weekdays: [1, 3, 5],
        cutoffTime: '18:00',
        allowSameDay: true,
      };
      await page.route('https://api.tracking-peru.com/**', (route) => {
        report.realProviderRequests++;
        return route.abort();
      });
      await page.route('**/api/me', (route) =>
        route.fulfill({ status: 401, json: { error: 'Fixture sin sesión' } }),
      );
      const agencyFor = (n) => ({
        id: 'direct-synthetic-' + carrier + '-' + n,
        externalId: String(n),
        carrierId: carrier,
        name: 'DEMO ' + carrier + ' página ' + n,
        department: 'LIMA',
        province: 'LIMA',
        district: carrier === 'shalom' ? '' : 'MIRAFLORES',
        address: 'Dirección ficticia 123',
        active: true,
        isDemo: true,
        source: 'Fixture sintético; no catálogo real',
        services: unknown ? {} : { pickup: true },
        selectionToken: 'synthetic-selection-' + carrier + '-' + n,
      });
      await page.route('**/api/public/**', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/agencies')) {
          calls.push(url);
          if (scenario === 'quota-error')
            return route.fulfill({
              status: 429,
              json: {
                error: 'Presupuesto de consultas agotado. Consulta con el negocio.',
                code: 'DIRECT_QUOTA_EXHAUSTED',
              },
            });
          const n = Number(url.searchParams.get('page'));
          return route.fulfill({
            json: {
              agencies: [agencyFor(n)],
              total: 41,
              page: n,
              pageSize: 20,
              departments: ['LIMA'],
              provinces: ['LIMA'],
              districts: carrier === 'shalom' ? [] : ['MIRAFLORES'],
              catalog: { filterScope: 'page', providerTotal: 41 },
            },
          });
        }
        if (url.pathname.endsWith('/shipments')) {
          submitted = route.request().postDataJSON();
          return route.fulfill({
            json: {
              shipment: { id: 'synthetic-record', reference: 'RN-DIRECT-' + scenario + '-' + view },
              whatsapp: {
                enabled: false,
                url: null,
                message: 'Datos ficticios para prueba local.',
              },
            },
          });
        }
        return route.fulfill({
          json: {
            logisticsMode: 'direct-synthetic',
            tenant: {
              name: 'Negocio DEMO local',
              slug: 'direct-browser',
              phone: '999111222',
              fulfillment: config,
            },
            serverNow: await page.evaluate(() => new Date().toISOString()),
            carriers: [
              { id: carrier, name: carrier === 'shalom' ? 'Shalom' : 'Marvisur', active: true },
            ],
            agencies: [],
            submissionProtection: {
              formToken: 'synthetic-only',
              expiresAt: '2026-11-03T22:59:59Z',
              minimumSubmitAt: '2026-11-02T21:59:50Z',
              turnstileSiteKey: null,
            },
          },
        });
      });
      await page.goto(base + '/form/direct-browser');
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await chooseDeliveryMethod(page, carrier);
      await expect(agencySearch(page)).toBeVisible();
      await expect(page.getByText('Busca en esta página.', { exact: false })).toBeVisible();
      await agencySearch(page).click();
      if (scenario === 'quota-error') {
        await expect(
          page.getByText('Presupuesto de consultas agotado.', { exact: false }),
        ).toBeVisible();
        assert.equal(calls.length, 1, 'No reintenta automáticamente ante cuota agotada.');
        await context.close();
        report.cases.push({ view, scenario, quotaErrorVisible: true, noAutomaticRetry: true });
        continue;
      }
      await expect(agencySearch(page)).toBeEnabled();
      assert.equal(calls.length, 1);
      for (const u of calls) {
        assert.equal(u.searchParams.get('pageSize'), '20');
        for (const name of ['q', 'department', 'province', 'district'])
          assert.equal(u.searchParams.has(name), false);
      }
      const search = agencySearch(page);
      if (unknown) {
        await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(0);
        await search.fill('pendiente');
        await page.clock.runFor(350);
        await search.fill('');
        await page.clock.runFor(350);
        assert.equal(calls.length, 1);
        assert.equal(submitted, undefined);
        await context.close();
        report.cases.push({
          view,
          scenario,
          unknownPickupNotSelectable: true,
          filtersWithoutRequests: true,
        });
        continue;
      }
      await page.getByRole('button', { name: 'Ver más agencias', exact: true }).click();
      const agency = agencyFor(2);
      await expect(agencyOption(page, agency.id)).toBeVisible();
      assert.equal(calls.length, 2);
      await search.fill('sin coincidencia');
      await page.clock.runFor(350);
      await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(0);
      await search.fill('DEMO');
      await page.clock.runFor(350);
      await expect(agencyOption(page, agency.id)).toBeVisible();
      await openAgencyFilters(page);
      await page.getByLabel('Departamento', { exact: true }).selectOption('LIMA');
      await page.getByLabel('Provincia', { exact: true }).selectOption('LIMA');
      if (carrier === 'marvisur')
        await page.getByLabel('Distrito o localidad', { exact: true }).selectOption('MIRAFLORES');
      assert.equal(
        calls.length,
        2,
        'Escribir y filtrar desde página2 no debe volver a página1 ni consultar proveedor.',
      );
      await expect(
        page.locator('.rn-agency-pages').getByText('Página 2', { exact: false }),
      ).toBeVisible();
      await chooseAgency(page, agency.id);
      if (agency.district)
        await expect(page.locator('.rn-agency-selected')).toContainText(agency.district);
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await page.locator('[name=privacyAccepted]').check();
      await page
        .getByRole('button', { name: 'Selecciona tu fecha de despacho', exact: true })
        .click();
      await page.locator('[data-date="2026-11-02"]').click();
      await page.screenshot({
        path: 'test-results/direct-logistics-' + carrier + '-' + view + '.png',
        fullPage: true,
      });
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await page.getByText('RN-DIRECT-' + scenario + '-' + view, { exact: true }).waitFor();
      assert.equal(submitted.agencySelectionToken, agency.selectionToken);
      assert.equal(submitted.agencyId, agency.id);
      assert.equal(submitted.carrierId, carrier);
      assert.equal(submitted.district, agency.district);
      assert.equal(submitted.scheduledDate, '2026-11-02');
      assert.equal(calls.length, 2);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
      assert.deepEqual(errors, []);
      report.cases.push({
        view,
        scenario,
        selection: true,
        signedTokenSubmitted: true,
        filtersWithoutRequests: true,
        pageRequests: calls.length,
        noOverflow: true,
      });
      await context.close();
    }
  }
  assert.equal(report.realProviderRequests, 0);
  report.passed = true;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  mkdirSync('.local-backups', { recursive: true });
  writeFileSync(
    '.local-backups/browser-direct-logistics-result.json',
    JSON.stringify(report, null, 2) + '\n',
  );
}
