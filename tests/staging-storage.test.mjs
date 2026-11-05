import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { putLogo, getLogo, deleteLogo } from '../server/logo-storage.ts';
import {
  createLocalBackup,
  verifyLocalBackup,
  restoreLocalBackup,
  inspectDatabase,
} from '../scripts/recovery.mjs';

function fixture(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON');
  db.exec(
    readFileSync(new URL('../migrations/0008_staging_logo_storage.sql', import.meta.url), 'utf8'),
  );
  const state = { failPart: undefined, arrayBlobs: false };
  function prepare(sql) {
    let values = [];
    return {
      bind(...args) {
        values = args.map((value) =>
          value instanceof ArrayBuffer ? new Uint8Array(value) : value,
        );
        return this;
      },
      async first() {
        return db.prepare(sql).get(...values) || null;
      },
      async all() {
        const rows = db.prepare(sql).all(...values);
        if (state.arrayBlobs)
          for (const row of rows)
            if (row.body instanceof Uint8Array) row.body = Array.from(row.body);
        return { results: rows };
      },
      async run() {
        if (sql.startsWith('INSERT INTO staging_logo_chunks') && values[1] === state.failPart)
          throw Error('synthetic chunk failure');
        return { meta: db.prepare(sql).run(...values) };
      },
    };
  }
  const DB = {
    prepare,
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db, state, env: { DB, STAGING_FILES_MODE: 'd1', STAGING_RESTRICTED: 'true' } };
}
const data = (size) => Uint8Array.from({ length: size }, (_, i) => (i * 31 + 7) % 256);
const body = async (env, key) => new Uint8Array((await getLogo(env, key)).body);

test('logos staging de 2 MiB se conservan byte por byte en 16 fragmentos D1 acotados', async () => {
  const { db, env } = fixture();
  try {
    const image = data(2 * 1024 * 1024);
    await putLogo(env, 'logos/synthetic/max.webp', image, 'image/webp');
    const object = await getLogo(env, 'logos/synthetic/max.webp');
    assert.equal(object.httpMetadata.contentType, 'image/webp');
    assert.deepEqual(new Uint8Array(object.body), image);
    const rows = db
      .prepare('SELECT COUNT(*) AS n, MAX(length(body)) AS max FROM staging_logo_chunks')
      .get();
    assert.equal(rows.n, 16);
    assert.equal(rows.max, 128 * 1024);
  } finally {
    db.close();
  }
});

test('reemplazo y borrado D1 eliminan fragmentos viejos sin afectar otro logo', async () => {
  const { db, env } = fixture();
  try {
    await putLogo(env, 'logos/a/same.png', data(250000), 'image/png');
    await putLogo(env, 'logos/b/other.jpg', data(17), 'image/jpeg');
    await putLogo(env, 'logos/a/same.png', data(37), 'image/png');
    assert.deepEqual(await body(env, 'logos/a/same.png'), data(37));
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM staging_logo_chunks WHERE object_key='logos/a/same.png'",
        )
        .get().n,
      1,
    );
    await deleteLogo(env, 'logos/a/same.png');
    assert.equal(await getLogo(env, 'logos/a/same.png'), null);
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM staging_logo_chunks WHERE object_key='logos/a/same.png'",
        )
        .get().n,
      0,
    );
    assert.deepEqual(await body(env, 'logos/b/other.jpg'), data(17));
  } finally {
    db.close();
  }
});

test('fallo de un fragmento revierte toda la sustitución y conserva el logo anterior', async () => {
  const { db, env, state } = fixture();
  try {
    await putLogo(env, 'logos/a/atomic.png', data(37), 'image/png');
    state.failPart = 1;
    await assert.rejects(
      putLogo(env, 'logos/a/atomic.png', data(200000), 'image/png'),
      /synthetic chunk failure/,
    );
    assert.deepEqual(await body(env, 'logos/a/atomic.png'), data(37));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM staging_logo_chunks').get().n, 1);
  } finally {
    db.close();
  }
});

test('modo D1 requiere staging restringido y rechaza tamaño o MIME inválidos antes de escribir', async () => {
  const { db, env } = fixture();
  try {
    for (const patch of [
      { STAGING_RESTRICTED: undefined },
      { STAGING_RESTRICTED: 'false' },
      { STAGING_FILES_MODE: 'other' },
    ])
      await assert.rejects(
        putLogo({ ...env, ...patch }, 'logos/a/rejected.png', data(1), 'image/png'),
        /CONFIGURATION_INVALID/,
      );
    for (const [image, mime] of [
      [new Uint8Array(), 'image/png'],
      [data(2097153), 'image/png'],
      [data(1), 'image/svg+xml'],
    ])
      await assert.rejects(putLogo(env, 'logos/a/rejected.png', image, mime), /INVALID_OBJECT/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM staging_logo_objects').get().n, 0);
    await assert.rejects(getLogo({ DB: env.DB }, 'logos/missing.png'), /NOT_CONFIGURED/);
  } finally {
    db.close();
  }
});

test('lector admite BLOB como array D1 y rechaza fragmentos truncados o ausentes', async () => {
  const { db, env, state } = fixture();
  try {
    await putLogo(env, 'logos/a/array.png', data(131080), 'image/png');
    state.arrayBlobs = true;
    assert.deepEqual(await body(env, 'logos/a/array.png'), data(131080));
    db.prepare(
      "UPDATE staging_logo_chunks SET body=? WHERE object_key='logos/a/array.png' AND part=1",
    ).run(data(3));
    await assert.rejects(getLogo(env, 'logos/a/array.png'), /INTEGRITY_FAILED/);
    db.exec("DELETE FROM staging_logo_chunks WHERE object_key='logos/a/array.png' AND part=1");
    await assert.rejects(getLogo(env, 'logos/a/array.png'), /INTEGRITY_FAILED/);
  } finally {
    db.close();
  }
});

test('sin flag los logos siguen utilizando R2 con MIME, stream y borrado originales', async () => {
  const calls = [];
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(data(3));
      controller.close();
    },
  });
  const env = {
    DB: {
      prepare() {
        throw Error('No debe consultar D1.');
      },
    },
    FILES: {
      async put(key, bytes, options) {
        calls.push(['put', key, Array.from(bytes), options]);
      },
      async get(key) {
        calls.push(['get', key]);
        return { body: stream, httpMetadata: { contentType: 'image/png' } };
      },
      async delete(key) {
        calls.push(['delete', key]);
      },
    },
  };
  await putLogo(env, 'logos/a/r2.png', data(3), 'image/png');
  const object = await getLogo(env, 'logos/a/r2.png');
  assert.equal(object.body, stream);
  assert.equal(object.httpMetadata.contentType, 'image/png');
  await deleteLogo(env, 'logos/a/r2.png');
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['put', 'get', 'delete'],
  );
  assert.deepEqual(calls[0][2], Array.from(data(3)));
  assert.equal(calls[0][3].httpMetadata.contentType, 'image/png');
});

test('respaldo y restauración incluyen logos D1 sin carpeta ni exportación R2', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rutanova-staging-storage-'));
  const database = join(root, 'source.sqlite');
  const { db, env } = fixture(database);
  db.exec(
    "CREATE TABLE tenants(id TEXT PRIMARY KEY,logo_key TEXT);INSERT INTO tenants VALUES ('a','logos/a/embedded.png')",
  );
  await putLogo(env, 'logos/a/embedded.png', data(180000), 'image/png');
  db.close();
  const backup = join(root, 'backup');
  const restored = join(root, 'restored');
  await createLocalBackup({ database, output: backup, acknowledgeStopped: true });
  const manifest = await verifyLocalBackup(backup);
  assert.deepEqual(manifest.embeddedLogoKeys, ['logos/a/embedded.png']);
  assert.deepEqual(manifest.logoKeys, ['logos/a/embedded.png']);
  assert.deepEqual(manifest.objects, []);
  await restoreLocalBackup({
    input: backup,
    target: restored,
    confirmation: 'RESTAURAR EN ENTORNO AISLADO',
  });
  assert.deepEqual(inspectDatabase(join(restored, 'database.sqlite')), inspectDatabase(database));
  const restoredDb = new DatabaseSync(join(restored, 'database.sqlite'), { readOnly: true });
  try {
    const chunks = restoredDb
      .prepare(
        "SELECT body FROM staging_logo_chunks WHERE object_key='logos/a/embedded.png' ORDER BY part",
      )
      .all();
    const actual = Buffer.concat(chunks.map((row) => Buffer.from(row.body)));
    assert.deepEqual(new Uint8Array(actual), data(180000));
  } finally {
    restoredDb.close();
  }
});

test('respaldo falla ante logo D1 incompleto y no confunde logos R2 ausentes con embebidos', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rutanova-staging-storage-invalid-'));
  const database = join(root, 'source.sqlite');
  const { db, env } = fixture(database);
  db.exec(
    "CREATE TABLE tenants(id TEXT PRIMARY KEY,logo_key TEXT);INSERT INTO tenants VALUES ('a','logos/a/embedded.png')",
  );
  await putLogo(env, 'logos/a/embedded.png', data(180000), 'image/png');
  db.exec('DELETE FROM staging_logo_chunks WHERE part=1');
  assert.throws(() => inspectDatabase(database), /logo embebido/);
  db.exec("DELETE FROM staging_logo_objects;UPDATE tenants SET logo_key='logos/a/external.png'");
  db.close();
  await assert.rejects(
    createLocalBackup({ database, output: join(root, 'backup'), acknowledgeStopped: true }),
    /Faltan objetos R2/,
  );
});
