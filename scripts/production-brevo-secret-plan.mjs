import { readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readBrevoProductionConfiguration } from './brevo-production-check.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const account = '43eac60afc061c365125e19982232791',
  worker = 'rutanova-app',
  uuid = '4fac7878-7ac7-4d63-bda7-37118f4188de',
  baseVersion = '90ffe469-8447-4ce7-8443-bb4e37d1207d';
if (process.argv.length !== 2) throw Error('BREVO_PREPARATION_ONLY_NO_UPLOAD_OPTION');
const check = (condition, code) => {
  if (!condition) throw Error(code);
};
try {
  const local = readBrevoProductionConfiguration();
  const payload = {
    EMAIL_API_URL: local.endpoint,
    EMAIL_API_TOKEN: local.token,
    EMAIL_FROM: local.from,
  };
  const payloadSha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const validated = JSON.parse(
    readFileSync(join(root, '.local-backups/production-private/BREVO_VALIDATED.json'), 'utf8'),
  );
  check(
    validated.configurationSha256 === payloadSha256 &&
      validated.apiKeyValidatedByTransactionalRequests &&
      validated.inboxDeliveryConfirmed,
    'BREVO_VALIDATED_CONFIGURATION_REQUIRED',
  );
  const environment = {
    ...process.env,
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    NODE_USE_SYSTEM_CA: '1',
    CLOUDFLARE_ACCOUNT_ID: account,
  };
  for (const key of Object.keys(environment))
    if (/TOKEN|API_KEY|WRANGLER_CI_OVERRIDE/.test(key)) delete environment[key];
  const auth = await new Promise((done) =>
    execFile(
      process.execPath,
      [
        '--use-system-ca',
        'node_modules/wrangler/bin/wrangler.js',
        'auth',
        'token',
        '--json',
        '--profile',
        'rutanova',
        '--config',
        'wrangler.production.json',
      ],
      { cwd: root, env: environment, encoding: 'utf8', windowsHide: true, timeout: 60000 },
      (error, stdout) => done({ error, stdout }),
    ),
  );
  check(!auth.error, 'BREVO_NAMED_PROFILE_AUTH_REQUIRED');
  const credentials = JSON.parse(auth.stdout),
    token =
      credentials.token ||
      credentials.apiToken ||
      credentials.oauthToken ||
      credentials.accessToken ||
      credentials.oauth_token;
  check(!!token, 'BREVO_NAMED_PROFILE_AUTH_REQUIRED');
  const get = async (path) => {
    const response = await fetch(
      'https://api.cloudflare.com/client/v4/accounts/' + account + '/' + path,
      {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
      },
    );
    const data = await response.json();
    check(response.ok && data.success === true, 'BREVO_TARGET_READ_FAILED');
    return data.result;
  };
  const [subdomain, settings, deployments, versions] = await Promise.all([
    get('workers/subdomain'),
    get('workers/scripts/' + worker + '/settings'),
    get('workers/scripts/' + worker + '/deployments'),
    get('workers/scripts/' + worker + '/versions?per_page=10'),
  ]);
  check(subdomain.subdomain === 'rutanova-saas', 'BREVO_EXCLUSIVE_ACCOUNT_MISMATCH');
  const active = (deployments.deployments || deployments)[0]?.versions,
    latest = versions.items?.[0]?.id;
  check(
    active?.length === 1 &&
      active[0].version_id === baseVersion &&
      active[0].percentage === 100 &&
      latest === baseVersion,
    'BREVO_WORKER_VERSION_CHANGED_REVIEW_REQUIRED',
  );
  const bindings = settings.bindings || [],
    secrets = bindings.filter((binding) => binding.type === 'secret_text');
  check(
    bindings.find((binding) => binding.name === 'DB')?.id === uuid,
    'BREVO_WORKER_DATABASE_MISMATCH',
  );
  check(
    bindings.find((binding) => binding.name === 'PRODUCTION_RELEASE_MODE')?.text === 'locked',
    'BREVO_WORKER_MUST_REMAIN_LOCKED',
  );
  check(
    bindings.find((binding) => binding.name === 'EMAIL_PROVIDER')?.text === 'brevo',
    'BREVO_WORKER_PROVIDER_MISMATCH',
  );
  check(secrets.length === 0, 'BREVO_EXISTING_SECRETS_REQUIRE_REVIEW');
  const health = await fetch('https://rutanova-app.rutanova-saas.workers.dev/api/health', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  check(
    health.status === 200 && (await health.json()).status === 'closed',
    'BREVO_PUBLIC_GATE_NOT_CLOSED',
  );
  const plan = {
    preparedAt: new Date().toISOString(),
    account,
    worker,
    origin: 'https://rutanova-app.rutanova-saas.workers.dev',
    uuid,
    expectedActiveVersion: baseVersion,
    expectedLatestVersion: latest,
    secretNames: Object.keys(payload),
    secretCount: 3,
    payloadSha256,
    operation: 'Create one undeployed version with exactly three encrypted email secrets',
    secretTransport:
      'Select these three fields from private JSON in memory; pass JSON via process stdin, never command arguments',
    cli: [
      'node',
      '--use-system-ca',
      'node_modules/wrangler/bin/wrangler.js',
      'versions',
      'secret',
      'bulk',
      '--name',
      worker,
      '--config',
      'wrangler.production.json',
    ],
    preserveAllOtherBindings: true,
    activeTrafficChanged: false,
    deploy: false,
    applicationCodeChanged: false,
    modeRemains: 'locked',
    turnstileChanged: false,
    authSecretChanged: false,
    paidServices: false,
    databaseChanged: false,
    requiresOwnerAuthorization: true,
    remoteWritesExecuted: false,
  };
  writeFileSync(
    join(root, '.local-backups/production-private/BREVO_SECRET_UPLOAD_PLAN.json'),
    JSON.stringify(plan, null, 2) + '\n',
  );
  console.log(
    JSON.stringify(
      {
        prepared: true,
        account,
        worker,
        uuid,
        activeVersion: baseVersion,
        latestVersion: latest,
        secretNames: plan.secretNames,
        operation: plan.operation,
        secretValuesPrinted: false,
        ownerInboxConfirmed: true,
        workerLocked: true,
        remoteWrites: 0,
        requiresOwnerAuthorization: true,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      prepared: false,
      code: /^BREVO_[A-Z_]+$/.test(error.message || '')
        ? error.message
        : 'BREVO_SECRET_PREPARATION_REQUIRES_REVIEW',
      valuesPrinted: false,
      remoteWrites: 0,
    }),
  );
  process.exitCode = 1;
}
