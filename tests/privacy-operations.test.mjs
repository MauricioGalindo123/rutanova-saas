import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Hono } from 'hono';
import { privacyDeadline, validPrivacyDate } from '../shared/privacy-operations.ts';

const source = new URL('../', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    return next(
      context.parentURL?.startsWith(source) &&
        /^\.\.?\//.test(specifier) &&
        !/\.[^/]+$/.test(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
  },
});
const { registerPrivacy } = await import('../server/privacy.ts');

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  for (const tenant of ['a', 'b', 'operator']) {
    db.prepare('INSERT INTO tenants(id,name,slug,phone)VALUES(?,?,?,?)').run(
      tenant,
      'Empresa ficticia ' + tenant,
      tenant,
      '999111222',
    );
    db.prepare("INSERT INTO subscriptions(tenant_id,plan_id)VALUES(?,'empresa')").run(tenant);
  }
  for (const [user, tenant, role] of [
    ['admin-a', 'a', 'admin'],
    ['collaborator-a', 'a', 'collaborator'],
    ['admin-b', 'b', 'admin'],
    ['operator', 'operator', 'admin'],
  ]) {
    db.prepare('INSERT INTO user(id,name,email,created_at,updated_at,role)VALUES(?,?,?,?,?,?)').run(
      user,
      'Persona ficticia',
      user + '@example.test',
      1,
      1,
      user === 'operator' ? 'superadmin' : 'user',
    );
    db.prepare('INSERT INTO memberships(id,tenant_id,user_id,role)VALUES(?,?,?,?)').run(
      user,
      tenant,
      user,
      role,
    );
  }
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
  const app = new Hono();
  app.use('*', async (c, next) => {
    if (c.req.path.startsWith('/api/public/') || c.req.path === '/api/legal/config') return next();
    const user = c.req.header('x-user') || 'admin-a';
    const membership = db.prepare('SELECT * FROM memberships WHERE user_id=?').get(user);
    const tenant = db
      .prepare('SELECT * FROM tenants WHERE id=? AND active=1')
      .get(membership.tenant_id);
    if (!tenant) return c.json({ error: 'Acceso a empresa suspendido' }, 403);
    c.set('principal', {
      user: {
        id: user,
        email: user + '@example.test',
        name: 'Persona ficticia',
        role: user === 'operator' ? 'superadmin' : 'user',
      },
      tenant,
      membership: { role: membership.role, permissions: [] },
      subscription: { plan: 'empresa', active: 1, features: [] },
    });
    await next();
  });
  registerPrivacy(app);
  const request = (path, { user = 'admin-a', method = 'GET', data } = {}) =>
    app.request(
      'https://local.example.test' + path,
      {
        method,
        headers: { 'x-user': user, 'content-type': 'application/json' },
        body: data === undefined ? undefined : JSON.stringify(data),
      },
      { DB, BETTER_AUTH_SECRET: 'synthetic-private-test-only', RETENTION_MODE: 'dry-run' },
    );
  return { db, request };
}
async function intake(f, type = 'access') {
  const response = await f.request('/api/public/a/privacy-requests', {
    method: 'POST',
    data: {
      type,
      email: 'titular-ficticio@example.test',
      details: 'Solicitud de revisión completamente ficticia.',
      privacyAccepted: true,
    },
  });
  assert.equal(response.status, 201);
  return f.db
    .prepare('SELECT * FROM privacy_requests WHERE reference=?')
    .get((await response.json()).reference);
}

test('recordatorios ARCO excluyen recepción y fines de semana y conservan calendario de Perú', () => {
  assert.equal(privacyDeadline('2026-11-20T12:00:00Z', 'information'), '2026-12-02');
  assert.equal(privacyDeadline('2026-11-20T12:00:00Z', 'access'), '2026-12-18');
  assert.equal(privacyDeadline('2026-11-20T12:00:00Z', 'rectification'), '2026-12-04');
  // 03:00Z is still Friday in Peru, so the receipt day is Friday.
  assert.equal(privacyDeadline('2026-11-21T03:00:00Z', 'objection'), '2026-12-04');
  assert.equal(privacyDeadline('invalid', 'access'), null);
  assert.equal(validPrivacyDate('2026-02-30'), false);
  assert.equal(validPrivacyDate('2028-02-29'), true);
});

test('derechos siguen disponibles tras cierre con sólo nombre público, sin pedidos ni datos privados', async () => {
  const f = fixture();
  f.db.exec(
    "UPDATE tenants SET active=0 WHERE id='a'; UPDATE subscriptions SET active=0 WHERE tenant_id='a'",
  );
  const config = await f.request('/api/public/a/privacy-config');
  assert.equal(config.status, 200);
  assert.deepEqual(await config.json(), {
    tenant: { name: 'Empresa ficticia a' },
    requestChannel: 'manual_review',
    subscriptionRequired: false,
  });
  const request = await intake(f, 'information');
  assert.equal(request.tenant_id, 'a');
  assert.equal((await f.request('/api/public/missing/privacy-config')).status, 404);
});

test('respuesta ARCO admite recepción histórica SQLite y exige fecha real no futura', async () => {
  const f = fixture(),
    row = await intake(f);
  f.db
    .prepare("UPDATE privacy_requests SET accepted_at='2026-01-01 12:00:00' WHERE id=?")
    .run(row.id);
  const valid = {
    status: 'completed',
    identityVerified: true,
    responseAt: new Date().toISOString(),
    responseChannel: 'email',
    responseReference: 'Referencia sintética de envío manual',
  };
  const future = new Date(Date.now() + 86400000).toISOString();
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: { ...valid, responseAt: future },
      })
    ).status,
    422,
  );
  assert.equal(
    (await f.request('/api/privacy/requests/' + row.id, { method: 'PATCH', data: valid })).status,
    200,
  );
});

test('nuevas escrituras privadas limitan 20 intentos por actor sin bloquear otra empresa', async () => {
  const f = fixture(),
    data = {
      reason: 'Solicitud ficticia para verificar límite de intentos.',
      acknowledge: 'SOLICITAR CIERRE',
    };
  for (let i = 0; i < 20; i++)
    assert.equal(
      (await f.request('/api/privacy/closure', { method: 'POST', data })).status,
      i ? 409 : 201,
    );
  assert.equal((await f.request('/api/privacy/closure', { method: 'POST', data })).status, 429);
  assert.equal(
    (await f.request('/api/privacy/closure', { user: 'admin-b', method: 'POST', data })).status,
    201,
  );
});

test('ARCO asigna responsable de su empresa, confirma plazo y conserva evidencia manual sin DNI en auditoría', async () => {
  const f = fixture(),
    row = await intake(f);
  const list = await (await f.request('/api/privacy/requests')).json();
  assert.equal(list.requests[0].deadlineRequiresConfirmation, true);
  assert.equal(list.requests[0].dueDate, row.due_date);
  const review = {
    status: 'in_progress',
    identityVerified: true,
    notes: 'Comprobación proporcional por canal ficticio.',
  };
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: { ...review, assignedTo: 'admin-b' },
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        user: 'admin-b',
        data: review,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        user: 'collaborator-a',
        data: review,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: { ...review, dueDate: '2026-12-31' },
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: { ...review, deadlineConfirmed: true },
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: {
          ...review,
          assignedTo: 'admin-a',
          dueDate: '2026-12-31',
          deadlineConfirmed: true,
          deadlineNotes: 'Calendario y circunstancias revisados por responsable.',
        },
      })
    ).status,
    200,
  );
  const missing = await f.request('/api/privacy/requests/' + row.id, {
    method: 'PATCH',
    data: { status: 'completed', identityVerified: false },
  });
  assert.equal(missing.status, 422);
  assert.equal((await missing.json()).code, 'RESPONSE_EVIDENCE_REQUIRED');
  const responseAt = new Date().toISOString();
  assert.equal(
    (
      await f.request('/api/privacy/requests/' + row.id, {
        method: 'PATCH',
        data: {
          status: 'completed',
          identityVerified: false,
          responseAt,
          responseChannel: 'email',
          responseReference: 'Evidencia ficticia RESP-01',
          notes: 'Respuesta remitida por canal autorizado.',
        },
      })
    ).status,
    200,
  );
  const updated = f.db.prepare('SELECT * FROM privacy_requests WHERE id=?').get(row.id);
  assert.equal(updated.assigned_to, 'admin-a');
  assert.equal(updated.response_at, responseAt);
  assert.equal(updated.status, 'completed');
  const actions = await (await f.request('/api/privacy/requests/' + row.id + '/actions')).json();
  assert.equal(actions.actions.length, 2);
  assert.equal(actions.actions[1].kind, 'response');
  assert.equal(
    JSON.parse(actions.actions[1].details).responseReference,
    'Evidencia ficticia RESP-01',
  );
  assert.equal(
    (await f.request('/api/privacy/requests/' + row.id + '/actions', { user: 'admin-b' })).status,
    404,
  );
  const audits = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action='privacy.reviewed'")
    .all();
  assert.equal(audits.length, 2);
  assert.doesNotMatch(JSON.stringify(audits), /titular-ficticio|RESP-01|Respuesta remitida/);
});

test('cierre exige revisión del operador y evidencia; suspende sólo la empresa objetivo sin borrar datos', async () => {
  const f = fixture();
  const data = {
    reason: 'Solicitud sintética de cierre y devolución de información.',
    acknowledge: 'SOLICITAR CIERRE',
  };
  const created = await f.request('/api/privacy/closure', { method: 'POST', data });
  assert.equal(created.status, 201);
  assert.equal((await f.request('/api/privacy/closure', { method: 'POST', data })).status, 409);
  const row = f.db.prepare('SELECT * FROM account_closure_requests').get();
  assert.equal(f.db.prepare("SELECT active FROM tenants WHERE id='a'").get().active, 1);
  assert.equal(
    (await (await f.request('/api/privacy/closure', { user: 'admin-b' })).json()).requests.length,
    0,
  );
  assert.equal((await f.request('/api/admin/privacy/closures', { user: 'admin-a' })).status, 403);
  const url = '/api/admin/privacy/closures/' + row.id;
  const suspend = {
    status: 'suspended',
    authorityVerified: true,
    exportDisposition: 'delivered',
    exportReference: 'ENTREGA-FICTICIA-01',
    retentionDecision: 'Conservación por categorías revisada, sin borrado automático.',
    backupDecision: 'Copias privadas con revisión de acceso, rotación y reconciliación.',
    notes: 'Representación y decisiones comprobadas en prueba ficticia.',
    acknowledgement: 'SUSPENDER EMPRESA SIN BORRAR',
  };
  assert.equal(
    (await f.request(url, { user: 'operator', method: 'PATCH', data: suspend })).status,
    409,
  );
  assert.equal(
    (
      await f.request(url, {
        user: 'operator',
        method: 'PATCH',
        data: {
          status: 'in_review',
          authorityVerified: true,
          notes: 'Inicio de revisión por operador autorizado.',
        },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.request(url, {
        user: 'operator',
        method: 'PATCH',
        data: { ...suspend, backupDecision: '' },
      })
    ).status,
    422,
  );
  const completed = await f.request(url, { user: 'operator', method: 'PATCH', data: suspend });
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).deleted, 0);
  assert.equal(f.db.prepare("SELECT active FROM tenants WHERE id='a'").get().active, 0);
  assert.equal(f.db.prepare("SELECT active FROM tenants WHERE id='b'").get().active, 1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM user').get().n, 4);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM memberships WHERE tenant_id='a'").get().n, 2);
  assert.equal((await f.request('/api/privacy/requests')).status, 403);
  assert.equal((await f.request('/api/privacy/requests', { user: 'admin-b' })).status, 200);
  assert.equal(
    (await f.request(url, { user: 'operator', method: 'PATCH', data: suspend })).status,
    409,
  );
  const audits = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action='privacy.closure_reviewed'")
    .all();
  assert.equal(audits.length, 2);
  assert.doesNotMatch(JSON.stringify(audits), /ENTREGA-FICTICIA|Conservación|Representación/);
});

test('incidentes conservan aislamiento, responsable y evaluación manual; no simulan comunicaciones', async () => {
  const f = fixture();
  const data = {
    summary: 'Incidente ficticio sin datos personales reales.',
    severity: 'high',
    detectedAt: new Date(Date.now() - 3600000).toISOString(),
    assignedTo: 'admin-a',
  };
  assert.equal(
    (
      await f.request('/api/privacy/incidents', {
        method: 'POST',
        data: { ...data, assignedTo: 'admin-b' },
      })
    ).status,
    422,
  );
  assert.equal(
    (await f.request('/api/privacy/incidents', { user: 'collaborator-a', method: 'POST', data }))
      .status,
    403,
  );
  const created = await f.request('/api/privacy/incidents', { method: 'POST', data });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.communicationMode, 'manual');
  assert.equal(body.deadlineRequiresAssessment, true);
  const row = f.db.prepare('SELECT * FROM privacy_incidents').get();
  assert.equal(
    (await (await f.request('/api/privacy/incidents', { user: 'admin-b' })).json()).incidents
      .length,
    0,
  );
  const review = {
    status: 'closed',
    assignedTo: 'admin-a',
    authorityNotification: 'required',
    notificationReason: 'Evaluación y medidas registradas por el responsable.',
    communicationReference: '',
  };
  const url = '/api/privacy/incidents/' + row.id;
  assert.equal(
    (
      await f.request(url, {
        user: 'admin-b',
        method: 'PATCH',
        data: { ...review, assignedTo: 'admin-b' },
      })
    ).status,
    404,
  );
  assert.equal((await f.request(url, { method: 'PATCH', data: review })).status, 422);
  assert.equal(
    (await f.request(url, { method: 'PATCH', data: { ...review, status: 'escalated' } })).status,
    200,
  );
  assert.equal(
    (
      await f.request(url, {
        method: 'PATCH',
        data: { ...review, communicationReference: 'COMUNICACION-SINTETICA-01' },
      })
    ).status,
    200,
  );
  const final = f.db.prepare('SELECT * FROM privacy_incidents').get();
  assert.equal(final.status, 'closed');
  const audits = f.db
    .prepare("SELECT metadata FROM audit_events WHERE action LIKE 'privacy.incident%'")
    .all();
  assert.equal(audits.length, 3);
  assert.doesNotMatch(
    JSON.stringify(audits),
    /COMUNICACION-SINTETICA|Incidente ficticio|Evaluación y medidas/,
  );
});

test('migración de privacidad productiva es idéntica, aditiva y preserva expedientes anteriores', () => {
  const migration = readFileSync(
    new URL('../migrations/0017_privacy_operations.sql', import.meta.url),
    'utf8',
  );
  assert.equal(
    migration,
    readFileSync(
      new URL('../migrations-production/0017_privacy_operations.sql', import.meta.url),
      'utf8',
    ),
  );
  assert.doesNotMatch(migration, /\b(?:DROP|DELETE|UPDATE)\b/i);
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const file of readdirSync(new URL('../migrations/', import.meta.url))
    .filter((f) => f.endsWith('.sql') && !f.startsWith('0017'))
    .sort())
    db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  db.exec(
    "INSERT INTO tenants(id,name,slug,phone)VALUES('legacy','Negocio ficticio','legacy','999111222'); INSERT INTO privacy_requests(id,reference,tenant_id,type,email,details,consent_version,accepted_at)VALUES('legacy','DR-LEGACY','legacy','information','synthetic@example.test','Solicitud anterior ficticia','previous-version','2026-11-01T12:00:00Z')",
  );
  const original = db.prepare('SELECT * FROM privacy_requests').get();
  db.exec(migration);
  const after = db.prepare('SELECT * FROM privacy_requests').get();
  for (const [key, value] of Object.entries(original)) assert.equal(after[key], value);
  assert.equal(after.assigned_to, null);
  assert.equal(after.response_reference, '');
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
