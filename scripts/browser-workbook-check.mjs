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
const origin = new URL(base).origin;
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('LOCAL_FIXTURES_ONLY');
mkdirSync('test-results', { recursive: true });
mkdirSync('.local-backups', { recursive: true });
const report = {
  localOnly: true,
  explicitUiFixtures: true,
  actualWorkbookImportedByThisRunner: false,
  requiresSeparateBackendImportVerification: true,
  nonPersistentContexts: true,
  realLocationUsed: false,
  browserGeolocationEmulated: true,
  realProviderRequests: 0,
  realMessagesSent: 0,
  realMobileDevice: false,
  cases: [],
  passed: false,
};
let phase = 'browser-launch';
let browser;
const errors = [];
try {
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--disable-background-networking', '--disable-sync'],
    });
  } catch {
    browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: ['--disable-background-networking', '--disable-sync'],
    });
  }
  const configuration = defaultFulfillment();
  const me = {
    user: {
      id: 'synthetic-user',
      name: 'Operador sintético',
      email: 'workbook-ui@example.test',
      role: 'superadmin',
    },
    tenant: {
      id: 'synthetic-tenant',
      name: 'Negocio sintético',
      slug: 'synthetic-workbook',
      phone: '000000000',
      retentionDays: 365,
      enabledCarriers: ['shalom', 'marvisur'],
      fulfillment: configuration,
    },
    membership: { role: 'admin', permissions: [] },
    subscription: {
      plan: 'empresa',
      name: 'Empresa',
      features: ['labels', 'exports', 'statistics', 'collaborators'],
      maxUsers: 10,
      active: true,
      monthlyLimit: 3000,
      used: 0,
      price: 79,
    },
  };
  const agencies = [
    {
      id: 'synthetic-neighbor',
      carrierId: 'shalom',
      name: 'DEMO agencia vecina',
      department: 'LIMA',
      province: 'LIMA',
      district: 'SURQUILLO',
      address: 'Dirección sintética vecina 123',
      distanceKm: 0.5,
    },
    {
      id: 'synthetic-manual',
      carrierId: 'shalom',
      name: 'DEMO agencia manual',
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
      address: 'Dirección sintética manual 456',
      distanceKm: 1.2,
    },
  ].map((a) => ({
    ...a,
    active: true,
    isDemo: true,
    source: 'synthetic-ui',
    updatedAt: new Date().toISOString(),
    services: { pickup: true },
  }));
  const protection = {
    formToken: 'synthetic-ui-only-no-real-authorization',
    minimumSubmitAt: new Date(Date.now() - 10000).toISOString(),
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    turnstileSiteKey: null,
  };
  const previewBase = {
    digest: 'a'.repeat(64),
    revision: 0,
    rowsRead: 760,
    uniqueRecords: 760,
    duplicatesRemoved: 0,
    activeRecords: 0,
    pendingRecords: 760,
    canImport: false,
    missingLicenses: ['shalom', 'marvisur'],
    applied: false,
    alreadyImported: false,
    changes: { inserted: 760, updated: 0, unchanged: 0, absentKept: 0 },
    issues: [],
    workbookSummary: {
      published: 704,
      unpublished: 56,
      suggested: 680,
      requiresReview: 66,
      candidateDestinations: 676,
      guideFormulaCells: 6,
      byCarrier: [
        { carrierId: 'shalom', records: 565, candidateDestinations: 499 },
        { carrierId: 'marvisur', records: 195, candidateDestinations: 177 },
      ],
    },
  };
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      geolocation: { latitude: -12.10123, longitude: -77.02345 },
    });
    await context.grantPermissions(['geolocation'], { origin });
    const nearbyCalls = [],
      workbookCalls = [],
      submitted = [];
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/me') return route.fulfill({ json: me });
      if (url.pathname === '/api/platform/contact')
        return route.fulfill({ json: { whatsappUrl: null } });
      if (url.pathname === '/api/public/synthetic-workbook')
        return route.fulfill({
          json: {
            tenant: me.tenant,
            carriers: [
              { id: 'shalom', name: 'Shalom' },
              { id: 'marvisur', name: 'Marvisur' },
            ],
            agencies: [],
            serverNow: new Date().toISOString(),
            submissionProtection: protection,
          },
        });
      if (url.pathname === '/api/public/synthetic-workbook/challenge')
        return route.fulfill({ json: protection });
      if (
        url.pathname === '/api/public/synthetic-workbook/agencies' ||
        url.pathname === '/api/public/synthetic-workbook/agencies/nearby'
      ) {
        const nearby = url.pathname.endsWith('/nearby');
        let rows = agencies.filter((a) => a.carrierId === url.searchParams.get('carrierId'));
        const query = (url.searchParams.get('q') || '').toLowerCase();
        if (query)
          rows = rows.filter((a) => (a.name + ' ' + a.address).toLowerCase().includes(query));
        if (nearby) {
          assert.equal(request.method(), 'POST');
          assert.equal(
            url.searchParams.has('latitude') || url.searchParams.has('longitude'),
            false,
          );
          const body = request.postDataJSON();
          assert.equal(body.latitude === -12.10123 && body.longitude === -77.02345, true);
          nearbyCalls.push({ carrierId: url.searchParams.get('carrierId'), q: query });
        } else {
          for (const key of ['department', 'province', 'district'])
            if (url.searchParams.get(key))
              rows = rows.filter((a) => a[key] === url.searchParams.get(key));
        }
        return route.fulfill({
          json: {
            agencies: rows,
            total: rows.length,
            page: 1,
            pageSize: 50,
            departments: ['LIMA'],
            provinces: ['LIMA'],
            districts: ['MIRAFLORES', 'SURQUILLO'],
            ...(nearby
              ? {
                  proximity: {
                    mode: 'straight-line',
                    filtersExpanded: true,
                    coordinatesMissing: 0,
                  },
                }
              : {}),
          },
        });
      }
      if (url.pathname === '/api/public/synthetic-workbook/shipments') {
        const body = request.postDataJSON();
        assert.equal(body.agencyId, 'synthetic-neighbor');
        assert.equal(body.district, 'SURQUILLO');
        assert.equal('latitude' in body || 'longitude' in body || 'scope' in body, false);
        submitted.push(true);
        return route.fulfill({
          status: 201,
          json: {
            shipment: { reference: 'RN-SYNTHETIC-UI' },
            whatsapp: { enabled: false, message: null, url: null },
          },
        });
      }
      if (url.pathname === '/api/admin/overview')
        return route.fulfill({
          json: {
            counts: { tenants: 0, users: 0, shipments: 0, agencies: 0 },
            tenants: [],
            plans: [],
          },
        });
      if (url.pathname === '/api/admin/carriers') return route.fulfill({ json: { carriers: [] } });
      if (url.pathname === '/api/admin/agencies')
        return route.fulfill({
          json: { agencies: [], carriers: [], total: 0, page: 1, pageSize: 25 },
        });
      if (url.pathname === '/api/admin/logistics')
        return route.fulfill({
          json: {
            configured: false,
            keyConfigured: false,
            cacheApproved: false,
            counts: [],
            runs: [],
          },
        });
      if (url.pathname === '/api/admin/logistics/csv')
        return route.fulfill({ json: { quarantineAvailable: true } });
      if (url.pathname === '/api/admin/logistics/import-workbook') {
        const raw = request.postDataBuffer().toString('utf8');
        const part = (name) => {
          const marker = 'name="' + name + '"\r\n\r\n';
          const start = raw.indexOf(marker);
          return start < 0 ? null : raw.slice(start + marker.length).split('\r\n--')[0];
        };
        const call = {
          isDemo: part('isDemo'),
          dryRun: part('dryRun'),
          quarantine: part('quarantine'),
          confirm: part('confirm'),
          revision: part('revision'),
          expectedDigest: part('expectedDigest'),
        };
        workbookCalls.push(call);
        const quarantine = call.quarantine === 'true',
          applied = call.dryRun === 'false';
        return route.fulfill({
          status: applied ? 201 : 200,
          json: { ...previewBase, quarantine, canImport: quarantine, applied },
        });
      }
      return route.fulfill({ status: 404, json: { error: 'Fixture UI no configurada' } });
    });
    const page = await context.newPage();
    page.on('pageerror', () => errors.push('LOCAL_UI_JAVASCRIPT_ERROR'));
    phase = view + '-manual-and-nearby';
    await page.goto(base + '/form/synthetic-workbook');
    await page.locator('[name=phone]').fill('999222333');
    await page.locator('[name=recipientName]').fill('Destinatario DEMO de interfaz');
    await chooseDeliveryMethod(page, 'shalom');
    await expect(agencySearch(page)).toBeEnabled();
    await openAgencyFilters(page);
    assert.equal(nearbyCalls.length, 0, 'NO_AUTOMATIC_GEOLOCATION');
    await page.getByLabel('Departamento', { exact: true }).selectOption('LIMA');
    await expect(page.getByLabel('Provincia', { exact: true })).toBeEnabled();
    await page.getByLabel('Provincia', { exact: true }).selectOption('LIMA');
    await expect(page.getByLabel('Distrito o localidad', { exact: true })).toBeEnabled();
    await page.getByLabel('Distrito o localidad', { exact: true }).selectOption('MIRAFLORES');
    await page.getByRole('button', { name: 'Buscar cerca de mí', exact: true }).click();
    await expect(page.getByText(/Incluimos distritos vecinos/)).toBeVisible();
    await expect(page.getByLabel('Departamento', { exact: true })).toBeDisabled();
    await agencySearch(page).click();
    await expect(agencyOption(page, 'synthetic-neighbor')).toContainText('DEMO agencia vecina');
    await expect(agencyOption(page, 'synthetic-neighbor')).toContainText(
      'Dirección sintética vecina 123',
    );
    await expect(agencyOption(page, 'synthetic-neighbor')).toContainText(
      'km aprox. en línea recta',
    );
    await agencySearch(page).fill('vecina');
    await expect.poll(() => nearbyCalls.at(-1)?.q).toBe('vecina');
    await chooseAgency(page, 'synthetic-neighbor');
    await expect(page.locator('.rn-agency-selected')).toContainText('SURQUILLO');
    assert.equal(
      await page.evaluate(() =>
        JSON.stringify({ ...localStorage, ...sessionStorage }).includes('-12.10123'),
      ),
      false,
      'NO_LOCATION_STORAGE',
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      'NO_MOBILE_OVERFLOW',
    );
    await page.bringToFront();
    await page.screenshot({
      path: 'test-results/workbook-nearby-' + view + '.png',
      fullPage: true,
      animations: 'disabled',
      timeout: 15000,
    });
    await page
      .getByRole('button', { name: 'Selecciona tu fecha de despacho', exact: true })
      .click();
    await page.locator('[data-date]:not([disabled])').first().click();
    await page.locator('[name=privacyAccepted]').check();
    await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
    await page.getByRole('heading', { name: '¡Envío registrado!', exact: true }).waitFor();
    assert.equal(submitted.length, 1);
    report.cases.push({
      view,
      manualSearch: true,
      explicitLocationOnly: true,
      neighborDistrictIncluded: true,
      straightLineDistance: true,
      agencyGeographyRegistered: true,
      noLocationStorage: true,
      noOverflow: true,
    });
    phase = view + '-denied-and-stale-location';
    await page.getByRole('button', { name: 'Registrar otro envío', exact: true }).click();
    await page.locator('[name=phone]').fill('999222333');
    await page.locator('[name=recipientName]').fill('Destinatario DEMO de interfaz');
    await chooseDeliveryMethod(page, 'shalom');
    await openAgencyFilters(page);
    await page.evaluate(() => {
      window.__originalLocate = navigator.geolocation.getCurrentPosition.bind(
        navigator.geolocation,
      );
      navigator.geolocation.getCurrentPosition = (_success, failure) => failure({ code: 1 });
    });
    await page.getByRole('button', { name: 'Buscar cerca de mí', exact: true }).click();
    await expect(
      page.getByText('No autorizaste la ubicación. La búsqueda manual sigue disponible.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByLabel('Departamento', { exact: true })).toBeEnabled();
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (success) => {
        window.__delayedLocate = success;
      };
    });
    const before = nearbyCalls.length;
    await page.getByRole('button', { name: 'Buscar cerca de mí', exact: true }).click();
    await page.getByRole('button', { name: 'Volver a búsqueda manual', exact: true }).click();
    await page.evaluate(() =>
      window.__delayedLocate({ coords: { latitude: -12.10123, longitude: -77.02345 } }),
    );
    await expect(
      page.getByRole('button', { name: 'Volver a búsqueda manual', exact: true }),
    ).toHaveCount(0);
    assert.equal(nearbyCalls.length, before, 'STALE_LOCATION_CALLBACK_IGNORED');
    report.cases.push({
      view,
      deniedLocationManualFallback: true,
      lateCallbackAfterClearIgnored: true,
    });
    phase = view + '-excel-preview-and-quarantine';
    await page.goto(base + '/app/admin');
    await page.getByRole('heading', { name: 'Panel de la plataforma', exact: true }).waitFor();
    await page.getByRole('button', { name: 'agencias', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Catálogo de agencias por CSV', exact: true })
      .waitFor();
    await page.getByLabel('Archivo de catálogo CSV (UTF-8)', { exact: true }).setInputFiles({
      name: 'synthetic-ui.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from('SYNTHETIC_UI_ONLY_NOT_A_REAL_WORKBOOK'),
    });
    await expect(
      page.getByLabel('Datos sintéticos DEMO (fuente example.test o example.invalid)', {
        exact: true,
      }),
    ).not.toBeChecked();
    await page.getByRole('button', { name: 'Validar catálogo Excel', exact: true }).click();
    await page.getByText(/Importación bloqueada/).waitFor();
    await expect(
      page.getByRole('button', { name: 'Importar catálogo Excel validado', exact: true }),
    ).toBeDisabled();
    await page
      .getByLabel(
        'Ensayo local en cuarentena: guardar todas las agencias inactivas, sin publicarlas.',
        { exact: true },
      )
      .check();
    await page.getByRole('button', { name: 'Validar catálogo Excel', exact: true }).click();
    await page.getByText(/0 agencias publicadas/).waitFor();
    await expect(page.getByRole('status').filter({ hasText: '760 agencias únicas' })).toContainText(
      '676 candidatas',
    );
    await page
      .getByLabel('He revisado la vista previa y confirmo esta importación.', { exact: true })
      .check();
    await page
      .getByRole('button', { name: 'Guardar catálogo Excel en cuarentena', exact: true })
      .click();
    await page
      .getByText('Catálogo Excel guardado en cuarentena local. Ninguna agencia se publicó.', {
        exact: true,
      })
      .waitFor();
    assert.equal(workbookCalls.length, 3);
    assert.equal(workbookCalls.at(-1).confirm, 'true');
    assert.equal(workbookCalls.at(-1).expectedDigest, 'a'.repeat(64));
    assert.equal(workbookCalls.at(-1).isDemo, 'false');
    assert.equal(workbookCalls.at(-1).quarantine, 'true');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      'NO_IMPORT_PANEL_OVERFLOW',
    );
    await page.bringToFront();
    await page.screenshot({
      path: 'test-results/workbook-quarantine-' + view + '.png',
      fullPage: true,
      animations: 'disabled',
      timeout: 15000,
    });
    report.cases.push({
      view,
      excelUpload: true,
      licenseRequired: true,
      quarantineExplicit: true,
      sourceCountsPreserved: true,
      zeroPublished: true,
      confirmationDigestRevision: true,
      noOverflow: true,
    });
    await context.close();
  }
  assert.equal(errors.length, 0, 'NO_UI_JAVASCRIPT_ERRORS');
  report.passed = true;
} catch (error) {
  report.failedAt = phase;
  report.errorName = ['Error', 'AssertionError', 'TimeoutError', 'TypeError'].includes(error?.name)
    ? error.name
    : 'Error';
  report.errorCode = 'LOCAL_WORKBOOK_UI_CHECK_FAILED';
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  writeFileSync('.local-backups/browser-workbook-result.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
