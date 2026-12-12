import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  inspectProductionConfig,
  inspectProductionMigrations,
  applyProductionMigrations,
  rehearseProductionMigrations,
  PRODUCTION_TARGET,
} from '../scripts/production-check.mjs';

const root = resolve(import.meta.dirname, '..');
const config = () => JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
function withDatabase(callback) {
  const db = new DatabaseSync(':memory:');
  try {
    return callback(db);
  } finally {
    db.close();
  }
}
function seedHistoricalShipment(name, db) {
  if (name !== '0003_invariants.sql') return;
  db.exec(`
    INSERT INTO tenants(id,name,slug,phone) VALUES('synthetic-tenant','Fixture local','fixture-local','999000111');
    INSERT INTO subscriptions(tenant_id,plan_id) VALUES('synthetic-tenant','gratis');
    INSERT INTO locations(id,department,province,district) VALUES('synthetic-location','Fixture','Fixture','Fixture');
    INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,source)
      VALUES('synthetic-agency','shalom','Agencia ficticia sólo para pruebas','synthetic-location','Fixture','Fixture','Fixture','Dirección ficticia','Synthetic local fixture');
    INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash)
      VALUES('synthetic-shipment','synthetic-tenant','SYNTHETIC-ONLY','Destinatario ficticio','999000222','Fixture','Fixture','Fixture','shalom','synthetic-agency','fixture','fixture-key','fixture-hash');
  `);
}

test('producción prepara únicamente rutanova-app y una D1 nueva, con publicación y beta cerradas', () => {
  const c = config();
  assert.deepEqual(inspectProductionConfig(c), { safe: true, errors: [] });
  assert.equal(c.workers_dev, false);
  assert.equal(c.vars.PRODUCTION_RELEASE_MODE, 'locked');
  assert.match(c.d1_databases[0].database_id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  for (const filename of [
    'wrangler.demo.release.json',
    'wrangler.staging.json',
    'wrangler.landing.json',
  ]) {
    const other = JSON.parse(readFileSync(join(root, filename), 'utf8'));
    assert.notEqual(c.name, other.name);
    assert.notEqual(c.d1_databases[0].database_id, other.d1_databases?.[0]?.database_id);
  }
});

test('huellas SQL usan el mismo contenido Git LF en Windows y Linux sin permitir cambios SQL', () => {
  mkdirSync(join(root, '.test-state'), { recursive: true });
  const directory = mkdtempSync(join(root, '.test-state', 'production-line-endings-'));
  cpSync(join(root, 'migrations-production'), directory, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(directory, 'SOURCE_MANIFEST.json'), 'utf8'));
  assert.equal(manifest.hashFormat, 'sha256-git-lf-v1');
  for (const entry of manifest.entries) {
    const path = join(directory, entry.production.split('/').at(-1));
    writeFileSync(path, readFileSync(path, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  assert.equal(inspectProductionMigrations({ directory }).safe, true);
  const path = join(directory, '0015_free_beta_pilots.sql');
  writeFileSync(path, readFileSync(path, 'utf8').replace('production_pilots', 'altered_pilots'));
  assert.equal(inspectProductionMigrations({ directory }).safe, false);
});

test('guard de producción rechaza recursos ajenos, servicios adicionales, secretos públicos y apertura anticipada', () => {
  const changes = [
    (c) => (c.account_id = '55dfd9d16af8272ce9a973331b648c83'),
    (c) => (c.name = 'rutanova-demo'),
    (c) => (c.main = 'server/index.ts'),
    (c) => (c.d1_databases[0].database_id = '905feac0-3da0-449a-a5f1-0a761634f864'),
    (c) => (c.d1_databases[0].database_id = '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1'),
    (c) => (c.d1_databases[0].database_name = 'rutanova-staging-db'),
    (c) => (c.d1_databases[0].migrations_dir = 'migrations'),
    (c) => c.d1_databases.push({ ...c.d1_databases[0] }),
    (c) => (c.r2_buckets = [{ binding: 'FILES', bucket_name: 'not-authorized' }]),
    (c) => (c.queues = { producers: [{ binding: 'JOBS', queue: 'not-authorized' }] }),
    (c) => (c.services = [{ binding: 'OTHER', service: 'not-authorized' }]),
    (c) => (c.assets.run_worker_first = false),
    (c) => (c.assets.not_found_handling = 'single-page-application'),
    (c) => (c.assets.html_handling = 'auto-trailing-slash'),
    (c) => (c.workers_dev = true),
    (c) => (c.preview_urls = true),
    (c) => (c.routes = ['example.invalid/*']),
    (c) => (c.triggers.crons = ['* * * * *']),
    (c) => (c.vars.BETTER_AUTH_SECRET = 'SYNTHETIC-NEVER-A-REAL-SECRET'),
    (c) => (c.vars.STAGING_RESTRICTED = 'true'),
    (c) => (c.vars.EMAIL_FROM = 'onboarding@resend.dev'),
    (c) => (c.vars.PAID_SUBSCRIPTIONS_ENABLED = 'true'),
    (c) => (c.vars.TRACKING_DIRECT_MODE = 'live'),
    (c) => (c.vars.LOGISTICS_CATALOG_CACHE_APPROVED = 'true'),
    (c) => (c.vars.PRODUCTION_RELEASE_MODE = 'beta'),
    (c) => (c.vars.PRODUCTION_EMAIL_APPROVED = 'true'),
    (c) => (c.vars.PRODUCTION_PILOT_DAYS = '0'),
    (c) => (c.vars.PRODUCTION_PILOT_DAYS = '91'),
    (c) => (c.vars.PRODUCTION_HISTORICAL_CATALOG = 'true'),
    (c) => (c.observability.enabled = true),
  ];
  for (const change of changes) {
    const c = config();
    change(c);
    assert.equal(inspectProductionConfig(c).safe, false, String(change));
  }
});

test('release requiere UUID aprobado explícitamente y no permite beta sin correo y legales aprobados', () => {
  const c = config();
  const newId = '11111111-1111-4111-8111-111111111111'; // Synthetic identifier; no remote resource.
  c.workers_dev = true;
  c.d1_databases[0].database_id = newId;
  assert.equal(inspectProductionConfig(c, { release: true }).safe, false);
  assert.equal(
    inspectProductionConfig(c, { release: true, expectedDatabaseId: PRODUCTION_TARGET.placeholder })
      .safe,
    false,
  );
  assert.equal(inspectProductionConfig(c, { release: true, expectedDatabaseId: newId }).safe, true);
  c.vars.PRODUCTION_RELEASE_MODE = 'beta';
  assert.equal(
    inspectProductionConfig(c, { release: true, expectedDatabaseId: newId }).safe,
    false,
  );
  c.vars.PRODUCTION_EMAIL_APPROVED = 'true';
  c.vars.PRODUCTION_LEGAL_APPROVED = 'true';
  assert.equal(
    inspectProductionConfig(c, { release: true, expectedDatabaseId: newId }).safe,
    false,
  );
  c.vars.PRODUCTION_LEGAL_VERSION = '2026-12-09-commercial-v6';
  c.vars.PRODUCTION_LEGAL_EFFECTIVE_AT = '2026-11-20T17:00:00.000Z';
  assert.equal(inspectProductionConfig(c, { release: true, expectedDatabaseId: newId }).safe, true);
  c.vars.PRODUCTION_RELEASE_MODE = 'commercial';
  c.vars.PRODUCTION_PUBLIC_REGISTRATION = 'true';
  assert.equal(
    inspectProductionConfig(c, { release: true, expectedDatabaseId: newId }).safe,
    false,
  );
  assert.equal(
    inspectProductionConfig(c, {
      release: true,
      expectedDatabaseId: newId,
      publicRegistration: true,
    }).safe,
    true,
  );
  c.vars.PAID_SUBSCRIPTIONS_ENABLED = 'true';
  assert.equal(
    inspectProductionConfig(c, {
      release: true,
      expectedDatabaseId: newId,
      publicRegistration: true,
    }).safe,
    false,
  );
});

test('esquema productivo completo se instala limpio sin agencias DEMO, cuentas ni pagos y conserva planes', () => {
  const result = rehearseProductionMigrations();
  assert.equal(result.safe, true);
  assert.equal(result.integrity, 'ok');
  assert.equal(result.foreignKeyViolations, 0);
  assert.equal(result.migrations.length, 33);
  assert.equal(result.purpose, PRODUCTION_TARGET.purpose);
  assert.deepEqual(result.carriers, ['marvisur', 'olva', 'shalom']);
  assert.ok(Object.values(result.counts).every((n) => n === 0));
  assert.deepEqual(
    result.plans.map(({ id, price, monthly_limit, max_users }) => ({
      id,
      price,
      monthly_limit,
      max_users,
    })),
    [
      { id: 'gratis', price: 0, monthly_limit: 30, max_users: 1 },
      { id: 'pro', price: 59, monthly_limit: 500, max_users: 10 },
      { id: 'empresa', price: 79, monthly_limit: 3000, max_users: 10 },
    ],
  );
  withDatabase((db) => {
    applyProductionMigrations(db);
    for (const name of [
      'session',
      'account',
      'verification',
      'memberships',
      'dev_mail',
      'catalog_sync_runs',
      'tracking_direct_attempts',
    ])
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM "' + name + '"').get().n, 0);
    assert.throws(() =>
      db.prepare("UPDATE production_meta SET purpose='wrong-environment' WHERE id=1").run(),
    );
  });
});

test('migraciones productivas conservan el envío sintético previo, snapshots, consumo y restricciones', () => {
  withDatabase((db) => {
    applyProductionMigrations(db, { afterMigration: seedHistoricalShipment });
    const record = db
      .prepare(
        "SELECT id,delivery_method,carrier_name_snapshot,agency_name_snapshot,delivery_fee_cents FROM shipments WHERE id='synthetic-shipment'",
      )
      .get();
    assert.equal(record.id, 'synthetic-shipment');
    assert.equal(record.delivery_method, 'agency');
    assert.equal(record.carrier_name_snapshot, 'Shalom');
    assert.equal(record.agency_name_snapshot, 'Agencia ficticia sólo para pruebas');
    assert.equal(record.delivery_fee_cents, null);
    assert.equal(
      db
        .prepare("SELECT SUM(used) AS n FROM monthly_usage WHERE tenant_id='synthetic-tenant'")
        .get().n,
      1,
    );
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.throws(() =>
      db.prepare("UPDATE shipments SET agency_id='unknown' WHERE id='synthetic-shipment'").run(),
    );
    assert.equal(
      db.prepare("SELECT agency_id FROM shipments WHERE id='synthetic-shipment'").get().agency_id,
      'synthetic-agency',
    );
    for (const trigger of [
      'shipments_quota',
      'shipments_agency_insert',
      'manual_period_guard',
      'manual_request_review_guard',
      'reminder_change',
    ])
      assert.ok(
        db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND name=?").get(trigger),
        trigger,
      );
    assert.ok(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='staging_logo_chunks'")
        .get(),
    );
  });
});

test('manifiesto detecta SQL alterado antes del ensayo', () => {
  mkdirSync(join(root, '.test-state'), { recursive: true });
  const directory = mkdtempSync(join(root, '.test-state', 'production-migration-tamper-'));
  cpSync(join(root, 'migrations-production'), directory, { recursive: true });
  assert.equal(inspectProductionMigrations({ directory }).safe, true);
  writeFileSync(join(directory, '0009_csv_catalog.sql'), 'SELECT 1;');
  const result = inspectProductionMigrations({ directory });
  assert.equal(result.safe, false);
  assert.ok(result.errors.includes('PRODUCTION_MIGRATION_HASH'));
});

test('piloto gratuito conserva separación de pagos, vigencias y referencias válidas', () => {
  withDatabase((db) => {
    applyProductionMigrations(db, { afterMigration: seedHistoricalShipment });
    db.exec(
      "INSERT INTO user(id,name,email,created_at,updated_at,role) VALUES('synthetic-operator','Operador ficticio','operator@example.test',1,1,'superadmin')",
    );
    db.prepare(
      'INSERT INTO production_pilots(tenant_id,starts_at,ends_at,granted_by,reason) VALUES(?,?,?,?,?)',
    ).run(
      'synthetic-tenant',
      '2026-01-01T00:00:00.000Z',
      '2026-01-15T00:00:00.000Z',
      'synthetic-operator',
      'Piloto gratuito sintético de integración',
    );
    assert.equal(db.prepare('SELECT count(*) AS n FROM production_pilots').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM manual_plan_requests').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n, 0);
    assert.equal(db.prepare("SELECT price FROM plans WHERE id='empresa'").get().price, 79);
    assert.throws(() => db.exec('UPDATE production_pilots SET ends_at=starts_at'));
    assert.throws(() => db.exec("UPDATE production_pilots SET granted_by='unknown-user'"));
    assert.throws(() => db.exec('UPDATE production_pilots SET active=2'));
    assert.throws(() => db.exec("UPDATE production_pilots SET reason='short'"));
    assert.equal(
      db.prepare('SELECT granted_by FROM production_pilots').get().granted_by,
      'synthetic-operator',
    );
    assert.equal(
      db.prepare('SELECT ends_at FROM production_pilots').get().ends_at,
      '2026-01-15T00:00:00.000Z',
    );
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
});

test('respaldo SQLite sintético se restaura con historia, ledger y guardas de producción', async () => {
  mkdirSync(join(root, '.test-state'), { recursive: true });
  const directory = mkdtempSync(join(root, '.test-state', 'production-restore-'));
  const db = new DatabaseSync(':memory:');
  try {
    applyProductionMigrations(db, { afterMigration: seedHistoricalShipment });
    const file = join(directory, 'synthetic-backup.sqlite');
    await backup(db, file);
    const restored = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.deepEqual(restored.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(restored.prepare('SELECT count(*) AS n FROM shipments').get().n, 1);
      assert.equal(restored.prepare('SELECT count(*) AS n FROM d1_migrations').get().n, 33);
      assert.equal(
        restored.prepare('SELECT purpose FROM production_meta WHERE id=1').get().purpose,
        PRODUCTION_TARGET.purpose,
      );
      assert.equal(
        restored
          .prepare("SELECT SUM(used) AS n FROM monthly_usage WHERE tenant_id='synthetic-tenant'")
          .get().n,
        1,
      );
    } finally {
      restored.close();
    }
  } finally {
    db.close();
  }
});
