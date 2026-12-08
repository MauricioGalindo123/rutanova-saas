import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { applyProductionMigrations } from '../scripts/production-check.mjs';
import { addCalendarMonths } from '../shared/commercial-billing.ts';

const root = resolve(import.meta.dirname, '..');
const origin = 'https://rutanova-app.rutanova-saas.workers.dev';
function d1(sqlite) {
  return {
    prepare(sql) {
      const statement = (values = []) => ({
        bind(...next) {
          return statement(next);
        },
        async first(column) {
          const row = sqlite.prepare(sql).get(...values);
          return column ? (row?.[column] ?? null) : (row ?? null);
        },
        async all() {
          const query = sqlite.prepare(sql);
          const results = query.columns().length
            ? query.all(...values)
            : (query.run(...values), []);
          return {
            success: true,
            results,
            meta: { changes: sqlite.prepare('SELECT changes() n').get().n },
          };
        },
        async run() {
          const result = sqlite.prepare(sql).run(...values);
          return {
            success: true,
            results: [],
            meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
          };
        },
        async raw() {
          const query = sqlite.prepare(sql);
          query.setReturnArrays(true);
          return query.all(...values);
        },
      });
      return statement();
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.all());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

test(
  'runtime de contratos históricos 45/465: dos negocios, pagos manuales, ciclos calendario y aislamiento',
  { timeout: 90000 },
  async () => {
    mkdirSync(join(root, '.test-state'), { recursive: true });
    const folder = mkdtempSync(join(root, '.test-state', 'commercial-runtime-'));
    const outfile = join(folder, 'worker.mjs');
    await build({
      entryPoints: [join(root, 'server/production-entry.ts')],
      outfile,
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const worker = (await import(pathToFileURL(outfile).href)).default;
    const sqlite = new DatabaseSync(':memory:');
    applyProductionMigrations(sqlite);
    const currentOffer = sqlite
      .prepare("SELECT price,annual_price_cents FROM plans WHERE id='pro'")
      .get();
    assert.equal(currentOffer.price, 59);
    assert.equal(currentOffer.annual_price_cents, 59000);
    // Explicit historical offer fixture. Current production does not offer a new annual tariff.
    sqlite.prepare("UPDATE plans SET price=45,annual_price_cents=46500 WHERE id='pro'").run();
    const env = {
      DB: d1(sqlite),
      ENVIRONMENT: 'production',
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: 'commercial-synthetic-independent-secret-not-used-remotely',
      PRODUCTION_RELEASE_MODE: 'commercial',
      PAID_SUBSCRIPTIONS_ENABLED: 'true',
      PRODUCTION_LEGAL_APPROVED: 'true',
      PRODUCTION_LEGAL_VERSION: '2026-12-08-commercial-v4',
      PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
      LEGAL_OPERATOR_NAME: 'Operador ficticio',
      LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
      LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
      PRODUCTION_EMAIL_APPROVED: 'true',
      EMAIL_PROVIDER: 'brevo',
      EMAIL_FROM: 'rutanovasaas@gmail.com',
      EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
      EMAIL_API_TOKEN: 'synthetic-mail-token',
      TURNSTILE_SITE_KEY: 'synthetic-site',
      TURNSTILE_SECRET_KEY: 'synthetic-turnstile-secret',
      PRODUCTION_BETA_EMAILS: '["commercial-a@example.test","commercial-b@example.test"]',
      PRODUCTION_LOGO_STORAGE: 'd1',
      PRODUCTION_PILOT_DAYS: '14',
      RETENTION_MODE: 'dry-run',
      REMINDERS_JOB_ENABLED: 'false',
      ASSETS: {
        async fetch() {
          return new Response('synthetic SPA');
        },
      },
    };
    const originalFetch = globalThis.fetch,
      mail = [],
      pending = [];
    const allowedMailRecipients = new Set([
      'commercial-a@example.test',
      'commercial-b@example.test',
    ]);
    const context = {
      waitUntil(value) {
        pending.push(value);
      },
      passThroughOnException() {},
    };
    globalThis.fetch = async (url, options) => {
      if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
        return Response.json({
          success: true,
          hostname: new URL(origin).hostname,
          action: 'registration',
        });
      if (String(url) === 'https://api.brevo.com/v3/smtp/email') {
        assert.equal(options.headers['api-key'], 'synthetic-mail-token');
        const body = JSON.parse(options.body);
        assert.ok(allowedMailRecipients.has(body.to[0].email));
        mail.push(body);
        return Response.json({ messageId: 'synthetic-only' });
      }
      throw Error('UNEXPECTED_EXTERNAL_CALL');
    };
    async function api(
      path,
      { method = 'GET', data, cookie, key, expected = 200, ip = '198.19.42.1' } = {},
    ) {
      const response = await worker.fetch(
        new Request(origin + path, {
          method,
          headers: {
            Origin: origin,
            'CF-Connecting-IP': ip,
            ...(data ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(key ? { 'Idempotency-Key': key } : {}),
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        env,
        context,
      );
      const text = await response.text();
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      assert.equal(response.status, expected, method + ' ' + path + ': ' + JSON.stringify(body));
      return {
        body,
        cookie: response.headers
          .getSetCookie()
          .map((value) => value.split(';')[0])
          .join('; '),
      };
    }
    const password = 'Synthetic_Commercial_2026!';
    async function login(email, ip) {
      return api('/api/auth/sign-in/email', { method: 'POST', data: { email, password }, ip });
    }
    async function register(email, ip) {
      const packet = (await api('/api/legal/documents')).body;
      await api('/api/register', {
        method: 'POST',
        ip,
        data: {
          name: 'Responsable ficticio',
          businessName: 'Empresa comercial ficticia ' + email[11],
          email,
          password,
          phone: '999111222',
          termsAccepted: true,
          dpaAccepted: true,
          authorityConfirmed: true,
          legalVersion: packet.version,
          legalDigest: packet.digest,
          turnstileToken: 'synthetic-registration',
        },
        expected: 201,
      });
      const message = mail.find((value) => value.to[0].email === email);
      assert.ok(message);
      const link = new URL(message.textContent.match(/https:\/\/\S+$/)[0]);
      const verified = await worker.fetch(new Request(link), env, context);
      assert.ok([200, 302, 303].includes(verified.status));
      const session = await login(email, ip);
      return {
        cookie: session.cookie,
        ip,
        ...(await api('/api/me', { cookie: session.cookie, ip })).body,
      };
    }
    async function request(owner, planId, billingCycle, reference, amountCents) {
      const request = (
        await api('/api/billing/requests', {
          method: 'POST',
          cookie: owner.cookie,
          ip: owner.ip,
          key: randomUUID(),
          data: { planId, billingCycle },
        })
      ).body;
      assert.equal(request.amount_cents, amountCents);
      await api('/api/billing/requests/' + request.id + '/payment', {
        method: 'POST',
        cookie: owner.cookie,
        ip: owner.ip,
        data: { method: 'yape', reference, amountCents },
      });
      return request;
    }
    try {
      const a = await register('commercial-a@example.test', '198.19.42.1');
      const b = await register('commercial-b@example.test', '198.19.42.2');
      assert.notEqual(a.tenant.id, b.tenant.id);
      const aMonthly = await request(a, 'pro', 'monthly', 'SYNTHETIC-A-1', 4500);
      const bAnnual = await request(b, 'pro', 'annual', 'SYNTHETIC-B-1', 46500);
      assert.equal((await api('/api/billing', { cookie: a.cookie })).body.requests.length, 1);
      assert.equal(
        (await api('/api/billing', { cookie: b.cookie })).body.requests[0].id,
        bAnnual.id,
      );
      const approval = {
        decision: 'approve',
        confirmedExternally: true,
        note: 'Ingreso ficticio verificado externamente',
      };
      await api('/api/admin/billing/requests/' + aMonthly.id + '/review', {
        method: 'POST',
        cookie: a.cookie,
        data: approval,
        expected: 403,
      });
      await api('/api/admin/tenants/' + a.tenant.id + '/subscription', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { plan: 'empresa', active: true },
        expected: 403,
      });
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_subscription_periods').get().n, 0);
      sqlite.prepare("UPDATE user SET role='superadmin' WHERE id=?").run(a.user.id);
      const operator = await login('commercial-a@example.test', a.ip);
      await api('/api/admin/tenants/' + a.tenant.id + '/subscription', {
        method: 'PATCH',
        cookie: operator.cookie,
        data: { plan: 'empresa', active: true },
        expected: 403,
      });
      for (const request of [aMonthly, bAnnual])
        await api('/api/admin/billing/requests/' + request.id + '/review', {
          method: 'POST',
          cookie: operator.cookie,
          data: approval,
        });
      const p1 = sqlite
        .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
        .get(aMonthly.id);
      const py = sqlite
        .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
        .get(bAnnual.id);
      assert.equal(p1.ends_at, addCalendarMonths(p1.starts_at, 1));
      assert.equal(py.ends_at, addCalendarMonths(py.starts_at, 12));
      const again = await api('/api/admin/billing/requests/' + aMonthly.id + '/review', {
        method: 'POST',
        cookie: operator.cookie,
        data: approval,
      });
      assert.equal(again.body.idempotent, true);
      const renewal = await request(
        { ...a, cookie: operator.cookie },
        'pro',
        'annual',
        'SYNTHETIC-A-2',
        46500,
      );
      await api('/api/admin/billing/requests/' + renewal.id + '/review', {
        method: 'POST',
        cookie: operator.cookie,
        data: approval,
      });
      const p2 = sqlite
        .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
        .get(renewal.id);
      assert.equal(p2.starts_at, p1.ends_at);
      assert.equal(p2.ends_at, addCalendarMonths(p2.starts_at, 12));
      const month = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 7);
      sqlite
        .prepare('INSERT INTO monthly_usage(tenant_id,month,used) VALUES(?,?,?)')
        .run(a.tenant.id, month, 7);
      sqlite
        .prepare('INSERT INTO monthly_usage(tenant_id,month,used) VALUES(?,?,?)')
        .run(a.tenant.id, '2020-01', 499);
      const meA = (await api('/api/me', { cookie: operator.cookie })).body,
        meB = (await api('/api/me', { cookie: b.cookie })).body;
      assert.equal(meA.subscription.used, 7);
      assert.equal(meA.subscription.monthlyLimit, null);
      assert.equal(meA.subscription.unlimitedShipments, true);
      assert.equal(meB.subscription.used, 0);
      assert.equal(meB.subscription.monthlyLimit, null);
      assert.equal(meB.subscription.unlimitedShipments, true);
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_subscription_periods').get().n, 3);
      assert.equal(
        sqlite.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='billing.approved'").get()
          .n,
        3,
      );
      assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(sqlite.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      assert.equal(mail.length, 2);
      // Future public opening is independent of paid subscriptions and existing pilots.
      env.PAID_SUBSCRIPTIONS_ENABLED = 'false';
      await api('/api/register', {
        method: 'POST',
        data: { email: 'public-c@example.test' },
        expected: 403,
      });
      env.PRODUCTION_PUBLIC_REGISTRATION = 'true';
      allowedMailRecipients.add('public-c@example.test');
      const publicOwner = await register('public-c@example.test', '198.19.42.30');
      assert.equal(publicOwner.subscription.plan, 'gratis');
      assert.equal(publicOwner.subscription.monthlyLimit, 30);
      assert.equal(publicOwner.subscription.maxUsers, 1);
      assert.equal(
        sqlite
          .prepare('SELECT COUNT(*) n FROM production_pilots WHERE tenant_id=?')
          .get(publicOwner.tenant.id).n,
        0,
      );
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM manual_subscription_periods').get().n, 3);
      const status = (await api('/api/production/status')).body;
      assert.equal(status.publicRegistrationEnabled, true);
      assert.equal(status.paymentsEnabled, false);
      await api('/api/billing/requests', {
        method: 'POST',
        cookie: publicOwner.cookie,
        data: {},
        expected: 403,
      });
      for (const email of ['unknown@example.test', 'public-c@example.test']) {
        const failure = await api('/api/auth/sign-in/email', {
          method: 'POST',
          data: { email, password: 'Synthetic_wrong_password_2026!' },
          ip: '198.19.42.31',
          expected: 401,
        });
        assert.equal(failure.cookie, '');
        assert.equal(failure.body.error, 'No pudimos iniciar sesión con esos datos.');
      }
      await api('/api/shipments?limit=10', { cookie: publicOwner.cookie });
      assert.equal(mail.length, 3);
      env.PAID_SUBSCRIPTIONS_ENABLED = 'true';
      sqlite.prepare("UPDATE plans SET price=59,annual_price_cents=59000 WHERE id='pro'").run();
      const paymentPath =
        '/api/admin/billing/tenants/' + publicOwner.tenant.id + '/verified-payment';
      const receipt = {
        billingCycle: 'monthly',
        method: 'yape',
        reference: 'PILOT-SYNTHETIC-VERIFIED-01',
        amountCents: 5900,
        confirmedExternally: true,
        note: 'Operación ficticia verificada en el ensayo',
      };
      const paymentKey = randomUUID();
      await api(paymentPath, {
        method: 'POST',
        cookie: publicOwner.cookie,
        key: paymentKey,
        data: receipt,
        expected: 403,
      });
      const first = (
        await api(paymentPath, {
          method: 'POST',
          cookie: operator.cookie,
          key: paymentKey,
          data: receipt,
        })
      ).body;
      assert.equal(first.request.amount_cents, 5900);
      assert.equal(first.period.ends_at, addCalendarMonths(first.period.starts_at, 1));
      const replay = (
        await api(paymentPath, {
          method: 'POST',
          cookie: operator.cookie,
          key: paymentKey,
          data: receipt,
        })
      ).body;
      assert.equal(replay.idempotent, true);
      assert.equal(replay.period.id, first.period.id);
      await api(paymentPath, {
        method: 'POST',
        cookie: operator.cookie,
        key: randomUUID(),
        data: receipt,
        expected: 409,
      });
      const annual = {
        ...receipt,
        billingCycle: 'annual',
        reference: 'PILOT-SYNTHETIC-VERIFIED-02',
        amountCents: 59000,
      };
      const renewalPaid = (
        await api(paymentPath, {
          method: 'POST',
          cookie: operator.cookie,
          key: randomUUID(),
          data: annual,
        })
      ).body;
      assert.equal(renewalPaid.period.starts_at, first.period.ends_at);
      assert.equal(renewalPaid.period.ends_at, addCalendarMonths(first.period.ends_at, 12));
      const periodPath = '/api/admin/billing/periods/' + first.period.id;
      await api(periodPath + '/suspend', {
        method: 'POST',
        cookie: operator.cookie,
        data: { note: 'Pausa ficticia para verificar suspensión' },
      });
      await api('/api/shipments?limit=10', { cookie: publicOwner.cookie });
      assert.equal(
        (await api('/api/me', { cookie: publicOwner.cookie })).body.subscription.active,
        0,
      );
      await api('/api/exports/shipments.csv', { cookie: publicOwner.cookie, expected: 402 });
      await api(periodPath + '/reactivate', {
        method: 'POST',
        cookie: operator.cookie,
        data: { note: 'Reactivación ficticia verificada' },
      });
      await api('/api/shipments?limit=10', { cookie: publicOwner.cookie });
      assert.equal(
        (await api('/api/me', { cookie: publicOwner.cookie })).body.subscription.active,
        1,
      );
      assert.equal(
        sqlite
          .prepare('SELECT ends_at FROM manual_subscription_periods WHERE id=?')
          .get(first.period.id).ends_at,
        first.period.ends_at,
      );
      // Seed a completed historical interval to exercise today's effective quota without changing history.
      const old = new Date(Date.now() - 60 * 86400000).toISOString();
      const ended = new Date(Date.now() - 30 * 86400000).toISOString();
      const retiredTenant = 'synthetic-expired-pro';
      sqlite
        .prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)')
        .run(retiredTenant, 'Pro vencido ficticio', retiredTenant, '999222333');
      sqlite
        .prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES (?,'pro')")
        .run(retiredTenant);
      sqlite
        .prepare(
          `INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key,billing_cycle,duration_months,status,payment_method,payment_reference,reported_amount_cents,reviewed_by,review_note,reviewed_at) VALUES(?,?,?,'pro','Pro',5900,1,5900,?,'monthly',1,'approved','transferencia','PILOT-EXPIRED-SYNTHETIC',5900,?,'Pago ficticio',?)`,
        )
        .run(retiredTenant, retiredTenant, a.user.id, randomUUID(), a.user.id, old);
      sqlite
        .prepare(
          "INSERT INTO manual_subscription_periods(id,tenant_id,plan_id,starts_at,ends_at,activated_by) VALUES(?,?,'pro',?,?,?)",
        )
        .run(retiredTenant, retiredTenant, old, ended, a.user.id);
      assert.equal(
        sqlite
          .prepare('SELECT plan_id FROM commercial_subscription_plans WHERE tenant_id=?')
          .get(retiredTenant).plan_id,
        'gratis',
      );
      assert.equal(
        sqlite.prepare('SELECT plan_id FROM subscriptions WHERE tenant_id=?').get(retiredTenant)
          .plan_id,
        'pro',
      );
    } finally {
      await Promise.allSettled(pending);
      globalThis.fetch = originalFetch;
      sqlite.close();
    }
  },
);
