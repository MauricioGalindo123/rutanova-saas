import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
const at = new Date('2026-12-04T12:00:00.000Z');
function fixture() {
  const db = new DatabaseSync(':memory:');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  let queue = Promise.resolve();
  const prepare = (sql) => {
    let values = [];
    return {
      sql,
      get values() {
        return values;
      },
      bind(...args) {
        values = args;
        return this;
      },
      async first() {
        return db.prepare(sql).get(...values) || null;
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
      const result = queue.then(() => {
        db.exec('BEGIN');
        try {
          const rows = statements.map((s) => ({ results: db.prepare(s.sql).all(...s.values) }));
          db.exec('COMMIT');
          return rows;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      });
      queue = result.catch(() => {});
      return result;
    },
  };
  db.exec(
    "INSERT INTO locations(id,department,province,district) VALUES('tracking-location','TEST','TEST','TEST')",
  );
  for (const carrier of ['marvisur', 'shalom', 'olva'])
    db.prepare(
      "INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,source) VALUES(?,?,?,'tracking-location','TEST','TEST','TEST','Synthetic address','Synthetic only')",
    ).run('tracking-agency-' + carrier, carrier, 'Synthetic ' + carrier);
  const addTenant = (id, plan = 'pro') => {
    db.prepare(
      "INSERT INTO user(id,name,email,created_at,updated_at,role) VALUES(?,?,?,1,1,'superadmin')",
    ).run('owner-' + id, 'Synthetic operator', id + '@example.test');
    db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)').run(
      id,
      'Synthetic business ' + id,
      'tracking-' + id,
      '987654321',
    );
    db.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,?)').run(id, plan);
    return {
      tenant: { id },
      user: { id: 'owner-' + id, role: 'superadmin' },
      membership: { role: 'admin', permissions: ['shipments:read', 'shipments:write'] },
      subscription: { active: 1, plan },
    };
  };
  const addShipment = (tenantId, id, carrier = 'marvisur') =>
    db
      .prepare(
        "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,document_type,document_number,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash,notes) VALUES(?,?,?,'PRIVATE RECIPIENT','999111222','dni','12345678','TEST','TEST','TEST',?,?,'synthetic',?,'synthetic-hash','PRIVATE NOTES')",
      )
      .run(id, tenantId, 'REF-' + id, carrier, 'tracking-agency-' + carrier, id);
  const env = {
    DB,
    BETTER_AUTH_SECRET: 'local-synthetic-tracking-key-noncustodial',
    TRACKING_MANUAL_ENABLED: 'true',
    TRACKING_PUBLIC_ENABLED: 'true',
    OLVA_ENABLED: 'true',
  };
  const p = addTenant('one'),
    other = addTenant('two');
  addShipment('one', 'one');
  addShipment('two', 'two');
  return { db, env, p, other, addTenant, addShipment };
}

export { fixture, at };
