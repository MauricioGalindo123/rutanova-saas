import { chooseDeliveryDistrict } from './lib/public-form-browser.mjs';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { defaultFulfillment } from '../shared/fulfillment.ts';
import { PERU_UBIGEO_DISTRICTS } from '../shared/peru-ubigeo.ts';

// This suite never starts a server or reaches a provider: every API request is intercepted.
const root = resolve(import.meta.dirname, '..');
const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180');
if (
  base.protocol !== 'http:' ||
  !['localhost', '127.0.0.1'].includes(base.hostname) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search ||
  base.hash
)
  throw Error('PUBLIC_FORM_LOCAL_SYNTHETIC_ONLY');
const origin = base.origin;
const clock = '2026-11-02T22:00:00Z'; // Monday 17:00, Lima.
const report = {
  localOnly: true,
  syntheticFixtures: true,
  realProviderRequests: 0,
  realMessagesSent: 0,
  remoteResourcesChanged: false,
  cases: [],
  passed: false,
};
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
});

function agencyFor(carrierId, page = 1, changes = {}) {
  return {
    id: 'synthetic-' + carrierId + '-' + page,
    externalId: 'synthetic-' + page,
    carrierId,
    name: 'DEMO ' + (carrierId === 'shalom' ? 'Shalom Huancayo' : 'Marvisur Chiclayo') + ' ' + page,
    department: carrierId === 'shalom' ? 'JUNÍN' : 'LAMBAYEQUE',
    province: carrierId === 'shalom' ? 'HUANCAYO' : 'CHICLAYO',
    district: carrierId === 'shalom' ? '' : 'CHICLAYO',
    locality: carrierId === 'shalom' ? 'Huancayo' : 'Chiclayo',
    address: 'DEMO — dirección ficticia ' + page,
    active: true,
    isDemo: true,
    source: 'Fixture sintético; no catálogo real ni licencia de proveedor',
    updatedAt: clock,
    services: { pickup: true },
    selectionToken: 'synthetic-selection-' + carrierId + '-' + page,
    ...changes,
  };
}

async function fixture(
  viewport,
  { direct = true, errorFirst = false, deferFirst = false, catalogTestOnly, deliveryZones } = {},
) {
  const context = await browser.newContext({
    viewport,
    hasTouch: viewport.width < 500,
    isMobile: viewport.width < 500,
    serviceWorkers: 'block',
  });
  const errors = [],
    external = [],
    agencyCalls = [],
    submissions = [];
  let releaseFirst;
  const firstResponse = deferFirst
    ? new Promise((done) => (releaseFirst = done))
    : Promise.resolve();
  const config = defaultFulfillment();
  config.dispatchSchedule = {
    ...config.dispatchSchedule,
    cutoffTime: '18:00',
    timeZone: 'America/Lima',
  };
  config.delivery = {
    enabled: true,
    schedule: { ...config.dispatchSchedule },
    // Deliberately inject an internal fee to catch accidental public rendering.
    zones: [
      {
        id: 'synthetic-zone',
        department: 'LIMA',
        province: 'LIMA',
        district: 'MIRAFLORES',
        feeCents: 1299,
      },
    ],
  };
  if (deliveryZones) config.delivery.zones = deliveryZones;
  config.whatsapp = { enabled: true, countryCode: '51', number: '999111222' };
  const protection = {
    formToken: 'synthetic-form-only',
    expiresAt: '2026-11-03T22:59:59Z',
    minimumSubmitAt: '2026-11-02T21:59:50Z',
    turnstileSiteKey: null,
  };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      external.push('EXTERNAL_REQUEST_BLOCKED');
      if (/tracking-peru|resend|cloudflare/.test(url.hostname)) report.realProviderRequests++;
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/me')
      return route.fulfill({ status: 401, json: { error: 'Fixture sin sesión' } });
    if (url.pathname === '/api/public/public-form-fixture/challenge')
      return route.fulfill({ json: protection });
    if (url.pathname === '/api/public/public-form-fixture/agencies') {
      agencyCalls.push(url);
      if (agencyCalls.length === 1) await firstResponse;
      if (errorFirst && agencyCalls.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: 'Directorio sintético temporalmente no disponible' },
        });
      const carrierId = url.searchParams.get('carrierId');
      const page = Number(url.searchParams.get('page') || '1');
      const agency = agencyFor(carrierId, page);
      return route.fulfill({
        json: {
          agencies: [
            agency,
            agencyFor(carrierId, page, {
              id: 'synthetic-closed',
              name: 'DEMO cerrada',
              active: false,
            }),
            agencyFor('other-carrier', page, {
              id: 'synthetic-other-tenant-carrier',
              name: 'DEMO de otro transportista',
            }),
            ...(direct
              ? [
                  agencyFor(carrierId, page, {
                    id: 'synthetic-unknown-pickup',
                    name: 'DEMO recojo no confirmado',
                    services: {},
                  }),
                ]
              : []),
          ],
          total: 41,
          page,
          pageSize: 20,
          departments: [agency.department],
          provinces: [agency.province],
          districts: agency.district ? [agency.district] : [],
          catalog: direct ? { filterScope: 'page', providerTotal: 41 } : {},
        },
      });
    }
    if (url.pathname === '/api/public/public-form-fixture/shipments') {
      const body = request.postDataJSON();
      submissions.push({ body, key: request.headers()['idempotency-key'] });
      if (submissions.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: 'Registro sintético temporalmente no disponible' },
        });
      const agency = agencyFor(body.carrierId, Number(body.agencyId?.split('-').at(-1)) || 1);
      return route.fulfill({
        status: 201,
        json: {
          shipment: {
            ...body,
            reference:
              'RN-SYNTHETIC-' + (body.deliveryMethod === 'delivery' ? 'DELIVERY' : 'AGENCY'),
            carrierName: body.carrierId === 'shalom' ? 'Shalom' : 'Expreso Marvisur',
            agencyName: agency.name,
            agencyAddress: agency.address,
            documentNumber: '20123456789',
            deliveryFeeCents: 0,
            selectionToken: 'synthetic-private-token',
          },
          whatsapp: {
            enabled: true,
            url: 'https://wa.me/51999111222?text=Resumen%20sint%C3%A9tico',
            message:
              'Resumen sintético. Costo del delivery: pendiente de confirmación por el negocio',
          },
        },
      });
    }
    if (url.pathname === '/api/public/public-form-fixture')
      return route.fulfill({
        json: {
          ...(direct ? { logisticsMode: 'direct-synthetic' } : {}),
          ...(catalogTestOnly === undefined ? {} : { catalogTestOnly }),
          tenant: {
            name: 'Negocio DEMO sintético',
            slug: 'public-form-fixture',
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
  let popups = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('popup', () => popups++);
  await page.addInitScript(() => {
    window.__syntheticOpenCalls = 0;
    window.open = () => {
      window.__syntheticOpenCalls++;
      return null;
    };
  });
  await page.clock.install({ time: new Date(clock) });
  await page.goto(origin + '/form/public-form-fixture');
  await expect(page.getByRole('heading', { name: 'Agenda tu envío', exact: true })).toBeVisible();
  return {
    context,
    page,
    errors,
    external,
    agencyCalls,
    submissions,
    releaseFirst: () => releaseFirst?.(),
    popups: () => popups,
  };
}

async function noFeesOrOverflow(page) {
  assert.doesNotMatch(
    await page.locator('main.rn-public-form').innerText(),
    /S\s*\/\s*\d|Tarifa de entrega|12[.,]99|0[.,]00/,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Desbordamiento horizontal.',
  );
}

async function chooseDate(page) {
  await expect(page.locator('[name=scheduledDate]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true }).click();
  await page.locator('[data-date="2026-11-02"]').click();
  await expect(page.locator('[name=scheduledDate]')).toHaveValue('2026-11-02');
}

async function receiptChecks(fixture, delivery) {
  const { page } = fixture;
  await expect(
    page.getByRole('heading', { name: '¡Envío registrado!', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('definition').filter({ hasText: 'Comprador sintético' }),
  ).toBeVisible();
  await expect(page.locator('.pf-receipt')).toContainText('+51 999222333');
  await expect(page.locator('.pf-receipt')).toContainText(
    delivery ? 'Dirección ficticia 123' : /DEMO (Shalom|Marvisur)/,
  );
  const share = page.getByRole('link', { name: 'Enviar resumen por WhatsApp', exact: true });
  await expect(share).toHaveAttribute('href', /^https:\/\/wa\.me\/51999111222\?/);
  await expect(share).toHaveAttribute('target', '_blank');
  await expect(share).toHaveAttribute('rel', /noopener/);
  await expect(page.getByText('Abre WhatsApp, revisa el resumen', { exact: false })).toBeVisible();
  assert.equal(fixture.popups(), 0, 'No abrir WhatsApp automáticamente.');
  assert.equal(await page.evaluate(() => window.__syntheticOpenCalls), 0);
  await page.getByText('Ver resumen registrado', { exact: true }).click();
  await expect(page.locator('.v2-summary-preview')).toContainText('Resumen sintético');
  assert.doesNotMatch(
    await page.locator('.confirmation').innerText(),
    /20123456789|synthetic-private-token/,
  );
  const storage = await page.evaluate(() => Object.values(sessionStorage).join(' '));
  assert.doesNotMatch(
    storage,
    /Comprador sintético|999222333|20123456789|Dirección ficticia|synthetic-selection|synthetic-form/,
  );
  await noFeesOrOverflow(page);
}

try {
  for (const width of [360, 390, 430, 1440]) {
    const f = await fixture({ width, height: width < 500 ? 880 : 1000 }, { deferFirst: true });
    try {
      const { page } = f;
      const carrier = width === 390 || width === 1440 ? 'marvisur' : 'shalom';
      await expect(page.locator('[name=deliveryMethod]')).toHaveCount(3);
      await expect(page.locator('[name=deliveryMethod][value=olva]')).toHaveCount(0);
      await expect(page.locator('[name=phone]')).toHaveAttribute('inputmode', 'numeric');
      await expect(page.locator('[name=recipientName]')).toBeHidden();
      await expect(page.locator('[name=deliveryMethod]').first()).toBeHidden();
      await page.locator('[name=phone]').fill('123');
      await expect(page.locator('[name=recipientName]')).toBeHidden();
      await page.locator('[name=phone]').fill('+51 999 222 333');
      await expect(page.locator('[name=recipientName]')).toBeVisible();
      await expect(page.locator('[name=deliveryMethod]').first()).toBeHidden();
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await page.locator('[name=phone]').fill('+51 999 222 333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await expect(page.locator('[name=phone]')).toHaveValue('999222333');
      await page
        .locator('[name=deliveryMethod][value=' + carrier + ']')
        .locator('..')
        .click();
      await expect(page.locator('[name=documentNumber]')).toHaveAttribute('required', '');
      await expect(page.locator('[name=documentType] option')).toHaveCount(
        carrier === 'shalom' ? 1 : 3,
      );
      if (carrier === 'marvisur') {
        for (const [type, number] of [
          ['CE', '123456789'],
          ['PASAPORTE', 'AB123456'],
        ]) {
          await page.locator('[name=documentType]').selectOption(type);
          await page.locator('[name=documentNumber]').fill(number);
          assert.equal(
            await page.locator('[name=documentNumber]').evaluate((el) => el.checkValidity()),
            true,
          );
          await page.locator('[name=documentNumber]').fill('@@@');
          assert.equal(
            await page.locator('[name=documentNumber]').evaluate((el) => el.checkValidity()),
            false,
          );
        }
      }
      await page.locator('[name=documentType]').selectOption('DNI');
      await page.locator('[name=documentNumber]').fill('12345678');
      const search = page.getByRole('combobox', { name: 'Busca tu ciudad o agencia', exact: true });
      await search.fill(carrier === 'shalom' ? 'Huancayo' : 'Chiclayo');
      await expect(page.getByText('Buscando agencias…', { exact: true })).toBeVisible();
      await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(0);
      f.releaseFirst();
      await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(1);
      const originalCalls = f.agencyCalls.length;
      await search.fill('sin coincidencias sintéticas');
      await page.clock.runFor(350);
      await expect(
        page.getByText('No encontramos agencias disponibles.', { exact: false }),
      ).toBeVisible();
      await search.fill(carrier === 'shalom' ? 'Huancayo' : 'Chiclayo');
      await page.clock.runFor(350);
      await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(1);
      assert.equal(
        f.agencyCalls.length,
        originalCalls,
        'Escribir en modo directo no consulta el proveedor.',
      );
      let selectedPage = 1;
      if (width === 1440) {
        await search.focus();
        await search.press('Tab');
        const next = page.getByRole('button', { name: 'Ver más agencias', exact: true });
        await expect(next).toBeFocused();
        await next.press('Enter');
        await expect(page.locator('.rn-agency-pages')).toContainText('Página 2');
        await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(1);
        selectedPage = 2;
      }
      const agency = agencyFor(carrier, selectedPage);
      if (width < 500) await page.locator('.rn-agency-option[role=option]').tap();
      else {
        await search.focus();
        await search.press('ArrowDown');
        await search.press('Enter');
      }
      await expect(page.locator('[name=agencyId]')).toHaveValue(agency.id);
      await expect(
        page.getByRole('group', { name: 'Agencia seleccionada', exact: true }),
      ).toHaveCount(0);
      await expect(page.locator('.rn-agency-selected')).toContainText(agency.address);
      if (!agency.district)
        await expect(
          page.getByText('Este punto no informa un distrito.', { exact: false }),
        ).toHaveCount(0);
      await expect(page.locator('[name=department], [name=province], [name=district]')).toHaveCount(
        0,
      );
      await chooseDate(page);
      await page.locator('[name=privacyAccepted]').check();
      if (width === 390) {
        await page.locator('[name=documentNumber]').fill('123');
        await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
        await expect(page.locator('[name=documentNumber]')).toBeFocused();
        assert.equal(f.submissions.length, 0, 'DNI inválido no debe registrarse.');
        await page.locator('[name=documentNumber]').fill('12345678');
      }
      await noFeesOrOverflow(page);
      mkdirSync(join(root, 'test-results'), { recursive: true });
      await page.screenshot({
        path: join(root, 'test-results', 'launch-form-agency-' + width + '.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(page.locator('.form-error-summary')).toContainText(
        'Registro sintético temporalmente no disponible',
      );
      await expect(page.locator('[name=recipientName]')).toHaveValue('Comprador sintético');
      await expect(page.locator('[name=phone]')).toHaveValue('999222333');
      await expect(page.locator('[name=agencyId]')).toHaveValue(agency.id);
      await expect(page.locator('[name=scheduledDate]')).toHaveValue('2026-11-02');
      await expect(page.locator('[name=documentNumber]')).toHaveValue('12345678');
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await receiptChecks(f, false);
      assert.equal(f.submissions.length, 2);
      assert.ok(f.submissions[0].key);
      assert.equal(
        f.submissions[0].key,
        f.submissions[1].key,
        'El reintento conserva la idempotencia.',
      );
      assert.deepEqual(f.submissions[0].body, f.submissions[1].body);
      const body = f.submissions[1].body;
      for (const field of ['department', 'province', 'district', 'carrierId'])
        assert.equal(body[field], agency[field], field);
      assert.equal(body.agencySelectionToken, agency.selectionToken);
      assert.equal(body.agencyId, agency.id);
      assert.equal(body.deliveryMethod, 'agency');
      assert.equal(body.scheduledDate, '2026-11-02');
      assert.equal(body.privacyAccepted, true);
      assert.equal(body.phone, '999222333');
      assert.equal(body.documentType, 'DNI');
      assert.equal(body.documentNumber, '12345678');
      assert.equal(body.deliveryFeeCents, undefined);
      await page.getByRole('button', { name: 'Registrar otro envío', exact: true }).click();
      await expect(page.locator('[name=recipientName]')).toHaveValue('');
      await expect(page.locator('[name=phone]')).toHaveValue('');
      await expect(page.locator('[name=deliveryMethod]:checked')).toHaveCount(0);
      await expect(page.locator('[name=documentType]')).toHaveCount(0);
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await page.locator('[name=deliveryMethod][value=delivery]').locator('..').click();
      await expect(page.locator('[name=documentNumber]')).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Busca tu ciudad o agencia' })).toHaveCount(
        0,
      );
      await chooseDeliveryDistrict(page, 'MIRAFLORES');
      await page.locator('[name=deliveryAddress]').fill('Dirección ficticia 123');
      await page.locator('[name=deliveryReference]').fill('Referencia ficticia');
      await expect(
        page.getByText('Costo de delivery por confirmar.', { exact: false }),
      ).toBeVisible();
      await chooseDate(page);
      await page.locator('[name=privacyAccepted]').check();
      await noFeesOrOverflow(page);
      await page.screenshot({
        path: join(root, 'test-results', 'launch-form-delivery-' + width + '.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await receiptChecks(f, true);
      await expect(page.locator('.confirmation')).toContainText(
        'Costo del delivery: pendiente de confirmación por el negocio',
      );
      const delivery = f.submissions.at(-1).body;
      assert.equal(delivery.deliveryMethod, 'delivery');
      assert.equal(delivery.deliveryZoneId, 'synthetic-zone');
      for (const field of ['agencyId', 'carrierId', 'agencySelectionToken', 'deliveryFeeCents'])
        assert.equal(delivery[field], undefined, field);
      assert.notEqual(
        f.submissions[0].key,
        f.submissions.at(-1).key,
        'Un registro nuevo usa otra clave.',
      );
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.external, []);
      report.cases.push({
        width,
        carrier,
        touch: width < 500,
        agencyAndDeliveryRegistered: true,
        exactGeography: true,
        documentRequiredForAgencyOnly: true,
        noFeesOrOverflow: true,
        retainedAfter503: true,
        sameRetryKey: true,
        manualWhatsApp: true,
        restart: true,
        directTypingWithoutRequests: true,
        keyboardPagination: width === 1440,
      });
    } finally {
      f.releaseFirst();
      await f.context.close();
    }
  }

  const f = await fixture({ width: 390, height: 880 }, { direct: false, errorFirst: true });
  try {
    const { page } = f;
    await page.locator('[name=phone]').fill('999222333');
    await page.locator('[name=recipientName]').fill('Comprador sintético');
    await page.locator('[name=deliveryMethod][value=shalom]').locator('..').click();
    const search = page.getByRole('combobox', { name: 'Busca tu ciudad o agencia', exact: true });
    await search.focus();
    const retry = page.getByRole('button', { name: 'Reintentar', exact: true });
    await expect(retry).toBeVisible();
    assert.equal(f.agencyCalls.length, 1, 'No hay reintentos automáticos ante error 503.');
    await search.press('Tab');
    await expect(retry).toBeFocused();
    await retry.press('Enter');
    await search.focus();
    await expect(page.locator('.rn-agency-option[role=option]')).toHaveCount(1);
    assert.equal(f.agencyCalls.length, 2);
    await expect(page.locator('[name=recipientName]')).toHaveValue('Comprador sintético');
    await expect(page.locator('[name=phone]')).toHaveValue('999222333');
    await noFeesOrOverflow(page);
    assert.deepEqual(f.errors, []);
    assert.deepEqual(f.external, []);
    report.cases.push({
      name: 'keyboard-directory-retry',
      width: 390,
      tabThenEnter: true,
      noAutomaticRetry: true,
      retainedInputs: true,
    });
  } finally {
    await f.context.close();
  }
  const catalogNotice =
    'Catálogo de prueba del Excel. Operación actual y disponibilidad de recojo pendientes de verificación.';
  for (const catalogTestOnly of [undefined, false, true]) {
    const f = await fixture({ width: 390, height: 880 }, { direct: false, catalogTestOnly });
    try {
      const { page } = f;
      await expect(page.getByText(catalogNotice, { exact: true })).toHaveCount(0);
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      for (const carrier of ['shalom', 'marvisur']) {
        await page
          .locator('[name=deliveryMethod][value=' + carrier + ']')
          .locator('..')
          .click();
        if (catalogTestOnly === true)
          await expect(page.getByText(catalogNotice, { exact: true })).toBeVisible();
        else await expect(page.getByText(catalogNotice, { exact: true })).toHaveCount(0);
      }
      await page.locator('[name=deliveryMethod][value=delivery]').locator('..').click();
      await expect(page.getByText(catalogNotice, { exact: true })).toHaveCount(0);
      await noFeesOrOverflow(page);
      assert.equal(f.submissions.length, 0);
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.external, []);
      report.cases.push({
        name: 'private-excel-catalog-notice',
        catalogTestOnly: catalogTestOnly ?? 'absent',
        shownOnlyForAgencyAndExplicitFlag: true,
        noSubmissions: true,
      });
    } finally {
      await f.context.close();
    }
  }
  for (const width of [390, 1440]) {
    const enabled = PERU_UBIGEO_DISTRICTS.filter((district) => district.departmentCode !== '07');
    const deliveryZones = enabled.map((district) => ({
      id: 'pe-' + district.code,
      ubigeo: district.code,
      department: district.department,
      province: district.province,
      district: district.district,
      feeCents: 1299,
    }));
    const f = await fixture({ width, height: 880 }, { direct: false, deliveryZones });
    try {
      const { page } = f;
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Comprador sintético');
      await page.locator('[name=deliveryMethod][value=delivery]').locator('..').click();
      const picker = page.getByRole('combobox', { name: 'Distrito de entrega', exact: true });
      await picker.focus();
      const options = page
        .getByRole('listbox', { name: 'Distritos cubiertos' })
        .getByRole('option');
      await expect(options).toHaveCount(50);
      await expect(page.getByText(/Se muestran 50 de/)).toBeVisible();
      await expect(page.locator('[data-zone-id="pe-120307"]')).toHaveCount(0);
      await picker.fill('Callao');
      await expect(options).toHaveCount(0);
      await expect(
        page.getByText('Este negocio no cubre ese distrito.', { exact: true }),
      ).toBeVisible();
      await picker.fill('Sangani');
      await expect(options).toHaveCount(1);
      await page.locator('[data-zone-id="pe-120307"]').click();
      await expect(page.locator('[name=department]')).toHaveValue('JUNÍN');
      await expect(page.locator('[name=province]')).toHaveValue('CHANCHAMAYO');
      await expect(page.locator('[name=district]')).toHaveValue('SANGANI');
      await expect(page.locator('[name=deliveryAddress]')).toHaveJSProperty('required', true);
      await expect(page.locator('[name=deliveryReference]')).toHaveJSProperty('required', false);
      await expect(page.locator('[name=documentNumber]')).toHaveCount(0);
      await noFeesOrOverflow(page);
      assert.equal(f.submissions.length, 0);
      assert.deepEqual(f.errors, []);
      assert.deepEqual(f.external, []);
      report.cases.push({
        name: 'national-delivery-enabled-only-and-bounded-suggestions',
        width,
        enabledDistricts: enabled.length,
        initialSuggestions: 50,
        searchBeyondFirstPage: true,
        excludedCallaoHidden: true,
        noFeesOrDocuments: true,
      });
    } finally {
      await f.context.close();
    }
  }
  assert.equal(report.realProviderRequests, 0);
  report.passed = true;
} finally {
  await browser.close();
  mkdirSync(join(root, '.local-backups'), { recursive: true });
  writeFileSync(
    join(root, '.local-backups', 'browser-public-form-result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
}
