// Offline rehearsal only: never loads private environment files or connects to Cloudflare.
// Workbook rows remain in memory. Standard output contains aggregate results, not agency data.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook, CATALOG_WORKBOOK_HEADERS } from '../shared/catalog-workbook.ts';
import { importCatalogWorkbook, csvPublicVisibility } from '../server/csv-catalog.ts';
import {
  PRODUCTION_WORKBOOK_CUSTOM_ORIGIN,
  PRODUCTION_WORKBOOK_PURPOSE,
  PRODUCTION_WORKBOOK_SHA256,
  productionWorkbookCandidate,
} from '../server/production-workbook.ts';
import { limaNow } from '../shared/fulfillment.ts';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--file' || !args[1].toLowerCase().endsWith('.xlsx'))
  throw Error('USAGE: node scripts/production-workbook-plan.mjs --file LOCAL_ORIGINAL.xlsx');
const bytes = readFileSync(resolve(args[1]));
const sha256 = createHash('sha256').update(bytes).digest('hex');
if (sha256 !== PRODUCTION_WORKBOOK_SHA256) throw Error('ORIGINAL_WORKBOOK_HASH_REQUIRED');
const analysis = analyzeCatalogWorkbook(readCatalogWorkbook(bytes), limaNow().date);
const expected = { shalom: 565, marvisur: 195 };
assert.equal(analysis.records.length, 760, 'ORIGINAL_RECORD_COUNT_CHANGED');
for (const [carrier, count] of Object.entries(expected))
  assert.equal(analysis.records.filter((row) => row.carrierId === carrier).length, count);
assert.equal(analysis.records.filter(productionWorkbookCandidate).length, 676);
assert.equal(analysis.records.filter((row) => !productionWorkbookCandidate(row)).length, 84);

const db = new DatabaseSync(':memory:');
try {
  db.exec('PRAGMA foreign_keys=ON');
  const migrations = join(resolve(import.meta.dirname, '..'), 'migrations-production');
  for (const name of readdirSync(migrations)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort())
    db.exec(readFileSync(join(migrations, name), 'utf8'));
  assert.equal(db.prepare('SELECT count(*) total FROM agencies').get().total, 0);
  assert.equal(db.prepare('SELECT count(*) total FROM tenants').get().total, 0);
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('production-offline-review','Operador sintético','offline@example.test',1,'superadmin',1,1)",
  );
  const emptyDatabaseBytes =
    db.prepare('PRAGMA page_count').get().page_count *
    db.prepare('PRAGMA page_size').get().page_size;
  let revokeAtBatch = '';
  const DB = {
    prepare(sql) {
      let values = [];
      return {
        bind(...input) {
          values = input;
          return this;
        },
        async first() {
          return db.prepare(sql).get(...values) || null;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
      };
    },
    async batch(statements) {
      // Revocations occur between async preflight and the atomic import to test its SQL guard.
      if (revokeAtBatch === 'actor')
        db.exec("UPDATE user SET role='user' WHERE id='production-offline-review'");
      if (revokeAtBatch === 'purpose') db.exec('DELETE FROM production_meta');
      revokeAtBatch = '';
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
  const env = {
    DB,
    ENVIRONMENT: 'production',
    APP_ORIGIN: PRODUCTION_WORKBOOK_CUSTOM_ORIGIN,
    PRODUCTION_HISTORICAL_CATALOG: 'true',
  };
  const options = {
    productionHistory: true,
    quarantine: true,
    isDemo: false,
    dryRun: true,
    requestUrl: PRODUCTION_WORKBOOK_CUSTOM_ORIGIN + '/api/admin/catalog/workbook/import',
  };
  const actor = 'production-offline-review';
  const preview = await importCatalogWorkbook(env, actor, bytes, options);
  assert.equal(preview.canImport, true);
  assert.equal(preview.activeRecords, 0);
  assert.equal(preview.pendingRecords, 760);
  assert.equal(preview.structuralCandidates, 676);
  assert.equal(preview.structurallyRestricted, 84);
  assert.equal(preview.publicDisplayApproved, false);
  assert.equal(db.prepare('SELECT count(*) total FROM agencies').get().total, 0);
  const applyOptions = {
    ...options,
    dryRun: false,
    confirm: true,
    revision: preview.revision,
    expectedDigest: preview.digest,
  };
  await assert.rejects(
    importCatalogWorkbook(env, actor, bytes, {
      ...applyOptions,
      expectedDigest: 'different-preview-digest',
    }),
    (error) => error.code === 'CSV_PREVIEW_REQUIRED',
  );
  for (const reason of ['actor', 'purpose']) {
    revokeAtBatch = reason;
    await assert.rejects(
      importCatalogWorkbook(env, actor, bytes, applyOptions),
      (error) => error.code === 'CSV_REVISION_CONFLICT',
    );
    assert.equal(db.prepare('SELECT count(*) total FROM agencies').get().total, 0);
    assert.equal(db.prepare('SELECT count(*) total FROM catalog_csv_imports').get().total, 0);
    assert.equal(db.prepare('SELECT count(*) total FROM audit_events').get().total, 0);
    assert.equal(
      db.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').get().revision,
      preview.revision,
    );
    db.exec("UPDATE user SET role='superadmin' WHERE id='production-offline-review'");
    if (reason === 'purpose')
      db.prepare('INSERT INTO production_meta(id,purpose) VALUES(1,?)').run(
        PRODUCTION_WORKBOOK_PURPOSE,
      );
  }
  const applied = await importCatalogWorkbook(env, actor, bytes, applyOptions);
  assert.equal(applied.applied, true);
  assert.equal(applied.activeRecords, 0);
  const repeated = await importCatalogWorkbook(env, actor, bytes, {
    ...applyOptions,
    revision: applied.revision,
  });
  assert.equal(repeated.alreadyImported, true);
  assert.equal(repeated.applied, false);
  assert.equal(repeated.revision, applied.revision);

  const stored = db
    .prepare("SELECT * FROM agencies WHERE external_provider='manual-csv' ORDER BY id")
    .all();
  assert.equal(stored.length, 760);
  const sourceRows = new Map(
    analysis.records.map((row) => [row.carrierId + '\0' + row.externalId, row]),
  );
  let candidates = 0;
  for (const row of stored) {
    assert.equal(row.active, 0);
    assert.equal(row.is_demo, 0);
    assert.equal(row.catalog_verification, 'pendiente');
    assert.equal(row.operational_status, 'desconocido');
    assert.equal(row.license_reference, null);
    const original = sourceRows.get(row.carrier_id + '\0' + row.external_id);
    assert.ok(original);
    assert.equal(
      row.id,
      'csv-' +
        createHash('sha256')
          .update(row.carrier_id + '\0' + row.external_id)
          .digest('hex')
          .slice(0, 40),
    );
    const metadata = JSON.parse(row.source_metadata);
    assert.equal(Object.keys(metadata.fields).length, 47);
    assert.deepEqual(Object.keys(metadata.fields).sort(), [...CATALOG_WORKBOOK_HEADERS].sort());
    assert.deepEqual(metadata.fields, original.sourceMetadata.fields);
    assert.equal(metadata.sourceSheet, original.sourceMetadata.sourceSheet);
    assert.equal(
      metadata.productionHistory.structuralCandidate,
      productionWorkbookCandidate(original),
    );
    assert.equal(metadata.productionHistory.publicDisplayApproved, false);
    assert.equal(metadata.productionHistory.operationallyVerified, false);
    if (metadata.productionHistory.structuralCandidate) candidates++;
  }
  assert.equal(candidates, 676);
  const visibility = csvPublicVisibility(env);
  const publicCount = db
    .prepare('SELECT count(*) total FROM agencies a WHERE a.active=1 AND ' + visibility.sql)
    .get(...visibility.values).total;
  assert.equal(publicCount, 0);
  assert.equal(db.prepare('SELECT count(*) total FROM catalog_csv_imports').get().total, 1);
  assert.equal(db.prepare('SELECT count(*) total FROM audit_events').get().total, 1);
  assert.equal(db.prepare('SELECT count(*) total FROM tenants').get().total, 0);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  console.log(
    JSON.stringify(
      {
        offlineOnly: true,
        remoteRequests: 0,
        trackingPeruRequests: 0,
        persistentWrites: 0,
        originalWorkbookSha256: sha256,
        records: stored.length,
        byCarrier: expected,
        historicalQuarantine: stored.length,
        structuralCandidates: candidates,
        structurallyRestricted: stored.length - candidates,
        selectableAgencies: publicCount,
        originalColumnsPreserved: 47,
        localDatabaseBytesAdded:
          db.prepare('PRAGMA page_count').get().page_count *
            db.prepare('PRAGMA page_size').get().page_size -
          emptyDatabaseBytes,
        localSourceMetadataBytes: db
          .prepare('SELECT SUM(length(CAST(source_metadata AS BLOB))) AS total FROM agencies')
          .get().total,
        measurementScope:
          'SQLite local; incluye índices y ledger, no representa una factura ni escritura D1 remota',
        stableIdentifiers: true,
        duplicateReimportIdempotent: true,
        previewAndDigestRequired: true,
        atomicPurposeAndActorRevocationBlocked: true,
        importAudited: true,
        integrity: 'ok',
        foreignKeyViolations: 0,
        commercialAuthorizationInvented: false,
        readyForRemoteExecution: false,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
}
