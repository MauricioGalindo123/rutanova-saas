import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import {
  sourceRecord,
  workbookBytes,
  largeSyntheticCatalogue,
} from './helpers/catalog-workbook.mjs';
import { readCatalogWorkbook, readAgencyWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook, workbookDate } from '../shared/catalog-workbook.ts';
import {
  importCatalogWorkbook,
  importCatalogCsv,
  csvPublicVisibility,
  workbookQuarantineAvailable,
} from '../server/csv-catalog.ts';
import { CATALOG_CSV_HEADERS, catalogCsvText } from '../shared/catalog-csv.ts';
import { limaNow } from '../shared/fulfillment.ts';
const today = limaNow().date;
const record = (o = {}) => sourceRecord({ fecha_consulta: today, ...o });
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,created_at,updated_at) VALUES('operator','Sintético','workbook@example.test',1,1)",
  );
  let fail = false;
  const parameterBytes = [];
  const prepare = (sql) => {
    let values = [];
    return {
      bind(...v) {
        values = v;
        for (const item of v)
          if (typeof item === 'string') parameterBytes.push(Buffer.byteLength(item));
        return this;
      },
      async first() {
        return db.prepare(sql).get(...values) || null;
      },
      async all() {
        if (fail && sql.startsWith('INSERT INTO agencies')) throw Error('SIMULATED_ROLLBACK');
        return { results: db.prepare(sql).all(...values) };
      },
    };
  };
  const env = {
    ENVIRONMENT: 'development',
    DB: {
      prepare,
      async batch(statements) {
        db.exec('BEGIN');
        try {
          const result = [];
          for (const s of statements) result.push(await s.all());
          db.exec('COMMIT');
          return result;
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
  };
  return {
    db,
    env,
    parameterBytes,
    fail() {
      fail = true;
    },
  };
}
const opts = { isDemo: false, dryRun: true, quarantine: true, requestUrl: 'http://127.0.0.1:8999' };
async function apply(f, bytes, options = opts) {
  const p = await importCatalogWorkbook(f.env, 'operator', bytes, options);
  return importCatalogWorkbook(f.env, 'operator', bytes, {
    ...options,
    dryRun: false,
    confirm: true,
    revision: p.revision,
    expectedDigest: p.digest,
  });
}
function visible(f) {
  const v = csvPublicVisibility(f.env);
  return f.db
    .prepare(
      "SELECT a.external_id FROM agencies a WHERE a.active=1 AND a.external_provider='manual-csv' AND " +
        v.sql +
        ' ORDER BY a.external_id',
    )
    .all(...v.values)
    .map((r) => r.external_id);
}
test('libro con tres hojas conserva47campos, null y calendario1900/1904; Guia no ejecuta fórmulas', () => {
  const bytes = workbookBytes({
    published: [
      record({
        fecha_consulta: '46333',
        telefono: '+51 000000000',
        cobertura_o_restricciones: '- Texto publicado',
        ubigeo_fuente: '010101',
      }),
    ],
  });
  const book = readCatalogWorkbook(bytes),
    a = analyzeCatalogWorkbook(book, '2026-11-07');
  assert.equal(book.tables.find((t) => t.name === 'Guia').formulaCells, 1);
  assert.equal(a.records.length, 1);
  assert.equal(a.records[0].consultedAt, '2026-11-07');
  assert.equal(a.records[0].sourceMetadata.fields.ubigeo_fuente, '010101');
  assert.equal(a.records[0].sourceMetadata.fields.telefono, '+51 000000000');
  assert.equal(a.records[0].sourceMetadata.fields.correo, null);
  assert.equal(workbookDate('44871', true), '2026-11-07');
  assert.throws(() => workbookDate('60', false));
  assert.throws(() => readAgencyWorkbook(bytes), /columnas/);
});
test('fórmulas en datos, flags inválidos, fechas futuras y hojas alteradas se rechazan', () => {
  assert.throws(
    () => readCatalogWorkbook(workbookBytes({ published: [record()], dataFormula: true })),
    /fórmulas/,
  );
  for (const row of [
    record({ permite_recojo: 'yes' }),
    record({ fecha_consulta: '2999-01-01' }),
    record({ coordenadas_disponibles: '0' }),
    record({ latitud: '', longitud: '', coordenadas_disponibles: '1' }),
  ])
    assert.throws(() =>
      analyzeCatalogWorkbook(readCatalogWorkbook(workbookBytes({ published: [row] })), today),
    );
  const book = readCatalogWorkbook(workbookBytes());
  book.tables[0].name = 'ALTERADA';
  assert.throws(() => analyzeCatalogWorkbook(book, today));
});
test('IDs duplicados idénticos se consolidan; datos/metadatos distintos para el mismo ID fallan', () => {
  const row = record();
  assert.equal(
    analyzeCatalogWorkbook(readCatalogWorkbook(workbookBytes({ published: [row, row] })), today)
      .duplicatesRemoved,
    1,
  );
  for (const changed of [
    record({ telefono: '999000000' }),
    record({ direccion: 'Otra dirección sintética' }),
  ])
    assert.throws(
      () =>
        analyzeCatalogWorkbook(
          readCatalogWorkbook(workbookBytes({ published: [row, changed] })),
          today,
        ),
      /contradictori/,
    );
});
test('libro760 sintético importa en una sola transacción, exactos704/56/680/676, sin publicación ni licencia fingida', async () => {
  const f = fixture();
  try {
    const bytes = workbookBytes(largeSyntheticCatalogue());
    const p = await importCatalogWorkbook(f.env, 'operator', bytes, opts);
    assert.equal(p.uniqueRecords, 760);
    assert.equal(p.activeRecords, 0);
    assert.equal(p.workbookSummary.published, 704);
    assert.equal(p.workbookSummary.unpublished, 56);
    assert.equal(p.workbookSummary.suggested, 680);
    assert.equal(p.workbookSummary.candidateDestinations, 676);
    assert.equal(p.workbookSummary.requiresReview, 66);
    assert.deepEqual(
      p.workbookSummary.byCarrier.map((r) => [r.carrierId, r.records, r.candidateDestinations]),
      [
        ['shalom', 565, 499],
        ['marvisur', 195, 177],
      ],
    );
    assert.equal(
      f.db.prepare("SELECT count(*) n FROM agencies WHERE external_provider='manual-csv'").get().n,
      0,
    );
    const result = await apply(f, bytes);
    assert.equal(result.applied, true);
    const actual = f.db
      .prepare(
        "SELECT count(*) n,sum(active) active,sum(is_demo) demos,sum(license_reference IS NULL) unlicensed,sum(catalog_verification='pendiente') pending FROM agencies WHERE external_provider='manual-csv'",
      )
      .get();
    assert.deepEqual({ ...actual }, { n: 760, active: 0, demos: 0, unlicensed: 760, pending: 760 });
    assert.deepEqual(visible(f), []);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.ok(Math.max(...f.parameterBytes) < 500001);
    assert.equal((await apply(f, bytes)).alreadyImported, true);
    assert.equal(f.db.prepare('SELECT revision FROM catalog_csv_state').get().revision, 1);
  } finally {
    f.db.close();
  }
});
test('cuarentena bloqueada fuera de loopback/desarrollo y modoDEMO no acepta catálogo real', async () => {
  const f = fixture();
  try {
    const bytes = workbookBytes({
      published: [
        record({ nombre_agencia: 'Agencia fuente', url_fuente: 'https://shalom.com.pe/agencias' }),
      ],
    });
    assert.equal(workbookQuarantineAvailable(f.env, 'https://external.example.test'), false);
    for (const override of [
      { requestUrl: 'https://external.example.test' },
      { isDemo: true },
      { requestUrl: 'http://127.0.0.1.evil.test' },
    ])
      await assert.rejects(
        importCatalogWorkbook(f.env, 'operator', bytes, { ...opts, ...override }),
        { code: 'WORKBOOK_QUARANTINE_FORBIDDEN' },
      );
    f.env.ENVIRONMENT = 'production';
    await assert.rejects(importCatalogWorkbook(f.env, 'operator', bytes, opts), {
      code: 'WORKBOOK_QUARANTINE_FORBIDDEN',
    });
    f.env.ENVIRONMENT = 'development';
    await assert.rejects(
      importCatalogWorkbook(f.env, 'operator', bytes, { isDemo: true, dryRun: true }),
      { code: 'CSV_SYNTHETIC_REQUIRED' },
    );
    const p = await importCatalogWorkbook(f.env, 'operator', bytes, {
      isDemo: false,
      dryRun: true,
    });
    assert.equal(p.canImport, false);
    assert.deepEqual(p.missingLicenses, ['shalom']);
    await assert.rejects(
      importCatalogWorkbook(f.env, 'operator', bytes, {
        isDemo: false,
        dryRun: false,
        confirm: true,
        revision: p.revision,
        expectedDigest: p.digest,
      }),
      { code: 'CSV_LICENSE_REQUIRED' },
    );
  } finally {
    f.db.close();
  }
});
test('sintéticas candidatas seleccionables excluyen revisión, sóloenvío y no publicadas; CSVlegacy no borra exclusiones', async () => {
  const f = fixture();
  try {
    const rows = [
      record({ id_agencia: 'eligible' }),
      record({
        id_agencia: 'review',
        nombre_agencia: 'DEMO Revisión',
        direccion: 'Dirección revisión123',
        requiere_revision: '1',
      }),
      record({
        id_agencia: 'dispatch',
        nombre_agencia: 'DEMO Sólo envío',
        direccion: 'Dirección envío123',
        permite_recojo: '0',
        seleccion_destino_sugerida: '0',
      }),
    ];
    const unpublished = record({
      id_agencia: 'hidden',
      nombre_agencia: 'DEMO Oculta',
      direccion: 'Dirección oculta123',
      visible_en_directorio: '1',
      requiere_revision: '0',
    });
    const bytes = workbookBytes({ published: rows, unpublished: [unpublished] });
    await apply(f, bytes, { isDemo: true, dryRun: true });
    assert.deepEqual(visible(f), ['eligible']);
    const hidden = f.db
      .prepare(
        "SELECT source_published,requires_review,source_metadata FROM agencies WHERE external_id='hidden'",
      )
      .get();
    assert.equal(hidden.source_published, 0);
    assert.equal(hidden.requires_review, 1);
    assert.equal(JSON.parse(hidden.source_metadata).fields.visible_en_directorio, '1');
    const normalized = analyzeCatalogWorkbook(readCatalogWorkbook(bytes), today);
    const legacyCsv = normalized.csv;
    const p = await importCatalogCsv(f.env, 'operator', {
      csv: legacyCsv,
      isDemo: true,
      dryRun: true,
    });
    await importCatalogCsv(f.env, 'operator', {
      csv: legacyCsv,
      isDemo: true,
      dryRun: false,
      confirm: true,
      revision: p.revision,
      expectedDigest: p.digest,
    });
    assert.deepEqual(visible(f), ['eligible']);
    assert.equal(
      JSON.parse(
        f.db.prepare("SELECT source_metadata FROM agencies WHERE external_id='hidden'").get()
          .source_metadata,
      ).sourceSheet,
      'No_publicadas',
    );
  } finally {
    f.db.close();
  }
});
test('metadata/hora cambiada actualiza IDs estables, revisión antigua se rechaza y falloSQL revierte lote', async () => {
  const f = fixture();
  try {
    const bytes = workbookBytes({ published: [record()] });
    await apply(f, bytes);
    const first = f.db
      .prepare("SELECT id FROM agencies WHERE external_id='shalom_demo_1'")
      .get().id;
    const changed = workbookBytes({
      published: [record({ horario_atencion: 'Horario sintético actualizado' })],
    });
    const p = await importCatalogWorkbook(f.env, 'operator', changed, opts);
    const another = workbookBytes({
      published: [
        record({ id_agencia: 'new-2', nombre_agencia: 'DEMO Dos', direccion: 'Otra dirección123' }),
      ],
    });
    await apply(f, another);
    await assert.rejects(
      importCatalogWorkbook(f.env, 'operator', changed, {
        ...opts,
        dryRun: false,
        confirm: true,
        revision: p.revision,
        expectedDigest: p.digest,
      }),
      { code: 'CSV_REVISION_CONFLICT' },
    );
    const updated = await apply(f, changed);
    assert.equal(updated.applied, true);
    assert.equal(
      f.db.prepare("SELECT id FROM agencies WHERE external_id='shalom_demo_1'").get().id,
      first,
    );
    assert.equal(
      JSON.parse(
        f.db.prepare('SELECT source_metadata FROM agencies WHERE id=?').get(first).source_metadata,
      ).fields.horario_atencion,
      'Horario sintético actualizado',
    );
    const count = f.db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n;
    f.fail();
    await assert.rejects(
      apply(
        f,
        workbookBytes({
          published: [
            record({
              id_agencia: 'fail-3',
              nombre_agencia: 'DEMO Tres',
              direccion: 'Tercera dirección123',
            }),
          ],
        }),
      ),
      { code: 'CSV_TRANSACTION_FAILED' },
    );
    assert.equal(f.db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n, count);
    assert.equal(
      f.db.prepare("SELECT count(*) n FROM agencies WHERE external_id='fail-3'").get().n,
      0,
    );
  } finally {
    f.db.close();
  }
});

test('actualización XLSX conserva snapshots históricos y agencia referenciada aunque deje de ser seleccionable', async () => {
  const f = fixture();
  try {
    await apply(f, workbookBytes({ published: [record()] }), { isDemo: true, dryRun: true });
    const agency = f.db
      .prepare("SELECT id FROM agencies WHERE external_id='shalom_demo_1'")
      .get().id;
    f.db.exec(
      "INSERT INTO tenants(id,name,slug,phone)VALUES('history-tenant','Empresa sintética','history-tenant','000000000'); INSERT INTO subscriptions(tenant_id,plan_id)VALUES('history-tenant','gratis')",
    );
    f.db
      .prepare(
        "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash)VALUES('workbook-history','history-tenant','RN-WORKBOOK-HISTORY','Persona sintética','000000000','LIMA','LIMA','MIRAFLORES','shalom',?,'synthetic','history-key','history-hash')",
      )
      .run(agency);
    const before = f.db
      .prepare(
        "SELECT agency_id,agency_name_snapshot,agency_address_snapshot FROM shipments WHERE id='workbook-history'",
      )
      .get();
    await apply(
      f,
      workbookBytes({
        published: [
          record({
            nombre_agencia: 'DEMO Actualizada',
            direccion: 'Dirección sintética nueva456',
            requiere_revision: '1',
          }),
        ],
      }),
      { isDemo: true, dryRun: true },
    );
    assert.deepEqual(
      f.db
        .prepare(
          "SELECT agency_id,agency_name_snapshot,agency_address_snapshot FROM shipments WHERE id='workbook-history'",
        )
        .get(),
      before,
    );
    assert.equal(f.db.prepare('SELECT active FROM agencies WHERE id=?').get(agency).active, 0);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});
