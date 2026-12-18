import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Hono } from 'hono';
import { unzipSync, strFromU8 } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { shalomColumns } from '../shared/shalom-export.ts';

// Production imports are bundled by Wrangler. Resolve their local TS suffixes in plain Node only.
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
const { registerOperations } = await import('../server/operations.ts');

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  for (const tenant of ['a', 'b']) {
    db.prepare('INSERT INTO tenants(id,name,slug,phone)VALUES(?,?,?,?)').run(
      tenant,
      'Empresa sintética ' + tenant,
      tenant,
      '999111222',
    );
    db.prepare("INSERT INTO subscriptions(tenant_id,plan_id)VALUES(?,'empresa')").run(tenant);
  }
  for (const user of ['admin-a', 'admin-b', 'reader-a', 'restricted-a'])
    db.prepare('INSERT INTO user(id,name,email,created_at,updated_at)VALUES(?,?,?,?,?)').run(
      user,
      'Sintético',
      user + '@example.test',
      1,
      1,
    );
  function shipment(id, tenant, overrides = {}) {
    const row = {
      id,
      tenant_id: tenant,
      reference: 'RN-' + id,
      recipient_name: 'Persona sintética ' + id,
      phone: '999111222',
      department: 'DEMO — departamento',
      province: 'DEMO — provincia',
      district: 'DEMO — distrito',
      carrier_id: 'shalom',
      agency_id: 'demo-shalom',
      privacy_version: 'qa',
      idempotency_key: id,
      request_hash: id,
      created_at: '2026-11-01T12:00:00.000Z',
      scheduled_date: '2026-11-10',
      ...overrides,
    };
    db.prepare(
      `INSERT INTO shipments(${Object.keys(row).join(',')})VALUES(${Object.keys(row)
        .map(() => '?')
        .join(',')})`,
    ).run(...Object.values(row));
  }
  shipment('a-1', 'a', {
    recipient_name: 'Alicia sintética',
    document_type: 'DNI',
    document_number: '00123456',
  });
  shipment('a-2', 'a', {
    carrier_id: 'marvisur',
    agency_id: 'demo-marvisur',
    document_type: 'CE',
    document_number: '000123456',
    status: 'empaquetado',
    scheduled_date: '2026-11-11',
    created_at: '2026-11-02T12:00:00.000Z',
  });
  shipment('a-3', 'a', {
    carrier_id: null,
    agency_id: null,
    delivery_method: 'delivery',
    // Deliberately simulate residual identity data on a historical delivery row.
    document_type: 'DNI',
    document_number: '00999888',
    delivery_zone_id: 'synthetic-zone',
    delivery_address: 'Dirección ficticia 123',
    department: 'LIMA',
    province: 'LIMA',
    district: 'MIRAFLORES',
    scheduled_date: null,
    created_at: '2026-11-03T12:00:00.000Z',
  });
  shipment('b-foreign', 'b', {
    recipient_name: 'Dato reservado empresa B',
    document_type: 'PASAPORTE',
    document_number: 'B00112233',
  });
  const prepare = (sql) => {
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
  };
  const DB = {
    prepare,
    async batch(statements) {
      db.exec('BEGIN');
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
  const allPermissions = [
    'shipments:read',
    'shipments:write',
    'exports:read',
    'statistics:read',
    'labels:print',
  ];
  const principals = Object.fromEntries(
    ['admin-a', 'admin-b', 'reader-a', 'restricted-a'].map((id) => {
      const tenantId = id.endsWith('-b') ? 'b' : 'a';
      return [
        id,
        {
          user: { id, email: id + '@example.test', name: 'Sintético', role: 'user' },
          tenant: db.prepare('SELECT * FROM tenants WHERE id=?').get(tenantId),
          membership: {
            role: id.startsWith('admin') ? 'admin' : 'collaborator',
            permissions:
              id === 'reader-a' ? ['shipments:read'] : id === 'restricted-a' ? [] : allPermissions,
          },
          subscription: { plan: 'empresa', active: 1, features: ['exports', 'collaborators'] },
        },
      ];
    }),
  );
  const app = new Hono();
  // This harness supplies an already authenticated principal; real authorize/feature still execute.
  // Session-cookie authentication is exercised by the separate Worker integration suite.
  app.use('*', async (c, next) => {
    c.set('principal', principals[c.req.header('x-test-user') || 'admin-a']);
    await next();
  });
  registerOperations(app);
  const env = { DB };
  const request = (path, { user = 'admin-a', method = 'GET', data, headers = {} } = {}) =>
    app.request(
      'https://local.example.test' + path,
      {
        method,
        headers: {
          'x-test-user': user,
          ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: data !== undefined ? JSON.stringify(data) : undefined,
      },
      env,
    );
  function notification(id, shipmentId, tenantId, resolved = null) {
    db.prepare(
      'INSERT INTO notifications(id,tenant_id,shipment_id,kind,target_at,created_at,resolved_at)VALUES(?,?,?,?,?,?,?)',
    ).run(
      id,
      tenantId,
      shipmentId,
      'dispatch:24',
      '2026-11-10T13:30:00.000Z',
      '2026-11-09T13:30:00.000Z',
      resolved,
    );
  }
  return { db, request, principals, shipment, notification };
}

test('eliminación masiva atómica de envíos propios: selección, permisos, auditoría y aislamiento', async () => {
  const f = fixture();
  const remove = (ids, user = 'admin-a') =>
    f.request('/api/shipments/bulk-delete', { method: 'POST', data: { ids }, user });
  const rows = () =>
    f.db
      .prepare('SELECT id FROM shipments ORDER BY id')
      .all()
      .map((r) => r.id);
  const original = rows();
  f.principals['reader-a'].membership.permissions.push('shipments:write');
  assert.equal((await remove(['a-1'], 'reader-a')).status, 403);
  assert.equal((await remove(['a-1'], 'restricted-a')).status, 403);
  assert.equal((await remove(['a-1', 'b-foreign'])).status, 404);
  assert.equal((await remove(['a-1', 'missing'])).status, 404);
  assert.equal((await remove([])).status, 422);
  assert.equal((await remove(Array(101).fill('a-1'))).status, 422);
  assert.deepEqual(rows(), original);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM audit_events WHERE action='shipment.bulk_delete'").get().n,
    0,
  );
  const result = await remove(['a-1', 'a-2', 'a-1']);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { deleted: 2 });
  assert.deepEqual(rows(), ['a-3', 'b-foreign']);
  const event = f.db
    .prepare(
      "SELECT tenant_id, actor_id, metadata FROM audit_events WHERE action='shipment.bulk_delete'",
    )
    .get();
  assert.equal(event.tenant_id, 'a');
  assert.equal(event.actor_id, 'admin-a');
  assert.deepEqual(JSON.parse(event.metadata), { ids: ['a-1', 'a-2'] });
  assert.equal((await remove(['a-1'])).status, 404);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  f.db.close();
});

test('un seguimiento de operador impide eliminar el lote completo y conserva su historial', async () => {
  const f = fixture();
  f.db.prepare("UPDATE subscriptions SET plan_id='pro' WHERE tenant_id='a'").run();
  f.db
    .prepare(
      `INSERT INTO shipment_tracking(id,shipment_id,tenant_id,carrier_id,tracking_number,created_at,updated_at)
    VALUES('track-a','a-1','a','shalom','SYNTHETIC','2026-12-01','2026-12-01')`,
    )
    .run();
  f.db
    .prepare(
      `INSERT INTO tracking_subscriptions(id,tracking_id,tenant_id,guide_version,carrier_id,tracking_number,provider_subscription_id,state,reserved_slot,activation_month,created_at,updated_at)
    VALUES('sub-a','track-a','a',1,'shalom','SYNTHETIC',NULL,'reserved',1,'2026-12','2026-12-01','2026-12-01')`,
    )
    .run();
  const response = await f.request('/api/shipments/bulk-delete', {
    method: 'POST',
    data: { ids: ['a-1', 'a-2'] },
  });
  assert.equal(response.status, 409);
  assert.equal(f.db.prepare('SELECT count(*) n FROM shipments').get().n, 4);
  assert.equal(f.db.prepare('SELECT count(*) n FROM tracking_subscriptions').get().n, 1);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM audit_events WHERE action='shipment.bulk_delete'").get().n,
    0,
  );
  f.db.close();
});
async function workbook(response) {
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('Content-Type'),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.match(
    response.headers.get('Content-Disposition'),
    /^attachment; filename="ReporteGeneral_\d{4}-\d{2}-\d{2}\.xlsx"$/,
  );
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const xml = strFromU8(zip['xl/worksheets/sheet1.xml']);
  const parsed = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml);
  const rows = [parsed.worksheet.sheetData.row].flat().slice(1);
  const text = (cell) =>
    typeof cell.is?.t === 'object' ? cell.is.t['#text'] || '' : cell.is?.t || '';
  return {
    xml,
    clients: rows.map((row) => text(row.c[3])),
    documents: rows.map((row) => ({
      client: text(row.c[3]),
      number: text(row.c[7]),
    })),
  };
}

test('conteos usan todo el conjunto filtrado y nunca incluyen pedidos de otra empresa', async () => {
  const f = fixture();
  const all = await f.request('/api/shipments/counts?page=2&pageSize=1');
  assert.equal(all.status, 200);
  assert.deepEqual((await all.json()).counts, { empaquetado: 1, recibido: 2 });
  assert.deepEqual(
    (await (await f.request('/api/shipments/counts', { user: 'admin-b' })).json()).counts,
    { recibido: 1 },
  );
  for (const query of [
    'q=a-1',
    'carrierId=shalom',
    'agency=Shalom',
    'q=Alicia',
    'destination=MIRAFLORES&deliveryMethod=delivery',
  ])
    assert.deepEqual(
      (await (await f.request('/api/shipments/counts?' + query)).json()).counts,
      { recibido: 1 },
      query,
    );
  assert.deepEqual(
    (await (await f.request('/api/shipments/counts?from=2026-11-02&to=2026-11-02')).json()).counts,
    { empaquetado: 1 },
  );
});

test('conteos y avisos requieren shipments:read y no aceptan filtros inválidos', async () => {
  const f = fixture();
  for (const path of ['/api/shipments/counts', '/api/notifications'])
    assert.equal((await f.request(path, { user: 'restricted-a' })).status, 403);
  for (const query of [
    'status=inventado',
    'deliveryMethod=inventado',
    'from=no-fecha',
    'scheduledNear=2026-02-31',
  ])
    assert.equal((await f.request('/api/shipments/counts?' + query)).status, 422, query);
});

test('XLSX exporta todos los resultados filtrados e ignora la paginación visual', async () => {
  const f = fixture();
  const book = await workbook(
    await f.request('/api/exports/shipments.xlsx?scheduledNear=2026-11-10&page=2&pageSize=1'),
  );
  assert.deepEqual(book.clients, [
    'Alicia sintética',
    'Persona sintética a-2',
    'Persona sintética a-3',
  ]);
  assert.deepEqual(book.documents, [
    { client: 'Alicia sintética', number: '00123456' },
    { client: 'Persona sintética a-2', number: '000123456' },
    { client: 'Persona sintética a-3', number: '' },
  ]);
  assert.doesNotMatch(book.xml, /reserved|reservado|b-foreign/);
  assert.doesNotMatch(book.xml, /B00112233|00999888/);
  const filtered = await workbook(
    await f.request('/api/exports/shipments.xlsx?status=recibido&carrierId=shalom&q=Alicia'),
  );
  assert.deepEqual(filtered.clients, ['Alicia sintética']);
  assert.deepEqual(filtered.documents, [{ client: 'Alicia sintética', number: '00123456' }]);
  const delivery = await workbook(
    await f.request('/api/exports/shipments.xlsx?destination=MIRAFLORES&deliveryMethod=delivery'),
  );
  assert.deepEqual(delivery.clients, ['Persona sintética a-3']);
  assert.deepEqual(delivery.documents, [{ client: 'Persona sintética a-3', number: '' }]);
  const audit = f.db
    .prepare(
      "SELECT tenant_id,metadata FROM audit_events WHERE action='shipment.export' ORDER BY rowid",
    )
    .all();
  assert.equal(audit.length, 3);
  assert.ok(audit.every((row) => row.tenant_id === 'a'));
  assert.deepEqual(JSON.parse(audit[0].metadata), { format: 'xlsx', count: 3, selected: false });
  assert.deepEqual(JSON.parse(audit[1].metadata), { format: 'xlsx', count: 1, selected: false });
  assert.deepEqual(JSON.parse(audit[2].metadata), { format: 'xlsx', count: 1, selected: false });
  assert.doesNotMatch(JSON.stringify(audit), /00123456|000123456|00999888|B00112233/);
});

test('XLSX selección explícita elimina duplicados y rechaza IDs ajenos o inexistentes', async () => {
  const f = fixture();
  const selected = await workbook(
    await f.request('/api/exports/shipments.xlsx', {
      method: 'POST',
      data: { ids: ['a-1', 'a-3', 'a-1'] },
    }),
  );
  assert.deepEqual(selected.clients, ['Persona sintética a-3', 'Alicia sintética']);
  assert.deepEqual(selected.documents, [
    { client: 'Persona sintética a-3', number: '' },
    { client: 'Alicia sintética', number: '00123456' },
  ]);
  assert.doesNotMatch(selected.xml, /000123456|00999888|B00112233/);
  for (const ids of [['b-foreign'], ['a-1', 'b-foreign'], ['missing']]) {
    const response = await f.request('/api/exports/shipments.xlsx', {
      method: 'POST',
      data: { ids },
    });
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /reservado|RN-b-foreign|B00112233|00123456/);
  }
  assert.equal(
    f.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='shipment.export'").get().n,
    1,
  );
  const audit = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action='shipment.export'")
    .get();
  assert.deepEqual(JSON.parse(audit.metadata), { format: 'xlsx', count: 2, selected: true });
});

test('documentos XLSX están aislados por empresa tanto en filtros como en selección', async () => {
  const f = fixture();
  for (const method of ['GET', 'POST']) {
    const book = await workbook(
      await f.request('/api/exports/shipments.xlsx', {
        user: 'admin-b',
        method,
        ...(method === 'POST' ? { data: { ids: ['b-foreign'] } } : {}),
      }),
    );
    assert.deepEqual(book.documents, [{ client: 'Dato reservado empresa B', number: 'B00112233' }]);
    assert.doesNotMatch(book.xml, /00123456|000123456|00999888|RN-a-[123]/);
    const denied = await f.request('/api/exports/shipments.xlsx', {
      user: 'admin-b',
      method: 'POST',
      data: { ids: ['b-foreign', 'a-1'] },
    });
    assert.equal(denied.status, 404);
    assert.doesNotMatch(await denied.text(), /00123456|B00112233/);
  }
  const audit = f.db
    .prepare("SELECT tenant_id,metadata FROM audit_events WHERE action='shipment.export'")
    .all();
  assert.equal(audit.length, 2);
  assert.ok(audit.every((event) => event.tenant_id === 'b'));
  assert.deepEqual(
    audit.map((event) => JSON.parse(event.metadata)),
    [
      { format: 'xlsx', count: 1, selected: false },
      { format: 'xlsx', count: 1, selected: true },
    ],
  );
});

test('exportación exige permiso explícito y característica activa consultada desde el plan', async () => {
  const f = fixture();
  for (const method of ['GET', 'POST']) {
    const options = {
      user: 'reader-a',
      method,
      ...(method === 'POST' ? { data: { ids: ['a-1'] } } : {}),
    };
    const denied = await f.request('/api/exports/shipments.xlsx', options);
    assert.equal(denied.status, 403);
    assert.doesNotMatch(await denied.text(), /00123456|000123456|00999888|B00112233/);
  }
  f.db.exec("UPDATE plans SET features='[]' WHERE id='empresa'");
  const response = await f.request('/api/exports/shipments.xlsx');
  assert.equal(response.status, 402);
  assert.equal((await response.json()).code, 'PLAN_REQUIRED');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM audit_events').get().n, 0);
  // Cached principal still claims exports: the live plan query must take precedence.
  assert.ok(f.principals['admin-a'].subscription.features.includes('exports'));
});

test('selección XLSX valida JSON, tamaño máximo y columnas inesperadas', async () => {
  const f = fixture();
  for (const data of [
    { ids: [] },
    { ids: Array.from({ length: 101 }, (_, i) => 'id-' + i) },
    { ids: ['a-1'], tenantId: 'b' },
  ])
    assert.equal(
      (await f.request('/api/exports/shipments.xlsx', { method: 'POST', data })).status,
      422,
    );
  assert.equal(
    (
      await f.request('/api/exports/shipments.xlsx', {
        method: 'POST',
        data: { ids: ['a-1'] },
        headers: { 'Content-Type': 'text/plain' },
      })
    ).status,
    415,
  );
});

test('avisos y no leídos son por usuario y empresa; leer no afecta a compañeros', async () => {
  const f = fixture();
  f.notification('a-notification', 'a-1', 'a');
  f.notification('b-notification', 'b-foreign', 'b');
  f.notification('a-resolved', 'a-2', 'a', '2026-11-10T13:30:00.000Z');
  let list = await (await f.request('/api/notifications')).json();
  assert.equal(list.unread, 1);
  assert.equal(list.notifications[0].deliveryMethod, 'agency');
  assert.deepEqual(
    list.notifications.map((n) => n.id),
    ['a-notification'],
  );
  assert.equal(
    (await f.request('/api/notifications/a-notification/read', { method: 'POST' })).status,
    200,
  );
  assert.equal((await (await f.request('/api/notifications')).json()).unread, 0);
  assert.equal(
    (await (await f.request('/api/notifications', { user: 'reader-a' })).json()).unread,
    1,
  );
  assert.equal(
    (await (await f.request('/api/notifications', { user: 'admin-b' })).json()).unread,
    1,
  );
  assert.equal(
    (await f.request('/api/notifications/b-notification/read', { method: 'POST' })).status,
    404,
  );
  list = await (await f.request('/api/notifications?history=1')).json();
  assert.deepEqual(list.notifications.map((n) => n.id).sort(), ['a-notification', 'a-resolved']);
  assert.equal(list.unread, 0);
});

test('leer todos es idempotente y conserva lectura previa, excluyendo otra empresa y resueltos', async () => {
  const f = fixture();
  f.notification('a-notification', 'a-1', 'a');
  f.notification('a-second', 'a-2', 'a');
  f.notification('b-notification', 'b-foreign', 'b');
  f.notification('a-resolved', 'a-2', 'a', '2026-11-10T13:30:00.000Z');
  f.db
    .prepare('INSERT INTO notification_reads(notification_id,user_id,read_at)VALUES(?,?,?)')
    .run('a-notification', 'admin-a', '2026-11-09T14:00:00Z');
  for (let i = 0; i < 2; i++)
    assert.equal((await f.request('/api/notifications/read-all', { method: 'POST' })).status, 200);
  const reads = f.db.prepare('SELECT * FROM notification_reads ORDER BY notification_id').all();
  assert.equal(reads.length, 2);
  assert.ok(reads.every((r) => r.user_id === 'admin-a'));
  assert.equal(reads[0].read_at, '2026-11-09T14:00:00Z');
  assert.equal((await (await f.request('/api/notifications')).json()).unread, 0);
  assert.equal(
    (await (await f.request('/api/notifications', { user: 'reader-a' })).json()).unread,
    2,
  );
});

test('avisos paginan sin cambiar el total no leído y las escrituras exigen permiso', async () => {
  const f = fixture();
  for (let i = 0; i < 25; i++) f.notification('bulk-' + String(i).padStart(2, '0'), 'a-1', 'a');
  const first = await (await f.request('/api/notifications')).json();
  const next = await (await f.request('/api/notifications?page=2')).json();
  assert.equal(first.notifications.length, 20);
  assert.equal(next.notifications.length, 5);
  assert.equal(first.unread, 25);
  assert.equal(next.unread, 25);
  assert.equal(new Set([...first.notifications, ...next.notifications].map((n) => n.id)).size, 25);
  for (const path of ['/api/notifications/read-all', '/api/notifications/bulk-00/read'])
    assert.equal((await f.request(path, { method: 'POST', user: 'restricted-a' })).status, 403);
});

test('fecha programada exacta/rango incluyente y exportación seleccionada comparten el filtro', async () => {
  const f = fixture();
  const day = 'scheduledFrom=2026-11-10&scheduledTo=2026-11-10';
  const range = 'scheduledFrom=2026-11-10&scheduledTo=2026-11-11';
  assert.deepEqual((await (await f.request('/api/shipments/counts?' + day)).json()).counts, {
    recibido: 1,
  });
  assert.deepEqual(
    (await workbook(await f.request('/api/exports/shipments.xlsx?' + day))).clients,
    ['Alicia sintética'],
  );
  assert.deepEqual(
    (await workbook(await f.request('/api/exports/shipments.xlsx?' + range))).clients,
    ['Persona sintética a-2', 'Alicia sintética'],
  );
  const selected = { method: 'POST', data: { ids: ['a-2'] } };
  assert.equal((await f.request('/api/exports/shipments.xlsx?' + day, selected)).status, 404);
  assert.deepEqual(
    (await workbook(await f.request('/api/exports/shipments.xlsx?' + range, selected))).clients,
    ['Persona sintética a-2'],
  );
  assert.equal(
    (await f.request('/api/exports/shipments.xlsx?scheduledFrom=2026-11-12&scheduledTo=2026-11-11'))
      .status,
    422,
  );
});

test('Shalom respeta filtros, permisos, plantilla, tipado y predeterminados separados por empresa', async () => {
  const f = fixture();
  const defaultPath = '/api/exports/shalom/defaults';
  const previewPath = '/api/exports/shalom/preview';
  const exportPath = '/api/exports/shalom.xlsx';
  const defaults = { height: '12', width: '14', length: '20', weight: '1,5', quantity: '2' };
  const data = {
    defaults,
    changes: { 'a-1': { destination: 'AGENCIA SINTÉTICA', grr: '000123', goods: '=FÓRMULA' } },
  };
  const post = { method: 'POST', data };
  const blocked = await f.request(previewPath, { ...post, user: 'reader-a' });
  assert.equal(blocked.status, 403);
  assert.equal((await f.request(defaultPath, { method: 'PUT', data: defaults })).status, 200);
  assert.deepEqual((await (await f.request(defaultPath)).json()).defaults, defaults);
  assert.deepEqual((await (await f.request(defaultPath, { user: 'admin-b' })).json()).defaults, {});
  const preview = (ids) =>
    f.request(previewPath + '?scheduledFrom=2026-11-10&scheduledTo=2026-11-11', {
      method: 'POST',
      data: { ...data, ids },
    });
  const valid = await (await preview(['a-1', 'a-2'])).json();
  assert.equal(valid.total, 1);
  assert.equal(valid.incomplete, 0);
  assert.deepEqual(
    valid.rows.map((row) => row.reference),
    ['RN-a-1'],
  );
  assert.doesNotMatch(JSON.stringify(valid), /00123456|999111222/);
  assert.equal((await preview(['a-1', 'b-foreign'])).status, 404);
  const missing = await f.request(exportPath, {
    method: 'POST',
    data: { defaults: {}, changes: {} },
  });
  assert.equal(missing.status, 422);
  const shipmentFile = await f.request(exportPath, post);
  assert.equal(shipmentFile.status, 200);
  const files = unzipSync(new Uint8Array(await shipmentFile.arrayBuffer()));
  assert.match(strFromU8(files['xl/workbook.xml']), /sheet name="Hoja1"/);
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
  const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
  const [header, row] = parser.parse(sheet).worksheet.sheetData.row;
  assert.deepEqual(
    header.c.map((cell) => cell.v),
    shalomColumns.map(([, title]) => title),
  );
  const cells = Object.fromEntries(row.c.map((cell) => [cell['@_r'], cell]));
  assert.equal(cells.A2.v, '00123456');
  assert.equal(cells.A2['@_t'], 'str');
  assert.equal(cells.E2.v, '000123');
  assert.equal(cells.H2.v, '=FÓRMULA');
  assert.equal(cells.H2.f, undefined);
  assert.equal(cells.I2['@_t'], undefined);
  assert.equal(cells.L2.v, '1.5');
  assert.equal(cells.M2['@_t'], 'str');
  assert.equal(cells.M2.v, '2');
  assert.equal(cells.N2, undefined);
  assert.doesNotMatch(sheet, /000123456|B00112233/);
  const audit = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action='shipment.export'")
    .get();
  assert.doesNotMatch(audit.metadata, /00123456|000123|999111222/);
});
