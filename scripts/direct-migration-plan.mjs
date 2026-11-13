import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectStagingConfig } from './lib/staging.mjs';
if (process.argv.length !== 2) throw Error('PLAN_ONLY_NO_REMOTE_SQL_OPTION');
const c = JSON.parse(readFileSync(new URL('../wrangler.staging.json', import.meta.url), 'utf8'));
if (
  inspectStagingConfig(c, process.env).unsafe.length ||
  c.d1_databases[0].database_id !== '6d0ef446-60bf-4528-b14e-8b6d16dbcfd1'
)
  throw Error('MIGRATION_PLAN_TARGET_REJECTED');
const dir = new URL('../migrations/', import.meta.url),
  names = readdirSync(dir)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .sort();
if (names.length !== 13) throw Error('MIGRATION_SET_REQUIRES_REVIEW');
const files = ['0013_manual_subscriptions.sql'].map((file) => {
  const raw = readFileSync(new URL(file, dir), 'utf8'),
    sql = raw.replace(/--[^\r\n]*/g, '');
  if (
    /\b(?:DROP|TRUNCATE)\b/i.test(sql) ||
    /(?:^|;)\s*DELETE\s+FROM/i.test(sql) ||
    /ALTER\s+TABLE[\s\S]*?DROP\s+/i.test(sql)
  )
    throw Error('MIGRATION_DESTRUCTIVE_REVIEW_REQUIRED');
  return {
    file,
    sha256: createHash('sha256').update(raw).digest('hex'),
    bytes: Buffer.byteLength(raw),
    review: 'Additive schema, operational triggers and bounded quota metadata only',
  };
});
console.log(
  JSON.stringify(
    {
      planOnly: true,
      remoteCommandsExecuted: false,
      account: c.account_id,
      worker: c.name,
      database: c.d1_databases[0],
      pendingAssumingLastVerifiedSchemaHasTwelveMigrations: files,
      requiresFreshInventoryAndSchemaCheck: true,
      requiresPrivateBackup: true,
      requiresMigrationLedgerAgreement: true,
      applyStrategy:
        'Recheck the live ledger against schema and the reviewed one-file list. Use Wrangler migrations apply only if its pending list is exactly 0013; stop on any difference. Do not replay the bootstrap or execute files without reconciling the migration ledger.',
      rollbackStrategy:
        'Keep additive schema and return only the Worker to its previous version. Record any manual subscription operations before rollback; do not bypass an active suspension or expired manual period. No automatic destructive down migration.',
      remindersCronEnabled: false,
      trackingSyncEnabled: false,
      realDirectModeEnabled: false,
    },
    null,
    2,
  ),
);
