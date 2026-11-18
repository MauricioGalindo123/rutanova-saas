import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { defaultFulfillment } from '../shared/fulfillment.ts';
import { ubigeoDistricts, findUbigeo } from '../shared/peru-ubigeo.ts';
import { coverageKey } from '../shared/delivery-coverage.ts';

const root = resolve(import.meta.dirname, '..');
const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180');
assert.ok(
  ['localhost', '127.0.0.1'].includes(base.hostname) &&
    base.protocol === 'http:' &&
    !base.username &&
    !base.password,
  'LOCAL_SYNTHETIC_ONLY',
);
const origin = base.origin;
const report = {
  localOnly: true,
  syntheticFixtures: true,
  realProviderRequests: 0,
  remoteResourcesChanged: false,
  cases: [],
  passed: false,
};
let browser;
try {
  browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
  });
  for (const width of [390, 1440]) {
    const initial = defaultFulfillment();
    const historical = {
      id: 'historical-miraflores',
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
      feeCents: 0,
    };
    const regional = {
      id: 'historical-cayma',
      department: 'Arequipa',
      province: 'Arequipa',
      district: 'Cayma',
      feeCents: 1250,
    };
    const manual = Array.from({ length: 7 }, (_, index) => ({
      id: 'synthetic-manual-' + index,
      department: 'DEMO anterior',
      province: 'DEMO provincia',
      district: 'DEMO distrito ' + index,
      feeCents: index === 0 ? 0 : null,
    }));
    initial.delivery = {
      ...initial.delivery,
      enabled: true,
      zones: [historical, regional, ...manual],
    };
    let saved = structuredClone(initial);
    let lastPatch;
    const lima = findUbigeo('150122');
    assert.ok(lima, 'El directorio oficial debe incluir Miraflores en Lima.');
    const session = () => ({
      user: { id: 'synthetic-owner', name: 'Operador sintético', email: 'coverage@example.test' },
      tenant: {
        id: 'synthetic-coverage',
        name: 'Cobertura DEMO local',
        slug: 'coverage-fixture',
        phone: '999111222',
        senderAddress: 'Dirección ficticia 123',
        retentionDays: 365,
        enabledCarriers: ['shalom'],
        fulfillment: saved,
      },
      membership: { role: 'admin', permissions: [] },
      subscription: {
        plan: 'gratis',
        name: 'Gratis',
        features: [],
        maxUsers: 1,
        active: true,
        monthlyLimit: 100,
        used: 0,
        price: 0,
      },
    });
    const context = await browser.newContext({
      viewport: { width, height: 950 },
      hasTouch: width < 500,
      serviceWorkers: 'block',
    });
    const errors = [],
      external = [];
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push('EXTERNAL_REQUEST_BLOCKED');
        report.realProviderRequests++;
        return route.abort();
      }
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname === '/api/me') return route.fulfill({ json: session() });
      if (url.pathname === '/api/catalog/carriers')
        return route.fulfill({
          json: { carriers: [{ id: 'shalom', name: 'Shalom', active: true }] },
        });
      if (url.pathname === '/api/tenant' && route.request().method() === 'PATCH') {
        lastPatch = route.request().postDataJSON();
        saved = structuredClone(lastPatch.fulfillment);
        return route.fulfill({ json: { tenant: session().tenant } });
      }
      return route.fulfill({ json: {} });
    });
    try {
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(origin + '/app/configuracion');
      await expect(
        page.getByRole('heading', { name: 'Configuración del negocio', exact: true }),
      ).toBeVisible();
      const coverage = page.getByRole('region', {
        name: 'Cobertura nacional de delivery',
        exact: true,
      });
      const legacy = page.locator('details.rn-delivery-legacy');
      await expect(coverage).toBeVisible();
      await expect(page.locator('.v2-zone')).toHaveCount(5);
      await legacy.locator('summary').click();
      await page.getByRole('button', { name: 'Más zonas manuales', exact: true }).click();
      await expect(page.locator('.v2-zone')).toHaveCount(4);
      await page.getByRole('button', { name: 'Zonas manuales anteriores', exact: true }).click();
      await expect(page.locator('.v2-zone')).toHaveCount(5);
      await coverage
        .getByLabel('Departamento de cobertura', { exact: true })
        .selectOption(lima.departmentCode);
      await coverage
        .getByLabel('Provincia de cobertura', { exact: true })
        .selectOption(lima.provinceCode);
      await expect(
        coverage
          .getByRole('group', { name: 'Distritos de ' + lima.province, exact: true })
          .getByRole('checkbox'),
      ).toHaveCount(ubigeoDistricts(lima.provinceCode).length);
      await expect(coverage.getByLabel(lima.district, { exact: true })).toBeChecked();
      await coverage
        .getByRole('button', {
          name: 'Seleccionar todos los distritos de ' + lima.province,
          exact: true,
        })
        .click();
      await expect(
        coverage
          .getByRole('group', { name: 'Distritos de ' + lima.province, exact: true })
          .getByRole('checkbox', { checked: true }),
      ).toHaveCount(43);
      mkdirSync(join(root, 'test-results'), { recursive: true });
      await coverage.screenshot({
        path: join(root, 'test-results', 'delivery-coverage-' + width + '.png'),
        animations: 'disabled',
      });
      const second = findUbigeo('120101');
      assert.ok(second, 'El directorio oficial debe incluir Huancayo.');
      await coverage
        .getByLabel('Departamento de cobertura', { exact: true })
        .selectOption(second.departmentCode);
      await coverage
        .getByLabel('Provincia de cobertura', { exact: true })
        .selectOption(second.provinceCode);
      await coverage
        .getByRole('button', {
          name: 'Seleccionar todos los distritos de ' + second.province,
          exact: true,
        })
        .click();
      await coverage
        .getByLabel('Buscar distrito de cobertura', { exact: true })
        .fill(second.district);
      await expect(coverage.getByLabel(second.district, { exact: true })).toBeChecked();
      await coverage.getByLabel(second.district, { exact: true }).uncheck();
      await coverage.getByLabel(second.district, { exact: true }).check();
      await coverage
        .getByLabel('Buscar distrito de cobertura', { exact: true })
        .fill('no existe sintético');
      await expect(
        coverage.getByText('No encontramos un distrito con ese nombre', { exact: false }),
      ).toBeVisible();
      await coverage.getByLabel('Buscar distrito de cobertura', { exact: true }).fill('');
      await expect(page.locator('.v2-zone')).toHaveCount(5);
      const touchTargets = await coverage
        .locator(
          'select:not(:disabled), input[type=search], .rn-coverage-actions button, .rn-coverage-district-list label, .rn-coverage-provinces button',
        )
        .evaluateAll((elements) =>
          elements.every((element) => element.getBoundingClientRect().height >= 44),
        );
      assert.equal(touchTargets, true, 'Los controles nuevos deben tener al menos 44 px de alto.');
      await page
        .getByLabel('Usar tarifa plana interna para todos los distritos cubiertos', { exact: true })
        .check();
      await page.getByLabel('Tarifa plana en soles', { exact: true }).fill('20.00');
      await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
      await expect(
        page.getByText('La configuración de tu negocio fue guardada.', { exact: true }),
      ).toBeVisible();
      assert.deepEqual(
        saved.delivery.zones.find((zone) => zone.id === historical.id),
        historical,
      );
      assert.deepEqual(
        saved.delivery.zones.find((zone) => zone.id === regional.id),
        regional,
      );
      for (const zone of manual)
        assert.deepEqual(
          saved.delivery.zones.find((item) => item.id === zone.id),
          zone,
        );
      assert.equal(
        new Set(saved.delivery.zones.map(coverageKey)).size,
        saved.delivery.zones.length,
      );
      assert.equal(
        saved.delivery.zones.filter(
          (zone) =>
            zone.ubigeo?.startsWith(lima.provinceCode) ||
            coverageKey(zone) === coverageKey(historical),
        ).length,
        43,
      );
      assert.equal(
        saved.delivery.zones.filter((zone) => zone.ubigeo?.startsWith(second.provinceCode)).length,
        ubigeoDistricts(second.provinceCode).length,
      );
      assert.deepEqual(saved.delivery.flatRate, { enabled: true, feeCents: 2000 });
      for (const name of ['departmentCode', 'provinceCode', 'districtSearch', 'coverageSearch'])
        assert.equal(lastPatch[name], undefined);
      await coverage
        .getByRole('button', {
          name: 'Desmarcar todos los distritos de ' + second.province,
          exact: true,
        })
        .click();
      await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
      await expect(
        page.getByText('La configuración de tu negocio fue guardada.', { exact: true }),
      ).toBeVisible();
      await expect
        .poll(
          () =>
            saved.delivery.zones.filter(
              (zone) => zone.enabled !== false && zone.ubigeo?.startsWith(second.provinceCode),
            ).length,
        )
        .toBe(0);
      assert.ok(
        saved.delivery.zones.some(
          (zone) => zone.enabled === false && zone.ubigeo?.startsWith(second.provinceCode),
        ),
        'Las zonas desactivadas conservan su configuración.',
      );
      assert.deepEqual(
        saved.delivery.zones.find((zone) => zone.id === historical.id),
        historical,
      );
      assert.deepEqual(
        saved.delivery.zones.find((zone) => zone.id === regional.id),
        regional,
      );
      await page.reload();
      await expect(page.getByLabel('Tarifa plana en soles', { exact: true })).toHaveValue('20');
      const limaShortcut = page.locator('details').filter({
        has: page.locator('summary').filter({ hasText: 'Cobertura opcional: provincia de Lima' }),
      });
      await limaShortcut.locator('summary').click();
      await page
        .getByRole('button', { name: 'Habilitar toda la provincia de Lima', exact: true })
        .click();
      await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
      await expect(
        page.getByText('La configuración de tu negocio fue guardada.', { exact: true }),
      ).toBeVisible();
      assert.equal(
        new Set(saved.delivery.zones.map(coverageKey)).size,
        saved.delivery.zones.length,
      );
      assert.ok(!saved.delivery.zones.some((zone) => /callao/.test(coverageKey(zone))));
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
        false,
      );
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      report.cases.push({
        width,
        multipleProvinces: true,
        automaticDistricts: true,
        selectAndClearProvince: true,
        preservesLegacyIdsAndNullZeroFees: true,
        boundedManualEditor: true,
        lima43Shortcut: true,
        internalFlatRate: true,
        noOverflow: true,
      });
    } finally {
      await context.close();
    }
  }
  report.passed = true;
} finally {
  await browser?.close();
  mkdirSync(join(root, '.local-backups'), { recursive: true });
  writeFileSync(
    join(root, '.local-backups', 'browser-delivery-coverage-result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
}
