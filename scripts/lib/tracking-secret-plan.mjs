import { inspectStagingConfig, STAGING_WORKER } from './staging.mjs';
export function prepareTrackingSecret(config, privateVars, gitState, environment = {}) {
  if (
    inspectStagingConfig(config, environment).unsafe.length ||
    config.d1_databases?.[0]?.database_id !== '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1'
  )
    throw Error('TRACKING_SECRET_TARGET_REJECTED');
  if (!gitState.ignored || !gitState.untracked) throw Error('TRACKING_SECRET_PRIVATE_FILE_UNSAFE');
  const key = privateVars.TRACKING_PERU_API_KEY?.trim();
  if (!key || key.length < 20) throw Error('TRACKING_SECRET_MISSING');
  if (
    config.vars.LOGISTICS_CATALOG_CACHE_APPROVED !== 'false' ||
    privateVars.LOGISTICS_CATALOG_CACHE_APPROVED === 'true' ||
    config.vars.LOGISTICS_LICENSE_REFERENCE?.trim() ||
    privateVars.LOGISTICS_LICENSE_REFERENCE?.trim()
  )
    throw Error('TRACKING_SECRET_SYNC_MUST_REMAIN_DISABLED');
  if (
    Object.entries(privateVars).some(
      ([name, value]) => name.startsWith('VITE_') && value.includes(key),
    )
  )
    throw Error('TRACKING_SECRET_PUBLIC_ALIAS_REJECTED');
  return {
    worker: STAGING_WORKER,
    account: config.account_id,
    secretName: 'TRACKING_PERU_API_KEY',
    localKeyPresent: true,
    requiresUserAuthorization: true,
    operation: 'Create an undeployed version with one additional encrypted secret',
    command: [
      'node',
      '--use-system-ca',
      'node_modules/wrangler/bin/wrangler.js',
      'versions',
      'secret',
      'put',
      'TRACKING_PERU_API_KEY',
      '--config',
      'wrangler.staging.json',
      '--name',
      STAGING_WORKER,
    ],
    secretTransport: 'Hidden interactive prompt or process stdin; never command arguments or logs',
    deploy: false,
    sync: false,
    databaseChanges: false,
    otherSecretsChanged: false,
    remoteOperationExecuted: false,
  };
}
