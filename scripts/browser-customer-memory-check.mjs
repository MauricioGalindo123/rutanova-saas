import { chromium, webkit, expect } from '@playwright/test';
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
const useWebKit = process.argv.includes('--webkit');
const browser = useWebKit
  ? await webkit.launch({ headless: true })
  : await chromium.launch({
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
  lastMethod: 'delivery',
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
  let memoryMode = 'missing',
    releaseRecovery;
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
    if (url.pathname === path + '/privacy-config')
      return route.fulfill({ json: { tenant: { name: 'Negocio sintético de preferencias' } } });
    if (url.pathname === '/api/legal/config')
      return route.fulfill({ json: { production: false, configured: true } });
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
      if (memoryMode === 'delayed') {
        await new Promise((resolve) => {
          releaseRecovery = resolve;
        });
        return route.fulfill({ json: { available: true, profile: savedProfile } }).catch(() => {});
      }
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
  await expect(page.getByRole('heading', { name: 'Agenda tu envío', exact: true })).toBeVisible({ timeout: 15000 });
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
    releaseRecovery() {
      releaseRecovery?.();
    },
  };
}
const recoverButton = (page) =>
  page.getByRole('button', { name: 'Usar mis datos guardados', exact: true });
const rememberBox = (page) =>
  page.getByRole('checkbox', {
    name: /Recordar mis datos por 30 días/,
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
  const typingFixture = await fixture(390);
  try {
    const { page } = typingFixture;
    const phone = page.locator('[name=phone]');
    typingFixture.mode('authorized');
    await page.evaluate(() => {
      window.__rnInvalidWhileTyping = 0;
      document.addEventListener('invalid', () => window.__rnInvalidWhileTyping++, true);
    });
    await phone.focus();
    const number = savedProfile.common.phone;
    for (let i = 0; i < number.length - 1; i++) {
      await phone.press(number[i]);
      await expect(phone).toHaveValue(number.slice(0, i + 1));
      await expect(phone).toBeFocused();
    }
    await page.clock.runFor(650);
    assert.equal(typingFixture.memoryCalls.length, 0, 'No lookup for an incomplete number.');
    assert.equal(await page.evaluate(() => window.__rnInvalidWhileTyping), 0);
    await phone.press(number.at(-1));
    await expect(phone).toHaveValue(number);
    await page.clock.runFor(650);
    await expect(page.locator('[name=recipientName]')).toHaveValue(savedProfile.common.recipientName);
    await phone.focus();
    await phone.press('End');
    await phone.press('Backspace');
    await expect(phone).toHaveValue(number.slice(0, -1));
    await expect(phone).toBeFocused();
    await phone.selectText();
    await page.keyboard.insertText('999555666');
    await expect(phone).toHaveValue('999555666');
    await expect(phone).toBeFocused();
    await page.clock.runFor(650);
    await expect(page.locator('[name=recipientName]')).toHaveValue('');
    assert.equal(await page.evaluate(() => window.__rnInvalidWhileTyping), 0);
    assert.deepEqual(typingFixture.errors, []);
    assert.deepEqual(typingFixture.external, []);
    report.cases.push({ width: 390, browser: useWebKit ? 'webkit' : 'chromium', sequentialPhoneTyping: true, deletionAndInsertion: true, noPrematureInvalidEvents: true });
  } finally {
    await typingFixture.context.close();
  }

  if (!process.argv.includes('--phone-input-only')) {
  const switchFixture = await fixture(390);
  try {
    const { page } = switchFixture;
    const phone = page.locator('[name=phone]');
    const name = page.locator('[name=recipientName]');
    switchFixture.mode('authorized');
    await phone.pressSequentially(savedProfile.common.phone);
    await page.clock.runFor(650);
    await expect(name).toHaveValue(savedProfile.common.recipientName);
    await selectMethod(page, 'delivery');
    const address = page.locator('[name=deliveryAddress]');
    await expect(address).toHaveValue(savedProfile.delivery.deliveryAddress);

    switchFixture.mode('missing');
    await phone.selectText();
    await page.keyboard.insertText('999555666');
    await page.clock.runFor(650);
    await expect(name).toHaveValue('');
    await name.fill('Segundo comprador sintético');
    await expect(address).toHaveValue('');
    assert.equal(switchFixture.submissions.length, 0);
    assert.deepEqual(switchFixture.errors, []);
    assert.deepEqual(switchFixture.external, []);
    report.cases.push({ width: 390, phoneSwitchClearsAutofill: true });
  } finally {
    await switchFixture.context.close();
  }

  const previousMethod = savedProfile.lastMethod;
  savedProfile.lastMethod = 'shalom';
  const agencyFixture = await fixture(390);
  try {
    const { page } = agencyFixture;
    agencyFixture.mode('authorized');
    await page.locator('[name=phone]').pressSequentially(savedProfile.common.phone);
    await page.clock.runFor(650);
    await expect(page.locator('[name=agencyId]')).toHaveValue(savedProfile.agencies.shalom.id);
    await expect(page.locator('[name=documentNumber]')).toHaveValue('');
    await expect(page.locator('[name=scheduledDate]')).toHaveValue('');
    await page.locator('[name=documentNumber]').fill('12345678');
    await chooseDate(page);
    await expect(page.locator('[name=scheduledDate]')).not.toHaveValue('');
    await page.locator('[name=recipientName]').fill('Nombre ajustado por el comprador');
    await expect(page.locator('[name=recipientName]')).toHaveValue('Nombre ajustado por el comprador');
    assert.deepEqual(agencyFixture.external, []);
    report.cases.push({ width: 390, agencyAutofilled: true, identityAndDateManual: true });
  } finally {
    savedProfile.lastMethod = previousMethod;
    await agencyFixture.context.close();
  }

  const widths = process.argv.includes('--phone-switch-only') ? [] : [390, 1440];
  for (const width of widths) {
    const f = await fixture(width);
    try {
      const { page } = f,
        phone = page.locator('[name=phone]');
      const advance = async () => {
        await page.clock.runFor(650);
        await page.waitForTimeout(30);
      };
      await expect(recoverButton(page)).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Olvidar datos guardados', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByText('No lo actives en un equipo compartido.', { exact: false }),
      ).toHaveCount(0);
      f.mode('authorized');
      await phone.fill('99922233');
      await advance();
      assert.equal(f.memoryCalls.length, 0);
      await phone.pressSequentially(savedProfile.common.phone);
      await page.clock.runFor(150);
      await phone.fill('999555666');
      await page.clock.runFor(150);
      await phone.pressSequentially(savedProfile.common.phone);
      await advance();
      await expect(page.locator('[name=recipientName]')).toHaveValue(
        savedProfile.common.recipientName,
      );
      assert.equal(
        f.memoryCalls.length,
        1,
        'Una consulta tras terminar de escribir; no por dígito.',
      );
      await expect(recoverButton(page)).toHaveCount(0);
      await expect(page.locator('.pf-customer-memory input[type=checkbox]')).toHaveCount(0);
      await page.locator('[name=recipientName]').fill('Nombre revisado manualmente');
      await advance();
      assert.equal(f.memoryCalls.length, 1, 'Editar otros campos no vuelve a consultar.');
      await selectMethod(page, 'delivery');
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        savedProfile.delivery.deliveryAddress,
      );
      await expect(rememberBox(page)).toHaveCount(0);
      await page.locator('[name=deliveryAddress]').fill('Dirección ficticia corregida 456');
      await selectMethod(page, 'shalom');
      await expect(page.locator('[name=agencyId]')).toHaveValue(savedProfile.agencies.shalom.id);
      await expect(page.locator('[name=documentNumber]')).toHaveValue('');
      await selectMethod(page, 'marvisur');
      await expect(page.locator('[name=agencyId]')).toHaveValue(savedProfile.agencies.marvisur.id);
      await selectMethod(page, 'delivery');
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        'Dirección ficticia corregida 456',
      );
      f.mode('missing');
      await phone.fill('999555666');
      await advance();
      await expect(page.locator('.pf-customer-memory [role=status]')).toHaveCount(0);
      await expect(page.locator('[name=recipientName]')).toHaveValue('');
      await expect(page.locator('[name=deliveryAddress]')).toHaveCount(0);
      f.mode('error');
      await phone.fill('999555667');
      await advance();
      await expect(page.locator('.pf-customer-memory [role=status]')).toHaveCount(0);
      await expect(page.locator('[name=recipientName]')).toBeEditable();
      await expect(page.locator('[name=deliveryAddress]')).toHaveCount(0);
      f.mode('authorized');
      await phone.fill('');
      await phone.pressSequentially(savedProfile.common.phone);
      await advance();
      await expect(page.locator('[name=recipientName]')).toHaveValue(savedProfile.common.recipientName);
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(savedProfile.delivery.deliveryAddress);
      await page.locator('[name=recipientName]').fill('Nombre revisado manualmente');
      await page.locator('[name=deliveryAddress]').fill('Dirección ficticia corregida 456');
      await expect(rememberBox(page)).toHaveCount(0);
      await chooseDate(page);
      await page.locator('[name=privacyAccepted]').check();
      await layoutChecks(page);
      mkdirSync(join(root, 'test-results'), { recursive: true });
      await page.screenshot({
        path: join(root, 'test-results', 'customer-memory-simple-' + width + '.png'),
        fullPage: true,
        animations: 'disabled',
      });
      const countBeforeSubmit = f.memoryCalls.length;
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(page.locator('.form-error-summary')).toContainText(
        'Registro sintético temporalmente no disponible',
      );
      await expect(rememberBox(page)).toHaveCount(0);
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue(
        'Dirección ficticia corregida 456',
      );
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: '¡Envío registrado!', exact: true }),
      ).toBeVisible();
      assert.equal(f.submissions.length, 2);
      assert.equal(f.submissions[0].body.rememberCustomer, undefined);
      assert.equal(f.submissions[0].key, f.submissions[1].key);
      assert.deepEqual(f.submissions[0].body, f.submissions[1].body);
      assert.equal(
        f.memoryCalls.length,
        countBeforeSubmit,
        'Sin consulta extra por cambios de carga/reintentos.',
      );
      await page.getByRole('button', { name: 'Registrar otro envío', exact: true }).click();
      f.mode('delayed');
      await phone.pressSequentially(savedProfile.common.phone);
      await advance();
      await expect(page.getByRole('button', { name: 'Comprobando…', exact: true })).toHaveCount(0);
      await page.locator('[name=recipientName]').fill('Nombre nuevo sin recuperar');
      await page.getByRole('link', { name: 'Solicitudes sobre tus datos', exact: true }).click();
      await page.getByRole('button', { name: 'Olvidar datos guardados', exact: true }).click();
      await expect(
        page.getByRole('status').filter({ hasText: 'Datos guardados olvidados' }),
      ).toBeVisible();
      f.releaseRecovery();
      assert.equal(f.memoryCalls.at(-1).method, 'DELETE');
      await page.getByRole('link', { name: 'Volver al formulario del negocio' }).click();
      await phone.pressSequentially(savedProfile.common.phone);
      await advance();
      await expect(page.locator('[name=recipientName]')).toHaveValue('');
      await page.locator('[name=recipientName]').fill('Nombre después de revocar');
      await selectMethod(page, 'delivery');
      await expect(page.locator('[name=deliveryAddress]')).toHaveValue('');
      await chooseDate(page);
      await expect(rememberBox(page)).toBeVisible();
      await expect(rememberBox(page)).not.toBeChecked();
      await layoutChecks(page);
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.external, []);
      report.cases.push({
        width,
        automaticAuthorizedRecovery: true,
        debouncedAndDeduplicated: true,
        unknownAndErrorsSilent: true,
        manualEditsPreserved: true,
        recognitionWithoutButtons: true,
        optInAtEndOnly: true,
        privacyForgetCancelsStaleResponse: true,
        methodsSeparated: true,
        noDniOrBrowserStorage: true,
        idempotentRetry: true,
      });
    } finally {
      await f.context.close();
    }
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
