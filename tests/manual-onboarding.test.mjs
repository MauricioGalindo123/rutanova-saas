import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { sqliteD1 } from '../scripts/helpers/sqlite-d1.mjs';
import {
  authorizeOnboarding,
  revokeOnboarding,
  manualOnboardingGrant,
  OnboardingError,
} from '../server/manual-onboarding.ts';
import {
  productionRegistrationEmailAdmitted,
  productionEmailAdmitted,
} from '../server/production-policy.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

const actor = { id: 'operator', role: 'superadmin' };
const reason = 'Incorporación privada autorizada del cliente piloto';
const origin = 'https://app.rutanova.org.pe';
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((n) => /^\d{4}_.+\.sql$/.test(n))
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + name, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('operator','Operador ficticio','operator@example.test',1,'superadmin',1,1)",
  );
  const DB = sqliteD1(db);
  const tenantStatements = new WeakSet();
  const prepare = DB.prepare.bind(DB);
  DB.prepare = (sql) => {
    const wrap = (statement) => {
      if (sql.startsWith('INSERT INTO tenants(')) tenantStatements.add(statement);
      const bind = statement.bind.bind(statement);
      statement.bind = (...values) => wrap(bind(...values));
      return statement;
    };
    return wrap(prepare(sql));
  };
  const runBatch = DB.batch.bind(DB);
  let queue = Promise.resolve(),
    before,
    beforeTenant;
  DB.batch = async (statements) => {
    const previous = queue;
    let release;
    queue = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      if (beforeTenant && statements.some((statement) => tenantStatements.has(statement))) {
        const effect = beforeTenant;
        beforeTenant = null;
        effect();
      }
      if (before) {
        const effect = before;
        before = null;
        effect();
      }
      return await runBatch(statements);
    } finally {
      release();
    }
  };
  return {
    db,
    env: {
      DB,
      ENVIRONMENT: 'production',
      APP_ORIGIN: origin,
      PRODUCTION_RELEASE_MODE: 'commercial',
      PRODUCTION_PUBLIC_REGISTRATION: 'false',
      PRODUCTION_BETA_EMAILS: '["operator@example.test"]',
    },
    beforeBatch(effect) {
      before = effect;
    },
    beforeTenantBatch(effect) {
      beforeTenant = effect;
    },
  };
}
const denied = (code) => (error) => error instanceof OnboardingError && error.code === code;

test('dos correos autorizados reciben permiso privado, no cuentas ni aceptación; tercero no accede', async () => {
  const f = fixture();
  try {
    const a = await authorizeOnboarding(f.env, actor, { email: ' Client.A@Example.test ', reason });
    await authorizeOnboarding(f.env, actor, { email: 'client.b@example.test', reason, days: 30 });
    assert.equal(a.registrationPath, '/registro');
    assert.equal(a.emailSent, false);
    assert.equal(a.accountCreated, false);
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'CLIENT.A@example.test'), true);
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'client.b@example.test'), true);
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'outsider@example.test'), false);
    assert.equal(
      await productionEmailAdmitted(f.env, 'client.a@example.test'),
      false,
      'Autorizar registro no autoriza correos a usuarios aún no creados.',
    );
    for (const table of ['tenants', 'memberships', 'legal_acceptances'])
      assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n, 0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM user').get().n, 1);
    const audits = f.db
      .prepare("SELECT metadata FROM audit_events WHERE action='production.onboarding_authorized'")
      .all();
    assert.equal(audits.length, 2);
    assert.doesNotMatch(JSON.stringify(audits), /client\.a|client\.b|@example/);
  } finally {
    f.db.close();
  }
});

test('revocación CAS y vencimiento cierran registro sin alterar otros permisos ni cuentas', async () => {
  const f = fixture();
  try {
    const a = await authorizeOnboarding(f.env, actor, { email: 'client.a@example.test', reason });
    const b = await authorizeOnboarding(f.env, actor, { email: 'client.b@example.test', reason });
    await revokeOnboarding(f.env, actor, a.id, { reason, version: 1 });
    await assert.rejects(
      revokeOnboarding(f.env, actor, a.id, { reason, version: 1 }),
      denied('ONBOARDING_CHANGED'),
    );
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'client.a@example.test'), false);
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'client.b@example.test'), true);
    const now = Date.now();
    f.db
      .prepare('UPDATE production_onboarding SET created_at=?,expires_at=? WHERE id=?')
      .run(
        new Date(now - 8 * 86400000).toISOString(),
        new Date(now - 86400000).toISOString(),
        b.id,
      );
    assert.equal(await manualOnboardingGrant(f.env.DB, 'client.b@example.test'), null);
    assert.equal(await productionRegistrationEmailAdmitted(f.env, 'client.b@example.test'), false);
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) AS n FROM audit_events WHERE action='production.onboarding_revoked'",
        )
        .get().n,
      1,
    );
  } finally {
    f.db.close();
  }
});

test('roles, verificación, límites y CAS del actor protegen la autorización', async () => {
  const f = fixture();
  try {
    for (const invalid of [
      { email: 'not-an-email', reason },
      { email: 'client@example.test', reason, days: 31 },
      { email: 'client@example.test', reason: 'short' },
    ])
      await assert.rejects(
        authorizeOnboarding(f.env, actor, invalid),
        denied('ONBOARDING_INVALID'),
      );
    await assert.rejects(
      authorizeOnboarding(
        f.env,
        { id: 'intruder', role: 'superadmin' },
        { email: 'client@example.test', reason },
      ),
      denied('ONBOARDING_FORBIDDEN'),
    );
    f.db.exec("UPDATE user SET email_verified=0 WHERE id='operator'");
    await assert.rejects(
      authorizeOnboarding(f.env, actor, { email: 'client@example.test', reason }),
      denied('ONBOARDING_FORBIDDEN'),
    );
    f.db.exec("UPDATE user SET email_verified=1 WHERE id='operator'");
    f.beforeBatch(() => f.db.exec("UPDATE user SET role='user' WHERE id='operator'"));
    await assert.rejects(
      authorizeOnboarding(f.env, actor, { email: 'client@example.test', reason }),
      denied('ONBOARDING_CHANGED'),
    );
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM production_onboarding').get().n, 0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM audit_events').get().n, 0);
  } finally {
    f.db.close();
  }
});

mkdirSync(new URL('../.test-state/', import.meta.url), { recursive: true });
const entry = new URL('../.test-state/manual-onboarding-worker.mjs', import.meta.url);
await build({
  entryPoints: [fileURLToPath(new URL('../server/production-entry.ts', import.meta.url))],
  outfile: fileURLToPath(entry),
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  logLevel: 'silent',
});
const worker = (await import(entry.href)).default;

test(
  'registro real del Worker usa D1 privado, Turnstile y Brevo simulado; revocar no bloquea recuperación de cuenta creada',
  { timeout: 60000 },
  async () => {
    const f = fixture();
    const env = {
      ...f.env,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: 'SYNTHETIC_PRIVATE_ONBOARDING_SECRET_0123456789',
      PRODUCTION_LEGAL_APPROVED: 'true',
      PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
      PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-12-07T12:00:00.000Z',
      LEGAL_OPERATOR_NAME: 'Operador ficticio',
      LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
      LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
      PRODUCTION_EMAIL_APPROVED: 'true',
      EMAIL_PROVIDER: 'brevo',
      EMAIL_FROM: 'rutanovasaas@gmail.com',
      EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
      EMAIL_API_TOKEN: 'SYNTHETIC_ONLY',
      TURNSTILE_SITE_KEY: 'SYNTHETIC_SITE',
      TURNSTILE_SECRET_KEY: 'SYNTHETIC_SECRET',
      PRODUCTION_LOGO_STORAGE: 'd1',
      PAID_SUBSCRIPTIONS_ENABLED: 'false',
      RETENTION_MODE: 'dry-run',
      REMINDERS_JOB_ENABLED: 'false',
      TRACKING_DIRECT_MODE: 'off',
      ASSETS: {
        async fetch() {
          return new Response('synthetic SPA');
        },
      },
    };
    const mail = [],
      pending = [];
    const originalFetch = globalThis.fetch;
    let challenges = 0;
    globalThis.fetch = async (url, options) => {
      if (String(url) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
        challenges++;
        return Response.json({
          success: true,
          hostname: new URL(origin).hostname,
          action: 'registration',
        });
      }
      assert.equal(String(url), 'https://api.brevo.com/v3/smtp/email');
      const body = JSON.parse(options.body);
      assert.equal(body.to.length, 1);
      assert.ok(['client.a@example.test', 'public-shop@example.test'].includes(body.to[0].email));
      mail.push(body);
      return Response.json({ messageId: 'synthetic' }, { status: 201 });
    };
    const request = (path, data, cookie) =>
      worker.fetch(
        new Request(origin + path, {
          method: data ? 'POST' : 'GET',
          headers: {
            Origin: origin,
            'CF-Connecting-IP': '198.18.47.1',
            ...(data ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        env,
        {
          waitUntil(p) {
            pending.push(p);
          },
          passThroughOnException() {},
        },
      );
    try {
      const grant = await authorizeOnboarding(env, actor, {
        email: 'client.a@example.test',
        reason,
      });
      const packet = await (await request('/api/legal/documents')).json();
      const input = {
        name: 'Cliente ficticio',
        businessName: 'Negocio ficticio',
        email: 'client.a@example.test',
        password: 'Synthetic_Password_2026!',
        phone: '999222333',
        termsAccepted: true,
        legalVersion: packet.version,
        legalDigest: packet.digest,
        dpaAccepted: true,
        authorityConfirmed: true,
        turnstileToken: 'synthetic',
      };
      assert.equal(
        (await request('/api/register', { ...input, email: 'outsider@example.test' })).status,
        403,
      );
      assert.equal(challenges, 0);
      const registered = await request('/api/register', input);
      assert.equal(registered.status, 201);
      assert.equal((await registered.json()).requiresVerification, true);
      assert.equal(challenges, 1);
      assert.equal(mail.length, 1);
      assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM legal_acceptances').get().n, 1);
      assert.equal(env.PRODUCTION_PUBLIC_REGISTRATION, 'false');
      const link = new URL(mail[0].textContent.match(/https:\/\/\S+$/)[0]);
      assert.equal(link.origin, origin);
      assert.ok([200, 302, 303].includes((await request(link.pathname + link.search)).status));
      await revokeOnboarding(env, actor, grant.id, { version: 1, reason });
      assert.equal(await productionRegistrationEmailAdmitted(env, input.email), false);
      assert.equal(await productionEmailAdmitted(env, input.email), true);
      const login = await request('/api/auth/sign-in/email', {
        email: input.email,
        password: input.password,
      });
      assert.equal(login.status, 200);
      const cookie = login.headers
        .getSetCookie()
        .map((value) => value.split(';')[0])
        .join('; ');
      assert.equal((await request('/api/me', undefined, cookie)).status, 200);
      assert.equal(
        (
          await request('/api/auth/request-password-reset', {
            email: input.email,
            redirectTo: origin + '/restablecer',
          })
        ).status,
        200,
      );
      assert.equal(mail.length, 2);
      assert.equal(
        f.db.prepare('SELECT COUNT(*) AS n FROM user WHERE email=?').get(input.email).n,
        1,
      );
      assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
      const raceGrant = await authorizeOnboarding(env, actor, {
        email: 'client.b@example.test',
        reason,
      });
      const prior = {
        users: f.db.prepare('SELECT count(*) n FROM user').get().n,
        tenants: f.db.prepare('SELECT count(*) n FROM tenants').get().n,
        acceptances: f.db.prepare('SELECT count(*) n FROM legal_acceptances').get().n,
      };
      f.beforeTenantBatch(() =>
        f.db
          .prepare('UPDATE production_onboarding SET revoked_at=?,version=version+1 WHERE id=?')
          .run(new Date().toISOString(), raceGrant.id),
      );
      const raced = await request('/api/register', {
        ...input,
        email: 'client.b@example.test',
        businessName: 'Negocio de revocación concurrente',
      });
      assert.equal(raced.status, 500);
      assert.equal(
        f.db.prepare("SELECT count(*) n FROM user WHERE email='client.b@example.test'").get().n,
        0,
      );
      assert.equal(f.db.prepare('SELECT count(*) n FROM user').get().n, prior.users);
      assert.equal(f.db.prepare('SELECT count(*) n FROM tenants').get().n, prior.tenants);
      assert.equal(
        f.db.prepare('SELECT count(*) n FROM legal_acceptances').get().n,
        prior.acceptances,
      );
      assert.equal(
        mail.length,
        2,
        'Una revocación anterior al batch no envía activación ni cambia cuentas previas.',
      );
      assert.equal((await request('/api/me', undefined, cookie)).status, 200);
      assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
      env.PRODUCTION_PUBLIC_REGISTRATION = 'true';
      const publicEmail = 'public-shop@example.test';
      const registeredPublic = await request('/api/register', {
        ...input,
        email: publicEmail,
        businessName: 'Negocio público ficticio',
      });
      assert.equal(registeredPublic.status, 201, await registeredPublic.clone().text());
      assert.deepEqual(mail.at(-1).to, [{ email: publicEmail }]);
      const account = f.db
        .prepare('SELECT id,email_verified FROM user WHERE email=?')
        .get(publicEmail);
      assert.equal(account.email_verified, 0);
      assert.equal(
        f.db
          .prepare(
            'SELECT s.plan_id FROM subscriptions s JOIN memberships m ON m.tenant_id=s.tenant_id WHERE m.user_id=?',
          )
          .get(account.id).plan_id,
        'gratis',
      );
      assert.equal(
        f.db.prepare('SELECT count(*) n FROM production_onboarding WHERE email=?').get(publicEmail)
          .n,
        0,
      );
      const verificationUrl = new URL(mail.at(-1).textContent.match(/https:\/\/\S+$/)[0]);
      assert.equal(verificationUrl.origin, origin);
      assert.ok(
        [200, 302, 303].includes(
          (await request(verificationUrl.pathname + verificationUrl.search)).status,
        ),
      );
      assert.equal(
        f.db.prepare('SELECT email_verified FROM user WHERE id=?').get(account.id).email_verified,
        1,
      );
    } finally {
      await Promise.allSettled(pending);
      globalThis.fetch = originalFetch;
      f.db.close();
    }
  },
);
