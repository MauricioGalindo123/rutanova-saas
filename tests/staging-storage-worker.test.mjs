import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import {
  Miniflare,
  Log,
  LogLevel,
  convertV4MiniflareOptions,
  Response as LocalResponse,
} from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';

const root = fileURLToPath(new URL('..', import.meta.url));
const bytes = (size, seed = 7) =>
  Uint8Array.from({ length: size }, (_, index) => (index * 31 + seed) % 256);

test(
  'workerd y D1 local conservan logo de 2 MiB, reemplazo, rollback y borrado sin R2',
  { timeout: 60000 },
  async () => {
    const bundled = await build({
      stdin: {
        contents: `
        import { putLogo, getLogo, deleteLogo } from './server/logo-storage.ts';
        export default {
          async fetch(request, env) {
            const key = 'logos/synthetic/operator.webp';
            try {
              if (request.method === 'PUT') {
                await putLogo(env, key, new Uint8Array(await request.arrayBuffer()), request.headers.get('Content-Type'));
                return Response.json({ saved: true });
              }
              if (request.method === 'DELETE') {
                await deleteLogo(env, key);
                return Response.json({ deleted: true });
              }
              const object = await getLogo(env, key);
              return object ? new Response(object.body, { headers: { 'Content-Type': object.httpMetadata.contentType } }) : new Response(null, { status: 404 });
            } catch (error) {
              return Response.json({ error: error.message }, { status: 500 });
            }
          }
        };
      `,
        resolveDir: root,
        sourcefile: 'staging-storage-worker-fixture.ts',
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'neutral',
      target: 'es2022',
    });
    let outboundCalls = 0;
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        name: 'rutanova-storage-isolated-worker-test',
        modules: true,
        script: bundled.outputFiles[0].text,
        compatibilityDate: '2026-10-28',
        host: '127.0.0.1',
        port: 0,
        cf: false,
        log: new Log(LogLevel.NONE),
        logRequests: false,
        bindings: { STAGING_FILES_MODE: 'd1', STAGING_RESTRICTED: 'true' },
        d1Databases: { DB: '00000000-0000-0000-0000-000000000098' },
        outboundService: async () => {
          outboundCalls++;
          return new LocalResponse('External requests disabled in storage test.', { status: 403 });
        },
      }),
    );
    try {
      const db = await mf.getD1Database('DB');
      for (const sql of unstable_splitSqlQuery(
        readFileSync(
          new URL('../migrations/0008_staging_logo_storage.sql', import.meta.url),
          'utf8',
        ),
      ))
        await db.prepare(sql).run();
      const dispatch = (method, body) =>
        mf.dispatchFetch('http://127.0.0.1/logo-test', {
          method,
          ...(body ? { body, headers: { 'Content-Type': 'image/webp' } } : {}),
        });
      async function put(image) {
        const response = await dispatch('PUT', image);
        assert.equal(response.status, 200, 'La escritura D1 real debe aceptar el logo completo.');
        await response.arrayBuffer();
      }
      async function checkBody(image) {
        const response = await dispatch('GET');
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Content-Type'), 'image/webp');
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), image);
      }
      const maximum = bytes(2 * 1024 * 1024);
      await put(maximum);
      await checkBody(maximum);
      const chunks = await db
        .prepare('SELECT COUNT(*) AS n,MAX(length(body)) AS max FROM staging_logo_chunks')
        .first();
      assert.equal(chunks.n, 16);
      assert.equal(chunks.max, 128 * 1024);

      const small = bytes(37);
      await put(small);
      await checkBody(small);
      assert.equal(
        (await db.prepare('SELECT COUNT(*) AS n FROM staging_logo_chunks').first()).n,
        1,
      );

      // This trigger exists only inside this disposable local D1.
      await db
        .prepare(
          "CREATE TRIGGER storage_test_abort BEFORE INSERT ON staging_logo_chunks WHEN NEW.part=1 BEGIN SELECT RAISE(ABORT,'synthetic_chunk_failure'); END",
        )
        .run();
      const failure = await dispatch('PUT', maximum);
      assert.equal(failure.status, 500);
      assert.match((await failure.json()).error, /synthetic_chunk_failure/);
      await checkBody(small);
      assert.equal(
        (await db.prepare('SELECT COUNT(*) AS n FROM staging_logo_chunks').first()).n,
        1,
      );
      await db.prepare('DROP TRIGGER storage_test_abort').run();

      const replacement = bytes(2 * 1024 * 1024, 19);
      await put(replacement);
      await checkBody(replacement);
      const deleted = await dispatch('DELETE');
      assert.equal(deleted.status, 200);
      await deleted.arrayBuffer();
      const missing = await dispatch('GET');
      assert.equal(missing.status, 404);
      await missing.arrayBuffer();
      assert.equal(
        (await db.prepare('SELECT COUNT(*) AS n FROM staging_logo_objects').first()).n,
        0,
      );
      assert.equal(
        (await db.prepare('SELECT COUNT(*) AS n FROM staging_logo_chunks').first()).n,
        0,
      );
      assert.equal(outboundCalls, 0);
    } finally {
      await mf.dispose();
    }
  },
);
