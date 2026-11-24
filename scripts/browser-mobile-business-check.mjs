import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { defaultFulfillment } from '../shared/fulfillment.ts';
import { defaultReminders } from '../shared/operations.ts';

const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
const origin = new URL(base);
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'LOCAL_LAYOUT_TEST_ONLY');
const permissions = [
  'shipments:read',
  'shipments:write',
  'labels:print',
  'exports:read',
  'statistics:read',
];
const plans = [
  {
    id: 'gratis',
    name: 'Gratis',
    price: 0,
    annualPriceCents: 0,
    monthlyLimit: 30,
    maxUsers: 1,
    features: [],
    commerciallyAvailable: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 45,
    annualPriceCents: 46500,
    monthlyLimit: null,
    unlimitedShipments: true,
    maxUsers: 10,
    features: ['labels', 'exports', 'statistics', 'collaborators'],
    commerciallyAvailable: true,
  },
];
const fulfillment = defaultFulfillment();
fulfillment.delivery.enabled = true;
fulfillment.delivery.zones = [
  {
    id: 'ubigeo-150122',
    ubigeo: '150122',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    enabled: true,
    feeCents: null,
  },
];
const tenant = {
  id: 'synthetic-tenant',
  name: 'Negocio sintético de prueba móvil con nombre extenso',
  slug: 'negocio-sintetico-mobile',
  phone: '999111222',
  retentionDays: 365,
  enabledCarriers: ['shalom', 'marvisur'],
  fulfillment,
  reminders: defaultReminders(),
  senderAddress: '',
  legalName: '',
  ruc: '',
  publicEmail: '',
  showPublicAddress: false,
};
const session = {
  user: {
    id: 'synthetic-user',
    name: 'Operador sintético',
    email: 'operador@example.test',
    role: 'superadmin',
  },
  tenant,
  membership: { role: 'admin', permissions },
  subscription: { ...plans[1], plan: 'pro', active: true, used: 501 },
};
const carriers = [
  { id: 'shalom', name: 'Shalom', active: true, selectable: true },
  { id: 'marvisur', name: 'Expreso Marvisur', active: true, selectable: true },
];
const agencies = carriers.map((carrier, index) => ({
  id: 'synthetic-agency-' + index,
  carrierId: carrier.id,
  name: 'Agencia sintética ' + carrier.name,
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
  address: 'Dirección ficticia 123',
  active: true,
  isDemo: true,
  source: 'synthetic-local',
  updatedAt: '2026-11-23T12:00:00Z',
}));
const shipment = {
  id: 'synthetic-shipment',
  reference: 'RN-SYNTHETIC-MOBILE',
  recipientName: 'Destinatario sintético con nombre extenso para comprobar el ajuste de texto',
  phone: '999222333',
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
  carrierId: null,
  agencyId: null,
  carrierName: null,
  agencyName: null,
  deliveryMethod: 'delivery',
  deliveryZoneId: 'ubigeo-150122',
  deliveryAddress: 'Dirección ficticia 123',
  deliveryReference: 'No realizar entregas; prueba local',
  deliveryFeeCents: null,
  scheduledDate: '2026-11-24',
  status: 'recibido',
  createdAt: '2026-11-23T12:00:00Z',
  documentType: '',
  documentNumber: '',
  notes: 'Dato sintético',
};
const report = {
  localOnly: true,
  syntheticApiResponses: true,
  realBackendFunctionalTest: false,
  realProviderRequests: 0,
  realEmailsOrMessages: 0,
  physicalDevicesTested: false,
  emulatedViewports: [],
  cases: [],
  screenshots: [],
  errors: [],
  passed: false,
};
mkdirSync('test-results', { recursive: true });
let browser,
  phase = 'launch';
function counts() {
  return {
    recibido: 0,
    preparacion: 0,
    empaquetado: 0,
    despachado: 0,
    cancelado: 0,
    total: 1,
    [shipment.status]: 1,
  };
}
async function noOverflow(page, label) {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Page overflow: ' + label,
  );
}
async function capture(page, name) {
  await page.bringToFront();
  const file = 'test-results/mobile-business-' + name + '.png';
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled', timeout: 20000 });
  report.screenshots.push(file);
}
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  context.on('page', (page) => page.on('pageerror', (error) => report.errors.push(error.message)));
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== origin.origin) {
      report.realProviderRequests++;
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    let data;
    if (request.method() !== 'GET') {
      if (url.pathname === '/api/shipments/' + shipment.id && request.method() === 'PATCH') {
        const payload = request.postDataJSON();
        assert.deepEqual(Object.keys(payload), ['status']);
        shipment.status = payload.status;
        data = { shipment };
      } else throw Error('UNEXPECTED_LAYOUT_TEST_WRITE');
    } else if (url.pathname === '/api/me') data = session;
    else if (url.pathname === '/api/production/status')
      data = {
        commercial: true,
        beta: false,
        verification: false,
        paymentsEnabled: false,
        publicRegistrationEnabled: false,
      };
    else if (url.pathname === '/api/notifications') data = { notifications: [], unread: 0 };
    else if (url.pathname === '/api/dashboard')
      data = {
        counts: counts(),
        byCarrier: [{ name: 'Delivery propio', count: 1 }],
        recent: [shipment],
        upcoming: [shipment],
      };
    else if (url.pathname === '/api/shipments/counts') data = { counts: counts() };
    else if (url.pathname === '/api/shipments') {
      const matches =
        !url.searchParams.get('status') || url.searchParams.get('status') === shipment.status;
      data = {
        shipments: matches ? [shipment] : [],
        total: matches ? 1 : 0,
        page: 1,
        pageSize: 25,
      };
    } else if (url.pathname === '/api/shipments/' + shipment.id) data = { shipment };
    else if (url.pathname === '/api/shipments/' + shipment.id + '/whatsapp')
      data = { enabled: false, url: null, message: 'Resumen sintético de prueba' };
    else if (url.pathname === '/api/catalog/carriers') data = { carriers };
    else if (url.pathname === '/api/catalog')
      data = { carriers, agencies, total: agencies.length, page: 1, pageSize: 25 };
    else if (url.pathname === '/api/plans') data = { plans };
    else if (url.pathname === '/api/statistics')
      data = {
        daily: [
          { date: '2026-11-23', count: 501 },
          { date: '2026-11-22', count: 10 },
        ],
      };
    else if (url.pathname === '/api/users')
      data = {
        users: [
          {
            id: 'synthetic-user',
            name: 'Operador sintético',
            email: 'operador@example.test',
            role: 'admin',
            permissions,
            active: true,
          },
        ],
      };
    else if (url.pathname === '/api/admin/overview')
      data = {
        counts: { tenants: 1, users: 1, shipments: 1, agencies: 2 },
        tenants: [
          {
            ...tenant,
            active: 1,
            plan: 'pro',
            used: 501,
            monthlyLimit: null,
            userCount: 1,
            subscriptionActive: 1,
          },
        ],
        plans,
      };
    else if (url.pathname === '/api/admin/carriers')
      data = { carriers, total: 2, page: 1, pageSize: 25 };
    else if (url.pathname === '/api/admin/agencies')
      data = { agencies, total: 2, page: 1, pageSize: 25 };
    else if (url.pathname === '/api/admin/billing/requests')
      data = { requests: [], total: 0, page: 1, pageSize: 25 };
    else if (url.pathname === '/api/tenant') data = { tenant };
    else if (url.pathname === '/api/tenant/catalog')
      data = { total: 0, selectable: 0, agencies: [], grants: [] };
    else throw Error('UNEXPECTED_LAYOUT_TEST_API ' + url.pathname);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(data),
    });
  });
  const page = await context.newPage();
  const routes = [
    '',
    'envios',
    'formularios',
    'transportistas',
    'etiquetas',
    'exportaciones',
    'estadisticas',
    'usuarios',
    'suscripcion',
    'configuracion',
    'admin',
  ];
  for (const width of [360, 390, 430, 1440]) {
    report.emulatedViewports.push({ width, height: width === 1440 ? 1000 : 844 });
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    for (const route of routes) {
      phase = width + ':' + (route || 'inicio');
      await page.goto(base + '/app' + (route ? '/' + route : ''));
      await expect(page.locator('.app-content h1')).toBeVisible();
      await expect(page.locator('.app-content .spinner')).toHaveCount(0);
      await noOverflow(page, phase);
      if (width === 390 && ['', 'envios', 'configuracion', 'suscripcion', 'admin'].includes(route))
        await capture(page, (route || 'dashboard') + '-' + width);
      report.cases.push({ width, route: route || 'dashboard', noDocumentOverflow: true });
    }
    if (width < 700) {
      phase = 'drawer-' + width;
      const opener = page.getByRole('button', { name: 'Abrir menú', exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Navegación del negocio', exact: true });
      await expect(dialog).toBeVisible();
      await expect(opener).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await page.evaluate(() =>
          document.querySelector('#business-navigation').contains(document.activeElement),
        ),
        true,
      );
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
      await expect(opener).toHaveAttribute('aria-expanded', 'false');
      await opener.click();
      await dialog.getByRole('link', { name: 'Configuración', exact: true }).click();
      await expect(page.locator('.app-content h1')).toHaveText('Configuración del negocio');
      await expect(opener).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('input[name=name]')).toHaveValue(tenant.name);
      assert.ok(
        await page
          .locator('input[name=name]')
          .evaluate((e) => parseFloat(getComputedStyle(e).fontSize) >= 16),
      );
      await noOverflow(page, 'drawer-navigation-' + width);
      await page.goto(base + '/app/envios');
      await page.getByRole('button', { name: 'Tablero', exact: true }).click();
      await expect(page.locator('.rn-board-column')).toHaveCount(1);
      const state = page.getByRole('combobox', { name: 'Estado del tablero', exact: true });
      await state.selectOption('preparacion');
      await expect(page.locator('.rn-board-column h2')).toContainText('En preparación');
      await state.selectOption('');
      await expect(page.locator('.rn-board-column')).toHaveCount(5);
      await noOverflow(page, 'all-board-columns-' + width);
      await state.selectOption('recibido');
      if (width === 390) await capture(page, 'kanban-' + width);
      report.cases.push({ width, drawerFocusAndEscape: true, touchBoardColumnSelector: true });
    }
  }
  phase = 'resize-keeps-edit';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/app/envios');
  await page.locator('.recipient-cell').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('.modal input[name=recipientName]').fill('Edición sintética sin guardar');
  await page.setViewportSize({ width: 430, height: 932 });
  await expect(page.locator('.modal input[name=recipientName]')).toHaveValue(
    'Edición sintética sin guardar',
  );
  await noOverflow(page, 'shipment-edit-resize');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  phase = 'unlimited-sidebar';
  await page.getByRole('button', { name: 'Abrir menú', exact: true }).click();
  await expect(page.locator('.plan-meter')).toContainText(
    '501 pedidos este mes · sin límite mensual',
  );
  await expect(page.locator('.plan-meter progress')).toHaveCount(0);
  await page.keyboard.press('Escape');
  report.cases.push({ resizePreservesUnsavedEdit: true, unlimitedSidebarNoFalseQuota: true });
  assert.equal(report.realProviderRequests, 0);
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failedAt = phase;
  report.failure = error.message;
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(
    'test-results/mobile-business-validation.json',
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report, null, 2));
}
