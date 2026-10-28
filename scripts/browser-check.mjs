import { chromium } from '@playwright/test';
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
const page = await context.newPage();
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
  const customer = await context.newPage();
  customer.setDefaultTimeout(30000);
  await customer.goto(base + '/form/' + me.tenant.slug);
  await customer.locator('[name=recipientName]').fill('Destinatario Navegador');
  await customer.locator('[name=phone]').fill('999222333');
  await customer.getByLabel('Departamento', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Provincia', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Distrito', { exact: true }).selectOption({ index: 1 });
  await customer.getByLabel('Transportista', { exact: true }).selectOption('shalom');
  await customer.getByLabel('Agencia de destino', { exact: true }).selectOption('demo-shalom');
  await customer.locator('[name=privacyAccepted]').check();
  await customer.getByRole('button', { name: 'Enviar mis datos' }).click();
  await customer.getByRole('heading', { name: '¡Datos recibidos!' }).waitFor();
  await customer.screenshot({ path: 'test-results/public-form-success.png', fullPage: true });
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
  await page.getByText('Destinatario Navegador', { exact: true }).waitFor();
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
    'OK: landing escritorio/móvil, registro, sesión, formulario público, guardado D1, estado, configuración, navegación, cierre y nuevo inicio de sesión. Sin errores JavaScript ni desbordamientos.',
  );
} catch (e) {
  await page
    .screenshot({ path: 'test-results/browser-failure.png', fullPage: true })
    .catch(() => {});
  throw e;
} finally {
  await browser.close();
}
