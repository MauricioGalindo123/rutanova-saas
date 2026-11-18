import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { productionReady } from '../server/production-policy.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
if (process.argv.length > 2) throw Error('LOCAL_PRODUCTION_CHECK_TAKES_NO_ARGUMENTS');
const paths = [
  '.local-backups/production-private/worker-secrets.json',
  '.local-backups/production-private/operator.json',
];
try {
  for (const path of paths) {
    if (
      spawnSync('git', ['check-ignore', '--quiet', path], { cwd: root, windowsHide: true })
        .status !== 0
    )
      throw Error('PRODUCTION_PRIVATE_FILE_NOT_IGNORED');
  }
  const secrets = JSON.parse(readFileSync(join(root, paths[0]), 'utf8'));
  const operator = JSON.parse(readFileSync(join(root, paths[1]), 'utf8'));
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  const present = Object.fromEntries(
    [
      'BETTER_AUTH_SECRET',
      'TURNSTILE_SITE_KEY',
      'TURNSTILE_SECRET_KEY',
      'EMAIL_API_TOKEN',
      'EMAIL_FROM',
      'EMAIL_API_URL',
    ].map((key) => [key, typeof secrets[key] === 'string' && !!secrets[key].trim()]),
  );
  const legalComplete =
    !!operator.legalOperatorName?.trim() && !!operator.legalOperatorAddress?.trim();
  const env = {
    ...config.vars,
    ...secrets,
    LEGAL_OPERATOR_NAME: operator.legalOperatorName,
    LEGAL_OPERATOR_ADDRESS: operator.legalOperatorAddress,
    LEGAL_OPERATOR_RUC: operator.legalOperatorRuc,
    PRODUCTION_LEGAL_VERSION: operator.approvedLegalVersion,
  };
  console.log(
    JSON.stringify(
      {
        localOnly: true,
        filesIgnored: true,
        present,
        operatorIdentityComplete: legalComplete,
        providerMatchesSelected: operator.emailProvider === config.vars.EMAIL_PROVIDER,
        releaseMode: config.vars.PRODUCTION_RELEASE_MODE,
        runtimeWouldOpen: productionReady(env),
        checkedWithProviders: false,
        secretsUploaded: false,
        remoteChanges: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      ok: false,
      code:
        error.message === 'PRODUCTION_PRIVATE_FILE_NOT_IGNORED'
          ? error.message
          : 'PRODUCTION_PRIVATE_CONFIGURATION_REQUIRES_REVIEW',
      valuesPrinted: false,
    }),
  );
  process.exitCode = 1;
}
