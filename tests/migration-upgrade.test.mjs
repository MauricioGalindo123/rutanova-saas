import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
const directory = new URL('../migrations/', import.meta.url);
const names = readdirSync(directory)
  .filter((n) => /^\d{4}_.+\.sql$/.test(n))
  .sort();
// This regression deliberately exercises the previously approved 0008→0012 upgrade.
// Newer migrations have their own additive-schema and legacy-preservation coverage.
const pending = names.filter((n) => Number(n.slice(0, 4)) > 8 && Number(n.slice(0, 4)) <= 12);
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of names.filter((n) => Number(n.slice(0, 4)) <= 8))
    db.exec(readFileSync(new URL(name, directory), 'utf8'));
  db.exec(`INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES('qa-user','Sintético','migration@example.test',1,1,1);
    INSERT INTO tenants(id,name,slug,phone,ruc) VALUES('qa-tenant','Empresa sintética','qa-tenant','000000000',NULL);
    INSERT INTO memberships(id,tenant_id,user_id,role) VALUES('qa-member','qa-tenant','qa-user','admin');
    INSERT INTO subscriptions(tenant_id,plan_id) VALUES('qa-tenant','empresa');`);
  const insert =
    db.prepare(`INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash,delivery_method,delivery_zone_id,delivery_address,delivery_fee_cents,status,scheduled_date)
    VALUES(?, 'qa-tenant', ?, 'Persona sintética', '000000000','LIMA','LIMA','MIRAFLORES',NULL,NULL,'synthetic',?,?,'delivery','qa-zone','Dirección sintética 123',?,?,?)`);
  insert.run(
    'historical-null',
    'RN-HIST-NULL',
    'idem-null',
    'hash-null',
    null,
    'recibido',
    '2026-11-10',
  );
  insert.run(
    'historical-zero',
    'RN-HIST-ZERO',
    'idem-zero',
    'hash-zero',
    0,
    'despachado',
    '2026-11-01',
  );
  return db;
}
function upgrade(db, name) {
  db.exec('BEGIN');
  try {
    db.exec(readFileSync(new URL(name, directory), 'utf8'));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
test('actualizar esquema 0008 a 0012 conserva filas históricas, referencias, null/0 y cuotas; encola sólo pedidos abiertos', () => {
  const db = fixture();
  try {
    assert.deepEqual(pending, [
      '0009_csv_catalog.sql',
      '0010_tracking_direct.sql',
      '0011_operations.sql',
      '0012_agency_workbook.sql',
    ]);
    const tables = [
      'user',
      'tenants',
      'memberships',
      'subscriptions',
      'shipments',
      'agencies',
      'monthly_usage',
    ];
    const snapshots = tables.map((table) => ({
      table,
      columns: db
        .prepare('PRAGMA table_info(' + table + ')')
        .all()
        .map((row) => row.name),
      rows: db.prepare('SELECT * FROM ' + table + ' ORDER BY 1').all(),
    }));
    for (const name of pending) {
      upgrade(db, name);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      for (const snapshot of snapshots)
        assert.deepEqual(
          db
            .prepare(
              'SELECT ' + snapshot.columns.join(',') + ' FROM ' + snapshot.table + ' ORDER BY 1',
            )
            .all(),
          snapshot.rows,
        );
    }
    assert.equal(db.prepare("SELECT ruc FROM tenants WHERE id='qa-tenant'").get().ruc, null);
    assert.deepEqual(
      db
        .prepare('SELECT shipment_id FROM reminder_refresh ORDER BY shipment_id')
        .all()
        .map((row) => row.shipment_id),
      ['historical-null'],
    );
    assert.equal(db.prepare('SELECT count(*) n FROM tracking_direct_budget').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) n FROM notifications').get().n, 0);
  } finally {
    db.close();
  }
});
test('las migraciones aditivas requieren control de versión: replay falla y la transacción conserva esquema y datos', () => {
  const db = fixture();
  try {
    for (const name of pending) upgrade(db, name);
    const schema = db
      .prepare(
        "SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
    const rows = db.prepare('SELECT * FROM shipments ORDER BY id').all();
    for (const name of pending) {
      assert.throws(() => upgrade(db, name));
      assert.deepEqual(
        db
          .prepare(
            "SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
          )
          .all(),
        schema,
      );
      assert.deepEqual(db.prepare('SELECT * FROM shipments ORDER BY id').all(), rows);
    }
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    db.close();
  }
});
