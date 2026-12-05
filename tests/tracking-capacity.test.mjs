import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { applyProductionMigrations } from '../scripts/production-check.mjs';

test('bounded local scenario: 100 synthetic companies and 10000 orders, indexed tenant pages; projection is not a capacity guarantee', () => {
  const db = new DatabaseSync(':memory:');
  try {
    applyProductionMigrations(db);
    db.exec(
      "INSERT INTO locations(id,department,province,district) VALUES('capacity-location','LIMA','LIMA','MIRAFLORES'); INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,source) VALUES('capacity-agency','marvisur','SYNTHETIC LOCAL ONLY','capacity-location','LIMA','LIMA','MIRAFLORES','Dirección ficticia 123','SYNTHETIC LOCAL ONLY');",
    );
    const tenant = db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)');
    const subscription = db.prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,'pro')");
    for (let index = 0; index < 100; index++) {
      tenant.run(
        'capacity-' + index,
        'Empresa sintética ' + index,
        'capacity-' + index,
        '999000111',
      );
      subscription.run('capacity-' + index);
    }
    const bytes = () =>
      db.prepare('PRAGMA page_count').get().page_count *
      db.prepare('PRAGMA page_size').get().page_size;
    const baselineBytes = bytes(),
      changes = db.prepare('SELECT total_changes() AS n').get().n;
    const insert = db.prepare(
      "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash) VALUES(?,?,?,'Comprador sintético','999000222','LIMA','LIMA','MIRAFLORES','marvisur','capacity-agency','synthetic-only',?,?)",
    );
    const started = performance.now();
    db.exec('BEGIN');
    for (let index = 0; index < 10000; index++)
      insert.run(
        'capacity-order-' + index,
        'capacity-' + (index % 100),
        'CAPACITY-' + index,
        'capacity-key-' + index,
        'synthetic-hash-' + index,
      );
    db.exec('COMMIT');
    const elapsedMs = performance.now() - started,
      allocatedBytes = bytes() - baselineBytes;
    const sql =
      'SELECT id,reference,status FROM shipments WHERE tenant_id=? ORDER BY created_at DESC,id DESC LIMIT 25';
    const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all('capacity-0');
    assert(
      plan.some((row) => /SEARCH.*USING.*INDEX/i.test(row.detail)),
      JSON.stringify(plan),
    );
    assert.equal(db.prepare(sql).all('capacity-0').length, 25);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS n FROM shipments WHERE tenant_id='capacity-0'").get().n,
      100,
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shipments').get().n, 10000);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const rowChanges = db.prepare('SELECT total_changes() AS n').get().n - changes;
    const report = {
      localSyntheticOnly: true,
      remoteRequests: 0,
      companies: 100,
      orders: 10000,
      sqliteInsertElapsedMs: Math.round(elapsedMs),
      allocatedBytes,
      allocatedBytesPerOrder: Math.ceil(allocatedBytes / 10000),
      sqlRowChangesPerOrder: rowChanges / 10000,
      projection100000OrdersBytes: allocatedBytes * 10,
      tenantPageSize: 25,
      indexedTenantRead: true,
      trackingHistoryNotIncludedInProjection: true,
      limits:
        'SQLite-only allocation including local indices/triggers. Row-change count excludes D1 index billing. No HTTP/Workers throughput, latency, uptime or production capacity guarantee.',
    };
    mkdirSync(new URL('../test-results/', import.meta.url), { recursive: true });
    writeFileSync(
      new URL('../test-results/tracking-capacity.json', import.meta.url),
      JSON.stringify(report, null, 2) + '\n',
    );
  } finally {
    db.close();
  }
});
