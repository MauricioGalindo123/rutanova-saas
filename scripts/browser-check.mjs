import {
  chooseDeliveryDistrict,
  chooseDeliveryMethod,
  chooseAgency,
  agencySearch,
  agencyOption,
  openAgencyFilters,
} from './lib/public-form-browser.mjs';
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw new Error('Las pruebas de navegador solo están habilitadas para una instancia local.');
mkdirSync('test-results', { recursive: true });
// Windows headless capture can stall after a tab was backgrounded by a popup.
// Keep functional assertions unchanged; focus and retry only the image operation once.
async function capture(target, options) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await target.bringToFront();
    try {
      return await target.screenshot({ ...options, animations: 'disabled', timeout: 15000 });
    } catch (error) {
      if (attempt || error.name !== 'TimeoutError') throw error;
      console.log('RETRY_LOCAL_SCREENSHOT_CAPTURE');
    }
  }
}

let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
} catch {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
}
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const interceptedMessages = [];
await context.route('https://wa.me/**', async (route) => {
  const url = new URL(route.request().url());
  const message = url.searchParams.get('text') || '';
  const persisted = await context.request.get(base + '/api/shipments');
  assert.equal(persisted.status(), 200);
  const list = await persisted.json();
  assert.ok(
    list.shipments.some(
      (row) => message.includes(row.recipientName) && message.includes(row.phone),
    ),
    'El resumen solo se abre después de persistir el registro.',
  );
  interceptedMessages.push(message);
  await route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<html><body>Prueba local: conversación no enviada.</body></html>',
  });
});
const page = await context.newPage();
function limaDate(offset = 1) {
  const date = new Date(Date.now() - 5 * 60 * 60 * 1000);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
function readableDate(date) {
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date + 'T12:00:00Z'));
}
async function calendarDay(customer, date, delivery = false) {
  await customer
    .getByRole('button', {
      name: delivery ? 'Selecciona tu fecha de entrega' : 'Selecciona tu fecha de despacho',
    })
    .click();
  const calendar = customer.getByRole('group', { name: 'Calendario de fechas disponibles' });
  const day = calendar.getByRole('button', { name: new RegExp('^' + readableDate(date) + '[.]') });
  for (let month = 0; month < 13 && (await day.count()) === 0; month++)
    await calendar.getByRole('button', { name: 'Mes siguiente' }).click();
  return day;
}
async function selectDate(customer, date, delivery = false) {
  const day = await calendarDay(customer, date, delivery);
  assert.equal(await day.isEnabled(), true, 'La fecha elegida debe estar disponible.');
  await day.click();
  assert.equal(await customer.locator('[name=scheduledDate]').inputValue(), date);
}
async function changeShipmentFilter(change, query) {
  const responsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/api/shipments' &&
      response.request().method() === 'GET' &&
      Object.entries(query).every(([key, value]) => url.searchParams.get(key) === value)
    );
  });
  await change();
  const response = await responsePromise;
  assert.equal(response.status(), 200, 'Cambiar los filtros debe cargar los envíos sin errores.');
}
page.setDefaultTimeout(30000);
const errors = [];
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
page.on('pageerror', (e) => errors.push(e.message));
const email = 'navegador-' + Date.now() + '@example.test';
const password = 'Prueba_Navegador_RutaNova_2026!';
try {
  await page.goto(base);
  await page.getByRole('heading', { name: /Menos desorden/ }).waitFor();
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/landing-desktop.png',
    fullPage: true,
  });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Landing con desbordamiento horizontal',
  );
  await page.getByRole('link', { name: 'Empieza con tu negocio' }).click();
  await page.locator('[name=name]').fill('Responsable Navegador');
  await page.locator('[name=businessName]').fill('Negocio de prueba navegador');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.locator('[name=phone]').fill('999123456');
  await page.locator('[name=termsAccepted]').check();
  await page.getByRole('button', { name: 'Crear mi cuenta gratis' }).click();
  await page.waitForURL('**/verificar-correo?*');
  await page.getByRole('heading', { name: 'Verifica tu correo.' }).waitFor();
  assert.equal((await context.request.get(base + '/api/me')).status(), 401);
  const beforeVerification = await context.request.post(base + '/api/auth/sign-in/email', {
    data: { email, password },
    headers: { Origin: base },
  });
  assert.equal(
    beforeVerification.status(),
    401,
    'El correo pendiente no puede iniciar sesión ni distinguirse de credenciales inválidas.',
  );
  const mailbox = await (await context.request.get(base + '/api/dev/mail')).json();
  const activation = mailbox.messages.find(
    (message) =>
      message.recipient === email && new URL(message.url).pathname === '/api/auth/verify-email',
  );
  assert.ok(activation, 'Se debe emitir un enlace de activación local.');
  await page.goto(activation.url);
  await page.getByRole('heading', { name: 'Tu correo está verificado.' }).waitFor();
  assert.equal(
    (await context.request.get(base + '/api/me')).status(),
    401,
    'Activar el correo no crea una sesión automáticamente.',
  );
  // The local auth callback may use localhost while the test target uses 127.0.0.1.
  // Sign in on the original test origin so browser and API requests share its cookie.
  await page.goto(base + '/login');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.waitForURL('**/app');
  await page.getByRole('heading', { name: /Hola, Responsable/ }).waitFor();
  const meResponse = await context.request.get(base + '/api/me');
  assert.equal(meResponse.status(), 200);
  const me = await meResponse.json();
  await page.goto(base + '/app/configuracion');
  await page.getByLabel('Activar resumen por WhatsApp', { exact: true }).check();
  await page.getByLabel('Número de WhatsApp', { exact: true }).fill('999444555');
  await page.getByLabel('Marvisur', { exact: true }).uncheck();
  await page.getByLabel('Olva Courier', { exact: true }).uncheck();
  await page.getByLabel('Activar Delivery propio', { exact: true }).check();
  await page.getByRole('button', { name: 'Agregar zona', exact: true }).click();
  const zone = page.locator('.v2-zone').first();
  await zone.getByLabel('Departamento', { exact: true }).fill('Lima');
  await zone.getByLabel('Provincia', { exact: true }).fill('Lima');
  await zone.getByLabel('Distrito', { exact: true }).fill('Miraflores');
  const dispatch = page.getByRole('group', {
    name: 'Programación de envíos por agencia',
    exact: true,
  });
  await dispatch.getByLabel('Bloquear una fecha', { exact: true }).fill(limaDate());
  await dispatch.getByRole('button', { name: 'Bloquear fecha', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
  await page.getByText('La configuración de tu negocio fue guardada.').waitFor();
  await page.reload();
  assert.equal(
    await page.getByLabel('Número de WhatsApp', { exact: true }).inputValue(),
    '999444555',
  );
  assert.equal(await page.getByLabel('Activar Delivery propio', { exact: true }).isChecked(), true);
  const configured = await (await context.request.get(base + '/api/tenant')).json();
  assert.deepEqual(configured.tenant.fulfillment.dispatchSchedule.blockedDates, [limaDate()]);
  assert.deepEqual(configured.tenant.enabledCarriers, ['shalom']);
  // Lima is an opt-in tenant setting, independent of historic zone prices and other regions.
  const limaSettings = page.locator('details').filter({
    has: page.locator('summary').filter({ hasText: 'Cobertura opcional: provincia de Lima' }),
  });
  await limaSettings.locator('summary').click();
  await page
    .getByRole('button', { name: 'Habilitar toda la provincia de Lima', exact: true })
    .click();
  await page
    .getByLabel('Usar tarifa plana interna para todos los distritos cubiertos', { exact: true })
    .check();
  await page.getByLabel('Tarifa plana en soles', { exact: true }).fill('20.00');
  await page.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
  await page.getByText('La configuración de tu negocio fue guardada.').waitFor();
  const limaSaved = await (await context.request.get(base + '/api/tenant')).json();
  assert.equal(limaSaved.tenant.fulfillment.delivery.zones.length, 43);
  assert.deepEqual(limaSaved.tenant.fulfillment.delivery.flatRate, {
    enabled: true,
    feeCents: 2000,
  });
  assert.equal(
    limaSaved.tenant.fulfillment.delivery.zones.some((z) => z.province.toLowerCase() === 'callao'),
    false,
  );
  const limaPublic = await (
    await context.request.get(base + '/api/public/' + me.tenant.slug)
  ).json();
  assert.equal(limaPublic.tenant.fulfillment.delivery.flatRate, undefined);
  assert.equal(
    limaPublic.tenant.fulfillment.delivery.zones.some((z) => 'feeCents' in z),
    false,
  );
  const restoreSettings = await context.request.patch(base + '/api/tenant', {
    data: { fulfillment: configured.tenant.fulfillment },
    headers: { Origin: base },
  });
  assert.equal(restoreSettings.status(), 200);
  await page.reload();

  const customer = await context.newPage();
  // A saved order must never open WhatsApp automatically; sharing remains an explicit action.
  await customer.addInitScript(() => {
    window.__rutanovaOpenCalls = [];
    window.open = (url) => {
      window.__rutanovaOpenCalls.push(String(url));
      return null;
    };
  });
  customer.setDefaultTimeout(30000);
  await customer.goto(base + '/form/' + me.tenant.slug);
  // Progression keeps later fields unavailable until the required preceding information is valid.
  await expect(customer.locator('[name=recipientName]')).toBeHidden();
  await customer.locator('[name=phone]').fill('123');
  await expect(customer.locator('[name=recipientName]')).toBeHidden();
  await customer.locator('[name=phone]').fill('999222333');
  await expect(customer.locator('[name=recipientName]')).toBeVisible();
  await expect(customer.locator('[name=deliveryMethod]').first()).toBeHidden();
  assert.equal(await customer.locator('[name=phone]').inputValue(), '999222333');
  await customer.locator('[name=recipientName]').fill('Destinatario Navegador');
  await chooseDeliveryMethod(customer, 'shalom');
  assert.deepEqual(
    await customer
      .locator('input[name=deliveryMethod]')
      .evaluateAll((nodes) => nodes.map((node) => node.value)),
    ['shalom', 'delivery'],
  );
  await openAgencyFilters(customer);
  await customer.getByLabel('Departamento', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Provincia', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Distrito o localidad', { exact: true }).selectOption({ index: 1 });
  await chooseAgency(customer, 'demo-shalom');
  const blockedDay = await calendarDay(customer, limaDate());
  assert.equal(
    await blockedDay.isDisabled(),
    true,
    'La fecha bloqueada por agencia debe verse deshabilitada.',
  );
  await customer.getByRole('button', { name: 'Selecciona tu fecha de despacho' }).click();
  // The shortcut navigates to an available day but selection remains explicit.
  assert.equal(await customer.locator('[name=scheduledDate]').inputValue(), '');
  await customer
    .getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true })
    .click();
  const nextCalendar = customer.getByRole('group', { name: 'Calendario de fechas disponibles' });
  await nextCalendar.waitFor();
  assert.equal(
    await customer.getByRole('group', { name: 'Calendario de fechas disponibles' }).count(),
    1,
  );
  assert.equal(
    await customer.locator('[name=scheduledDate]').inputValue(),
    '',
    'El acceso a la próxima fecha no debe elegirla sin pulsar el día.',
  );
  const nextDay = nextCalendar.locator('button[data-date]:enabled').first();
  const nextDate = await nextDay.getAttribute('data-date');
  assert.notEqual(nextDate, limaDate(), 'La próxima fecha respeta el bloqueo.');
  await nextDay.click();
  assert.equal(await customer.locator('[name=scheduledDate]').inputValue(), nextDate);
  await chooseDeliveryMethod(customer, 'delivery');
  assert.equal(await customer.getByLabel('Agencia de destino', { exact: true }).count(), 0);
  assert.equal(
    await customer.locator('[name=scheduledDate]').inputValue(),
    '',
    'Cambiar de modalidad limpia la fecha.',
  );
  assert.equal(
    await customer.locator('[name=department]').inputValue(),
    '',
    'Cambiar modalidad limpia la ubicación.',
  );
  await chooseDeliveryMethod(customer, 'shalom');
  await openAgencyFilters(customer);
  await customer.getByLabel('Departamento', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Provincia', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Distrito o localidad', { exact: true }).selectOption({ index: 1 });
  await chooseAgency(customer, 'demo-shalom');
  await selectDate(customer, limaDate(2));
  await customer.locator('[name=privacyAccepted]').check();
  await customer.getByRole('button', { name: 'Agendar y ver resumen' }).click();
  await customer.getByRole('heading', { name: '¡Envío registrado!' }).waitFor();
  await capture(customer, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/public-form-success.png',
    fullPage: true,
  });
  const reference = await customer.locator('.reference-box strong').innerText();
  const calls = await customer.evaluate(() => window.__rutanovaOpenCalls);
  assert.equal(calls.length, 0, 'Guardar no debe abrir WhatsApp automáticamente.');
  const fallback = customer.getByRole('link', { name: 'Enviar resumen por WhatsApp', exact: true });
  assert.ok(
    new URL(await fallback.getAttribute('href')).searchParams.get('text').includes(reference),
  );
  const popupPromise = context.waitForEvent('page');
  await fallback.click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.close();
  assert.equal(interceptedMessages.length, 1);
  await customer.reload();
  await customer.getByText(reference, { exact: true }).waitFor();
  assert.equal((await (await context.request.get(base + '/api/shipments')).json()).total, 1);
  await customer.getByRole('button', { name: 'Registrar otro envío' }).click();
  await customer.locator('[name=phone]').fill('999555666');
  await customer.locator('[name=recipientName]').fill('Destinatario Delivery Navegador');
  await chooseDeliveryMethod(customer, 'delivery');
  assert.equal(await customer.getByLabel('Agencia de destino', { exact: true }).count(), 0);
  assert.equal(await customer.locator('[name=department]').inputValue(), '');
  await chooseDeliveryDistrict(customer, 'Miraflores');
  await expect(customer.locator('[name=district]')).toHaveValue('Miraflores');
  await expect(customer.locator('[name=documentNumber]')).toHaveCount(0);
  await customer
    .getByLabel('Dirección de entrega', { exact: true })
    .fill('Dirección sintética del navegador 456');
  await customer
    .getByLabel('Referencia del domicilio (opcional)', { exact: true })
    .fill('Referencia sintética');
  await selectDate(customer, limaDate(), true);
  await customer.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await customer.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Formulario móvil con desbordamiento',
  );
  await capture(customer, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/public-delivery-mobile.png',
    fullPage: true,
  });
  await customer.locator('[name=privacyAccepted]').check();
  await customer.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
  await customer.getByRole('heading', { name: '¡Envío registrado!' }).waitFor();
  const deliveries = await (
    await context.request.get(base + '/api/shipments?deliveryMethod=delivery')
  ).json();
  assert.equal(deliveries.total, 1);
  assert.equal(deliveries.shipments[0].scheduledDate, limaDate());
  assert.equal(deliveries.shipments[0].deliveryFeeCents, null);
  assert.equal((await (await context.request.get(base + '/api/shipments')).json()).total, 2);
  await page.goto(base + '/app/envios');
  const detailTrigger = page.getByRole('button', { name: /Destinatario Navegador/ }).first();
  await detailTrigger.click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await expect(dialog.getByRole('button', { name: 'Cerrar diálogo' })).toBeFocused();
  assert.equal(
    await page.locator('.page-title').evaluate((element) => !!element.closest('[inert]')),
    true,
    'El contenido detrás del diálogo queda inerte.',
  );
  await page.keyboard.press('Shift+Tab');
  assert.equal(await dialog.evaluate((element) => element.contains(document.activeElement)), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await expect(detailTrigger).toBeFocused();
  assert.equal(
    await page.locator('.page-title').evaluate((element) => !!element.closest('[inert]')),
    false,
  );
  await detailTrigger.click();
  await dialog.waitFor();
  await page
    .getByRole('dialog')
    .getByLabel('Estado interno', { exact: true })
    .selectOption('preparacion');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.getByText('En preparación', { exact: true }).last().waitFor();
  // The date reorders the complete result; it must not hide the other scheduled day.
  const rows = page.locator('.shipments-table tbody .recipient-cell strong');
  const normalOrder = ['Destinatario Delivery Navegador', 'Destinatario Navegador'];
  const agencyFirst = [...normalOrder].reverse();
  const referenceDate = page.getByLabel('Fecha de referencia', { exact: true });
  assert.equal(await page.locator('.filters input[type=date]').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Limpiar fecha', exact: true }).count(), 0);
  await expect(rows).toHaveText(normalOrder);
  await changeShipmentFilter(() => referenceDate.fill(limaDate(2)), {
    scheduledNear: limaDate(2),
  });
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(() => referenceDate.fill(limaDate(3)), {
    scheduledNear: limaDate(3),
  });
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(() => referenceDate.fill(limaDate()), {
    scheduledNear: limaDate(),
  });
  await expect(rows).toHaveText(normalOrder);
  await changeShipmentFilter(() => referenceDate.fill(limaDate(2)), {
    scheduledNear: limaDate(2),
  });
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por estado', { exact: true }).selectOption('preparacion'),
    { scheduledNear: limaDate(2), status: 'preparacion' },
  );
  await expect(rows).toHaveText(['Destinatario Navegador']);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por estado', { exact: true }).selectOption('recibido'),
    { scheduledNear: limaDate(2), status: 'recibido' },
  );
  await expect(rows).toHaveText(['Destinatario Delivery Navegador']);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por estado', { exact: true }).selectOption(''),
    { scheduledNear: limaDate(2), status: '' },
  );
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por transportista', { exact: true }).selectOption('shalom'),
    { scheduledNear: limaDate(2), carrierId: 'shalom' },
  );
  await expect(rows).toHaveText(['Destinatario Navegador']);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por transportista', { exact: true }).selectOption(''),
    { scheduledNear: limaDate(2), carrierId: '' },
  );
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por modalidad', { exact: true }).selectOption('delivery'),
    { scheduledNear: limaDate(2), deliveryMethod: 'delivery' },
  );
  await expect(rows).toHaveText(['Destinatario Delivery Navegador']);
  await changeShipmentFilter(
    () => page.getByLabel('Filtrar por modalidad', { exact: true }).selectOption(''),
    { scheduledNear: limaDate(2), deliveryMethod: '' },
  );
  await expect(rows).toHaveText(agencyFirst);
  await changeShipmentFilter(
    () => page.getByLabel('Buscar envíos', { exact: true }).fill(reference),
    { scheduledNear: limaDate(2), q: reference },
  );
  await expect(rows).toHaveText(['Destinatario Navegador']);
  await changeShipmentFilter(() => page.getByLabel('Buscar envíos', { exact: true }).fill(''), {
    scheduledNear: limaDate(2),
    q: '',
  });
  await expect(rows).toHaveText(agencyFirst);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Tus envíos escritorio con desbordamiento horizontal',
  );
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/shipments-date-desktop.png',
    fullPage: true,
  });
  await changeShipmentFilter(
    () => page.getByRole('button', { name: 'Limpiar fecha', exact: true }).click(),
    { scheduledNear: '' },
  );
  assert.equal(await referenceDate.inputValue(), '');
  await expect(rows).toHaveText(normalOrder);
  await page.setViewportSize({ width: 390, height: 844 });
  await changeShipmentFilter(() => referenceDate.fill(limaDate(2)), {
    scheduledNear: limaDate(2),
  });
  await expect(rows).toHaveText(agencyFirst);
  assert.equal(await page.locator('.filters input[type=date]').count(), 1);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Tus envíos móvil con desbordamiento horizontal',
  );
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/shipments-date-mobile.png',
    fullPage: true,
  });
  await changeShipmentFilter(
    () => page.getByRole('button', { name: 'Limpiar fecha', exact: true }).click(),
    { scheduledNear: '' },
  );
  await expect(rows).toHaveText(normalOrder);
  assert.equal(await referenceDate.inputValue(), '');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + '/app/configuracion');
  await page
    .getByLabel('Dirección del remitente', { exact: true })
    .fill('Dirección ficticia del navegador 123');
  await page.getByRole('button', { name: 'Guardar configuración' }).click();
  await page.getByText('La configuración de tu negocio fue guardada.').waitFor();
  await page.reload();
  assert.equal(
    await page.getByLabel('Dirección del remitente', { exact: true }).inputValue(),
    'Dirección ficticia del navegador 123',
  );
  await page.goto(base + '/app');
  await page.getByRole('heading', { name: /Hola, Responsable/ }).waitFor();
  await page.getByText('Destinatario Navegador', { exact: true }).first().waitFor();
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/dashboard-desktop.png',
    fullPage: true,
  });
  for (const route of [
    'formularios',
    'transportistas',
    'etiquetas',
    'exportaciones',
    'estadisticas',
    'usuarios',
    'suscripcion',
    'privacidad',
  ]) {
    await page.goto(base + '/app/' + route);
    await page.locator('.page-title h1').waitFor();
    assert.ok((await page.locator('body').innerText()).length > 100);
  }
  // A separate fixture context exercises history navigation beyond the first 100 rows.
  // This UI fixture changes no persisted subscription, shipment or customer data.
  const historyContext = await browser.newContext({
    storageState: await context.storageState(),
    viewport: { width: 1440, height: 1000 },
  });
  const history = await historyContext.newPage();
  history.on('pageerror', (error) => errors.push(error.message));
  const realList = await (await context.request.get(base + '/api/shipments')).json();
  const historyRows = Array.from({ length: 126 }, (_, index) => ({
    ...realList.shipments[0],
    id: 'ui-history-' + index,
    reference: 'UI-' + String(index + 1).padStart(4, '0'),
    recipientName: 'Historial sintético ' + String(index + 1).padStart(3, '0'),
  }));
  await historyContext.route('**/api/me', (route) =>
    route.fulfill({
      json: {
        ...me,
        subscription: {
          ...me.subscription,
          plan: 'pro',
          name: 'Pro sintético',
          active: true,
          features: ['labels', 'collaborators'],
          maxUsers: 1,
        },
        membership: {
          ...me.membership,
          permissions: [...new Set([...me.membership.permissions, 'labels:print'])],
        },
      },
    }),
  );
  await historyContext.route('**/api/shipments?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const q = (query.get('q') || '').toLowerCase();
    const matching = historyRows.filter((row) =>
      (row.recipientName + row.reference).toLowerCase().includes(q),
    );
    const pageNumber = Number(query.get('page') || 1);
    await route.fulfill({
      json: {
        shipments: matching.slice((pageNumber - 1) * 25, pageNumber * 25),
        total: matching.length,
        page: pageNumber,
        pageSize: 25,
      },
    });
  });
  let preparedIds;
  await historyContext.route('**/api/labels', async (route) => {
    preparedIds = route.request().postDataJSON().ids;
    await route.fulfill({
      json: {
        tenant: me.tenant,
        shipments: historyRows.filter((row) => preparedIds.includes(row.id)),
        disclaimer: 'Prueba sintética; no es una guía oficial.',
      },
    });
  });
  await history.goto(base + '/app/etiquetas');
  await history.getByRole('checkbox', { name: 'Etiqueta UI-0001', exact: true }).check();
  for (let number = 2; number <= 5; number++) {
    await history.getByRole('button', { name: 'Página siguiente de etiquetas' }).click();
    await expect(history.locator('.pagination')).toContainText('Página ' + number);
  }
  await history.getByRole('checkbox', { name: 'Etiqueta UI-0101', exact: true }).check();
  await expect(
    history.getByRole('status').filter({ hasText: 'de 100 seleccionados' }),
  ).toContainText('2 de 100');
  await history.getByLabel('Buscar registros para etiquetas').fill('UI-0126');
  await history.getByRole('checkbox', { name: 'Etiqueta UI-0126', exact: true }).check();
  await expect(history.locator('.pagination')).toContainText('Página 1');
  await history.getByRole('button', { name: 'Preparar 3 etiquetas', exact: true }).click();
  await expect(history.getByText('3 etiquetas listas para imprimir.')).toBeVisible();
  assert.deepEqual(
    new Set(preparedIds),
    new Set(['ui-history-0', 'ui-history-100', 'ui-history-125']),
  );
  await expect(history.locator('#label-print article')).toHaveCount(3);
  await expect(history.getByRole('button', { name: 'Descargar PDF', exact: true })).toBeEnabled();
  await history.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      history
        .locator('#business-navigation')
        .evaluate((element) => element.getBoundingClientRect().right),
    )
    .toBeLessThanOrEqual(0);
  assert.equal(
    await history.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    'Etiquetas móviles con desbordamiento.',
  );
  await capture(history, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/labels-history-mobile.png',
    fullPage: true,
  });
  // Collaborator feedback differentiates accepted email from a delivery failure.
  // Only these UI requests are fulfilled with fixtures; no collaborator is persisted here.
  let emailDelivered = true;
  await historyContext.route('**/api/users', async (route) => {
    await route.fulfill({
      status: route.request().method() === 'POST' ? 201 : 200,
      json:
        route.request().method() === 'POST'
          ? { requiresVerification: true, emailDelivered }
          : {
              users: [
                { ...me.user, role: 'admin', permissions: me.membership.permissions, active: true },
              ],
            },
    });
  });
  await history.setViewportSize({ width: 1440, height: 1000 });
  await history.goto(base + '/app/usuarios');
  for (const delivered of [true, false]) {
    emailDelivered = delivered;
    await history.getByRole('button', { name: 'Agregar colaborador', exact: true }).click();
    const dialog = history.getByRole('dialog', { name: 'Nuevo colaborador', exact: true });
    await dialog.locator('[name=name]').fill('Colaborador sintético');
    await dialog.locator('[name=email]').fill('colaborador-ui@example.test');
    await dialog.locator('[name=password]').fill(password);
    await dialog.getByRole('button', { name: 'Guardar colaborador', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await expect(
      history.getByRole('status').filter({
        hasText: delivered
          ? 'Debe abrir el enlace de activación'
          : 'no se pudo enviar el enlace de activación',
      }),
    ).toBeVisible();
  }
  await historyContext.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/app');
  await page.getByRole('heading', { name: /Hola, Responsable/ }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Dashboard móvil con desbordamiento',
  );
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/dashboard-mobile.png',
    fullPage: true,
  });
  const menuTrigger = page.getByRole('button', { name: 'Abrir menú', exact: true });
  await expect(page.locator('#business-navigation')).toHaveAttribute('inert', '');
  await menuTrigger.click();
  await expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
  assert.equal(await page.locator('.app-main').evaluate((element) => element.inert), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(
    await page
      .locator('#business-navigation')
      .evaluate((element) => element.contains(document.activeElement)),
    true,
  );
  await page.keyboard.press('Escape');
  await expect(menuTrigger).toBeFocused();
  await expect(page.locator('#business-navigation')).toHaveAttribute('inert', '');
  assert.equal(await page.locator('.app-main').evaluate((element) => element.inert), false);
  await menuTrigger.click();
  await page.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  await page.waitForURL('**/login');
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await page.waitForURL('**/app');
  await page.goto(base);
  await page.getByRole('heading', { name: /Menos desorden/ }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Landing móvil con desbordamiento',
  );
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/landing-mobile.png',
    fullPage: true,
  });
  assert.deepEqual(errors, [], 'El navegador no debe emitir errores de JavaScript.');
  console.log(
    'OK: landing y formularios escritorio/móvil, registro con verificación y sin sesión anticipada, sesión, configuración por empresa, agencia y delivery con calendarios diferentes, D1 antes de wa.me, sin popup automático y botón manual, cierre sin envío, recarga sin duplicados, cobertura y tarifa opcional, estados, fecha única por proximidad y limpieza en escritorio/móvil, filtros combinados, mensajes de campo, próxima fecha explícita, foco/inert/Escape en diálogo y menú, historial de etiquetas con fixture UI de 126 filas y navegación. Sin errores JavaScript ni desbordamientos.',
  );
} catch (e) {
  await capture(page, {
    animations: 'disabled',
    timeout: 60000,
    path: 'test-results/browser-failure.png',
    fullPage: true,
  }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
