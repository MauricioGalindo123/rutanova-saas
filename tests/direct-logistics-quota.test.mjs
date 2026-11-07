import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {
  reserveDirectRequest,
  directQuotaCooldown,
  DirectQuotaError,
} from '../server/direct-logistics-quota.ts';
const now = Date.parse('2026-11-06T18:00:00.000Z');
const approval = (extra = {}) => ({
  id: 'trial-synthetic-50',
  remaining: 100,
  checkedAt: new Date(now).toISOString(),
  reference: 'Synthetic balance confirmation, not a real provider permission',
  ...extra,
});
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0010_tracking_direct.sql', import.meta.url), 'utf8'));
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
      const execute = () => {
        db.exec('BEGIN');
        try {
          const results = statements.map((s) => ({ results: db.prepare(s.sql).all(...s.values) }));
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      };
      const result = queue.then(execute);
      queue = result.catch(() => {});
      return result;
    },
  };
  return {
    db,
    DB,
    used: () =>
      db.prepare('SELECT used_requests AS used FROM tracking_direct_budget WHERE id=1').get()
        ?.used || 0,
    attempts: () => db.prepare('SELECT count(*) AS n FROM tracking_direct_attempts').get().n,
  };
}
const rejects = async (action, code) =>
  assert.rejects(action, (error) => error instanceof DirectQuotaError && error.code === code);

test('cuota directa exige saldo reciente y confirmación válida antes de escribir metadatos', async () => {
  const f = fixture();
  try {
    for (const a of [
      undefined,
      null,
      approval({ remaining: 0 }),
      approval({ remaining: 1.1 }),
      approval({ remaining: NaN }),
      approval({ id: 'bad/id' }),
      approval({ reference: 'short' }),
      approval({ reference: 'line\nbreak reference' }),
      approval({ checkedAt: 'not-a-date' }),
      approval({ checkedAt: new Date(now + 1).toISOString() }),
      approval({ checkedAt: new Date(now - 86400001).toISOString() }),
    ])
      await rejects(() => reserveDirectRequest(f.DB, a, now), 'DIRECT_BUDGET_UNCONFIRMED');
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_direct_budget').get().n, 0);
    assert.equal(f.attempts(), 0);
  } finally {
    f.db.close();
  }
});

test('presupuesto único limita 50 intentos concurrentes y no devuelve cupo por fallo externo', async () => {
  const f = fixture();
  try {
    await Promise.all(
      Array.from({ length: 20 }, () => reserveDirectRequest(f.DB, approval(), now)),
    );
    await Promise.all(
      Array.from({ length: 20 }, () => reserveDirectRequest(f.DB, approval(), now + 60000)),
    );
    const last = await Promise.allSettled(
      Array.from({ length: 12 }, () => reserveDirectRequest(f.DB, approval(), now + 120000)),
    );
    assert.equal(last.filter((x) => x.status === 'fulfilled').length, 10);
    assert.equal(
      last.filter((x) => x.status === 'rejected' && x.reason.code === 'DIRECT_BUDGET_EXHAUSTED')
        .length,
      2,
    );
    assert.equal(f.used(), 50);
    assert.equal(f.attempts(), 50);
    await rejects(
      () => reserveDirectRequest(f.DB, approval(), now + 180000),
      'DIRECT_BUDGET_EXHAUSTED',
    );
    assert.equal(f.used(), 50, 'Un fallo del HTTP no tiene una API para reembolsar intentos.');
  } finally {
    f.db.close();
  }
});

test('saldo menor que50 acota presupuesto e impide reset por ID o aprobación nueva', async () => {
  const f = fixture();
  try {
    const a = approval({ remaining: 3 });
    await reserveDirectRequest(f.DB, a, now);
    await rejects(
      () => reserveDirectRequest(f.DB, approval({ id: 'another-budget' }), now),
      'DIRECT_BUDGET_REVIEW_REQUIRED',
    );
    await rejects(
      () => reserveDirectRequest(f.DB, approval({ remaining: 1000 }), now),
      'DIRECT_BUDGET_REVIEW_REQUIRED',
    );
    await rejects(
      () =>
        reserveDirectRequest(f.DB, { ...a, checkedAt: new Date(now + 1).toISOString() }, now + 1),
      'DIRECT_BUDGET_REVIEW_REQUIRED',
    );
    assert.equal(f.used(), 1);
    assert.equal(f.attempts(), 1);
    await reserveDirectRequest(f.DB, a, now);
    await reserveDirectRequest(f.DB, a, now);
    await rejects(() => reserveDirectRequest(f.DB, a, now), 'DIRECT_BUDGET_EXHAUSTED');
    assert.equal(
      f.db.prepare('SELECT max_requests FROM tracking_direct_budget').get().max_requests,
      3,
    );
  } finally {
    f.db.close();
  }
});

test('ventana móvil global protege cuota compartida entre negocios sin ráfaga en límite de minuto', async () => {
  const f = fixture();
  try {
    const tenantA = (at) => reserveDirectRequest(f.DB, approval(), at);
    const tenantB = (at) => reserveDirectRequest(f.DB, approval(), at);
    await tenantA(now);
    await Promise.all(Array.from({ length: 19 }, () => tenantB(now + 59000)));
    await tenantA(now + 60000);
    await assert.rejects(
      () => tenantB(now + 60001),
      (error) => error.code === 'DIRECT_RATE_LIMITED' && error.retryAfterSeconds === 59,
    );
    assert.equal(f.used(), 21);
    assert.equal(f.attempts(), 21);
    await tenantB(now + 119000);
    assert.equal(f.used(), 22);
  } finally {
    f.db.close();
  }
});

test('429 aplica cooldown global conservando cupo y no se acorta mediante otro negocio', async () => {
  const f = fixture();
  try {
    await reserveDirectRequest(f.DB, approval(), now);
    await directQuotaCooldown(f.DB, 120, now);
    await directQuotaCooldown(f.DB, 10, now + 1000);
    await assert.rejects(
      () => reserveDirectRequest(f.DB, approval(), now + 1000),
      (error) => error.code === 'DIRECT_RATE_LIMITED' && error.retryAfterSeconds === 119,
    );
    assert.equal(f.used(), 1);
    assert.equal(f.attempts(), 1);
    await reserveDirectRequest(f.DB, approval(), now + 120000);
    await directQuotaCooldown(f.DB, 999999, now + 120000);
    assert.equal(
      f.db.prepare('SELECT cooldown_until FROM tracking_direct_gate').get().cooldown_until,
      now + 120000 + 3600000,
    );
  } finally {
    f.db.close();
  }
});

test('saldo caducado o reloj atrasado falla cerrado sin modificar contadores', async () => {
  const f = fixture();
  try {
    const a = approval();
    await reserveDirectRequest(f.DB, a, now + 60000);
    await rejects(() => reserveDirectRequest(f.DB, a, now + 86400001), 'DIRECT_BUDGET_UNCONFIRMED');
    await rejects(() => reserveDirectRequest(f.DB, a, now + 30000), 'DIRECT_RATE_LIMITED');
    assert.equal(f.used(), 1);
    assert.equal(f.attempts(), 1);
  } finally {
    f.db.close();
  }
});

test('fallo de almacenamiento no expone mensaje interno ni autoriza la llamada del proveedor', async () => {
  const DB = {
    prepare() {
      return {
        bind() {
          return this;
        },
      };
    },
    async batch() {
      throw Error('PRIVATE_VALUE SQL diagnostics');
    },
  };
  await assert.rejects(
    () => reserveDirectRequest(DB, approval(), now),
    (error) =>
      error.code === 'DIRECT_BUDGET_UNCONFIRMED' && !error.message.includes('PRIVATE_VALUE'),
  );
});
