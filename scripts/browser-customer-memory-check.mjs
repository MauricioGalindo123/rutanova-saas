import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { defaultFulfillment } from '../shared/fulfillment.ts';

// UI regression only. Authorization/cookies/D1 are covered by customer-memory.test.mjs.
// Every API response here is synthetic and every external origin is blocked.
const root = resolve(import.meta.dirname, '..');
const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180');
if (
  base.protocol !== 'http:' ||
  !['127.0.0.1', 'localhost'].includes(base.hostname) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search ||
  base.hash
)
  throw Error('CUSTOMER_MEMORY_LOCAL_SYNTHETIC_ONLY');
const origin = base.origin;
const slug = 'customer-memory-fixture';
const path = '/api/public/' + slug;
const clock = '2026-11-02T22:00:00Z'; // Monday 17:00 in Peru; independent of execution date.
const report = {
  localOnly: true,
  syntheticFixtures: true,
  realProviderRequests: 0,
  realMessagesSent: 0,
  remoteResourcesChanged: false,
  deviceEmulationOnly: true,
  cases: [],
  passed: false,
};
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
});
const agency = (carrierId) => ({
  id: 'memory-synthetic-' + carrierId,
  externalId: 'memory-' + carrierId,
  carrierId,
  name: carrierId === 'shalom' ? 'DEMO Shalom Huancayo' : 'DEMO Marvisur Chiclayo',
  department: carrierId === 'shalom' ? 'JUNÍN' : 'LAMBAYEQUE',
  province: carrierId === 'shalom' ? 'HUANCAYO' : 'CHICLAYO',
  district: carrierId === 'shalom' ? 'HUANCAYO' : 'CHICLAYO',
  locality: carrierId === 'shalom' ? 'Huancayo' : 'Chiclayo',
  address: 'Dirección de agencia completamente ficticia',
  active: true,
  isDemo: true,
  services: { pickup: true },
  verificationStatus: 'pendiente',
  operationalStatus: 'desconocido',
  source: 'Fixture sintético, no oficina real ni licencia',
  updatedAt: clock,
});
const savedProfile = {
  common: { recipientName: 'Comprador sintético recordado', phone: '999222333' },
  delivery: {
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    deliveryZoneId: 'memory-zone',
    deliveryAddress: 'Dirección ficticia recordada 123',
    deliveryReference: 'Referencia ficticia recordada',
  },
  agencies: { shalom: agency('shalom'), marvisur: agency('marvisur') },
};

async function fixture(width) {
  const context = await browser.newContext({
    viewport: { width, height: width < 500 ? 844 : 1000 },
    isMobile: width < 500,
    hasTouch: width < 500,
    serviceWorkers: 'block',
  });
  const errors = [],
    external = [],
    memoryCalls = [],
    submissions = [];
  let memoryMode = 'missing';
  const config = defaultFulfillment();
  config.dispatchSchedule = {
    ...config.dispatchSchedule,
    cutoffTime: '18:00',
    timeZone: 'America/Lima',
  };
  config.delivery = {
    enabled: true,
    schedule: { ...config.dispatchSchedule },
    zones: [
      {
        id: 'memory-zone',
        department: 'LIMA',
        province: 'LIMA',
        district: 'MIRAFLORES',
        feeCents: 1299,
      },
    ],
  };
  config.whatsapp = { enabled: false, countryCode: '51', number: '' };
  const protection = {
    formToken: 'synthetic-memory-form',
    expiresAt: '2026-11-03T22:59:59Z',
    minimumSubmitAt: '2026-11-02T21:59:50Z',
    turnstileSiteKey: null,
  };
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== origin) {
      external.push(url.hostname);
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/me')
      return route.fulfill({ status: 401, json: { error: 'Fixture sin sesión' } });
    if (url.pathname === path + '/challenge') return route.fulfill({ json: protection });
    if (url.pathname === path + '/customer-memory') {
      assert.ok(['POST', 'DELETE'].includes(request.method()));
      assert.equal(url.search, '', 'El teléfono nunca debe enviarse en la URL.');
      const body = request.method() === 'POST' ? request.postDataJSON() : null;
      memoryCalls.push({ method: request.method(), body });
      if (request.method() === 'DELETE') {
        memoryMode = 'missing';
        return route.fulfill({ json: { revoked: true } });
      }
      assert.deepEqual(Object.keys(body), ['phone']);
      if (memoryMode === 'error')
        return route.fulfill({
          status: 503,
          json: { error: 'Preferencias sintéticas temporalmente no disponibles' },
        });
      return route.fulfill({
        json:
          memoryMode === 'authorized' && body.phone === savedProfile.common.phone
            ? { available: true, profile: savedProfile }
            : { available: false },
      });
    }
    if (url.pathname === path + '/agencies') {
      const carrierId = url.searchParams.get('carrierId');
      const rows = ['shalom', 'marvisur'].includes(carrierId) ? [agency(carrierId)] : [];
      return route.fulfill({
        json: {
          agencies: rows,
          total: rows.length,
          page: 1,
          pageSize: 50,
          departments: rows.map((a) => a.department),
          provinces: rows.map((a) => a.province),
          districts: rows.map((a) => a.district),
          catalog: {},
        },
      });
    }
    if (url.pathname === path + '/shipments') {
      const body = request.postDataJSON();
      submissions.push({ body, key: request.headers()['idempotency-key'] });
      if (submissions.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: 'Registro sintético temporalmente no disponible' },
        });
      return route.fulfill({
        status: 201,
        json: {
          shipment: { ...body, reference: 'RN-SYNTHETIC-MEMORY-' + width, deliveryFeeCents: null },
          customerRemembered: true,
        },
      });
    }
    if (url.pathname === path)
      return route.fulfill({
        json: {
          customerMemoryEnabled: true,
          tenant: {
            name: 'Negocio sintético de preferencias',
            slug,
            phone: '999111222',
            fulfillment: config,
          },
          serverNow: clock,
          carriers: [
            { id: 'shalom', name: 'Shalom', active: true },
            { id: 'marvisur', name: 'Marvisur', active: true },
          ],
          agencies: [],
          submissionProtection: protection,
        },
      });
    return route.fulfill({ status: 404, json: { error: 'API fuera del fixture sintético' } });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(clock) });
  await page.goto(origin + '/form/' + slug);
  await expect(page.getByRole('heading', { name: 'Agenda tu envío', exact: true })).toBeVisible();
  return {
    page,
    context,
    errors,
    external,
    memoryCalls,
    submissions,
    mode(value) {
      memoryMode = value;
    },
  };
}
const recoverButton = (page) =>
  page.getByRole('button', { name: 'Usar mis datos guardados', exact: true });
const rememberBox = (page) =>
  page.getByRole('checkbox', {
    name: 'Recordar mis datos para este negocio en este dispositivo.',
    exact: true,
  });
async function selectMethod(page, value) {
  await page
    .locator('[name=deliveryMethod][value=' + value + ']')
    .locator('..')
    .click();
  await expect(page.locator('[name=deliveryMethod][value=' + value + ']')).toBeChecked();
}
async function chooseDate(page) {
  await page.getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true }).click();
  await page.locator('[data-date="2026-11-02"]').click();
  await expect(page.locator('[name=scheduledDate]')).toHaveValue('2026-11-02');
}
async function layoutChecks(page) {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Sin desbordamiento horizontal.',
  );
  assert.doesNotMatch(
    await page.locator('main.rn-public-form').innerText(),
    /Tarifa de entrega|S\s*\/\s*\d|12[.,]99/,
  );
  const storage = await page.evaluate(() =>
    Object.values(localStorage).concat(Object.values(sessionStorage)).join(' '),
  );
  assert.doesNotMatch(
    storage,
    /Comprador sintético|999222333|Dirección ficticia|Referencia ficticia/,
  );
}

try {
  for (const width of [390, 1440]) {
    const f = await fixture(width);
    try {
      const { page } = f;
      await expect(recoverButton(page)).toHaveCount(0);
      await page.locator('[name=phone]').fill(savedProfile.common.phone);
      await expect(recoverButton(page)).toBeEnabled();
      await expect(rememberBox(page)).not.toBeChecked();
      assert.equal(
        f.memoryCalls.length,
        0,
        'Escribir un teléfono no revela ni consulta automáticamente preferencias.',
      );
      await page.locator('[name=recipientName]').fill('Comprador sintético manual');
      await recoverButton(page).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'No hay datos autorizados' }),
      ).toBeVisible();
      await expect(page.locator('[name=recipientName]')).toHaveValue('Comprador sintético manual');
      assert.deepEqual(f.memoryCalls[0], {
        method: 'POST',
        body: { phone: savedProfile.common.phone },
      });

      f.mode('authorized');
      await recoverButton(page).click();
      await expect(page.locator('[name=recipientName]')).toHaveValue(
        savedProfile.common.recipientName,
      );
      await expect(page.getByRole('status').filter({ hasText: 'Revisa y corrige' })).toBeVisible();
      await selectMethod(page, 'delivery');
      await expect(page.locator('[name=district]')).toHaveValue('MIRAFLORES');
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        savedProfile.delivery.deliveryAddress,
      );
      await expect(page.locator('[name=deliveryReference]')).toHaveValue(
        savedProfile.delivery.deliveryReference,
      );
      await expect(page.locator('[name=documentNumber]')).toHaveCount(0);
      await page.locator('[name=deliveryAddress]').fill('Dirección ficticia corregida 456');
      await rememberBox(page).check();

      await selectMethod(page, 'shalom');
      await expect(page.locator('.rn-agency-selected')).toContainText(
        savedProfile.agencies.shalom.name,
      );
      await expect(page.locator('[name=documentNumber]')).toHaveValue('');
      await expect(page.locator('[name=agencyId]')).toHaveValue(savedProfile.agencies.shalom.id);
      await selectMethod(page, 'marvisur');
      await expect(page.locator('.rn-agency-selected')).toContainText(
        savedProfile.agencies.marvisur.name,
      );
      await expect(page.locator('[name=agencyId]')).toHaveValue(savedProfile.agencies.marvisur.id);
      await expect(page.locator('[name=documentNumber]')).toHaveValue('');
      await selectMethod(page, 'delivery');
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        'Dirección ficticia corregida 456',
      );
      await expect(page.locator('[name=district]')).toHaveValue('MIRAFLORES');

      f.mode('error');
      await recoverButton(page).click();
      await expect(
        page
          .getByRole('status')
          .filter({ hasText: 'Preferencias sintéticas temporalmente no disponibles' }),
      ).toBeVisible();
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        'Dirección ficticia corregida 456',
      );
      await expect(page.locator('[name=recipientName]')).toHaveValue(
        savedProfile.common.recipientName,
      );
      await expect(rememberBox(page)).toBeChecked();
      await chooseDate(page);
      await page.locator('[name=privacyAccepted]').check();
      await layoutChecks(page);
      mkdirSync(join(root, 'test-results'), { recursive: true });
      await page.screenshot({
        path: join(root, 'test-results', 'customer-memory-' + width + '.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(page.locator('.form-error-summary')).toContainText(
        'Registro sintético temporalmente no disponible',
      );
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        'Dirección ficticia corregida 456',
      );
      await expect(rememberBox(page)).toBeChecked();
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: '¡Envío registrado!', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText('Recordamos tus preferencias para este negocio en este dispositivo.', {
          exact: true,
        }),
      ).toBeVisible();
      assert.equal(f.submissions.length, 2);
      assert.equal(f.submissions[0].body.rememberCustomer, true);
      assert.equal(f.submissions[0].body.documentNumber, undefined);
      assert.equal(f.submissions[0].body.deliveryAddress, 'Dirección ficticia corregida 456');
      assert.ok(f.submissions[0].key);
      assert.equal(f.submissions[0].key, f.submissions[1].key);
      assert.deepEqual(f.submissions[0].body, f.submissions[1].body);

      await page.getByRole('button', { name: 'Registrar otro envío', exact: true }).click();
      await page.locator('[name=phone]').fill(savedProfile.common.phone);
      await expect(rememberBox(page)).not.toBeChecked();
      f.mode('authorized');
      await recoverButton(page).click();
      await selectMethod(page, 'shalom');
      await expect(page.locator('.rn-agency-selected')).toContainText(
        savedProfile.agencies.shalom.name,
      );
      await rememberBox(page).check();
      await page.locator('[name=phone]').fill('999555666');
      await expect(rememberBox(page)).not.toBeChecked();
      await selectMethod(page, 'marvisur');
      await expect(page.locator('.rn-agency-selected')).toHaveCount(0);
      // Changing the phone clears the recovered capability; it does not silently reuse the other number's agency.
      await recoverButton(page).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'No hay datos autorizados' }),
      ).toBeVisible();
      await expect(page.locator('.rn-agency-selected')).toHaveCount(0);
      await rememberBox(page).check();
      await page.getByRole('button', { name: 'Olvidar datos guardados', exact: true }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'Se olvidaron las preferencias' }),
      ).toBeVisible();
      await expect(rememberBox(page)).not.toBeChecked();
      assert.equal(f.memoryCalls.at(-1).method, 'DELETE');
      await page.locator('[name=phone]').fill(savedProfile.common.phone);
      await recoverButton(page).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'No hay datos autorizados' }),
      ).toBeVisible();
      await layoutChecks(page);
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.external, []);
      report.cases.push({
        width,
        optInOffByDefault: true,
        phoneAloneRevealsNothing: true,
        authorizedProfileReviewedAndEditable: true,
        separateDeliveryShalomMarvisur: true,
        noDocumentsRemembered: true,
        changedPhoneClearsRecoveredCapability: true,
        recoverAndSubmitFailuresKeepInput: true,
        idempotentRetry: true,
        forgetUsesDelete: true,
        noPersonalDataInBrowserStorage: true,
        noOverflowOrPublicFees: true,
      });
    } finally {
      await f.context.close();
    }
  }
  report.passed = true;
} finally {
  await browser.close();
  mkdirSync(join(root, '.local-backups'), { recursive: true });
  writeFileSync(
    join(root, '.local-backups', 'browser-customer-memory-result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
}
