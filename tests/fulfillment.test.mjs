import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  availability,
  defaultSchedule,
  defaultFulfillment,
  limaNow,
  validDate,
  normalizeWhatsApp,
  buildWhatsAppUrl,
  buildShipmentSummary,
  deliveryCoverageLabel,
  fulfillmentSchema,
} from '../shared/fulfillment.ts';

// The clock is explicit: no test depends on the execution machine's time zone or date.
const clock = new Date('2026-10-28T16:59:00Z'); // Wednesday, 11:59 in Lima.
const isAvailable = (schedule, date, now = clock) => availability(schedule, date, now).available;

test('calendario usa Lima en cambio de día, reconoce fechas reales y rechaza fechas pasadas', () => {
  assert.deepEqual(limaNow(new Date('2026-10-29T03:30:00Z')), {
    date: '2026-10-28',
    minuteOfDay: 22 * 60 + 30,
  });
  assert.equal(validDate('2028-02-29'), true);
  for (const date of ['2026-02-29', '2026-02-30', '2026-13-01', '28/10/2026', '2026-1-01'])
    assert.equal(validDate(date), false, date);
  assert.equal(isAvailable(defaultSchedule(), '2026-10-27'), false);
  assert.equal(isAvailable(defaultSchedule(), '2026-10-28'), true);
});

test('hora límite bloquea desde el minuto exacto y nunca se salta por excepción', () => {
  const schedule = { ...defaultSchedule(), cutoffTime: '12:00', extraDates: ['2026-10-28'] };
  assert.equal(isAvailable(schedule, '2026-10-28'), true);
  assert.equal(isAvailable(schedule, '2026-10-28', new Date('2026-10-28T17:00:00Z')), false);
  assert.equal(isAvailable(schedule, '2026-10-28', new Date('2026-10-28T17:01:00Z')), false);
  assert.equal(isAvailable(schedule, '2026-10-29', new Date('2026-10-28T23:00:00Z')), true);
});

test('anticipación, máximo y mismo día prevalecen sobre excepciones', () => {
  const schedule = {
    ...defaultSchedule(),
    minLeadDays: 2,
    maxAdvanceDays: 4,
    extraDates: ['2026-10-28', '2026-11-02'],
  };
  assert.equal(isAvailable(schedule, '2026-10-28'), false);
  assert.equal(isAvailable(schedule, '2026-10-29'), false);
  assert.equal(isAvailable(schedule, '2026-10-30'), true);
  assert.equal(isAvailable(schedule, '2026-11-01'), true);
  assert.equal(isAvailable(schedule, '2026-11-02'), false);
  assert.equal(
    isAvailable(
      { ...defaultSchedule(), allowSameDay: false, extraDates: ['2026-10-28'] },
      '2026-10-28',
    ),
    false,
  );
});

test('semanas, bloqueos y vacaciones inclusivas permiten excepciones expresas', () => {
  const schedule = {
    ...defaultSchedule(),
    weekdays: [1, 3, 5],
    blockedDates: ['2026-10-30'],
    vacations: [{ from: '2026-11-02', to: '2026-11-06', label: 'Prueba' }],
    extraDates: ['2026-10-31', '2026-11-04'],
  };
  assert.equal(isAvailable(schedule, '2026-10-28'), true);
  for (const date of ['2026-10-29', '2026-10-30', '2026-11-02', '2026-11-06'])
    assert.equal(isAvailable(schedule, date), false, date);
  assert.equal(isAvailable(schedule, '2026-10-31'), true);
  assert.equal(isAvailable(schedule, '2026-11-04'), true);
  assert.equal(isAvailable({ ...defaultSchedule(), weekdays: [] }, '2026-10-29'), false);
});

test('configuración rechaza semanas repetidas, intervalos inversos y zonas duplicadas', () => {
  for (const mutate of [
    (v) => {
      v.dispatchSchedule.weekdays = [1, 1];
    },
    (v) => {
      v.dispatchSchedule.vacations = [{ from: '2026-11-04', to: '2026-11-02' }];
    },
    (v) => {
      v.dispatchSchedule.minLeadDays = 20;
      v.dispatchSchedule.maxAdvanceDays = 10;
    },
    (v) => {
      v.delivery.enabled = true;
    },
    (v) => {
      const z = {
        id: 'same',
        department: 'Lima',
        province: 'Lima',
        district: 'Lima',
        feeCents: null,
      };
      v.delivery.zones = [z, z];
    },
  ]) {
    const config = defaultFulfillment();
    mutate(config);
    assert.equal(fulfillmentSchema.safeParse(config).success, false);
  }
});

test('WhatsApp normaliza país y teléfono, codifica Unicode y no incorpora DNI ni domicilio', () => {
  assert.equal(normalizeWhatsApp('51', '999 444-555'), '51999444555');
  assert.equal(normalizeWhatsApp('51', '+51 999444555'), '51999444555');
  assert.equal(normalizeWhatsApp('51', '14445555'), '5114445555');
  for (const [code, number] of [
    ['51', '+52 999444555'],
    ['0', '999444555'],
    ['51', '123'],
    ['51', '0999444555'],
    ['51', 'javascript:alert(1)'],
  ])
    assert.throws(() => normalizeWhatsApp(code, number));
  const shipment = {
    reference: 'RN-ABC123',
    recipientName: 'Ñahui & Pérez',
    phone: '999111222',
    department: 'Lima',
    province: 'Lima',
    district: 'Miraflores',
    deliveryMethod: 'delivery',
    scheduledDate: '2026-10-30',
    status: 'recibido',
    documentNumber: '87654321',
    deliveryAddress: 'Dirección confidencial',
    carrierName: 'Shalom',
    agencyName: 'Agencia que no corresponde',
  };
  const message = buildShipmentSummary('Tienda Á & B', shipment);
  const url = new URL(buildWhatsAppUrl('51', '999444555', message));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/51999444555');
  assert.equal(url.searchParams.get('text'), message);
  assert.match(message, /Ñahui & Pérez/);
  assert.match(message, /NUEVO ENVÍO \(DELIVERY\)/);
  assert.match(message, /viernes 30\/10/);
  assert.ok(!message.includes('87654321'));
  assert.ok(message.includes('🏠 Dirección confidencial'));
  assert.ok(!message.includes('Agencia que no corresponde'));
  assert.ok(!/WhatsApp (entregado|enviado)/i.test(message));
});

test('resumen corto delivery omite importes para tarifa desconocida, cero o configurada; agencia conserva destino', () => {
  const shipment = {
    reference: 'RN-COST-PENDING',
    recipientName: 'Cliente sintético',
    phone: '999111222',
    department: 'Lima',
    province: 'Lima',
    district: 'Miraflores',
    scheduledDate: '2026-11-06',
    status: 'recibido',
    carrierName: 'Shalom',
    agencyName: 'Agencia DEMO',
  };
  const pending = 'Costo del delivery: pendiente de confirmación por el negocio';
  for (const deliveryFeeCents of [null, 0, 1250]) {
    const summary = buildShipmentSummary('Negocio sintético', {
      ...shipment,
      deliveryMethod: 'delivery',
      deliveryFeeCents,
    });
    assert.ok(summary.includes('📦 NUEVO ENVÍO (DELIVERY)'));
    assert.ok(!summary.includes(pending));
    assert.doesNotMatch(summary, /S\/|12[.,]50|0[.,]00/);
    assert.equal(
      new URL(buildWhatsAppUrl('51', '999444555', summary)).searchParams.get('text'),
      summary,
    );
  }
  const agency = buildShipmentSummary('Negocio sintético', {
    ...shipment,
    deliveryMethod: 'agency',
  });
  assert.ok(agency.includes('Agencia: Agencia DEMO'));
  assert.ok(!agency.includes(pending));
});
test('migración V2 conserva filas existentes, asociaciones, cuotas e invariantes', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const migrationsDir = join(import.meta.dirname, '..', 'migrations');
    const migrations = readdirSync(migrationsDir)
      .filter((name) => /^\d+.*\.sql$/.test(name))
      .sort();
    const legacy = migrations.filter((name) => Number(name.slice(0, 4)) <= 3);
    const upgrades = migrations.filter((name) => Number(name.slice(0, 4)) > 3);
    assert.equal(legacy.length, 3);
    assert.ok(
      upgrades.length > 0,
      'Debe existir una migración nueva, sin modificar las tres anteriores.',
    );
    for (const file of legacy) db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    db.exec(`
      INSERT INTO user(id,name,email,created_at,updated_at) VALUES ('legacy-user','Usuario sintético','migracion@example.test',1,1);
      INSERT INTO tenants(id,name,slug,phone,sender_address) VALUES ('legacy-tenant','Empresa existente','empresa-existente','999111222','Remitente conservado');
      INSERT INTO subscriptions(tenant_id,plan_id) VALUES ('legacy-tenant','gratis');
      INSERT INTO memberships(id,tenant_id,user_id,role) VALUES ('legacy-member','legacy-tenant','legacy-user','admin');
      INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,notes,privacy_version,idempotency_key,request_hash)
      VALUES ('legacy-shipment','legacy-tenant','RN-LEGACY','Cliente sintético','999222333','DEMO — departamento','DEMO — provincia','DEMO — distrito','shalom','demo-shalom','Nota conservada','legacy','legacy-idempotency','hash-conservado');
    `);
    const before = { ...db.prepare('SELECT * FROM shipments WHERE id=?').get('legacy-shipment') };
    const usage = {
      ...db.prepare('SELECT * FROM monthly_usage WHERE tenant_id=?').get('legacy-tenant'),
    };
    for (const file of upgrades) db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    const after = db.prepare('SELECT * FROM shipments WHERE id=?').get('legacy-shipment');
    for (const [field, value] of Object.entries(before)) assert.equal(after[field], value, field);
    assert.equal(after.delivery_method, 'agency');
    assert.equal(after.scheduled_date, null, 'No inventar fecha para pedidos anteriores.');
    assert.deepEqual(
      { ...db.prepare('SELECT * FROM monthly_usage WHERE tenant_id=?').get('legacy-tenant') },
      usage,
    );
    assert.equal(
      db.prepare('SELECT sender_address FROM tenants WHERE id=?').get('legacy-tenant')
        .sender_address,
      'Remitente conservado',
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memberships').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM agencies').get().n, 3);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const fields = Object.keys(before).join(',');
    const clone = db.prepare(
      `INSERT INTO shipments(${fields}) VALUES (${Object.keys(before)
        .map(() => '?')
        .join(',')})`,
    );
    const invalid = {
      ...before,
      id: 'invalid-agency',
      reference: 'RN-INVALID',
      idempotency_key: 'invalid-key',
      agency_id: 'demo-olva',
    };
    assert.throws(() => clone.run(...Object.values(invalid)), /INVALID_AGENCY|CHECK constraint/);
    db.exec("UPDATE monthly_usage SET used=29 WHERE tenant_id='legacy-tenant'");
    const valid = {
      ...before,
      id: 'valid-after',
      reference: 'RN-AFTER',
      idempotency_key: 'new-key',
    };
    clone.run(...Object.values(valid));
    const over = { ...before, id: 'over-quota', reference: 'RN-OVER', idempotency_key: 'over-key' };
    assert.throws(() => clone.run(...Object.values(over)), /MONTHLY_LIMIT_REACHED/);
    assert.equal(
      db.prepare('SELECT used FROM monthly_usage WHERE tenant_id=?').get('legacy-tenant').used,
      30,
    );
  } finally {
    db.close();
  }
});

test('corte del lunes a las 18:00 en Lima bloquea hoy y mantiene el próximo miércoles', () => {
  const schedule = {
    ...defaultSchedule(),
    weekdays: [1, 3, 5],
    cutoffTime: '18:00',
    allowSameDay: true,
  };
  assert.equal(
    availability(schedule, '2026-11-02', new Date('2026-11-02T22:59:00Z')).available,
    true,
  );
  assert.equal(
    availability(schedule, '2026-11-02', new Date('2026-11-02T23:00:00Z')).available,
    false,
  );
  assert.equal(
    availability(schedule, '2026-11-03', new Date('2026-11-02T23:00:00Z')).available,
    false,
  );
  assert.equal(
    availability(schedule, '2026-11-04', new Date('2026-11-02T23:00:00Z')).available,
    true,
  );
});

test('la etiqueta de cobertura describe sólo distritos habilitados', () => {
  const zone = (department, province, district) => ({ department, province, district });
  const miraflores = zone('LIMA', 'LIMA', 'MIRAFLORES');
  const barranco = zone('LIMA', 'LIMA', 'BARRANCO');
  const callao = zone('CALLAO', 'CALLAO', 'CALLAO');
  assert.equal(deliveryCoverageLabel([]), '');
  assert.equal(deliveryCoverageLabel([zone('JUNÍN', 'HUANCAYO', 'HUANCAYO')]), 'Huancayo');
  assert.equal(deliveryCoverageLabel([zone('AREQUIPA', 'AREQUIPA', 'CAYMA')]), 'Cayma');
  assert.equal(deliveryCoverageLabel([miraflores, barranco]), '2 distritos de Lima');
  assert.equal(deliveryCoverageLabel([miraflores, callao]), 'Distritos de Lima y Callao');
});
