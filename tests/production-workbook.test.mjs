import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import {
  PRODUCTION_WORKBOOK_ORIGIN,
  PRODUCTION_WORKBOOK_CUSTOM_ORIGIN,
  PRODUCTION_WORKBOOK_PURPOSE,
  PRODUCTION_WORKBOOK_SHA256,
  productionWorkbookAvailable,
  assertProductionWorkbookContext,
  assertProductionWorkbook,
  productionWorkbookCandidate,
  productionWorkbookMetadata,
} from '../server/production-workbook.ts';
import { STAGING_WORKBOOK_SHA256 } from '../server/staging-workbook.ts';
import {
  importCatalogCsv,
  importCatalogWorkbook,
  csvPublicVisibility,
} from '../server/csv-catalog.ts';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook, CATALOG_WORKBOOK_HEADERS } from '../shared/catalog-workbook.ts';
import { catalogCsvText, CATALOG_CSV_HEADERS } from '../shared/catalog-csv.ts';
import { limaNow } from '../shared/fulfillment.ts';
import {
  sourceRecord,
  workbookBytes,
  largeSyntheticCatalogue,
} from './helpers/catalog-workbook.mjs';

const requestUrl = PRODUCTION_WORKBOOK_ORIGIN + '/api/admin/catalog/workbook/import';
const configuration = (overrides = {}) => ({
  ENVIRONMENT: 'production',
  APP_ORIGIN: PRODUCTION_WORKBOOK_ORIGIN,
  PRODUCTION_HISTORICAL_CATALOG: 'true',
  ...overrides,
});

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + name, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('operator','Operador sintético','production-unit@example.test',1,'superadmin',1,1)",
  );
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
  };
  return { db, env: configuration({ DB }) };
}
const errorCode = (code) => (error) => error?.code === code;

test('histórico productivo exige flag literal, entorno y origen exclusivos sin reutilizar staging', () => {
  assert.equal(PRODUCTION_WORKBOOK_SHA256, STAGING_WORKBOOK_SHA256);
  assert.equal(productionWorkbookAvailable(configuration()), true);
  assert.equal(productionWorkbookAvailable(configuration(), requestUrl), true);
  const custom = configuration({ APP_ORIGIN: PRODUCTION_WORKBOOK_CUSTOM_ORIGIN });
  assert.equal(
    productionWorkbookAvailable(
      custom,
      PRODUCTION_WORKBOOK_CUSTOM_ORIGIN + '/api/admin/catalog/workbook/import',
    ),
    true,
  );
  assert.equal(productionWorkbookAvailable(custom, requestUrl), false);
  assert.equal(
    productionWorkbookAvailable(
      configuration(),
      PRODUCTION_WORKBOOK_CUSTOM_ORIGIN + '/api/admin/catalog/workbook/import',
    ),
    false,
  );
  for (const override of [
    { ENVIRONMENT: 'development' },
    { ENVIRONMENT: undefined },
    { APP_ORIGIN: PRODUCTION_WORKBOOK_ORIGIN + '/' },
    { APP_ORIGIN: 'https://rutanova-staging.tiendamm.workers.dev' },
    { APP_ORIGIN: 'https://rutanova-demo.rutanova-saas.workers.dev' },
    { PRODUCTION_HISTORICAL_CATALOG: undefined },
    { PRODUCTION_HISTORICAL_CATALOG: true },
    { PRODUCTION_HISTORICAL_CATALOG: 'false', STAGING_EXCEL_CATALOG: 'true' },
  ])
    assert.equal(productionWorkbookAvailable(configuration(override), requestUrl), false);
  for (const url of [
    'not-a-url',
    'http://rutanova-app.rutanova-saas.workers.dev/import',
    'https://rutanova-app.rutanova-saas.workers.dev.evil.test/import',
    'https://unit:password@rutanova-app.rutanova-saas.workers.dev/import',
    'https://rutanova-staging.tiendamm.workers.dev/import',
  ])
    assert.equal(productionWorkbookAvailable(configuration(), url), false);
});

test('la base productiva y el superadministrador verificado se consultan realmente antes de leer el Excel', async () => {
  const { db, env } = fixture();
  try {
    await assertProductionWorkbookContext(env, 'operator', requestUrl);
    assert.equal(
      db.prepare('SELECT purpose FROM production_meta WHERE id=1').get().purpose,
      PRODUCTION_WORKBOOK_PURPOSE,
    );
    for (const actor of ['', 'other-user'])
      await assert.rejects(
        assertProductionWorkbookContext(env, actor, requestUrl),
        errorCode(actor ? 'WORKBOOK_PRODUCTION_CONTEXT_REQUIRED' : 'WORKBOOK_PRODUCTION_FORBIDDEN'),
      );
    await assert.rejects(
      assertProductionWorkbookContext(env, 'operator'),
      errorCode('WORKBOOK_PRODUCTION_FORBIDDEN'),
    );
    db.exec("UPDATE user SET role='user' WHERE id='operator'");
    await assert.rejects(
      assertProductionWorkbookContext(env, 'operator', requestUrl),
      errorCode('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'),
    );
    db.exec("UPDATE user SET role='superadmin',email_verified=0 WHERE id='operator'");
    await assert.rejects(
      assertProductionWorkbookContext(env, 'operator', requestUrl),
      errorCode('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'),
    );
    db.exec("UPDATE user SET email_verified=1 WHERE id='operator'; DELETE FROM production_meta");
    await assert.rejects(
      assertProductionWorkbookContext(env, 'operator', requestUrl),
      errorCode('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'),
    );
    db.exec('DROP TABLE production_meta');
    await assert.rejects(
      assertProductionWorkbookContext(env, 'operator', requestUrl),
      errorCode('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'),
    );
    assert.equal(db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) n FROM agencies').get().n, 0);
  } finally {
    db.close();
  }
});

test('el SHA del original no admite fixtures, flags de staging ni otros archivos en producción', async () => {
  const { db, env } = fixture();
  const bytes = workbookBytes();
  try {
    await assert.rejects(
      assertProductionWorkbook(env, 'operator', bytes, requestUrl),
      errorCode('WORKBOOK_PRODUCTION_HASH_MISMATCH'),
    );
    await assert.rejects(
      importCatalogWorkbook(env, 'operator', bytes, {
        productionHistory: true,
        quarantine: true,
        isDemo: false,
        dryRun: true,
        requestUrl,
      }),
      errorCode('WORKBOOK_PRODUCTION_HASH_MISMATCH'),
    );
    for (const override of [{ quarantine: false }, { isDemo: true }, { stagingTest: true }])
      await assert.rejects(
        importCatalogWorkbook(env, 'operator', bytes, {
          productionHistory: true,
          quarantine: true,
          isDemo: false,
          dryRun: true,
          requestUrl,
          ...override,
        }),
        errorCode('WORKBOOK_PRODUCTION_FORBIDDEN'),
      );
    await assert.rejects(
      importCatalogWorkbook(env, 'operator', bytes, {
        quarantine: true,
        isDemo: false,
        dryRun: true,
        requestUrl,
      }),
      errorCode('WORKBOOK_QUARANTINE_FORBIDDEN'),
    );
    assert.equal(db.prepare('SELECT count(*) n FROM agencies').get().n, 0);
  } finally {
    db.close();
  }
});

test('676 candidaturas estructurales son metadata y los 47 campos no se convierten en licencia ni verificación', () => {
  const analysis = analyzeCatalogWorkbook(
    readCatalogWorkbook(workbookBytes(largeSyntheticCatalogue())),
    limaNow().date,
  );
  assert.equal(analysis.records.length, 760);
  assert.equal(analysis.records.filter(productionWorkbookCandidate).length, 676);
  assert.equal(analysis.records.filter((row) => !productionWorkbookCandidate(row)).length, 84);
  for (const row of analysis.records) {
    const metadata = productionWorkbookMetadata(row);
    assert.equal(Object.keys(metadata.fields).length, 47);
    assert.deepEqual(Object.keys(metadata.fields).sort(), [...CATALOG_WORKBOOK_HEADERS].sort());
    assert.deepEqual(metadata.fields, row.sourceMetadata.fields);
    assert.equal(metadata.sourceSheet, row.sourceMetadata.sourceSheet);
    assert.equal(metadata.productionHistory.structuralCandidate, productionWorkbookCandidate(row));
    assert.equal(metadata.productionHistory.publicDisplayApproved, false);
    assert.equal(metadata.productionHistory.operationallyVerified, false);
    assert.equal(Object.hasOwn(metadata, 'stagingTest'), false);
  }
  const row = analysis.records.find(productionWorkbookCandidate);
  for (const override of [
    { sourcePublished: 0 },
    { destinationSuggested: null },
    { requiresReview: 1 },
    { services: { shipping: true } },
    { department: '' },
    { province: '' },
    { address: '1234' },
  ])
    assert.equal(productionWorkbookCandidate({ ...row, ...override }), false);
});

test('el endpoint CSV genérico no acepta extras de producción/cuarentena para saltar permisos', async () => {
  const { db, env } = fixture();
  const input = sourceRecord();
  const record = {
    transportista: 'shalom',
    id_agencia: 'synthetic-csv',
    origen_identificador: 'local_rutanova',
    nombre_agencia: input.nombre_agencia,
    departamento: input.departamento,
    provincia: input.provincia,
    distrito: input.distrito,
    localidad: '',
    direccion: input.direccion,
    referencia: '',
    latitud: '',
    longitud: '',
    tipo_servicio: 'envio_y_recojo',
    permite_envio: 'si',
    permite_recojo: 'si',
    estado_agencia: 'activa',
    estado_verificacion: 'verificada',
    url_fuente: input.url_fuente,
    fecha_consulta: input.fecha_consulta,
    observaciones: '',
  };
  const csv = catalogCsvText([
    CATALOG_CSV_HEADERS,
    CATALOG_CSV_HEADERS.map((header) => record[header]),
  ]);
  try {
    const options = {
      csv,
      isDemo: false,
      dryRun: true,
      productionHistory: true,
      quarantine: true,
      stagingTest: true,
      requestUrl,
    };
    const preview = await importCatalogCsv(env, 'operator', options);
    assert.equal(preview.canImport, false);
    assert.equal(preview.quarantine, false);
    assert.equal(Object.hasOwn(preview, 'productionHistory'), false);
    assert.deepEqual(preview.missingLicenses, ['shalom']);
    await assert.rejects(
      importCatalogCsv(env, 'operator', {
        ...options,
        dryRun: false,
        confirm: true,
        expectedDigest: preview.digest,
        revision: preview.revision,
      }),
      errorCode('CSV_LICENSE_REQUIRED'),
    );
    assert.equal(db.prepare('SELECT count(*) n FROM agencies').get().n, 0);
    const visibility = csvPublicVisibility(env);
    assert.equal(
      db
        .prepare('SELECT COUNT(*) n FROM agencies a WHERE a.active=1 AND ' + visibility.sql)
        .get(...visibility.values).n,
      0,
    );
    // Historical rows can be stored without a license, but that cannot publish them.
    db.exec(
      "INSERT INTO locations(id,department,province,district) VALUES('synthetic-history-location','LIMA','LIMA','MIRAFLORES')",
    );
    db.prepare(
      "INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,external_provider,source_metadata,catalog_verification,operational_status,source_url) VALUES('synthetic-history','shalom','Agencia sintética','synthetic-history-location','LIMA','LIMA','MIRAFLORES','Dirección sintética 123',1,0,'Fuente sintética','manual-csv',?,'pendiente','desconocido','https://shalom.com.pe/agencias')",
    ).run(
      JSON.stringify({
        productionHistory: {
          sha256: PRODUCTION_WORKBOOK_SHA256,
          structuralCandidate: true,
          publicDisplayApproved: true,
        },
      }),
    );
    assert.equal(
      db
        .prepare('SELECT COUNT(*) n FROM agencies a WHERE a.active=1 AND ' + visibility.sql)
        .get(...visibility.values).n,
      0,
      'Una bandera de metadata no sustituye el permiso de publicación.',
    );
  } finally {
    db.close();
  }
});
