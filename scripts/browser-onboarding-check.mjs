import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const base = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5196');
assert(['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:');
const calls = [],
  unexpected = [],
  external = [],
  errors = [];
const authorizations = [];
const pilot = {
  tenantId: 'synthetic-client',
  tenantName: 'Negocio piloto ficticio',
  plan: 'gratis',
  trialPlan: null,
  startsAt: null,
  endsAt: null,
  active: null,
};
const me = {
  user: {
    id: 'operator',
    name: 'Operador ficticio',
    email: 'operator@example.test',
    role: 'superadmin',
  },
  tenant: {
    id: 'internal',
    name: 'Negocio interno',
    slug: 'internal',
    phone: '999111222',
    retentionDays: 90,
    enabledCarriers: ['marvisur'],
    fulfillment: defaultFulfillment(),
  },
  membership: {
    role: 'admin',
    permissions: [
      'shipments:read',
      'shipments:write',
      'labels:print',
      'exports:read',
      'statistics:read',
    ],
  },
  subscription: {
    plan: 'empresa',
    name: 'Empresa',
    features: ['labels', 'exports', 'statistics', 'collaborators'],
    maxUsers: 10,
    active: true,
    monthlyLimit: null,
    unlimitedShipments: true,
    used: 1,
    price: 0,
  },
};
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--disable-background-networking', '--disable-sync', '--disable-extensions'],
});
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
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
      return route.abort();
    }
    if (!path.startsWith('/api/')) return route.continue();
    const fulfill = (json) => route.fulfill({ json });
    if (path === '/api/me') return fulfill(me);
    if (path === '/api/notifications') return fulfill({ notifications: [], unread: 0 });
    if (path === '/api/billing')
      return fulfill({
        plans: [{ id: 'pro', name: 'Pro', price: 59, annualPriceCents: null }],
        requests: [],
        periods: [],
        current: null,
        production: {
          beta: false,
          commercial: true,
          paymentsEnabled: false,
          pilot: {
            starts_at: '2026-12-07T12:00:00Z',
            ends_at: '2026-12-22T12:00:00Z',
            active: 1,
            effective: true,
            trial_plan_id: 'pro',
          },
        },
      });
    if (path === '/api/production/status')
      return fulfill({
        beta: false,
        commercial: true,
        verification: false,
        publicRegistrationEnabled: false,
        paymentsEnabled: false,
      });
    if (path === '/api/admin/overview')
      return fulfill({
        counts: { tenants: 2, users: 2, shipments: 0, agencies: 0 },
        tenants: [],
        plans: [],
      });
    if (path === '/api/admin/carriers') return fulfill({ carriers: [] });
    if (path === '/api/admin/billing/requests') return fulfill({ requests: [] });
    if (path === '/api/admin/production/pilots')
      return fulfill({ pilots: [pilot], paymentsEnabled: false });
    if (path === '/api/admin/production/onboarding') {
      if (request.method() === 'POST') {
        const payload = request.postDataJSON();
        calls.push({ action: 'authorize', payload });
        authorizations.push({
          id: 'synthetic-authorization',
          email: payload.email,
          expiresAt: '2026-12-14T12:00:00Z',
          revokedAt: null,
          version: 1,
        });
        return fulfill({
          id: 'synthetic-authorization',
          version: 1,
          registrationPath: '/registro',
          emailSent: false,
          accountCreated: false,
        });
      }
      return fulfill({ authorizations });
    }
    if (path === '/api/admin/production/onboarding/synthetic-authorization/revoke') {
      calls.push({ action: 'revoke', payload: request.postDataJSON() });
      authorizations[0].revokedAt = '2026-12-07T12:01:00Z';
      authorizations[0].version++;
      return fulfill({ revoked: true, existingAccountsChanged: false });
    }
    if (path === '/api/admin/production/pilots/synthetic-client/grant') {
      calls.push({ action: 'grant', payload: request.postDataJSON() });
      Object.assign(pilot, {
        plan: 'pro',
        trialPlan: 'pro',
        startsAt: '2026-12-07T12:00:00Z',
        endsAt: '2026-12-22T12:00:00Z',
        active: 1,
      });
      return fulfill({ updated: true, free: true, paymentsProcessed: false });
    }
    if (path === '/api/admin/production/pilots/synthetic-client/finish') {
      calls.push({ action: 'finish', payload: request.postDataJSON() });
      Object.assign(pilot, { plan: 'gratis', active: 0 });
      return fulfill({ updated: true, free: true, paymentsProcessed: false });
    }
    unexpected.push(request.method() + ' ' + path);
    return route.fulfill({ status: 404, json: { error: 'Unexpected synthetic route' } });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base.origin + '/app/admin', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page
    .getByLabel('Correo del administrador del nuevo negocio', { exact: true })
    .fill('client@example.test');
  await page
    .getByLabel('Motivo de autorización', { exact: true })
    .fill('Cliente ficticio autorizado para las pruebas');
  await page.getByRole('button', { name: 'Autorizar registro privado', exact: true }).click();
  await expect(page.getByText('Correo autorizado.', { exact: false })).toBeVisible();
  await expect(
    page.getByLabel('Enlace para compartir con el cliente', { exact: true }),
  ).toHaveValue(base.origin + '/registro');
  assert.deepEqual(calls[0], {
    action: 'authorize',
    payload: {
      email: 'client@example.test',
      days: 7,
      reason: 'Cliente ficticio autorizado para las pruebas',
    },
  });
  await page
    .getByRole('button', { name: 'Revocar autorización de client@example.test', exact: true })
    .click();
  await page
    .getByLabel('Motivo de revocación: client@example.test', { exact: true })
    .fill('Cancelación de autorización ficticia');
  await page.getByRole('button', { name: 'Confirmar revocación', exact: true }).click();
  await expect(
    page.getByText('Autorización de registro revocada.', { exact: false }),
  ).toBeVisible();
  assert.equal(calls[1].payload.version, 1);
  await page
    .getByRole('button', { name: 'Gestionar piloto de Negocio piloto ficticio', exact: true })
    .click();
  await page
    .getByLabel('Motivo del cambio', { exact: true })
    .fill('Piloto Pro ficticio sin cobros reales');
  await page.getByRole('button', { name: 'Guardar cambio de piloto', exact: true }).click();
  await expect(
    page.getByText('Piloto gratuito habilitado o renovado.', { exact: true }),
  ).toBeVisible();
  assert.deepEqual(calls[2], {
    action: 'grant',
    payload: { reason: 'Piloto Pro ficticio sin cobros reales', days: 15 },
  });
  await page
    .getByRole('button', { name: 'Gestionar piloto de Negocio piloto ficticio', exact: true })
    .click();
  await page.getByLabel('Acción', { exact: true }).selectOption('finish');
  await page
    .getByLabel('Motivo del cambio', { exact: true })
    .fill('Finalización controlada de prueba ficticia');
  await page.getByRole('button', { name: 'Guardar cambio de piloto', exact: true }).click();
  await expect(
    page.getByText('Prueba finalizada. El negocio vuelve a Gratis y conserva sus registros.', {
      exact: true,
    }),
  ).toBeVisible();
  assert.deepEqual(calls[3], {
    action: 'finish',
    payload: { reason: 'Finalización controlada de prueba ficticia' },
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(external, []);
  mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
  await page.screenshot({
    path: new URL('../test-results/onboarding-admin-390.png', import.meta.url).pathname.replace(
      /^\/([A-Za-z]:)/,
      '$1',
    ),
    fullPage: true,
  });
  me.subscription.plan = 'pro';
  me.subscription.name = 'Pro';
  await page.goto(base.origin + '/app/pagos-manuales');
  await expect(page.getByText('Piloto Pro gratuito.', { exact: true })).toBeVisible();
  await expect(page.getByText(/Desde.*hasta/).first()).toContainText('22');
  await expect(page.getByRole('button', { name: 'Anual', exact: true })).toHaveCount(0);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  writeFileSync(
    new URL('../test-results/browser-onboarding.json', import.meta.url),
    JSON.stringify(
      {
        localSyntheticOnly: true,
        passed: true,
        cases: ['authorize', 'revoke-cas', 'grant-pro15', 'finish-to-free'],
        externalCalls: 0,
        realEmailsSent: 0,
        overflow: false,
      },
      null,
      2,
    ),
  );
  console.log('Onboarding and Pro pilot UI: passed (synthetic only, no external calls).');
} finally {
  await browser.close();
}
