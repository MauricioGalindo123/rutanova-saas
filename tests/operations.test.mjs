import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { runMaintenance, retentionPreview } from '../server/maintenance.ts';
import { exportR2Objects, restoreR2Objects } from '../server/recovery.ts';
import {
  createLocalBackup,
  verifyLocalBackup,
  restoreLocalBackup,
  inspectDatabase,
} from '../scripts/recovery.mjs';

function d1(db) {
  const wrap = (sql) => ({
    values: [],
    bind(...values) {
      this.values = values;
      return this;
    },
    async first() {
      return db.prepare(sql).get(...this.values) || null;
    },
    async all() {
      return { results: db.prepare(sql).all(...this.values) };
    },
    async run() {
      return { meta: db.prepare(sql).run(...this.values) };
    },
  });
  return {
    prepare: wrap,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
function fixture(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of [
    '0001_schema.sql',
    '0002_demo.sql',
    '0003_invariants.sql',
    '0004_fulfillment.sql',
    '0006_operations.sql',
  ])
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  db.exec(`INSERT INTO tenants(id,name,slug,phone,retention_days,retention_enabled,retention_approved_at,logo_key)
    VALUES ('a','Empresa A','a','999111222',30,1,'2026-10-01T00:00:00.000Z','logos/a/logo.png'),
    ('b','Empresa B','b','999111222',30,0,NULL,NULL);
    INSERT INTO subscriptions(tenant_id,plan_id) VALUES ('a','gratis'),('b','gratis');`);
  for (const [id, tenant, created] of [
    ['old-a', 'a', '2026-01-01T00:00:00.000Z'],
    ['new-a', 'a', '2026-10-25T00:00:00.000Z'],
    ['old-b', 'b', '2026-01-01T00:00:00.000Z'],
  ])
    db.prepare(
      `INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,
      carrier_id,agency_id,privacy_version,idempotency_key,request_hash,created_at)
      VALUES (?,?,?,'Sintético','999111222','DEMO — departamento','DEMO — provincia','DEMO — distrito','shalom','demo-shalom','qa',?,?,?)`,
    ).run(id, tenant, 'RN-' + id, id, id, created);
  return db;
}
const clock = new Date('2026-10-30T15:00:00.000Z');
test('retención simula por defecto, respeta aprobación por tenant y evita duplicar una ejecución', async () => {
  const db = fixture();
  try {
    const env = { DB: d1(db) };
    assert.equal(await retentionPreview(env.DB, 'a', clock), 1);
    assert.equal(
      await retentionPreview(env.DB, 'b', clock),
      1,
      'La vista previa muestra el efecto aunque aún no esté autorizado.',
    );
    const preview = await runMaintenance(env, { now: clock, retryDelayMs: 0 });
    assert.equal(preview.mode, 'dry-run');
    assert.equal(preview.eligible, 1);
    assert.equal(preview.deleted, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shipments').get().count, 3);
    const duplicate = await runMaintenance(env, { now: clock, retryDelayMs: 0 });
    assert.equal(duplicate.skipped, true);
    const applied = await runMaintenance(
      { ...env, RETENTION_MODE: 'delete' },
      { now: new Date(clock.getTime() + 3600000), batchSize: 1, maxBatches: 1, retryDelayMs: 0 },
    );
    assert.equal(applied.deleted, 1);
    assert.deepEqual(
      db
        .prepare('SELECT id FROM shipments ORDER BY id')
        .all()
        .map((row) => row.id),
      ['new-a', 'old-b'],
    );
    assert.equal(
      db.prepare("SELECT status FROM maintenance_runs WHERE mode='delete'").get().status,
      'completed',
    );
    const events = db
      .prepare("SELECT metadata FROM audit_events WHERE action='maintenance.retention'")
      .all();
    assert.equal(events.length, 2);
    assert.ok(events.every((row) => !row.metadata.includes('Sintético')));
  } finally {
    db.close();
  }
});
test('retención reintenta de forma acotada y no elimina sin aprobación explícita', async () => {
  const db = fixture();
  try {
    db.exec('UPDATE tenants SET retention_enabled=0,retention_approved_at=NULL');
    const database = d1(db);
    let failures = 0;
    const original = database.prepare;
    database.prepare = (sql) => {
      const statement = original(sql);
      if (sql.startsWith('INSERT INTO maintenance_runs')) {
        const first = statement.first.bind(statement);
        statement.first = async () => {
          if (failures++ < 1) throw new Error('synthetic transient');
          return first();
        };
      }
      return statement;
    };
    const result = await runMaintenance(
      { DB: database, RETENTION_MODE: 'delete' },
      { now: clock, retryDelayMs: 0 },
    );
    assert.equal(failures, 2);
    assert.equal(result.deleted, 0);
    assert.equal(result.eligible, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM shipments').get().count, 3);
  } finally {
    db.close();
  }
});
test('respaldo y restauración local preservan relaciones D1, objetos y rechazan corrupción o sobreescritura', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rutanova-recovery-'));
  const source = join(root, 'source.sqlite');
  const db = fixture(source);
  db.close();
  const objects = join(root, 'source-objects');
  mkdirSync(join(objects, 'logos/a'), { recursive: true });
  writeFileSync(join(objects, 'logos/a/logo.png'), Buffer.from('synthetic image bytes'));
  const backup = join(root, 'backup');
  const target = join(root, 'isolated');
  assert.deepEqual(
    await createLocalBackup({
      database: source,
      objects,
      output: backup,
      acknowledgeStopped: true,
      objectsMetadata: {
        'logos/a/logo.png': {
          httpMetadata: { contentType: 'image/png' },
          customMetadata: { fixture: 'true' },
        },
      },
    }),
    {
      tables: inspectDatabase(source).counts
        ? Object.keys(inspectDatabase(source).counts).length
        : 0,
      objects: 1,
    },
  );
  const manifest = await verifyLocalBackup(backup);
  assert.deepEqual(manifest.logoKeys, ['logos/a/logo.png']);
  await restoreLocalBackup({ input: backup, target, confirmation: 'RESTAURAR EN ENTORNO AISLADO' });
  assert.deepEqual(inspectDatabase(join(target, 'database.sqlite')), inspectDatabase(source));
  assert.deepEqual(
    await readFile(join(target, 'objects/logos/a/logo.png')),
    await readFile(join(objects, 'logos/a/logo.png')),
  );
  await assert.rejects(
    () =>
      restoreLocalBackup({ input: backup, target, confirmation: 'RESTAURAR EN ENTORNO AISLADO' }),
    /ya existe/,
  );
  await assert.rejects(
    () => restoreLocalBackup({ input: backup, target: join(root, 'unsafe'), confirmation: 'yes' }),
    /confirmación/,
  );
  const malicious = structuredClone(manifest);
  malicious.objects[0].key = '../outside';
  malicious.objects[0].file = 'objects/../outside';
  await writeFile(join(backup, 'manifest.json'), JSON.stringify(malicious));
  await assert.rejects(() => verifyLocalBackup(backup), /Ruta/);
  await writeFile(join(backup, 'manifest.json'), JSON.stringify(manifest));
  assert.deepEqual(manifest.objects[0].httpMetadata, { contentType: 'image/png' });
  await writeFile(join(backup, 'objects/logos/a/logo.png'), 'tampered');
  await assert.rejects(() => verifyLocalBackup(backup), /Integridad/);
  await assert.rejects(
    () =>
      restoreLocalBackup({
        input: backup,
        target: join(root, 'corrupt'),
        confirmation: 'RESTAURAR EN ENTORNO AISLADO',
      }),
    /Integridad/,
  );
});
test('respaldo rechaza logos ausentes, destinos existentes y rutas que escapan del manifiesto', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rutanova-recovery-invalid-'));
  const source = join(root, 'source.sqlite');
  fixture(source).close();
  const objects = join(root, 'objects');
  await mkdir(objects);
  await assert.rejects(
    () =>
      createLocalBackup({
        database: source,
        objects,
        output: join(root, 'missing'),
        acknowledgeStopped: true,
      }),
    /Faltan objetos/,
  );
  await assert.rejects(
    () =>
      createLocalBackup({ database: source, objects, output: objects, acknowledgeStopped: true }),
    /ya existe/,
  );
  await assert.rejects(
    () => createLocalBackup({ database: source, objects, output: join(root, 'not-stopped') }),
    /Detén/,
  );
});
function bucket() {
  const objects = new Map();
  return {
    objects,
    async list() {
      return {
        objects: [...objects].map(([key, row]) => ({ key, size: row.body.length })),
        truncated: false,
      };
    },
    async get(key) {
      const row = objects.get(key);
      return row
        ? {
            ...row,
            size: row.body.length,
            async arrayBuffer() {
              return Uint8Array.from(row.body).buffer;
            },
          }
        : null;
    },
    async head(key) {
      return objects.has(key) ? {} : null;
    },
    async put(key, body, metadata) {
      if (objects.has(key)) return null;
      objects.set(key, {
        body: Buffer.from(body),
        httpMetadata: metadata.httpMetadata,
        customMetadata: metadata.customMetadata,
      });
      return {};
    },
  };
}
test('R2 binding exporta bytes y metadatos y solo restaura en un destino local vacío', async () => {
  const source = bucket();
  source.objects.set('logos/a/logo.png', {
    body: Buffer.from('PNG synthetic'),
    httpMetadata: { contentType: 'image/png' },
    customMetadata: { kind: 'synthetic' },
  });
  const exported = [];
  for await (const item of exportR2Objects(source)) exported.push(item);
  assert.equal(exported[0].sha256, createHash('sha256').update('PNG synthetic').digest('hex'));
  const destination = bucket();
  assert.deepEqual(await restoreR2Objects(destination, exported, 'isolated-local'), {
    restored: 1,
  });
  assert.deepEqual(destination.objects.get(exported[0].key).httpMetadata, {
    contentType: 'image/png',
  });
  await assert.rejects(
    () => restoreR2Objects(destination, exported, 'isolated-local'),
    /NOT_EMPTY/,
  );
  await assert.rejects(() => restoreR2Objects(bucket(), exported, 'production'), /ISOLATED/);
  await assert.rejects(
    () => restoreR2Objects(bucket(), [{ ...exported[0], sha256: 'bad' }], 'isolated-local'),
    /INTEGRITY/,
  );
});

test('mantenimiento concurrente toma una sola lease y los lotes acotados continúan sin tocar otra empresa', async () => {
  const db = fixture();
  try {
    db.exec(`INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,
      carrier_id,agency_id,privacy_version,idempotency_key,request_hash,created_at)
      SELECT 'old-a-2',tenant_id,'RN-old-a-2',recipient_name,phone,department,province,district,
      carrier_id,agency_id,privacy_version,'old-a-2','old-a-2',created_at FROM shipments WHERE id='old-a'`);
    const env = { DB: d1(db) };
    const calls = await Promise.all([
      runMaintenance(env, { now: clock, retryDelayMs: 0 }),
      runMaintenance(env, { now: clock, retryDelayMs: 0 }),
    ]);
    assert.equal(calls.filter((row) => row.skipped).length, 1);
    const first = await runMaintenance(
      { ...env, RETENTION_MODE: 'delete' },
      { now: new Date(clock.getTime() + 3600000), batchSize: 1, maxBatches: 1, retryDelayMs: 0 },
    );
    assert.equal(first.deleted, 1);
    assert.equal(first.more, true);
    const second = await runMaintenance(
      { ...env, RETENTION_MODE: 'delete' },
      { now: new Date(clock.getTime() + 7200000), batchSize: 1, maxBatches: 1, retryDelayMs: 0 },
    );
    assert.equal(second.deleted, 1);
    assert.equal(second.more, false);
    assert.deepEqual(
      db
        .prepare('SELECT id FROM shipments ORDER BY id')
        .all()
        .map((row) => row.id),
      ['new-a', 'old-b'],
    );
  } finally {
    db.close();
  }
});

test('expediente de privacidad conserva consentimiento y rechaza cierre sin identidad verificada', () => {
  const db = fixture();
  try {
    const insert =
      db.prepare(`INSERT INTO privacy_requests(id,reference,tenant_id,type,email,details,consent_version,accepted_at,status)
      VALUES (?,?,?,'access','synthetic@example.test','Petición sintética','qa','2026-10-30T15:00:00.000Z',?)`);
    insert.run('request-a', 'DR-TEST-A', 'a', 'pending_verification');
    assert.throws(() => insert.run('invalid', 'DR-INVALID', 'a', 'completed'), /CHECK/);
    assert.throws(
      () => insert.run('foreign', 'DR-FOREIGN', 'no-tenant', 'pending_verification'),
      /FOREIGN KEY/,
    );
    const row = db
      .prepare('SELECT status,consent_version FROM privacy_requests WHERE id=?')
      .get('request-a');
    assert.deepEqual({ ...row }, { status: 'pending_verification', consent_version: 'qa' });
  } finally {
    db.close();
  }
});
