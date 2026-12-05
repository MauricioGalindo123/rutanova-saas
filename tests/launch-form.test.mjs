import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedRecipientDocuments,
  recipientDocumentError,
  validBuyerWhatsApp,
  validRecipientName,
} from '../shared/shipment-input.ts';
import { LIMA_DISTRICTS, limaCoverage, coverageKey } from '../shared/delivery-coverage.ts';
import { defaultFulfillment, fulfillmentSchema, deliveryFee } from '../shared/fulfillment.ts';
test('comprador: WhatsApp Perú y nombre válidos controlan progresión sin servicios externos', () => {
  for (const phone of ['999222333', '924868826']) assert.ok(validBuyerWhatsApp(phone));
  for (const phone of [
    '',
    '999',
    '000000000',
    '899222333',
    '51999222333',
    '9992223330',
    'abcdefghi',
  ])
    assert.equal(validBuyerWhatsApp(phone), false);
  assert.ok(validRecipientName('María de los Ángeles'));
  for (const name of ['', '12', '12345', ' '.repeat(10)])
    assert.equal(validRecipientName(name), false);
});
test('documentos: DNI8 obligatorio Shalom; Marvisur permite documentos documentados; delivery no los exige', () => {
  assert.deepEqual(allowedRecipientDocuments('shalom'), ['DNI']);
  assert.deepEqual(allowedRecipientDocuments('marvisur'), ['DNI', 'CE', 'PASAPORTE']);
  for (const carrier of ['shalom', 'marvisur']) {
    assert.ok(recipientDocumentError(carrier));
    for (const number of ['', '123', '1234567a', '123456789'])
      assert.ok(recipientDocumentError(carrier, 'DNI', number));
    assert.equal(recipientDocumentError(carrier, 'DNI', '12345678'), null);
    assert.ok(recipientDocumentError(carrier, 'RUC', '20123456789'));
  }
  assert.ok(recipientDocumentError('shalom', 'PASAPORTE', 'AB123456'));
  assert.equal(recipientDocumentError('marvisur', 'CE', '123456789'), null);
  assert.equal(recipientDocumentError('marvisur', 'PASAPORTE', 'AB123456'), null);
  assert.ok(recipientDocumentError('marvisur', 'PASAPORTE', 'AB@12345'));
  assert.equal(recipientDocumentError('delivery'), null);
  assert.deepEqual(allowedRecipientDocuments('olva'), []);
  assert.equal(
    recipientDocumentError('olva'),
    null,
    'No se inventa un documento obligatorio para Olva.',
  );
});
test('cobertura Lima43 es opcional, excluye Callao, preserva IDs/tarifas y otras regiones', () => {
  assert.equal(LIMA_DISTRICTS.length, 43);
  assert.equal(new Set(LIMA_DISTRICTS).size, 43);
  const baseline = defaultFulfillment();
  assert.deepEqual(baseline.delivery.zones, []);
  const old = {
    id: 'historical',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    feeCents: 0,
  };
  const other = {
    id: 'aqp',
    department: 'Arequipa',
    province: 'Arequipa',
    district: 'Cayma',
    feeCents: 1200,
  };
  const zones = limaCoverage([old, other]);
  assert.equal(zones.length, 44);
  assert.deepEqual(
    zones.find((z) => z.id === 'historical'),
    old,
  );
  assert.deepEqual(
    zones.find((z) => z.id === 'aqp'),
    other,
  );
  assert.equal(
    zones.some((z) => /callao|bellavista|ventanilla|mi peru/i.test(coverageKey(z))),
    false,
  );
  assert.deepEqual(limaCoverage(zones), zones);
  assert.equal(new Set(zones.map(coverageKey)).size, 44);
  assert.equal(limaCoverage([], ['Miraflores', 'Barranco']).length, 2);
  assert.throws(() => limaCoverage([], ['Callao']));
});
test('tarifa plana interna igual para toda cobertura, no convierte null en cero ni altera las tarifas de zona', () => {
  const config = defaultFulfillment();
  config.delivery.zones = limaCoverage([]);
  config.delivery.enabled = true;
  for (const fee of [null, 0, 2000]) {
    config.delivery.flatRate = { enabled: true, feeCents: fee };
    assert.equal(fulfillmentSchema.safeParse(config).success, fee !== null);
    if (fee !== null)
      assert.ok(config.delivery.zones.every((z) => deliveryFee(config.delivery, z) === fee));
  }
  config.delivery.flatRate.enabled = false;
  assert.equal(deliveryFee(config.delivery, config.delivery.zones[0]), null);
  config.delivery.zones[0].feeCents = 0;
  assert.equal(deliveryFee(config.delivery, config.delivery.zones[0]), 0);
  assert.equal(deliveryFee(config.delivery, config.delivery.zones[1]), null);
});
