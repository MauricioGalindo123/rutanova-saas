import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { CATALOG_CSV_HEADERS, catalogCsvText } from '../shared/catalog-csv.ts';
import { importTenantCatalogCsv, csvPublicVisibility } from '../server/csv-catalog.ts';
import { agencyPage, getCarriers, configurableCarriers } from '../server/catalog.ts';
import {
  tenantCatalogStatus,
  revokeTenantCatalogGrant,
  registerTenantCatalog,
} from '../server/tenant-catalog.ts';
import { limaNow } from '../shared/fulfillment.ts';

const today = limaNow().date;
const row = (overrides = {}) => ({
  transportista: 'shalom',
  id_agencia: 'same-source-id',
  origen_identificador: 'local_rutanova',
  nombre_agencia: 'Agencia sintética de prueba',
  departamento: 'LIMA',
  provincia: 'LIMA',
  distrito: 'MIRAFLORES',
  localidad: 'Lima',
  direccion: 'Dirección sintética 123',
  referencia: '',
  latitud: '',
  longitud: '',
  tipo_servicio: 'envio_y_recojo',
  permite_envio: 'si',
  permite_recojo: 'si',
  estado_agencia: 'activa',
  estado_verificacion: 'pendiente',
  url_fuente: 'https://business.example.test/directorio',
  fecha_consulta: today,
  observaciones: 'Datos sintéticos, no corresponden a una oficina real',
  ...overrides,
});
const csv = (rows) =>
  catalogCsvText([CATALOG_CSV_HEADERS, ...rows.map((r) => CATALOG_CSV_HEADERS.map((h) => r[h]))]);
const permission = (tenant, overrides = {}) => ({
  tenantId: tenant,
  permissionReference: 'Acuerdo sintético de uso del negocio ' + tenant,
  storageApproved: true,
  publicDisplayApproved: true,
  ...overrides,
});
function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(new URL('../migrations-production/', import.meta.url))
    .filter((n) => /^\d{4}_.+\.sql$/.test(n))
    .sort())
    db.exec(readFileSync(new URL('../migrations-production/' + name, import.meta.url), 'utf8'));
  for (const tenant of ['a', 'b']) {
    db.prepare(
      'INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES(?,?,?,1,1,1)',
    ).run('owner-' + tenant, 'Propietario sintético', tenant + '@example.test');
    db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)').run(
      tenant,
      'Negocio sintético ' + tenant,
      'catalog-' + tenant,
      '999222333',
    );
    db.prepare("INSERT INTO memberships(id,user_id,tenant_id,role) VALUES(?,?,?,'admin')").run(
      'membership-' + tenant,
      'owner-' + tenant,
      tenant,
    );
    db.prepare('INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,?)').run(
      tenant,
      tenant === 'a' ? 'pro' : 'gratis',
    );
  }
  db.exec(
    "INSERT INTO user(id,name,email,email_verified,created_at,updated_at) VALUES('collaborator','Colaborador sintético','collab@example.test',1,1,1),('unverified','Sin verificar','unverified@example.test',0,1,1); INSERT INTO memberships(id,user_id,tenant_id,role) VALUES('member-c','collaborator','a','collaborator'),('member-u','unverified','a','admin')",
  );
  let beforeBatch,
    failAgency = false;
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
          if (failAgency && sql.startsWith('INSERT INTO agencies'))
            throw Error('SYNTHETIC_AGENCY_WRITE_FAILURE');
          const s = db.prepare(sql),
            results = s.columns().length ? s.all(...values) : (s.run(...values), []);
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
        const fn = beforeBatch;
        beforeBatch = undefined;
        fn();
      }
      db.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) results.push(await s.all());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const env = { DB, ENVIRONMENT: 'production', APP_ORIGIN: 'https://app.rutanova.org.pe' };
  const preview = (tenant, rows, authorization = permission(tenant)) =>
    importTenantCatalogCsv(env, 'owner-' + tenant, { csv: csv(rows), dryRun: true }, authorization);
  const apply = async (tenant, rows, authorization = permission(tenant), p) => {
    const checked = p || (await preview(tenant, rows, authorization));
    return importTenantCatalogCsv(
      env,
      'owner-' + tenant,
      {
        csv: csv(rows),
        dryRun: false,
        confirm: true,
        revision: checked.revision,
        expectedDigest: checked.digest,
      },
      authorization,
    );
  };
  const context = (query = {}) => ({ env, req: { query: (key) => query[key] } });
  const visible = (tenant) => {
    const view = csvPublicVisibility(env, tenant);
    return db
      .prepare('SELECT a.id FROM agencies a WHERE a.active=1 AND ' + view.sql + ' ORDER BY a.id')
      .all(...view.values)
      .map((r) => r.id);
  };
  const counts = () =>
    Object.fromEntries(
      [
        'agencies',
        'catalog_csv_imports',
        'tenant_catalog_grants',
        'tenant_catalog_state',
        'audit_events',
      ].map((t) => [t, db.prepare('SELECT COUNT(*) n FROM ' + t).get().n]),
    );
  return {
    db,
    env,
    preview,
    apply,
    context,
    visible,
    counts,
    beforeBatch(fn) {
      beforeBatch = fn;
    },
    failAgency() {
      failAgency = true;
    },
  };
}

test('permiso explícito de uso propio es obligatorio; terceros, colaborador y correo no verificado no importan', async () => {
  const f = fixture();
  try {
    for (const authorization of [
      undefined,
      permission('a', { storageApproved: false }),
      permission('a', { publicDisplayApproved: false }),
      permission('a', { permissionReference: 'breve' }),
      permission('a', { expiresOn: '2020-01-01' }),
    ])
      await assert.rejects(
        importTenantCatalogCsv(
          f.env,
          'owner-a',
          { csv: csv([row()]), dryRun: false },
          authorization,
        ),
        (e) => e.code === 'TENANT_CATALOG_PERMISSION_REQUIRED',
      );
    for (const [actor, tenant] of [
      ['owner-a', 'b'],
      ['collaborator', 'a'],
      ['unverified', 'a'],
    ])
      await assert.rejects(
        importTenantCatalogCsv(
          f.env,
          actor,
          { csv: csv([row()]), dryRun: true },
          permission(tenant),
        ),
        (e) => e.code === 'TENANT_CATALOG_FORBIDDEN',
      );
    assert.deepEqual(f.counts(), {
      agencies: 0,
      catalog_csv_imports: 0,
      tenant_catalog_grants: 0,
      tenant_catalog_state: 0,
      audit_events: 0,
    });
  } finally {
    f.db.close();
  }
});

test('el importador existente admite catálogo propio sin APIKey ni visita física, con preview, deduplicación e IDs estables', async () => {
  const f = fixture(),
    originalFetch = globalThis.fetch;
  let externalRequests = 0;
  globalThis.fetch = () => {
    externalRequests++;
    throw Error('EXTERNAL_REQUEST_FORBIDDEN');
  };
  try {
    const p = await f.preview('a', [row(), row()]);
    assert.equal(p.uniqueRecords, 1);
    assert.equal(p.duplicatesRemoved, 1);
    assert.equal(p.activeRecords, 1);
    assert.equal(p.tenantScoped, true);
    assert.equal(p.operationallyVerifiedByRutaNova, false);
    assert.equal(f.counts().agencies, 0);
    assert.equal(f.counts().tenant_catalog_grants, 0);
    const saved = await f.apply('a', [row(), row()], permission('a'), p);
    assert.equal(saved.applied, true);
    const agency = f.db.prepare("SELECT * FROM agencies WHERE catalog_tenant_id='a'").get();
    assert.equal(agency.external_id, 'same-source-id');
    assert.equal(agency.external_provider, 'tenant-csv');
    assert.equal(agency.catalog_verification, 'pendiente');
    assert.equal(agency.operational_status, 'activa');
    assert.equal(agency.active, 1);
    assert.equal(JSON.parse(agency.source_metadata).physicalVerificationByRutaNova, false);
    const again = await f.apply('a', [row(), row()]);
    assert.equal(again.alreadyImported, true);
    assert.deepEqual(f.visible('a'), [agency.id]);
    assert.deepEqual(f.visible(), []);
    assert.equal(f.counts().catalog_csv_imports, 1);
    assert.equal(f.counts().tenant_catalog_grants, 1);
    assert.equal(externalRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    f.db.close();
  }
});

test('el mismo ID y oficina en dos negocios quedan separados; revisiones y búsqueda no revelan otro catálogo', async () => {
  const f = fixture();
  try {
    const aPreview = await f.preview('a', [row()]);
    await f.apply('b', [row()]);
    await f.apply('a', [row()], permission('a'), aPreview);
    const a = f.visible('a'),
      b = f.visible('b');
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
    assert.notEqual(a[0], b[0]);
    assert.deepEqual(f.visible(), []);
    const query = { carrierId: 'shalom', browse: '1', q: 'miraflores' };
    assert.equal(
      (await agencyPage(f.context(query), ['shalom'], false, true, undefined, 'a')).agencies[0].id,
      a[0],
    );
    assert.equal(
      (await agencyPage(f.context(query), ['shalom'], false, true, undefined, 'b')).agencies[0].id,
      b[0],
    );
    assert.equal((await agencyPage(f.context(query), ['shalom'], false, true)).total, 0);
    assert.equal((await agencyPage(f.context(query), undefined, true)).total, 0);
    assert.equal((await tenantCatalogStatus(f.env, 'owner-a', 'a')).total, 1);
    await assert.rejects(
      tenantCatalogStatus(f.env, 'owner-a', 'b'),
      (e) => e.code === 'TENANT_CATALOG_FORBIDDEN',
    );
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});

test('ambos transportistas se habilitan independientemente y registros incompletos/cerrados/sin recojo no se confirman', async () => {
  const f = fixture();
  try {
    await f.apply(
      'a',
      [
        row(),
        row({ transportista: 'marvisur' }),
        row({ id_agencia: 'closed', estado_agencia: 'cerrada' }),
        row({ id_agencia: 'dispatch-only', tipo_servicio: 'envio', permite_recojo: 'no' }),
        row({ id_agencia: 'unknown-district', distrito: 'NO CONFIRMADO' }),
        row({ id_agencia: 'discarded', estado_verificacion: 'descartada' }),
        row({ id_agencia: 'pickup-unknown', permite_recojo: 'desconocido' }),
      ].map((record, index) =>
        index < 2
          ? record
          : { ...record, nombre_agencia: 'Agencia sintética ' + record.id_agencia },
      ),
    );
    assert.deepEqual(
      (await getCarriers(f.env, ['shalom'], false, 'a')).map((c) => c.id),
      ['shalom'],
    );
    assert.deepEqual(
      (await getCarriers(f.env, ['marvisur'], false, 'a')).map((c) => c.id),
      ['marvisur'],
    );
    assert.equal((await getCarriers(f.env, undefined, false, 'b')).length, 0);
    assert.equal((await configurableCarriers(f.env, 'a')).filter((c) => c.selectable).length, 2);
    assert.equal((await tenantCatalogStatus(f.env, 'owner-a', 'a')).selectable, 2);
    f.db.prepare('UPDATE tenants SET enabled_carriers=? WHERE id=?').run('["shalom"]', 'a');
    assert.equal((await tenantCatalogStatus(f.env, 'owner-a', 'a')).selectable, 1);
    assert.equal(
      (
        await agencyPage(
          f.context({ carrierId: 'marvisur', browse: '1' }),
          ['shalom'],
          false,
          true,
          undefined,
          'a',
        )
      ).total,
      0,
    );
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM agencies WHERE catalog_tenant_id='a'").get().n,
      7,
    );
  } finally {
    f.db.close();
  }
});

test('revocación, vencimiento y actualización cierran nuevas selecciones pero preservan pedidos e IDs históricos', async () => {
  const f = fixture();
  try {
    const initial = await f.apply('a', [row()]);
    const id = f.visible('a')[0];
    f.db
      .prepare(
        "INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,department,province,district,carrier_id,agency_id,privacy_version,idempotency_key,request_hash) VALUES('history','a','RN-TENANT-HISTORY','Destinatario sintético','999222333','LIMA','LIMA','MIRAFLORES','shalom',?,'synthetic','tenant-history-key','synthetic')",
      )
      .run(id);
    const history = f.db
      .prepare(
        "SELECT agency_id,agency_name_snapshot,agency_address_snapshot FROM shipments WHERE id='history'",
      )
      .get();
    await f.apply('a', [
      row({ estado_agencia: 'cerrada', direccion: 'Nueva dirección sintética 456' }),
    ]);
    assert.deepEqual(f.visible('a'), []);
    assert.deepEqual(
      f.db
        .prepare(
          "SELECT agency_id,agency_name_snapshot,agency_address_snapshot FROM shipments WHERE id='history'",
        )
        .get(),
      history,
    );
    assert.equal(f.db.prepare("SELECT id FROM agencies WHERE catalog_tenant_id='a'").get().id, id);
    const reopened = await f.apply(
      'a',
      [row()],
      permission('a', { permissionReference: 'Nueva autorización sintética del negocio A' }),
    );
    assert.equal(f.visible('a')[0], id);
    await f.apply('b', [row()]);
    const bGrant = f.db
      .prepare("SELECT id FROM tenant_catalog_grants WHERE tenant_id='b'")
      .get().id;
    await assert.rejects(
      revokeTenantCatalogGrant(f.env, 'owner-a', 'a', bGrant),
      (e) => e.code === 'TENANT_CATALOG_NOT_FOUND',
    );
    await revokeTenantCatalogGrant(f.env, 'owner-a', 'a', reopened.importId);
    assert.deepEqual(f.visible('a'), []);
    assert.equal(f.visible('b').length, 1);
    const auditBefore = f.db
      .prepare("SELECT COUNT(*) n FROM audit_events WHERE action='catalog.tenant_grant_revoked'")
      .get().n;
    assert.equal(
      (await revokeTenantCatalogGrant(f.env, 'owner-a', 'a', reopened.importId)).alreadyRevoked,
      true,
    );
    assert.equal(
      f.db
        .prepare("SELECT COUNT(*) n FROM audit_events WHERE action='catalog.tenant_grant_revoked'")
        .get().n,
      auditBefore,
    );
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM agencies').get().n, 2);
    assert.deepEqual(
      f.db
        .prepare(
          "SELECT agency_id,agency_name_snapshot,agency_address_snapshot FROM shipments WHERE id='history'",
        )
        .get(),
      history,
    );
    f.db
      .prepare('UPDATE tenant_catalog_grants SET expires_on=? WHERE id=?')
      .run('2020-01-01', bGrant);
    assert.deepEqual(f.visible('b'), []);
    assert.ok(initial.importId);
  } finally {
    f.db.close();
  }
});

test('revisión obsoleta, fallo transaccional y revocación concurrente no escriben agencias ni auditoría falsas', async () => {
  const f = fixture();
  try {
    const p = await f.preview('a', [row()]);
    await f.apply('a', [
      row({ id_agencia: 'another', nombre_agencia: 'Agencia sintética distinta' }),
    ]);
    await assert.rejects(
      f.apply('a', [row()], permission('a'), p),
      (e) => e.code === 'CSV_REVISION_CONFLICT',
    );
    assert.equal(f.counts().agencies, 1);
    const b = await f.preview('b', [row()]);
    f.beforeBatch(() => f.db.exec("UPDATE memberships SET active=0 WHERE user_id='owner-b'"));
    await assert.rejects(
      f.apply('b', [row()], permission('b'), b),
      (e) => e.code === 'CSV_REVISION_CONFLICT',
    );
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM tenant_catalog_state WHERE tenant_id='b'").get().n,
      0,
    );
    assert.equal(
      f.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE tenant_id='b'").get().n,
      0,
    );
  } finally {
    f.db.close();
  }
  const rollback = fixture();
  try {
    const p = await rollback.preview('a', [row()]);
    rollback.failAgency();
    await assert.rejects(
      rollback.apply('a', [row()], permission('a'), p),
      (e) => e.code === 'CSV_TRANSACTION_FAILED',
    );
    assert.deepEqual(rollback.counts(), {
      agencies: 0,
      catalog_csv_imports: 0,
      tenant_catalog_grants: 0,
      tenant_catalog_state: 0,
      audit_events: 0,
    });
  } finally {
    rollback.db.close();
  }
});

test('endpoints de catálogo propio exigen administrador y rechazan tenant/flags inyectados sin enumerar otros negocios', async () => {
  const f = fixture(),
    app = new Hono();
  let limits = 0;
  app.onError((error, c) =>
    error.getResponse ? error.getResponse() : c.json({ error: 'Synthetic failure' }, 500),
  );
  const authorize = async (c, _permission, adminOnly) => {
    const actor = c.req.header('X-Synthetic-Actor');
    const record = f.db
      .prepare(
        'SELECT m.user_id,m.tenant_id,m.role,m.active,u.email_verified FROM memberships m JOIN user u ON u.id=m.user_id WHERE m.user_id=?',
      )
      .get(actor || '');
    if (!record || !record.active) throw new HTTPException(401);
    if (adminOnly && record.role !== 'admin') throw new HTTPException(403);
    return {
      user: { id: record.user_id },
      tenant: { id: record.tenant_id },
      membership: { role: record.role },
    };
  };
  registerTenantCatalog(app, {
    authorize,
    body: async (c, schema) => {
      const value = schema.safeParse(await c.req.json());
      if (!value.success) throw new HTTPException(422);
      return value.data;
    },
    rateLimit: async () => {
      limits++;
    },
  });
  const req = (path, actor = 'owner-a', data) =>
    app.request(
      path,
      {
        method: data ? 'POST' : 'GET',
        headers: {
          'X-Synthetic-Actor': actor,
          ...(data ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      },
      f.env,
    );
  try {
    assert.equal((await req('/api/tenant/catalog', 'collaborator')).status, 403);
    const { tenantId, ...declaration } = permission('a'),
      input = { csv: csv([row()]), authorization: declaration, dryRun: true };
    for (const extra of [
      { tenantId: 'b' },
      { productionHistory: true },
      { isDemo: true },
      { quarantine: true },
    ])
      assert.equal(
        (await req('/api/tenant/catalog/import', 'owner-a', { ...input, ...extra })).status,
        422,
      );
    assert.equal((await req('/api/tenant/catalog/import', 'unverified', input)).status, 403);
    const preview = await (await req('/api/tenant/catalog/import', 'owner-a', input)).json();
    assert.equal(preview.activeRecords, 1);
    assert.equal(
      (
        await req('/api/tenant/catalog/import', 'owner-a', {
          ...input,
          dryRun: false,
          confirm: true,
          revision: preview.revision,
          expectedDigest: preview.digest,
        })
      ).status,
      200,
    );
    const a = await (await req('/api/tenant/catalog?tenantId=b')).json(),
      b = await (await req('/api/tenant/catalog', 'owner-b')).json();
    assert.equal(a.total, 1);
    assert.equal(b.total, 0);
    assert.equal(
      (await req('/api/tenant/catalog/grants/' + a.grants[0].id + '/revoke', 'owner-b', {})).status,
      404,
    );
    const template = await req('/api/tenant/catalog/template.csv');
    assert.equal(template.status, 200);
    assert.match(template.headers.get('content-type'), /text\/csv/);
    assert.ok((await template.text()).includes('id_agencia'));
    assert.ok(limits >= 3);
  } finally {
    f.db.close();
  }
});

test('validación real del backend acepta sólo la agencia del mismo negocio y vuelve a negar un permiso revocado', async () => {
  const f = fixture();
  try {
    await f.apply('a', [row()]);
    await f.apply('b', [row()]);
    const root = resolve(import.meta.dirname, '..');
    mkdirSync(join(root, '.test-state'), { recursive: true });
    const dir = mkdtempSync(join(root, '.test-state', 'tenant-selection-'));
    const outfile = join(dir, 'fulfillment.mjs');
    await build({
      entryPoints: [join(root, 'server/fulfillment.ts')],
      outfile,
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const { validateAgency } = await import(pathToFileURL(outfile).href);
    const tenant = { id: 'a', enabled_carriers: '["shalom","marvisur"]' };
    const input = {
      carrierId: 'shalom',
      agencyId: f.visible('a')[0],
      department: 'LIMA',
      province: 'LIMA',
      district: 'MIRAFLORES',
    };
    await validateAgency({ env: f.env }, tenant, input);
    await assert.rejects(
      validateAgency({ env: f.env }, tenant, { ...input, agencyId: f.visible('b')[0] }),
      (e) => e.status === 422,
    );
    const grant = f.db.prepare("SELECT id FROM tenant_catalog_grants WHERE tenant_id='a'").get().id;
    await revokeTenantCatalogGrant(f.env, 'owner-a', 'a', grant);
    await assert.rejects(validateAgency({ env: f.env }, tenant, input), (e) => e.status === 422);
  } finally {
    f.db.close();
  }
});
