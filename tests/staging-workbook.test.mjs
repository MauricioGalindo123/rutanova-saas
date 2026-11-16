import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import {
  STAGING_WORKBOOK_ORIGIN,
  STAGING_WORKBOOK_SHA256,
  stagingWorkbookAvailable,
  assertStagingWorkbook,
  stagingWorkbookCandidate,
  stagingWorkbookMetadata,
} from '../server/staging-workbook.ts';
import {
  csvPublicVisibility,
  importCatalogCsv,
  importCatalogWorkbook,
} from '../server/csv-catalog.ts';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook, CATALOG_WORKBOOK_HEADERS } from '../shared/catalog-workbook.ts';
import { limaNow } from '../shared/fulfillment.ts';
import { agencyPage, getCarriers } from '../server/catalog.ts';
import { workbookBytes, largeSyntheticCatalogue } from './helpers/catalog-workbook.mjs';

// Wrangler resolves these suffixes in production; plain Node needs the local resolver.
const localSource = new URL('../', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(localSource) &&
      /^\.\.?\//.test(specifier) &&
      !/\.[^/]+$/.test(specifier)
    )
      return nextResolve(specifier + '.ts', context);
    return nextResolve(specifier, context);
  },
});
const { validateAgency } = await import('../server/fulfillment.ts');

const requestUrl = STAGING_WORKBOOK_ORIGIN + '/api/admin/catalog/workbook/import';
const protectedEnv = (overrides = {}) => ({
  ENVIRONMENT: 'production',
  APP_ORIGIN: STAGING_WORKBOOK_ORIGIN,
  STAGING_EXCEL_CATALOG: 'true',
  STAGING_RESTRICTED: 'true',
  STAGING_HTTP_GATE: 'true',
  STAGING_ALLOWED_EMAIL: 'staging-unit@example.test',
  STAGING_HTTP_PASSWORD: 'synthetic-unit-password-'.padEnd(40, 'x'),
  ...overrides,
});
const disabledConfigurations = [
  { STAGING_EXCEL_CATALOG: undefined },
  { STAGING_EXCEL_CATALOG: 'false' },
  { STAGING_EXCEL_CATALOG: true },
  { ENVIRONMENT: 'development' },
  { ENVIRONMENT: undefined },
  { APP_ORIGIN: 'https://rutanova.example.test' },
  { APP_ORIGIN: STAGING_WORKBOOK_ORIGIN + '/' },
  { APP_ORIGIN: 'http://rutanova-staging.tiendamm.workers.dev' },
  { STAGING_RESTRICTED: 'false' },
  { STAGING_RESTRICTED: undefined },
  { STAGING_HTTP_GATE: 'false' },
  { STAGING_HTTP_GATE: undefined },
  { STAGING_ALLOWED_EMAIL: '' },
  { STAGING_ALLOWED_EMAIL: 'invalid-address' },
  { STAGING_HTTP_PASSWORD: 'x'.repeat(31) },
  { STAGING_HTTP_PASSWORD: undefined },
];
const analysis = () =>
  analyzeCatalogWorkbook(
    readCatalogWorkbook(workbookBytes(largeSyntheticCatalogue())),
    limaNow().date,
  );

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((name) => name.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,created_at,updated_at) VALUES('operator','Synthetic unit','staging-unit@example.test',1,1);" +
      "INSERT INTO locations(id,department,province,district) VALUES('staging-unit-location','LIMA','LIMA','MIRAFLORES')",
  );
  const prepare = (sql) => {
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
  };
  const env = protectedEnv({
    DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const result = [];
          for (const statement of statements) result.push(await statement.all());
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  });
  return { db, env };
}

// Unit fixture only: the import entry point has no fixture/hash override.
function stageSyntheticRows(f, records) {
  const insert = f.db.prepare(
    'INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,external_provider,external_id,services,source,source_url,consulted_at,catalog_verification,operational_status,license_reference,source_metadata,source_published,destination_suggested,requires_review)' +
      " VALUES(?,?,?,'staging-unit-location',?,?,?,?,?,0,'manual-csv',?,?,?, ?,?,'pendiente','desconocido',NULL,?,?,?,?)",
  );
  for (const row of records)
    insert.run(
      'staging-unit-' + row.externalId,
      row.carrierId,
      row.name,
      row.department,
      row.province,
      row.district,
      row.address,
      Number(stagingWorkbookCandidate(row)),
      row.externalId,
      JSON.stringify(row.services),
      'Synthetic staging unit fixture; no commercial license',
      row.sourceUrl,
      row.consultedAt,
      JSON.stringify(stagingWorkbookMetadata(row.sourceMetadata)),
      row.sourcePublished,
      row.destinationSuggested,
      row.requiresReview,
    );
}
function visible(f, env = f.env) {
  const rule = csvPublicVisibility(env);
  return f.db
    .prepare("SELECT a.id FROM agencies a WHERE a.external_provider='manual-csv' AND " + rule.sql)
    .all(...rule.values)
    .map((row) => row.id);
}

test('la excepción exige flag, producción, origen literal y todas las guardas privadas', () => {
  assert.equal(stagingWorkbookAvailable(protectedEnv()), true);
  assert.equal(stagingWorkbookAvailable(protectedEnv(), requestUrl), true);
  for (const override of disabledConfigurations)
    assert.equal(
      stagingWorkbookAvailable(protectedEnv(override), requestUrl),
      false,
      JSON.stringify(override),
    );
  for (const url of [
    '',
    'not-a-url',
    'http://rutanova-staging.tiendamm.workers.dev/api/import',
    'https://rutanova-staging.tiendamm.workers.dev.evil.example.test/api/import',
    'https://other.tiendamm.workers.dev/api/import',
    'https://user:pass@rutanova-staging.tiendamm.workers.dev/api/import',
  ])
    assert.equal(stagingWorkbookAvailable(protectedEnv(), url), false, url);
});

test('el importador calcula el SHA real y nunca admite digest/fixtures suministrados como bypass', async () => {
  const bytes = workbookBytes(largeSyntheticCatalogue());
  const env = protectedEnv({
    DB: {
      prepare() {
        throw Error('DB must not be consulted');
      },
    },
  });
  await assert.rejects(assertStagingWorkbook(env, bytes), { code: 'WORKBOOK_STAGING_FORBIDDEN' });
  await assert.rejects(assertStagingWorkbook(env, bytes, requestUrl), {
    code: 'WORKBOOK_STAGING_HASH_MISMATCH',
  });
  for (const extra of [
    {},
    { expectedDigest: STAGING_WORKBOOK_SHA256, sourceHash: STAGING_WORKBOOK_SHA256 },
    { fixture: true, skipHashCheck: true, workbookSha256: STAGING_WORKBOOK_SHA256 },
  ])
    await assert.rejects(
      importCatalogWorkbook(env, 'operator', bytes, {
        isDemo: false,
        dryRun: true,
        stagingTest: true,
        requestUrl,
        ...extra,
      }),
      { code: 'WORKBOOK_STAGING_HASH_MISMATCH' },
    );
  for (const override of disabledConfigurations)
    await assert.rejects(
      importCatalogWorkbook({ ...env, ...override }, 'operator', bytes, {
        isDemo: false,
        dryRun: true,
        stagingTest: true,
        requestUrl,
      }),
      { code: 'WORKBOOK_STAGING_FORBIDDEN' },
    );
  for (const options of [{ isDemo: true }, { quarantine: true }])
    await assert.rejects(
      importCatalogWorkbook(env, 'operator', bytes, {
        isDemo: false,
        dryRun: true,
        stagingTest: true,
        requestUrl,
        ...options,
      }),
      { code: 'WORKBOOK_STAGING_FORBIDDEN' },
    );
});

test('las 676 candidatas conservan los 47 campos; las otras 84 siguen deshabilitadas', async () => {
  const f = fixture();
  try {
    const a = analysis();
    assert.equal(a.records.length, 760);
    stageSyntheticRows(f, a.records);
    const totals = f.db
      .prepare(
        "SELECT count(*) n,sum(active) active,sum(active=0) disabled,sum(is_demo) demos,sum(license_reference IS NULL) unlicensed,sum(catalog_verification='pendiente') pending,sum(operational_status='desconocido') unknown FROM agencies WHERE external_provider='manual-csv'",
      )
      .get();
    assert.deepEqual(
      { ...totals },
      { n: 760, active: 676, disabled: 84, demos: 0, unlicensed: 760, pending: 760, unknown: 760 },
    );
    assert.equal(visible(f).length, a.workbookSummary.candidateDestinations);
    for (const row of a.records) {
      const saved = f.db
        .prepare('SELECT source_metadata FROM agencies WHERE external_id=?')
        .get(row.externalId);
      const metadata = JSON.parse(saved.source_metadata);
      assert.deepEqual(metadata.fields, row.sourceMetadata.fields);
      assert.equal(Object.keys(metadata.fields).length, CATALOG_WORKBOOK_HEADERS.length);
      assert.deepEqual(
        { ...metadata, stagingWorkbook: undefined },
        { ...row.sourceMetadata, stagingWorkbook: undefined },
      );
      assert.equal(metadata.stagingWorkbook.sha256, STAGING_WORKBOOK_SHA256);
    }
    const carriers = await getCarriers(f.env);
    assert.deepEqual(carriers.map((row) => row.id).sort(), ['marvisur', 'shalom']);
    for (const [carrierId, count] of [
      ['shalom', 499],
      ['marvisur', 177],
    ]) {
      const page = await agencyPage(
        { env: f.env, req: { query: (key) => ({ carrierId, browse: '1' })[key] } },
        [carrierId],
        false,
        true,
      );
      assert.equal(page.total, count);
      assert.ok(
        page.agencies.every(
          (row) =>
            row.verificationStatus === 'pendiente' &&
            row.operationalStatus === 'desconocido' &&
            row.isDemo === false,
        ),
      );
    }
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('selección directa pendiente/desconocida funciona sólo en staging y se revoca con cada guarda', async () => {
  const f = fixture();
  try {
    const rows = analysis().records;
    stageSyntheticRows(f, rows);
    const candidate = rows.find(stagingWorkbookCandidate);
    const excluded = rows.find((row) => !stagingWorkbookCandidate(row));
    const data = (row) => ({
      carrierId: row.carrierId,
      agencyId: 'staging-unit-' + row.externalId,
      department: row.department,
      province: row.province,
      district: row.district,
    });
    const tenant = { enabled_carriers: '["shalom","marvisur"]' };
    await validateAgency({ env: f.env }, tenant, data(candidate));
    await assert.rejects(validateAgency({ env: f.env }, tenant, data(excluded)), { status: 422 });
    for (const override of disabledConfigurations) {
      const env = { ...f.env, ...override };
      assert.equal(visible(f, env).length, 0, JSON.stringify(override));
      await assert.rejects(validateAgency({ env }, tenant, data(candidate)), { status: 422 });
    }
    await assert.rejects(
      validateAgency({ env: f.env }, { enabled_carriers: '["marvisur"]' }, data(candidate)),
      { status: 422 },
    );
  } finally {
    f.db.close();
  }
});

test('marca, hash, flags y estado de cada registro se exigen también en la consulta SQL', () => {
  const f = fixture();
  try {
    stageSyntheticRows(f, analysis().records.slice(0, 1));
    const original = f.db
      .prepare("SELECT id,source_metadata FROM agencies WHERE external_provider='manual-csv'")
      .get();
    assert.equal(visible(f).length, 1);
    for (const [column, value] of [
      ['active', 0],
      ['is_demo', 1],
      ['license_reference', 'not-a-license'],
      ['source_published', 0],
      ['destination_suggested', 0],
      ['requires_review', 1],
      ['services', '{"pickup":false}'],
      ['department', ''],
      ['province', ''],
      ['address', '1234'],
      ['catalog_verification', 'verificada'],
      ['operational_status', 'activa'],
      ['source_metadata', '{}'],
      [
        'source_metadata',
        JSON.stringify({
          ...JSON.parse(original.source_metadata),
          stagingWorkbook: {
            version: 1,
            mode: 'private-staging-test',
            origin: STAGING_WORKBOOK_ORIGIN,
            sha256: '0'.repeat(64),
          },
        }),
      ],
    ]) {
      f.db.exec('SAVEPOINT unit_mutation');
      f.db.prepare(`UPDATE agencies SET ${column}=? WHERE id=?`).run(value, original.id);
      assert.equal(visible(f).length, 0, column);
      f.db.exec('ROLLBACK TO unit_mutation; RELEASE unit_mutation');
    }
  } finally {
    f.db.close();
  }
});

test('propiedades extra de CSV no activan staging ni omiten licencia; cuarentena local permanece igual', async () => {
  const f = fixture();
  try {
    const a = analysis();
    const options = {
      csv: a.csv,
      isDemo: false,
      dryRun: true,
      stagingTest: true,
      quarantine: true,
      requestUrl,
      stagingWorkbookSha256: STAGING_WORKBOOK_SHA256,
    };
    const preview = await importCatalogCsv(f.env, 'operator', options);
    assert.equal(preview.canImport, false);
    assert.equal(preview.quarantine, false);
    assert.equal(preview.stagingTest, undefined);
    assert.deepEqual(preview.missingLicenses.sort(), ['marvisur', 'shalom']);
    await assert.rejects(
      importCatalogCsv(f.env, 'operator', {
        ...options,
        dryRun: false,
        confirm: true,
        revision: preview.revision,
        expectedDigest: preview.digest,
      }),
      { code: 'CSV_LICENSE_REQUIRED' },
    );
    assert.equal(f.db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n, 0);
    const bytes = workbookBytes(largeSyntheticCatalogue());
    const local = { ...f.env, ENVIRONMENT: 'development' };
    const opts = {
      isDemo: false,
      dryRun: true,
      quarantine: true,
      requestUrl: 'http://127.0.0.1:8999',
    };
    const p = await importCatalogWorkbook(local, 'operator', bytes, opts);
    assert.equal(p.activeRecords, 0);
    await importCatalogWorkbook(local, 'operator', bytes, {
      ...opts,
      dryRun: false,
      confirm: true,
      revision: p.revision,
      expectedDigest: p.digest,
    });
    const row = f.db
      .prepare(
        "SELECT source_metadata,catalog_verification,license_reference,active FROM agencies WHERE external_provider='manual-csv' LIMIT 1",
      )
      .get();
    assert.equal(JSON.parse(row.source_metadata).stagingWorkbook, undefined);
    assert.equal(row.catalog_verification, 'pendiente');
    assert.equal(row.license_reference, null);
    assert.equal(row.active, 0);
    assert.equal(visible(f).length, 0);
  } finally {
    f.db.close();
  }
});
