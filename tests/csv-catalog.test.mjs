import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { analyzeCatalogCsv, catalogCsvText, CATALOG_CSV_HEADERS } from '../shared/catalog-csv.ts';
import { importCatalogCsv, csvPublicVisibility, csvLicenseGrants } from '../server/csv-catalog.ts';
import { agencyPage } from '../server/catalog.ts';
import { limaNow } from '../shared/fulfillment.ts';

const today = limaNow().date;
const record = (overrides = {}) => ({
  transportista: 'shalom',
  id_agencia: 'stable-a',
  origen_identificador: 'local_rutanova',
  nombre_agencia: 'DEMO Agencia A',
  departamento: 'LIMA',
  provincia: 'LIMA',
  distrito: '',
  localidad: 'Localidad sintética',
  direccion: 'Dirección ficticia 123',
  referencia: '',
  latitud: '',
  longitud: '',
  tipo_servicio: 'envio_y_recojo',
  permite_envio: 'si',
  permite_recojo: 'si',
  estado_agencia: 'activa',
  estado_verificacion: 'verificada',
  url_fuente: 'https://example.test/catalog.csv',
  fecha_consulta: today,
  observaciones: '',
  ...overrides,
});
const csv = (rows) =>
  catalogCsvText([
    CATALOG_CSV_HEADERS,
    ...rows.map((row) => CATALOG_CSV_HEADERS.map((h) => row[h])),
  ]);
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO user(id,name,email,created_at,updated_at) VALUES('operator','Sintético','csv@example.test',1,1)",
  );
  const prepare = (sql) => {
    let values = [];
    return {
      sql,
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
  };
  const DB = {
    prepare,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) results.push(await s.all());
        db.exec('COMMIT');
        return results;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return { db, env: { DB, ENVIRONMENT: 'development' } };
}
async function preview(f, rows, isDemo = true) {
  return importCatalogCsv(f.env, 'operator', { csv: csv(rows), isDemo, dryRun: true });
}
async function apply(f, rows, isDemo = true, previous) {
  const p = previous || (await preview(f, rows, isDemo));
  return importCatalogCsv(f.env, 'operator', {
    csv: csv(rows),
    isDemo,
    dryRun: false,
    confirm: true,
    revision: p.revision,
    expectedDigest: p.digest,
  });
}
test('CSV UTF8 BOM, delimitadores, comillas y saltos se conservan sin inventar distrito/coordenadas/servicios', () => {
  const row = record({
    nombre_agencia: 'DEMO "A", con ñ',
    referencia: 'Primera línea\nSegunda línea',
    permite_recojo: 'desconocido',
  });
  const result = analyzeCatalogCsv(csv([row]), today);
  assert.equal(result.records[0].name, row.nombre_agencia);
  assert.equal(result.records[0].reference, row.referencia);
  assert.equal(result.records[0].district, '');
  assert.equal(result.records[0].latitude, null);
  assert.equal(Object.hasOwn(result.records[0].services, 'pickup'), false);
  const semicolon =
    CATALOG_CSV_HEADERS.join(';') + '\r\n' + CATALOG_CSV_HEADERS.map((h) => record()[h]).join(';');
  assert.equal(analyzeCatalogCsv(semicolon, today).records.length, 1);
});
test('CSV rechaza fórmulas, cabeceras/fechas/coordenadas/UTF8/comillas y datos contradictorios', () => {
  for (const rows of [
    [record({ nombre_agencia: '=HYPERLINK("https://example.test")' })],
    [record({ fecha_consulta: '2026-02-30' })],
    [record({ latitud: '12' })],
    [record({ latitud: '100', longitud: '1' })],
    [record({ tipo_servicio: 'envio', permite_recojo: 'si' })],
    [record({ nombre_agencia: 'DEMO \uFFFD' })],
    [record(), record({ direccion: 'Conflicto físico 999' })],
    [record(), record({ id_agencia: 'otro-id' })],
  ])
    assert.throws(() => analyzeCatalogCsv(csv(rows), today));
  for (const value of [
    'a,a\r\n1,2',
    '"unterminated',
    csv([record()]).replace('DEMO Agencia A', '"DEMO"x'),
  ])
    assert.throws(() => analyzeCatalogCsv(value, today));
  assert.throws(() =>
    analyzeCatalogCsv(
      csv(
        Array.from({ length: 1001 }, (_, i) =>
          record({
            id_agencia: 'row-' + i,
            nombre_agencia: 'DEMO ' + i,
            direccion: 'Dirección ' + i,
          }),
        ),
      ),
      today,
    ),
  );
});
test('duplicados idénticos se consolidan sin fusionar agencias distintas de una localidad', () => {
  const result = analyzeCatalogCsv(
    csv([
      record(),
      record(),
      record({
        id_agencia: 'b',
        nombre_agencia: 'DEMO Agencia B',
        direccion: 'Otra dirección 456',
      }),
    ]),
    today,
  );
  assert.equal(result.duplicatesRemoved, 1);
  assert.equal(result.records.length, 2);
});
test('CSV importa sin APIKey, vista previa no escribe y reintento conserva IDs/cuota de revisión', async () => {
  const f = fixture();
  try {
    const rows = [
      record(),
      record({
        id_agencia: 'b',
        nombre_agencia: 'DEMO Agencia B',
        direccion: 'Otra dirección 456',
      }),
    ];
    const p = await preview(f, rows);
    assert.equal(p.canImport, true);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='manual-csv'").get()
        .n,
      0,
    );
    const first = await apply(f, rows, true, p);
    assert.equal(first.applied, true);
    const ids = f.db
      .prepare("SELECT id FROM agencies WHERE external_provider='manual-csv' ORDER BY id")
      .all();
    const repeated = await apply(f, rows);
    assert.equal(repeated.alreadyImported, true);
    assert.deepEqual(
      f.db
        .prepare("SELECT id FROM agencies WHERE external_provider='manual-csv' ORDER BY id")
        .all(),
      ids,
    );
    assert.equal(f.db.prepare('SELECT revision FROM catalog_csv_state').get().revision, 1);
  } finally {
    f.db.close();
  }
});
test('autorización comercial independiente falla cerrada, sin publicaciones por checkbox o permiso expirado', async () => {
  const f = fixture();
  try {
    const rows = [record({ url_fuente: 'https://shalom.com.pe/agencias' })];
    assert.equal((await preview(f, rows, false)).canImport, false);
    await assert.rejects(
      () => apply(f, rows, false),
      (e) => e.code === 'CSV_LICENSE_REQUIRED',
    );
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM catalog_csv_imports').get().n, 0);
    for (const value of [
      '{broken',
      'null',
      JSON.stringify({
        shalom: {
          reference: 'Permiso local sintético',
          commercialUse: true,
          storage: true,
          publicDisplay: true,
          expiresOn: '2020-01-01',
        },
      }),
      JSON.stringify({
        shalom: {
          reference: 'Permiso local sintético',
          commercialUse: true,
          storage: true,
          publicDisplay: true,
          expiresOn: '2026-99-99',
        },
      }),
    ])
      assert.deepEqual(csvLicenseGrants({ CSV_CATALOG_LICENSES: value }), {});
    f.env.CSV_CATALOG_LICENSES = JSON.stringify({
      shalom: {
        reference: 'Permiso SINTÉTICO solo para tests',
        commercialUse: true,
        storage: true,
        publicDisplay: true,
      },
    });
    assert.equal((await apply(f, rows, false)).applied, true);
    const visible = csvPublicVisibility(f.env);
    assert.equal(
      f.db
        .prepare('SELECT count(*) AS n FROM agencies a WHERE ' + visible.sql)
        .get(...visible.values).n,
      4,
    );
    const revoked = csvPublicVisibility({});
    assert.equal(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM agencies a WHERE external_provider='manual-csv' AND " +
            revoked.sql,
        )
        .get(...revoked.values).n,
      0,
    );
  } finally {
    f.db.close();
  }
});
test('despacho exclusivo, pendiente, cerrado y fuente antigua no se habilitan para recojo', async () => {
  const f = fixture();
  try {
    const rows = [
      record({
        id_agencia: 'dispatch',
        nombre_agencia: 'DEMO Solo envío',
        direccion: 'Dirección 1',
        tipo_servicio: 'envio',
        permite_recojo: 'no',
      }),
      record({
        id_agencia: 'pending',
        nombre_agencia: 'DEMO Pendiente',
        direccion: 'Dirección 2',
        estado_verificacion: 'pendiente',
      }),
      record({
        id_agencia: 'closed',
        nombre_agencia: 'DEMO Cerrada',
        direccion: 'Dirección 3',
        estado_agencia: 'cerrada',
      }),
      record({
        id_agencia: 'old',
        nombre_agencia: 'DEMO Antigua',
        direccion: 'Dirección 4',
        fecha_consulta: '2020-01-01',
      }),
    ];
    const result = await apply(f, rows);
    assert.equal(result.activeRecords, 0);
    assert.equal(
      f.db
        .prepare("SELECT sum(active) AS n FROM agencies WHERE external_provider='manual-csv'")
        .get().n,
      0,
    );
  } finally {
    f.db.close();
  }
});
test('actualización conserva historial/IDs, no borra ausentes y cierra sin eliminar agencia referenciada', async () => {
  const f = fixture();
  try {
    await apply(f, [
      record(),
      record({ id_agencia: 'b', nombre_agencia: 'DEMO B', direccion: 'Dirección B' }),
    ]);
    const id = f.db.prepare("SELECT id FROM agencies WHERE external_id='stable-a'").get().id;
    f.db.exec(
      "INSERT INTO tenants(id,name,slug,phone)VALUES('tenant','Sintético','synthetic','999111222'); INSERT INTO subscriptions(tenant_id,plan_id)VALUES('tenant','gratis')",
    );
    f.db
      .prepare(
        "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash)VALUES('history','tenant','RN-CSV-HISTORY','Sintético','999222333','LIMA','LIMA','','shalom',?,'test','key','hash')",
      )
      .run(id);
    await apply(f, [
      record({
        nombre_agencia: 'DEMO Nombre actualizado',
        direccion: 'Dirección nueva',
        estado_agencia: 'cerrada',
      }),
    ]);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='manual-csv'").get()
        .n,
      2,
    );
    assert.equal(
      f.db.prepare('SELECT id FROM agencies WHERE external_id=?').get('stable-a').id,
      id,
    );
    assert.equal(f.db.prepare('SELECT active FROM agencies WHERE id=?').get(id).active, 0);
    const s = f.db
      .prepare("SELECT agency_name_snapshot,agency_id FROM shipments WHERE id='history'")
      .get();
    assert.equal(s.agency_name_snapshot, 'DEMO Agencia A');
    assert.equal(s.agency_id, id);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});
test('revisiones obsoletas rechazan sobrescritura silenciosa y una fila inválida revierte todo el lote', async () => {
  const f = fixture();
  try {
    const first = [record()],
      second = [record({ nombre_agencia: 'DEMO Segunda versión' })];
    const p1 = await preview(f, first),
      p2 = await preview(f, second);
    await apply(f, first, true, p1);
    await assert.rejects(
      () => apply(f, second, true, p2),
      (e) => e.code === 'CSV_REVISION_CONFLICT',
    );
    f.db.exec(
      "CREATE TRIGGER csv_failure BEFORE INSERT ON agencies WHEN NEW.name='DEMO rollback' BEGIN SELECT RAISE(ABORT,'synthetic_failure'); END",
    );
    const rows = [
      record({ id_agencia: 'ok', nombre_agencia: 'DEMO válida', direccion: 'Otra A' }),
      record({ id_agencia: 'bad', nombre_agencia: 'DEMO rollback', direccion: 'Otra B' }),
    ];
    await assert.rejects(
      () => apply(f, rows),
      (e) => e.code === 'CSV_TRANSACTION_FAILED',
    );
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM agencies WHERE external_id IN('ok','bad')").get().n,
      0,
    );
    assert.equal(f.db.prepare('SELECT revision FROM catalog_csv_state').get().revision, 1);
  } finally {
    f.db.close();
  }
});
test('búsqueda por localidad respeta transportistas habilitados, estado y licencia en producción', async () => {
  const f = fixture();
  try {
    await apply(f, [record({ url_fuente: 'https://example.test/catalog.csv' })]);
    const context = {
      env: f.env,
      req: { query: (key) => ({ carrierId: 'shalom', q: 'sintética', browse: '1' })[key] },
    };
    assert.equal((await agencyPage(context, ['shalom'], false, true)).total, 1);
    assert.equal((await agencyPage(context, ['marvisur'], false, true)).total, 0);
    f.env.ENVIRONMENT = 'production';
    assert.equal((await agencyPage(context, ['shalom'], false, true)).total, 0);
  } finally {
    f.db.close();
  }
});

test('vista previa detecta cambios de metadatos y una nueva autorización permite reimportar sin duplicar IDs', async () => {
  const f = fixture();
  try {
    const rows = [
      record({ url_fuente: 'https://shalom.com.pe/agencias', distrito: 'Distrito sintético' }),
    ];
    f.env.CSV_CATALOG_LICENSES = JSON.stringify({
      shalom: {
        reference: 'Permiso sintético versión uno',
        commercialUse: true,
        storage: true,
        publicDisplay: true,
      },
    });
    await apply(f, rows, false);
    const id = f.db
      .prepare("SELECT id FROM agencies WHERE external_provider='manual-csv'")
      .get().id;
    const changed = [{ ...rows[0], referencia: 'Nueva referencia sintética' }];
    const p = await preview(f, changed, false);
    assert.equal(p.changes.updated, 1);
    await apply(f, changed, false, p);
    f.env.CSV_CATALOG_LICENSES = JSON.stringify({
      shalom: {
        reference: 'Permiso sintético versión dos',
        commercialUse: true,
        storage: true,
        publicDisplay: true,
      },
    });
    const renewed = await apply(f, changed, false);
    assert.equal(renewed.applied, true);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='manual-csv'").get()
        .n,
      1,
    );
    const saved = f.db
      .prepare('SELECT id,license_reference,agency_reference FROM agencies WHERE id=?')
      .get(id);
    assert.equal(saved.license_reference, 'Permiso sintético versión dos');
    assert.equal(saved.agency_reference, 'Nueva referencia sintética');
    const old = [{ ...rows[0], fecha_consulta: '2020-01-01' }];
    const stale = await preview(f, old, false);
    assert.equal(stale.byCarrier[0].pendingReview, 1);
    assert.equal(stale.activeRecords, 0);
  } finally {
    f.db.close();
  }
});

test('nombres y direcciones iguales en ubicaciones distintas mantienen agencias independientes', async () => {
  const f = fixture();
  try {
    const rows = [
      record({ distrito: 'MIRAFLORES' }),
      record({
        id_agencia: 'region-b',
        departamento: 'AREQUIPA',
        provincia: 'AREQUIPA',
        distrito: 'CERCADO',
      }),
    ];
    assert.equal(analyzeCatalogCsv(csv(rows), today).records.length, 2);
    await apply(f, rows);
    const updated = await preview(f, [{ ...rows[0], referencia: 'Referencia actualizada' }]);
    assert.equal(updated.changes.updated, 1);
    await apply(f, [{ ...rows[0], referencia: 'Referencia actualizada' }], true, updated);
    assert.equal(
      f.db.prepare("SELECT count(*) AS n FROM agencies WHERE external_provider='manual-csv'").get()
        .n,
      2,
    );
  } finally {
    f.db.close();
  }
});

test('CSV ignora propiedades runtime de cuarentena y no permite omitir licencia en producción', async () => {
  const f = fixture();
  try {
    f.env.ENVIRONMENT = 'production';
    const options = {
      csv: csv([
        record({
          nombre_agencia: 'Agencia sintética de prueba',
          url_fuente: 'https://shalom.com.pe/agencias',
        }),
      ]),
      isDemo: false,
      dryRun: true,
      quarantine: true,
      requestUrl: 'http://127.0.0.1:8999',
    };
    const p = await importCatalogCsv(f.env, 'operator', options);
    assert.equal(p.quarantine, false);
    assert.equal(p.canImport, false);
    assert.deepEqual(p.missingLicenses, ['shalom']);
    await assert.rejects(
      importCatalogCsv(f.env, 'operator', {
        ...options,
        dryRun: false,
        confirm: true,
        revision: p.revision,
        expectedDigest: p.digest,
      }),
      { code: 'CSV_LICENSE_REQUIRED' },
    );
    assert.equal(
      f.db.prepare("SELECT count(*) n FROM agencies WHERE external_provider='manual-csv'").get().n,
      0,
    );
    assert.equal(f.db.prepare('SELECT count(*) n FROM catalog_csv_imports').get().n, 0);
  } finally {
    f.db.close();
  }
});
