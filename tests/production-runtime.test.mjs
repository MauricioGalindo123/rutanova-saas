import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { build } from 'esbuild';
import { applyProductionMigrations } from '../scripts/production-check.mjs';
import { defaultFulfillment } from '../shared/fulfillment.ts';

const root = resolve(import.meta.dirname, '..');
const origin = 'https://rutanova-app.rutanova-saas.workers.dev';

function database(db) {
  const DB = {
    prepare(sql) {
      const make = (values) => ({
        bind(...input) {
          return make(input);
        },
        async first(column) {
          const row = db.prepare(sql).get(...values);
          return column ? (row?.[column] ?? null) : (row ?? null);
        },
        async all() {
          const results = db.prepare(sql).all(...values);
          return {
            success: true,
            results,
            meta: { changes: db.prepare('SELECT changes() AS n').get().n },
          };
        },
        async raw() {
          const statement = db.prepare(sql);
          statement.setReturnArrays(true);
          return statement.all(...values);
        },
        async run() {
          const result = db.prepare(sql).run(...values);
          return {
            success: true,
            results: [],
            meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
          };
        },
      });
      return make([]);
    },
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.all());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return DB;
}

test(
  'runtime productivo real: dos pilotos, correo simulado, Turnstile, recuperación, delivery y aislamiento',
  { timeout: 90000 },
  async () => {
    mkdirSync(join(root, '.test-state'), { recursive: true });
    const folder = mkdtempSync(join(root, '.test-state', 'production-runtime-'));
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
    const db = new DatabaseSync(':memory:');
    applyProductionMigrations(db);
    const env = {
      DB: database(db),
      ENVIRONMENT: 'production',
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: 'synthetic-independent-runtime-secret-never-used-remotely',
      PRODUCTION_RELEASE_MODE: 'beta',
      PRODUCTION_LEGAL_APPROVED: 'true',
      PRODUCTION_LEGAL_VERSION: '2026-11-23-commercial-v2',
      PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
      LEGAL_OPERATOR_NAME: 'Operador ficticio',
      LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
      LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
      PRODUCTION_EMAIL_APPROVED: 'true',
      EMAIL_PROVIDER: 'resend',
      EMAIL_FROM: 'auth@example.test',
      EMAIL_API_URL: 'https://api.resend.com/emails',
      EMAIL_API_TOKEN: 'synthetic-provider-token',
      TURNSTILE_SITE_KEY: 'synthetic-site',
      TURNSTILE_SECRET_KEY: 'synthetic-secret',
      PRODUCTION_BETA_EMAILS: '["pilot-a@example.test","pilot-b@example.test"]',
      PRODUCTION_LOGO_STORAGE: 'd1',
      PRODUCTION_PILOT_DAYS: '14',
      PAID_SUBSCRIPTIONS_ENABLED: 'false',
      RETENTION_MODE: 'dry-run',
      REMINDERS_JOB_ENABLED: 'false',
      ASSETS: {
        async fetch() {
          return new Response('synthetic SPA');
        },
      },
    };
    const originalFetch = globalThis.fetch,
      mail = [];
    let turnstileCalls = 0;
    globalThis.fetch = async (url, options) => {
      if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        turnstileCalls++;
        const token = options.body.get('response');
        return Response.json({
          success: token !== 'invalid',
          hostname: new URL(origin).hostname,
          action: token === 'shipment-fixture' ? 'shipment' : 'registration',
        });
      }
      if (String(url) === 'https://api.resend.com/emails') {
        mail.push(JSON.parse(options.body));
        return Response.json({ id: 'synthetic-mail-only' });
      }
      if (String(url) === 'https://api.brevo.com/v3/smtp/email') {
        assert.equal(options.headers['api-key'], 'synthetic-provider-token');
        assert.equal(options.headers.Authorization, undefined);
        const body = JSON.parse(options.body);
        assert.equal(body.sender.email, 'rutanovasaas@gmail.com');
        assert.equal(body.replyTo.email, 'rutanovasaas@gmail.com');
        assert.deepEqual(body.to, [{ email: 'pilot-b@example.test' }]);
        assert.match(body.textContent, /https:\/\/rutanova-app\.rutanova-saas\.workers\.dev\//);
        mail.push({ ...body, brevo: true });
        return Response.json({ messageId: 'synthetic-brevo-only' });
      }
      throw Error('UNEXPECTED_EXTERNAL_CALL');
    };
    const pending = [];
    const context = {
      waitUntil(value) {
        pending.push(value);
      },
      passThroughOnException() {},
    };
    async function api(
      path,
      { method = 'GET', data, cookie, ip = '198.19.20.1', expected = 200 } = {},
    ) {
      const response = await worker.fetch(
        new Request(origin + path, {
          method,
          headers: {
            Origin: origin,
            'CF-Connecting-IP': ip,
            ...(data ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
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
          .map((item) => item.split(';')[0])
          .join('; '),
        headers: response.headers,
      };
    }
    const password = 'Synthetic_Pilot_2026!';
    async function register(email, ip) {
      const legal = (await api('/api/legal/documents')).body;
      const data = {
        name: 'Responsable ficticio',
        businessName: 'Piloto ' + email[6],
        email,
        password,
        phone: '999111222',
        termsAccepted: true,
        legalVersion: legal.version,
        legalDigest: legal.digest,
        dpaAccepted: true,
        authorityConfirmed: true,
        turnstileToken: 'registration-fixture',
      };
      await api('/api/register', {
        method: 'POST',
        data: { ...data, turnstileToken: 'invalid' },
        ip,
        expected: 422,
      });
      const result = await api('/api/register', { method: 'POST', data, ip, expected: 201 });
      assert.equal(result.body.requiresVerification, true);
      assert.equal(result.cookie, '');
      await api('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email, password },
        ip,
        expected: 401,
      });
      const message = mail.find((item) => item.to === email);
      assert.ok(message);
      const link = new URL(message.text.match(/https:\/\/\S+$/)[0]);
      assert.equal(link.origin, origin);
      const verified = await worker.fetch(new Request(link), env, context);
      assert.ok([200, 302, 303].includes(verified.status));
      assert.equal(
        db.prepare('SELECT email_verified FROM user WHERE email=?').get(email).email_verified,
        1,
      );
      const login = await api('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email, password },
        ip,
      });
      assert.ok(login.cookie);
      assert.match(login.headers.get('set-cookie'), /Secure/);
      return {
        ...(await api('/api/me', { cookie: login.cookie, ip })).body,
        cookie: login.cookie,
        ip,
      };
    }
    try {
      await api('/api/register', {
        method: 'POST',
        data: { email: 'stranger@example.test' },
        expected: 403,
      });
      const a = await register('pilot-a@example.test', '198.19.20.1'),
        b = await register('pilot-b@example.test', '198.19.20.2');
      assert.notEqual(a.tenant.id, b.tenant.id);
      assert.equal(a.subscription.plan, 'empresa');
      assert.equal(a.subscription.price, 0);
      assert.equal(a.subscription.maxUsers, 10);
      assert.equal(db.prepare('SELECT count(*) AS n FROM production_pilots').get().n, 2);
      assert.equal(db.prepare('SELECT count(*) AS n FROM manual_plan_requests').get().n, 0);
      assert.equal(
        db.prepare('SELECT terms_version FROM tenants WHERE id=?').get(a.tenant.id).terms_version,
        '2026-11-23-commercial-v2',
      );
      await api('/api/admin/production/pilots', { cookie: a.cookie, expected: 403 });
      await api('/api/billing/requests', {
        method: 'POST',
        cookie: a.cookie,
        data: {},
        expected: 403,
      });
      const coverage = defaultFulfillment();
      coverage.delivery.enabled = true;
      coverage.delivery.zones = [
        {
          id: 'miraflores',
          ubigeo: '150122',
          department: 'Lima',
          province: 'Lima',
          district: 'Miraflores',
          feeCents: 1500,
        },
      ];
      await api('/api/tenant', {
        method: 'PATCH',
        cookie: a.cookie,
        data: { fulfillment: coverage, enabledCarriers: [] },
      });
      const publicResponse = (await api('/api/public/' + a.tenant.slug)).body;
      const publicConfig = publicResponse.tenant;
      assert.equal(publicResponse.legalNotice.version, '2026-11-23-commercial-v2');
      assert.equal(publicConfig.fulfillment.delivery.zones[0].feeCents, undefined);
      const ticket = (await api('/api/public/' + a.tenant.slug + '/challenge')).body;
      await pause(1100);
      const tomorrow = new Date(Date.now() - 5 * 3600000 + 86400000).toISOString().slice(0, 10);
      const data = {
        recipientName: 'Destinatario ficticio',
        phone: '999222333',
        deliveryMethod: 'delivery',
        deliveryZoneId: 'miraflores',
        department: 'Lima',
        province: 'Lima',
        district: 'Miraflores',
        deliveryAddress: 'Dirección sintética 123',
        scheduledDate: tomorrow,
        privacyAccepted: true,
        privacyLegalVersion: publicResponse.legalNotice.version,
        privacyLegalDigest: publicResponse.legalNotice.digest,
        website: '',
        formToken: ticket.formToken,
        turnstileToken: 'shipment-fixture',
      };
      const request = new Request(origin + '/api/public/' + a.tenant.slug + '/shipments', {
        method: 'POST',
        headers: {
          Origin: origin,
          'CF-Connecting-IP': '198.19.20.1',
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify(data),
      });
      for (const change of [
        { privacyLegalVersion: undefined, privacyLegalDigest: undefined },
        { privacyLegalVersion: 'version-anterior' },
        { privacyLegalDigest: '0'.repeat(64) },
      ]) {
        const stale = new Request(request.clone(), {
          body: JSON.stringify({ ...data, ...change }),
        });
        const denied = await worker.fetch(stale, env, context);
        assert.equal(denied.status, 409);
        assert.equal((await denied.json()).code, 'LEGAL_VERSION_CHANGED');
        assert.equal(db.prepare('SELECT COUNT(*) AS n FROM shipments').get().n, 0);
      }
      const response = await worker.fetch(request, env, context),
        created = await response.json();
      assert.equal(response.status, 201, JSON.stringify(created));
      assert.equal(created.shipment.deliveryFeeCents, undefined);
      assert.equal(
        db.prepare('SELECT privacy_version FROM shipments WHERE id=?').get(created.shipment.id)
          .privacy_version,
        '2026-11-23-commercial-v2',
      );
      await api('/api/shipments/' + created.shipment.id, { cookie: b.cookie, expected: 404 });
      assert.equal(
        db.prepare('SELECT count(*) AS n FROM shipments WHERE tenant_id=?').get(b.tenant.id).n,
        0,
      );
      await api('/api/auth/request-password-reset', {
        method: 'POST',
        data: { email: 'pilot-a@example.test', redirectTo: origin + '/restablecer' },
      });
      const reset = new URL(
        mail
          .findLast((item) => item.subject.includes('Restablece'))
          .text.match(/https:\/\/\S+$/)[0],
      );
      assert.equal(reset.origin, origin);
      const follow = await worker.fetch(new Request(reset), env, context),
        destination = new URL(follow.headers.get('location') || reset);
      const token = destination.searchParams.get('token');
      assert.ok(token);
      await api('/api/auth/reset-password', {
        method: 'POST',
        data: { token, newPassword: 'Synthetic_New_Pilot_2026!' },
      });
      await api('/api/me', { cookie: a.cookie, expected: 401 });
      await api('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email: 'pilot-a@example.test', password: 'Synthetic_New_Pilot_2026!' },
      });
      env.EMAIL_PROVIDER = 'brevo';
      env.EMAIL_API_URL = 'https://api.brevo.com/v3/smtp/email';
      env.EMAIL_FROM = 'rutanovasaas@gmail.com';
      await api('/api/auth/request-password-reset', {
        method: 'POST',
        ip: b.ip,
        data: { email: 'pilot-b@example.test', redirectTo: origin + '/restablecer' },
      });
      assert.equal(mail.filter((item) => item.brevo).length, 1);
      db.prepare('UPDATE production_pilots SET starts_at=?,ends_at=? WHERE tenant_id=?').run(
        '2025-01-01T00:00:00Z',
        '2025-02-01T00:00:00Z',
        a.tenant.id,
      );
      await api('/api/public/' + a.tenant.slug, { expected: 403 });
      const rights = await api('/api/public/' + a.tenant.slug + '/privacy-config');
      assert.deepEqual(rights.body, {
        tenant: { name: a.tenant.name },
        requestChannel: 'manual_review',
        subscriptionRequired: false,
      });
      db.prepare('UPDATE tenants SET active=0 WHERE id=?').run(a.tenant.id);
      await api('/api/public/' + a.tenant.slug, { expected: 403 });
      await api('/api/public/' + a.tenant.slug + '/privacy-requests', {
        method: 'POST',
        expected: 201,
        data: {
          type: 'information',
          email: 'rights@example.test',
          details: 'Solicitud ficticia de derechos tras suspensión del negocio.',
          privacyAccepted: true,
        },
      });
      assert.equal(
        db.prepare('SELECT COUNT(*) n FROM privacy_requests WHERE tenant_id=?').get(a.tenant.id).n,
        1,
      );
      assert.ok(turnstileCalls >= 5);
      assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
      assert.equal(db.prepare('SELECT count(*) AS n FROM agencies').get().n, 0);
    } finally {
      await Promise.allSettled(pending);
      globalThis.fetch = originalFetch;
      db.close();
    }
  },
);
