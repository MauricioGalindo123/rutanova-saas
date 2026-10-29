import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw new Error('Las pruebas de navegador solo están habilitadas para una instancia local.');
mkdirSync('test-results', { recursive: true });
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
    list.shipments.some((row) => message.includes(row.reference)),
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
  await page.screenshot({ path: 'test-results/landing-desktop.png', fullPage: true });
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
  const customer = await context.newPage();
  // Simulate popup blocking; the visible fallback must remain usable after saving.
  await customer.addInitScript(() => {
    window.__rutanovaOpenCalls = [];
    window.open = (url) => {
      window.__rutanovaOpenCalls.push(String(url));
      return null;
    };
  });
  customer.setDefaultTimeout(30000);
  await customer.goto(base + '/form/' + me.tenant.slug);
  await customer.locator('[name=recipientName]').fill('Destinatario Navegador');
  await customer.locator('[name=phone]').fill('999222333');
  await customer.getByLabel('Método de entrega', { exact: true }).selectOption('shalom');
  assert.equal(
    await customer.getByLabel('Método de entrega', { exact: true }).locator('option').count(),
    3,
  );
  await customer.getByLabel('Departamento', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Provincia', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Distrito', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Agencia de destino', { exact: true }).selectOption('demo-shalom');
  const blockedDay = await calendarDay(customer, limaDate());
  assert.equal(
    await blockedDay.isDisabled(),
    true,
    'La fecha bloqueada por agencia debe verse deshabilitada.',
  );
  await customer.getByRole('button', { name: 'Selecciona tu fecha de despacho' }).click();
  await selectDate(customer, limaDate(2));
  await customer.getByLabel('Método de entrega', { exact: true }).selectOption('delivery');
  assert.equal(await customer.getByLabel('Agencia de destino', { exact: true }).count(), 0);
  assert.equal(
    await customer.locator('[name=scheduledDate]').inputValue(),
    '',
    'Cambiar de modalidad limpia la fecha.',
  );
  assert.equal(
    await customer.getByLabel('Departamento', { exact: true }).inputValue(),
    '',
    'Cambiar modalidad limpia la ubicación.',
  );
  await customer.getByLabel('Método de entrega', { exact: true }).selectOption('shalom');
  await customer.getByLabel('Departamento', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Provincia', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Distrito', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Agencia de destino', { exact: true }).selectOption('demo-shalom');
  await selectDate(customer, limaDate(2));
  await customer.locator('[name=privacyAccepted]').check();
  await customer.getByRole('button', { name: 'Registrar envío' }).click();
  await customer.getByRole('heading', { name: '¡Envío registrado!' }).waitFor();
  await customer.screenshot({ path: 'test-results/public-form-success.png', fullPage: true });
  const reference = await customer.locator('.reference-box strong').innerText();
  const calls = await customer.evaluate(() => window.__rutanovaOpenCalls);
  assert.equal(calls.length, 1);
  assert.ok(new URL(calls[0]).searchParams.get('text').includes(reference));
  const fallback = customer.getByRole('link', { name: 'Enviar resumen por WhatsApp', exact: true });
  const popupPromise = context.waitForEvent('page');
  await fallback.click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.close();
  assert.equal(interceptedMessages.length, 1);
  await customer.reload();
  await customer.getByText(reference, { exact: true }).waitFor();
  assert.equal((await (await context.request.get(base + '/api/shipments')).json()).total, 1);
  await customer.getByRole('button', { name: 'Registrar otro destinatario' }).click();
  await customer.locator('[name=recipientName]').fill('Destinatario Delivery Navegador');
  await customer.locator('[name=phone]').fill('999555666');
  await customer.getByLabel('Método de entrega', { exact: true }).selectOption('delivery');
  assert.equal(await customer.getByLabel('Agencia de destino', { exact: true }).count(), 0);
  assert.equal(await customer.getByLabel('Departamento', { exact: true }).inputValue(), '');
  await customer.getByLabel('Departamento', { exact: true }).selectOption('Lima');
  await customer.getByLabel('Provincia', { exact: true }).selectOption('Lima');
  await customer.getByLabel('Distrito', { exact: true }).selectOption('Miraflores');
  assert.deepEqual(
    await customer.getByLabel('Distrito', { exact: true }).locator('option').allTextContents(),
    ['Selecciona un distrito', 'Miraflores'],
  );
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
  await customer.screenshot({ path: 'test-results/public-delivery-mobile.png', fullPage: true });
  await customer.locator('[name=privacyAccepted]').check();
  await customer.getByRole('button', { name: 'Registrar envío', exact: true }).click();
  await customer.getByRole('heading', { name: '¡Envío registrado!' }).waitFor();
  const deliveries = await (
    await context.request.get(base + '/api/shipments?deliveryMethod=delivery')
  ).json();
  assert.equal(deliveries.total, 1);
  assert.equal(deliveries.shipments[0].scheduledDate, limaDate());
  assert.equal(deliveries.shipments[0].deliveryFeeCents, null);
  assert.equal((await (await context.request.get(base + '/api/shipments')).json()).total, 2);
  await page.goto(base + '/app/envios');
  await page.getByRole('button', { name: /Destinatario Navegador/ }).click();
  await page.getByRole('dialog').waitFor();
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
  await page.screenshot({ path: 'test-results/shipments-date-desktop.png', fullPage: true });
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
  await page.screenshot({ path: 'test-results/shipments-date-mobile.png', fullPage: true });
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
  await page.screenshot({ path: 'test-results/dashboard-desktop.png', fullPage: true });
  for (const route of [
    'formularios',
    'transportistas',
    'etiquetas',
    'exportaciones',
    'estadisticas',
    'usuarios',
    'suscripcion',
  ]) {
    await page.goto(base + '/app/' + route);
    await page.locator('.page-title h1').waitFor();
    assert.ok((await page.locator('body').innerText()).length > 100);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '/app');
  await page.getByRole('heading', { name: /Hola, Responsable/ }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    false,
    'Dashboard móvil con desbordamiento',
  );
  await page.screenshot({ path: 'test-results/dashboard-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Abrir menú', exact: true }).click();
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
  await page.screenshot({ path: 'test-results/landing-mobile.png', fullPage: true });
  assert.deepEqual(errors, [], 'El navegador no debe emitir errores de JavaScript.');
  console.log(
    'OK: landing y formularios escritorio/móvil, registro, sesión, configuración por empresa, agencia y delivery con calendarios diferentes, D1 antes de wa.me, popup bloqueado y botón manual, cierre sin envío, recarga sin duplicados, cobertura y tarifa opcional, estados, fecha única por proximidad y limpieza en escritorio/móvil, filtros combinados y navegación. Sin errores JavaScript ni desbordamientos.',
  );
} catch (e) {
  await page
    .screenshot({ path: 'test-results/browser-failure.png', fullPage: true })
    .catch(() => {});
  throw e;
} finally {
  await browser.close();
}
