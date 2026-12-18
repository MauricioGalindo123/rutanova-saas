import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { PUBLIC_PLANS } from '../server/public-landing.ts';
import { planFeatures } from '../src/lib/plans.ts';
import { ManualBillingService } from '../server/manual-subscriptions.ts';

function fixture(beforeMigration) {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((name) => /^\d{4}_.*\.sql$/.test(name) && Number(name.slice(0, 4)) < 19)
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + file, import.meta.url), 'utf8'));
  for (const [id, plan] of [
    ['free', 'gratis'],
    ['paid', 'pro'],
    ['legacy', 'empresa'],
  ]) {
    db.prepare(
      'INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,1,1,1)',
    ).run('owner-' + id, 'Propietario ficticio', id + '@example.test');
    db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)').run(
      id,
      'Negocio ficticio ' + id,
      'negocio-' + id,
      '999222333',
    );
    db.prepare("INSERT INTO memberships(id,tenant_id,user_id,role) VALUES(?,?,?,'admin')").run(
      'membership-' + id,
      id,
      'owner-' + id,
    );
    db.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,?)').run(id, plan);
  }
  db.prepare(
    "INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key,billing_cycle,duration_months) VALUES('legacy-contract','legacy','owner-legacy','empresa','Empresa',79000,1,79000,'legacy-contract-idempotency','annual',12)",
  ).run();
  const legacyBefore = db
    .prepare("SELECT * FROM manual_plan_requests WHERE id='legacy-contract'")
    .get();
  const subscriptionBefore = db
    .prepare("SELECT * FROM subscriptions WHERE tenant_id='legacy'")
    .get();
  beforeMigration?.(db);
  db.exec(
    readFileSync(
      new URL('../migrations-production/0019_two_commercial_plans.sql', import.meta.url),
      'utf8',
    ),
  );
  const sql =
    'INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,privacy_version,idempotency_key,request_hash,delivery_method,scheduled_date,delivery_zone_id,delivery_address,delivery_reference,submission_nonce) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
  const values = (tenant, n, overrides = {}) => {
    const item = {
      id: tenant + '-' + n,
      tenant,
      reference: 'TEST-' + tenant + '-' + n,
      name: 'Destinatario sintético',
      key: 'key-' + tenant + '-' + n,
      nonce: 'nonce-' + tenant + '-' + n,
      ...overrides,
    };
    return [
      item.id,
      item.tenant,
      item.reference,
      item.name,
      '999222333',
      'LIMA',
      'LIMA',
      'MIRAFLORES',
      'synthetic-local-only',
      item.key,
      'synthetic-hash',
      'delivery',
      '2026-11-24',
      'synthetic-zone',
      'Dirección de prueba 123',
      'NO DESPACHAR',
      item.nonce,
    ];
  };
  const add = (tenant, n, overrides = {}, ignore = false) =>
    db
      .prepare(ignore ? sql.replace('INSERT INTO', 'INSERT OR IGNORE INTO') : sql)
      .run(...values(tenant, n, overrides));
  const usage = (tenant) =>
    db.prepare('SELECT used FROM monthly_usage WHERE tenant_id=?').get(tenant)?.used || 0;
  const d1 = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) {
          values = args;
          return statement;
        },
        async first() {
          return db.prepare(sql).get(...values) || null;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
      };
      return statement;
    },
    async batch(statements) {
      return Promise.all(statements.map((s) => s.all()));
    },
  };
  return { db, add, usage, legacyBefore, subscriptionBefore, d1 };
}

test('oferta comercial sólo Gratis y Pro: 30 o ilimitado, precios aprobados y capacidad del antiguo Empresa', () => {
  assert.deepEqual(
    PUBLIC_PLANS.map((p) => p.id),
    ['gratis', 'pro'],
  );
  assert.deepEqual(
    PUBLIC_PLANS.map((p) => [p.price, p.annualPriceCents]),
    [
      [0, 0],
      [45, 45000],
    ],
  );
  const free = PUBLIC_PLANS[0],
    pro = PUBLIC_PLANS[1];
  assert.equal(free.monthlyLimit, 30);
  assert.equal(pro.monthlyLimit, null);
  assert.equal(pro.unlimitedShipments, true);
  assert.equal(pro.maxUsers, 10);
  assert.deepEqual([...pro.features], ['labels', 'exports', 'statistics', 'collaborators']);
  assert.ok(planFeatures(pro).includes('Pedidos ilimitados'));
  assert.ok(!planFeatures(pro).some((text) => /500|3000|null/.test(text)));
});

test('Pro admite 650 pedidos y sigue admitiendo aunque el campo histórico numérico sea 1', () => {
  const f = fixture();
  try {
    for (let n = 0; n < 650; n++) f.add('paid', n);
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM production_pilots').get().n, 0);
    assert.equal(f.usage('paid'), 650);
    f.db.exec("UPDATE plans SET monthly_limit=1 WHERE id='pro'");
    f.add('paid', 650);
    assert.equal(f.usage('paid'), 651);
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM shipments WHERE tenant_id='paid'").get().n,
      651,
    );
    assert.equal(f.db.prepare("SELECT unlimited_shipments n FROM plans WHERE id='pro'").get().n, 1);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('transición comercial retira sólo la admisión SQL de piloto, permite nuevas cuentas sin piloto e interno vencido', () => {
  const f = fixture((db) => {
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name='production_pilot_shipments_guard'",
        )
        .get().n,
      1,
    );
    assert.throws(
      () =>
        db.exec(
          "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,privacy_version,idempotency_key,request_hash,delivery_method,scheduled_date,delivery_zone_id,delivery_address) VALUES('before','free','TEST-BEFORE','Destinatario sintético','999222333','LIMA','LIMA','MIRAFLORES','synthetic','key-before','synthetic','delivery','2026-11-24','test-zone','Dirección ficticia 123')",
        ),
      /SUBSCRIPTION_INACTIVE/,
    );
    db.prepare(
      "INSERT INTO production_pilots(tenant_id,starts_at,ends_at,granted_by,reason) VALUES('legacy','2020-01-01T00:00:00.000Z','2020-01-15T00:00:00.000Z','owner-legacy','Piloto histórico vencido de la cuenta interna')",
    ).run();
  });
  try {
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name='production_pilot_shipments_guard'",
        )
        .get().n,
      0,
    );
    for (const tenant of ['free', 'paid', 'legacy']) f.add(tenant, 0);
    assert.equal(f.usage('free'), 1);
    assert.equal(f.usage('paid'), 1);
    assert.equal(f.usage('legacy'), 1);
    assert.equal(
      f.db.prepare("SELECT ends_at FROM production_pilots WHERE tenant_id='legacy'").get().ends_at,
      '2020-01-15T00:00:00.000Z',
    );
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name='shipments_agency_insert'",
        )
        .get().n,
      1,
    );
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name='manual_period_guard'",
        )
        .get().n,
      1,
    );
  } finally {
    f.db.close();
  }
});

test('Gratis admite 30 y revierte íntegramente el pedido 31, sin contaminar recordatorios ni otra empresa', () => {
  const f = fixture();
  try {
    for (let n = 0; n < 30; n++) f.add('free', n);
    assert.throws(() => f.add('free', 30), /MONTHLY_LIMIT_REACHED/);
    assert.equal(f.usage('free'), 30);
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM shipments WHERE tenant_id='free'").get().n,
      30,
    );
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM reminder_refresh WHERE tenant_id='free'").get().n,
      30,
    );
    f.add('paid', 0);
    assert.equal(f.usage('paid'), 1);
    assert.equal(f.usage('free'), 30);
  } finally {
    f.db.close();
  }
});

test('reintentos ignorados por id, referencia, idempotencia o nonce no consumen; inválidos tampoco', () => {
  const f = fixture();
  try {
    f.add('free', 0);
    for (const overrides of [
      { id: 'free-0' },
      { reference: 'TEST-free-0' },
      { key: 'key-free-0' },
      { nonce: 'nonce-free-0' },
    ])
      assert.equal(f.add('free', 1, overrides, true).changes, 0);
    // A CHECK-invalid row ignored by SQLite must not use quota either.
    assert.equal(f.add('free', 2, { name: null }, true).changes, 0);
    assert.equal(f.usage('free'), 1);
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM shipments WHERE tenant_id='free'").get().n,
      1,
    );
  } finally {
    f.db.close();
  }
});

test('editar, anular o eliminar no crea cupos nuevos; no permite eludir Gratis con anulaciones', () => {
  const f = fixture();
  try {
    for (let n = 0; n < 30; n++) f.add('free', n);
    f.db
      .prepare("UPDATE shipments SET recipient_name=?,delivery_address=? WHERE id='free-0'")
      .run('Corrección sintética', 'Otra dirección ficticia 456');
    assert.equal(f.usage('free'), 30);
    f.db.exec("UPDATE shipments SET status='cancelado' WHERE id='free-0'");
    assert.equal(f.usage('free'), 30);
    f.db.exec("DELETE FROM shipments WHERE id='free-1'");
    assert.equal(f.usage('free'), 30);
    assert.throws(() => f.add('free', 31), /MONTHLY_LIMIT_REACHED/);
  } finally {
    f.db.close();
  }
});

test('Empresa histórica conserva contrato, acceso y precio; no se ofrece ni admite nuevos contratos', async () => {
  const f = fixture();
  try {
    assert.deepEqual(
      f.db.prepare("SELECT * FROM manual_plan_requests WHERE id='legacy-contract'").get(),
      f.legacyBefore,
    );
    assert.deepEqual(
      f.db.prepare("SELECT * FROM subscriptions WHERE tenant_id='legacy'").get(),
      f.subscriptionBefore,
    );
    const oldPlan = f.db.prepare("SELECT * FROM plans WHERE id='empresa'").get();
    assert.equal(oldPlan.monthly_limit, 3000);
    assert.equal(oldPlan.unlimited_shipments, 0);
    assert.equal(oldPlan.commercially_available, 0);
    assert.equal(oldPlan.price, 79);
    assert.equal(oldPlan.annual_price_cents, 79000);
    f.add('legacy', 0);
    assert.equal(f.usage('legacy'), 1);
    const actor = {
      user: { id: 'owner-legacy', role: 'user' },
      tenant: { id: 'legacy' },
      membership: { role: 'admin' },
    };
    const service = new ManualBillingService(f.d1, actor);
    assert.equal(
      (
        await service.request(
          { planId: 'empresa', billingCycle: 'annual' },
          'legacy-contract-idempotency',
        )
      ).id,
      'legacy-contract',
    );
    await assert.rejects(
      service.request({ planId: 'empresa', billingCycle: 'annual' }, 'new-enterprise-contract'),
      { status: 422 },
    );
    assert.deepEqual(
      (await service.overview()).plans.map((p) => p.id),
      ['pro'],
    );
    assert.throws(
      () =>
        f.db
          .prepare(
            "INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key) VALUES('forbidden','legacy','owner-legacy','empresa','Empresa',7900,1,7900,'forbidden-contract-key')",
          )
          .run(),
      /PLAN_NOT_OFFERED/,
    );
    assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally {
    f.db.close();
  }
});

test('la nueva oferta anual conserva snapshots, vigencias y Empresa históricos', async () => {
  const f = fixture();
  try {
    f.db.exec(
      "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('historical-operator','Operador ficticio','historical-operator@example.test',1,'superadmin',1,1)",
    );
    const starts = new Date(Date.now() - 60000).toISOString();
    const ends = new Date(Date.now() + 365 * 86400000).toISOString();
    f.db
      .prepare(
        "INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key,billing_cycle,duration_months,status,payment_method,payment_reference,reported_amount_cents,reviewed_by,review_note,reviewed_at) VALUES('historical-pro','paid','owner-paid','pro','Pro',46500,1,46500,'historical-annual-idempotency','annual',12,'approved','transferencia','HISTORICAL-SYNTHETIC-REFERENCE',46500,'historical-operator','Contrato sintético anterior',?)",
      )
      .run(starts);
    f.db
      .prepare(
        "INSERT INTO manual_subscription_periods(id,tenant_id,plan_id,starts_at,ends_at,activated_by) VALUES('historical-pro','paid','pro',?,?,'historical-operator')",
      )
      .run(starts, ends);
    f.add('paid', 0);
    const snapshot = () => ({
      requests: f.db.prepare('SELECT * FROM manual_plan_requests ORDER BY id').all(),
      periods: f.db.prepare('SELECT * FROM manual_subscription_periods ORDER BY id').all(),
      subscriptions: f.db.prepare('SELECT * FROM subscriptions ORDER BY tenant_id').all(),
      shipments: f.db.prepare('SELECT * FROM shipments ORDER BY id').all(),
      usage: f.db.prepare('SELECT * FROM monthly_usage ORDER BY tenant_id,month').all(),
      empresa: f.db.prepare("SELECT * FROM plans WHERE id='empresa'").get(),
    });
    const before = snapshot();
    f.db.exec(
      readFileSync(
        new URL('../migrations-production/0026_pilot_price.sql', import.meta.url),
        'utf8',
      ),
    );
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(
      { ...f.db.prepare("SELECT price,annual_price_cents FROM plans WHERE id='pro'").get() },
      { price: 59, annual_price_cents: null },
    );
    const service = new ManualBillingService(f.d1, {
      user: { id: 'owner-paid', role: 'user' },
      tenant: { id: 'paid' },
      membership: { role: 'admin' },
    });
    const retried = await service.request(
      { planId: 'pro', billingCycle: 'annual' },
      'historical-annual-idempotency',
    );
    assert.equal(retried.id, 'historical-pro');
    assert.equal(retried.amount_cents, 46500);
    assert.equal(retried.duration_months, 12);
    await assert.rejects(
      service.request({ planId: 'pro', billingCycle: 'annual' }, 'new-unapproved-annual-request'),
      { status: 422 },
    );
    f.db.exec(
      readFileSync(
        new URL('../migrations-production/0028_pro_annual_offer.sql', import.meta.url),
        'utf8',
      ),
    );
    assert.deepEqual(snapshot(), before);
    const freeBusiness = new ManualBillingService(f.d1, {
      user: { id: 'owner-free', role: 'user' },
      tenant: { id: 'free' },
      membership: { role: 'admin' },
    });
    const annual = await freeBusiness.request(
      { planId: 'pro', billingCycle: 'annual' },
      'new-approved-annual-request',
    );
    assert.equal(annual.amount_cents, 59000);
    assert.equal(annual.duration_months, 12);
    const monthly = await service.request(
      { planId: 'pro', billingCycle: 'monthly' },
      'new-approved-monthly-request',
    );
    assert.equal(monthly.amount_cents, 5900);
    const beforeNewOffer = snapshot();
    f.db.exec(
      readFileSync(
        new URL('../migrations-production/0034_commercial_prices.sql', import.meta.url),
        'utf8',
      ),
    );
    assert.deepEqual(snapshot(), beforeNewOffer);
    for (const [tenantId, cycle, amount] of [
      ['new-monthly', 'monthly', 4500],
      ['new-annual', 'annual', 45000],
    ]) {
      f.db
        .prepare(
          'INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,1,1,1)',
        )
        .run(tenantId, 'Ficticio', tenantId + '@example.test');
      f.db
        .prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)')
        .run(tenantId, tenantId, tenantId, '999222333');
      f.db.prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,'gratis')").run(tenantId);
      const newBusiness = new ManualBillingService(f.d1, {
        user: { id: tenantId, role: 'user' },
        tenant: { id: tenantId },
        membership: { role: 'admin' },
      });
      assert.equal(
        (
          await newBusiness.request(
            { planId: 'pro', billingCycle: cycle },
            tenantId + '-request-key',
          )
        ).amount_cents,
        amount,
      );
    }
    assert.equal(
      (
        await service.request(
          { planId: 'pro', billingCycle: 'monthly' },
          'new-approved-monthly-request',
        )
      ).amount_cents,
      5900,
    );

    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(f.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally {
    f.db.close();
  }
});
