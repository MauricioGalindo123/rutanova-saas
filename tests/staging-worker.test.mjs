import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, Log, LogLevel, convertV4MiniflareOptions, Response } from 'miniflare';
import { fileURLToPath } from 'node:url';

test(
  'Worker aplica el gate antes de ASSETS y API con el bundle real de staging',
  { timeout: 60000 },
  async () => {
    let assetCalls = 0;
    const env = {
      ENVIRONMENT: 'production',
      APP_ORIGIN: 'https://rutanova-staging.tiendamm.workers.dev',
      BETTER_AUTH_URL: 'https://rutanova-staging.tiendamm.workers.dev',
      BETTER_AUTH_SECRET: 'synthetic-auth-secret-with-more-than-32-characters',
      STAGING_RESTRICTED: 'true',
      STAGING_ALLOWED_EMAIL: 'owner@example.test',
      STAGING_HTTP_GATE: 'true',
      STAGING_HTTP_PASSWORD: 'synthetic-private-gate-with-more-than-32-characters',
    };
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        name: 'staging-gate-bundle-test',
        scriptPath: fileURLToPath(new URL('../dist-worker-staging/index.js', import.meta.url)),
        modules: true,
        compatibilityDate: '2026-10-28',
        compatibilityFlags: ['nodejs_compat'],
        host: '127.0.0.1',
        port: 0,
        cf: false,
        log: new Log(LogLevel.NONE),
        bindings: env,
        serviceBindings: {
          ASSETS: async () => {
            assetCalls++;
            return new Response('Synthetic asset fixture', {
              headers: { 'Cache-Control': 'public,max-age=3600' },
            });
          },
        },
        outboundService: async () => new Response('Network disabled in test', { status: 403 }),
      }),
    );
    try {
      for (const path of [
        '/',
        '/form/test',
        '/assets/app.js',
        '/rutanova-mapa-integrado.webp',
        '/api/health',
      ])
        for (const method of ['GET', 'HEAD', 'OPTIONS']) {
          const response = await mf.dispatchFetch(env.APP_ORIGIN + path, { method });
          assert.equal(response.status, 401);
          assert.match(response.headers.get('Cache-Control'), /no-store/);
        }
      assert.equal(assetCalls, 0);
      const headers = {
        Authorization:
          'Basic ' +
          Buffer.from(env.STAGING_ALLOWED_EMAIL + ':' + env.STAGING_HTTP_PASSWORD).toString(
            'base64',
          ),
      };
      const asset = await mf.dispatchFetch(env.APP_ORIGIN + '/', { headers });
      assert.equal(asset.status, 200);
      assert.equal(await asset.text(), 'Synthetic asset fixture');
      assert.match(asset.headers.get('Cache-Control'), /no-store/);
      const health = await mf.dispatchFetch(env.APP_ORIGIN + '/api/health', { headers });
      assert.equal(health.status, 200);
      assert.equal(assetCalls, 1);
    } finally {
      await mf.dispose();
    }
  },
);
