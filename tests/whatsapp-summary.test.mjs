import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShipmentSummary,
  buyerWhatsAppUrl,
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
        '🪪 DNI: 00123456',
        '📍 HUANCAYO · JUNÍN',
        `🏢 Agencia: Agencia sintética ${carrier}`,
        `🚚 ${carrier}`,
        '📅 lunes 23/11',
      ].join('\n'),
    );
    assert.doesNotMatch(
      message,
      /Dirección anterior|Referencia anterior|Ref:|S\/|RN-PRIVATE|administrativa|\n\n/,
    );
    assert.equal(
      new URL(buildWhatsAppUrl('51', '999111222', message)).searchParams.get('text'),
      message,
    );
  });
}

test('el resumen de otro courier conserva el tipo y número de documento sin convertirlo a número', () => {
  const message = buildShipmentSummary('Empresa privada', {
    ...base,
    deliveryMethod: 'agency',
    carrierName: 'Courier de prueba',
    documentType: 'CE',
    documentNumber: '000012345',
  });
  assert.match(message, /📱 999222333\n🪪 CE: 000012345\n📍/);
  assert.doesNotMatch(message, /\n\n/);
});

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

test('contacto del negocio abre chat del comprador con mensaje compacto y datos del pedido', () => {
  const sample = {
    ...base,
    recipientName: 'María Prueba',
    reference: 'RN-SINTETICO',
    scheduledDate: '2026-12-18',
    agencyName: 'Arequipa',
  };
  const carriers = ['Shalom', 'Expreso Marvisur', 'Olva Courier'];
  for (const carrierName of carriers) {
    const url = new URL(
      buyerWhatsAppUrl('Negocio sintético', { ...sample, carrierName, deliveryMethod: 'agency' }),
    );
    assert.equal(url.origin, 'https://wa.me');
    assert.equal(url.pathname, '/51999222333');
    const message = url.searchParams.get('text');
    assert.equal(
      message,
      [
        '¡Hola, María! 👋',
        'Te contactamos de parte de Negocio sintético para confirmar tu envío.',
        '📦 Pedido: RN-SINTETICO',
        `🚚 Courier: ${carrierName}`,
        '📍 Agencia: Arequipa',
        '📅 Despacho: 18/12/2026',
        '¡Gracias por tu compra!',
      ].join('\n'),
    );
    assert.doesNotMatch(message, /00123456|Nota administrativa|\n\n/);
  }
});

test('contacto directo usa el horario histórico de delivery y omite campos ausentes', () => {
  const delivery = {
    ...base,
    deliveryMethod: 'delivery',
    agencyName: 'Agencia residual',
    scheduledDate: '2026-12-18',
    deliveryPublicHours: { start: '14:00', end: '20:00' },
  };
  const message = new URL(buyerWhatsAppUrl('Negocio sintético', delivery)).searchParams.get('text');
  assert.match(
    message,
    /🚚 Delivery\n📍 Distrito: MIRAFLORES\n📅 Entrega: 18\/12\/2026\n🕒 Horario: 2:00 p\. m\. a 8:00 p\. m\./,
  );
  assert.doesNotMatch(message, /Agencia residual|00123456|\n\n/);
  const noData = new URL(
    buyerWhatsAppUrl('Negocio sintético', {
      ...delivery,
      district: '',
      scheduledDate: null,
      deliveryPublicHours: undefined,
    }),
  ).searchParams.get('text');
  assert.doesNotMatch(noData, /Distrito:|Entrega:|Horario:|undefined|\n\n/);
});

test('contacto directo normaliza teléfonos peruanos y prefijos internacionales explícitos', () => {
  for (const phone of ['999222333', '+51 (999) 222-333', '51999222333', '0051 999 222 333'])
    assert.equal(new URL(buyerWhatsAppUrl('Negocio', { ...base, phone })).pathname, '/51999222333');
  for (const phone of ['+1 (202) 555-0100', '0012025550100'])
    assert.equal(new URL(buyerWhatsAppUrl('Negocio', { ...base, phone })).pathname, '/12025550100');
  for (const phone of ['123', '999abc333', '0051999', '0999222333'])
    assert.equal(buyerWhatsAppUrl('Negocio', { ...base, phone }), null);
});
