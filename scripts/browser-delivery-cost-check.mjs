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
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const base = process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Solo pruebas locales aisladas con datos sintéticos.');
const notice =
  'Costo de delivery por confirmar. El negocio te informará el costo de entrega según tu dirección.';
const pending = 'Costo del delivery: pendiente de confirmación por el negocio';
const config = defaultFulfillment();
config.whatsapp = { enabled: true, countryCode: '51', number: '999444555' };
config.delivery.enabled = true;
config.delivery.zones = [
  { id: 'unknown', department: 'Lima', province: 'Lima', district: 'Miraflores', feeCents: null },
  { id: 'zero', department: 'Lima', province: 'Lima', district: 'Barranco', feeCents: 0 },
  {
    id: 'configured',
    department: 'Lima',
    province: 'Lima',
    district: 'Santiago de Surco',
    feeCents: 1250,
  },
];
const report = {
  localOnly: true,
  realBackendAndD1: true,
  realTurnstileProvider: false,
  realMessagesSent: 0,
  cases: [],
  passed: false,
};
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext();
const errors = [];
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
await context.route('https://wa.me/**', (route) => route.abort());
let index = 0;
async function check(response, status = 200) {
  assert.equal(response.status(), status, 'Respuesta HTTP inesperada.');
  return response.json();
}
async function withoutPrices(page) {
  assert.doesNotMatch(
    await page.locator('body').innerText(),
    /S\/|\bPEN\b|\bUSD\b|\d+[.,]\d{2}|Tarifa de (?:entrega|delivery)/i,
  );
  assert.equal(
    await page.locator('input[name*=fee i], input[name*=price i], input[name*=cost i]').count(),
    0,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    'Desbordamiento horizontal',
  );
}
try {
  await context.setExtraHTTPHeaders({ 'CF-Connecting-IP': '198.18.200.1' });
  const email = 'delivery-cost-' + randomUUID() + '@example.test';
  const password = 'Synthetic_Delivery_Cost_2026!';
  const registered = await check(
    await context.request.post(base + '/api/register', {
      headers: { Origin: base },
      data: {
        name: 'Operador sintético',
        businessName: 'Negocio sintético de delivery',
        phone: '999111222',
        email,
        password,
        termsAccepted: true,
      },
    }),
    201,
  );
  assert.equal(registered.requiresVerification, true);
  const mailbox = await check(await context.request.get(base + '/api/dev/mail'));
  const mail = mailbox.messages.find(
    (item) => item.recipient === email && new URL(item.url).pathname === '/api/auth/verify-email',
  );
  assert.ok(mail, 'Activación local requerida.');
  await context.request.get(mail.url);
  await check(
    await context.request.post(base + '/api/auth/sign-in/email', {
      headers: { Origin: base },
      data: { email, password },
    }),
  );
  const me = await check(await context.request.get(base + '/api/me'));
  await check(
    await context.request.patch(base + '/api/tenant', {
      headers: { Origin: base },
      data: { fulfillment: config },
    }),
  );
  const publicConfig = await check(
    await context.request.get(base + '/api/public/' + me.tenant.slug),
  );
  for (const zone of publicConfig.tenant.fulfillment.delivery.zones)
    assert.equal(Object.hasOwn(zone, 'feeCents'), false);
  const date = new Date(Date.now() - 5 * 60 * 60 * 1000);
  date.setUTCDate(date.getUTCDate() + 1);
  const scheduled = date.toISOString().slice(0, 10);
  mkdirSync('test-results', { recursive: true });
  for (const [view, width, height] of [
    ['desktop', 1440, 1000],
    ['mobile', 390, 844],
  ]) {
    for (const zone of config.delivery.zones) {
      ++index;
      await context.setExtraHTTPHeaders({ 'CF-Connecting-IP': '198.18.200.' + (index + 1) });
      const page = await context.newPage();
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => {
        window.open = () => null;
      });
      await page.goto(base + '/form/' + me.tenant.slug);
      await page.locator('[name=phone]').fill('999222333');
      await page.locator('[name=recipientName]').fill('Destinatario sintético ' + index);
      await chooseDeliveryMethod(page, 'delivery');
      await expect(page.getByText(notice, { exact: true })).toBeVisible();
      await withoutPrices(page);
      await chooseDeliveryDistrict(page, zone.district);
      await page.locator('[name=deliveryAddress]').fill('Dirección sintética 123');
      await page.locator('[name=deliveryReference]').fill('Referencia sintética');
      await page
        .getByRole('button', { name: 'Selecciona tu fecha de entrega', exact: true })
        .click();
      let day = page.locator('[data-date="' + scheduled + '"]');
      for (let month = 0; month < 13 && (await day.count()) === 0; month++)
        await page.getByRole('button', { name: 'Mes siguiente', exact: true }).click();
      await day.click();
      await expect(page.locator('[name=scheduledDate]')).toHaveValue(scheduled);
      await page.locator('[name=privacyAccepted]').check();
      await withoutPrices(page);
      if (zone.id === 'zero')
        await page.screenshot({
          path: 'test-results/delivery-cost-form-' + view + '.png',
          fullPage: true,
        });
      const path = '/api/public/' + me.tenant.slug + '/shipments';
      const responsePromise = page.waitForResponse(
        (r) => new URL(r.url()).pathname === path && r.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      const response = await responsePromise;
      const result = await check(response, 201);
      const submitted = response.request().postDataJSON();
      assert.equal(Object.hasOwn(submitted, 'feeCents'), false);
      assert.equal(Object.hasOwn(submitted, 'deliveryFeeCents'), false);
      assert.equal(Object.hasOwn(result.shipment, 'deliveryFeeCents'), false);
      await page.getByRole('heading', { name: '¡Envío registrado!', exact: true }).waitFor();
      await expect(page.getByText(pending, { exact: true })).toBeVisible();
      await withoutPrices(page);
      assert.ok(result.whatsapp.message.includes('📦 NUEVO ENVÍO (DELIVERY)'));
      assert.ok(!result.whatsapp.message.includes(pending));
      assert.doesNotMatch(result.whatsapp.message, /S\/|12[.,]50|0[.,]00/);
      const link = new URL(
        await page
          .getByRole('link', { name: 'Enviar resumen por WhatsApp', exact: true })
          .getAttribute('href'),
      );
      assert.equal(link.searchParams.get('text'), result.whatsapp.message);
      await page.getByText('Ver resumen registrado', { exact: true }).click();
      await expect(page.locator('.v2-summary-preview')).toContainText('🏠 Dirección sintética 123');
      await expect(page.locator('.v2-summary-preview')).not.toContainText(pending);
      if (zone.id === 'zero')
        await page.screenshot({
          path: 'test-results/delivery-cost-confirmation-' + view + '.png',
          fullPage: true,
        });
      const saved = (
        await check(await context.request.get(base + '/api/shipments/' + result.shipment.id))
      ).shipment;
      assert.equal(saved.deliveryFeeCents, zone.feeCents);
      assert.equal(saved.deliveryAddress, submitted.deliveryAddress);
      assert.equal(saved.deliveryReference, submitted.deliveryReference);
      assert.equal(saved.scheduledDate, scheduled);
      const recovered = await check(
        await context.request.get(base + '/api/shipments/' + saved.id + '/whatsapp'),
      );
      assert.equal(recovered.message, result.whatsapp.message);
      await page.reload();
      await expect(page.getByText(pending, { exact: true })).toBeVisible();
      await withoutPrices(page);
      await page.getByRole('button', { name: 'Registrar otro envío' }).click();
      assert.equal(await page.getByText(pending, { exact: true }).count(), 0);
      report.cases.push({
        view,
        internalFeeCents: zone.feeCents,
        noPublicPrices: true,
        saved: true,
        pendingConfirmationAndWhatsApp: true,
        reloadedConfirmation: true,
      });
      await page.close();
    }
  }
  const tenant = (await check(await context.request.get(base + '/api/tenant'))).tenant;
  assert.deepEqual(
    tenant.fulfillment.delivery.zones.map((zone) => zone.feeCents),
    [null, 0, 1250],
  );
  assert.deepEqual(errors, []);
  report.passed = true;
} finally {
  await browser.close();
  writeFileSync(
    '.local-backups/browser-delivery-cost-result.json',
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}
