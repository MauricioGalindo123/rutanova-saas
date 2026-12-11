import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { Hono } from 'hono';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { defaultFulfillment, fulfillmentSchema, limaNow } from '../shared/fulfillment.ts';
import { findUbigeo } from '../shared/peru-ubigeo.ts';
const localSource = new URL('../', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(localSource) &&
      /^\.\.?\//.test(specifier) &&
      !/\.[^/]+$/.test(specifier)
    )
      return nextResolve(specifier + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { registerFulfillment } = await import('../server/fulfillment.ts');
const { purgeExpiredCustomerMemory } = await import('../server/customer-memory-retention.ts');

function fixture(t, { enabled = true, olva = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  const fulfillment = defaultFulfillment();
  fulfillment.delivery.enabled = true;
  fulfillment.delivery.zones = [
    {
      id: 'memory-miraflores',
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
      ubigeo: '150122',
      feeCents: null,
    },
  ];
  for (const id of ['a', 'b']) {
    db.prepare(
      'INSERT INTO tenants(id,name,slug,phone,enabled_carriers,fulfillment_settings) VALUES(?,?,?,?,?,?)',
    ).run(
      id,
      'Negocio sintético ' + id,
      'memory-' + id,
      '999111222',
      JSON.stringify(['shalom', 'marvisur', ...(olva ? ['olva'] : [])]),
      JSON.stringify(fulfillment),
    );
    db.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,?)').run(id, 'empresa');
  }
  db.prepare('INSERT INTO locations(id,department,province,district) VALUES(?,?,?,?)').run(
    'memory-location',
    'LIMA',
    'LIMA',
    'MIRAFLORES',
  );
  for (const carrier of ['shalom', 'marvisur', 'olva'])
    db.prepare(
      'INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,source,services) VALUES(?,?,?,?,?,?,?,?,?,?)',
    ).run(
      'memory-' + carrier,
      carrier,
      'DEMO ' + carrier,
      'memory-location',
      'LIMA',
      'LIMA',
      'MIRAFLORES',
      'Dirección sintética 456',
      'https://example.test/catalog',
      '{"pickup":true}',
    );
  let memoryReadHook = null,
    batchQueue = Promise.resolve();
  const prepare = (sql) => {
    let values = [];
    return {
      bind(...args) {
        values = args;
        return this;
      },
      async first() {
        const row = db.prepare(sql).get(...values) || null;
        if (
          memoryReadHook &&
          sql.startsWith('SELECT id,preferences_json FROM customer_device_preferences')
        )
          await memoryReadHook();
        return row;
      },
      async all() {
        return { results: db.prepare(sql).all(...values) };
      },
      async run() {
        return { meta: db.prepare(sql).run(...values) };
      },
    };
  };
  const DB = {
    prepare,
    batch(statements) {
      const task = batchQueue.then(async () => {
        db.exec('BEGIN');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.all());
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
      batchQueue = task.catch(() => {});
      return task;
    },
  };
  const env = {
    DB,
    ENVIRONMENT: 'development',
    APP_ORIGIN: 'https://memory.example.test',
    BETTER_AUTH_SECRET: 'synthetic-memory-signing-secret-longer-than-32-characters',
    CUSTOMER_MEMORY_ENABLED: enabled ? 'true' : 'false',
    OLVA_ENABLED: olva ? 'true' : 'false',
    TURNSTILE_SITE_KEY: 'synthetic-site',
    TURNSTILE_SECRET_KEY: 'synthetic-secret',
  };
  const app = new Hono();
  registerFulfillment(app);
  let clock = Date.now(),
    challengeCalls = 0;
  t.mock.method(Date, 'now', () => clock);
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    assert.equal(String(input), 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(options.redirect, 'manual');
    challengeCalls++;
    return Response.json({ success: true, hostname: 'memory.example.test', action: 'shipment' });
  });
  const request = (route, options = {}) =>
    app.request(
      env.APP_ORIGIN + route,
      {
        ...options,
        headers: {
          Origin: env.APP_ORIGIN,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...options.headers,
        },
      },
      env,
    );
  const lookup = async (phone = '999222333', cookie = '', tenant = 'a') => {
    const response = await request('/api/public/memory-' + tenant + '/customer-memory', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: JSON.stringify({ phone }),
    });
    return { response, data: await response.json() };
  };
  async function submit({
    tenant = 'a',
    method = 'delivery',
    remember = true,
    cookie = '',
    recipient = 'Prueba sintética memoria',
    phone = '999222333',
    key = crypto.randomUUID(),
    address = 'Dirección ficticia 123',
    zone = { id: 'memory-miraflores', district: 'MIRAFLORES' },
    quote,
    notes,
    expectedStatus = 201,
  } = {}) {
    const ticket = await (await request('/api/public/memory-' + tenant + '/challenge')).json();
    clock += 1500;
    const payload = {
      recipientName: recipient,
      phone,
      department: 'LIMA',
      province: 'LIMA',
      district: method === 'delivery' ? zone.district : 'MIRAFLORES',
      deliveryMethod: method === 'delivery' ? 'delivery' : 'agency',
      scheduledDate: limaNow(new Date(Date.now() + 86400000)).date,
      privacyAccepted: true,
      ...(notes ? { notes } : {}),
      formToken: ticket.formToken,
      turnstileToken: 'synthetic-token',
      ...(remember ? { rememberCustomer: true } : {}),
      ...(method === 'delivery'
        ? {
            deliveryZoneId: zone.id,
            deliveryAddress: address,
            deliveryReference: 'Referencia ficticia',
            ...(quote !== undefined ? { deliveryQuotedFeeCents: quote } : {}),
          }
        : {
            carrierId: method,
            agencyId: 'memory-' + method,
            documentType: 'DNI',
            documentNumber: '00000001',
          }),
    };
    const response = await request('/api/public/memory-' + tenant + '/shipments', {
      method: 'POST',
      headers: { 'Idempotency-Key': key, Cookie: cookie },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    assert.equal(response.status, expectedStatus, JSON.stringify(data));
    return {
      response,
      data,
      payload,
      key,
      cookie: (response.headers.get('set-cookie') || '').split(';')[0],
    };
  }
  t.after(() => db.close());
  return {
    db,
    env,
    request,
    lookup,
    submit,
    challengeCalls: () => challengeCalls,
    onMemoryRead: (callback) => {
      memoryReadHook = callback;
    },
    advance: (ms) => {
      clock += ms;
    },
  };
}
test('permiso de dispositivo nace sólo después de pedido protegido; teléfono solo nunca revela preferencias', async (t) => {
  const f = fixture(t);
  assert.deepEqual((await f.lookup()).data, { available: false });
  const order = await f.submit();
  assert.equal(order.data.customerRemembered, true);
  assert.match(order.response.headers.get('set-cookie'), /HttpOnly/);
  assert.match(order.response.headers.get('set-cookie'), /Secure/);
  assert.match(order.response.headers.get('set-cookie'), /SameSite=Strict/);
  assert.match(order.response.headers.get('set-cookie'), /Path=\/api\/public\/memory-a/);
  assert.equal(f.challengeCalls(), 1);
  assert.deepEqual((await f.lookup()).data, { available: false });
  assert.deepEqual(
    (await f.lookup('999222333', '__Secure-rutanova-customer=' + '0'.repeat(64))).data,
    { available: false },
  );
  const recovered = await f.lookup('999222333', order.cookie);
  assert.equal(recovered.data.available, true);
  assert.equal(recovered.data.profile.delivery.deliveryAddress, 'Dirección ficticia 123');
  assert.equal(recovered.response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await f.lookup('999444555', order.cookie)).data, { available: false });
  const raw = f.db.prepare('SELECT * FROM customer_device_preferences').get();
  assert.equal(raw.token_hash.length, 64);
  assert.notEqual(raw.token_hash, order.cookie.split('=')[1]);
  assert.doesNotMatch(JSON.stringify(raw), /00000001|documentNumber|document_type/);
});
test('delivery, Shalom y Marvisur conservan preferencias independientes y revalidan disponibilidad actual', async (t) => {
  const f = fixture(t);
  let current = await f.submit();
  current = await f.submit({ method: 'shalom', cookie: current.cookie });
  current = await f.submit({ method: 'marvisur', cookie: current.cookie });
  let result = (await f.lookup('999222333', current.cookie)).data.profile;
  assert.equal(result.delivery.deliveryAddress, 'Dirección ficticia 123');
  assert.equal(result.agencies.shalom.id, 'memory-shalom');
  assert.equal(result.agencies.marvisur.id, 'memory-marvisur');
  await f.submit({ cookie: current.cookie, address: 'Dirección ficticia nueva 789' });
  result = (await f.lookup('999222333', current.cookie)).data.profile;
  assert.equal(result.delivery.deliveryAddress, 'Dirección ficticia nueva 789');
  assert.equal(result.agencies.shalom.id, 'memory-shalom');
  f.db.prepare('UPDATE agencies SET active=0 WHERE id=?').run('memory-shalom');
  result = (await f.lookup('999222333', current.cookie)).data.profile;
  assert.equal(result.agencies.shalom, undefined);
  assert.equal(result.agencies.marvisur.id, 'memory-marvisur');
  const settings = JSON.parse(
    f.db.prepare('SELECT fulfillment_settings FROM tenants WHERE id=?').get('a')
      .fulfillment_settings,
  );
  settings.delivery.zones[0].enabled = false;
  settings.delivery.enabled = false;
  f.db
    .prepare('UPDATE tenants SET fulfillment_settings=? WHERE id=?')
    .run(JSON.stringify(settings), 'a');
  assert.equal((await f.lookup('999222333', current.cookie)).data.profile.delivery, null);
});
test('mismo teléfono en dos negocios no comparte datos ni permite reutilizar credencial entre empresas', async (t) => {
  const f = fixture(t);
  const a = await f.submit({ recipient: 'Prueba cliente negocio A' });
  assert.deepEqual((await f.lookup('999222333', a.cookie, 'b')).data, { available: false });
  const b = await f.submit({
    tenant: 'b',
    recipient: 'Prueba cliente negocio B',
    cookie: a.cookie,
    address: 'Dirección ficticia B 321',
  });
  assert.equal(
    (await f.lookup('999222333', b.cookie, 'b')).data.profile.common.recipientName,
    'Prueba cliente negocio B',
  );
  assert.equal(
    (await f.lookup('999222333', a.cookie)).data.profile.common.recipientName,
    'Prueba cliente negocio A',
  );
  assert.deepEqual((await f.lookup('999222333', b.cookie)).data, { available: false });
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM customer_device_preferences').get().n, 2);
});
test('Olva recuerda su agencia sin sobrescribir otros métodos y se oculta cuando deja de estar habilitado', async (t) => {
  const f = fixture(t, { olva: true });
  let current = await f.submit();
  current = await f.submit({ method: 'shalom', cookie: current.cookie });
  current = await f.submit({ method: 'marvisur', cookie: current.cookie });
  current = await f.submit({ method: 'olva', cookie: current.cookie });
  let result = (await f.lookup('999222333', current.cookie)).data.profile;
  assert.equal(result.agencies.olva.id, 'memory-olva');
  assert.equal(result.agencies.shalom.id, 'memory-shalom');
  assert.equal(result.agencies.marvisur.id, 'memory-marvisur');
  assert.equal(result.delivery.deliveryAddress, 'Dirección ficticia 123');
  const raw = f.db.prepare('SELECT preferences_json FROM customer_device_preferences').get();
  assert.doesNotMatch(raw.preferences_json, /00000001|documentNumber|document_type/);
  assert.deepEqual((await f.lookup('999222333', current.cookie, 'b')).data, { available: false });
  f.env.OLVA_ENABLED = 'false';
  result = (await f.lookup('999222333', current.cookie)).data.profile;
  assert.equal(result.agencies.olva, undefined);
  assert.equal(result.agencies.marvisur.id, 'memory-marvisur');
  assert.deepEqual(
    f.db.prepare('SELECT preferences_json FROM customer_device_preferences').get(),
    raw,
    'La desactivación no borra la preferencia histórica.',
  );
});
test('sin consentimiento no se guarda perfil; reintento idempotente no expide permisos nuevos ni consume otro cupo', async (t) => {
  const f = fixture(t);
  const first = await f.submit({ remember: false });
  assert.equal(first.response.headers.get('set-cookie'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 0);
  const order = await f.submit();
  const retried = await f.request('/api/public/memory-a/shipments', {
    method: 'POST',
    headers: { 'Idempotency-Key': order.key },
    body: JSON.stringify(order.payload),
  });
  assert.equal(retried.status, 200);
  assert.equal(retried.headers.get('set-cookie'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 1);
  assert.equal(f.db.prepare('SELECT used FROM monthly_usage WHERE tenant_id=?').get('a').used, 2);
  assert.equal(f.challengeCalls(), 2);
});
test('precios públicos de delivery son por empresa y distrito, se validan y quedan en el pedido', async (t) => {
  const f = fixture(t);
  const settings = JSON.parse(f.db.prepare("SELECT fulfillment_settings FROM tenants WHERE id='a'").get().fulfillment_settings);
  const delivery = settings.delivery;
  const save = () => f.db.prepare("UPDATE tenants SET fulfillment_settings=? WHERE id='a'").run(JSON.stringify(fulfillmentSchema.parse(settings)));
  const publicOptions = async (tenant = 'a') =>
    (await (await f.request('/api/public/memory-' + tenant)).json()).tenant.fulfillment.delivery;
  delivery.zones[0].feeCents = 4200;
  save();
  const legacy = await publicOptions();
  assert.equal(legacy.zones[0].feeCents, undefined);
  assert.equal(legacy.zones[0].publicFeeCents, undefined);
  const pending = await f.submit({ remember: false });
  assert.equal(pending.data.shipment.deliveryPublicFeeCents, null);
  assert.equal(pending.data.shipment.deliveryFeeCents, undefined);
  assert.doesNotMatch(pending.data.whatsapp.message, /42\.00/);
  delivery.pricingMode = 'flat';
  delivery.flatRate = { enabled: false, feeCents: 9600 };
  assert.equal(fulfillmentSchema.safeParse(settings).success, false);
  delivery.flatRate.publicFeeCents = 1000;
  delivery.coverageName = ' Lima y Callao ';
  delivery.deliveryMessage = 'El repartidor llamará antes de llegar.';
  delivery.deliveryWindow = { start: '14:00', end: '20:00', published: true };
  save();
  const published = await publicOptions();
  assert.equal(published.flatRate, undefined);
  assert.equal(published.zones[0].publicFeeCents, 1000);
  assert.deepEqual(published.presentation, {
    coverageName: 'Lima y Callao', message: delivery.deliveryMessage, hours: { start: '14:00', end: '20:00' },
  });
  assert.equal((await publicOptions('b')).zones[0].publicFeeCents, undefined);
  const flat = await f.submit({ quote: 1000 });
  assert.equal(flat.data.shipment.deliveryPublicFeeCents, 1000);
  assert.match(flat.data.whatsapp.message, /S\/ 10\.00/);
  assert.deepEqual(flat.data.shipment.deliveryPublicHours, { start: '14:00', end: '20:00' });
  assert.equal(flat.data.shipment.deliveryPublicHoursJson, undefined);
  assert.match(flat.data.whatsapp.message, /Horario aproximado de entrega: 2:00 p\. m\. a 8:00 p\. m\./);
  delivery.pricingMode = 'district';
  delivery.deliveryWindow.published = false;
  assert.equal(fulfillmentSchema.safeParse(settings).success, false);
  delivery.zones[0].publicFeeCents = 2500;
  const freeZone = { id: 'memory-barranco', district: 'BARRANCO' };
  delivery.zones.push({ ...freeZone, department: 'LIMA', province: 'LIMA', ubigeo: '150104', feeCents: null });
  assert.equal(fulfillmentSchema.safeParse(settings).success, false);
  delivery.zones[1].publicFeeCents = 0;
  assert.equal(fulfillmentSchema.safeParse(settings).success, true);
  save();
  assert.deepEqual((await publicOptions()).zones.map(z => z.publicFeeCents), [2500, 0]);
  assert.equal((await publicOptions()).presentation.hours, undefined);
  const stale = await f.submit({ quote: 1000, expectedStatus: 409 });
  assert.equal(stale.data.code, 'DELIVERY_QUOTE_CHANGED');
  f.advance(61000);
  const paid = await f.submit({ quote: 2500 });
  const free = await f.submit({ quote: 0, zone: freeZone });
  assert.equal(paid.data.shipment.deliveryPublicFeeCents, 2500);
  assert.equal(paid.data.shipment.deliveryPublicHours, undefined);
  assert.doesNotMatch(paid.data.whatsapp.message, /Horario aproximado/);
  assert.equal(free.data.shipment.deliveryPublicFeeCents, 0);
  assert.match(free.data.whatsapp.message, /Delivery gratis/);
  const replay = await f.request('/api/public/memory-a/shipments', {
    method: 'POST',
    headers: { 'Idempotency-Key': flat.key },
    body: JSON.stringify(flat.payload),
  });
  assert.equal(replay.status, 200);
  const replayed = await replay.json();
  assert.equal(replayed.shipment.deliveryPublicFeeCents, 1000);
  assert.deepEqual(replayed.shipment.deliveryPublicHours, { start: '14:00', end: '20:00' });
  assert.match(replayed.whatsapp.message, /Horario aproximado/);
  assert.deepEqual(f.db.prepare('SELECT delivery_public_fee_cents AS fee FROM shipments ORDER BY rowid').all().map(row => row.fee), [null, 1000, 2500, 0]);
});
test('las notas de entrega se guardan en Delivery y no llegan a pedidos de agencia', async (t) => {
  const f = fixture(t);
  const notes = 'Recibe la persona de prueba';
  const delivery = await f.submit({ notes });
  const agency = await f.submit({ method: 'shalom', notes });
  const stored = f.db.prepare('SELECT notes FROM shipments WHERE reference=?');
  assert.equal(stored.get(delivery.data.shipment.reference).notes, notes);
  assert.equal(stored.get(agency.data.shipment.reference).notes, '');
});
test('el nombre de cobertura es opcional, informativo y específico de cada empresa', async (t) => {
  const f = fixture(t);
  const update = (id, name, codes) => {
    const settings = defaultFulfillment();
    settings.delivery = {
      ...settings.delivery,
      enabled: true,
      coverageName: name,
      zones: codes.map((id) => {
        const { department, province, district } = findUbigeo(id);
        return { id, ubigeo: id, department, province, district, feeCents: null };
      }),
    };
    const parsed = fulfillmentSchema.parse(settings);
    f.db.prepare('UPDATE tenants SET fulfillment_settings=? WHERE id=?').run(JSON.stringify(parsed), id);
    return parsed;
  };
  const options = async (id) =>
    (await (await f.request('/api/public/memory-' + id)).json()).tenant.fulfillment.delivery;
  const a = update('a', '  Lima y Callao  ', ['150122', '070101']);
  update('b', 'Huancayo', ['120101']);
  assert.equal((await options('a')).presentation.coverageName, 'Lima y Callao');
  assert.deepEqual((await options('a')).zones.map((zone) => zone.ubigeo), ['150122', '070101']);
  assert.equal((await options('b')).presentation.coverageName, 'Huancayo');
  assert.deepEqual((await options('b')).zones.map((zone) => zone.ubigeo), ['120101']);
  update('b', 'Arequipa', ['040101']);
  assert.equal((await options('b')).presentation.coverageName, 'Arequipa');
  assert.deepEqual((await options('b')).zones.map((zone) => zone.ubigeo), ['040101']);
  assert.equal((await options('a')).presentation.coverageName, 'Lima y Callao');
  update('a', '   ', ['150122', '070101']);
  assert.equal((await options('a')).presentation.coverageName, undefined);
  assert.equal((await options('a')).zones.length, 2);
  a.delivery.coverageName = 'A'.repeat(81);
  assert.equal(fulfillmentSchema.safeParse(a).success, false);
  a.delivery.coverageName = 'Nombre\nOtra línea';
  assert.equal(fulfillmentSchema.safeParse(a).success, false);
});
test('un dispositivo recuerda A, B, C, A y B sin confundir perfiles ni duplicar pedidos', async (t) => {
  const f = fixture(t);
  const first = await f.submit({ recipient: 'Cliente ficticio Alfa', phone: '999222333' });
  const cookie = first.cookie;
  assert.ok(cookie);
  // Reproduce an existing single-buyer credential after the additive schema change.
  f.db
    .prepare('UPDATE customer_device_preferences SET device_hash=NULL,token_hash=?')
    .run(createHash('sha256').update(cookie.split('=')[1]).digest('hex'));
  for (const [phone, recipient, method] of [
    ['999222334', 'Cliente ficticio Beta', 'shalom'],
    ['999222335', 'Cliente ficticio Gama', 'delivery'],
  ]) {
    assert.deepEqual((await f.lookup(phone, cookie)).data, { available: false });
    const order = await f.submit({ phone, recipient, cookie, method });
    assert.equal(order.cookie, cookie);
  }
  assert.deepEqual((await f.lookup('999222333', cookie, 'b')).data, { available: false });
  const profile = async (phone) => (await f.lookup(phone, cookie)).data.profile;
  assert.equal((await profile('999222333')).common.recipientName, 'Cliente ficticio Alfa');
  const b = await profile('999222334');
  assert.equal(b.lastMethod, 'shalom');
  assert.equal(b.agencies.shalom.district, 'MIRAFLORES');
  assert.equal((await profile('999222335')).common.recipientName, 'Cliente ficticio Gama');
  assert.doesNotMatch(JSON.stringify(b), /00000001|documentNumber|scheduledDate/);
  assert.deepEqual((await f.lookup('999222334')).data, { available: false });
  // The fourth new order stays within the existing per-minute limit.
  f.advance(61000);
  const returned = await f.submit({
    phone: '999222333',
    recipient: 'Cliente ficticio Alfa actualizado',
    address: 'Dirección ficticia actualizada 321',
    cookie,
    remember: false,
  });
  assert.notEqual(returned.data.shipment.reference, first.data.shipment.reference);
  const returnedB = await f.submit({
    phone: '999222334',
    recipient: 'Cliente ficticio Beta actualizado',
    cookie,
    remember: false,
    method: 'marvisur',
  });
  assert.equal(returnedB.cookie, cookie);
  assert.equal(
    (await profile('999222333')).delivery.deliveryAddress,
    'Dirección ficticia actualizada 321',
  );
  assert.equal((await profile('999222334')).lastMethod, 'marvisur');
  assert.equal((await profile('999222335')).common.recipientName, 'Cliente ficticio Gama');
  const retry = await f.request('/api/public/memory-a/shipments', {
    method: 'POST',
    headers: { 'Idempotency-Key': returned.key, Cookie: cookie },
    body: JSON.stringify(returned.payload),
  });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).shipment.reference, returned.data.shipment.reference);
  assert.deepEqual(
    f.db
      .prepare(
        'SELECT phone,COUNT(*) AS total FROM shipments WHERE tenant_id=? GROUP BY phone ORDER BY phone',
      )
      .all('a')
      .map(({ phone, total }) => [phone, total]),
    [
      ['999222333', 2],
      ['999222334', 2],
      ['999222335', 1],
    ],
  );
  assert.equal(f.db.prepare('SELECT used FROM monthly_usage WHERE tenant_id=?').get('a').used, 5);
  const forget = await f.request('/api/public/memory-a/customer-memory', {
    method: 'DELETE',
    headers: { Cookie: cookie },
  });
  assert.equal(forget.status, 200);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM customer_device_preferences').get().n, 0);
});
test('permiso vigente actualiza automáticamente después del pedido sin inventar una nueva aceptación', async (t) => {
  const f = fixture(t);
  const first = await f.submit();
  const before = f.db
    .prepare('SELECT consent_version,consented_at FROM customer_device_preferences')
    .get();
  const next = await f.submit({
    cookie: first.cookie,
    remember: false,
    recipient: 'Nombre actualizado autorizado',
    address: 'Nueva dirección ficticia',
  });
  assert.equal(next.data.customerRemembered, true);
  const found = await f.lookup('999222333', next.cookie);
  assert.equal(found.data.profile.common.recipientName, 'Nombre actualizado autorizado');
  assert.equal(found.data.profile.delivery.deliveryAddress, 'Nueva dirección ficticia');
  assert.equal(found.data.profile.lastMethod, 'delivery');
  assert.deepEqual(
    f.db.prepare('SELECT consent_version,consented_at FROM customer_device_preferences').get(),
    before,
  );
  const stranger = await f.submit({ remember: false });
  assert.notEqual(stranger.data.customerRemembered, true);
  assert.equal(stranger.response.headers.get('set-cookie'), null);
});
test('permisos vencidos, revocación, otro dispositivo, CSRF y abuso fallan cerrados sin revelar números', async (t) => {
  const f = fixture(t);
  const order = await f.submit();
  const denied = await f.request('/api/public/memory-a/customer-memory', {
    method: 'POST',
    headers: { Origin: 'https://evil.example.test', Cookie: order.cookie },
    body: JSON.stringify({ phone: '999222333' }),
  });
  assert.equal(denied.status, 403);
  f.db
    .prepare('UPDATE customer_device_preferences SET expires_at=?')
    .run('2000-01-01T00:00:00.000Z');
  assert.deepEqual((await f.lookup('999222333', order.cookie)).data, { available: false });
  const forgotten = await f.request('/api/public/memory-a/customer-memory', {
    method: 'DELETE',
    headers: { Cookie: order.cookie },
  });
  assert.equal(forgotten.status, 200);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 0);
  assert.deepEqual((await f.lookup('999222333', order.cookie)).data, { available: false });
  assert.equal(
    f.db
      .prepare(
        "SELECT COUNT(*) n FROM audit_events WHERE action='customer_memory.forgotten' AND tenant_id='a'",
      )
      .get().n,
    1,
  );
  let last;
  for (let i = 0; i < 13; i++) last = await f.lookup('999111222');
  assert.equal(last.response.status, 429);
  assert.doesNotMatch(JSON.stringify(last.data), /Prueba sintética|Dirección ficticia|999222333/);
});
test('producción conserva feature apagada hasta aprobación: ningún perfil, cookie o acceso al endpoint', async (t) => {
  const f = fixture(t, { enabled: false });
  const response = await f.lookup();
  assert.equal(response.response.status, 404);
  const order = await f.submit();
  assert.equal(order.data.customerRemembered, false);
  assert.equal(order.response.headers.get('set-cookie'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 0);
});

test('pedidos simultáneos preservan preferencias independientes y un olvido concurrente no se revierte', async (t) => {
  const f = fixture(t);
  const initial = await f.submit();
  let arrived = 0,
    release;
  const barrier = new Promise((done) => {
    release = done;
  });
  f.onMemoryRead(async () => {
    if (++arrived === 2) {
      f.onMemoryRead(null);
      release();
    }
    await barrier;
  });
  await Promise.all([
    f.submit({ method: 'shalom', cookie: initial.cookie }),
    f.submit({ method: 'marvisur', cookie: initial.cookie }),
  ]);
  const profile = (await f.lookup('999222333', initial.cookie)).data.profile;
  assert.equal(profile.agencies.shalom.id, 'memory-shalom');
  assert.equal(profile.agencies.marvisur.id, 'memory-marvisur');
  assert.equal(profile.delivery.deliveryAddress, 'Dirección ficticia 123');
  let reached, continueUpdate;
  const ready = new Promise((done) => {
      reached = done;
    }),
    hold = new Promise((done) => {
      continueUpdate = done;
    });
  f.onMemoryRead(async () => {
    f.onMemoryRead(null);
    reached();
    await hold;
  });
  const pending = f.submit({ method: 'shalom', cookie: initial.cookie });
  await ready;
  const forgotten = await f.request('/api/public/memory-a/customer-memory', {
    method: 'DELETE',
    headers: { Cookie: initial.cookie },
  });
  assert.equal(forgotten.status, 200);
  continueUpdate();
  const result = await pending;
  assert.equal(result.data.customerRemembered, false);
  assert.equal(result.response.headers.get('set-cookie'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 0);
});

test('purga acotada de vencidos respeta negocio, perfil vigente, pedidos y auditoría previa', async (t) => {
  const f = fixture(t);
  await f.submit();
  await f.submit({ tenant: 'b' });
  f.db
    .prepare(
      "UPDATE customer_device_preferences SET expires_at='2000-01-01T00:00:00.000Z' WHERE tenant_id='a'",
    )
    .run();
  const before = f.db.prepare('SELECT COUNT(*) n FROM audit_events').get().n;
  assert.deepEqual(await purgeExpiredCustomerMemory(f.env.DB, { tenantId: 'a', dryRun: true }), {
    expired: 1,
    purged: 0,
    more: true,
    dryRun: true,
  });
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM customer_device_preferences').get().n, 2);
  assert.deepEqual(
    await purgeExpiredCustomerMemory(f.env.DB, { tenantId: 'a', dryRun: false, batchSize: 1 }),
    { expired: 1, purged: 1, more: false, dryRun: false },
  );
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM customer_device_preferences WHERE tenant_id='b'").get().n,
    1,
  );
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM shipments').get().n, 2);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM audit_events').get().n, before + 1);
  const audit = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action='customer_memory.expired_purged'")
    .get();
  assert.doesNotMatch(audit.metadata, /999222333|Dirección|Prueba/);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('fallar Turnstile no crea ni renueva un permiso de recuperación de datos', async (t) => {
  const f = fixture(t);
  const first = await f.submit();
  const original = f.db
    .prepare('SELECT preferences_json,expires_at FROM customer_device_preferences')
    .get();
  const ticket = await (await f.request('/api/public/memory-a/challenge')).json();
  f.advance(1500);
  const response = await f.request('/api/public/memory-a/shipments', {
    method: 'POST',
    headers: { Cookie: first.cookie, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      ...first.payload,
      recipientName: 'Prueba no autorizada',
      formToken: ticket.formToken,
      turnstileToken: undefined,
    }),
  });
  assert.equal(response.status, 422);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM shipments').get().n, 1);
  assert.deepEqual(
    f.db.prepare('SELECT preferences_json,expires_at FROM customer_device_preferences').get(),
    original,
  );
  assert.equal(f.challengeCalls(), 1);
});
