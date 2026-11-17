import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { demoPreparationReport } from './demo-check.mjs';

export function inspectDemoReleaseConfig(config) {
  const errors = [];
  if (
    config.name !== 'rutanova-demo' ||
    config.main !== 'server/demo-entry.ts' ||
    config.account_id !== '43eac60afc061c365125e19982232791'
  )
    errors.push('DEMO_RELEASE_DESTINATION');
  if (
    config.workers_dev !== true ||
    config.preview_urls !== false ||
    config.routes?.length ||
    config.route ||
    config.r2_buckets?.length ||
    config.services?.length ||
    config.kv_namespaces?.length ||
    config.durable_objects ||
    config.triggers?.crons?.length
  )
    errors.push('DEMO_RELEASE_ISOLATION');
  if (
    config.assets?.binding !== 'ASSETS' ||
    config.assets?.directory !== './dist-demo' ||
    config.assets?.run_worker_first !== true ||
    config.assets?.not_found_handling !== 'none'
  )
    errors.push('DEMO_RELEASE_ASSET_GATE');
  const db = config.d1_databases;
  if (
    db?.length !== 1 ||
    db[0].binding !== 'DEMO_DB' ||
    db[0].database_name !== 'rutanova-demo-db' ||
    db[0].database_id !== '905feac0-3da0-449a-a5f1-0a761634f864' ||
    db[0].migrations_dir !== 'migrations-demo'
  )
    errors.push('DEMO_RELEASE_DATABASE');
  const vars = config.vars || {};
  if (
    vars.ENVIRONMENT !== 'production' ||
    vars.DEMO_ENABLED !== 'true' ||
    vars.DEMO_ORIGIN !== 'https://rutanova-demo.rutanova-saas.workers.dev' ||
    Object.keys(vars).some((key) => !['ENVIRONMENT', 'DEMO_ENABLED', 'DEMO_ORIGIN'].includes(key))
  )
    errors.push('DEMO_RELEASE_PUBLIC_VARS');
  if (config.observability?.enabled !== false) errors.push('DEMO_RELEASE_LOGGING');
  return { safe: errors.length === 0, errors };
}
export async function demoReleaseReport() {
  const config = JSON.parse(
    await readFile(new URL('../wrangler.demo.release.json', import.meta.url), 'utf8'),
  );
  const release = inspectDemoReleaseConfig(config),
    preparation = await demoPreparationReport();
  return {
    localOnly: true,
    releaseConfigurationSafe: release.safe,
    errors: release.errors,
    preparationConfigurationSafe: preparation.configurationSafe,
    build: preparation.build,
    worker: config.name,
    accountId: config.account_id,
    databaseId: config.d1_databases?.[0]?.database_id,
    origin: config.vars?.DEMO_ORIGIN,
    remoteState: 'not_checked_by_this_local_command',
    remoteChanges: false,
    doesNotDeploy: true,
    requiresSpecificDeploymentAuthorization: true,
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const report = await demoReleaseReport();
  console.log(JSON.stringify(report, null, 2));
  if (
    !report.releaseConfigurationSafe ||
    !report.preparationConfigurationSafe ||
    !report.build.safe
  )
    process.exitCode = 1;
}
