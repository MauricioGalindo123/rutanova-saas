import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';

/** Uses a disposable browser context against the local demo Worker only. */
export async function checkDemoTour(browser, origin, root) {
  const target = new URL(origin);
  assert.equal(target.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
  const cases = [];
  mkdirSync(join(root, 'test-results'), { recursive: true });
  for (const width of [360, 390, 430, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width < 500,
      hasTouch: width < 500,
      acceptDownloads: true,
      serviceWorkers: 'block',
    });
    const apiCalls = [],
      external = [],
      errors = [];
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push('EXTERNAL_REQUEST');
        return route.abort();
      }
      if (url.pathname.startsWith('/api/')) {
        apiCalls.push(url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', () => errors.push('PAGE_ERROR'));
    page.setDefaultTimeout(20000);
    try {
      const response = await page.goto(origin + '/');
      assert.equal(response.status(), 200);
      await expect(
        page.getByRole('heading', { name: 'Del formulario al pedido organizado.', exact: true }),
      ).toBeVisible();
      const preview = page.locator('[data-demo-public-preview]');
      await expect(preview.getByRole('radio')).toHaveCount(3);
      await preview.getByRole('radio', { name: /Shalom/ }).check();
      await preview
        .getByLabel('Busca una ciudad o agencia ficticia', { exact: true })
        .fill('Huancayo');
      await preview
        .getByLabel('Agencia de demostración', { exact: true })
        .selectOption('ficticio-shalom-huancayo');
      await expect(preview.locator('.ds-fictitious-point')).toContainText('Agencia inventada');
      await preview.getByRole('radio', { name: /Marvisur/ }).check();
      await preview
        .getByLabel('Busca una ciudad o agencia ficticia', { exact: true })
        .fill('Arequipa');
      await preview
        .getByLabel('Agencia de demostración', { exact: true })
        .selectOption('ficticio-marvisur-arequipa');
      await expect(preview.locator('.ds-fictitious-point')).toContainText('No acredita cobertura');
      await preview.getByRole('radio', { name: /Delivery propio/ }).check();
      await expect(
        preview.getByText('Costo de delivery por confirmar.', { exact: false }),
      ).toBeVisible();
      const settings = page.locator('[data-demo-settings]');
      await settings
        .getByLabel('Nombre del negocio de ejemplo', { exact: true })
        .selectOption({ label: 'Negocio DEMO Norte' });
      await expect(preview.locator('header')).toContainText('Negocio DEMO Norte');
      await settings.getByLabel('Departamento del ejemplo', { exact: true }).selectOption('15');
      await settings.getByLabel('Provincia del ejemplo', { exact: true }).selectOption('1501');
      await expect(
        settings.getByLabel('Distrito del ejemplo', { exact: true }).locator('option'),
      ).toHaveCount(44);
      await settings.getByLabel('Departamento del ejemplo', { exact: true }).selectOption('07');
      await settings.getByLabel('Provincia del ejemplo', { exact: true }).selectOption('0701');
      await expect(
        settings.getByLabel('Distrito del ejemplo', { exact: true }).locator('option'),
      ).toHaveCount(8);
      await settings.getByLabel('Distrito del ejemplo', { exact: true }).selectOption('070101');
      await settings
        .getByRole('button', { name: 'Agregar distrito al ejemplo', exact: true })
        .click();
      await expect(
        preview
          .getByLabel('Distrito de entrega (ejemplo)', { exact: true })
          .locator('option[value="070101"]'),
      ).toHaveCount(1);
      await settings
        .getByRole('checkbox', { name: 'Mostrar tarifa interna simulada', exact: true })
        .check();
      await settings
        .getByLabel('Tarifa plana interna del ejemplo (S/)', { exact: true })
        .fill('25.50');
      assert.doesNotMatch(await preview.innerText(), /S\s*\/\s*\d|25[.,]50|Tarifa de entrega/);
      await preview
        .getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true })
        .click();
      await preview.locator('button[data-date]:not(:disabled)').first().click();
      await preview.getByRole('button', { name: 'Crear tarjeta de ejemplo', exact: true }).click();
      await expect(page.locator('[data-demo-card="DEMO-RN-004"]')).toHaveCount(1);
      await page
        .getByRole('button', { name: 'Mover DEMO-RN-001 a Preparando', exact: true })
        .click();
      await expect(
        page
          .getByRole('region', { name: 'Etapa de ejemplo: Preparando', exact: true })
          .locator('[data-demo-card="DEMO-RN-001"]'),
      ).toHaveCount(1);
      const [pdfDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Descargar etiqueta PDF', exact: true }).click(),
      ]);
      assert.equal(pdfDownload.suggestedFilename(), 'RutaNova-etiqueta-DEMO.pdf');
      const pdfPath = join(root, 'test-results', 'demo-tour-label-' + width + '.pdf');
      await pdfDownload.saveAs(pdfPath);
      const bytes = readFileSync(pdfPath);
      assert.ok(bytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
      const pdf = await PDFDocument.load(bytes);
      assert.equal(pdf.getPageCount(), 1);
      assert.equal(pdf.getAuthor(), 'RutaNova');
      const [pngDownload] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Descargar QR de ejemplo', exact: true }).click(),
      ]);
      const pngPath = join(root, 'test-results', 'demo-tour-qr-' + width + '.png');
      await pngDownload.saveAs(pngPath);
      assert.equal(readFileSync(pngPath).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      await expect(
        page.getByAltText('QR ficticio de RutaNova; contiene sólo texto DEMO sin enlace', {
          exact: true,
        }),
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
        .toBe(true);
      const calendarTargets = await preview
        .locator('button[data-date]:not(:disabled)')
        .evaluateAll((nodes) =>
          nodes.every(
            (n) =>
              n.getBoundingClientRect().width >= 43.9 && n.getBoundingClientRect().height >= 43.9,
          ),
        );
      assert.equal(calendarTargets, true, 'MOBILE_CALENDAR_TOUCH_TARGET');
      await preview.screenshot({
        path: join(root, 'test-results', 'demo-tour-form-' + width + '.png'),
        animations: 'disabled',
      });
      await page.getByRole('button', { name: 'Reiniciar ejemplo', exact: true }).click();
      await expect(page.locator('[data-demo-card]')).toHaveCount(3);
      await expect(page.locator('[data-demo-card="DEMO-RN-004"]')).toHaveCount(0);
      await expect(
        settings.getByLabel('Nombre del negocio de ejemplo', { exact: true }),
      ).toHaveValue('Tienda DEMO Centro');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: join(root, 'test-results', 'demo-tour-hero-' + width + '.png'),
        animations: 'disabled',
      });
      assert.deepEqual(apiCalls, []);
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      cases.push({
        width,
        allThreeMethods: true,
        geographyAndCallaoSeparate: true,
        calendar: true,
        kanbanInMemory: true,
        pdfAndQrDownloads: true,
        pricesHiddenInPublicExample: true,
        apiRequests: 0,
        noOverflow: true,
      });
    } finally {
      await context.close();
    }
  }
  return cases;
}
