import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import {
  ManualBillingService,
  effectiveManualSubscription,
  registerManualSubscriptions,
} from '../server/manual-subscriptions.ts';
import {
  manualPaymentSchema,
  manualReviewSchema,
  subscriptionNotice,
} from '../shared/manual-subscriptions.ts';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_schema.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../migrations/0002_demo.sql', import.meta.url), 'utf8'));
  sqlite.exec(
    readFileSync(new URL('../migrations/0013_manual_subscriptions.sql', import.meta.url), 'utf8'),
  );
  for (const [id, role] of [
    ['owner-a', 'user'],
    ['owner-b', 'user'],
    ['operator', 'superadmin'],
    ['collaborator', 'user'],
  ]) {
    sqlite
      .prepare('INSERT INTO user(id,name,email,created_at,updated_at,role) VALUES (?,?,?,?,?,?)')
      .run(id, id, `${id}@example.invalid`, 1, 1, role);
  }
  for (const id of ['a', 'b']) {
    sqlite
      .prepare('INSERT INTO tenants(id,name,slug,phone) VALUES (?,?,?,?)')
      .run(id, `Empresa ${id}`, id, '999111222');
    sqlite.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES (?,?)').run(id, 'gratis');
  }
  function prepare(sql) {
    let values = [];
    const statement = {
      bind(...bindings) {
        values = bindings;
        return statement;
      },
      async first() {
        return sqlite.prepare(sql).get(...values) || null;
      },
      async all() {
        return { results: sqlite.prepare(sql).all(...values) };
      },
      async run() {
        return { meta: sqlite.prepare(sql).run(...values) };
      },
      execute() {
        const s = sqlite.prepare(sql);
        return { results: s.columns().length ? s.all(...values) : (s.run(...values), []) };
      },
    };
    return statement;
  }
  const db = {
    prepare,
    beforeBatch: null,
    async batch(statements) {
      const interposed = db.beforeBatch;
      db.beforeBatch = null;
      if (interposed) await interposed();
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) => s.execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const actor = (tenant, role = 'user', membership = 'admin') => ({
    user: {
      id:
        role === 'superadmin'
          ? 'operator'
          : membership === 'collaborator'
            ? 'collaborator'
            : `owner-${tenant}`,
      role,
    },
    tenant: { id: tenant },
    membership: { role: membership },
  });
  return {
    sqlite,
    db,
    actor,
    owner: new ManualBillingService(db, actor('a')),
    other: new ManualBillingService(db, actor('b')),
    admin: new ManualBillingService(db, actor('a', 'superadmin')),
  };
}
const key = () => crypto.randomUUID();
const period = (offset = 0) => {
  const start = Date.now() + offset - 60000;
  return {
    decision: 'approve',
    confirmedExternally: true,
    note: 'Ingreso verificado por el operador',
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 30 * 86400000).toISOString(),
  };
};
async function requestAndReport(f, service = f.owner, reference = 'OPERACION-12345') {
  const request = await service.request({ planId: 'pro', months: 1 }, key());
  await service.report(request.id, { method: 'yape', reference, amountCents: 3900 });
  return request;
}
test('solicitud toma precio del servidor y reporte de Yape nunca activa el plan', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    assert.equal(request.amount_cents, 3900);
    assert.equal(
      f.sqlite.prepare('SELECT plan_id FROM subscriptions WHERE tenant_id=?').get('a').plan_id,
      'gratis',
    );
    assert.equal(
      f.sqlite.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n,
      0,
    );
    assert.equal((await f.owner.overview()).requests[0].status, 'payment_reported');
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.payment_reported'")
        .get().n,
      1,
    );
    assert.equal(await effectiveManualSubscription(f.db, 'a'), null);
  } finally {
    f.sqlite.close();
  }
});
test('permisos impiden cobros cross-tenant, colaboradores y autoaprobaciones', async () => {
  const f = fixture();
  try {
    const request = await f.owner.request({ planId: 'pro', months: 1 }, key());
    await assert.rejects(
      f.other.report(request.id, { method: 'plin', reference: 'OTRA-123', amountCents: 3900 }),
      { status: 404 },
    );
    await assert.rejects(f.owner.review(request.id, period()), { status: 403 });
    await assert.rejects(f.owner.queue(), { status: 403 });
    const collaborator = new ManualBillingService(f.db, f.actor('a', 'user', 'collaborator'));
    await assert.rejects(collaborator.request({ planId: 'pro', months: 1 }, key()), {
      status: 403,
    });
    await assert.rejects(collaborator.overview(), { status: 403 });
    assert.equal((await f.other.overview()).requests.length, 0);
  } finally {
    f.sqlite.close();
  }
});
test('activación requiere superadmin, pago verificado, importe exacto y vigencia explícita', async () => {
  const f = fixture();
  try {
    const request = await f.owner.request({ planId: 'pro', months: 1 }, key());
    await assert.rejects(f.admin.review(request.id, period()), { status: 422 });
    await f.owner.report(request.id, {
      method: 'transferencia',
      reference: 'BCP-123456',
      amountCents: 3900,
    });
    const approval = period();
    await f.admin.review(request.id, approval);
    assert.equal(await effectiveManualSubscription(f.db, 'a'), true);
    assert.equal(
      f.sqlite.prepare('SELECT plan_id FROM subscriptions WHERE tenant_id=?').get('a').plan_id,
      'pro',
    );
    assert.equal(
      f.sqlite.prepare('SELECT plan_id FROM subscriptions WHERE tenant_id=?').get('b').plan_id,
      'gratis',
    );
    assert.equal((await f.admin.review(request.id, approval)).idempotent, true);
    assert.equal(
      f.sqlite.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n,
      1,
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.approved'")
        .get().n,
      1,
    );
  } finally {
    f.sqlite.close();
  }
});
test('idempotencia de solicitud, snapshot estable y una operación no puede acreditarse dos veces', async () => {
  const f = fixture();
  try {
    const k = key();
    const first = await f.owner.request({ planId: 'pro', months: 2 }, k);
    f.sqlite.prepare("UPDATE plans SET price=49 WHERE id='pro'").run();
    assert.equal((await f.owner.request({ planId: 'pro', months: 2 }, k)).amount_cents, 7800);
    await assert.rejects(f.owner.request({ planId: 'empresa', months: 2 }, k), { status: 409 });
    await f.owner.report(first.id, {
      method: 'yape',
      reference: 'YAPE-MISMA-1',
      amountCents: 7800,
    });
    const second = await f.other.request({ planId: 'pro', months: 1 }, key());
    await assert.rejects(
      f.other.report(second.id, { method: 'yape', reference: 'yape-misma-1', amountCents: 4900 }),
      { status: 409 },
    );
    assert.equal((await f.other.overview()).requests[0].status, 'requested');
    await assert.rejects(f.owner.request({ planId: 'empresa', months: 1 }, key()), { status: 409 });
  } finally {
    f.sqlite.close();
  }
});
test('suspensión y vencimiento bloquean acceso efectivo preservando períodos y solicitudes', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    const approval = period();
    await f.admin.review(request.id, approval);
    assert.equal(
      await effectiveManualSubscription(
        f.db,
        'a',
        new Date(Date.parse(approval.endsAt) + 1).toISOString(),
      ),
      false,
    );
    await assert.rejects(f.owner.suspend(request.id, { note: 'Sin autorización' }), {
      status: 403,
    });
    await f.admin.suspend(request.id, { note: 'Revisión administrativa de prueba' });
    assert.equal(await effectiveManualSubscription(f.db, 'a'), false);
    assert.equal((await f.owner.overview()).periods.length, 1);
    assert.equal((await f.owner.overview()).notice.kind, 'suspended');
    assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM tenants').get().n, 2);
  } finally {
    f.sqlite.close();
  }
});
test('renovación admite período contiguo y rechaza solapamientos de forma atómica', async () => {
  const f = fixture();
  try {
    const first = await requestAndReport(f);
    const approval = period();
    await f.admin.review(first.id, approval);
    const second = await requestAndReport(f, f.owner, 'RENOVACION-234');
    await assert.rejects(f.admin.review(second.id, approval), { status: 409 });
    assert.equal(
      (await f.owner.overview()).requests.find((r) => r.id === second.id).status,
      'payment_reported',
    );
    const renewal = {
      ...approval,
      startsAt: approval.endsAt,
      endsAt: new Date(Date.parse(approval.endsAt) + 30 * 86400000).toISOString(),
    };
    await f.admin.review(second.id, renewal);
    assert.equal((await f.owner.overview()).periods.length, 2);
    assert.equal(await effectiveManualSubscription(f.db, 'a', renewal.startsAt), true);
  } finally {
    f.sqlite.close();
  }
});
test('validaciones rechazan payloads privilegiados, confirmación ausente e importes falsos', async () => {
  assert.equal(
    manualPaymentSchema.safeParse({
      method: 'yape',
      reference: 'ABC123',
      amountCents: 3900,
      status: 'approved',
    }).success,
    false,
  );
  assert.equal(
    manualReviewSchema.safeParse({ ...period(), confirmedExternally: false }).success,
    false,
  );
  assert.equal(
    subscriptionNotice(
      { status: 'active', starts_at: '2026-11-01T00:00:00Z', ends_at: '2026-11-10T00:00:00Z' },
      Date.parse('2026-11-09T00:00:00Z'),
    ).kind,
    'expiring',
  );
  const f = fixture();
  try {
    const request = await f.owner.request({ planId: 'pro', months: 1 }, key());
    await f.owner.report(request.id, { method: 'plin', reference: 'IMPORTE-1', amountCents: 1 });
    await assert.rejects(f.admin.review(request.id, period()), { status: 422 });
    await f.admin.review(request.id, {
      decision: 'reject',
      note: 'Importe incompleto, contactar al negocio',
    });
    assert.equal(
      f.sqlite.prepare("SELECT plan_id FROM subscriptions WHERE tenant_id='a'").get().plan_id,
      'gratis',
    );
  } finally {
    f.sqlite.close();
  }
});
test('rutas HTTP invocan guards, rechazan acceso admin y aíslan lectura de tenants', async () => {
  const f = fixture();
  const app = new Hono();
  let adminChecks = 0;
  registerManualSubscriptions(app, {
    authorize: async () => f.actor('b'),
    superadmin: async () => {
      adminChecks++;
      throw new Error('DENIED_BY_AUTH_GUARD');
    },
    body: async (c, schema) => schema.parse(await c.req.json()),
    rateLimit: async () => {},
  });
  app.onError((error, c) => c.json({ error: error.message }, 403));
  try {
    await f.owner.request({ planId: 'pro', months: 1 }, key());
    const result = await app.request('/api/billing', {}, { DB: f.db });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).requests.length, 0);
    const denied = await app.request('/api/admin/billing/requests', {}, { DB: f.db });
    assert.equal(denied.status, 403);
    assert.equal(adminChecks, 1);
  } finally {
    f.sqlite.close();
  }
});
test('guards SQL impiden aprobación sin superadmin y conservan snapshots e historial', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    assert.throws(
      () =>
        f.sqlite
          .prepare(
            "UPDATE manual_plan_requests SET status='approved',reviewed_by='owner-a',review_note='No autorizado',reviewed_at=? WHERE id=?",
          )
          .run(new Date().toISOString(), request.id),
      /MANUAL_REVIEW_FORBIDDEN/,
    );
    assert.throws(
      () =>
        f.sqlite
          .prepare('UPDATE manual_plan_requests SET amount_cents=1 WHERE id=?')
          .run(request.id),
      /MANUAL_SNAPSHOT_IMMUTABLE/,
    );
    const approval = period();
    await f.admin.review(request.id, approval);
    assert.throws(
      () =>
        f.sqlite
          .prepare('UPDATE manual_subscription_periods SET ends_at=? WHERE id=?')
          .run('2099-01-01T00:00:00Z', request.id),
      /MANUAL_PERIOD_IMMUTABLE/,
    );
    assert.equal((await f.owner.overview()).requests[0].amount_cents, 3900);
  } finally {
    f.sqlite.close();
  }
});
test('cambio de plan futuro y períodos impropios no alteran la suscripción vigente', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    await assert.rejects(f.admin.review(request.id, period(86400000)), { status: 422 });
    const approval = period();
    await assert.rejects(
      f.admin.review(request.id, {
        ...approval,
        endsAt: new Date(Date.parse(approval.startsAt) + 2 * 86400000).toISOString(),
      }),
      { status: 422 },
    );
    assert.equal(
      f.sqlite.prepare("SELECT plan_id FROM subscriptions WHERE tenant_id='a'").get().plan_id,
      'gratis',
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.approved'")
        .get().n,
      0,
    );
  } finally {
    f.sqlite.close();
  }
});
test('rechazo interpuesto entre SELECT y batch impide una aprobación y su auditoría', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    f.db.beforeBatch = () =>
      f.admin.review(request.id, { decision: 'reject', note: 'Rechazo concurrente confirmado' });
    await assert.rejects(f.admin.review(request.id, period()), { status: 409 });
    assert.equal(
      f.sqlite.prepare('SELECT status FROM manual_plan_requests WHERE id=?').get(request.id).status,
      'rejected',
    );
    assert.equal(
      f.sqlite.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n,
      0,
    );
    assert.equal(
      f.sqlite.prepare("SELECT plan_id FROM subscriptions WHERE tenant_id='a'").get().plan_id,
      'gratis',
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.approved'")
        .get().n,
      0,
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.rejected'")
        .get().n,
      1,
    );
  } finally {
    f.sqlite.close();
  }
});
test('aprobación interpuesta impide un rechazo tardío sin registrar acción falsa', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    f.db.beforeBatch = () => f.admin.review(request.id, period());
    await assert.rejects(
      f.admin.review(request.id, { decision: 'reject', note: 'Rechazo tardío' }),
      { status: 409 },
    );
    assert.equal(
      f.sqlite.prepare('SELECT status FROM manual_plan_requests WHERE id=?').get(request.id).status,
      'approved',
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.rejected'")
        .get().n,
      0,
    );
  } finally {
    f.sqlite.close();
  }
});
test('reporte interpuesto conserva el primer pago y solo una auditoría', async () => {
  const f = fixture();
  try {
    const request = await f.owner.request({ planId: 'pro', months: 1 }, key());
    f.db.beforeBatch = () =>
      f.owner.report(request.id, {
        method: 'plin',
        reference: 'PRIMERA-OPERACION',
        amountCents: 3900,
      });
    await assert.rejects(
      f.owner.report(request.id, {
        method: 'yape',
        reference: 'SEGUNDA-OPERACION',
        amountCents: 3900,
      }),
      { status: 409 },
    );
    const actual = f.sqlite
      .prepare('SELECT payment_method,payment_reference FROM manual_plan_requests WHERE id=?')
      .get(request.id);
    assert.equal(actual.payment_method, 'plin');
    assert.equal(actual.payment_reference, 'PRIMERA-OPERACION');
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.payment_reported'")
        .get().n,
      1,
    );
  } finally {
    f.sqlite.close();
  }
});
test('suspensión interpuesta conserva el motivo original y no duplica auditoría', async () => {
  const f = fixture();
  try {
    const request = await requestAndReport(f);
    await f.admin.review(request.id, period());
    f.db.beforeBatch = () => f.admin.suspend(request.id, { note: 'Primera suspensión confirmada' });
    await assert.rejects(f.admin.suspend(request.id, { note: 'Segunda suspensión tardía' }), {
      status: 409,
    });
    assert.equal(
      f.sqlite
        .prepare('SELECT suspension_note FROM manual_subscription_periods WHERE id=?')
        .get(request.id).suspension_note,
      'Primera suspensión confirmada',
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.suspended'")
        .get().n,
      1,
    );
  } finally {
    f.sqlite.close();
  }
});
test('fila retirada entre SELECT y batch no comunica ni audita una mutación inexistente', async () => {
  const f = fixture();
  try {
    const request = await f.owner.request({ planId: 'pro', months: 1 }, key());
    f.db.beforeBatch = () =>
      f.sqlite.prepare('DELETE FROM manual_plan_requests WHERE id=?').run(request.id);
    await assert.rejects(
      f.owner.report(request.id, { method: 'yape', reference: 'SIN-REGISTRO', amountCents: 3900 }),
      { status: 409 },
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.payment_reported'")
        .get().n,
      0,
    );
  } finally {
    f.sqlite.close();
  }
});
test('primera aprobación futura de un plan legacy se rechaza y conserva acceso actual', async () => {
  const f = fixture();
  try {
    f.sqlite.prepare("UPDATE subscriptions SET plan_id='pro' WHERE tenant_id='a'").run();
    const request = await requestAndReport(f);
    assert.equal(await effectiveManualSubscription(f.db, 'a'), null);
    await assert.rejects(f.admin.review(request.id, period(2 * 86400000)), { status: 422 });
    assert.equal(await effectiveManualSubscription(f.db, 'a'), null);
    assert.equal(
      f.sqlite.prepare("SELECT active FROM subscriptions WHERE tenant_id='a'").get().active,
      1,
    );
    assert.equal(
      f.sqlite.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n,
      0,
    );
  } finally {
    f.sqlite.close();
  }
});
test('renovación futura revalida vigencia dentro del batch si el período se suspende concurrentemente', async () => {
  const f = fixture();
  try {
    const first = await requestAndReport(f);
    const current = period();
    await f.admin.review(first.id, current);
    const renewal = await requestAndReport(f, f.owner, 'RENOVACION-CARRERA');
    const next = {
      ...current,
      startsAt: current.endsAt,
      endsAt: new Date(Date.parse(current.endsAt) + 30 * 86400000).toISOString(),
    };
    f.db.beforeBatch = () =>
      f.admin.suspend(first.id, { note: 'Vigencia suspendida durante revisión' });
    await assert.rejects(f.admin.review(renewal.id, next), { status: 409 });
    assert.equal(
      f.sqlite.prepare('SELECT status FROM manual_plan_requests WHERE id=?').get(renewal.id).status,
      'payment_reported',
    );
    assert.equal(
      f.sqlite.prepare('SELECT count(*) AS n FROM manual_subscription_periods').get().n,
      1,
    );
    assert.equal(
      f.sqlite
        .prepare("SELECT count(*) AS n FROM audit_events WHERE action='billing.approved'")
        .get().n,
      1,
    );
  } finally {
    f.sqlite.close();
  }
});
