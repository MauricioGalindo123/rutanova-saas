import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { betaEmails } from '../server/production-policy.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export function inspectAuthCredential(secret, comparisonSecrets = []) {
  const present = typeof secret === 'string' && !!secret;
  const sufficientlyStrong =
    present &&
    secret.length >= 64 &&
    secret.length <= 512 &&
    /^[A-Za-z0-9_+\/=.-]+$/.test(secret) &&
    new Set(secret).size >= 16 &&
    !/synthetic|placeholder|reemplazar|example|change.?me/i.test(secret);
  const reused = present && comparisonSecrets.filter(Boolean).includes(secret);
  return {
    present,
    sufficientlyStrong,
    comparedEnvironmentCount: comparisonSecrets.filter(Boolean).length,
    reused,
    readyForIndependentUpload: sufficientlyStrong && !reused,
  };
}
export function inspectTurnstileKeys(secrets) {
  return Object.fromEntries(
    ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'].map((name) => {
      const value = secrets[name];
      const present = typeof value === 'string' && !!value;
      const officialTestKey = present && /^[123]x0+(?:AA|AB|BB|FF)$/i.test(value);
      return [
        name,
        {
          present,
          formatValid:
            present &&
            /^[A-Za-z0-9_-]{20,200}$/.test(value) &&
            !officialTestKey &&
            !/synthetic|placeholder|reemplazar/i.test(value),
          officialTestKey,
        },
      ];
    }),
  );
}
export function prepareProductionAccess() {
  const dir = join(root, '.local-backups/production-private');
  for (const name of ['worker-secrets.json', 'operator.json']) {
    const path = '.local-backups/production-private/' + name;
    if (
      spawnSync('git', ['check-ignore', '--quiet', path], { cwd: root, windowsHide: true })
        .status !== 0 ||
      spawnSync('git', ['ls-files', '--error-unmatch', path], {
        cwd: root,
        windowsHide: true,
        stdio: 'ignore',
      }).status !== 1
    )
      throw Error('ACCESS_PRIVATE_FILE_NOT_IGNORED');
  }
  const secrets = JSON.parse(readFileSync(join(dir, 'worker-secrets.json'), 'utf8'));
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  if (
    config.name !== 'rutanova-app' ||
    config.account_id !== '43eac60afc061c365125e19982232791' ||
    config.vars.PRODUCTION_RELEASE_MODE !== 'locked'
  )
    throw Error('ACCESS_LOCAL_TARGET_MISMATCH');
  const comparisons = ['.dev.vars', '.dev.vars.staging', '.dev.vars.demo']
    .filter((path) => existsSync(join(root, path)))
    .map((path) => parseEnv(readFileSync(join(root, path), 'utf8')).BETTER_AUTH_SECRET)
    .filter(Boolean);
  const auth = inspectAuthCredential(secrets.BETTER_AUTH_SECRET, comparisons);
  const turnstile = inspectTurnstileKeys(secrets);
  const emails = betaEmails(secrets);
  const ownerOnly = emails.length === 1 && emails[0] === 'rutanovasaas@gmail.com';
  const remote = JSON.parse(readFileSync(join(dir, 'ACCESS_PREPARATION_REMOTE_READ.json'), 'utf8'));
  const account = config.account_id,
    worker = config.name,
    hostname = 'rutanova-app.rutanova-saas.workers.dev';
  if (
    remote.account !== account ||
    remote.worker !== worker ||
    remote.mode !== 'locked' ||
    remote.health !== 'closed'
  )
    throw Error('ACCESS_REMOTE_READ_REQUIRED');
  const widgetProposal = {
    preparedAt: new Date().toISOString(),
    account,
    operation:
      'Create exactly one production-exclusive Turnstile widget and save its returned keys locally only',
    endpoint: '/accounts/' + account + '/challenges/widgets',
    method: 'POST',
    body: {
      name: 'RutaNova comercial',
      domains: [hostname],
      mode: 'managed',
      clearance_level: 'no_clearance',
      bot_fight_mode: false,
      region: 'world',
    },
    expectedRegion: 'world',
    expectedExistingWidgets: remote.turnstileTotalCount,
    existingMatchingWidgets: remote.matchingWidgetCount,
    inventoryReadable: remote.turnstileInventoryReadable,
    freeLimit: 20,
    freePlanSource: 'https://developers.cloudflare.com/turnstile/plans/',
    requiresFreshInventoryBeforeWrite: true,
    noDuplicateIfExists: true,
    doNotModifyExistingWidget: true,
    localSecretDestination: '.local-backups/production-private/worker-secrets.json',
    secretNames: ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'],
    workerSecretUploadIncluded: false,
    deploymentIncluded: false,
    trafficChangeIncluded: false,
    serviceUpgradeIncluded: false,
    objectiveCostUsd: 0,
    ownerAuthorizationRequired: true,
    executed: false,
  };
  writeFileSync(
    join(dir, 'TURNSTILE_CREATE_PROPOSAL.json'),
    JSON.stringify(widgetProposal, null, 2) + '\n',
  );
  const payload = { BETTER_AUTH_SECRET: secrets.BETTER_AUTH_SECRET };
  const authProposal = {
    preparedAt: new Date().toISOString(),
    account,
    worker,
    operation: 'Create exactly one undeployed version with only BETTER_AUTH_SECRET',
    expectedActiveVersion: remote.activeVersion,
    expectedLatestVersion: remote.latestCandidate,
    modeRemains: 'locked',
    activeTrafficPercentage: 100,
    secretNames: ['BETTER_AUTH_SECRET'],
    payloadSha256: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
    independence: auth,
    preserveBrevoSecrets: true,
    includesTurnstile: false,
    includesAllowlist: false,
    includesCode: false,
    includesDeployment: false,
    includesDatabase: false,
    objectiveCostUsd: 0,
    ownerAuthorizationRequired: true,
    executed: false,
  };
  writeFileSync(
    join(dir, 'AUTH_SECRET_UPLOAD_PROPOSAL.json'),
    JSON.stringify(authProposal, null, 2) + '\n',
  );
  const report = {
    preparedAt: new Date().toISOString(),
    localOnly: true,
    account,
    worker,
    mode: 'locked',
    auth,
    turnstile,
    authorizedEmailCount: emails.length,
    authorizedOwnerOnly: ownerOnly,
    turnstileProviderValidated: false,
    requiresManualRealChallenge: true,
    legalApproved: false,
    remoteChanges: false,
    secretValuesPrinted: false,
  };
  writeFileSync(join(dir, 'ACCESS_LOCAL_PREPARATION.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw Error('ACCESS_PREPARATION_ONLY');
    console.log(JSON.stringify(prepareProductionAccess(), null, 2));
  } catch (error) {
    console.error(
      JSON.stringify({
        prepared: false,
        code: /^ACCESS_[A-Z_]+$/.test(error.message || '')
          ? error.message
          : 'ACCESS_PRIVATE_CONFIGURATION_REQUIRES_REVIEW',
        valuesPrinted: false,
        remoteChanges: false,
      }),
    );
    process.exitCode = 1;
  }
}
