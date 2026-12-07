import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import {
  changeProductionPilot,
  commercialPilotEffective,
  ProductionPilotError,
} from '../server/production-pilots.ts';

const actor = { id: 'operator', role: 'superadmin' };
const reason = 'Prueba gratuita autorizada para el cliente piloto';
const day = 86400000;
const rejects = (code) => (e) => e instanceof ProductionPilotError && (!code || e.code === code);
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + file, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES ('operator','Operador','operator@example.test',1,'superadmin',1,1),('a','Cliente A','a@example.test',1,'user',1,1),('b','Cliente B','b@example.test',1,'user',1,1);" +
      "INSERT INTO tenants(id,name,slug,phone) VALUES('a','Empresa A','empresa-a','999111222'),('b','Empresa B','empresa-b','999111333'),('internal','Empresa interna','internal','999111444');" +
      "INSERT INTO subscriptions(tenant_id,plan_id) VALUES('a','gratis'),('b','gratis'),('internal','empresa');" +
      "INSERT INTO memberships(id,tenant_id,user_id,role) VALUES('member-a','a','a','admin'),('member-b','b','b','admin')",
  );
  let queue = Promise.resolve(),
    before;
  const DB = {
    prepare(sql) {
      let params = [];
      return {
        bind(...values) {
          params = values;
          return this;
        },
        async first() {
          return db.prepare(sql).get(...params) || null;
        },
        async all() {
          return { results: db.prepare(sql).all(...params) };
        },
      };
    },
    async batch(statements) {
      const previous = queue;
      let release;
      queue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        if (before) {
          const effect = before;
          before = undefined;
          effect();
        }
        db.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.all());
          db.exec('COMMIT');
          return results;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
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
      APP_ORIGIN: 'https://app.rutanova.org.pe',
      PRODUCTION_RELEASE_MODE: 'commercial',
    },
    beforeBatch(effect) {
      before = effect;
    },
    sub(id = 'a') {
      return { ...db.prepare('SELECT * FROM subscriptions WHERE tenant_id=?').get(id) };
    },
  };
}
function insertShipment(db, id) {
  db.prepare(
    "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,delivery_method,delivery_zone_id,delivery_address,privacy_version,idempotency_key,request_hash) VALUES(?,'a',?,'Cliente sintético','999222333','LIMA','LIMA','MIRAFLORES','delivery','zone','Dirección ficticia 123','test',?,?)",
  ).run(id, id, id, id);
}

test('superadmin verificado concede Pro15d sin pagos, conserva Empresa y otro negocio', async () => {
  const f = fixture();
  try {
    const other = f.sub('b'),
      internal = f.sub('internal'),
      before = Date.now();
    const result = await changeProductionPilot(f.env, actor, 'a', 'grant', { reason });
    assert.equal(f.sub().plan_id, 'pro');
    assert.equal(f.sub().active, 1);
    assert.equal(result.free, true);
    assert.equal(result.paymentsProcessed, false);
    assert.ok(Date.parse(result.endsAt) >= before + 15 * day);
    assert.ok(Date.parse(result.endsAt) <= Date.now() + 15 * day);
    assert.equal(await commercialPilotEffective(f.env.DB, 'a'), true);
    assert.equal(await commercialPilotEffective(f.env.DB, 'b'), null);
    assert.equal(await commercialPilotEffective(f.env.DB, 'internal'), null);
    assert.deepEqual(f.sub('b'), other);
    assert.deepEqual(f.sub('internal'), internal);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM manual_plan_requests').get().n, 0);
    const audit = f.db
      .prepare("SELECT action,metadata FROM audit_events WHERE action='production.pro_pilot_grant'")
      .get();
    assert.equal(JSON.parse(audit.metadata).free, true);
  } finally {
    f.db.close();
  }
});

test('renovar, suspender, vencer y finalizar la prueba conserva pedidos y restaura Gratis explícitamente', async () => {
  const f = fixture();
  try {
    await changeProductionPilot(f.env, actor, 'a', 'grant', { reason, days: 2 });
    insertShipment(f.db, 'before');
    const first = f.db
      .prepare("SELECT ends_at FROM production_pilots WHERE tenant_id='a'")
      .get().ends_at;
    await changeProductionPilot(f.env, actor, 'a', 'renew', { reason, days: 3 });
    const renewed = f.db
      .prepare("SELECT ends_at FROM production_pilots WHERE tenant_id='a'")
      .get().ends_at;
    assert.equal(Date.parse(renewed), Date.parse(first) + 3 * day);
    await changeProductionPilot(f.env, actor, 'a', 'suspend', { reason });
    assert.equal(await commercialPilotEffective(f.env.DB, 'a'), false);
    assert.throws(() => insertShipment(f.db, 'suspended'), /SUBSCRIPTION_INACTIVE/);
    await changeProductionPilot(f.env, actor, 'a', 'renew', { reason, days: 1 });
    f.db
      .prepare("UPDATE production_pilots SET starts_at=?,ends_at=? WHERE tenant_id='a'")
      .run(new Date(Date.now() - 2 * day).toISOString(), new Date(Date.now() - day).toISOString());
    assert.equal(await commercialPilotEffective(f.env.DB, 'a'), false);
    assert.throws(() => insertShipment(f.db, 'expired'), /SUBSCRIPTION_INACTIVE/);
    await changeProductionPilot(f.env, actor, 'a', 'finish', { reason });
    assert.equal(f.sub().plan_id, 'gratis');
    assert.equal(f.sub().active, 1);
    assert.equal(await commercialPilotEffective(f.env.DB, 'a'), null);
    insertShipment(f.db, 'after');
    assert.equal(
      f.db.prepare("SELECT COUNT(*) AS n FROM shipments WHERE tenant_id='a'").get().n,
      2,
    );
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('no permite autoasignación, correo no verificado, Empresa histórica ni entradas inválidas', async () => {
  const f = fixture();
  try {
    await assert.rejects(
      changeProductionPilot(f.env, { id: 'a', role: 'superadmin' }, 'a', 'grant', { reason }),
      rejects('PRODUCTION_PILOT_FORBIDDEN'),
    );
    await assert.rejects(
      changeProductionPilot(f.env, actor, 'internal', 'grant', { reason }),
      rejects('PRODUCTION_PILOT_PLAN_CONFLICT'),
    );
    f.db.exec("UPDATE user SET email_verified=0 WHERE id='a'");
    await assert.rejects(
      changeProductionPilot(f.env, actor, 'a', 'grant', { reason }),
      rejects('PRODUCTION_PILOT_OWNER_UNVERIFIED'),
    );
    f.db.exec("UPDATE user SET email_verified=1 WHERE id='a'");
    for (const input of [
      { reason: 'short' },
      { reason, days: 0 },
      { reason, days: 91 },
      { reason, days: 1.5 },
    ])
      await assert.rejects(
        changeProductionPilot(f.env, actor, 'a', 'grant', input),
        rejects('PRODUCTION_PILOT_INVALID'),
      );
    assert.equal(f.sub().plan_id, 'gratis');
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM production_pilots').get().n, 0);
  } finally {
    f.db.close();
  }
});

test('dos altas simultáneas y una revocación durante el batch no duplican concesiones ni auditoría', async () => {
  const f = fixture();
  try {
    const results = await Promise.allSettled(
      [1, 2].map(() => changeProductionPilot(f.env, actor, 'a', 'grant', { reason })),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    assert.equal(
      f.db
        .prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='production.pro_pilot_grant'")
        .get().n,
      1,
    );
    const changes = await Promise.allSettled(
      ['renew', 'suspend'].map((action) =>
        changeProductionPilot(f.env, actor, 'a', action, { reason, days: 1 }),
      ),
    );
    assert.equal(changes.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(changes.filter((r) => r.status === 'rejected').length, 1);
    assert.equal(
      f.db.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE tenant_id='a'").get().n,
      2,
    );
    f.beforeBatch(() => f.db.exec("UPDATE user SET role='user' WHERE id='operator'"));
    await assert.rejects(
      changeProductionPilot(f.env, actor, 'b', 'grant', { reason }),
      rejects('PRODUCTION_PILOT_CHANGED'),
    );
    assert.equal(f.sub('b').plan_id, 'gratis');
    assert.equal(
      f.db.prepare("SELECT COUNT(*) AS n FROM production_pilots WHERE tenant_id='b'").get().n,
      0,
    );
  } finally {
    f.db.close();
  }
});
