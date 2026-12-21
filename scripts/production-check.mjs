import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const PRODUCTION_TARGET = Object.freeze({
  account: '43eac60afc061c365125e19982232791',
  worker: 'rutanova-app',
  origin: 'https://rutanova-app.rutanova-saas.workers.dev',
  database: 'rutanova-prod-db',
  purpose: 'rutanova-production-v1',
  placeholder: '00000000-0000-0000-0000-000000000000',
});
const forbiddenDatabases = new Set([
  '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1',
  '905feac0-3da0-449a-a5f1-0a761634f864',
]);
const topLevelKeys = new Set([
  '$schema',
  'name',
  'main',
  'compatibility_date',
  'compatibility_flags',
  'account_id',
  'workers_dev',
  'preview_urls',
  'routes',
  'assets',
  'd1_databases',
  'vars',
  'observability',
  'triggers',
]);
const variableNames = new Set([
  'ENVIRONMENT',
  'APP_ORIGIN',
  'BETTER_AUTH_URL',
  'PRODUCTION_RELEASE_MODE',
  'PRODUCTION_PUBLIC_REGISTRATION',
  'PRODUCTION_LEGAL_APPROVED',
  'PRODUCTION_EMAIL_APPROVED',
  'PRODUCTION_LOGO_STORAGE',
  'PRODUCTION_PILOT_DAYS',
  'PRODUCTION_HISTORICAL_CATALOG',
  'PRODUCTION_LEGAL_VERSION',
  'PRODUCTION_LEGAL_EFFECTIVE_AT',
  'EMAIL_PROVIDER',
  'PAID_SUBSCRIPTIONS_ENABLED',
  'RETENTION_MODE',
  'REMINDERS_JOB_ENABLED',
  'TRACKING_DIRECT_MODE',
  'TRACKING_PROVIDER_ENABLED',
  'TRACKING_CATALOG_SYNC_ENABLED',
  'TRACKING_CATALOG_WEEKLY_ENABLED',
  'TRACKING_SYNC_OPERATOR_ID',
  'TRACKING_MANUAL_ENABLED',
  'TRACKING_AUTOMATIC_ENABLED',
  'TRACKING_WEBHOOKS_ENABLED',
  'TRACKING_PUBLIC_ENABLED',
  'OLVA_ENABLED',
  'TRACKING_HISTORY_RETENTION_DAYS',
  'TRACKING_WEBHOOK_TOLERANCE_SECONDS',
  'TRACKING_LIVE_AUTHORIZATION',
  'TRACKING_SYNC_AUTHORIZATION',
  'LOGISTICS_LICENSE_REFERENCE',
  'LOGISTICS_CATALOG_CACHE_APPROVED',
  'CUSTOMER_MEMORY_ENABLED',
  'RUTANOVA_COMMERCIAL_WHATSAPP',
  'PRODUCTION_SUPPORT_EMAIL',
  'LEGAL_CONTACT_EMAIL',
  'LEGAL_OPERATOR_NAME',
  'LEGAL_OPERATOR_ADDRESS',
  'LEGAL_OPERATOR_RUC',
  'LEGAL_CONTACT_URL',
]);
// Git stores these text migrations with LF; pin that representation on Windows and Linux.
const sqlBytes = (bytes) => Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
const sha = (bytes) => createHash('sha256').update(sqlBytes(bytes)).digest('hex');
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export function inspectProductionConfig(
  config,
  { release = false, customDomain = false, expectedDatabaseId, publicRegistration = false } = {},
) {
  const errors = [];
  if (!config || typeof config !== 'object')
    return { safe: false, errors: ['PRODUCTION_CONFIG_REQUIRED'] };
  if (Object.keys(config).some((key) => !topLevelKeys.has(key)))
    errors.push('PRODUCTION_EXTRA_CONFIGURATION');
  if (
    config.name !== PRODUCTION_TARGET.worker ||
    config.main !== 'server/production-entry.ts' ||
    config.account_id !== PRODUCTION_TARGET.account
  )
    errors.push('PRODUCTION_DESTINATION');
  if (
    config.compatibility_date !== '2026-10-28' ||
    JSON.stringify(config.compatibility_flags) !== '["nodejs_compat"]'
  )
    errors.push('PRODUCTION_RUNTIME');
  if (
    config.workers_dev !== (customDomain || release) ||
    config.preview_urls !== false ||
    (customDomain
      ? JSON.stringify(config.routes) !==
        JSON.stringify([
          { pattern: 'app.rutanovasaas.com', custom_domain: true },
          { pattern: 'app.rutanova.org.pe', custom_domain: true },
        ])
      : config.routes?.length) ||
    config.triggers?.crons?.length
  )
    errors.push('PRODUCTION_PUBLICATION_MODE');
  if (
    config.assets?.directory !== './dist-production' ||
    config.assets?.binding !== 'ASSETS' ||
    config.assets?.not_found_handling !== 'none' ||
    config.assets?.html_handling !== 'none' ||
    config.assets?.run_worker_first !== true
  )
    errors.push('PRODUCTION_ASSET_GATE');
  const databases = config.d1_databases;
  const database = databases?.[0];
  if (
    databases?.length !== 1 ||
    database?.binding !== 'DB' ||
    database?.database_name !== PRODUCTION_TARGET.database ||
    database?.migrations_dir !== 'migrations-production' ||
    !uuid(database?.database_id) ||
    forbiddenDatabases.has(database?.database_id)
  )
    errors.push('PRODUCTION_DATABASE');
  if (
    (release || customDomain) &&
    (!uuid(expectedDatabaseId) ||
      expectedDatabaseId === PRODUCTION_TARGET.placeholder ||
      database?.database_id !== expectedDatabaseId)
  )
    errors.push('PRODUCTION_DATABASE_AUTHORIZATION');
  const vars = config.vars || {};
  if (Object.keys(vars).some((key) => !variableNames.has(key)))
    errors.push('PRODUCTION_UNAPPROVED_VARIABLE');
  if (
    vars.ENVIRONMENT !== 'production' ||
    vars.APP_ORIGIN !==
      (customDomain ? 'https://app.rutanovasaas.com' : PRODUCTION_TARGET.origin) ||
    vars.BETTER_AUTH_URL !==
      (customDomain ? 'https://app.rutanovasaas.com' : PRODUCTION_TARGET.origin)
  )
    errors.push('PRODUCTION_ORIGIN');
  if (
    !['locked', 'verification', 'beta', 'commercial'].includes(vars.PRODUCTION_RELEASE_MODE) ||
    (!release && vars.PRODUCTION_RELEASE_MODE !== 'locked')
  )
    errors.push('PRODUCTION_RELEASE_GATE');
  if (
    ![
      'false',
      ...(release && publicRegistration && vars.PRODUCTION_RELEASE_MODE === 'commercial'
        ? ['true']
        : []),
    ].includes(vars.PRODUCTION_PUBLIC_REGISTRATION)
  )
    errors.push('PRODUCTION_PUBLIC_REGISTRATION');
  if (
    !['true', 'false'].includes(vars.PRODUCTION_LEGAL_APPROVED) ||
    !['true', 'false'].includes(vars.PRODUCTION_EMAIL_APPROVED) ||
    (!release &&
      (vars.PRODUCTION_LEGAL_APPROVED !== 'false' || vars.PRODUCTION_EMAIL_APPROVED !== 'false'))
  )
    errors.push('PRODUCTION_APPROVAL_FLAGS');
  if (
    vars.PRODUCTION_RELEASE_MODE !== 'locked' &&
    (vars.PRODUCTION_LEGAL_APPROVED !== 'true' || vars.PRODUCTION_EMAIL_APPROVED !== 'true')
  )
    errors.push('PRODUCTION_BETA_NOT_APPROVED');
  if (
    !/^[1-9]\d?$/.test(vars.PRODUCTION_PILOT_DAYS || '') ||
    Number(vars.PRODUCTION_PILOT_DAYS) > 90 ||
    !['resend', 'brevo'].includes(vars.EMAIL_PROVIDER) ||
    vars.PRODUCTION_HISTORICAL_CATALOG !== 'false'
  )
    errors.push('PRODUCTION_PILOT_CONFIGURATION');
  if (
    typeof vars.PRODUCTION_LEGAL_VERSION !== 'string' ||
    (!release && vars.PRODUCTION_LEGAL_VERSION !== '') ||
    (vars.PRODUCTION_RELEASE_MODE !== 'locked' && !vars.PRODUCTION_LEGAL_VERSION.trim())
  )
    errors.push('PRODUCTION_LEGAL_VERSION');
  if (vars.PRODUCTION_LEGAL_APPROVED === 'true') {
    if (vars.PRODUCTION_LEGAL_VERSION !== APPROVED_LEGAL_VERSION)
      errors.push('PRODUCTION_LEGAL_VERSION');
    const value = vars.PRODUCTION_LEGAL_EFFECTIVE_AT || '';
    const time = Date.parse(value);
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
      !Number.isFinite(time) ||
      new Date(time).toISOString() !== value ||
      time > Date.now()
    )
      errors.push('PRODUCTION_LEGAL_EFFECTIVE_AT');
  } else if (vars.PRODUCTION_LEGAL_EFFECTIVE_AT) errors.push('PRODUCTION_UNAPPROVED_LEGAL_DATE');
  if (
    vars.PRODUCTION_LOGO_STORAGE !== 'd1' ||
    vars.PAID_SUBSCRIPTIONS_ENABLED !== 'false' ||
    vars.RETENTION_MODE !== 'dry-run' ||
    vars.REMINDERS_JOB_ENABLED !== 'false' ||
    vars.TRACKING_DIRECT_MODE !== 'off' ||
    vars.LOGISTICS_CATALOG_CACHE_APPROVED !== 'false' ||
    [
      'TRACKING_PROVIDER_ENABLED',
      'TRACKING_CATALOG_SYNC_ENABLED',
      'TRACKING_CATALOG_WEEKLY_ENABLED',
      'TRACKING_MANUAL_ENABLED',
      'TRACKING_AUTOMATIC_ENABLED',
      'TRACKING_WEBHOOKS_ENABLED',
      'TRACKING_PUBLIC_ENABLED',
      'OLVA_ENABLED',
    ].some((key) => vars[key] !== undefined && vars[key] !== 'false')
  )
    errors.push('PRODUCTION_DISABLED_SERVICES');
  if (
    vars.PRODUCTION_SUPPORT_EMAIL !== 'rutanovasaas@gmail.com' ||
    vars.LEGAL_CONTACT_EMAIL !== 'rutanovasaas@gmail.com' ||
    vars.RUTANOVA_COMMERCIAL_WHATSAPP !== '51924868826'
  )
    errors.push('PRODUCTION_CONTACT');
  if (config.observability?.enabled !== false) errors.push('PRODUCTION_RAW_LOGGING_NOT_REVIEWED');
  return { safe: errors.length === 0, errors };
}

export function inspectProductionMigrations({
  directory = join(root, 'migrations-production'),
} = {}) {
  const errors = [];
  const manifest = JSON.parse(readFileSync(join(directory, 'SOURCE_MANIFEST.json'), 'utf8'));
  if (
    manifest.version !== 1 ||
    manifest.hashFormat !== 'sha256-git-lf-v1' ||
    manifest.purpose !== PRODUCTION_TARGET.purpose ||
    manifest.entries?.length !== 34
  )
    errors.push('PRODUCTION_MIGRATION_MANIFEST');
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  if (files.length !== 34 || manifest.entries?.length !== files.length)
    errors.push('PRODUCTION_MIGRATION_COUNT');
  for (const entry of manifest.entries || []) {
    const name = basename(entry.production);
    if (entry.production !== 'migrations-production/' + name || !files.includes(name)) {
      errors.push('PRODUCTION_MIGRATION_PATH');
      continue;
    }
    const bytes = readFileSync(join(directory, name));
    if (sha(bytes) !== entry.productionSha256) errors.push('PRODUCTION_MIGRATION_HASH');
    if (/\b(?:ATTACH|DETACH|VACUUM)\b|load_extension\s*\(/i.test(bytes.toString('utf8')))
      errors.push('PRODUCTION_EXTERNAL_SQL');
    if (entry.source) {
      const sourceName = basename(entry.source);
      if (entry.source !== 'migrations/' + sourceName) {
        errors.push('PRODUCTION_MIGRATION_SOURCE_PATH');
        continue;
      }
      const source = readFileSync(join(root, entry.source));
      if (
        sha(source) !== entry.sourceSha256 ||
        (entry.byteIdentical && !sqlBytes(source).equals(sqlBytes(bytes)))
      )
        errors.push('PRODUCTION_SOURCE_SCHEMA_DRIFT');
      if (!entry.byteIdentical && sourceName !== '0002_demo.sql')
        errors.push('PRODUCTION_UNREVIEWED_SCHEMA_CHANGE');
    } else if (!['0014_production_meta.sql', '0015_free_beta_pilots.sql'].includes(name))
      errors.push('PRODUCTION_UNREVIEWED_NEW_MIGRATION');
  }
  return { safe: errors.length === 0, errors: [...new Set(errors)], files };
}

export function applyProductionMigrations(db, { afterMigration } = {}) {
  const migrationReport = inspectProductionMigrations();
  if (!migrationReport.safe) throw new Error('PRODUCTION_MIGRATIONS_UNSAFE');
  db.exec(
    'PRAGMA foreign_keys=ON;CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);',
  );
  for (const name of migrationReport.files) {
    db.exec('BEGIN');
    try {
      db.exec(readFileSync(join(root, 'migrations-production', name), 'utf8'));
      db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    afterMigration?.(name, db);
  }
  return migrationReport.files;
}

export function rehearseProductionMigrations() {
  const db = new DatabaseSync(':memory:');
  try {
    const migrations = applyProductionMigrations(db);
    const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
    const foreignKeyViolations = db.prepare('PRAGMA foreign_key_check').all().length;
    const counts = Object.fromEntries(
      [
        'user',
        'tenants',
        'locations',
        'agencies',
        'shipments',
        'manual_plan_requests',
        'manual_subscription_periods',
        'production_pilots',
      ].map((table) => [table, db.prepare('SELECT count(*) AS n FROM "' + table + '"').get().n]),
    );
    const plans = db
      .prepare(
        'SELECT id,price,annual_price_cents,monthly_limit,unlimited_shipments,commercially_available,CASE WHEN unlimited_shipments=1 THEN NULL ELSE monthly_limit END AS effectiveMonthlyLimit,max_users,features FROM plans ORDER BY price',
      )
      .all();
    const carriers = db
      .prepare('SELECT id FROM carriers ORDER BY id')
      .all()
      .map((row) => row.id);
    const purpose = db.prepare('SELECT purpose FROM production_meta WHERE id=1').get().purpose;
    const safe =
      integrity === 'ok' &&
      foreignKeyViolations === 0 &&
      Object.values(counts).every((n) => n === 0) &&
      purpose === PRODUCTION_TARGET.purpose &&
      JSON.stringify(carriers) === '["marvisur","olva","shalom"]';
    return {
      safe,
      integrity,
      foreignKeyViolations,
      migrations,
      purpose,
      counts,
      plans,
      carriers,
      localOnly: true,
      copiedEnvironmentData: false,
    };
  } finally {
    db.close();
  }
}

export function productionPreparationReport() {
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  const configuration = inspectProductionConfig(config);
  const migrations = inspectProductionMigrations();
  const rehearsal = migrations.safe ? rehearseProductionMigrations() : null;
  return {
    localOnly: true,
    configuration,
    migrations,
    rehearsal,
    account: PRODUCTION_TARGET.account,
    worker: PRODUCTION_TARGET.worker,
    proposedOrigin: PRODUCTION_TARGET.origin,
    databaseAssigned: config.d1_databases?.[0]?.database_id !== PRODUCTION_TARGET.placeholder,
    remoteState: 'not_checked_by_this_local_command',
    remoteChanges: false,
    readyToDeploy: false,
    realBetaOpen: false,
    pending: [
      'Read-only inventory and Free/quota verification in the exclusive account, then owner authorization to create a production D1 if absent.',
      'Separate migration authorization on the exact new D1 UUID; do not use the demo or staging database.',
      'Historical catalog import requires its own authorization and must remain unavailable publicly without reuse rights.',
      'Independent secrets and production Turnstile; authorized transactional sender and complete legal information before beta.',
      'Specific deployment authorization and HTTPS/security/synthetic tests; beta release approval remains separate.',
    ],
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length > 2) throw new Error('LOCAL_PRODUCTION_CHECK_TAKES_NO_REMOTE_FLAGS');
  const report = productionPreparationReport();
  console.log(JSON.stringify(report, null, 2));
  if (!report.configuration.safe || !report.migrations.safe || !report.rehearsal?.safe)
    process.exitCode = 1;
}
