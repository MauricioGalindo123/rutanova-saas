import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { registerHooks } from 'node:module';
import { Hono } from 'hono';
import { applyProductionMigrations } from '../scripts/production-check.mjs';
import { sqliteD1 } from '../scripts/helpers/sqlite-d1.mjs';
const localSource = new URL('../', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    return next(
      context.parentURL?.startsWith(localSource) &&
        /^\.\.?\//.test(specifier) &&
        !/\.[^/]+$/.test(specifier)
        ? specifier + '.ts'
        : specifier,
      context,
    );
  },
});
const {
  legalPacket,
  legalRegistrationStatements,
  validateLegalRegistration,
  registerLegalAcceptance,
} = await import('../server/legal-acceptance.ts');
function fixture() {
  const db = new DatabaseSync(':memory:');
  applyProductionMigrations(db);
  for (const tenant of ['a', 'b']) {
    db.prepare('INSERT INTO tenants(id,name,slug,phone) VALUES(?,?,?,?)').run(
      tenant,
      'Negocio ficticio ' + tenant,
      tenant,
      '999111222',
    );
    db.prepare('INSERT INTO user(id,name,email,created_at,updated_at) VALUES(?,?,?,?,?)').run(
      tenant,
      'Persona ficticia',
      tenant + '@example.test',
      1,
      1,
    );
    db.prepare("INSERT INTO memberships(id,tenant_id,user_id,role) VALUES(?,?,?,'admin')").run(
      tenant,
      tenant,
      tenant,
    );
    db.prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES(?,'gratis')").run(tenant);
  }
  const env = {
    DB: sqliteD1(db),
    PRODUCTION_RELEASE_MODE: 'verification',
    PRODUCTION_LEGAL_APPROVED: 'true',
    PRODUCTION_LEGAL_VERSION: '2026-11-23-commercial-v2',
    PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
    LEGAL_OPERATOR_NAME: 'Operador ficticio',
    LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
    LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
  };
  return { db, env };
}
const accepted = (p) => ({
  termsAccepted: true,
  legalVersion: p.version,
  legalDigest: p.digest,
  dpaAccepted: true,
  authorityConfirmed: true,
});
test('avisos comerciales tienen texto íntegro sin identidad privada y huellas de contenido y operador', async () => {
  const f = fixture();
  try {
    const packet = await legalPacket(f.env);
    assert.equal(packet.documents.length, 3);
    assert.match(packet.digest, /^[a-f0-9]{64}$/);
    for (const doc of packet.documents) {
      assert.ok(doc.markdown.length > 5000);
      assert.match(doc.markdown, /Excel \(\.xlsx\)/);
      assert.match(doc.markdown, /delivery propio/);
      assert.doesNotMatch(doc.markdown, /BORRADOR PRIVADO|\{\{OPERADOR_PRIVADO\}\}/);
      assert.match(doc.sha256, /^[a-f0-9]{64}$/);
    }
    const changed = await legalPacket({
      ...f.env,
      LEGAL_OPERATOR_ADDRESS: 'Otra dirección ficticia',
    });
    assert.notEqual(changed.digest, packet.digest);
    for (const override of [
      { PRODUCTION_LEGAL_VERSION: '' },
      { PRODUCTION_LEGAL_VERSION: 'otra-version' },
      { PRODUCTION_LEGAL_APPROVED: 'false' },
      { LEGAL_OPERATOR_NAME: '' },
    ])
      await assert.rejects(legalPacket({ ...f.env, ...override }), (e) => e.status === 503);
  } finally {
    f.db.close();
  }
});
test('aceptación exige versión/huella exactas, términos, DPA y representación antes de crear cuenta', async () => {
  const f = fixture();
  try {
    const packet = await legalPacket(f.env),
      data = accepted(packet);
    for (const change of [
      { dpaAccepted: false },
      { authorityConfirmed: false },
      { termsAccepted: false },
    ])
      await assert.rejects(
        validateLegalRegistration(f.env, { ...data, ...change }),
        (e) => e.status === 422,
      );
    for (const change of [
      { legalVersion: '' },
      { legalVersion: 'anterior' },
      { legalDigest: '0'.repeat(64) },
    ])
      await assert.rejects(
        validateLegalRegistration(f.env, { ...data, ...change }),
        (e) => e.status === 409,
      );
    await validateLegalRegistration(f.env, data);
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM legal_releases').get().n, 0);
  } finally {
    f.db.close();
  }
});
test('aceptación archiva los tres avisos y fecha, es idempotente y no admite cambiar el contenido de una versión', async () => {
  const f = fixture();
  try {
    const packet = await legalPacket(f.env),
      data = accepted(packet);
    for (let n = 0; n < 2; n++)
      await f.env.DB.batch(await legalRegistrationStatements(f.env, 'a', 'a', data));
    const release = f.db.prepare('SELECT * FROM legal_releases').get();
    assert.equal(release.version, packet.version);
    assert.deepEqual(JSON.parse(release.documents_json), packet.documents);
    assert.ok(packet.documents.every((doc) => doc.effectiveAt === packet.effectiveAt));
    assert.notEqual(release.created_at, packet.effectiveAt);
    const rows = f.db.prepare('SELECT * FROM legal_acceptances').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].tenant_id, 'a');
    assert.equal(rows[0].authority_confirmed, 1);
    assert.ok(Number.isFinite(Date.parse(rows[0].accepted_at)));
    assert.throws(() => f.db.exec("UPDATE legal_releases SET version='alterada'"));
    assert.throws(() => f.db.exec('UPDATE legal_acceptances SET accepted_at=accepted_at'));
    const otherEnv = { ...f.env, LEGAL_OPERATOR_ADDRESS: 'Cambio posterior ficticio' },
      otherPacket = await legalPacket(otherEnv);
    await assert.rejects(
      f.env.DB.batch(await legalRegistrationStatements(otherEnv, 'b', 'b', accepted(otherPacket))),
    );
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM legal_acceptances').get().n, 1);
    const changedDate = { ...f.env, PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-19T17:00:00.000Z' };
    await assert.rejects(
      validateLegalRegistration(changedDate, accepted(await legalPacket(changedDate))),
      (e) => e.status === 409,
    );
    assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    f.db.close();
  }
});
test('aceptación específica queda aislada por empresa y colaborador no puede aceptar por el negocio', async () => {
  const f = fixture();
  try {
    const packet = await legalPacket(f.env);
    await f.env.DB.batch(await legalRegistrationStatements(f.env, 'a', 'a', accepted(packet)));
    const app = new Hono();
    app.onError((e, c) => (e.getResponse ? e.getResponse() : c.json({ error: 'failure' }, 500)));
    app.use('*', async (c, next) => {
      const tenant = c.req.header('x-tenant') || 'a';
      c.set('principal', {
        user: { id: tenant, email: tenant + '@example.test' },
        tenant: { id: tenant },
        membership: { role: c.req.header('x-role') || 'admin', permissions: [] },
      });
      await next();
    });
    registerLegalAcceptance(app);
    const read = await app.request(
      'https://example.test/api/legal/acceptance',
      { headers: { 'x-tenant': 'b' } },
      f.env,
    );
    assert.equal((await read.json()).required, true);
    const denied = await app.request(
      'https://example.test/api/legal/acceptance',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-role': 'collaborator' },
        body: JSON.stringify(accepted(packet)),
      },
      f.env,
    );
    assert.equal(denied.status, 403);
    const response = await app.request(
      'https://example.test/api/legal/acceptance',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-tenant': 'b' },
        body: JSON.stringify(accepted(packet)),
      },
      f.env,
    );
    assert.equal(response.status, 200);
    const event = f.db
      .prepare("SELECT tenant_id,metadata FROM audit_events WHERE action='legal.accept'")
      .get();
    assert.equal(event.tenant_id, 'b');
    assert.deepEqual(JSON.parse(event.metadata), {
      version: packet.version,
      digest: packet.digest,
      dpaAccepted: true,
      authorityConfirmed: true,
    });
    assert.equal(f.db.prepare('SELECT COUNT(*) n FROM legal_acceptances').get().n, 2);
  } finally {
    f.db.close();
  }
});

for (const priorVersion of ['2026-11-20-controlled-v2', '2026-11-21-commercial-v1'])
  test(
    'la revisión nueva conserva ' + priorVersion + ' sin aceptaciones retroactivas',
    async () => {
      const f = fixture();
      try {
        const priorDigest = '9'.repeat(64);
        const priorDocuments = JSON.stringify([
          { id: 'privacidad', markdown: 'Texto anterior sintético' },
        ]);
        f.db
          .prepare(
            'INSERT INTO legal_releases(version,digest,documents_json,operator_json,created_at) VALUES(?,?,?,?,?)',
          )
          .run(priorVersion, priorDigest, priorDocuments, '{}', '2026-11-20T17:00:00.000Z');
        f.db
          .prepare(
            'INSERT INTO legal_acceptances(id,tenant_id,user_id,release_digest,terms_accepted,dpa_accepted,authority_confirmed,accepted_at) VALUES(?,?,?,?,1,1,1,?)',
          )
          .run('prior', 'a', 'a', priorDigest, '2026-11-20T17:01:00.000Z');
        const packet = await legalPacket(f.env);
        await assert.rejects(
          validateLegalRegistration(f.env, {
            ...accepted(packet),
            legalVersion: priorVersion,
            legalDigest: priorDigest,
          }),
          (error) => error.status === 409,
        );
        assert.equal(
          f.db
            .prepare('SELECT COUNT(*) n FROM legal_acceptances WHERE release_digest=?')
            .get(packet.digest).n,
          0,
        );
        await f.env.DB.batch(await legalRegistrationStatements(f.env, 'a', 'a', accepted(packet)));
        assert.equal(f.db.prepare('SELECT COUNT(*) n FROM legal_releases').get().n, 2);
        assert.equal(f.db.prepare('SELECT COUNT(*) n FROM legal_acceptances').get().n, 2);
        assert.equal(
          f.db.prepare('SELECT documents_json FROM legal_releases WHERE digest=?').get(priorDigest)
            .documents_json,
          priorDocuments,
        );
        assert.equal(
          f.db.prepare('SELECT accepted_at FROM legal_acceptances WHERE id=?').get('prior')
            .accepted_at,
          '2026-11-20T17:01:00.000Z',
        );
      } finally {
        f.db.close();
      }
    },
  );
