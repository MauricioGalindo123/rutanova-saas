import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const account = '55dfd9d16af8272ce9a973331b648c83';
const name = 'rutanova-staging-db',
  uuid = '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1';
const applying = process.argv.includes('--apply');
const verifying = process.argv.includes('--verify');
if (!applying && !verifying) {
  console.log('Preparado: requiere --apply explícito; sin llamadas remotas.');
  process.exit(0);
}
const config = JSON.parse(readFileSync('wrangler.staging.json', 'utf8'));
if (
  config.account_id !== account ||
  config.d1_databases?.length !== 1 ||
  config.d1_databases[0].database_name !== name ||
  config.d1_databases[0].database_id !== uuid
)
  throw Error('STAGING_DESTINATION_MISMATCH');
const env = {
  ...process.env,
  CLOUDFLARE_ACCOUNT_ID: account,
  WRANGLER_SEND_METRICS: 'false',
  CI: 'true',
  NODE_USE_SYSTEM_CA: '1',
};
const cli = 'node_modules/wrangler/bin/wrangler.js';
function run(args) {
  const r = spawnSync(
    process.execPath,
    ['--use-system-ca', cli, ...args, '--config', 'wrangler.staging.json'],
    { encoding: 'utf8', env, timeout: 180000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
  );
  if (r.status !== 0) throw Error('WRANGLER_OPERATION_FAILED: ' + args.slice(0, 3).join(' '));
  return r.stdout;
}
const rows = JSON.parse(run(['d1', 'list', '--json']));
if (!rows.some((row) => row.uuid === uuid && row.name === name))
  throw Error('STAGING_INVENTORY_MISMATCH');
const query = (sql) =>
  JSON.parse(run(['d1', 'execute', name, '--remote', '--json', '--command', sql])).flatMap(
    (x) => x.results || [],
  );
const tables = query(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations';",
);
if (applying && tables.length) throw Error('STAGING_NOT_EMPTY_REQUIRES_REVIEW');
const files = readdirSync('migrations')
  .filter((n) => /^000[1-8]_.+[.]sql$/.test(n))
  .sort();
if (
  files.length !== 8 ||
  readdirSync('migrations').filter((n) => /^\d+_.+[.]sql$/.test(n)).length !== 8
)
  throw Error('NEW_MIGRATION_REQUIRES_EXPLICIT_REVIEW');
const manifest = files.map((file) => ({
  file,
  sha256: createHash('sha256')
    .update(readFileSync('migrations/' + file))
    .digest('hex'),
}));
const report = {
  date: new Date().toISOString(),
  account,
  database: { name, uuid },
  preflightEmpty: true,
  manifest,
  applied: false,
  unrelatedDatabaseQueried: false,
};
mkdirSync('.local-backups/staging-account-20261105', { recursive: true });
if (applying) {
  writeFileSync(
    '.local-backups/staging-account-20261105/migration-preflight.json',
    JSON.stringify(report, null, 2),
  );
  const log = run(['d1', 'migrations', 'apply', name, '--remote']);
  writeFileSync('.local-backups/staging-account-20261105/migration-output.txt', log);
  report.applied = true;
  writeFileSync(
    '.local-backups/staging-account-20261105/migration-result.json',
    JSON.stringify({ ...report, verificationComplete: false }, null, 2),
  );
} else {
  report.verificationOnly = true;
  report.preflightEmpty = undefined;
}
report.counts = query(
  'SELECT (SELECT COUNT(*) FROM d1_migrations) AS migrations,(SELECT COUNT(*) FROM user) AS users,(SELECT COUNT(*) FROM tenants) AS tenants,(SELECT COUNT(*) FROM shipments) AS shipments,(SELECT COUNT(*) FROM agencies WHERE is_demo=1) AS demo_agencies,(SELECT COUNT(*) FROM agencies WHERE is_demo=0) AS real_agencies;',
)[0];
report.applied = report.counts.migrations === 8;
report.integrity = query('PRAGMA quick_check;');
report.integrityMethod = 'D1 supported PRAGMA quick_check';
report.verificationComplete = true;
report.foreignKeyViolations = query('PRAGMA foreign_key_check;').length;
writeFileSync(
  '.local-backups/staging-account-20261105/migration-result.json',
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
if (
  report.counts.migrations !== 8 ||
  report.counts.users !== 0 ||
  report.counts.tenants !== 0 ||
  report.counts.shipments !== 0 ||
  report.counts.real_agencies !== 0 ||
  report.foreignKeyViolations !== 0 ||
  !report.integrity.some((row) => Object.values(row).includes('ok'))
)
  process.exitCode = 1;
