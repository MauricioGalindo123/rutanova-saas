import {
  Miniflare,
  Log,
  LogLevel,
  convertV4MiniflareOptions,
  Response as LocalResponse,
} from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const preflight = spawnSync(
  process.execPath,
  ['--use-system-ca', 'scripts/resend-staging-check.mjs'],
  { cwd: root, encoding: 'utf8', windowsHide: true },
);
let safe = false;
try {
  const result = JSON.parse(preflight.stdout);
  safe =
    preflight.status === 0 &&
    result.ownerEmailConfigured &&
    result.restrictedStaging &&
    result.resendEndpoint &&
    result.testSender;
} catch {}
const live = process.argv.includes('--send-auth-test');
const dry = process.argv.includes('--dry-auth-test');
const report = {
  date: new Date().toISOString(),
  localOnly: true,
  providerSimulated: dry,
  realResendAttempts: 0,
  realResendAccepted: 0,
  recipientsRestrictedToOwner: true,
  checks: {},
  inboxDeliveryConfirmed: false,
  workerDeployed: false,
  remoteMigrations: false,
  paidServicesCreated: false,
  readyToDeploy: false,
};
let mf;
let step = 'preflight';
const ensure = (condition) => {
  if (!condition) throw Error('CONTROLLED_AUTH_CHECK_FAILED');
};
try {
  ensure(safe && live !== dry);
  const local = parseEnv(readFileSync(new URL('../.dev.vars.staging', import.meta.url), 'utf8'));
  const recipient = local.STAGING_ALLOWED_EMAIL.trim().toLowerCase();
  const origin = 'http://127.0.0.1:8793';
  const runId = randomUUID();
  const captured = [];
  const bindings = {
    ENVIRONMENT: 'development',
    APP_ORIGIN: origin,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(48).toString('hex'),
    STAGING_RESTRICTED: 'true',
    STAGING_ALLOWED_EMAIL: recipient,
    EMAIL_API_URL: local.EMAIL_API_URL,
    EMAIL_API_TOKEN: local.EMAIL_API_TOKEN,
    EMAIL_FROM: local.EMAIL_FROM,
    RETENTION_MODE: 'dry-run',
  };
  step = 'local-runtime';
  mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'rutanova-resend-auth-local-test',
      modules: true,
      scriptPath: fileURLToPath(new URL('../dist-worker-staging/index.js', import.meta.url)),
      compatibilityDate: '2026-10-28',
      compatibilityFlags: ['nodejs_compat'],
      host: '127.0.0.1',
      port: 0,
      cf: false,
      log: new Log(LogLevel.NONE),
      logRequests: false,
      d1Databases: { DB: '00000000-0000-0000-0000-000000000099' },
      r2Buckets: { FILES: 'rutanova-resend-auth-local-files' },
      bindings,
      outboundService: async (request) => {
        // Test-only transport observer. Forward real messages unchanged, keep links only in memory.
        if (request.url !== 'https://api.resend.com/emails' || request.method !== 'POST')
          return new LocalResponse('Outbound request denied by local test', { status: 403 });
        const text = await request.text();
        const message = JSON.parse(text);
        if (
          message.to !== recipient ||
          message.from !== bindings.EMAIL_FROM ||
          request.headers.get('Authorization') !== 'Bearer ' + bindings.EMAIL_API_TOKEN ||
          captured.length >= 2
        ) {
          report.recipientsRestrictedToOwner = false;
          return new LocalResponse('Recipient denied by local test', { status: 403 });
        }
        const link = String(message.text)
          .match(/https?:\/\/[^\s]+/g)
          ?.at(-1);
        if (!link || new URL(link).origin !== origin)
          return new LocalResponse('Unexpected link denied by local test', { status: 403 });
        if (dry) {
          captured.push({ link });
          return LocalResponse.json({ id: 'synthetic-provider-double' });
        }
        report.realResendAttempts++;
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: request.headers.get('Authorization'),
            'Content-Type': 'application/json',
            'Idempotency-Key': 'rutanova-auth-local-' + runId + '-' + captured.length,
          },
          body: text,
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
        report.lastProviderHttpStatus = response.status;
        if (response.ok) {
          report.realResendAccepted++;
          captured.push({ link });
        }
        // The backend receives only status; provider body cannot leak to test output.
        return LocalResponse.json({ accepted: response.ok }, { status: response.status });
      },
    }),
  );
  step = 'local-migrations';
  const db = await mf.getD1Database('DB');
  for (const name of readdirSync(new URL('../migrations', import.meta.url))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    const source = readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
    for (const sql of unstable_splitSqlQuery(source)) {
      // D1 already enforces foreign keys. Its exec API treats the redundant PRAGMA as no statement.
      if (/^PRAGMA foreign_keys\s*=\s*ON;?$/i.test(sql.trim())) continue;
      await db.prepare(sql).run();
    }
  }
  async function api(path, { method = 'GET', data, cookie } = {}) {
    const response = await mf.dispatchFetch(new URL(path, origin), {
      method,
      headers: {
        Origin: origin,
        'CF-Connecting-IP': '198.19.99.1',
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: data !== undefined ? JSON.stringify(data) : undefined,
      redirect: 'manual',
    });
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie') || ''];
    return {
      status: response.status,
      body,
      cookie: cookies
        .filter(Boolean)
        .map((value) => value.split(';')[0])
        .join('; '),
    };
  }
  const password = 'Local_Auth_' + randomBytes(18).toString('hex') + '!';
  const newPassword = 'Local_Reset_' + randomBytes(18).toString('hex') + '!';
  const registration = {
    name: 'Operador de ensayo local',
    email: recipient,
    password,
    businessName: 'RutaNova ensayo sintético local',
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
  );
  ensure(captured.length === 0);
  report.checks.thirdPartyRegistrationDenied = true;
  step = 'registration-and-verification-mail';
  const registered = await api('/api/register', { method: 'POST', data: registration });
  ensure(
    registered.status === 201 &&
      registered.body.requiresVerification === true &&
      registered.body.emailDelivered === true &&
      !registered.cookie,
  );
  ensure(captured.length === 1);
  report.checks.verificationMessageAccepted = true;
  step = 'login-before-activation';
  ensure(
    (await api('/api/auth/sign-in/email', { method: 'POST', data: { email: recipient, password } }))
      .status === 403,
  );
  ensure(captured.length === 1);
  report.checks.unverifiedLoginDenied = true;
  step = 'activation';
  const verification = new URL(captured[0].link);
  const activated = await api(verification.pathname + verification.search);
  ensure([200, 302, 303].includes(activated.status) && !activated.cookie);
  const login = await api('/api/auth/sign-in/email', {
    method: 'POST',
    data: { email: recipient, password },
  });
  ensure(login.status === 200 && login.cookie);
  ensure((await api('/api/me', { cookie: login.cookie })).status === 200);
  report.checks.realGeneratedActivationTokenAccepted = true;
  step = 'password-recovery-mail';
  ensure(
    (
      await api('/api/auth/request-password-reset', {
        method: 'POST',
        data: { email: recipient, redirectTo: origin + '/restablecer' },
      })
    ).status === 200,
  );
  ensure(captured.length === 2);
  report.checks.recoveryMessageAccepted = true;
  const resetUrl = new URL(captured[1].link);
  const callback = await api(resetUrl.pathname + resetUrl.search);
  ensure([302, 303].includes(callback.status));
  const token = resetUrl.searchParams.get('token') || resetUrl.pathname.split('/').at(-1);
  step = 'password-reset';
  ensure(
    (await api('/api/auth/reset-password', { method: 'POST', data: { token, newPassword } }))
      .status === 200,
  );
  report.checks.realGeneratedRecoveryTokenAccepted = true;
  ensure((await api('/api/me', { cookie: login.cookie })).status === 401);
  report.checks.previousSessionRevoked = true;
  ensure(
    (
      await api('/api/auth/reset-password', {
        method: 'POST',
        data: { token, newPassword: password },
      })
    ).status >= 400,
  );
  report.checks.reusedRecoveryTokenDenied = true;
  ensure(
    (await api('/api/auth/sign-in/email', { method: 'POST', data: { email: recipient, password } }))
      .status === 401,
  );
  ensure(
    (
      await api('/api/auth/sign-in/email', {
        method: 'POST',
        data: { email: recipient, password: newPassword },
      })
    ).status === 200,
  );
  report.checks.oldPasswordDeniedAndNewPasswordAccepted = true;
  ensure((await db.prepare('SELECT COUNT(*) AS n FROM dev_mail').first()).n === 0);
  report.checks.noDevelopmentMailboxFallback = true;
  report.authBackendFlowPassed = true;
} catch (error) {
  if (step === 'local-migrations') {
    let message = String(error?.message || 'Migration error');
    const privateValues = parseEnv(
      readFileSync(new URL('../.dev.vars.staging', import.meta.url), 'utf8'),
    );
    for (const name of ['EMAIL_API_TOKEN', 'TURNSTILE_SECRET_KEY', 'STAGING_ALLOWED_EMAIL'])
      if (privateValues[name]) message = message.replaceAll(privateValues[name], '[private]');
    report.migrationDiagnostic = message.slice(0, 240);
  }
  report.authBackendFlowPassed = false;
  report.failedAt = step;
  process.exitCode = 1;
} finally {
  if (mf) {
    try {
      await mf.dispose();
      report.localInstanceDisposed = true;
    } catch {
      report.localInstanceDisposed = false;
      process.exitCode = 1;
    }
  }
}
mkdirSync(new URL('../.local-backups', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../.local-backups/resend-auth-check-result.json', import.meta.url),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(JSON.stringify(report, null, 2));
