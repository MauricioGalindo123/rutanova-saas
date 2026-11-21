import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { replaceLogo, putLogo, getLogo, deleteLogo } from '../server/logo-storage.ts';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE tenants(id TEXT PRIMARY KEY, logo_key TEXT); INSERT INTO tenants VALUES ('a','old-a'),('b','old-b')",
  );
  const objects = new Map([
    ['old-a', new Uint8Array([1])],
    ['old-b', new Uint8Array([2])],
  ]);
  let failUpdate = false;
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            return {
              async first() {
                if (failUpdate) throw Error('LOCAL_SIMULATED_DATABASE_FAILURE');
                return db.prepare(sql).get(...values) ?? null;
              },
            };
          },
        };
      },
    },
    FILES: {
      async put(key, bytes) {
        objects.set(key, bytes);
      },
      async delete(key) {
        objects.delete(key);
      },
    },
  };
  return {
    db,
    objects,
    env,
    fail() {
      failUpdate = true;
    },
  };
}
const image = new Uint8Array([137, 80, 78, 71]);

function productionFixture() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE staging_logo_objects(object_key TEXT PRIMARY KEY,content_type TEXT,byte_size INTEGER,chunk_count INTEGER);
    CREATE TABLE staging_logo_chunks(object_key TEXT REFERENCES staging_logo_objects(object_key) ON DELETE CASCADE,part INTEGER,body BLOB,PRIMARY KEY(object_key,part));
    CREATE TABLE tenants(id TEXT PRIMARY KEY,logo_key TEXT); INSERT INTO tenants VALUES('a',NULL),('b',NULL);`);
  const adapter = {
    prepare(sql) {
      const make = (values) => ({
        sql,
        values,
        async first() {
          return db.prepare(sql).get(...values) || null;
        },
        async all() {
          return { results: db.prepare(sql).all(...values) };
        },
        async run() {
          return db.prepare(sql).run(...values);
        },
        bind(...next) {
          return make(
            next.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
          );
        },
      });
      return make([]);
    },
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
  return {
    db,
    env: {
      DB: adapter,
      PRODUCTION_RELEASE_MODE: 'beta',
      PRODUCTION_LOGO_STORAGE: 'd1',
      APP_ORIGIN: 'https://rutanova-app.rutanova-saas.workers.dev',
    },
  };
}

test('logos productivos se guardan en D1 independiente sin R2 y conservan el logo de otra empresa', async () => {
  const f = productionFixture();
  try {
    const bytes = new Uint8Array(128 * 1024 + 11).fill(17);
    assert.equal(await replaceLogo(f.env, 'a', null, 'a/logo.png', bytes, 'image/png'), true);
    assert.equal(await replaceLogo(f.env, 'b', null, 'b/logo.png', image, 'image/png'), true);
    assert.deepEqual(new Uint8Array((await getLogo(f.env, 'a/logo.png')).body), bytes);
    assert.equal(
      f.db
        .prepare('SELECT COUNT(*) AS n FROM staging_logo_chunks WHERE object_key=?')
        .get('a/logo.png').n,
      2,
    );
    await deleteLogo(f.env, 'a/logo.png');
    assert.equal(await getLogo(f.env, 'a/logo.png'), null);
    assert.deepEqual(new Uint8Array((await getLogo(f.env, 'b/logo.png')).body), image);
    await assert.rejects(
      putLogo(f.env, 'oversize', new Uint8Array(2 * 1024 * 1024 + 1), 'image/png'),
      /LOGO_STORAGE_INVALID_OBJECT/,
    );
  } finally {
    f.db.close();
  }
});

test('dominio comercial conserva logos D1 separados sin activar R2', async () => {
  const f = productionFixture();
  f.env.APP_ORIGIN = 'https://app.rutanova.org.pe';
  try {
    assert.equal(await replaceLogo(f.env, 'a', null, 'a/logo.png', image, 'image/png'), true);
    const second = new Uint8Array([9, 8, 7]);
    assert.equal(await replaceLogo(f.env, 'b', null, 'b/logo.png', second, 'image/png'), true);
    await deleteLogo(f.env, 'a/logo.png');
    assert.equal(await getLogo(f.env, 'a/logo.png'), null);
    assert.deepEqual(new Uint8Array((await getLogo(f.env, 'b/logo.png')).body), second);
  } finally {
    f.db.close();
  }
});

test('configuración productiva incompleta o mixta falla cerrada sin llamar a FILES', async () => {
  const f = productionFixture();
  let externalCalls = 0;
  const files = {
    async put() {
      externalCalls++;
    },
    async get() {
      externalCalls++;
    },
    async delete() {
      externalCalls++;
    },
  };
  try {
    for (const patch of [
      { PRODUCTION_LOGO_STORAGE: undefined, FILES: files },
      { PRODUCTION_LOGO_STORAGE: 'r2', FILES: files },
      { APP_ORIGIN: 'https://other.example.test', FILES: files },
      { STAGING_FILES_MODE: 'd1' },
      { STAGING_RESTRICTED: 'true' },
      { FILES: files },
    ]) {
      const env = { ...f.env, ...patch };
      await assert.rejects(
        putLogo(env, 'private', image, 'image/png'),
        /LOGO_STORAGE_CONFIGURATION_INVALID/,
      );
      await assert.rejects(getLogo(env, 'private'), /LOGO_STORAGE_CONFIGURATION_INVALID/);
      await assert.rejects(deleteLogo(env, 'private'), /LOGO_STORAGE_CONFIGURATION_INVALID/);
    }
    assert.equal(externalCalls, 0);
  } finally {
    f.db.close();
  }
});
test('dos reemplazos concurrentes publican un solo logo sin dejar objetos huérfanos ni afectar otra empresa', async () => {
  const f = fixture();
  try {
    const results = await Promise.all([
      replaceLogo(f.env, 'a', 'old-a', 'new-a-1', image, 'image/png'),
      replaceLogo(f.env, 'a', 'old-a', 'new-a-2', image, 'image/png'),
    ]);
    assert.deepEqual(results.sort(), [false, true]);
    const winner = f.db.prepare("SELECT logo_key FROM tenants WHERE id='a'").get().logo_key;
    assert.deepEqual([...f.objects.keys()].sort(), [winner, 'old-b'].sort());
    assert.equal(f.db.prepare("SELECT logo_key FROM tenants WHERE id='b'").get().logo_key, 'old-b');
  } finally {
    f.db.close();
  }
});
test('un error de escritura conserva el logo anterior y elimina únicamente el nuevo', async () => {
  const f = fixture();
  f.fail();
  try {
    await assert.rejects(
      replaceLogo(f.env, 'a', 'old-a', 'new-a', image, 'image/png'),
      /LOCAL_SIMULATED_DATABASE_FAILURE/,
    );
    assert.deepEqual([...f.objects.keys()].sort(), ['old-a', 'old-b']);
    assert.equal(f.db.prepare("SELECT logo_key FROM tenants WHERE id='a'").get().logo_key, 'old-a');
  } finally {
    f.db.close();
  }
});
test('el primer logo admite null y una referencia anterior obsoleta no sobreescribe al ganador', async () => {
  const f = fixture();
  try {
    f.db.exec("INSERT INTO tenants VALUES ('c',NULL)");
    assert.equal(await replaceLogo(f.env, 'c', null, 'first-c', image, 'image/png'), true);
    assert.equal(await replaceLogo(f.env, 'c', null, 'stale-c', image, 'image/png'), false);
    assert.equal(f.objects.has('first-c'), true);
    assert.equal(f.objects.has('stale-c'), false);
  } finally {
    f.db.close();
  }
});
