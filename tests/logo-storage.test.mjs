import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { replaceLogo } from '../server/logo-storage.ts';

function fixture() {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE tenants(id TEXT PRIMARY KEY, logo_key TEXT); INSERT INTO tenants VALUES ('a','old-a'),('b','old-b')");
  const objects = new Map([['old-a',new Uint8Array([1])],['old-b',new Uint8Array([2])]]);
  let failUpdate = false;
  const env = {
    DB: { prepare(sql) { return { bind(...values) { return { async first() {
      if (failUpdate) throw Error('LOCAL_SIMULATED_DATABASE_FAILURE');
      return db.prepare(sql).get(...values) ?? null;
    } }; } }; } },
    FILES: { async put(key, bytes) { objects.set(key, bytes); }, async delete(key) { objects.delete(key); } },
  };
  return { db, objects, env, fail() { failUpdate = true; } };
}
const image = new Uint8Array([137,80,78,71]);
test('dos reemplazos concurrentes publican un solo logo sin dejar objetos huérfanos ni afectar otra empresa', async () => {
  const f = fixture();
  try {
    const results = await Promise.all([
      replaceLogo(f.env,'a','old-a','new-a-1',image,'image/png'),
      replaceLogo(f.env,'a','old-a','new-a-2',image,'image/png'),
    ]);
    assert.deepEqual(results.sort(),[false,true]);
    const winner = f.db.prepare("SELECT logo_key FROM tenants WHERE id='a'").get().logo_key;
    assert.deepEqual([...f.objects.keys()].sort(), [winner,'old-b'].sort());
    assert.equal(f.db.prepare("SELECT logo_key FROM tenants WHERE id='b'").get().logo_key,'old-b');
  } finally { f.db.close(); }
});
test('un error de escritura conserva el logo anterior y elimina únicamente el nuevo', async () => {
  const f = fixture(); f.fail();
  try {
    await assert.rejects(replaceLogo(f.env,'a','old-a','new-a',image,'image/png'), /LOCAL_SIMULATED_DATABASE_FAILURE/);
    assert.deepEqual([...f.objects.keys()].sort(),['old-a','old-b']);
    assert.equal(f.db.prepare("SELECT logo_key FROM tenants WHERE id='a'").get().logo_key,'old-a');
  } finally { f.db.close(); }
});
test('el primer logo admite null y una referencia anterior obsoleta no sobreescribe al ganador', async () => {
  const f = fixture();
  try {
    f.db.exec("INSERT INTO tenants VALUES ('c',NULL)");
    assert.equal(await replaceLogo(f.env,'c',null,'first-c',image,'image/png'),true);
    assert.equal(await replaceLogo(f.env,'c',null,'stale-c',image,'image/png'),false);
    assert.equal(f.objects.has('first-c'),true); assert.equal(f.objects.has('stale-c'),false);
  } finally { f.db.close(); }
});
