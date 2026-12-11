import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import { chromium, webkit, expect } from '@playwright/test';
import { chooseDeliveryDistrict, chooseDeliveryMethod } from './lib/public-form-browser.mjs';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const url = new URL(process.env.RUTANOVA_BASE_URL || 'http://127.0.0.1:5180');
const origin = url.origin;
assert(
  url.protocol === 'http:' &&
    ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password,
  'Solo servidor local con datos ficticios',
);
const results = [];
for (const { name, engine, options } of [
  { name: 'Chromium', engine: chromium, options: { channel: 'msedge' } },
  { name: 'WebKit', engine: webkit, options: {} },
]) {
  if (process.argv.includes('--webkit') && name !== 'WebKit') continue;
  const browser = await engine.launch({ ...options, headless: true });
  try {
    console.log('Verificando ' + name);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
    });
    await context.route(
      (requestUrl) => requestUrl.origin !== origin,
      (route) => route.abort(),
    );
    const email = 'delivery-precios-' + randomUUID() + '@example.test';
    const password = 'RutaNova_Precios_Ficticios_2026!';
    const fixtureIp = '192.0.2.' + randomInt(1, 255);
    const api = async (method, path, data) => {
      const response = await context.request.fetch(origin + path, {
        method,
        headers: { Origin: origin, 'CF-Connecting-IP': fixtureIp },
        ...(data ? { data } : {}),
        maxRedirects: 0,
      });
      assert(response.ok(), method + ' ' + path + ' HTTP ' + response.status());
      return response.json();
    };
    await api('POST', '/api/register', {
      email,
      password,
      name: 'Operador ficticio',
      businessName: 'Delivery ficticio ' + name,
      phone: '999111222',
      termsAccepted: true,
    });
    const mailbox = await api('GET', '/api/dev/mail');
    const mail = mailbox.messages.find((message) => message.recipient === email);
    const activation = new URL(mail?.url || '');
    assert.equal(activation.origin, origin);
    assert.equal(activation.pathname, '/api/auth/verify-email');
    const verified = await context.request.get(activation.href, { maxRedirects: 0 });
    assert([200, 302, 303].includes(verified.status()));
    await api('POST', '/api/auth/sign-in/email', { email, password });
    const { tenant } = await api('GET', '/api/me');
    const fulfillment = defaultFulfillment();
    fulfillment.whatsapp = { enabled: true, countryCode: '51', number: '999111222' };
    fulfillment.delivery.enabled = true;
    fulfillment.delivery.zones = [
      {
        id: 'prices-miraflores',
        ubigeo: '150122',
        department: 'LIMA',
        province: 'LIMA',
        district: 'MIRAFLORES',
        feeCents: 7200,
      },
      {
        id: 'prices-barranco',
        ubigeo: '150104',
        department: 'LIMA',
        province: 'LIMA',
        district: 'BARRANCO',
        feeCents: 7300,
      },
      {
        id: 'prices-callao',
        ubigeo: '070101',
        department: 'CALLAO',
        province: 'CALLAO',
        district: 'CALLAO',
        feeCents: null,
      },
    ];
    await api('PATCH', '/api/tenant', { fulfillment, enabledCarriers: ['shalom'] });

    const settings = await context.newPage();
    await settings.goto(origin + '/app/configuracion', { waitUntil: 'commit' });
    const section = settings.locator('details[data-settings-section="delivery"]');
    const openSettings = async () => {
      const summary = section.locator(':scope > summary');
      await summary.press('Enter');
      await expect(section).toHaveAttribute('open', '');
    };
    await openSettings();
    const mode = section.getByLabel('Modalidad de cobro', { exact: true });
    const coverage = section.getByLabel('Nombre de la zona de cobertura', { exact: true });
    const announcement = section.getByLabel(/Mensaje de delivery/);
    const publishHours = section.getByRole('checkbox', {
      name: 'Mostrar horario en el formulario público',
    });
    const save = async () => {
      const saved = settings.waitForResponse(
        (response) =>
          response.url() === origin + '/api/tenant' && response.request().method() === 'PATCH',
      );
      saved.catch(() => {});
      await settings.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
      const invalid = await settings
        .locator('.rn-settings-form :is(input, select, textarea):invalid')
        .evaluateAll((fields) =>
          fields.map((field) => ({
            name: field.name,
            type: field.type,
            label: field.closest('label')?.textContent,
            validity: field.validationMessage,
          })),
        );
      assert.deepEqual(invalid, [], 'La configuración contiene campos inválidos');
      const response = await saved;
      assert.equal(response.status(), 200, await response.text());
      await expect(
        settings.getByText('La configuración de tu negocio fue guardada.', { exact: true }),
      ).toBeVisible();
    };
    await expect(mode).toHaveValue('pending');
    const chooseMode = async (value, keys) => {
      await mode.evaluate((element) => {
        window.deliveryModeEvents = [];
        for (const type of ['input', 'change']) {
          element.addEventListener(
            type,
            (event) => {
              window.deliveryModeEvents.push({
                type,
                value: element.value,
                trusted: event.isTrusted,
              });
            },
            { once: true },
          );
        }
        element.scrollIntoView({ block: 'center' });
      });
      for (const key of keys) await mode.press(key);
      await mode.press('Tab');
      const events = await settings.evaluate(() => window.deliveryModeEvents);
      assert(
        events.some((event) => event.trusted && event.type === 'input'),
        'Sin evento input nativo en ' + name + ': ' + JSON.stringify(events),
      );
      assert(
        events.some((event) => event.trusted && event.type === 'change' && event.value === value),
        'Sin cambio nativo a ' + value + ' en ' + name + ': ' + JSON.stringify(events),
      );
      await expect(mode, name + ' ' + JSON.stringify(events)).toHaveValue(value);
    };
    const verifySavedMode = async (value) => {
      await settings.reload({ waitUntil: 'commit' });
      await openSettings();
      await expect(mode).toHaveValue(value);
    };
    await coverage.pressSequentially('Lima y Callao');
    await expect(section.getByText('Delivery — Lima y Callao', { exact: true })).toBeVisible();
    await chooseMode('flat', ['ArrowDown']);
    const flatPrice = section.getByLabel(/Tarifa plana en soles/);
    await settings.getByRole('button', { name: 'Guardar configuración', exact: true }).click();
    await expect(flatPrice).toHaveAttribute('aria-invalid', 'true');
    await flatPrice.pressSequentially('10,50');
    await expect(flatPrice).not.toHaveAttribute('aria-invalid', 'true');
    await expect(section.locator('.rn-settings-section-error')).toHaveCount(0);
    await announcement.pressSequentially('El repartidor te llamará antes de llegar.');
    await expect(announcement).toHaveValue('El repartidor te llamará antes de llegar.');
    await expect(section.locator('.delivery-information')).toContainText(
      'El repartidor te llamará antes de llegar.',
    );
    await section.getByLabel(/Inicio de entregas/).fill('14:00');
    await section.getByLabel(/Fin de entregas/).fill('20:00');
    await publishHours.check();
    await expect(section.locator('.delivery-information')).toContainText(
      'El repartidor te llamará antes de llegar.',
    );
    await save();
    await verifySavedMode('flat');
    await expect(coverage).toHaveValue('Lima y Callao');
    await expect(section.getByLabel(/Tarifa plana en soles/)).toHaveValue('10.5');

    const buyer = await context.newPage();
    const card = buyer.locator('.delivery-information');
    const phone = buyer.locator('[name=phone]');
    const nameInput = buyer.locator('[name=recipientName]');
    const rememberBox = buyer.getByRole('checkbox', { name: /^Recordar mis datos por 30 días/ });
    const openDelivery = async () => {
      await buyer.goto(origin + '/form/' + tenant.slug, { waitUntil: 'commit' });
      await expect(
        buyer.getByRole('heading', { name: 'Agenda tu envío', exact: true }),
      ).toBeVisible({ timeout: 15000 });
      await expect(nameInput).toBeHidden();
      await phone.click();
      await phone.pressSequentially('99922233');
      await expect(nameInput).toBeHidden();
      await phone.press('3');
      await phone.press('Backspace');
      await expect(nameInput).toBeHidden();
      await buyer.keyboard.insertText('3');
      await expect(phone).toBeFocused();
      await expect(phone).toHaveValue('999222333');
      await expect(nameInput).toBeVisible();
      await nameInput.fill('Comprador ficticio');
      await chooseDeliveryMethod(buyer, 'delivery');
      await chooseDeliveryDistrict(buyer, 'MIRAFLORES');
      await expect(card).toBeVisible();
      assert(await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };
    await openDelivery();
    await expect(card).toContainText('Costo de entrega: S/ 10.50');
    await expect(buyer.locator('.pf-delivery-coverage')).toHaveText('(Lima y Callao)');
    await expect(card).toContainText('Horario aproximado de entrega: 2:00 p. m. a 8:00 p. m.');
    await expect(card).toContainText('El repartidor te llamará antes de llegar.');
    await chooseDeliveryDistrict(buyer, 'BARRANCO');
    await expect(card).toContainText('Costo de entrega: S/ 10.50');
    await chooseDeliveryDistrict(buyer, 'CALLAO');
    await expect(card).toContainText('Costo de entrega: S/ 10.50');
    await expect(buyer.locator('input[type="time"]')).toHaveCount(0);
    await buyer.getByLabel('Dirección de entrega', { exact: true }).fill('Dirección ficticia 123');
    await buyer
      .getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true })
      .click();
    const nextDay = buyer.locator('button[data-date]:enabled').first();
    const date = await nextDay.getAttribute('data-date');
    await nextDay.click();
    await expect(buyer.locator('[name=scheduledDate]')).toHaveValue(date);
    await buyer.locator('[name=privacyAccepted]').check();
    await expect(rememberBox).not.toBeChecked();
    await rememberBox.check();
    await buyer.getByText('Agregar una nota (opcional)', { exact: true }).click();
    await buyer.locator('[name=notes]').fill('Instrucción de entrega de prueba');
    const savedOrder = buyer.waitForResponse(
      (response) => response.url().endsWith('/shipments') && response.request().method() === 'POST',
    );
    await buyer.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
    const orderResponse = await savedOrder;
    assert.equal(
      orderResponse.request().postDataJSON().rememberCustomer,
      true,
      'El consentimiento debe llegar al Worker.',
    );
    assert.equal(
      (await orderResponse.json()).customerRemembered,
      true,
      'El Worker debe guardar el consentimiento.',
    );
    const cookieFlags = (await orderResponse.headerValues('set-cookie')).flatMap((value) =>
      value.split(';').slice(1),
    );
    await expect(buyer.getByRole('heading', { name: '¡Envío registrado!' })).toBeVisible();
    await expect(buyer.locator('.pf-receipt')).toContainText('2:00 p. m. a 8:00 p. m.');
    const whatsapp = await buyer
      .getByRole('link', { name: 'Enviar resumen por WhatsApp' })
      .getAttribute('href');
    assert.match(
      new URL(whatsapp).searchParams.get('text'),
      /Horario aproximado de entrega: 2:00 p\. m\. a 8:00 p\. m\./,
    );

    assert(!new URL(whatsapp).searchParams.get('text').match(/\n\s*\n/));
    const memoryUrl = origin + '/api/public/' + tenant.slug + '/customer-memory';
    const [permission] = (await context.cookies(memoryUrl)).filter(
      (cookie) => cookie.name === 'rutanova-customer-local',
    );
    assert(
      permission?.httpOnly &&
        cookieFlags.some((flag) => flag.trim() === 'SameSite=Strict') &&
        permission.path === '/api/public/' + tenant.slug,
      JSON.stringify({
        flags: cookieFlags,
        browser: name,
        stored: permission && {
          httpOnly: permission.httpOnly,
          sameSite: permission.sameSite,
          pathMatches: permission.path === '/api/public/' + tenant.slug,
        },
      }),
    );
    assert.equal(
      await buyer.evaluate(() => document.cookie.includes('rutanova-customer-local')),
      false,
    );
    const publishedPreferences = async (number) =>
      api('POST', '/api/public/' + tenant.slug + '/customer-memory', { phone: number });
    assert.equal(
      (await publishedPreferences('999222333')).profile.common.recipientName,
      'Comprador ficticio',
    );
    const restart = async (number) => {
      await buyer.getByRole('button', { name: 'Registrar otro envío' }).click();
      await phone.pressSequentially(number);
    };
    const confirmDelivery = async () => {
      await buyer
        .getByRole('button', { name: 'Ir a la próxima fecha disponible', exact: true })
        .click();
      await buyer.locator('button[data-date]:enabled').first().click();
      await buyer.locator('[name=privacyAccepted]').check();
      if (await rememberBox.count()) await rememberBox.check();
      await buyer.getByRole('button', { name: 'Agendar y ver resumen', exact: true }).click();
      await expect(buyer.getByRole('heading', { name: '¡Envío registrado!' })).toBeVisible();
    };
    await restart('999222333');
    await expect(nameInput).toHaveValue('Comprador ficticio');
    await expect(buyer.locator('[name=deliveryAddress]')).toHaveValue('Dirección ficticia 123');
    await expect(buyer.locator('[name=scheduledDate]')).toHaveValue('');
    await nameInput.fill('Comprador actualizado');
    await confirmDelivery();
    await restart('999222334');
    await expect(nameInput).toHaveValue('');
    await nameInput.fill('Segunda compradora');
    await chooseDeliveryMethod(buyer, 'delivery');
    await chooseDeliveryDistrict(buyer, 'BARRANCO');
    await buyer.locator('[name=deliveryAddress]').fill('Dirección segunda 456');
    await buyer.getByText('Agregar una nota (opcional)', { exact: true }).click();
    await buyer.locator('[name=notes]').fill('Nota exclusiva de delivery');
    await chooseDeliveryMethod(buyer, 'shalom');
    await expect(buyer.locator('[name=notes]')).toHaveCount(0);
    await expect(buyer.getByRole('combobox', { name: 'Busca tu ciudad o agencia' })).toBeVisible();
    await expect(buyer.getByText('Filtros avanzados', { exact: true })).toHaveCount(0);
    await chooseDeliveryMethod(buyer, 'delivery');
    await chooseDeliveryDistrict(buyer, 'BARRANCO');
    await expect(buyer.locator('[name=notes]')).toHaveValue('');
    await confirmDelivery();
    await restart('999222333');
    await expect(nameInput).toHaveValue('Comprador actualizado');
    await browser.newContext().then(async (other) => {
      try {
        const response = await other.request.post(memoryUrl, {
          headers: { Origin: origin },
          data: { phone: '999222333' },
        });
        assert.deepEqual(await response.json(), { available: false });
      } finally {
        await other.close();
      }
    });
    assert.equal(
      (await publishedPreferences('999222334')).profile.common.recipientName,
      'Segunda compradora',
    );
    await buyer.getByRole('link', { name: 'Solicitudes sobre tus datos' }).click();
    await buyer.getByRole('button', { name: 'Olvidar datos guardados' }).click();
    await expect(
      buyer.getByRole('status').filter({ hasText: 'Datos guardados olvidados' }),
    ).toBeVisible();
    assert.deepEqual(await publishedPreferences('999222333'), { available: false });
    assert.deepEqual(await publishedPreferences('999222334'), { available: false });

    await chooseMode('district', ['ArrowDown']);
    await section.getByLabel(/Precio en S\/ · MIRAFLORES/).pressSequentially('25');
    await section.getByLabel(/Precio en S\/ · BARRANCO/).pressSequentially('0');
    await section
      .getByLabel('Precio en S/ · CALLAO, CALLAO', { exact: true })
      .pressSequentially('30');
    await publishHours.uncheck();
    await save();
    await verifySavedMode('district');
    await expect(section.getByLabel(/Precio en S\/ · MIRAFLORES/)).toHaveValue('25');
    await expect(section.getByLabel(/Precio en S\/ · BARRANCO/)).toHaveValue('0');
    await openDelivery();
    await expect(card).toContainText('Costo de entrega: S/ 25.00');
    await expect(card).not.toContainText('Horario aproximado');
    await chooseDeliveryDistrict(buyer, 'BARRANCO');
    await expect(card).toContainText('Delivery gratis');
    await expect(card).not.toContainText('S/ 0.00');

    await chooseMode('pending', ['Home']);
    await announcement.fill('');
    await coverage.selectText();
    await coverage.press('Backspace');
    await save();
    await verifySavedMode('pending');
    await openDelivery();
    await expect(buyer.locator('.pf-delivery-coverage')).toHaveText('(Distritos de Lima y Callao)');
    await expect(card).toContainText('Costo de delivery por confirmar');
    await expect(card).not.toContainText('S/');
    console.log(name + ': tarifas, horario, mensaje y WhatsApp verificados.');
    results.push({
      browser: name,
      width: 390,
      confirmed: [
        'flat',
        'district',
        'free',
        'pending',
        'message',
        'window',
        'coverage-name',
        'date-only',
        'receipt-hours',
        'whatsapp-input',
        'multiple-buyers-actual-worker',
        'privacy-revocation',
        'delivery-only-notes',
      ],
    });
  } finally {
    await browser.close();
  }
}
console.log(JSON.stringify(results));
