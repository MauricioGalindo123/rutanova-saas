import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { PUBLIC_PLANS } from '../server/public-landing.ts';
import { APPROVED_LEGAL_VERSION, APPROVED_LEGAL_DOCUMENTS } from '../shared/approved-legal.ts';

// Isolated UI rehearsal. Every API request is mocked; no auth, mail or remote service is used.
const base = 'http://127.0.0.1:5191';
const output = new URL('../test-results/production-beta/', import.meta.url);
const root = new URL('../', import.meta.url);
const started = Date.now();
const startsAt = new Date(started - 86400000).toISOString();
const endsAt = new Date(started + 14 * 86400000).toISOString();
const requests = [];
const unexpected = [];
const pageErrors = [];
const screenshots = [];
const session = {
  user: {
    id: 'synthetic-owner',
    name: 'Operador sintético',
    email: 'owner@example.test',
    role: 'superadmin',
  },
  tenant: {
    id: 'synthetic-business',
    name: 'Negocio sintético',
    slug: 'synthetic-business',
    phone: '999222333',
    retentionDays: 90,
    enabledCarriers: ['shalom', 'marvisur'],
    fulfillment: {},
  },
  membership: { role: 'admin', permissions: [] },
  subscription: {
    plan: 'empresa',
    name: 'Empresa',
    features: [],
    maxUsers: 10,
    active: true,
    monthlyLimit: 3000,
    used: 3,
    price: 79,
  },
};
const baseBilling = {
  plans: [
    { id: 'pro', name: 'Pro', price: 45, annualPriceCents: 46500 },
    { id: 'empresa', name: 'Empresa', price: 79, annualPriceCents: 79000 },
  ],
  requests: [],
  periods: [],
  current: null,
  notice: null,
};
const pending = {
  id: 'synthetic-request',
  tenant_id: session.tenant.id,
  tenant_name: session.tenant.name,
  plan_id: 'pro',
  plan_name: 'Pro',
  amount_cents: 4500,
  months: 1,
  status: 'requested',
  payment_method: null,
  payment_reference: null,
  reported_amount_cents: null,
  review_note: null,
  created_at: startsAt,
};
const legal = {
  production: true,
  configured: true,
  legalVersion: APPROVED_LEGAL_VERSION,
  consentVersion: APPROVED_LEGAL_VERSION,
  emailProvider: 'resend',
  operator: {
    name: 'Operador sintético de prueba',
    address: 'Dirección sintética 123',
    contactEmail: 'rutanovasaas@gmail.com',
  },
  retention: { mode: 'dry-run' },
  pendingFields: [],
};
const report = [];
let browser;
let vite;
let serverLog = '';

async function startLocalServer() {
  // Refuse an existing process rather than accidentally testing another local environment.
  const occupied = await fetch(base)
    .then(() => true)
    .catch(() => false);
  assert.equal(occupied, false, 'El puerto 5191 debe estar libre para esta instancia aislada.');
  vite = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5191', '--strictPort'],
    {
      cwd: root,
      env: { ...process.env, VITE_PRODUCTION_APP: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  vite.stdout.on('data', (chunk) => {
    serverLog += chunk.toString();
  });
  vite.stderr.on('data', (chunk) => {
    serverLog += chunk.toString();
  });
  for (let attempt = 0; attempt < 120; attempt++) {
    if (vite.exitCode !== null) throw new Error('Vite terminó: ' + serverLog);
    if (
      await fetch(base)
        .then((response) => response.ok)
        .catch(() => false)
    )
      return;
    await pause(250);
  }
  throw new Error('No inició Vite aislado en 5191: ' + serverLog);
}

async function fixture(options = {}) {
  const context = await browser.newContext({
    viewport: options.mobile ? { width: 360, height: 800 } : { width: 1440, height: 1000 },
    serviceWorkers: 'block',
  });
  const beta = options.beta !== false;
  let billingPending = options.pending ? structuredClone(pending) : null;
  let adminAnnual = options.adminAnnual
    ? {
        ...pending,
        billing_cycle: 'annual',
        duration_months: 12,
        amount_cents: 46500,
        status: 'payment_reported',
        payment_method: 'yape',
        payment_reference: 'SINTETICO-ANUAL',
        reported_amount_cents: 46500,
      }
    : null;
  let pilot = {
    tenantId: session.tenant.id,
    tenantName: session.tenant.name,
    startsAt,
    endsAt,
    active: 1,
    reason: 'Piloto sintético autorizado para comprobar la interfaz.',
  };
  const me = structuredClone(session);
  if (options.role) me.user.role = options.role;
  context.on('page', (page) => page.on('pageerror', (error) => pageErrors.push(error.message)));
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const method = request.method();
    const record = { method, path: url.pathname, beta, body: request.postDataJSON() };
    requests.push(record);
    const send = (data, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname === '/api/me' && method === 'GET') return send(me);
    if (url.pathname === '/api/plans' && method === 'GET') return send({ plans: PUBLIC_PLANS });
    if (url.pathname === '/api/production/status' && method === 'GET')
      return send(
        beta
          ? {
              beta: true,
              paymentsEnabled: false,
              supportEmail: 'rutanovasaas@gmail.com',
              pilotDays: 14,
            }
          : { beta: false },
      );
    if (url.pathname === '/api/billing' && method === 'GET') {
      if (options.billingFailure) return send({ error: 'Error sintético de carga' }, 503);
      return send({
        ...baseBilling,
        requests: billingPending ? [billingPending] : [],
        ...(beta
          ? {
              production: {
                beta: true,
                paymentsEnabled: false,
                supportEmail: 'rutanovasaas@gmail.com',
                pilot: options.noPilot
                  ? null
                  : {
                      starts_at: startsAt,
                      ends_at: endsAt,
                      active: options.suspended ? 0 : 1,
                      effective: !options.suspended,
                    },
              },
            }
          : {}),
      });
    }
    if (url.pathname === '/api/billing/requests' && method === 'POST' && !beta) {
      assert.deepEqual(record.body, { planId: 'pro', billingCycle: 'annual' });
      assert.ok(request.headers()['idempotency-key']);
      billingPending = {
        ...pending,
        amount_cents: 46500,
        billing_cycle: 'annual',
        duration_months: 12,
      };
      return send(billingPending);
    }
    if (
      url.pathname === '/api/billing/requests/' + pending.id + '/payment' &&
      method === 'POST' &&
      !beta
    ) {
      assert.equal(record.body.amountCents, 46500);
      assert.equal(record.body.method, 'yape');
      billingPending = { ...billingPending, status: 'payment_reported' };
      return send({ reported: true, activated: false });
    }
    if (url.pathname === '/api/admin/production/pilots' && method === 'GET')
      return send({ pilots: [pilot], paymentsEnabled: false });
    if (
      url.pathname === '/api/admin/production/pilots/' + session.tenant.id + '/renew' &&
      method === 'POST'
    ) {
      assert.ok(
        Number.isInteger(record.body.days) && record.body.days >= 1 && record.body.days <= 90,
      );
      assert.ok(record.body.reason.length >= 10 && record.body.reason.length <= 300);
      pilot = {
        ...pilot,
        active: 1,
        reason: record.body.reason,
        endsAt: new Date(started + record.body.days * 86400000).toISOString(),
      };
      return send({ ok: true });
    }
    if (
      url.pathname === '/api/admin/production/pilots/' + session.tenant.id + '/suspend' &&
      method === 'POST'
    ) {
      assert.equal(record.body.days, undefined);
      assert.ok(record.body.reason.length >= 10);
      pilot = { ...pilot, active: 0, reason: record.body.reason };
      return send({ ok: true });
    }
    if (url.pathname === '/api/admin/overview' && method === 'GET')
      return send({
        counts: { tenants: 0, users: 0, shipments: 0, agencies: 0 },
        tenants: [],
        plans: [],
      });
    if (url.pathname === '/api/admin/carriers' && method === 'GET') return send({ carriers: [] });
    if (url.pathname === '/api/admin/billing/requests' && method === 'GET')
      return send({ requests: adminAnnual ? [adminAnnual] : [] });
    if (
      url.pathname === '/api/admin/billing/requests/' + pending.id + '/review' &&
      method === 'POST' &&
      !beta
    ) {
      assert.deepEqual(record.body, {
        decision: 'approve',
        note: 'Ingreso sintético verificado externamente',
        confirmedExternally: true,
      });
      adminAnnual = { ...adminAnnual, status: 'approved', review_note: record.body.note };
      return send({ reviewed: true, activated: true });
    }
    if (url.pathname === '/api/legal/documents' && method === 'GET') {
      if (
        options.legalFailure ||
        options.legal?.configured === false ||
        options.legal?.production === false
      )
        return send({ error: 'Información legal no disponible' }, 503);
      return send({
        version: APPROVED_LEGAL_VERSION,
        effectiveAt: '2026-11-20T17:00:00.000Z',
        digest: 'a'.repeat(64),
        documents: APPROVED_LEGAL_DOCUMENTS.map((document) => ({
          ...document,
          sha256: 'b'.repeat(64),
        })),
        operator: {
          name: legal.operator.name,
          address: legal.operator.address,
          email: legal.operator.contactEmail,
          ruc: '',
        },
      });
    }
    if (url.pathname === '/api/legal/config' && method === 'GET') {
      if (options.legalFailure) return send({ error: 'Error sintético legal' }, 503);
      if (options.legalDelay) await pause(700);
      return send({ ...legal, ...(options.legal || {}) });
    }
    if (url.pathname === '/api/public/synthetic-business/privacy-config' && method === 'GET')
      return send({
        tenant: { name: 'Negocio sintético' },
        requestChannel: 'manual_review',
        subscriptionRequired: false,
      });
    if (url.pathname === '/api/public/synthetic-business' && method === 'GET')
      return send({ tenant: { name: session.tenant.name } });
    unexpected.push(record);
    return send({ error: 'La prueba no permite este endpoint.' }, 500);
  });
  return { context, page: await context.newPage() };
}

async function screenshot(page, name) {
  const destination = new URL(name + '.png', output);
  await page.screenshot({
    path: destination.pathname.replace(/^\/(\w:)/, '$1'),
    fullPage: true,
    animations: 'disabled',
  });
  screenshots.push(name + '.png');
}

async function owner(options = {}) {
  const { context, page } = await fixture(options);
  try {
    await page.goto(base + '/app/pagos-manuales');
    await expect(page.getByRole('heading', { name: 'Piloto gratuito', exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Solicitar plan|Reportar pago|Aprobar pago/ }),
    ).toHaveCount(0);
    await expect(page.getByText(/Confirma con RutaNova los datos de cobro/)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Consultar por WhatsApp' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\/51924868826\?text=/,
    );
    await expect(
      page.getByRole('link', { name: 'rutanovasaas@gmail.com', exact: true }),
    ).toHaveAttribute('href', 'mailto:rutanovasaas@gmail.com');
    if (options.suspended)
      await expect(page.getByText('Suspendido', { exact: true })).toBeVisible();
    else await expect(page.getByText('Vigente', { exact: true })).toBeVisible();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
      'Piloto sin desbordamiento horizontal',
    );
    await screenshot(
      page,
      options.mobile ? 'owner-mobile-360' : options.suspended ? 'owner-suspended' : 'owner-desktop',
    );
  } finally {
    await context.close();
  }
}

try {
  await mkdir(output, { recursive: true });
  await startLocalServer();
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  await owner();
  await owner({ mobile: true });
  await owner({ suspended: true });
  report.push(
    'Owner beta: vigencia, suspensión, soporte manual, escritorio y 360px; sin controles de pagos.',
  );

  {
    const { context, page } = await fixture({ billingFailure: true });
    await page.goto(base + '/app/pagos-manuales');
    await expect(page.getByText('Error sintético de carga')).toBeVisible();
    await expect(page.getByRole('button', { name: /Solicitar plan|Reportar pago/ })).toHaveCount(0);
    await expect(page.getByText(/Confirma con RutaNova los datos de cobro/)).toHaveCount(0);
    await context.close();
    report.push('Error de carga: no muestra instrucciones ni acciones de pago.');
  }
  {
    const { context, page } = await fixture({ mobile: true });
    await page.goto(base + '/app/admin');
    await expect(page.getByRole('heading', { name: 'Pilotos gratuitos' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Planes y pagos manuales' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Gestionar piloto de Negocio sintético' }).click();
    await page.getByLabel('Vigencia del piloto (días)', { exact: true }).fill('21');
    await page
      .getByLabel('Motivo del cambio', { exact: true })
      .fill('Renovación sintética autorizada para comprobar la interfaz.');
    await page.getByRole('button', { name: 'Guardar cambio de piloto' }).click();
    await expect(page.getByText('Piloto gratuito habilitado o renovado.')).toBeVisible();
    assert.deepEqual(requests.find((r) => r.path.endsWith('/renew')).body, {
      reason: 'Renovación sintética autorizada para comprobar la interfaz.',
      days: 21,
    });
    await page.getByRole('button', { name: 'Gestionar piloto de Negocio sintético' }).click();
    await page.getByLabel('Acción', { exact: true }).selectOption('suspend');
    await page
      .getByLabel('Motivo del cambio', { exact: true })
      .fill('Suspensión sintética sin eliminar registros ni pagos.');
    await screenshot(page, 'admin-mobile-pilot');
    await page.getByRole('button', { name: 'Guardar cambio de piloto' }).click();
    await expect(
      page.getByText('Piloto suspendido. Los registros del negocio se conservan.'),
    ).toBeVisible();
    assert.equal(
      requests.some((r) => r.beta && r.path.includes('/billing/requests')),
      false,
    );
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
      'Pilotos admin sin desbordamiento horizontal',
    );
    await context.close();
    report.push(
      'Superadmin beta: listado camelCase, renovación y suspensión sintéticas; no consulta pagos.',
    );
  }
  {
    const { context, page } = await fixture({ role: 'user' });
    await page.goto(base + '/app/admin');
    await expect(page.getByText('Acceso exclusivo del superadministrador.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pilotos gratuitos' })).toHaveCount(0);
    await context.close();
    report.push('Usuario sin rol superadmin no accede al panel de pilotos.');
  }
  for (const hasPending of [false, true]) {
    const { context, page } = await fixture({ beta: false, pending: hasPending });
    await page.goto(base + '/app/pagos-manuales');
    await expect(
      page.getByRole('button', {
        name: hasPending ? 'Reportar pago para revisión' : 'Solicitar plan o renovación',
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText('Beta gratuita de RutaNova.', { exact: true })).toHaveCount(0);
    await context.close();
  }
  report.push('Regresión no beta: solicitud de plan y reporte manual existentes conservados.');
  for (const mobile of [false, true]) {
    const { context, page } = await fixture({ beta: false, mobile });
    await page.goto(base + '/app/pagos-manuales');
    await page.getByRole('button', { name: 'Anual', exact: true }).click();
    await expect(page.getByText(/Total de la solicitud:/)).toContainText('465');
    await expect(page.getByText(/Total de la solicitud:/)).toContainText('75');
    await page.getByRole('button', { name: 'Solicitar plan o renovación', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Pro.*465.*Anual/ })).toBeVisible();
    await expect(page.getByLabel('Importe reportado (S/)', { exact: true })).toHaveValue('465.00');
    await page.getByLabel('Número de operación', { exact: true }).fill('SINTETICO-YAPE-ANUAL');
    await page.getByRole('button', { name: 'Reportar pago para revisión', exact: true }).click();
    await expect(page.getByText('Pago en revisión', { exact: true })).toBeVisible();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await screenshot(
      page,
      mobile ? 'commercial-annual-owner-mobile' : 'commercial-annual-owner-desktop',
    );
    await context.close();
  }
  {
    const { context, page } = await fixture({ beta: false, adminAnnual: true, mobile: true });
    await page.goto(base + '/app/admin');
    await page.getByRole('button', { name: 'Revisar solicitud', exact: true }).click();
    await page.getByLabel('Decisión', { exact: true }).selectOption('approve');
    await expect(page.getByText(/El servidor calculará doce meses calendario/)).toBeVisible();
    await expect(page.locator('[name=startsAt]')).toHaveCount(0);
    await expect(page.locator('[name=endsAt]')).toHaveCount(0);
    await page
      .getByLabel('Motivo o nota visible para el negocio', { exact: true })
      .fill('Ingreso sintético verificado externamente');
    await page.getByRole('checkbox', { name: /Verifiqué el ingreso real/ }).check();
    await page.getByRole('button', { name: 'Confirmar revisión manual', exact: true }).click();
    await expect(page.getByText('Revisión guardada y auditada.', { exact: true })).toBeVisible();
    await screenshot(page, 'commercial-annual-admin-mobile');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await context.close();
  }
  {
    const { context, page } = await fixture({ beta: false, mobile: true });
    await page.goto(base + '/');
    await page.getByRole('button', { name: 'Anual', exact: true }).click();
    const pro = page
      .locator('.plan')
      .filter({ has: page.getByRole('heading', { name: 'Pro', exact: true }) });
    const empresa = page
      .locator('.plan')
      .filter({ has: page.getByRole('heading', { name: 'Empresa', exact: true }) });
    await expect(pro.locator('.plan-price')).toContainText('465');
    await expect(pro.getByText(/Ahorra S\/ 75/)).toBeVisible();
    await expect(empresa.locator('.plan-price')).toContainText('790');
    await expect(empresa.getByText(/Ahorra S\/ 158/)).toBeVisible();
    await expect(page.getByText(/2 meses gratis/i)).toHaveCount(0);
    await screenshot(page, 'commercial-annual-landing-mobile');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await context.close();
  }
  report.push(
    'Comercial sintético: precio anual/ahorros, solicitud y reporte sin activación; revisión superadmin con vigencia calculada por servidor; landing y móvil360px.',
  );
  {
    const { context, page } = await fixture({ beta: false });
    await page.goto(base + '/app/admin');
    await expect(page.getByRole('heading', { name: 'Planes y pagos manuales' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pilotos gratuitos' })).toHaveCount(0);
    await context.close();
  }
  for (const failed of [false, true]) {
    const { context, page } = await fixture({
      legal: { configured: false, operator: {}, legalVersion: 'draft', consentVersion: 'draft' },
      legalFailure: failed,
      legalDelay: true,
    });
    await page.goto(base + '/legal/privacidad');
    await expect(
      page.getByText(/Documento pendiente de revisión legal|INFORMACIÓN LEGAL · MVP/),
    ).toHaveCount(0);
    await expect(
      page.getByText(
        failed
          ? /No se pudo cargar la información legal aprobada/
          : /No se pudieron cargar los documentos legales/,
      ),
    ).toBeVisible();
    await expect(
      page.getByText(/Documento pendiente de revisión legal|INFORMACIÓN LEGAL · MVP/),
    ).toHaveCount(0);
    await context.close();
  }
  for (const document of ['privacidad', 'terminos', 'tratamiento']) {
    const { context, page } = await fixture({ mobile: document === 'privacidad' });
    await page.goto(base + '/legal/' + document);
    await expect(page.getByText('RUTANOVA · INFORMACIÓN LEGAL')).toBeVisible();
    await expect(page.getByText('Operador sintético de prueba')).toBeVisible();
    await expect(page.getByText('Versión: ' + APPROVED_LEGAL_VERSION)).toBeVisible();
    await expect(
      page.getByText(/Documento pendiente de revisión legal|INFORMACIÓN LEGAL · MVP|BORRADOR/),
    ).toHaveCount(0);
    if (document === 'privacidad') {
      await expect(page.locator('article')).toContainText('Turnstile');
      await expect(
        page.getByText(/^Brevo se utiliza para correos de activación y recuperación:/),
      ).toBeVisible();
      await screenshot(page, 'legal-production-mobile');
    }
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
      false,
    );
    await context.close();
  }
  {
    const { context, page } = await fixture({ legal: { production: false } });
    await page.goto(base + '/legal/privacidad');
    await expect(page.getByText(/No se pudieron cargar los documentos legales/)).toBeVisible();
    await expect(
      page.getByText(/Documento pendiente de revisión legal|INFORMACIÓN LEGAL · MVP/),
    ).toHaveCount(0);
    await context.close();
  }
  {
    const { context, page } = await fixture({ legal: { configured: false } });
    await page.goto(base + '/form/synthetic-business/privacidad');
    await expect(
      page.getByText(/El aviso y el canal de atención todavía no están disponibles/),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Registrar solicitud' })).toHaveCount(0);
    await context.close();
  }
  report.push(
    'Legal producción: sin borradores en carga/error/no aprobado; tres avisos aprobados sintéticos y privacidad bloqueada sin configuración.',
  );
  assert.deepEqual(unexpected, [], 'Ninguna llamada API fuera de los mocks autorizados.');
  assert.deepEqual(pageErrors, [], 'Sin errores JavaScript del navegador.');
  await writeFile(
    new URL('RESULTS.json', output),
    JSON.stringify(
      {
        syntheticOnly: true,
        externalRequestsAborted: true,
        apiRequestsMocked: requests.length,
        checks: report,
        screenshots,
        failures: [],
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    JSON.stringify({ ok: true, syntheticOnly: true, checks: report, screenshots }, null, 2),
  );
} finally {
  await browser?.close();
  vite?.kill('SIGTERM');
}
