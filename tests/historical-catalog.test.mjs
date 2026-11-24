import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  publishHistoricalCatalog,
  registerHistoricalCatalogPublication,
} from '../server/historical-catalog.ts';
import { csvPublicVisibility } from '../server/csv-catalog.ts';
import { agencyPage, getCarriers } from '../server/catalog.ts';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook } from '../shared/catalog-workbook.ts';
import { productionWorkbookMetadata } from '../server/production-workbook.ts';
import { limaNow } from '../shared/fulfillment.ts';
import { largeSyntheticCatalogue, workbookBytes } from './helpers/catalog-workbook.mjs';

// These are invented unit-test records, never the private historical workbook or real permissions.
const requestUrl = 'https://app.rutanova.org.pe/api/admin/catalog/workbook/publication';
const syntheticPermission = (carrier, overrides = {}) => ({
  reference: 'Permiso sintético de almacenamiento y exhibición para ' + carrier,
  commercialUse: true,
  storage: true,
  publicDisplay: true,
  ...overrides,
});
const grants = (carriers = ['shalom', 'marvisur']) =>
  JSON.stringify(
    Object.fromEntries(carriers.map((carrier) => [carrier, syntheticPermission(carrier)])),
  );
const syntheticRows = analyzeCatalogWorkbook(
  readCatalogWorkbook(workbookBytes(largeSyntheticCatalogue())),
  limaNow().date,
).records;

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort()) {
    db.exec(readFileSync(new URL('../migrations-production/' + file, import.meta.url), 'utf8'));
  }
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,role,created_at,updated_at) VALUES('operator','Operador sintético','operator@example.test',1,'superadmin',1,1),('admin','Administrador sintético','admin@example.test',1,'user',1,1); INSERT INTO locations(id,department,province,district) VALUES('synthetic-location','LIMA','LIMA','MIRAFLORES'); INSERT INTO tenants(id,name,slug,phone) VALUES('business','Negocio sintético','historical-unit','999222333'); INSERT INTO memberships(id,user_id,tenant_id,role) VALUES('membership','admin','business','admin'); INSERT INTO subscriptions(tenant_id,plan_id) VALUES('business','pro')",
  );
  const insert = db.prepare(
    "INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,external_provider,external_id,services,source_url,consulted_at,catalog_verification,operational_status,source_metadata,source_published,destination_suggested,requires_review) VALUES(?,?,?,?,?,?,?,?,0,0,?,?,?,?,?,?,'pendiente','desconocido',?,?,?,?)",
  );
  db.exec('BEGIN');
  for (const [index, row] of syntheticRows.entries()) {
    insert.run(
      'history-' + String(index).padStart(3, '0'),
      row.carrierId,
      row.name,
      'synthetic-location',
      row.department,
      row.province,
      row.district,
      row.address,
      'Directorio sintético en cuarentena',
      'manual-csv',
      row.externalId,
      JSON.stringify(row.services),
      row.carrierId === 'shalom'
        ? 'https://shalom.com.pe/agencias'
        : 'https://expresomarvisur.com/directorio',
      row.consultedAt,
      JSON.stringify(productionWorkbookMetadata(row)),
      row.sourcePublished,
      row.destinationSuggested,
      row.requiresReview,
    );
  }
  db.exec('COMMIT');
  let beforeBatch;
  let failAfterAgencyUpdate = false;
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
          if (failAfterAgencyUpdate && sql.startsWith('UPDATE catalog_csv_state'))
            throw Error('SYNTHETIC_TRANSACTION_FAILURE');
          const statement = db.prepare(sql);
          const results = statement.columns().length
            ? statement.all(...values)
            : (statement.run(...values), []);
          return {
            results,
            success: true,
            meta: { changes: db.prepare('SELECT changes() n').get().n },
          };
        },
      };
    },
    async batch(statements) {
      if (beforeBatch) {
        const hook = beforeBatch;
        beforeBatch = undefined;
        hook();
      }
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
  const env = {
    DB,
    ENVIRONMENT: 'production',
    APP_ORIGIN: 'https://app.rutanova.org.pe',
    PRODUCTION_HISTORICAL_CATALOG: 'true',
  };
  const preview = (carriers) =>
    publishHistoricalCatalog(env, 'operator', { dryRun: true, requestUrl, carriers });
  const apply = async (carriers, previewResult) => {
    const p = previewResult || (await preview(carriers));
    return publishHistoricalCatalog(env, 'operator', {
      dryRun: false,
      confirm: true,
      requestUrl,
      carriers,
      expectedDigest: p.digest,
      revision: p.revision,
    });
  };
  const visible = () => {
    const visibility = csvPublicVisibility(env, 'business');
    return db
      .prepare(
        'SELECT a.id,a.carrier_id FROM agencies a WHERE a.active=1 AND ' +
          visibility.sql +
          ' ORDER BY a.id',
      )
      .all(...visibility.values);
  };
  const state = () => ({
    agencies: db.prepare('SELECT * FROM agencies ORDER BY id').all(),
    runs: db.prepare('SELECT * FROM catalog_publication_runs ORDER BY id').all(),
    audit: db.prepare('SELECT * FROM audit_events ORDER BY id').all(),
    revision: db.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').get().revision,
  });
  return {
    db,
    env,
    preview,
    apply,
    visible,
    state,
    beforeBatch(fn) {
      beforeBatch = fn;
    },
    failBatch() {
      failAfterAgencyUpdate = true;
    },
  };
}
const code = (expected) => (error) => error?.code === expected;

test('760 registros técnicos no se publican por ser importados; una licencia completa sigue siendo necesaria', async () => {
  const f = fixture();
  try {
    const before = f.state(),
      preview = await f.preview();
    assert.equal(preview.records, 760);
    assert.equal(preview.structuralCandidates, 676);
    assert.equal(preview.blockedByData, 84);
    assert.equal(preview.publishable, 0);
    assert.equal(preview.physicalVisitsRequired, false);
    assert.equal(preview.operationallyVerified, false);
    assert.equal(preview.sourceComplete, true);
    assert.equal(preview.canPublish, false);
    assert.deepEqual(preview.missingLicenses, ['shalom', 'marvisur']);
    await assert.rejects(f.apply(undefined, preview), code('CSV_LICENSE_REQUIRED'));
    for (const incomplete of [
      { storage: false },
      { publicDisplay: false },
      { commercialUse: false },
      { reference: 'corto' },
      { expiresOn: '2020-01-01' },
    ]) {
      f.env.CSV_CATALOG_LICENSES = JSON.stringify({
        shalom: syntheticPermission('shalom', incomplete),
      });
      assert.equal((await f.preview(['shalom'])).canPublish, false);
      await assert.rejects(f.apply(['shalom']), code('CSV_LICENSE_REQUIRED'));
    }
    assert.deepEqual(f.visible(), []);
    assert.deepEqual(f.state(), before);
  } finally {
    f.db.close();
  }
});

test('publicación masiva habilita 676 candidatas y conserva 84 excluidas, 760 IDs y la incertidumbre operativa', async () => {
  const f = fixture();
  try {
    f.env.CSV_CATALOG_LICENSES = grants();
    const before = f.state().agencies;
    const p = await f.preview(),
      result = await f.apply(undefined, p);
    assert.equal(result.applied, true);
    assert.equal(result.publishable, 676);
    assert.equal(result.operationallyVerified, false);
    assert.equal(f.visible().length, 676);
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM agencies WHERE active=0').get().n, 84);
    const after = f.state().agencies;
    assert.deepEqual(
      after.map((row) => row.id),
      before.map((row) => row.id),
    );
    for (const [index, row] of after.entries()) {
      assert.equal(row.catalog_verification, 'pendiente');
      assert.equal(row.operational_status, 'desconocido');
      const metadata = JSON.parse(row.source_metadata),
        original = JSON.parse(before[index].source_metadata);
      assert.equal(metadata.productionHistory.operationallyVerified, false);
      assert.equal(metadata.productionHistory.publicDisplayApproved, Boolean(row.active));
      assert.deepEqual(metadata.fields, original.fields);
      assert.equal(Object.keys(metadata.fields).length, 47);
      for (const column of [
        'external_id',
        'carrier_id',
        'name',
        'address',
        'department',
        'province',
        'district',
        'source_published',
        'destination_suggested',
        'requires_review',
      ])
        assert.equal(row[column], before[index][column]);
    }
    assert.equal((await getCarriers(f.env, ['shalom'], false, 'business'))[0].id, 'shalom');
    assert.equal((await getCarriers(f.env, ['marvisur'], false, 'business'))[0].id, 'marvisur');
    const context = (query) => ({ env: f.env, req: { query: (key) => query[key] } });
    assert.equal(
      (
        await agencyPage(
          context({ carrierId: 'shalom', browse: '1', q: 'miraflores' }),
          ['shalom'],
          false,
          true,
          undefined,
          'business',
        )
      ).total,
      499,
    );
    assert.equal(
      (
        await agencyPage(
          context({ carrierId: 'marvisur', browse: '1' }),
          ['shalom'],
          false,
          true,
          undefined,
          'business',
        )
      ).total,
      0,
    );
    assert.equal(
      (
        await agencyPage(
          context({ carrierId: 'marvisur', browse: '1' }),
          ['marvisur'],
          false,
          true,
          undefined,
          'business',
        )
      ).total,
      177,
    );
    const savedState = f.state();
    const again = await f.apply();
    assert.equal(again.alreadyApplied, true);
    assert.equal(again.applied, false);
    assert.equal(again.publicationId, result.publicationId);
    assert.deepEqual(f.state(), savedState);
    const event = JSON.parse(savedState.audit[0].metadata);
    assert.equal(event.physicalVerificationClaimed, false);
    assert.equal(event.published, 676);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('permisos por transportista independientes; revocación o vencimiento ocultan destinos sin borrar historial', async () => {
  const f = fixture();
  try {
    f.env.CSV_CATALOG_LICENSES = grants(['shalom']);
    const p = await f.preview(['shalom']);
    assert.equal(p.records, 565);
    assert.equal(p.publishable, 499);
    await f.apply(['shalom'], p);
    assert.equal(f.visible().length, 499);
    assert.equal(f.visible().filter((row) => row.carrier_id === 'marvisur').length, 0);
    f.env.CSV_CATALOG_LICENSES = grants();
    await f.apply(['marvisur']);
    assert.equal(f.visible().length, 676);
    const id = f.visible().find((row) => row.carrier_id === 'shalom').id;
    f.db
      .prepare(
        "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash) VALUES('historic-order','business','RN-SYNTHETIC-HISTORY','Prueba sintética','999222333','LIMA','LIMA','MIRAFLORES','shalom',?,'synthetic','synthetic-history-key','synthetic')",
      )
      .run(id);
    const order = f.db.prepare("SELECT * FROM shipments WHERE id='historic-order'").get();
    f.env.CSV_CATALOG_LICENSES = grants(['marvisur']);
    assert.equal(f.visible().length, 177);
    assert.ok(f.visible().every((row) => row.carrier_id === 'marvisur'));
    f.env.CSV_CATALOG_LICENSES = JSON.stringify({
      shalom: syntheticPermission('shalom', {
        reference: 'Permiso distinto que no coincide con la publicación',
      }),
      marvisur: syntheticPermission('marvisur', { expiresOn: '2020-01-01' }),
    });
    assert.deepEqual(f.visible(), []);
    f.db
      .prepare(
        "UPDATE agencies SET name='Nombre modificado sintético',address='Nueva dirección sintética 456' WHERE id=?",
      )
      .run(id);
    assert.deepEqual(
      f.db.prepare("SELECT * FROM shipments WHERE id='historic-order'").get(),
      order,
    );
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM agencies').get().n, 760);
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM catalog_publication_runs').get().n, 2);
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('origen, propósito y superadministrador verificado son requisitos reales antes de preparar la publicación', async () => {
  const f = fixture();
  try {
    const options = { dryRun: true, requestUrl };
    await assert.rejects(
      publishHistoricalCatalog(f.env, 'admin', options),
      code('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'),
    );
    await assert.rejects(
      publishHistoricalCatalog(
        { ...f.env, PRODUCTION_HISTORICAL_CATALOG: 'false' },
        'operator',
        options,
      ),
      code('WORKBOOK_PRODUCTION_FORBIDDEN'),
    );
    for (const origin of [
      'https://rutanova-staging.tiendamm.workers.dev',
      'https://rutanova-demo.rutanova-saas.workers.dev',
      'http://app.rutanova.org.pe',
      'https://app.rutanova.org.pe.evil.test',
    ])
      await assert.rejects(
        publishHistoricalCatalog(f.env, 'operator', {
          ...options,
          requestUrl: origin + '/api/admin/catalog/workbook/publication',
        }),
        code('WORKBOOK_PRODUCTION_FORBIDDEN'),
      );
    f.db.exec("UPDATE user SET email_verified=0 WHERE id='operator'");
    await assert.rejects(f.preview(), code('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'));
    f.db.exec("UPDATE user SET email_verified=1 WHERE id='operator'; DELETE FROM production_meta");
    await assert.rejects(f.preview(), code('WORKBOOK_PRODUCTION_CONTEXT_REQUIRED'));
    assert.equal(f.state().runs.length, 0);
    assert.equal(f.visible().length, 0);
  } finally {
    f.db.close();
  }
});

test('fuente incompleta, cambios posteriores a la vista previa y confirmación ausente no publican', async () => {
  const f = fixture();
  try {
    f.env.CSV_CATALOG_LICENSES = grants();
    const p = await f.preview();
    await assert.rejects(
      publishHistoricalCatalog(f.env, 'operator', {
        dryRun: false,
        requestUrl,
        revision: p.revision,
        expectedDigest: p.digest,
      }),
      code('CSV_PREVIEW_REQUIRED'),
    );
    f.db.exec("UPDATE agencies SET address='Otra dirección sintética 789' WHERE id='history-000'");
    await assert.rejects(f.apply(undefined, p), code('CSV_PREVIEW_REQUIRED'));
    const fresh = await f.preview();
    f.env.CSV_CATALOG_LICENSES = JSON.stringify({
      shalom: syntheticPermission('shalom', {
        reference: 'Otro permiso sintético íntegro para Shalom',
      }),
      marvisur: syntheticPermission('marvisur'),
    });
    await assert.rejects(f.apply(undefined, fresh), code('CSV_PREVIEW_REQUIRED'));
    f.db.exec("DELETE FROM agencies WHERE id='history-000'");
    const incomplete = await f.preview();
    assert.equal(incomplete.sourceComplete, false);
    assert.equal(incomplete.canPublish, false);
    await assert.rejects(f.apply(undefined, incomplete), code('HISTORICAL_SOURCE_INCOMPLETE'));
    assert.equal(f.state().runs.length, 0);
    assert.equal(f.visible().length, 0);
  } finally {
    f.db.close();
  }
});

test('revisión, rol y propósito se revalidan dentro del lote; el fallo transaccional conserva todas las agencias', async () => {
  for (const mutation of [
    'UPDATE catalog_csv_state SET revision=revision+1 WHERE id=1',
    "UPDATE user SET role='user' WHERE id='operator'",
    "UPDATE user SET email_verified=0 WHERE id='operator'",
    'DELETE FROM production_meta',
  ]) {
    const f = fixture();
    try {
      f.env.CSV_CATALOG_LICENSES = grants();
      const p = await f.preview(),
        before = f.state().agencies;
      f.beforeBatch(() => f.db.exec(mutation));
      await assert.rejects(f.apply(undefined, p), code('CSV_REVISION_CONFLICT'));
      assert.deepEqual(f.state().agencies, before);
      assert.equal(f.state().runs.length, 0);
      assert.equal(f.state().audit.length, 0);
      assert.equal(f.visible().length, 0);
    } finally {
      f.db.close();
    }
  }
  const f = fixture();
  try {
    f.env.CSV_CATALOG_LICENSES = grants();
    const p = await f.preview(),
      before = f.state();
    f.failBatch();
    await assert.rejects(f.apply(undefined, p), code('CSV_TRANSACTION_FAILED'));
    assert.deepEqual(f.state(), before);
    assert.equal(f.visible().length, 0);
  } finally {
    f.db.close();
  }
});

test('registros cerrados, descartados, sin recojo o con fuente no oficial no se convierten en destinos confirmados', async () => {
  const f = fixture();
  try {
    f.env.CSV_CATALOG_LICENSES = grants();
    f.db.exec(
      "UPDATE agencies SET operational_status='cerrada' WHERE id='history-000'; UPDATE agencies SET catalog_verification='descartada' WHERE id='history-001'; UPDATE agencies SET services='{\"pickup\":false}' WHERE id='history-002'; UPDATE agencies SET source_url='https://untrusted.example.test/directory' WHERE id='history-003'; UPDATE agencies SET address='' WHERE id='history-004'",
    );
    const preview = await f.preview();
    assert.equal(preview.publishable, 671);
    await f.apply(undefined, preview);
    assert.equal(f.visible().length, 671);
    assert.equal(
      f.db
        .prepare(
          "SELECT COUNT(*) n FROM agencies WHERE id IN('history-000','history-001','history-002','history-003','history-004') AND active=1",
        )
        .get().n,
      0,
    );
  } finally {
    f.db.close();
  }
});

test('endpoint exige superadministrador, valida columnas de autorización y aplica rate limiting', async () => {
  const f = fixture(),
    app = new Hono();
  let limits = 0;
  app.onError((error, c) =>
    error.getResponse ? error.getResponse() : c.json({ error: 'Fallo sintético' }, 500),
  );
  registerHistoricalCatalogPublication(app, {
    superadmin: async (c) => {
      const actor = c.req.header('X-Synthetic-Actor');
      const user = f.db
        .prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
        .get(actor || '');
      if (!user) throw new HTTPException(403);
      return { user };
    },
    body: async (c, schema) => {
      const parsed = schema.safeParse(await c.req.json());
      if (!parsed.success) throw new HTTPException(422);
      return parsed.data;
    },
    rateLimit: async () => {
      limits++;
    },
  });
  const req = (data, actor = 'operator') =>
    app.request(
      requestUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Actor': actor },
        body: JSON.stringify(data),
      },
      f.env,
    );
  try {
    assert.equal((await req({ dryRun: true }, 'admin')).status, 403);
    for (const extra of [
      { tenantId: 'business' },
      { skipLicense: true },
      { verified: true },
      { isDemo: true },
    ])
      assert.equal((await req({ dryRun: true, ...extra })).status, 422);
    const preview = await (await req({ dryRun: true })).json();
    assert.equal(preview.records, 760);
    assert.equal(preview.canPublish, false);
    assert.equal(
      (
        await req({
          dryRun: false,
          confirm: true,
          revision: preview.revision,
          expectedDigest: preview.digest,
        })
      ).status,
      422,
    );
    assert.equal(limits, 2);
    assert.equal(f.state().runs.length, 0);
  } finally {
    f.db.close();
  }
});
