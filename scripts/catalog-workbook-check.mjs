import { DatabaseSync } from 'node:sqlite';
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  realpathSync,
  lstatSync,
  openSync,
  closeSync,
} from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook } from '../shared/catalog-workbook.ts';
import { importCatalogWorkbook, csvPublicVisibility } from '../server/csv-catalog.ts';
import { limaNow } from '../shared/fulfillment.ts';
const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
let file = '',
  quarantine = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--file' && args[i + 1]) file = args[++i];
  else if (args[i] === '--quarantine-local') quarantine = true;
  else throw Error('LOCAL_WORKBOOK_CHECK_OPTIONS_ONLY');
}
if (!file || !file.toLowerCase().endsWith('.xlsx')) throw Error('XLSX_FILE_REQUIRED');
const bytes = readFileSync(resolve(file));
const sourceHash = createHash('sha256').update(bytes).digest('hex');
const analysis = analyzeCatalogWorkbook(readCatalogWorkbook(bytes), limaNow().date);
const report = {
  localOnly: true,
  remoteRequests: 0,
  sourceHash,
  records: analysis.records.length,
  duplicatesRemoved: analysis.duplicatesRemoved,
  workbook: analysis.workbookSummary,
  quarantineRequested: quarantine,
  storedLocally: false,
  publiclyAvailable: 0,
  commercialLicenseConfirmed: false,
};
if (quarantine) {
  const privateRoot = join(root, '.local-backups');
  mkdirSync(privateRoot, { recursive: true });
  if (
    lstatSync(privateRoot).isSymbolicLink() ||
    !realpathSync(privateRoot).startsWith(realpathSync(root) + sep)
  )
    throw Error('LOCAL_OUTPUT_PATH_REJECTED');
  const out = join(privateRoot, 'excel-catalog-20261107');
  mkdirSync(out, { recursive: true });
  if (
    lstatSync(out).isSymbolicLink() ||
    !realpathSync(out).startsWith(realpathSync(privateRoot) + sep)
  )
    throw Error('LOCAL_OUTPUT_PATH_REJECTED');
  const filename = 'catalog-quarantine-' + sourceHash.slice(0, 12) + '-' + randomUUID() + '.sqlite';
  const path = join(out, filename);
  if (spawnSync('git', ['check-ignore', '-q', '--', path], { cwd: root }).status !== 0)
    throw Error('PRIVATE_OUTPUT_MUST_BE_IGNORED');
  closeSync(openSync(path, 'wx'));
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON');
    for (const name of readdirSync(join(root, 'migrations'))
      .filter((n) => /^\d{4}_.+\.sql$/.test(n))
      .sort())
      db.exec(readFileSync(join(root, 'migrations', name), 'utf8'));
    db.exec(
      "INSERT INTO user(id,name,email,created_at,updated_at,role)VALUES('workbook-local-review','Operador sintético','local-review@example.test',1,1,'superadmin'); UPDATE agencies SET active=0",
    );
    const DB = {
      prepare(sql) {
        let values = [];
        return {
          bind(...args) {
            values = args;
            return this;
          },
          async first() {
            return db.prepare(sql).get(...values) || null;
          },
          async all() {
            return { results: db.prepare(sql).all(...values) };
          },
          async run() {
            return { meta: db.prepare(sql).run(...values) };
          },
        };
      },
      async batch(statements) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.all());
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    };
    const env = { DB, ENVIRONMENT: 'development' };
    const options = {
      isDemo: false,
      dryRun: true,
      quarantine: true,
      requestUrl: 'http://127.0.0.1/local-workbook-review',
    };
    const start = performance.now();
    const preview = await importCatalogWorkbook(env, 'workbook-local-review', bytes, options);
    const applied = await importCatalogWorkbook(env, 'workbook-local-review', bytes, {
      ...options,
      dryRun: false,
      confirm: true,
      revision: preview.revision,
      expectedDigest: preview.digest,
    });
    const repeated = await importCatalogWorkbook(env, 'workbook-local-review', bytes, {
      ...options,
      dryRun: false,
      confirm: true,
      revision: applied.revision,
      expectedDigest: preview.digest,
    });
    const stored = db
      .prepare(
        "SELECT carrier_id AS carrier,count(*) AS records,sum(active) AS active,sum(source_published=1) AS sourcePublished,sum(destination_suggested=1 AND json_extract(services,'$.pickup')=1) AS suggested,sum(requires_review=1) AS requiresReview,sum(license_reference IS NOT NULL) AS licenseReferences FROM agencies WHERE external_provider='manual-csv' AND is_demo=0 GROUP BY carrier_id ORDER BY carrier_id",
      )
      .all();
    const visibility = csvPublicVisibility(env);
    const publicCount = db
      .prepare(
        "SELECT count(*) AS total FROM agencies a WHERE a.external_provider='manual-csv' AND a.active=1 AND " +
          visibility.sql,
      )
      .get(...visibility.values).total;
    if (
      !applied.applied ||
      !repeated.alreadyImported ||
      stored.reduce((n, row) => n + row.records, 0) !== analysis.records.length ||
      stored.some((row) => row.active !== 0 || row.licenseReferences !== 0) ||
      publicCount !== 0
    )
      throw Error('QUARANTINE_INVARIANT_FAILED');
    const foreignKeys = db.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeys.length) throw Error('LOCAL_FOREIGN_KEY_VIOLATION');
    Object.assign(report, {
      storedLocally: true,
      sqliteFile: path,
      importedRecords: analysis.records.length,
      storedByCarrier: stored,
      publiclyAvailable: publicCount,
      duplicateReimportIdempotent: true,
      foreignKeyViolations: 0,
      previewCommitAndRepeatWallMs: Math.round(performance.now() - start),
      wallTimeIsNotCloudflareCpuBenchmark: true,
    });
  } finally {
    db.close();
  }
  writeFileSync(join(out, 'workbook-local-result.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify(report, null, 2));
