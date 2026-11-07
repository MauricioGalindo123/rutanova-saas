import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { runReminders } from '../server/reminders.ts';
import { defaultFulfillment } from '../shared/fulfillment.ts';
import { defaultReminders } from '../shared/operations.ts';

const dispatch = Date.parse('2026-11-10T13:30:00Z');
const hour = 3600000;
function fixture(options = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  const migrations = readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql'))
    .sort();
  assert.ok(migrations.includes('0011_operations.sql'));
  for (const file of migrations)
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let values = [];
    return {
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
  let beforeBatch;
  const DB = {
    prepare,
    async batch(statements) {
      beforeBatch?.();
      db.exec('BEGIN');
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.all());
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const fulfillment = defaultFulfillment();
  fulfillment.dispatchSchedule.dispatchTime = '08:30';
  fulfillment.dispatchSchedule.cutoffTime = '07:00';
  fulfillment.dispatchSchedule.timeZone = 'America/Lima';
  const reminderSettings = {
    ...defaultReminders(),
    cutoffMinutes: 0,
    pendingHours: null,
    ...options,
  };
  function tenant(id = 'tenant', reminders = reminderSettings, settings = fulfillment) {
    db.prepare(
      'INSERT INTO tenants(id,name,slug,phone,fulfillment_settings,reminder_settings) VALUES(?,?,?,?,?,?)',
    ).run(
      id,
      'Empresa sintética ' + id,
      id,
      '999111222',
      JSON.stringify(settings),
      JSON.stringify(reminders),
    );
    db.prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,'empresa')").run(id);
  }
  function shipment(id = 'shipment', owner = 'tenant', overrides = {}) {
    const values = {
      status: 'recibido',
      date: '2026-11-10',
      created: '2026-11-08T13:30:00Z',
      ...overrides,
    };
    db.prepare(
      `INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,
      carrier_id,agency_id,privacy_version,idempotency_key,request_hash,scheduled_date,status,created_at)
      VALUES(?,?,?,'Sintético','999111222','DEMO — departamento','DEMO — provincia','DEMO — distrito',
      'shalom','demo-shalom','qa',?,?,?,?,?)`,
    ).run(id, owner, 'RN-SYNTH-' + id, id, id, values.date, values.status, values.created);
  }
  tenant();
  const notifications = () =>
    db.prepare('SELECT * FROM notifications ORDER BY kind,target_at').all();
  return {
    db,
    env: { DB, REMINDERS_JOB_ENABLED: 'true', ENVIRONMENT: 'development' },
    tenant,
    shipment,
    notifications,
    fulfillment,
    reminderSettings,
    beforeBatch(callback) {
      beforeBatch = callback;
    },
  };
}

test('job desactivado por defecto no consulta la base ni depende de actividad del navegador', async () => {
  const env = {
    DB: {
      prepare() {
        throw new Error('No DB call expected');
      },
    },
  };
  assert.deepEqual(await runReminders(env, dispatch), {
    enabled: false,
    skipped: true,
    refreshed: 0,
    delivered: 0,
  });
});

test('programa anticipadamente y entrega avisos separados a 24 y 12 horas, sin duplicarlos', async () => {
  const f = fixture();
  f.shipment();
  assert.deepEqual(await runReminders(f.env, dispatch - 25 * hour), {
    enabled: true,
    skipped: false,
    refreshed: 1,
    delivered: 0,
  });
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule WHERE active=1').get().n, 2);
  assert.equal((await runReminders(f.env, dispatch - 24 * hour)).delivered, 1);
  assert.equal(f.notifications()[0].kind, 'dispatch:24');
  assert.equal((await runReminders(f.env, dispatch - 24 * hour)).delivered, 0);
  assert.equal((await runReminders(f.env, dispatch - 12 * hour)).delivered, 1);
  assert.deepEqual(
    f.notifications().map((n) => n.kind),
    ['dispatch:12', 'dispatch:24'],
  );
  assert.equal((await runReminders(f.env, dispatch - 11 * hour)).delivered, 0);
});

test('aviso adicional usa hora de corte de la empresa y no la de despacho', async () => {
  const f = fixture({ hoursBefore: [], cutoffMinutes: 60 });
  f.shipment();
  const cutoff = Date.parse('2026-11-10T12:00:00Z');
  assert.equal((await runReminders(f.env, cutoff - hour - 1)).delivered, 0);
  assert.equal((await runReminders(f.env, cutoff - hour)).delivered, 1);
  assert.equal(f.notifications()[0].kind, 'cutoff');
  assert.equal(f.notifications()[0].target_at, new Date(cutoff).toISOString());
  assert.equal((await runReminders(f.env, cutoff)).delivered, 0);
  assert.ok(f.notifications()[0].resolved_at);
});

test('recibido pendiente se avisa a las dos horas aun sin fecha, y termina al preparar', async () => {
  const f = fixture({ hoursBefore: [], pendingHours: 2 });
  const created = Date.parse('2026-11-08T13:30:00Z');
  f.shipment('pending', 'tenant', { date: null });
  assert.equal((await runReminders(f.env, created + 2 * hour - 1)).delivered, 0);
  assert.equal((await runReminders(f.env, created + 2 * hour)).delivered, 1);
  assert.equal(f.notifications()[0].kind, 'pending');
  assert.equal((await runReminders(f.env, dispatch)).delivered, 0);
  assert.equal(f.notifications()[0].resolved_at, null);
  f.db.exec("UPDATE shipments SET status='preparacion' WHERE id='pending'");
  assert.equal((await runReminders(f.env, dispatch + hour)).delivered, 0);
  assert.ok(f.notifications()[0].resolved_at);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule WHERE active=1').get().n, 0);
});

for (const status of ['cancelado', 'despachado']) {
  test(status + ' invalida inmediatamente avisos y no produce alertas nuevas', async () => {
    const f = fixture();
    f.shipment();
    await runReminders(f.env, dispatch - 24 * hour);
    f.db.prepare('UPDATE shipments SET status=? WHERE id=?').run(status, 'shipment');
    assert.ok(f.notifications()[0].resolved_at);
    assert.equal((await runReminders(f.env, dispatch - 12 * hour)).delivered, 0);
    assert.equal(f.notifications().length, 1);
    assert.equal(
      f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule WHERE active=1').get().n,
      0,
    );
  });
}

test('reprogramar resuelve avisos antiguos y genera identidad para la nueva fecha', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.shipment();
  await runReminders(f.env, dispatch - 24 * hour);
  const oldId = f.notifications()[0].id;
  f.db.exec("UPDATE shipments SET scheduled_date='2026-11-11' WHERE id='shipment'");
  assert.ok(f.notifications()[0].resolved_at);
  assert.equal((await runReminders(f.env, dispatch)).delivered, 1);
  const current = f.notifications().find((n) => n.resolved_at === null);
  assert.notEqual(current.id, oldId);
  assert.equal(current.target_at, '2026-11-11T13:30:00.000Z');
});

test('configuración y desactivación son por empresa; no crea avisos cruzados', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.tenant('off', { ...f.reminderSettings, enabled: false });
  f.shipment();
  f.shipment('disabled', 'off');
  assert.equal((await runReminders(f.env, dispatch - 24 * hour)).delivered, 1);
  assert.deepEqual(
    f.notifications().map((n) => n.tenant_id),
    ['tenant'],
  );
  f.db
    .prepare('UPDATE tenants SET reminder_settings=? WHERE id=?')
    .run(JSON.stringify({ ...f.reminderSettings, enabled: false }), 'tenant');
  assert.equal((await runReminders(f.env, dispatch - 12 * hour)).delivered, 0);
  assert.ok(f.notifications()[0].resolved_at);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule WHERE active=1').get().n, 0);
});

test('reactivación de un evento actual conserva el ID y la lectura individual', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.shipment();
  await runReminders(f.env, dispatch - 24 * hour);
  const id = f.notifications()[0].id;
  f.db.exec(
    "INSERT INTO user(id,name,email,created_at,updated_at)VALUES('reader','Sintético','reader@example.test',1,1)",
  );
  f.db
    .prepare('INSERT INTO notification_reads(notification_id,user_id,read_at)VALUES(?,?,?)')
    .run(id, 'reader', '2026-11-09T13:31:00Z');
  f.db
    .prepare("UPDATE tenants SET reminder_settings=? WHERE id='tenant'")
    .run(JSON.stringify({ ...f.reminderSettings, enabled: false }));
  assert.equal((await runReminders(f.env, dispatch - 23.5 * hour)).delivered, 0);
  assert.ok(f.notifications()[0].resolved_at);
  f.db
    .prepare("UPDATE tenants SET reminder_settings=? WHERE id='tenant'")
    .run(JSON.stringify(f.reminderSettings));
  assert.equal((await runReminders(f.env, dispatch - 23 * hour)).delivered, 1);
  assert.equal(f.notifications().length, 1);
  assert.equal(f.notifications()[0].id, id);
  assert.equal(f.notifications()[0].resolved_at, null);
  assert.equal(
    f.db.prepare('SELECT read_at FROM notification_reads WHERE notification_id=?').get(id).read_at,
    '2026-11-09T13:31:00Z',
  );
});

test('guardar estado y configuración sin cambios no invalida avisos ni vuelve a encolarlos', async () => {
  const f = fixture();
  f.shipment();
  await runReminders(f.env, dispatch - 24 * hour);
  const before = f.db.prepare('SELECT id,active,revision FROM reminder_schedule ORDER BY id').all();
  const notification = f.notifications()[0];
  f.db
    .exec(`UPDATE shipments SET status=status,scheduled_date=scheduled_date,delivery_method=delivery_method,
    notes='Observación sintética actualizada' WHERE id='shipment';
    UPDATE tenants SET fulfillment_settings=fulfillment_settings,reminder_settings=reminder_settings,
    active=active WHERE id='tenant';`);
  assert.equal(
    f.db.prepare("SELECT reminder_revision FROM shipments WHERE id='shipment'").get()
      .reminder_revision,
    0,
  );
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_refresh').get().n, 0);
  assert.deepEqual(
    f.db.prepare('SELECT id,active,revision FROM reminder_schedule ORDER BY id').all(),
    before,
  );
  assert.deepEqual(f.notifications(), [notification]);
  assert.deepEqual(await runReminders(f.env, dispatch - 23 * hour), {
    enabled: true,
    skipped: false,
    refreshed: 0,
    delivered: 0,
  });
  assert.equal(f.notifications()[0].resolved_at, null);
});

test('lease impide ejecución simultánea y se libera tras finalizar', async () => {
  const f = fixture();
  f.shipment();
  f.db
    .prepare('UPDATE reminder_job_gate SET lease_token=?,lease_until=?')
    .run('another-run', dispatch);
  assert.equal((await runReminders(f.env, dispatch - 24 * hour)).skipped, true);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_refresh').get().n, 1);
  f.db.exec('UPDATE reminder_job_gate SET lease_until=0');
  await runReminders(f.env, dispatch - 24 * hour);
  assert.equal(f.db.prepare('SELECT lease_token FROM reminder_job_gate').get().lease_token, null);
});

test('cambio concurrente conserva la nueva revisión del outbox y descarta el plan obsoleto', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.shipment();
  f.beforeBatch(() => {
    f.beforeBatch(undefined);
    f.db.exec("UPDATE shipments SET scheduled_date='2026-11-11' WHERE id='shipment'");
  });
  const first = await runReminders(f.env, dispatch - 24 * hour);
  assert.equal(first.refreshed, 0);
  assert.equal(first.delivered, 0);
  assert.equal(f.db.prepare('SELECT revision FROM reminder_refresh').get().revision, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule').get().n, 0);
  assert.equal((await runReminders(f.env, dispatch)).delivered, 1);
});

test('cancelación concurrente entre selección y entrega no filtra una alerta obsoleta', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.shipment();
  let batches = 0;
  f.beforeBatch(() => {
    if (++batches === 2) f.db.exec("UPDATE shipments SET status='cancelado' WHERE id='shipment'");
  });
  assert.equal((await runReminders(f.env, dispatch - 24 * hour)).delivered, 0);
  assert.equal(f.notifications().length, 0);
});

test('cada pasada limita la planificación a 5 envíos y la entrega a 20 avisos', async () => {
  const f = fixture({ hoursBefore: [24, 12, 6, 3], pendingHours: 2 });
  for (let i = 0; i < 6; i++) f.shipment('bulk-' + i);
  const first = await runReminders(f.env, dispatch - hour);
  assert.equal(first.refreshed, 5);
  assert.equal(first.delivered, 20);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_refresh').get().n, 1);
  const next = await runReminders(f.env, dispatch - hour);
  assert.equal(next.refreshed, 1);
  assert.equal(next.delivered, 10);
  assert.equal((await runReminders(f.env, dispatch - hour)).delivered, 0);
  assert.equal(f.notifications().length, 30);
});

test('una actualización no reescribe schedules históricos ya inactivos', async () => {
  const f = fixture();
  f.shipment();
  f.db
    .exec(`INSERT INTO reminder_schedule(id,tenant_id,shipment_id,kind,notify_at,target_at,revision,active)
    VALUES('historical','tenant','shipment','dispatch:24','2026-11-07T13:30:00.000Z','2026-11-08T13:30:00.000Z',0,0);
    CREATE TABLE schedule_writes(id TEXT);
    CREATE TRIGGER track_schedule_writes AFTER UPDATE ON reminder_schedule BEGIN
    INSERT INTO schedule_writes VALUES(NEW.id); END;`);
  await runReminders(f.env, dispatch - 25 * hour);
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM schedule_writes WHERE id='historical'").get().n,
    0,
  );
});

test('valida la configuración una sola vez por empresa durante cada corrida', async () => {
  const f = fixture();
  for (let i = 0; i < 5; i++) f.shipment('cached-' + i);
  const stored = f.db
    .prepare("SELECT fulfillment_settings FROM tenants WHERE id='tenant'")
    .get().fulfillment_settings;
  const parse = JSON.parse;
  let reads = 0;
  JSON.parse = function (value, ...args) {
    if (value === stored) reads++;
    return parse(value, ...args);
  };
  try {
    await runReminders(f.env, dispatch - 25 * hour);
  } finally {
    JSON.parse = parse;
  }
  assert.equal(reads, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM reminder_schedule WHERE active=1').get().n, 10);
});

test('el cache de horarios distingue delivery y agencia dentro de la misma empresa y fecha', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.fulfillment.delivery.schedule.dispatchTime = '12:30';
  f.fulfillment.delivery.schedule.timeZone = 'Europe/Madrid';
  f.db
    .prepare("UPDATE tenants SET fulfillment_settings=? WHERE id='tenant'")
    .run(JSON.stringify(f.fulfillment));
  f.shipment('agency');
  f.shipment('delivery');
  f.db.exec(`UPDATE shipments SET delivery_method='delivery',carrier_id=NULL,agency_id=NULL,
    delivery_zone_id='synthetic-zone',delivery_address='Dirección ficticia 123' WHERE id='delivery'`);
  await runReminders(f.env, dispatch - 25 * hour);
  const targets = f.db
    .prepare('SELECT shipment_id,target_at FROM reminder_schedule ORDER BY shipment_id')
    .all();
  assert.deepEqual(
    targets.map((r) => [r.shipment_id, r.target_at]),
    [
      ['agency', '2026-11-10T13:30:00.000Z'],
      ['delivery', '2026-11-10T11:30:00.000Z'],
    ],
  );
});

test('fechas vencidas no producen avisos de 24/12 horas ni de corte', async () => {
  const f = fixture({ cutoffMinutes: 60 });
  f.shipment();
  assert.equal((await runReminders(f.env, dispatch)).delivered, 0);
  assert.equal(f.notifications().length, 0);
});

test('usa la zona y hora configuradas por la empresa con fallback a la hora de corte', async () => {
  const f = fixture({ hoursBefore: [24] });
  f.fulfillment.dispatchSchedule.timeZone = 'Europe/Madrid';
  delete f.fulfillment.dispatchSchedule.dispatchTime;
  f.db.prepare('UPDATE tenants SET fulfillment_settings=?').run(JSON.stringify(f.fulfillment));
  f.shipment();
  const target = Date.parse('2026-11-10T06:00:00Z');
  assert.equal((await runReminders(f.env, target - 24 * hour)).delivered, 1);
  assert.equal(f.notifications()[0].target_at, new Date(target).toISOString());
});
