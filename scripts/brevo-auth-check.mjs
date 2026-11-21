import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { build } from 'esbuild';
import { sqliteD1 } from './helpers/sqlite-d1.mjs';
import { applyProductionMigrations } from './production-check.mjs';
import {
  BREVO_AUTHORIZED_TEST_EMAIL as recipient,
  BREVO_EMAIL_API_URL,
  readBrevoProductionConfiguration,
} from './brevo-production-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const ensure = (condition, code) => {
  if (!condition) throw Error(code);
};

export async function runBrevoAuthTest({ live = false } = {}) {
  const report = {
    checkedAt: new Date().toISOString(),
    runtime: 'actual backend with isolated in-memory SQLite',
    localDatabaseOnly: true,
    providerSimulated: !live,
    realEmailAttempts: 0,
    realEmailsAccepted: 0,
    recipientRestricted: true,
    inboxDeliveryConfirmed: false,
    cloudflareChanged: false,
    remoteAccountsCreated: 0,
    productionGateChanged: false,
    checks: {},
  };
  let step = 'preflight',
    db;
  const pending = [],
    captured = [],
    messageIds = [];
  const originalFetch = globalThis.fetch;
  try {
    let local = {
      token: 'synthetic-brevo-rest-token-never-a-real-key',
      from: recipient,
      endpoint: BREVO_EMAIL_API_URL,
    };
    if (live) {
      local = readBrevoProductionConfiguration();
      const preflight = JSON.parse(
        readFileSync(join(root, '.local-backups/production-private/BREVO_PREFLIGHT.json'), 'utf8'),
      );
      ensure(
        preflight.readyForControlledSend === true &&
          Date.now() - Date.parse(preflight.checkedAt) < 20 * 60 * 1000,
        'BREVO_FRESH_PREFLIGHT_REQUIRED',
      );
    }
    mkdirSync(join(root, '.test-state'), { recursive: true });
    const directory = mkdtempSync(join(root, '.test-state', 'brevo-auth-'));
    const outfile = join(directory, 'backend.mjs');
    await build({
      entryPoints: [join(root, 'server/index.ts')],
      outfile,
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const worker = (await import(pathToFileURL(outfile).href)).default;
    db = new DatabaseSync(':memory:');
    applyProductionMigrations(db);
    const origin = 'http://127.0.0.1:8796';
    const env = {
      ENVIRONMENT: 'development',
      APP_ORIGIN: origin,
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
      STAGING_RESTRICTED: 'true',
      STAGING_ALLOWED_EMAIL: recipient,
      EMAIL_PROVIDER: 'brevo',
      EMAIL_API_URL: local.endpoint,
      EMAIL_API_TOKEN: local.token,
      EMAIL_FROM: local.from,
      RETENTION_MODE: 'dry-run',
      DB: sqliteD1(db),
    };
    let attempts = 0;
    globalThis.fetch = async (url, options = {}) => {
      ensure(
        String(url) === BREVO_EMAIL_API_URL && options.method === 'POST',
        'BREVO_OUTBOUND_ENDPOINT_DENIED',
      );
      const headers = new Headers(options.headers),
        message = JSON.parse(String(options.body));
      ensure(
        headers.get('api-key') === local.token && !headers.has('Authorization'),
        'BREVO_AUTH_HEADER_DENIED',
      );
      ensure(options.redirect === 'manual', 'BREVO_REDIRECT_POLICY_REQUIRED');
      ensure(
        message.sender?.email === local.from && message.replyTo?.email === recipient,
        'BREVO_SENDER_DENIED',
      );
      ensure(
        Array.isArray(message.to) &&
          message.to.length === 1 &&
          message.to[0].email === recipient &&
          !message.cc &&
          !message.bcc &&
          !message.messageVersions,
        'BREVO_RECIPIENT_DENIED',
      );
      ensure(
        ['Verifica tu correo de RutaNova', 'Restablece tu contraseña de RutaNova'].includes(
          message.subject,
        ),
        'BREVO_SUBJECT_DENIED',
      );
      ensure(attempts < 2, 'BREVO_CONTROLLED_SEND_LIMIT');
      attempts++;
      const link = String(message.textContent)
        .match(/https?:\/\/[^\s]+/g)
        ?.at(-1);
      ensure(link && new URL(link).origin === origin, 'BREVO_LOCAL_LINK_REQUIRED');
      if (!live) {
        captured.push({ link, subject: message.subject });
        return Response.json({ messageId: 'synthetic-provider-response' }, { status: 201 });
      }
      report.realEmailAttempts++;
      const response = await originalFetch(BREVO_EMAIL_API_URL, {
        method: 'POST',
        headers: {
          'api-key': local.token,
          'Content-Type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(message),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      report.lastProviderHttpStatus = response.status;
      const data = await response.json().catch(() => null);
      if (response.ok) {
        report.realEmailsAccepted++;
        captured.push({ link, subject: message.subject });
        if (typeof data?.messageId === 'string') messageIds.push(data.messageId);
      } else {
        report.providerErrorCode = /^[a-z_]{1,50}$/i.test(data?.code || '')
          ? data.code
          : 'not_exposed';
        report.safeProviderError = 'Provider rejected delivery; raw response withheld';
      }
      return Response.json({ accepted: response.ok }, { status: response.status });
    };
    const context = {
      waitUntil(value) {
        pending.push(value);
      },
      passThroughOnException() {},
    };
    async function api(path, { method = 'GET', data, cookie } = {}) {
      const response = await worker.fetch(
        new Request(new URL(path, origin), {
          method,
          headers: {
            Origin: origin,
            'CF-Connecting-IP': '198.19.99.1',
            ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {}),
          },
          body: data !== undefined ? JSON.stringify(data) : undefined,
        }),
        env,
        context,
      );
      const body = await response.json().catch(() => null);
      return {
        status: response.status,
        body,
        headers: response.headers,
        cookie: response.headers
          .getSetCookie()
          .map((value) => value.split(';')[0])
          .join('; '),
      };
    }
    const password = 'Synthetic_Auth_' + randomBytes(18).toString('hex') + '!',
      nextPassword = 'Synthetic_Reset_' + randomBytes(18).toString('hex') + '!';
    const registration = {
      name: 'Responsable ficticio de ensayo',
      email: recipient,
      password,
      businessName: 'Ensayo local aislado de correo RutaNova',
      phone: '999111222',
      termsAccepted: true,
    };
    step = 'third-party-denied';
    ensure(
      (
        await api('/api/register', {
          method: 'POST',
          data: { ...registration, email: 'outsider@example.test' },
        })
      ).status === 403,
      'BREVO_THIRD_PARTY_NOT_BLOCKED',
    );
    ensure(captured.length === 0, 'BREVO_UNEXPECTED_MAIL');
    report.checks.thirdPartyDenied = true;
    step = 'registration-and-verification-mail';
    const registered = await api('/api/register', { method: 'POST', data: registration });
    ensure(
      registered.status === 201 &&
        registered.body?.requiresVerification === true &&
        !registered.cookie,
      'BREVO_REGISTRATION_FAILED',
    );
    ensure(!Object.hasOwn(registered.body, 'emailDelivered'), 'BREVO_ENUMERATION_FIELD_EXPOSED');
    ensure(captured.length === 1, 'BREVO_VERIFICATION_MAIL_NOT_ACCEPTED');
    report.checks.registrationAndVerificationMail = true;
    step = 'duplicate-registration';
    const repeated = await api('/api/register', { method: 'POST', data: registration });
    ensure(
      repeated.status === 201 &&
        JSON.stringify(repeated.body) === JSON.stringify(registered.body) &&
        captured.length === 1,
      'BREVO_DUPLICATE_REGISTRATION_CHANGED',
    );
    ensure(
      db.prepare('SELECT count(*) AS n FROM user').get().n === 1 &&
        db.prepare('SELECT count(*) AS n FROM tenants').get().n === 1,
      'BREVO_DUPLICATE_RECORDS',
    );
    report.checks.duplicateRegistrationIdempotent = true;
    step = 'unverified-login-denied';
    const unverified = await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: recipient, password },
    });
    ensure(
      unverified.status === 401 && !unverified.cookie && captured.length === 1,
      'BREVO_UNVERIFIED_LOGIN_ALLOWED',
    );
    report.checks.unverifiedLoginDenied = true;
    step = 'verify-real-generated-token';
    const verified = await api(captured[0].link);
    ensure(
      [200, 302, 303].includes(verified.status) && !verified.cookie,
      'BREVO_ACTIVATION_FAILED',
    );
    ensure(
      db.prepare('SELECT email_verified FROM user WHERE email=?').get(recipient).email_verified ===
        1,
      'BREVO_EMAIL_NOT_VERIFIED',
    );
    const login = await api('/api/auth/sign-in/email', {
      method: 'POST',
      data: { email: recipient, password },
    });
    ensure(login.status === 200 && !!login.cookie, 'BREVO_LOGIN_FAILED');
    ensure((await api('/api/me', { cookie: login.cookie })).status === 200, 'BREVO_SESSION_FAILED');
    report.checks.activationAndLogin = true;
    step = 'recovery-mail';
    const recovery = await api('/api/auth/request-password-reset', {
      method: 'POST',
      data: { email: recipient, redirectTo: origin + '/restablecer' },
    });
    ensure(recovery.status === 200 && captured.length === 2, 'BREVO_RECOVERY_MAIL_NOT_ACCEPTED');
    report.checks.recoveryMail = true;
    step = 'reset-real-generated-token';
    const callback = await api(captured[1].link);
    ensure([302, 303].includes(callback.status), 'BREVO_RESET_CALLBACK_FAILED');
    const destination = new URL(callback.headers.get('location'), origin),
      token = destination.searchParams.get('token');
    ensure(!!token, 'BREVO_RESET_TOKEN_MISSING');
    ensure(
      (
        await api('/api/auth/reset-password', {
          method: 'POST',
          data: { token, newPassword: nextPassword },
        })
      ).status === 200,
      'BREVO_RESET_FAILED',
    );
    ensure(
      (await api('/api/me', { cookie: login.cookie })).status === 401,
      'BREVO_OLD_SESSION_NOT_REVOKED',
    );
    ensure(
      (
        await api('/api/auth/reset-password', {
          method: 'POST',
          data: { token, newPassword: password },
        })
      ).status >= 400,
      'BREVO_RESET_TOKEN_REUSED',
    );
    ensure(
      (
        await api('/api/auth/sign-in/email', {
          method: 'POST',
          data: { email: recipient, password },
        })
      ).status === 401,
      'BREVO_OLD_PASSWORD_ACCEPTED',
    );
    ensure(
      (
        await api('/api/auth/sign-in/email', {
          method: 'POST',
          data: { email: recipient, password: nextPassword },
        })
      ).status === 200,
      'BREVO_NEW_PASSWORD_REJECTED',
    );
    report.checks.resetSingleUseAndSessionRevocation = true;
    for (const table of [
      'dev_mail',
      'agencies',
      'production_pilots',
      'manual_plan_requests',
      'manual_subscription_periods',
    ])
      ensure(
        db.prepare(`SELECT count(*) AS n FROM "${table}"`).get().n === 0,
        'BREVO_UNEXPECTED_LOCAL_DATA',
      );
    ensure(
      db.prepare('PRAGMA foreign_key_check').all().length === 0,
      'BREVO_LOCAL_FOREIGN_KEY_FAILURE',
    );
    report.checks.noFallbackAndNoPayments = true;
    ensure(attempts === 2, 'BREVO_UNEXPECTED_ATTEMPTS');
    report.authBackendFlowPassed = true;
    if (live)
      writeFileSync(
        join(root, '.local-backups/production-private/BREVO_TEST_MESSAGE_IDS.json'),
        JSON.stringify({ messageIds, containsLinks: false, containsApiKey: false }, null, 2),
      );
  } catch (error) {
    report.authBackendFlowPassed = false;
    report.failedAt = step;
    report.failureCode = /^BREVO_[A-Z_]+$/.test(error.message || '')
      ? error.message
      : 'BREVO_CONTROLLED_AUTH_TEST_FAILED';
  } finally {
    await Promise.allSettled(pending);
    globalThis.fetch = originalFetch;
    captured.length = 0;
    if (db) db.close();
    report.localDatabaseDisposed = true;
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['--dry-auth-test', '--send-auth-test'].includes(args[0]))
    throw Error('BREVO_EXPLICIT_TEST_MODE_REQUIRED');
  const previousPath = join(root, '.local-backups/production-private/BREVO_AUTH_TEST.json');
  if (
    args[0] === '--send-auth-test' &&
    existsSync(previousPath) &&
    JSON.parse(readFileSync(previousPath, 'utf8')).realEmailAttempts > 0
  ) {
    console.error(
      JSON.stringify({
        code: 'BREVO_REAL_TEST_ALREADY_EXECUTED',
        newSendAuthorizationRequired: true,
        emailsSent: 0,
      }),
    );
    process.exit(1);
  }
  const live = args[0] === '--send-auth-test',
    report = await runBrevoAuthTest({ live });
  const reportPath = live
    ? '.local-backups/production-private/BREVO_AUTH_TEST.json'
    : 'test-results/brevo-auth-dry.json';
  mkdirSync(join(root, 'test-results'), { recursive: true });
  writeFileSync(join(root, reportPath), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!report.authBackendFlowPassed) process.exitCode = 1;
}
