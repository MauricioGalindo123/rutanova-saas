import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { applyProductionMigrations } from '../scripts/production-check.mjs';
import { sqliteD1 } from '../scripts/helpers/sqlite-d1.mjs';
import {
  verificationRequestAllowed,
  verificationTokenAllowed,
} from '../server/production-verification.ts';
import {
  productionEmailAdmitted,
  PRODUCTION_ORIGIN as origin,
  PLANNED_PRODUCTION_ORIGIN,
} from '../server/production-policy.ts';

test('comprobación permite sólo métodos y rutas necesarios y no consume callbacks mediante HEAD', () => {
  for (const [method, path] of [
    ['GET', '/registro'],
    ['GET', '/comprobacion'],
    ['HEAD', '/legal/privacidad'],
    ['GET', '/api/me'],
    ['GET', '/api/auth/verify-email?token=synthetic'],
    ['GET', '/api/auth/reset-password/synthetic'],
    ['POST', '/api/auth/sign-out'],
    ['POST', '/api/register'],
    ['GET', '/assets/auth.js'],
  ])
    assert.equal(
      verificationRequestAllowed(new Request(origin + path, { method })),
      true,
      method + path,
    );
  for (const [method, path] of [
    ['GET', '/form/synthetic'],
    ['POST', '/api/public/synthetic/shipments'],
    ['GET', '/app'],
    ['GET', '/api/users'],
    ['POST', '/api/users'],
    ['POST', '/api/admin/production/pilots/synthetic/renew'],
    ['GET', '/api/auth/get-session'],
    ['POST', '/api/auth/update-user'],
    ['HEAD', '/api/auth/verify-email?token=synthetic'],
    ['HEAD', '/api/auth/reset-password/synthetic'],
    ['POST', '/login'],
    ['GET', '/.env'],
    ['GET', '/api/dev/mail'],
    ['DELETE', '/api/me'],
  ])
    assert.equal(
      verificationRequestAllowed(new Request(origin + path, { method })),
      false,
      method + path,
    );
});

test('comprobación no amplía la lista con miembros de pilotos y filtra cambios de correo en JWT', async () => {
  const env = {
    PRODUCTION_RELEASE_MODE: 'verification',
    PRODUCTION_BETA_EMAILS: '["owner@example.test"]',
    DB: {
      prepare() {
        throw Error('no pilot lookup allowed');
      },
    },
  };
  assert.equal(await productionEmailAdmitted(env, 'OWNER@example.test'), true);
  assert.equal(await productionEmailAdmitted(env, 'outsider@example.test'), false);
  const jwt = (payload) =>
    'synthetic.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.unsigned';
  assert.equal(verificationTokenAllowed(env, jwt({ email: 'owner@example.test' })), true);
  for (const token of [
    undefined,
    'malformed',
    jwt({ email: 'outsider@example.test' }),
    jwt({ email: 'owner@example.test', updateTo: 'outsider@example.test' }),
    jwt([]),
  ])
    assert.equal(verificationTokenAllowed(env, token), false);
});

for (const runtimeOrigin of [origin, PLANNED_PRODUCTION_ORIGIN])
  test(
    `runtime de comprobación en ${runtimeOrigin}: registro protegido, correo simulado, sesión, recuperación y cierre sin abrir formularios`,
    { timeout: 90000 },
    async () => {
      const origin = runtimeOrigin;
      const root = resolve(import.meta.dirname, '..');
      mkdirSync(join(root, '.test-state'), { recursive: true });
      const outfile = join(mkdtempSync(join(root, '.test-state', 'verification-')), 'worker.mjs');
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
        DB: sqliteD1(db),
        ENVIRONMENT: 'production',
        APP_ORIGIN: origin,
        BETTER_AUTH_URL: origin,
        BETTER_AUTH_SECRET: 'synthetic-verification-secret-never-loaded-to-cloudflare',
        PRODUCTION_RELEASE_MODE: 'verification',
        PRODUCTION_LEGAL_APPROVED: 'true',
        PRODUCTION_LEGAL_VERSION: '2026-12-09-commercial-v5',
        PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
        LEGAL_OPERATOR_NAME: 'Operador ficticio',
        LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
        LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
        PRODUCTION_EMAIL_APPROVED: 'true',
        EMAIL_PROVIDER: 'brevo',
        EMAIL_FROM: 'rutanovasaas@gmail.com',
        EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
        EMAIL_API_TOKEN: 'synthetic-only',
        TURNSTILE_SITE_KEY: 'synthetic-site',
        TURNSTILE_SECRET_KEY: 'synthetic-secret',
        PRODUCTION_BETA_EMAILS: '["owner@example.test"]',
        PRODUCTION_LOGO_STORAGE: 'd1',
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
        mail = [],
        pending = [];
      let challenges = 0;
      globalThis.fetch = async (url, options) => {
        if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
          challenges++;
          assert.equal(options.redirect, 'manual');
          return Response.json({
            success: options.body.get('response') !== 'invalid',
            hostname: new URL(origin).hostname,
            action: 'registration',
          });
        }
        assert.equal(String(url), 'https://api.brevo.com/v3/smtp/email');
        assert.equal(options.headers['api-key'], 'synthetic-only');
        const body = JSON.parse(options.body);
        assert.deepEqual(body.to, [{ email: 'owner@example.test' }]);
        mail.push(body);
        return Response.json({ messageId: 'synthetic' }, { status: 201 });
      };
      const ctx = {
        waitUntil(promise) {
          pending.push(promise);
        },
        passThroughOnException() {},
      };
      const request = (
        path,
        { data, cookie, method = data ? 'POST' : 'GET', ip = '198.18.41.1' } = {},
      ) =>
        worker.fetch(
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
          ctx,
        );
      if (origin === PLANNED_PRODUCTION_ORIGIN) {
        for (const untrusted of [
          'https://rutanova.org.pe',
          'https://app.rutanova.org.pe.evil.test',
          'http://app.rutanova.org.pe',
        ]) {
          const response = await worker.fetch(
            new Request(origin + '/api/auth/sign-in/email', {
              method: 'POST',
              headers: {
                Origin: untrusted,
                'Content-Type': 'application/json',
                'CF-Connecting-IP': '198.18.42.1',
              },
              body: JSON.stringify({
                email: 'owner@example.test',
                password: 'Synthetic_Password_2026!',
              }),
            }),
            env,
            ctx,
          );
          assert.equal(response.status, 403);
          assert.notEqual(response.headers.get('access-control-allow-origin'), '*');
        }
        assert.equal(db.prepare('SELECT COUNT(*) n FROM user').get().n, 0);
      }
      const packet = await (await request('/api/legal/documents')).json();
      const input = {
        name: 'Responsable ficticio',
        businessName: 'Negocio ficticio',
        email: 'owner@example.test',
        password: 'Synthetic_Password_2026!',
        phone: '999111222',
        termsAccepted: true,
        legalVersion: packet.version,
        legalDigest: packet.digest,
        dpaAccepted: true,
        authorityConfirmed: true,
        turnstileToken: 'synthetic',
      };
      const cookies = (response) =>
        response.headers
          .getSetCookie()
          .map((row) => row.split(';')[0])
          .join('; ');
      const link = (message) => new URL(message.textContent.match(/https:\/\/\S+$/)[0]);
      try {
        assert.equal(
          (await request('/api/register', { data: { ...input, email: 'outsider@example.test' } }))
            .status,
          403,
        );
        assert.equal(db.prepare('SELECT COUNT(*) n FROM user').get().n, 0);
        assert.equal(challenges, 0);
        assert.equal(mail.length, 0);
        assert.equal(
          (await request('/api/register', { data: { ...input, turnstileToken: 'invalid' } }))
            .status,
          422,
        );
        const registered = await request('/api/register', { data: input });
        assert.equal(registered.status, 201);
        assert.equal(cookies(registered), '');
        assert.equal((await registered.json()).requiresVerification, true);
        assert.equal((await request('/api/production/status')).status, 200);
        assert.equal((await (await request('/api/production/status')).json()).verification, true);
        assert.equal(
          (
            await request('/api/auth/sign-in/email', {
              data: { email: input.email, password: input.password },
            })
          ).status,
          401,
        );
        assert.equal(mail.length, 1);
        const verification = link(mail[0]);
        assert.equal(verification.origin, origin);
        if (origin === PLANNED_PRODUCTION_ORIGIN) {
          const originalUser = db.prepare('SELECT email_verified FROM user').get();
          for (const method of ['GET', 'HEAD']) {
            const oldRequest = new Request(
              'https://rutanova-app.rutanova-saas.workers.dev' +
                verification.pathname +
                verification.search,
              { method },
            );
            const redirected = await worker.fetch(oldRequest, env, ctx);
            assert.equal(redirected.status, 303);
            assert.equal(redirected.headers.get('location'), verification.href);
            assert.equal(redirected.headers.get('referrer-policy'), 'no-referrer');
            assert.deepEqual(db.prepare('SELECT email_verified FROM user').get(), originalUser);
          }
          const oldPost = await worker.fetch(
            new Request('https://rutanova-app.rutanova-saas.workers.dev/api/auth/sign-in/email', {
              method: 'POST',
              body: 'synthetic-body-never-forwarded',
            }),
            env,
            ctx,
          );
          assert.equal(oldPost.status, 405);
          assert.equal(oldPost.headers.get('location'), null);
        }
        env.PRODUCTION_BETA_EMAILS = '["another-authorized@example.test"]';
        assert.equal((await request(verification.pathname + verification.search)).status, 403);
        env.PRODUCTION_BETA_EMAILS = '["owner@example.test"]';
        const activated = await request(verification.pathname + verification.search);
        assert.ok([200, 302, 303].includes(activated.status));
        const login = await request('/api/auth/sign-in/email', {
          data: { email: input.email, password: input.password },
        });
        assert.equal(login.status, 200);
        assert.match(login.headers.get('set-cookie'), /HttpOnly/i);
        assert.match(login.headers.get('set-cookie'), /Secure/i);
        assert.match(login.headers.get('set-cookie'), /SameSite=Lax/i);
        assert.doesNotMatch(login.headers.get('set-cookie'), /(?:^|;)\s*Domain=/i);
        const cookie = cookies(login);
        assert.equal((await request('/api/me', { cookie })).status, 200);
        assert.equal((await request('/comprobacion', { cookie })).status, 200);
        for (const [path, method] of [
          ['/app', 'GET'],
          ['/form/synthetic', 'GET'],
          ['/api/public/synthetic', 'GET'],
          ['/api/users', 'POST'],
          ['/api/admin/overview', 'GET'],
        ])
          assert.equal((await request(path, { cookie, method })).status, 503, path);
        env.PRODUCTION_BETA_EMAILS = '["another-authorized@example.test"]';
        assert.equal((await request('/api/me', { cookie })).status, 403);
        env.PRODUCTION_BETA_EMAILS = '["owner@example.test"]';
        assert.equal(
          (
            await request('/api/auth/request-password-reset', {
              data: { email: 'outsider@example.test', redirectTo: origin + '/restablecer' },
            })
          ).status,
          403,
        );
        assert.equal(mail.length, 1);
        assert.equal(
          (
            await request('/api/auth/request-password-reset', {
              data: { email: input.email, redirectTo: origin + '/restablecer' },
            })
          ).status,
          200,
        );
        assert.equal(mail.length, 2);
        const resetLink = link(mail[1]);
        assert.equal(resetLink.origin, origin);
        const reset = await request(resetLink.pathname + resetLink.search);
        const target = new URL(reset.headers.get('location'), origin);
        const token = target.searchParams.get('token');
        assert.ok(token);
        env.PRODUCTION_BETA_EMAILS = '["another-authorized@example.test"]';
        assert.equal(
          (
            await request('/api/auth/reset-password', {
              data: { token, newPassword: 'Synthetic_Next_2026!' },
            })
          ).status,
          403,
        );
        env.PRODUCTION_BETA_EMAILS = '["owner@example.test"]';
        assert.equal(
          (
            await request('/api/auth/reset-password', {
              data: { token, newPassword: 'Synthetic_Next_2026!' },
            })
          ).status,
          200,
        );
        assert.equal((await request('/api/me', { cookie })).status, 401);
        assert.ok(
          (
            await request('/api/auth/reset-password', {
              data: { token, newPassword: 'Synthetic_Another_2026!' },
            })
          ).status >= 400,
        );
        assert.equal(
          (
            await request('/api/auth/sign-in/email', {
              data: { email: input.email, password: input.password },
            })
          ).status,
          401,
        );
        const nextLogin = await request('/api/auth/sign-in/email', {
          data: { email: input.email, password: 'Synthetic_Next_2026!' },
        });
        assert.equal(nextLogin.status, 200);
        env.PRODUCTION_RELEASE_MODE = 'locked';
        assert.equal((await request('/api/me', { cookie: cookies(nextLogin) })).status, 503);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM shipments').get().n, 0);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM agencies').get().n, 0);
        assert.equal(db.prepare('SELECT COUNT(*) n FROM user').get().n, 1);
        assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      } finally {
        await Promise.allSettled(pending);
        globalThis.fetch = originalFetch;
        db.close();
      }
    },
  );
