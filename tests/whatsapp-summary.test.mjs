import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShipmentSummary,
  buildWhatsAppUrl,
  shortShipmentDate,
} from '../shared/fulfillment.ts';

const base = {
  reference: 'RN-PRIVATE-REFERENCE',
  recipientName: 'Destinataria de prueba Ñahui',
  phone: '999222333',
  department: 'LIMA',
  province: 'LIMA',
  district: 'MIRAFLORES',
  scheduledDate: '2026-11-23',
  status: 'preparacion',
  documentType: 'DNI',
  documentNumber: '00123456',
  notes: 'Nota administrativa privada',
  deliveryFeeCents: 1250,
};

test('WhatsApp delivery usa el modelo corto, destino real y referencia opcional sin metadatos privados', () => {
  const shipment = {
    ...base,
    deliveryMethod: 'delivery',
    deliveryAddress: 'Dirección ficticia 123',
    deliveryReference: 'Puerta de prueba',
    agencyName: 'Esta agencia no corresponde',
  };
  const before = structuredClone(shipment);
  const message = buildShipmentSummary('Empresa privada', shipment);
  assert.equal(
    message,
    [
      '📦 NUEVO ENVÍO (DELIVERY)',
      '👤 Destinataria de prueba Ñahui',
      '📱 999222333',
      '📍 MIRAFLORES',
      '🏠 Dirección ficticia 123',
      '🗺️ Ref: Puerta de prueba',
      '🚚 Delivery',
      '📅 lunes 23/11',
    ].join('\n'),
  );
  for (const secret of [
    base.reference,
    base.documentNumber,
    base.notes,
    'Empresa privada',
    'preparacion',
    'S/',
    '12.50',
    'Agencia',
  ])
    assert.ok(!message.includes(secret), `No debe incluir ${secret}`);
  assert.deepEqual(shipment, before, 'El resumen no altera el pedido almacenado.');
  const noReference = buildShipmentSummary('Empresa privada', {
    ...shipment,
    deliveryReference: '  ',
  });
  assert.doesNotMatch(noReference, /Ref:/);
  assert.equal(
    new URL(buildWhatsAppUrl('51', '999111222', message)).searchParams.get('text'),
    message,
  );
});

for (const [carrierName, carrier] of [
  ['Shalom', 'Shalom'],
  ['Expreso Marvisur', 'Marvisur'],
  ['Olva Courier', 'Olva Courier'],
  ['OlvaCourier', 'Olva Courier'],
]) {
  test(`WhatsApp ${carrier} conserva su agencia específica y omite información de delivery`, () => {
    const message = buildShipmentSummary('Empresa privada', {
      ...base,
      carrierName,
      agencyName: `Agencia sintética ${carrier}`,
      district: 'HUANCAYO',
      province: 'Huancayo',
      department: 'JUNÍN',
      deliveryMethod: 'agency',
      deliveryAddress: 'Dirección anterior que no corresponde',
      deliveryReference: 'Referencia anterior que no corresponde',
    });
    assert.equal(
      message,
      [
        `📦 NUEVO ENVÍO (${carrier.toUpperCase()})`,
        '👤 Destinataria de prueba Ñahui',
        '📱 999222333',
        '📍 HUANCAYO · JUNÍN',
        `🏢 Agencia: Agencia sintética ${carrier}`,
        `🚚 ${carrier}`,
        '📅 lunes 23/11',
      ].join('\n'),
    );
    assert.doesNotMatch(
      message,
      /Dirección anterior|Referencia anterior|Ref:|DNI|00123456|S\/|RN-PRIVATE|administrativa/,
    );
  });
}

test('la fecha del resumen corresponde al día programado peruano sin depender de la zona del dispositivo', () => {
  assert.equal(shortShipmentDate('2026-11-23'), 'lunes 23/11');
  assert.equal(shortShipmentDate('2026-11-22'), 'domingo 22/11');
  assert.equal(shortShipmentDate('2028-02-29'), 'martes 29/02');
  assert.equal(shortShipmentDate('2026-02-30'), 'Fecha por confirmar');
  assert.equal(shortShipmentDate(null), 'Fecha por confirmar');
});

test('valores con saltos de línea no pueden añadir campos al modelo del mensaje', () => {
  const message = buildShipmentSummary('Empresa privada', {
    ...base,
    deliveryMethod: 'delivery',
    recipientName: 'Destinatario\nPrueba',
    deliveryAddress: 'Dirección ficticia\r\n123',
  });
  assert.ok(message.includes('👤 Destinatario Prueba'));
  assert.ok(message.includes('🏠 Dirección ficticia 123'));
  assert.equal(message.split('\n').length, 7);
  assert.doesNotMatch(message, /\n\s*\n/);
});
