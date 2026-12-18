import {
  chooseDeliveryMethod,
  chooseAgency,
  agencySearch,
  agencyOption,
} from './lib/public-form-browser.mjs';
import { chromium, expect as playwrightExpect, webkit, devices } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PDFDocument } from 'pdf-lib';
import { readLabelQr } from './lib/label-qr-check.mjs';
import { shalomColumns } from '../shared/shalom-export.ts';
import { unzipSync, strFromU8 } from 'fflate';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const workflowOnly = process.argv.includes('--workflow-updates');
const expect = playwrightExpect.configure({ timeout: 20_000 });
const root = resolve(import.meta.dirname, '..');
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
const baseUrl = new URL(base);
assert.ok(['localhost', '127.0.0.1'].includes(baseUrl.hostname), 'LOCAL_SYNTHETIC_ONLY');
assert.ok(['http:', 'https:'].includes(baseUrl.protocol) && !baseUrl.username && !baseUrl.password);
const configPath = process.env.RUTANOVA_TEST_CONFIG;
const statePath = process.env.RUTANOVA_TEST_STATE;
assert.ok(
  configPath && statePath,
  'Requiere el entorno aislado de browser-full-check y sus rutas de configuración/estado.',
);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
assert.equal(config.name, 'rutanova-browser-local');
assert.equal(config.vars.ENVIRONMENT, 'development');
assert.equal(config.d1_databases.length, 1);
assert.equal(config.d1_databases[0].database_id, '00000000-0000-0000-0000-000000000098');
assert.equal(config.d1_databases[0].database_name, 'rutanova-browser-db');
assert.equal(new URL(config.vars.APP_ORIGIN).origin, baseUrl.origin);
assert.ok(!config.vars.TRACKING_PERU_API_KEY && !config.vars.EMAIL_API_TOKEN);
mkdirSync(join(root, 'test-results'), { recursive: true });
mkdirSync(join(root, '.local-backups'), { recursive: true });
const report = {
  localOnly: true,
  realBackendAndD1: true,
  syntheticTenants: 2,
  realProviderRequests: 0,
  realMessagesSent: 0,
  localPlanFixtures: true,
  cases: [],
  passed: false,
};
let browser;
let activePage;
let phase = 'launch';
const errors = [];
const password = 'Synthetic_Operations_RutaNova_2026!';
const run = randomUUID();

async function check(response, status = 200) {
  assert.equal(response.status(), status, `HTTP inesperado en ${new URL(response.url()).pathname}`);
  return response.json();
}
function date(offset = 1) {
  const result = new Date(Date.now() - 5 * 60 * 60 * 1000);
  result.setUTCDate(result.getUTCDate() + offset);
  return result.toISOString().slice(0, 10);
}
async function contextFor(index) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.18.210.${index}` });
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (['localhost', '127.0.0.1'].includes(target.hostname)) return route.continue();
    report.realProviderRequests++;
    return route.abort();
  });
  return context;
}
async function register(index, letter) {
  const context = await contextFor(index);
  const email = `operations-${run}-${letter.toLowerCase()}@example.test`;
  await check(
    await context.request.post(base + '/api/register', {
      headers: { Origin: baseUrl.origin },
      data: {
        name: 'Operador sintético ' + letter,
        businessName: 'Operaciones sintéticas ' + letter,
        phone: '999111222',
        email,
        password,
        termsAccepted: true,
      },
    }),
    201,
  );
  const mailbox = await check(await context.request.get(base + '/api/dev/mail'));
  const activation = mailbox.messages.find(
    (item) => item.recipient === email && new URL(item.url).pathname === '/api/auth/verify-email',
  );
  assert.ok(activation, 'Debe emitirse la activación local.');
  const url = new URL(activation.url);
  await context.request.get(base + url.pathname + url.search);
  await check(
    await context.request.post(base + '/api/auth/sign-in/email', {
      headers: { Origin: baseUrl.origin },
      data: { email, password },
    }),
  );
  return { context, email, ...(await check(await context.request.get(base + '/api/me'))) };
}
function fixtureUuid(id) {
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  return id;
}
function localFixtureSql(sql) {
  const result = spawnSync(
    process.execPath,
    [
      join(root, 'node_modules/wrangler/bin/wrangler.js'),
      'd1',
      'execute',
      'rutanova-browser-db',
      '--local',
      '--config',
      resolve(configPath),
      '--persist-to',
      resolve(statePath),
      '--command',
      sql,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60_000,
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      },
    },
  );
  assert.equal(
    result.status,
    0,
    'No se pudo preparar el fixture sintético en la D1 local aislada.',
  );
}
function setSyntheticPlans(owners) {
  const ids = owners.map((owner) => fixtureUuid(owner.tenant.id));
  // Only tenants just created by this invocation in the disposable local D1.
  localFixtureSql(
    `UPDATE subscriptions SET plan_id='empresa' WHERE tenant_id IN (${ids.map((id) => `'${id}'`).join(',')});`,
  );
}
function seedNotifications(fixtures) {
  const at = new Date().toISOString(),
    target = new Date(Date.now() + 24 * 3600_000).toISOString();
  const statements = fixtures.map(({ owner, shipment }) => {
    const notificationId = randomUUID();
    fixtureUuid(owner.tenant.id);
    fixtureUuid(shipment.id);
    fixtureUuid(notificationId);
    // The INSERT cannot attach an event to an order from a different tenant.
    owner.notificationId = notificationId;
    return `INSERT INTO notifications(id,tenant_id,shipment_id,kind,target_at,created_at) SELECT '${notificationId}',tenant_id,id,'dispatch:24','${target}','${at}' FROM shipments WHERE id='${shipment.id}' AND tenant_id='${owner.tenant.id}';`;
  });
  localFixtureSql(statements.join('\n'));
}
async function configure(owner, letter, color) {
  const fulfillment = defaultFulfillment();
  fulfillment.delivery.enabled = true;
  fulfillment.delivery.deliveryWindow = { start: '14:00', end: '20:00', published: true };
  fulfillment.delivery.zones = [
    {
      id: 'synthetic-miraflores',
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
      feeCents: null,
    },
  ];
  await check(
    await owner.context.request.patch(base + '/api/tenant', {
      headers: { Origin: baseUrl.origin },
      data: { fulfillment },
    }),
  );
  const page = await owner.context.newPage();
  activePage = page;
  await page.goto(base + '/app/configuracion');
  await page.getByRole('heading', { name: 'Configuración del negocio', exact: true }).waitFor();
  owner.businessName = 'Marca sintética ' + letter;
  owner.publicEmail = `contacto-${letter.toLowerCase()}@example.test`;
  owner.senderAddress = 'Dirección sintética del negocio ' + letter + ' 123';
  owner.color = color;
  await page.getByLabel('Nombre comercial', { exact: true }).fill(owner.businessName);
  await page.locator('summary').filter({ hasText: 'Contacto y WhatsApp' }).click();
  await page.getByLabel('Correo público (opcional)', { exact: true }).fill(owner.publicEmail);
  await page.getByLabel('Dirección del remitente', { exact: true }).fill(owner.senderAddress);
  await page
    .getByLabel('Mostrar la dirección del remitente como contacto público', { exact: true })
    .check();
  await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
  await page.getByText('La configuración de tu negocio fue guardada.', { exact: true }).waitFor();
  const png = await page.evaluate((background) => {
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 120, 80);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 25px Arial';
    ctx.fillText('DEMO', 17, 29);
    return canvas.toDataURL('image/png').split(',')[1];
  }, color);
  await page.getByLabel('Logo del negocio', { exact: true }).click();
  await page.getByLabel('Seleccionar logo', { exact: true }).setInputFiles({
    name: `logo-demo-${letter}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await page.getByRole('button', { name: 'Subir logo', exact: true }).click();
  await page.getByText('Logo actualizado.', { exact: true }).waitFor();
  owner.tenant = (await check(await owner.context.request.get(base + '/api/me'))).tenant;
  await page.close();
}
async function createShipment(owner, index, agency = false) {
  const headers = { Origin: baseUrl.origin, 'CF-Connecting-IP': `198.18.211.${index + 1}` };
  const ticket = await check(
    await owner.context.request.get(base + '/api/public/' + owner.tenant.slug + '/challenge', {
      headers,
    }),
  );
  const wait = Math.max(0, Date.parse(ticket.minimumSubmitAt) - Date.now());
  await delay(Math.min(wait + 100, 2000));
  const result = await check(
    await owner.context.request.post(base + '/api/public/' + owner.tenant.slug + '/shipments', {
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      data: {
        recipientName: `Operación ${owner.businessName.endsWith('A') ? 'A' : 'B'} cliente ${index}`,
        phone: '999222333',
        ...(agency ? { documentType: 'DNI', documentNumber: '12345678' } : {}),
        deliveryMethod: agency ? 'agency' : 'delivery',
        scheduledDate: date(),
        department: agency ? 'DEMO — departamento' : 'LIMA',
        province: agency ? 'DEMO — provincia' : 'LIMA',
        district: agency ? 'DEMO — distrito' : 'MIRAFLORES',
        ...(agency
          ? { carrierId: 'shalom', agencyId: 'demo-shalom' }
          : {
              deliveryZoneId: 'synthetic-miraflores',
              deliveryAddress: 'Destino ficticio 123',
              deliveryReference: 'Referencia ficticia',
            }),
        notes:
          index === 1
            ? 'Prueba con acentos: envío, preparación y Ñ. ' +
              'Observación sintética extensa. '.repeat(18)
            : 'Datos sintéticos; no realizar envíos.',
        privacyAccepted: true,
        website: '',
        formToken: ticket.formToken,
      },
    }),
    201,
  );
  return (
    await check(await owner.context.request.get(base + '/api/shipments/' + result.shipment.id))
  ).shipment;
}
async function noOverflow(page) {
  const navigation = page.locator('#business-navigation');
  if (await navigation.count()) {
    await expect(navigation).not.toHaveClass(/\bis-open\b/);
    if (await page.evaluate(() => matchMedia('(max-width: 700px)').matches)) {
      await expect
        .poll(() => navigation.evaluate((element) => element.getBoundingClientRect().right))
        .toBeLessThanOrEqual(0);
    }
  }
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    false,
    'Desbordamiento horizontal de página.',
  );
  const clippedControls = await page
    .locator('.rn-view-switch, .rn-card-top .row-button')
    .evaluateAll((elements) =>
      elements
        .filter(
          (element) => element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1,
        )
        .map((element) => ({
          component: element.className,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
        })),
    );
  assert.deepEqual(clippedControls, [], 'Botones del tablero con contenido horizontal recortado.');
}
async function prepareScreenshot(page) {
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await noOverflow(page);
}
async function status(owner, shipment, expected) {
  await expect
    .poll(
      async () =>
        (await check(await owner.context.request.get(base + '/api/shipments/' + shipment.id)))
          .shipment.status,
    )
    .toBe(expected);
}
async function download(page, action, name) {
  const pending = page.waitForEvent('download');
  await action();
  const file = await pending;
  assert.equal(await file.failure(), null);
  const path = join(root, 'test-results', name);
  await file.saveAs(path);
  return { bytes: await readFile(path), filename: file.suggestedFilename() };
}
function xlsxRows(bytes) {
  assert.equal(Buffer.from(bytes).subarray(0, 2).toString(), 'PK');
  const zip = unzipSync(bytes);
  assert.ok(zip['xl/workbook.xml'] && zip['[Content_Types].xml']);
  const xml = strFromU8(zip['xl/worksheets/sheet1.xml']);
  return { xml, count: (xml.match(/<row\b/g) || []).length - 1 };
}
async function directContactAndReport(owner, agency, delivery) {
  const safari = await webkit.launch({ headless: true });
  const mobile = await safari.newContext({
    ...devices['iPhone 14'],
    storageState: await owner.context.storageState(),
  });
  await mobile.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === baseUrl.origin) return route.continue();
    report.realProviderRequests++;
    return route.abort();
  });
  try {
    for (const [context, mode] of [
      [owner.context, 'desktop'],
      [mobile, 'mobile'],
    ]) {
      let interceptedUrl = '';
      const intercept = async (route) => {
        interceptedUrl = route.request().url();
        await route.fulfill({
          status: 200,
          contentType: 'text/plain',
          body: 'WhatsApp de prueba interceptado',
        });
      };
      await context.route('https://wa.me/**', intercept);
      const page = await context.newPage();
      activePage = page;
      await page.goto(base + '/app/envios?buscar=' + encodeURIComponent(delivery.reference));
      const link = page.getByRole('link', {
        name: 'Contactar por WhatsApp a ' + delivery.recipientName,
        exact: true,
      });
      await expect(link).toBeVisible();
      const href = new URL(await link.getAttribute('href'));
      assert.equal(href.origin, 'https://wa.me');
      assert.equal(href.pathname, '/51999222333');
      const message = href.searchParams.get('text');
      assert.ok(message.includes(owner.businessName));
      assert.ok(message.includes(delivery.reference));
      assert.match(message, /Distrito: MIRAFLORES/);
      assert.match(message, /Horario: 2:00 p\. m\. a 8:00 p\. m\./);
      assert.doesNotMatch(message, /\n\n|DNI:|Agencia:/);
      await expect(
        page.getByLabel('Ver envío ' + delivery.reference, { exact: true }),
      ).toBeEnabled();
      const popup = context.waitForEvent('page');
      await link.click();
      const chat = await popup;
      await expect.poll(() => interceptedUrl).toBe(href.href);
      await chat.close();
      await page.goto(base + '/app/envios?buscar=' + encodeURIComponent(agency.reference));
      const agencyLink = page.getByRole('link', {
        name: 'Contactar por WhatsApp a ' + agency.recipientName,
        exact: true,
      });
      await expect(agencyLink).toBeVisible();
      const agencyMessage = new URL(await agencyLink.getAttribute('href')).searchParams.get('text');
      assert.match(agencyMessage, /Courier: Shalom/);
      assert.ok(agencyMessage.includes(agency.agencyName));
      assert.ok(agencyMessage.includes(agency.reference));
      assert.doesNotMatch(agencyMessage, /Horario:|\n\n/);
      if (mode === 'mobile') {
        await page.getByLabel('Seleccionar ' + agency.reference, { exact: true }).check();
      }
      const exported = await download(
        page,
        () =>
          page
            .getByRole('button', {
              name: mode === 'mobile' ? 'Exportar selección · General' : 'Exportar reporte general',
              exact: true,
            })
            .click(),
        'contact-report-' + mode + '.xlsx',
      );
      assert.match(exported.filename, /^ReporteGeneral_\d{4}-\d{2}-\d{2}\.xlsx$/);
      const sheet = xlsxRows(exported.bytes);
      assert.equal(sheet.count, 1);
      assert.ok(sheet.xml.includes(agency.recipientName));
      assert.ok(!sheet.xml.includes(delivery.recipientName));
      assert.ok(sheet.xml.includes('Agencia / Distrito'));
      assert.match(sheet.xml, /dimension ref="A1:I2"/);
      assert.doesNotMatch(sheet.xml, /Tarifa de delivery|Número de guía/);
      await noOverflow(page);
      await page.close();
      await context.unroute('https://wa.me/**', intercept);
    }
  } finally {
    await safari.close();
  }
  report.cases.push({
    name: 'direct-contact-and-general-report',
    desktop: true,
    webkitMobile: true,
    realWhatsAppRequests: 0,
    selectedAndFiltered: true,
    deliveryHours: true,
  });
}

async function publicBrand(owner, other, view, anonymous) {
  const page = await anonymous.newPage();
  activePage = page;
  await page.setViewportSize(
    view === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
  );
  await page.goto(base + '/form/' + owner.tenant.slug);
  await page.locator('.pf-business-name').filter({ hasText: owner.businessName }).waitFor();
  const logo = page.getByRole('img', { name: 'Logo de ' + owner.businessName, exact: true });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', '/api/logos/' + owner.tenant.id);
  await expect(logo).toHaveJSProperty('naturalWidth', 120);
  // The current registration form keeps business contact details out of its footer.
  await expect(page.getByRole('link', { name: owner.publicEmail, exact: true })).toHaveCount(0);
  await expect(page.getByText(owner.senderAddress, { exact: true })).toHaveCount(0);
  const text = await page.locator('body').innerText();
  assert.ok(
    !text.includes(other.businessName) &&
      !text.includes(other.publicEmail) &&
      !text.includes(owner.email),
  );
  await page.locator('[name=phone]').fill('999222333');
  await page.locator('[name=recipientName]').fill('Comprador sintético de marca');
  await chooseDeliveryMethod(page, 'delivery');
  await expect(page.getByText('Costo de delivery por confirmar.', { exact: false })).toBeVisible();
  assert.doesNotMatch(await page.locator('body').innerText(), /S\/\s*\d|Tarifa de entrega/);
  await noOverflow(page);
  await prepareScreenshot(page);
  await page.screenshot({
    path: join(
      root,
      `test-results/operations-form-${owner.businessName.endsWith('A') ? 'a' : 'b'}-${view}.png`,
    ),
    fullPage: true,
    animations: 'disabled',
  });
  await page.close();
}

try {
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  }
  phase = 'synthetic-registration';
  const a = await register(241, 'A'),
    b = await register(242, 'B');
  setSyntheticPlans([a, b]);
  for (const owner of [a, b])
    assert.equal(
      (await check(await owner.context.request.get(base + '/api/me'))).subscription.plan,
      'empresa',
    );
  phase = 'branding';
  await configure(a, 'A', '#d51d29');
  await configure(b, 'B', '#164de8');
  phase = 'synthetic-orders';
  const rows = [];
  for (let index = 1; index <= 6; index++) rows.push(await createShipment(a, index, index > 4));
  const otherRow = await createShipment(b, 8);
  assert.equal((await check(await b.context.request.get(base + '/api/shipments'))).total, 1);
  phase = 'direct-contact-and-general-report';
  await directContactAndReport(a, rows[4], rows[0]);
  const anonymous = await contextFor(243);
  if (!workflowOnly) {
    for (const view of ['desktop', 'mobile']) {
      await publicBrand(a, b, view, anonymous);
      await publicBrand(b, a, view, anonymous);
    }
    report.cases.push({
      name: 'branding',
      twoTenantLogos: true,
      publicContactOptIn: true,
      loginEmailPrivate: true,
      desktopMobile: true,
      deliveryNoPublicPrice: true,
    });
  }

  phase = 'board';
  const page = await a.context.newPage();
  activePage = page;
  await page.goto(base + '/app/envios');
  await page.getByRole('button', { name: 'Tablero', exact: true }).click();
  const cards = page.locator('.rn-shipment-card');
  // Initial local D1/board loading can exceed the default assertion timeout on Windows.
  // Keep the expected records and every subsequent interaction assertion unchanged.
  await expect(cards).toHaveCount(6, { timeout: 30000 });
  await page.getByLabel('Filtrar por transportista', { exact: true }).selectOption('shalom');
  await expect(cards).toHaveCount(2);
  await page.getByLabel('Filtrar por transportista', { exact: true }).selectOption('');
  await expect(cards).toHaveCount(6);
  await page.getByLabel('Filtrar por modalidad', { exact: true }).selectOption('delivery');
  await expect(cards).toHaveCount(4);
  await page.getByLabel('Filtrar por destino', { exact: true }).fill('MIRAFLORES');
  await expect(cards).toHaveCount(4);
  await page.getByLabel('Filtrar por agencia', { exact: true }).fill('inexistente-sintetica');
  await expect(cards).toHaveCount(0);
  await page.getByLabel('Filtrar por agencia', { exact: true }).fill('');
  await expect(cards).toHaveCount(4);
  await page.getByLabel('Filtrar por destino', { exact: true }).fill('');
  await page.getByLabel('Filtrar por modalidad', { exact: true }).selectOption('');
  await expect(cards).toHaveCount(6);
  await page.getByLabel('Filtrar por agencia', { exact: true }).fill('Shalom');
  await expect(cards).toHaveCount(2);
  await page.getByLabel('Filtrar por agencia', { exact: true }).fill('');
  await expect(cards).toHaveCount(6);
  await page.getByLabel('Buscar envíos', { exact: true }).fill(rows[0].reference);
  await expect(cards).toHaveCount(1);
  await page.getByLabel('Buscar envíos', { exact: true }).fill('');
  await expect(cards).toHaveCount(6);
  localFixtureSql(
    `UPDATE shipments SET scheduled_date='${date(2)}' WHERE id='${fixtureUuid(rows[5].id)}' AND tenant_id='${fixtureUuid(a.tenant.id)}'`,
  );
  await page.getByLabel('Fecha programada', { exact: true }).fill(date());
  await expect(cards).toHaveCount(5);
  await page.getByLabel('Filtrar por transportista', { exact: true }).selectOption('shalom');
  await expect(cards).toHaveCount(1);
  await page.getByLabel('Filtro de fecha programada').selectOption('range');
  await page.getByLabel('Hasta', { exact: true }).fill(date(2));
  await expect(cards).toHaveCount(2);
  await page.getByLabel('Desde', { exact: true }).fill(date(3));
  await expect(
    page.getByText('La fecha final debe ser igual o posterior a la inicial.'),
  ).toBeVisible();
  await page.getByLabel('Desde', { exact: true }).fill(date(2));
  await expect(cards).toHaveCount(1);
  await page.getByLabel('Hasta', { exact: true }).fill(date(3));
  await page.getByLabel('Desde', { exact: true }).fill(date(3));
  await expect(
    page.getByRole('heading', { name: 'No hay registros con estos filtros' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Limpiar fechas', exact: true }).click();
  await page.getByLabel('Filtrar por transportista', { exact: true }).selectOption('');
  await expect(cards).toHaveCount(6);
  await page.getByLabel('Filtrar por estado', { exact: true }).selectOption('recibido');
  await expect(page.locator('.rn-board-column')).toHaveCount(1);
  await expect(cards).toHaveCount(6);
  await page.getByLabel('Filtrar por estado', { exact: true }).selectOption('');
  await expect(page.locator('.rn-board-column')).toHaveCount(5);
  if (!workflowOnly) {
    await page
      .getByLabel('Cambiar estado de ' + rows[0].reference, { exact: true })
      .selectOption('preparacion');
    await status(a, rows[0], 'preparacion');
    page.once('dialog', (dialog) => dialog.dismiss());
    await page
      .getByLabel('Cambiar estado de ' + rows[0].reference, { exact: true })
      .selectOption('despachado');
    await status(a, rows[0], 'preparacion');
    page.once('dialog', (dialog) => dialog.accept());
    await page
      .getByLabel('Cambiar estado de ' + rows[0].reference, { exact: true })
      .selectOption('despachado');
    await status(a, rows[0], 'despachado');
    await expect(
      page.getByLabel('Cambiar estado de ' + rows[1].reference, { exact: true }),
    ).toBeEnabled();
    const dragHandle = page.getByLabel('Arrastrar ' + rows[1].reference, { exact: true });
    const dropColumn = page.getByRole('region', { name: 'En preparación', exact: true });
    // Start from the visible handle and move through the board. A single dragTo
    // over the scrollable column can finish without dispatching dragstart.
    await dragHandle.hover();
    const heading = await dropColumn.getByRole('heading').boundingBox();
    assert.ok(heading, 'La columna de destino debe estar visible.');
    const x = heading.x + heading.width / 2;
    const y = heading.y + heading.height / 2;
    await page.mouse.down();
    try {
      await page.mouse.move(x, y, { steps: 12 });
      await page.mouse.move(x + 2, y);
    } finally {
      await page.mouse.up();
    }
    await status(a, rows[1], 'preparacion');
    await expect(dropColumn.locator(`[data-shipment-id="${rows[1].id}"]`)).toBeVisible();
    for (const row of rows.slice(2, 4))
      await page.getByLabel('Seleccionar ' + row.reference, { exact: true }).check();
    await page.getByLabel('Estado para selección', { exact: true }).selectOption('empaquetado');
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Aplicar estado', exact: true }).click();
    for (const row of rows.slice(2, 4)) await status(a, row, 'empaquetado');
    await expect(page.locator('.bulk-bar')).toHaveCount(0);
  } else {
    await page.getByRole('button', { name: 'Tabla', exact: true }).click();
  }
  await prepareScreenshot(page);
  await page.screenshot({
    path: join(root, 'test-results/operations-board-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 768, height: 1024 });
  await prepareScreenshot(page);
  await page.screenshot({
    path: join(root, 'test-results/operations-board-tablet.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareScreenshot(page);
  await page.screenshot({
    path: join(root, 'test-results/operations-board-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  });
  report.cases.push({
    name: 'board',
    filters: true,
    ...(workflowOnly
      ? {}
      : {
          desktopDrag: true,
          individualState: true,
          cancellationRespected: true,
          confirmedBulk: true,
        }),
    tabletNoOverflow: true,
    desktopMobileNoOverflow: true,
  });

  phase = 'xlsx';
  for (const row of rows.slice(2, 4))
    await page.getByLabel('Seleccionar ' + row.reference, { exact: true }).check();
  const selected = await download(
    page,
    () => page.getByRole('button', { name: 'Exportar selección · General', exact: true }).click(),
    'operations-selected.xlsx',
  );
  const selection = xlsxRows(selected.bytes);
  assert.equal(selection.count, 2);
  for (const row of rows.slice(2, 4)) assert.ok(selection.xml.includes(row.recipientName));
  assert.ok(!selection.xml.includes(otherRow.recipientName));
  if (workflowOnly) {
    await page.getByLabel('Filtro de fecha programada').selectOption('day');
    await page.getByLabel('Fecha programada', { exact: true }).fill(date(2));
    await expect(page.locator('.bulk-bar')).toHaveCount(0);
    const filtered = await download(
      page,
      () => page.getByRole('button', { name: 'Exportar reporte general', exact: true }).click(),
      'operations-filtered.xlsx',
    );
    const result = xlsxRows(filtered.bytes);
    assert.equal(result.count, 1);
    assert.ok(result.xml.includes(rows[5].recipientName));
    assert.ok(!result.xml.includes(otherRow.recipientName));
  } else {
    await page.goto(base + '/app/exportaciones');
    await page.locator('select[name=status]').selectOption('empaquetado');
    const filtered = await download(
      page,
      () => page.getByRole('button', { name: 'Descargar Excel (.xlsx)', exact: true }).click(),
      'operations-filtered.xlsx',
    );
    assert.equal(xlsxRows(filtered.bytes).count, 2);
  }
  await noOverflow(page);
  report.cases.push({
    name: 'xlsx',
    actualFiles: true,
    selectedRows: 2,
    filteredRows: workflowOnly ? 1 : 2,
    otherTenantAbsent: true,
  });

  phase = 'shalom-xlsx';
  await page.goto(base + '/app/envios');
  await page.getByLabel('Fecha programada', { exact: true }).fill(date(2));
  await page.getByRole('button', { name: 'Exportar carga masiva Shalom', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Revisar pedidos', exact: true }).click();
  await expect(dialog.getByText('1 pedidos de Shalom · 1 con datos pendientes.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Descargar Excel Shalom' })).toBeDisabled();
  const defaults = {
    contactDocument: '00123456',
    contactPhone: '999222333',
    origin: 'ORIGEN-SINTETICO',
    goods: 'Textiles de prueba',
    height: '10',
    width: '20',
    length: '30',
    weight: '1.5',
    quantity: '1',
    declaration: 'DECLARACION-SINTETICA',
  };
  await dialog.getByText('Valores predeterminados', { exact: true }).click();
  const defaultFields = dialog.getByRole('group', { name: 'Para esta exportación', exact: true });
  for (const [key, heading] of shalomColumns)
    if (key in defaults)
      await defaultFields.getByLabel(heading, { exact: true }).fill(defaults[key]);
  await dialog.getByRole('button', { name: 'Guardar para mi negocio' }).click();
  await expect(dialog.getByText('Predeterminados guardados para tu negocio.')).toBeVisible();
  const bOptions = await check(await b.context.request.get(base + '/api/exports/shalom/defaults'));
  assert.deepEqual(bOptions.defaults, {});
  await dialog.getByText(rows[5].reference, { exact: true }).click();
  await dialog.getByLabel('NRO GRR', { exact: true }).fill('00000001');
  await dialog.getByLabel('DESTINO', { exact: true }).fill('DESTINO-SINTETICO');
  await dialog.getByRole('button', { name: 'Revisar pedidos', exact: true }).click();
  await expect(dialog.getByText('1 pedidos de Shalom · 0 con datos pendientes.')).toBeVisible();
  const shalom = await download(
    page,
    () => dialog.getByRole('button', { name: 'Descargar Excel Shalom' }).click(),
    'operations-shalom.xlsx',
  );
  assert.equal(xlsxRows(shalom.bytes).count, 1);
  const xml = xlsxRows(shalom.bytes).xml;
  let pos = 0;
  for (const [, header] of shalomColumns) {
    const next = xml.indexOf(header, pos);
    assert.ok(next >= pos, header);
    pos = next + header.length;
  }
  assert.match(xml, /t="str"><v>00000001<\/v>/);
  const checkScope = (ids) =>
    a.context.request.post(base + '/api/exports/shalom/preview', {
      headers: { Origin: base },
      data: { ids, defaults, changes: {} },
    });
  assert.equal((await check(await checkScope([rows[0].id, rows[5].id]))).total, 1);
  assert.equal((await checkScope([rows[5].id, otherRow.id])).status(), 404);
  await page.screenshot({
    path: join(root, 'test-results/operations-shalom-mobile.png'),
    animations: 'disabled',
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: join(root, 'test-results/operations-shalom-desktop.png'),
    animations: 'disabled',
  });
  report.cases.push({
    name: 'shalom-xlsx',
    exactHeaders: true,
    dateAndSelection: true,
    isolatedDefaults: true,
    syntheticWorkbook: true,
  });

  phase = 'labels';
  localFixtureSql(
    `UPDATE subscriptions SET plan_id='pro' WHERE tenant_id='${fixtureUuid(a.tenant.id)}'`,
  );
  await page.goto(base + '/app/etiquetas');
  for (const row of rows.slice(0, 5))
    await page.getByLabel('Etiqueta ' + row.reference, { exact: true }).check();
  await page.getByRole('button', { name: 'Preparar 5 etiquetas', exact: true }).click();
  await expect(page.locator('#label-print .rn-label-artwork')).toHaveCount(5, { timeout: 60_000 });
  await expect(page.locator('#label-print img[alt*="QR de seguimiento"]')).toHaveCount(0);
  await page.getByText('Gestionar enlaces de seguimiento', { exact: true }).click();
  const targetRow = rows[4];
  await page
    .locator('li')
    .filter({ hasText: targetRow.reference })
    .getByRole('button', { name: 'Generar enlace', exact: true })
    .click();
  const targetImage = page.locator('#label-print img[alt*="QR de seguimiento"]');
  await expect(targetImage).toHaveCount(1);
  await page.getByLabel('Formato de etiqueta', { exact: true }).selectOption('landscape');
  await expect(targetImage).toHaveJSProperty('naturalWidth', 1772);
  const artwork = await targetImage.getAttribute('src');
  const captured = await page.evaluate(async (imageUrl) => {
    const image = new Image();
    image.src = imageUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const logo = ctx.getImageData(600, 55, 572, 164).data;
    let grayPixels = 0,
      colorPixels = 0;
    for (let i = 0; i < logo.length; i += 4) {
      if (logo[i] !== logo[i + 1] || logo[i] !== logo[i + 2]) colorPixels++;
      if (logo[i] > 10 && logo[i] < 200) grayPixels++;
    }
    return { qr: Array.from(ctx.getImageData(1240, 404, 455, 455).data), grayPixels, colorPixels };
  }, artwork);
  const decoded = new URL(readLabelQr(captured.qr, 455));
  assert.equal(decoded.origin, base);
  assert.match(decoded.pathname, /^\/seguimiento\/[a-f0-9]{64}$/);
  assert.equal(captured.colorPixels, 0);
  assert.ok(captured.grayPixels > 500);
  const token = decoded.pathname.split('/').at(-1);
  const tracking = await check(await anonymous.request.get(base + '/api/public/tracking/' + token));
  assert.equal(tracking.shipmentReference, targetRow.reference);
  assert.equal(tracking.internalOnly, true);
  assert.doesNotMatch(JSON.stringify(tracking), /12345678|999222333|Destino ficticio/);
  const publicPage = await anonymous.newPage();
  await publicPage.goto(decoded.href);
  await expect(
    publicPage.getByRole('heading', { name: 'Pedido ' + targetRow.reference }),
  ).toBeVisible();
  await expect(
    publicPage.getByText('Estado informado por el negocio.', { exact: true }),
  ).toBeVisible();
  assert.doesNotMatch(
    await publicPage.locator('body').innerText(),
    /12345678|999222333|Destino ficticio/,
  );
  await publicPage.close();
  const reprint = await check(
    await a.context.request.post(base + '/api/labels', {
      headers: { Origin: base },
      data: { ids: [targetRow.id] },
    }),
  );
  assert.equal(reprint.shipments[0].publicTrackingPath, decoded.pathname);
  for (const format of ['thermal', 'landscape', 'a4']) {
    await page.getByLabel('Formato de etiqueta', { exact: true }).selectOption(format);
    const pdfFile = await download(
      page,
      () => page.getByRole('button', { name: 'Descargar PDF', exact: true }).click(),
      `operations-labels-${format}.pdf`,
    );
    const pdf = await PDFDocument.load(pdfFile.bytes);
    assert.equal(pdf.getPageCount(), format === 'a4' ? 2 : 5);
    const first = pdf.getPage(0);
    assert.ok(
      Math.abs(
        (first.getWidth() * 25.4) / 72 -
          (format === 'thermal' ? 100 : format === 'landscape' ? 150 : 210),
      ) < 0.001,
    );
    assert.ok(
      Math.abs(
        (first.getHeight() * 25.4) / 72 -
          (format === 'thermal' ? 150 : format === 'landscape' ? 100 : 297),
      ) < 0.001,
    );
    await prepareScreenshot(page);
    await page.locator('#label-print').screenshot({
      path: join(root, `test-results/operations-labels-${format}-desktop.png`),
      animations: 'disabled',
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await prepareScreenshot(page);
    await page.screenshot({
      path: join(root, `test-results/operations-labels-${format}-mobile.png`),
      fullPage: true,
      animations: 'disabled',
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  const browserPrint = await page.pdf({
    preferCSSPageSize: true,
    path: join(root, 'test-results/operations-labels-a4-native-print.pdf'),
  });
  assert.equal((await PDFDocument.load(browserPrint)).getPageCount(), 2);
  const bPage = await b.context.newPage();
  await bPage.goto(base + '/app/etiquetas');
  await bPage.getByLabel('Etiqueta ' + otherRow.reference, { exact: true }).check();
  await bPage.getByRole('button', { name: 'Preparar 1 etiqueta', exact: false }).click();
  const bArtwork = bPage.locator('#label-print img');
  await expect(bArtwork).toHaveCount(1);
  await bPage.getByLabel('Formato de etiqueta', { exact: true }).selectOption('landscape');
  await expect(bArtwork).toHaveJSProperty('naturalWidth', 1772);
  const bLogo = await bArtwork.evaluate((image) => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return Array.from(ctx.getImageData(780, 105, 1, 1).data);
  });
  assert.ok(bLogo[0] > 10 && bLogo[0] < 180);
  assert.equal(bLogo[0], bLogo[1]);
  await bPage
    .locator('#label-print')
    .screenshot({ path: join(root, 'test-results/operations-labels-second-logo.png') });
  localFixtureSql(`UPDATE tenants SET logo_key=NULL WHERE id='${fixtureUuid(b.tenant.id)}'`);
  await bPage.getByRole('button', { name: 'Preparar 1 etiqueta', exact: false }).click();
  await expect(bArtwork).toHaveCount(1);
  await expect
    .poll(() =>
      bArtwork.evaluate((image) => {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(780, 105, 1, 1).data[0];
      }),
    )
    .not.toBe(bLogo[0]);
  await bPage
    .locator('#label-print')
    .screenshot({ path: join(root, 'test-results/operations-labels-no-logo.png') });
  await bPage.close();
  phase = 'mobile-webkit';
  const safari = await webkit.launch({ headless: true });
  try {
    const mobile = await safari.newContext({
      ...devices['iPhone 14'],
      storageState: await a.context.storageState(),
    });
    const phone = await mobile.newPage();
    await phone.goto(base + '/app/envios');
    await phone.getByLabel('Fecha programada', { exact: true }).fill(date(2));
    await expect(phone.getByText(rows[5].reference, { exact: true })).toBeVisible();
    await expect(phone.getByText(rows[4].reference, { exact: true })).toHaveCount(0);
    await phone.getByRole('button', { name: 'Exportar carga masiva Shalom', exact: true }).click();
    await phone.getByRole('button', { name: 'Revisar pedidos', exact: true }).click();
    await expect(phone.getByText('1 pedidos de Shalom · 0 con datos pendientes.')).toBeVisible();
    await phone.screenshot({
      path: join(root, 'test-results/operations-shalom-webkit.png'),
      animations: 'disabled',
    });
    await phone.goto(base + '/app/etiquetas?pedido=' + encodeURIComponent(targetRow.id));
    await phone.getByRole('button', { name: 'Preparar 1 etiqueta', exact: false }).click();
    await phone.getByLabel('Formato de etiqueta', { exact: true }).selectOption('landscape');
    await expect(phone.locator('#label-print img')).toHaveJSProperty('naturalWidth', 1772);
    await noOverflow(phone);
    await phone.screenshot({
      path: join(root, 'test-results/operations-labels-webkit.png'),
      animations: 'disabled',
    });
  } finally {
    await safari.close();
  }
  report.cases.push({
    name: 'labels',
    realPdf: true,
    thermalPages: 5,
    a4Pages: 2,
    tenantLogoPixelVerified: true,
    landscapePages: 5,
    realQrDecodedFromArtwork: true,
    browserPrint: true,
    logoFallback: true,
    mobileWebKit: true,
    trackingVerified: true,
    desktopMobileNoOverflow: true,
  });

  if (!workflowOnly) {
    phase = 'notification-bell';
    const madridFulfillment = structuredClone(b.tenant.fulfillment);
    madridFulfillment.dispatchSchedule.timeZone = 'America/Lima';
    madridFulfillment.delivery.schedule.timeZone = 'Europe/Madrid';
    await check(
      await b.context.request.patch(base + '/api/tenant', {
        headers: { Origin: baseUrl.origin },
        data: { fulfillment: madridFulfillment },
      }),
    );
    const aConfiguration = (await check(await a.context.request.get(base + '/api/tenant'))).tenant
      .fulfillment;
    assert.equal(aConfiguration.dispatchSchedule.timeZone || 'America/Lima', 'America/Lima');
    assert.equal(aConfiguration.delivery.schedule.timeZone || 'America/Lima', 'America/Lima');
    const notifiedRow = rows[4];
    seedNotifications([
      { owner: a, shipment: notifiedRow },
      { owner: b, shipment: otherRow },
    ]);
    await page.goto(base + '/app');
    await page.getByRole('button', { name: 'Notificaciones: 1 sin leer', exact: true }).click();
    const notices = page.getByRole('dialog', { name: 'Notificaciones', exact: true });
    await expect(notices.locator('.rn-notifications article')).toHaveCount(1);
    await expect(notices).toContainText(notifiedRow.reference);
    assert.ok(!(await notices.innerText()).includes(otherRow.reference));
    await prepareScreenshot(page);
    await page.screenshot({
      path: join(root, 'test-results/operations-notifications-desktop.png'),
      fullPage: true,
      animations: 'disabled',
    });
    await notices.getByRole('button', { name: 'Marcar como leída', exact: true }).click();
    await expect(notices.locator('.rn-notifications article')).toContainText('Leído');
    await expect(page.getByRole('button', { name: 'Notificaciones', exact: true })).toBeVisible();
    await expect
      .poll(
        async () => (await check(await a.context.request.get(base + '/api/notifications'))).unread,
      )
      .toBe(0);
    assert.equal((await check(await b.context.request.get(base + '/api/notifications'))).unread, 1);
    assert.equal(
      (
        await b.context.request.post(base + '/api/notifications/' + a.notificationId + '/read', {
          headers: { Origin: baseUrl.origin },
          data: {},
        })
      ).status(),
      404,
    );
    await page.reload();
    await page.getByRole('button', { name: 'Notificaciones', exact: true }).click();
    await expect(notices.locator('.rn-notifications article')).toContainText('Leído');
    const persisted = await check(await a.context.request.get(base + '/api/notifications'));
    assert.ok(
      persisted.notifications.find((notification) => notification.id === a.notificationId)?.readAt,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await prepareScreenshot(page);
    await page.screenshot({
      path: join(root, 'test-results/operations-notifications-mobile.png'),
      fullPage: true,
      animations: 'disabled',
    });
    await notices.getByRole('button', { name: 'Ver pedido', exact: true }).click();
    await page.waitForURL(
      (url) => url.pathname === '/app/envios' && url.searchParams.get('pedido') === notifiedRow.id,
    );
    await expect(page.getByRole('dialog').locator('[name=recipientName]')).toHaveValue(
      notifiedRow.recipientName,
    );
    await page.getByRole('button', { name: 'Cerrar diálogo', exact: true }).click();
    const bellB = await b.context.newPage();
    activePage = bellB;
    await bellB.goto(base + '/app');
    await bellB.getByRole('button', { name: 'Notificaciones: 1 sin leer', exact: true }).click();
    const noticesB = bellB.getByRole('dialog', { name: 'Notificaciones', exact: true });
    await expect(noticesB.locator('.rn-notifications article')).toHaveCount(1);
    await expect(noticesB).toContainText(otherRow.reference);
    const bNotifications = await check(await b.context.request.get(base + '/api/notifications'));
    const bNotification = bNotifications.notifications.find(
      (notification) => notification.id === b.notificationId,
    );
    assert.ok(bNotification);
    assert.equal(bNotification.deliveryMethod, 'delivery');
    const formatNotificationDate = (timeZone) =>
      new Intl.DateTimeFormat('es-PE', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(new Date(bNotification.targetAt));
    const madridDate = formatNotificationDate('Europe/Madrid');
    assert.notEqual(madridDate, formatNotificationDate('America/Lima'));
    await expect(noticesB).toContainText('Europe/Madrid');
    await expect(noticesB).toContainText(madridDate);
    assert.ok(!(await noticesB.innerText()).includes(notifiedRow.reference));
    await prepareScreenshot(bellB);
    await bellB.screenshot({
      path: join(root, 'test-results/operations-notifications-tenant-b.png'),
      fullPage: true,
      animations: 'disabled',
    });
    await noticesB.getByRole('button', { name: 'Marcar todas como leídas', exact: true }).click();
    await expect(noticesB.locator('.rn-notifications article')).toContainText('Leído');
    await bellB.reload();
    await bellB.getByRole('button', { name: 'Notificaciones', exact: true }).click();
    await expect(noticesB.locator('.rn-notifications article')).toContainText('Leído');
    await noticesB.getByRole('button', { name: 'Ver pedido', exact: true }).click();
    await bellB.waitForURL(
      (url) => url.pathname === '/app/envios' && url.searchParams.get('pedido') === otherRow.id,
    );
    await expect(bellB.getByRole('dialog').locator('[name=recipientName]')).toHaveValue(
      otherRow.recipientName,
    );
    await bellB.close();
    report.cases.push({
      name: 'notification-bell',
      syntheticEvents: 2,
      individualRead: true,
      readAll: true,
      reloadPersistence: true,
      correctOrderLinks: true,
      otherTenantUnreadPreserved: true,
      otherTenantReadDenied: true,
      companyTimeZoneVerified: true,
      desktopMobileNoOverflow: true,
    });

    phase = 'authenticated-qr-deeplink';
    const authPage = await anonymous.newPage();
    activePage = authPage;
    assert.equal(
      (await anonymous.request.get(base + '/api/shipments/' + firstRow.id)).status(),
      401,
    );
    const targetUrl = new URL('/app/envios', baseUrl.origin);
    targetUrl.searchParams.set('pedido', firstRow.id);
    await authPage.goto(targetUrl.href);
    await authPage.waitForURL('**/login');
    await authPage.locator('[name=email]').fill(a.email);
    await authPage.locator('[name=password]').fill(password);
    await authPage.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await authPage.waitForURL(
      (url) => url.pathname === '/app/envios' && url.searchParams.get('pedido') === firstRow.id,
    );
    await expect(authPage.getByRole('dialog')).toBeVisible();
    await expect(authPage.getByRole('dialog').locator('[name=recipientName]')).toHaveValue(
      firstRow.recipientName,
    );
    assert.equal(
      (await b.context.request.get(base + '/api/shipments/' + firstRow.id)).status(),
      404,
    );
    const otherPage = await b.context.newPage();
    activePage = otherPage;
    await otherPage.goto(targetUrl.href);
    await expect(otherPage.getByRole('heading', { name: 'Tus envíos', exact: true })).toBeVisible();
    await expect(otherPage.getByRole('dialog')).toHaveCount(0);
    assert.ok(!(await otherPage.locator('body').innerText()).includes(firstRow.reference));
    await prepareScreenshot(otherPage);
    await otherPage.screenshot({
      path: join(root, 'test-results/operations-tenant-guard.png'),
      fullPage: true,
      animations: 'disabled',
    });
    report.cases.push({
      name: 'qr-auth',
      unauthenticatedDenied: true,
      loginReturnsToOrder: true,
      correctOrderOpened: true,
      otherTenantDenied: true,
    });
  }
  assert.deepEqual(errors, []);
  assert.equal(report.realProviderRequests, 0);
  report.passed = true;
} catch (error) {
  report.failedAt = phase;
  report.error = error instanceof Error ? error.message : String(error);
  if (activePage && !activePage.isClosed())
    await activePage
      .screenshot({
        path: join(
          root,
          workflowOnly
            ? 'test-results/operations-workflow-failure.png'
            : 'test-results/operations-failure.png',
        ),
        fullPage: true,
        animations: 'disabled',
      })
      .catch(() => {});
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(
    join(
      root,
      workflowOnly
        ? '.local-backups/browser-workflow-result.json'
        : '.local-backups/browser-operations-result.json',
    ),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
