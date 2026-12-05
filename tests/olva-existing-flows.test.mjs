import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';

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
const { getCarriers, configurableCarriers, initialCatalog, agencyPage, shipmentCarrierFilters } =
  await import('../server/catalog.ts');
const { validateAgency, validDocument } = await import('../server/fulfillment.ts');
const { shipmentSelect, shipmentFilters } = await import('../server/lib.ts');
const { isCarrierEnabled } = await import('../server/carrier-policy.ts');

async function rejectsValidation(action, expected) {
  let error;
  try {
    await action();
  } catch (caught) {
    error = caught;
  }
  assert.equal(error?.status, 422);
  assert.match((await error.getResponse().json()).error, expected);
}

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((name) => name.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  for (const id of ['olva-a', 'olva-b']) {
    db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)').run(
      id,
      'Negocio sintético',
      id,
      '999222333',
    );
    db.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,?)').run(id, 'empresa');
  }
  const env = {
    ENVIRONMENT: 'development',
    DB: {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) {
            values = args;
            return this;
          },
          async all() {
            return { results: db.prepare(sql).all(...values) };
          },
          async first() {
            return db.prepare(sql).get(...values) || null;
          },
        };
      },
      async batch(statements) {
        return Promise.all(statements.map((statement) => statement.all()));
      },
    },
  };
  const query = { carrierId: 'olva', browse: '1' };
  const context = { env, req: { query: (key) => query[key] } };
  const tenant = db.prepare('SELECT * FROM tenants WHERE id=?').get('olva-a');
  const destination = {
    carrierId: 'olva',
    agencyId: 'demo-olva',
    department: 'DEMO — departamento',
    province: 'DEMO — provincia',
    district: 'DEMO — distrito',
  };
  t.after(() => db.close());
  return { db, env, context, tenant, destination };
}

test('Olva queda fuera de catálogos y validación por defecto, incluso si la preferencia histórica lo incluye', async (t) => {
  const f = fixture(t);
  assert.equal(isCarrierEnabled(f.env, 'olva'), false);
  assert.equal(isCarrierEnabled({ OLVA_ENABLED: 'TRUE' }, 'olva'), false);
  for (const rows of [await getCarriers(f.env), await configurableCarriers(f.env)])
    assert.ok(rows.every((row) => row.id !== 'olva'));
  const initial = await initialCatalog(f.env, ['olva']);
  assert.deepEqual(initial.carriers, []);
  assert.deepEqual(initial.agencies, []);
  assert.equal((await agencyPage(f.context, ['olva'], false, true)).total, 0);
  await rejectsValidation(
    () => validateAgency(f.context, f.tenant, f.destination),
    /Transportista no habilitado/,
  );
  f.env.OLVA_ENABLED = 'true';
  assert.ok((await getCarriers(f.env, ['olva'])).some((row) => row.id === 'olva'));
  assert.equal((await agencyPage(f.context, ['olva'], false, true)).total, 1);
  await validateAgency(f.context, f.tenant, f.destination);
  await rejectsValidation(
    () => validateAgency(f.context, { ...f.tenant, enabled_carriers: '["shalom"]' }, f.destination),
    /Transportista no habilitado/,
  );
  await rejectsValidation(
    () => validateAgency(f.context, f.tenant, { ...f.destination, district: 'Otro' }),
    /no corresponde/,
  );
});

test('documentos opcionales de Olva conservan las validaciones existentes y Shalom sigue requiriendo DNI', async () => {
  assert.doesNotThrow(() => validDocument({ carrierId: 'olva', deliveryMethod: 'agency' }, true));
  assert.doesNotThrow(() =>
    validDocument({ carrierId: 'olva', documentType: 'DNI', documentNumber: '00123456' }, true),
  );
  await rejectsValidation(
    () => validDocument({ carrierId: 'olva', documentType: 'DNI', documentNumber: '123' }, true),
    /8 dígitos/,
  );
  await rejectsValidation(
    () => validDocument({ carrierId: 'olva', documentType: 'DNI' }, true),
    /tipo y número/,
  );
  await rejectsValidation(
    () => validDocument({ carrierId: 'shalom', deliveryMethod: 'agency' }, true),
    /documento de identidad/,
  );
});

test('migración Olva conserva pedidos y referencias; filtros históricos no habilitan pedidos nuevos ni revelan otro negocio', async (t) => {
  const f = fixture(t);
  f.db
    .prepare(
      'INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    )
    .run(
      'olva-history',
      f.tenant.id,
      'RN-OLVA-HISTORY',
      'Destinatario sintético',
      '999222333',
      f.destination.department,
      f.destination.province,
      f.destination.district,
      'olva',
      'demo-olva',
      'fixture',
      'olva-history-key',
      'fixture',
    );
  const before = f.db.prepare('SELECT * FROM shipments WHERE id=?').get('olva-history');
  f.db.prepare('UPDATE carriers SET name=?,active=0 WHERE id=?').run('Olva histórica', 'olva');
  f.db.exec(readFileSync(new URL('../migrations/0022_olva.sql', import.meta.url), 'utf8'));
  assert.deepEqual(f.db.prepare('SELECT * FROM shipments WHERE id=?').get('olva-history'), before);
  assert.deepEqual(
    { ...f.db.prepare('SELECT id,name,active FROM carriers WHERE id=?').get('olva') },
    { id: 'olva', name: 'Olva histórica', active: 0 },
  );
  assert.ok((await shipmentCarrierFilters(f.env, f.tenant.id)).some((row) => row.id === 'olva'));
  assert.ok((await shipmentCarrierFilters(f.env, 'olva-b')).every((row) => row.id !== 'olva'));
  const filter = shipmentFilters(f.context, f.tenant.id);
  const oldOrders = f.db.prepare(shipmentSelect + ' WHERE ' + filter.where).all(...filter.values);
  assert.equal(oldOrders.length, 1);
  assert.equal(oldOrders[0].carrierId, 'olva');
  assert.equal(oldOrders[0].agencyName, 'DEMO — agencia de prueba Olva');
  await rejectsValidation(
    () => validateAgency(f.context, f.tenant, f.destination),
    /Transportista no habilitado/,
  );
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
});
