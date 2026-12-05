import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultFulfillment } from '../shared/fulfillment.ts';
import { trackingLimits } from '../shared/tracking.ts';

// Local UI fixtures only. Every API is intercepted; outbound HTTP is blocked.
const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5194');
assert.equal(base.protocol, 'http:');
assert(['127.0.0.1', 'localhost'].includes(base.hostname));
assert.equal(base.pathname, '/');
assert(!base.username && !base.password && !base.search && !base.hash);
const stamp = '2026-12-04T12:00:00Z';
const permissions = [
  'shipments:read',
  'shipments:write',
  'labels:print',
  'exports:read',
  'statistics:read',
];
const me = {
  user: {
    id: 'synthetic-owner',
    name: 'Operador sintético',
    email: 'tracking-ui@example.test',
    role: 'superadmin',
  },
  tenant: {
    id: 'synthetic-tenant',
    name: 'Negocio sintético',
    slug: 'synthetic',
    phone: '999111222',
    retentionDays: 365,
    enabledCarriers: ['marvisur'],
    fulfillment: defaultFulfillment(),
  },
  membership: { role: 'admin', permissions },
  subscription: {
    plan: 'pro',
    name: 'Pro',
    features: ['labels', 'exports', 'statistics', 'collaborators'],
    maxUsers: 10,
    active: true,
    monthlyLimit: null,
    unlimitedShipments: true,
    used: 1,
    price: 45,
  },
};
const shipment = {
  id: 'synthetic-shipment',
  reference: 'RN-SYNTHETIC',
  recipientName: 'Destinatario sintético privado',
  phone: '999222333',
  documentType: 'DNI',
  documentNumber: '00123456',
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
  carrierId: 'marvisur',
  carrierName: 'Expreso Marvisur',
  agencyId: 'synthetic-agency',
  agencyName: 'Agencia sintética',
  agencyAddress: 'Dirección ficticia 123',
  notes: 'Nota privada sintética',
  status: 'despachado',
  createdAt: stamp,
  scheduledDate: '2026-12-05',
  deliveryMethod: 'agency',
  deliveryFeeCents: null,
};
const config = {
  manualEnabled: true,
  automaticEnabled: false,
  publicEnabled: true,
  providerEnabled: false,
  webhooksEnabled: false,
  liveReady: false,
  blockers: ['TRACKING_PROVIDER_DISABLED'],
  limits: { ...trackingLimits },
  carriers: [
    {
      id: 'shalom',
      name: 'Shalom',
      requiresCode: true,
      enabled: true,
      certified: false,
      officialTrackingUrl: 'https://rastrea.shalom.pe/',
    },
    {
      id: 'marvisur',
      name: 'Expreso Marvisur',
      requiresCode: false,
      enabled: true,
      certified: false,
      officialTrackingUrl: 'https://www.expresomarvisur.com/',
    },
    {
      id: 'olva',
      name: 'Olva Courier',
      requiresCode: false,
      enabled: false,
      certified: false,
      officialTrackingUrl: 'https://tracking.olvacourier.com/',
    },
  ],
};
const monitor = {
  config: { ...config, version: 7 },
  keyConfigured: false,
  webhookSecretConfigured: false,
  budget: { maxRequests: 50, usedRequests: 0, balanceCheckedAt: null },
  active: { globalActive: 0, shalomActive: 0, reconciliationPending: 0 },
  usage: { monthlyRequests: 0 },
  carrierCounts: [],
  activeByTenant: [],
  alerts: [],
  events: [],
  errors: [],
};
let guide = null,
  tokenVersion = 0;
const calls = { guides: [], links: [], revocations: 0, settings: [] };
const external = [],
  unmocked = [],
  errors = [];
const report = {
  localSyntheticOnly: true,
  externalCalls: 0,
  providerCalls: 0,
  realMessagesSent: 0,
  viewport: { width: 390, height: 844 },
  cases: [],
  passed: false,
};
const output = new URL('../test-results/', import.meta.url);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
});
try {
  const context = await browser.newContext({
    viewport: report.viewport,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  });
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (url.origin !== base.origin) {
      external.push(url.origin);
      if (/tracking-peru|cloudflare/i.test(url.hostname)) report.providerCalls++;
      return route.abort();
    }
    if (!path.startsWith('/api/')) return route.continue();
    const fulfill = (json) => route.fulfill({ json });
    if (path === '/api/me') return fulfill(me);
    if (path === '/api/notifications') return fulfill({ notifications: [], unread: 0 });
    if (path === '/api/production/status')
      return fulfill({ beta: false, commercial: false, verification: false });
    if (path === '/api/catalog/carriers')
      return fulfill({ carriers: [{ id: 'marvisur', name: 'Expreso Marvisur', active: true }] });
    if (path === '/api/shipments')
      return fulfill({ shipments: [shipment], total: 1, page: 1, pageSize: 25 });
    if (path === '/api/shipments/counts') return fulfill({ counts: { despachado: 1 } });
    if (path === '/api/shipments/' + shipment.id) return fulfill({ shipment });
    if (path === '/api/shipments/' + shipment.id + '/whatsapp')
      return fulfill({ enabled: false, url: null, message: 'Resumen sintético existente.' });
    if (path === '/api/tracking/config') return fulfill(config);
    if (path === '/api/shipments/' + shipment.id + '/tracking') {
      if (request.method() === 'PUT') {
        calls.guides.push(request.postDataJSON());
        guide = {
          id: 'synthetic-guide',
          shipmentId: shipment.id,
          carrierId: 'marvisur',
          trackingNumber: 'SYNTHETIC-GUIDE',
          status: 'unknown',
          label: 'Sin información confirmada',
          terminal: false,
          delivered: false,
          updatedAt: stamp,
          hasPublicLink: false,
          requiresCode: false,
          automatic: null,
        };
      }
      return fulfill({ tracking: guide, history: { items: [], nextCursor: null } });
    }
    if (path === '/api/shipments/' + shipment.id + '/tracking/public-link') {
      if (request.method() === 'DELETE') {
        calls.revocations++;
        guide.hasPublicLink = false;
        return fulfill({ revoked: true });
      }
      const token = (++tokenVersion).toString(16).padStart(64, 'a');
      guide.hasPublicLink = true;
      calls.links.push(token);
      return fulfill({ token, urlPath: '/seguimiento/' + token });
    }
    if (path === '/api/admin/overview')
      return fulfill({
        counts: { tenants: 1, users: 1, shipments: 1, agencies: 1 },
        tenants: [],
        plans: [],
      });
    if (path === '/api/admin/carriers') return fulfill({ carriers: [] });
    if (path === '/api/admin/logistics/csv') return fulfill({ quarantineAvailable: false });
    if (path === '/api/admin/billing/requests') return fulfill({ requests: [] });
    if (path === '/api/admin/tracking') return fulfill(monitor);
    if (path === '/api/admin/tracking/settings') {
      const payload = request.postDataJSON();
      calls.settings.push({ method: request.method(), payload });
      monitor.config = {
        ...monitor.config,
        limits: payload.limits,
        version: monitor.config.version + 1,
      };
      return fulfill({ saved: true, version: monitor.config.version });
    }
    if (path === '/api/admin/logistics')
      return fulfill({
        configured: false,
        keyConfigured: false,
        cacheApproved: false,
        counts: [],
        runs: [],
      });
    unmocked.push(request.method() + ' ' + path);
    return route.fulfill({ status: 404, json: { error: 'Fixture UI no configurado' } });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(base.origin + '/app/envios', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByRole('button', { name: 'Ver envío RN-SYNTHETIC', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Envío RN-SYNTHETIC', exact: true });
  const panel = dialog.getByRole('region', { name: 'Seguimiento del pedido', exact: true });
  await expect(
    panel.getByRole('heading', { name: 'Seguimiento del envío', exact: true }),
  ).toBeVisible();
  await expect(panel.getByLabel('Código adicional de Shalom', { exact: true })).toHaveCount(0);
  await panel.getByLabel('Número de guía', { exact: true }).fill('SYNTHETIC-GUIDE');
  await panel.getByRole('button', { name: 'Guardar guía', exact: true }).click();
  await expect(
    panel.getByRole('button', { name: 'Crear enlace para el cliente', exact: true }),
  ).toBeVisible();
  assert.deepEqual(calls.guides, [{ carrierId: 'marvisur', trackingNumber: 'SYNTHETIC-GUIDE' }]);
  report.cases.push({ guideSaved: true, emptySecurityCodeOmitted: true, providerDisabled: true });

  async function checkShare(index) {
    const publicUrl = base.origin + '/seguimiento/' + calls.links[index];
    await expect(panel.getByLabel('Enlace de seguimiento', { exact: true })).toHaveValue(publicUrl);
    const share = new URL(
      await panel
        .getByRole('link', { name: 'Compartir seguimiento por WhatsApp', exact: true })
        .getAttribute('href'),
    );
    assert.equal(share.origin, 'https://wa.me');
    assert.equal(share.pathname, '/51' + shipment.phone);
    assert.notEqual(share.pathname, '/51' + me.tenant.phone);
    const message = share.searchParams.get('text');
    assert(message.includes(publicUrl));
    assert(message.includes('Expreso Marvisur'));
    for (const value of [
      'DNI',
      shipment.documentNumber,
      shipment.recipientName,
      shipment.notes,
      'securityCode',
      'SYNTHETIC-GUIDE',
    ])
      assert(!message.includes(value), 'El mensaje no debe incluir ' + value);
    for (const token of calls.links.slice(0, index)) assert(!message.includes(token));
  }
  await panel.getByRole('button', { name: 'Crear enlace para el cliente', exact: true }).click();
  await checkShare(0);
  await panel.getByRole('button', { name: 'Regenerar enlace', exact: true }).click();
  await expect.poll(() => calls.links.length).toBe(2);
  await checkShare(1);
  await panel.getByRole('button', { name: 'Revocar enlace', exact: true }).click();
  await expect(
    panel.getByRole('button', { name: 'Crear enlace para el cliente', exact: true }),
  ).toBeVisible();
  await expect(panel.getByLabel('Enlace de seguimiento', { exact: true })).toHaveCount(0);
  await expect(
    panel.getByRole('link', { name: 'Compartir seguimiento por WhatsApp', exact: true }),
  ).toHaveCount(0);
  await panel.getByRole('button', { name: 'Crear enlace para el cliente', exact: true }).click();
  await expect.poll(() => calls.links.length).toBe(3);
  await checkShare(2);
  assert.equal(calls.revocations, 1);
  assert.equal(new Set(calls.links).size, 3);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({
    path: fileURLToPath(new URL('tracking-admin-shipment-390.png', output)),
    fullPage: true,
  });
  report.cases.push({
    publicLinkRotated: true,
    revoked: true,
    recreated: true,
    whatsappRecipientIsCustomer: true,
    noPrivateDataInMessage: true,
    noOverflow: true,
  });

  await dialog.getByRole('button', { name: 'Cerrar diálogo', exact: true }).click();
  await page.goto(base.origin + '/app/admin');
  await page.getByRole('button', { name: 'integraciones', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Integraciones y seguimiento', exact: true }),
  ).toBeVisible();
  await page.getByText('Límites internos', { exact: true }).click();
  await page.getByLabel('Consultas mensuales globales', { exact: true }).fill('19000');
  await page.getByRole('button', { name: 'Guardar límites', exact: true }).click();
  await expect(page.getByText('Límites guardados y auditados.', { exact: true })).toBeVisible();
  assert.deepEqual(calls.settings, [
    {
      method: 'PATCH',
      payload: { version: 7, limits: { ...trackingLimits, monthlyRequests: 19000 } },
    },
  ]);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({
    path: fileURLToPath(new URL('tracking-admin-integrations-390.png', output)),
    fullPage: true,
  });
  report.cases.push({
    superadminIntegrationVisible: true,
    lowerLimitSavedWithVersion: true,
    noOverflow: true,
  });
  assert.deepEqual(external, []);
  assert.deepEqual(unmocked, []);
  assert.deepEqual(errors, []);
  report.passed = true;
  await context.close();
} finally {
  report.externalCalls = external.length;
  await browser.close();
  writeFileSync(
    new URL('browser-tracking-admin.json', output),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
}
