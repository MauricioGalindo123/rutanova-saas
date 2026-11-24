import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { changeProductionPilot, ProductionPilotError } from '../server/production-pilots.ts';

const day = 86400000;
const operator = { id: 'operator', role: 'superadmin' };
const reason = 'Revisión gratuita del piloto sintético';
const rejects = (status, code) => (error) =>
  error instanceof ProductionPilotError &&
  error.status === status &&
  (!code || error.code === code);

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations-production/', import.meta.url))
    // These tests exercise the original beta SQL admission contract. Migration
    // 0019 deliberately transitions production to commercial admission; its
    // removal of the pilot-only trigger is covered by two-commercial-plans.
    .filter((name) => /^\d{4}_.+\.sql$/.test(name) && Number(name.slice(0, 4)) < 19)
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + name, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('operator','Operador sintético','pilot-admin@example.test',1,'superadmin',1,1),('owner','Dueño sintético','pilot-owner@example.test',1,'user',1,1);" +
      "INSERT INTO tenants(id,name,slug,phone) VALUES('tenant-a','Empresa sintética A','pilot-a','999111222'),('tenant-b','Empresa sintética B','pilot-b','999111333');" +
      "INSERT INTO subscriptions(tenant_id,plan_id) VALUES('tenant-a','empresa'),('tenant-b','empresa');" +
      "INSERT INTO memberships(id,tenant_id,user_id,role) VALUES('owner-membership','tenant-a','owner','admin')",
  );
  const now = Date.now();
  const insert = db.prepare(
    'INSERT INTO production_pilots(tenant_id,starts_at,ends_at,granted_by,reason,updated_at) VALUES(?,?,?,?,?,?)',
  );
  for (const tenant of ['tenant-a', 'tenant-b'])
    insert.run(
      tenant,
      new Date(now - 2 * day).toISOString(),
      new Date(now + 2 * day).toISOString(),
      operator.id,
      reason,
      new Date(now).toISOString(),
    );
  let beforeBatch;
  let batchQueue = Promise.resolve();
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...input) {
          values = input;
          return this;
        },
        async first() {
          return db.prepare(sql).get(...values) || null;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
      };
    },
    async batch(statements) {
      // D1 serializes transactions; serialize whole SQLite batches, not individual statements.
      const previous = batchQueue;
      let release;
      batchQueue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        if (beforeBatch) {
          const effect = beforeBatch;
          beforeBatch = undefined;
          effect();
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.all());
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } finally {
        release();
      }
    },
  };
  return {
    db,
    env: {
      DB,
      ENVIRONMENT: 'production',
      APP_ORIGIN: 'https://rutanova-app.rutanova-saas.workers.dev',
      PRODUCTION_RELEASE_MODE: 'beta',
    },
    snapshot: (tenant = 'tenant-a') =>
      db
        .prepare('SELECT ends_at,updated_at,active FROM production_pilots WHERE tenant_id=?')
        .get(tenant),
    beforeBatch(effect) {
      beforeBatch = effect;
    },
  };
}
const rows = (db, table) => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all();
const unchangedSnapshot = (db) =>
  JSON.stringify(
    [
      'production_pilots',
      'subscriptions',
      'audit_events',
      'manual_plan_requests',
      'manual_subscription_periods',
      'plans',
      'shipments',
    ].map((table) => rows(db, table)),
  );
function shipment(db, identifier = 'historical', tenant = 'tenant-a') {
  db.prepare(
    "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,delivery_method,delivery_zone_id,delivery_address,privacy_version,idempotency_key,request_hash) VALUES(?,?,?,'Destinatario sintético','999222333','LIMA','LIMA','MIRAFLORES','delivery','synthetic-zone','Dirección ficticia 123','unit-v1',?,?)",
  ).run(identifier, tenant, 'SYNTHETIC-' + identifier, identifier, identifier);
}

test('dominio comercial permite gestión del piloto autorizado y conserva otra empresa', async () => {
  const f = fixture();
  f.env.APP_ORIGIN = 'https://app.rutanova.org.pe';
  try {
    const other = f.snapshot('tenant-b');
    await changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason, days: 1 });
    assert.deepEqual(f.snapshot('tenant-b'), other);
    await assert.rejects(
      changeProductionPilot(f.env, { id: 'owner', role: 'admin' }, 'tenant-a', 'suspend', {
        reason,
      }),
      rejects(403),
    );
    for (const invalidOrigin of [
      'https://app.rutanova.org.pe.evil.test',
      'http://app.rutanova.org.pe',
      'https://rutanova.org.pe',
    ])
      await assert.rejects(
        changeProductionPilot(
          { ...f.env, APP_ORIGIN: invalidOrigin },
          operator,
          'tenant-a',
          'renew',
          { reason },
        ),
        rejects(404),
      );
  } finally {
    f.db.close();
  }
});

test('el servicio exige producción independiente y superadmin; el dueño de una empresa no obtiene acceso global', async () => {
  const f = fixture();
  try {
    const original = unchangedSnapshot(f.db);
    for (const override of [
      { ENVIRONMENT: 'development' },
      { APP_ORIGIN: 'https://rutanova-staging.tiendamm.workers.dev' },
      { PRODUCTION_RELEASE_MODE: 'locked' },
    ])
      await assert.rejects(
        changeProductionPilot({ ...f.env, ...override }, operator, 'tenant-a', 'renew', { reason }),
        rejects(404),
      );
    await assert.rejects(
      changeProductionPilot(f.env, { id: 'owner', role: 'admin' }, 'tenant-a', 'renew', { reason }),
      rejects(403),
    );
    await assert.rejects(
      changeProductionPilot(f.env, { id: 'owner', role: 'superadmin' }, 'tenant-a', 'renew', {
        reason,
      }),
      rejects(403),
    );
    f.db.exec("UPDATE user SET email_verified=0 WHERE id='operator'");
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason }),
      rejects(403),
    );
    f.db.exec("UPDATE user SET email_verified=1 WHERE id='operator'");
    f.db.exec('DELETE FROM production_meta');
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason }),
      rejects(503),
    );
    assert.equal(unchangedSnapshot(f.db), original);
    f.db.exec('DROP TABLE production_meta');
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason }),
      rejects(503),
    );
    assert.equal(unchangedSnapshot(f.db), original);
    f.db.exec(
      "CREATE TABLE production_meta(id INTEGER PRIMARY KEY,purpose TEXT); INSERT INTO production_meta VALUES(1,'rutanova-invitation-demo-v1')",
    );
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason }),
      rejects(503),
    );
    assert.equal(unchangedSnapshot(f.db), original);
  } finally {
    f.db.close();
  }
});

test('valida motivo y días de 1 a 90; no extiende más de 90 días desde hoy ni crea pagos', async () => {
  const f = fixture();
  try {
    const original = unchangedSnapshot(f.db);
    for (const input of [
      { reason: 'corto' },
      { reason: 'x'.repeat(301) },
      { reason, days: 0 },
      { reason, days: 91 },
      { reason, days: 1.5 },
      { reason, days: NaN },
      { reason, days: '14' },
    ])
      await assert.rejects(
        changeProductionPilot(f.env, operator, 'tenant-a', 'renew', input),
        rejects(422),
      );
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason, days: 90 }),
      rejects(422, 'PRODUCTION_PILOT_TOO_LONG'),
    );
    await assert.rejects(
      changeProductionPilot(f.env, operator, 'missing-tenant', 'renew', { reason }),
      rejects(404),
    );
    assert.equal(unchangedSnapshot(f.db), original);
    const before = Date.now();
    f.db
      .prepare('UPDATE production_pilots SET ends_at=? WHERE tenant_id=?')
      .run(new Date(before - day).toISOString(), 'tenant-a');
    const result = await changeProductionPilot(f.env, operator, 'tenant-a', 'renew', {
      reason,
      days: 90,
    });
    assert.ok(Date.parse(result.endsAt) >= before + 90 * day);
    assert.ok(Date.parse(result.endsAt) <= Date.now() + 90 * day);
    assert.equal(result.free, true);
    assert.equal(result.paymentsProcessed, false);
    assert.equal(rows(f.db, 'manual_plan_requests').length, 0);
    assert.equal(rows(f.db, 'manual_subscription_periods').length, 0);
  } finally {
    f.db.close();
  }
});

test('renovar y suspender conservan historia, precios, otras empresas y una auditoría por cambio', async () => {
  const f = fixture();
  try {
    shipment(f.db);
    const originalShipment = rows(f.db, 'shipments');
    const originalPlans = rows(f.db, 'plans');
    const otherPilot = f.db
      .prepare("SELECT * FROM production_pilots WHERE tenant_id='tenant-b'")
      .get();
    const otherSubscription = f.db
      .prepare("SELECT * FROM subscriptions WHERE tenant_id='tenant-b'")
      .get();
    const old = f.snapshot();
    const startsAt = f.db
      .prepare("SELECT starts_at FROM production_pilots WHERE tenant_id='tenant-a'")
      .get().starts_at;
    const renewed = await changeProductionPilot(f.env, operator, 'tenant-a', 'renew', {
      reason: '  ' + reason + '  ',
    });
    assert.equal(Date.parse(renewed.endsAt), Date.parse(old.ends_at) + 14 * day);
    assert.equal(f.snapshot().active, 1);
    assert.equal(
      f.db.prepare("SELECT active FROM subscriptions WHERE tenant_id='tenant-a'").get().active,
      1,
    );
    const suspended = await changeProductionPilot(f.env, operator, 'tenant-a', 'suspend', {
      reason,
    });
    assert.equal(suspended.endsAt, renewed.endsAt);
    assert.equal(f.snapshot().active, 0);
    assert.equal(
      f.db.prepare("SELECT active FROM subscriptions WHERE tenant_id='tenant-a'").get().active,
      0,
    );
    assert.equal(
      f.db.prepare("SELECT starts_at FROM production_pilots WHERE tenant_id='tenant-a'").get()
        .starts_at,
      startsAt,
    );
    const audit = rows(f.db, 'audit_events');
    assert.deepEqual(
      audit.map((row) => row.action),
      ['production.pilot_renew', 'production.pilot_suspend'],
    );
    assert.deepEqual(JSON.parse(audit[0].metadata).previous, {
      endsAt: old.ends_at,
      active: old.active,
    });
    assert.equal(JSON.parse(audit[1].metadata).free, true);
    assert.equal(JSON.parse(audit[1].metadata).reason, reason);
    assert.deepEqual(rows(f.db, 'shipments'), originalShipment);
    assert.deepEqual(rows(f.db, 'plans'), originalPlans);
    assert.deepEqual(
      f.db.prepare("SELECT * FROM production_pilots WHERE tenant_id='tenant-b'").get(),
      otherPilot,
    );
    assert.deepEqual(
      f.db.prepare("SELECT * FROM subscriptions WHERE tenant_id='tenant-b'").get(),
      otherSubscription,
    );
    assert.equal(rows(f.db, 'manual_plan_requests').length, 0);
    assert.equal(rows(f.db, 'manual_subscription_periods').length, 0);
    assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    f.db.close();
  }
});

test('carrera real renovar/suspender: un solo CAS gana, el perdedor no altera suscripción ni auditoría', async () => {
  for (const actions of [
    ['renew', 'suspend'],
    ['suspend', 'renew'],
  ]) {
    const f = fixture();
    try {
      shipment(f.db);
      const originalShipment = rows(f.db, 'shipments');
      const expected = f.snapshot();
      const results = await Promise.allSettled(
        actions.map((action) =>
          changeProductionPilot(f.env, operator, 'tenant-a', action, { reason, days: 1 }, expected),
        ),
      );
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      const loser = results.find((result) => result.status === 'rejected');
      assert.ok(rejects(409, 'PRODUCTION_PILOT_CHANGED')(loser.reason));
      const winner = actions[results.findIndex((result) => result.status === 'fulfilled')];
      const current = f.snapshot();
      const subscription = f.db
        .prepare("SELECT active,updated_at FROM subscriptions WHERE tenant_id='tenant-a'")
        .get();
      assert.equal(current.active, Number(winner === 'renew'));
      assert.equal(
        current.ends_at,
        winner === 'renew'
          ? new Date(Date.parse(expected.ends_at) + day).toISOString()
          : expected.ends_at,
      );
      assert.equal(subscription.active, current.active);
      assert.equal(subscription.updated_at, current.updated_at);
      const audit = rows(f.db, 'audit_events');
      assert.equal(audit.length, 1);
      assert.equal(audit[0].action, 'production.pilot_' + winner);
      assert.deepEqual(JSON.parse(audit[0].metadata).previous, {
        endsAt: expected.ends_at,
        active: expected.active,
      });
      assert.deepEqual(rows(f.db, 'shipments'), originalShipment);
    } finally {
      f.db.close();
    }
  }
});

test('CAS avanza incluso al suspender dos veces en el mismo milisegundo y con estado ya suspendido', async (t) => {
  const f = fixture();
  try {
    f.db.exec(
      "UPDATE production_pilots SET active=0 WHERE tenant_id='tenant-a'; UPDATE subscriptions SET active=0 WHERE tenant_id='tenant-a'",
    );
    const expected = f.snapshot();
    t.mock.method(Date, 'now', () => Date.parse(expected.updated_at));
    const result = await Promise.allSettled(
      [1, 2].map(() =>
        changeProductionPilot(f.env, operator, 'tenant-a', 'suspend', { reason }, expected),
      ),
    );
    assert.equal(result.filter((row) => row.status === 'fulfilled').length, 1);
    assert.equal(Date.parse(f.snapshot().updated_at), Date.parse(expected.updated_at) + 1);
    assert.equal(rows(f.db, 'audit_events').length, 1);
    assert.ok(rejects(409)(result.find((row) => row.status === 'rejected').reason));
  } finally {
    f.db.close();
  }
});

test('revocar actor o identidad D1 entre preflight y batch bloquea todas las mutaciones', async () => {
  for (const reasonForRevocation of ['actor', 'purpose']) {
    const f = fixture();
    try {
      const original = unchangedSnapshot(f.db);
      f.beforeBatch(() =>
        f.db.exec(
          reasonForRevocation === 'actor'
            ? "UPDATE user SET role='user' WHERE id='operator'"
            : 'DELETE FROM production_meta',
        ),
      );
      await assert.rejects(
        changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason, days: 1 }),
        rejects(409),
      );
      assert.equal(unchangedSnapshot(f.db), original);
    } finally {
      f.db.close();
    }
  }
});

test('el trigger productivo bloquea registros vencidos, futuros o suspendidos aun con suscripción activa', async () => {
  const f = fixture();
  try {
    shipment(f.db, 'before-expiry');
    const before = rows(f.db, 'shipments');
    const usage = rows(f.db, 'monthly_usage');
    f.db
      .prepare('UPDATE production_pilots SET ends_at=? WHERE tenant_id=?')
      .run(new Date(Date.now() - 1000).toISOString(), 'tenant-a');
    assert.equal(
      f.db.prepare("SELECT active FROM subscriptions WHERE tenant_id='tenant-a'").get().active,
      1,
    );
    assert.throws(() => shipment(f.db, 'expired-at-insert'), /SUBSCRIPTION_INACTIVE/);
    assert.deepEqual(rows(f.db, 'shipments'), before);
    assert.deepEqual(rows(f.db, 'monthly_usage'), usage);
    await changeProductionPilot(f.env, operator, 'tenant-a', 'renew', { reason, days: 1 });
    shipment(f.db, 'after-renewal');
    await changeProductionPilot(f.env, operator, 'tenant-a', 'suspend', { reason });
    f.db.exec("UPDATE subscriptions SET active=1 WHERE tenant_id='tenant-a'");
    assert.throws(() => shipment(f.db, 'suspended-at-insert'), /SUBSCRIPTION_INACTIVE/);
    f.db
      .prepare('UPDATE production_pilots SET active=1,starts_at=?,ends_at=? WHERE tenant_id=?')
      .run(
        new Date(Date.now() + day).toISOString(),
        new Date(Date.now() + 2 * day).toISOString(),
        'tenant-a',
      );
    assert.throws(() => shipment(f.db, 'not-started-at-insert'), /SUBSCRIPTION_INACTIVE/);
    assert.equal(rows(f.db, 'shipments').length, 2);
    assert.equal(f.db.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    f.db.close();
  }
});
