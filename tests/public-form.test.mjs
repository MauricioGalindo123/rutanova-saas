import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nationalWhatsAppInput,
  displayPublicWhatsApp,
  publicShipmentReceipt,
} from '../shared/public-form.ts';
import { DEMO_PROFILES } from '../shared/demo.ts';

test('WhatsApp público admite pegado con prefijo peruano y conserva el número nacional', () => {
  for (const input of [
    '999222333',
    '999 222-333',
    '+51 999 222 333',
    '0051 999222333',
    '51999222333',
    '  +51 (999) 222-333  ',
  ]) {
    assert.equal(nationalWhatsAppInput(input), '999222333', input);
    assert.equal(displayPublicWhatsApp(input), '+51 999222333', input);
  }
  assert.equal(nationalWhatsAppInput(''), '');
  assert.equal(displayPublicWhatsApp(undefined), '');
  assert.equal(displayPublicWhatsApp(null), '');
});

test('normalizar y mostrar WhatsApp repetidamente no duplica el código de país', () => {
  const input = '+51 999222333';
  const national = nationalWhatsAppInput(input);
  assert.equal(nationalWhatsAppInput(national), national);
  assert.equal(nationalWhatsAppInput(displayPublicWhatsApp(national)), national);
  assert.equal(displayPublicWhatsApp(displayPublicWhatsApp(national)), input);
  assert.equal(nationalWhatsAppInput('1234567890123456789012345').length, 20);
  assert.equal(displayPublicWhatsApp('1234567'), '1234567');
});

test('la normalización conserva los ceros de los perfiles DEMO sin sustituirlos por datos reales', () => {
  for (const profile of DEMO_PROFILES) {
    assert.equal(nationalWhatsAppInput(profile.phone), '000000000');
    assert.equal(nationalWhatsAppInput('+51 ' + profile.phone), profile.phone);
    assert.equal(displayPublicWhatsApp(profile.phone), '+51 000000000');
  }
});

test('el recibo público sólo conserva su lista permitida de campos y no muta la respuesta', () => {
  const input = {
    reference: 'RN-SYNTHETIC-RECEIPT',
    recipientName: 'Destinatario sintético',
    phone: '999222333',
    scheduledDate: '2026-11-02',
    deliveryMethod: 'delivery',
    carrierName: 'Transportista sintético',
    agencyName: 'Agencia sintética',
    agencyAddress: 'Dirección sintética de agencia',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    deliveryAddress: 'Dirección ficticia 123',
    deliveryReference: 'Referencia ficticia',
    documentType: 'RUC',
    documentNumber: '20123456789',
    deliveryFeeCents: 0,
    feeCents: 1250,
    selectionToken: 'synthetic-provider-token',
    agencySelectionToken: 'synthetic-signed-token',
    formToken: 'synthetic-form-token',
    turnstileToken: 'synthetic-turnstile-token',
    tenantId: 'synthetic-tenant',
    idempotencyKey: 'synthetic-retry-key',
    session: { token: 'synthetic-session' },
  };
  const original = structuredClone(input);
  assert.deepEqual(publicShipmentReceipt(input), {
    reference: input.reference,
    recipientName: input.recipientName,
    phone: input.phone,
    scheduledDate: input.scheduledDate,
    carrierName: input.carrierName,
    agencyName: input.agencyName,
    agencyAddress: input.agencyAddress,
    department: input.department,
    province: input.province,
    district: input.district,
    deliveryAddress: input.deliveryAddress,
    deliveryReference: input.deliveryReference,
    deliveryMethod: 'delivery',
  });
  assert.deepEqual(input, original);
  assert.doesNotMatch(
    JSON.stringify(publicShipmentReceipt(input)),
    /20123456789|Cents|Token|synthetic-tenant|synthetic-session|synthetic-retry-key/,
  );
});

test('recibo mínimo válido no inventa campos ni acepta objetos o tipos de entrega desconocidos', () => {
  assert.deepEqual(publicShipmentReceipt({ reference: 'RN-MINIMAL' }), {
    reference: 'RN-MINIMAL',
  });
  assert.deepEqual(
    publicShipmentReceipt({
      reference: 'RN-INCOMPLETE',
      recipientName: { html: 'no se debe copiar' },
      phone: 999222333,
      deliveryMethod: 'unknown',
      scheduledDate: null,
      agencyAddress: null,
      district: '',
    }),
    { reference: 'RN-INCOMPLETE', district: '' },
  );
  assert.equal(
    publicShipmentReceipt({ reference: 'RN-AGENCY', deliveryMethod: 'agency' }).deliveryMethod,
    'agency',
  );
});

test('una confirmación mal formada no genera un recibo de éxito', () => {
  for (const value of [
    null,
    undefined,
    'RN-INVALID',
    [],
    {},
    { reference: null },
    { reference: 123 },
    { reference: {} },
    { reference: '' },
    { reference: ' \n\t ' },
    { reference: 'R'.repeat(121) },
  ])
    assert.throws(() => publicShipmentReceipt(value), /Reintenta sin cambiar tus datos/);
  assert.equal(publicShipmentReceipt({ reference: 'R'.repeat(120) }).reference.length, 120);
});
