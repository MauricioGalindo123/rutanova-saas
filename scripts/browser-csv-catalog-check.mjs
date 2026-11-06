import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { defaultFulfillment } from '../shared/fulfillment.ts';
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Solo fixtures UI locales.');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const report = {
  localOnly: true,
  explicitUiFixtures: true,
  realImportTestedSeparately: true,
  cases: [],
  passed: false,
};
const me = {
  user: {
    id: 'synthetic-user',
    name: 'Operador sintético',
    email: 'csv-ui@example.test',
    role: 'superadmin',
  },
  tenant: {
    id: 'synthetic-tenant',
    name: 'Negocio sintético',
    slug: 'synthetic',
    phone: '999111222',
    retentionDays: 365,
    enabledCarriers: ['shalom'],
    fulfillment: defaultFulfillment(),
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
try {
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let calls = [];
    await context.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/me') return route.fulfill({ json: me });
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
      if (url.pathname === '/api/admin/logistics/import-csv') {
        const data = route.request().postDataJSON();
        calls.push(data);
        return route.fulfill({
          status: data.dryRun ? 200 : 201,
          json: {
            digest: 'a'.repeat(64),
            revision: 0,
            rowsRead: 2,
            uniqueRecords: 1,
            duplicatesRemoved: 1,
            activeRecords: 1,
            pendingRecords: 0,
            canImport: data.isDemo,
            missingLicenses: data.isDemo ? [] : ['shalom'],
            changes: { inserted: 1, updated: 0, unchanged: 0, absentKept: 0 },
            issues: [],
            applied: !data.dryRun,
            alreadyImported: false,
          },
        });
      }
      return route.fulfill({ status: 404, json: { error: 'Fixture UI no configurado' } });
    });
    await page.goto(base + '/app/admin');
    await page.getByRole('heading', { name: 'Panel de la plataforma', exact: true }).waitFor();
    await page.getByRole('button', { name: 'agencias', exact: true }).click();
    await page
      .getByRole('heading', { name: 'Catálogo de agencias por CSV', exact: true })
      .waitFor();
    const file = page.getByLabel('Archivo de catálogo CSV (UTF-8)', { exact: true });
    await file.setInputFiles({
      name: 'synthetic.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('\uFEFFcabecera\r\nDEMO sintético\r\n'),
    });
    await page.getByRole('button', { name: 'Validar catálogo CSV', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '1 agencias únicas' })).toContainText(
      '1 agencias únicas',
    );
    const apply = page.getByRole('button', { name: 'Importar catálogo CSV validado', exact: true });
    await expect(apply).toBeDisabled();
    await page
      .getByLabel('He revisado la vista previa y confirmo esta importación.', { exact: true })
      .check();
    await expect(apply).toBeEnabled();
    await apply.click();
    await page
      .getByText('Catálogo CSV actualizado. Las agencias ausentes se conservaron.', { exact: true })
      .waitFor();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].confirm, true);
    assert.equal(calls[1].expectedDigest, 'a'.repeat(64));
    await page
      .getByLabel('Datos sintéticos DEMO (fuente example.test o example.invalid)', { exact: true })
      .uncheck();
    await page.getByRole('button', { name: 'Validar catálogo CSV', exact: true }).click();
    await page.getByText(/Importación bloqueada/).waitFor();
    await expect(apply).toBeDisabled();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    assert.deepEqual(errors, []);
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: 'test-results/csv-catalog-' + view + '.png', fullPage: true });
    report.cases.push({
      view,
      preview: true,
      confirmationRequired: true,
      unlicensedBlocked: true,
      noOverflow: true,
    });
    await context.close();
  }
  report.passed = true;
} finally {
  await browser.close();
  writeFileSync('.local-backups/browser-csv-catalog-result.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
