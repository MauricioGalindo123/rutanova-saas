import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare, Log, LogLevel, Response, convertV4MiniflareOptions } from 'miniflare';
import { fileURLToPath } from 'node:url';

test(
  'cliente de agencias funciona en workerd sin seguir redirects ni enviar credenciales fuera del proveedor',
  { timeout: 30000 },
  async () => {
    const bundle = await build({
      stdin: {
        resolveDir: fileURLToPath(new URL('../', import.meta.url)),
        contents: `import {TrackingPeruClient} from './server/logistics.ts';export default{async fetch(){try{return Response.json(await new TrackingPeruClient('synthetic-logistics-secret').carriers());}catch(error){return Response.json({code:error.code},{status:503});}}};`,
      },
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      logLevel: 'silent',
    });
    let status = 200,
      calls = 0;
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        name: 'catalog-outbound-runtime-test',
        script: bundle.outputFiles[0].text,
        modules: true,
        compatibilityDate: '2026-10-28',
        compatibilityFlags: ['nodejs_compat'],
        host: '127.0.0.1',
        port: 0,
        cf: false,
        log: new Log(LogLevel.NONE),
        outboundService: async (request) => {
          calls++;
          assert.equal(request.url, 'https://api.tracking-peru.com/v1/carriers');
          assert.equal(request.method, 'GET');
          assert.equal(request.headers.get('X-API-Key'), 'synthetic-logistics-secret');
          return Response.json(
            { carriers: [{ id: 'shalom', enabled: true }] },
            { status, headers: { Location: 'https://untrusted.example.test/key' } },
          );
        },
      }),
    );
    try {
      let result = await mf.dispatchFetch('https://app.example.test/catalog');
      const successBody = await result.text();
      assert.equal(result.status, 200, successBody);
      assert.deepEqual(JSON.parse(successBody), [{ id: 'shalom', enabled: true }]);
      assert.equal(calls, 1);
      for (status of [302, 307, 429, 500]) {
        const previous = calls;
        result = await mf.dispatchFetch('https://app.example.test/catalog');
        assert.equal(result.status, 503);
        assert.doesNotMatch(await result.text(), /synthetic-logistics-secret|untrusted/);
        assert.equal(calls, previous + 1);
      }
    } finally {
      await mf.dispose();
    }
  },
);

test(
  'workerd valida Turnstile y envía correo sin seguir redirects ni transmitir secretos a otro host',
  { timeout: 30000 },
  async () => {
    const bundle = await build({
      stdin: {
        resolveDir: fileURLToPath(new URL('../', import.meta.url)),
        contents: `
        import { verifyTurnstile } from './server/turnstile.ts';
        import { sendAuthMailTransport } from './server/email-transport.ts';
        export default { async fetch(request) {
          if (new URL(request.url).pathname === '/turnstile') {
            const failure = await verifyTurnstile({ ENVIRONMENT:'production', TURNSTILE_SITE_KEY:'synthetic-site', TURNSTILE_SECRET_KEY:'synthetic-turnstile-secret' }, 'synthetic-token', { expectedHostname:'app.example.test', expectedAction:'registration', idempotencyKey:'f613ed8f-c7b6-4ea4-8dd4-9a35a4add8f0' });
            return Response.json(failure || { accepted:true }, { status:failure?.status || 200 });
          }
          try {
            await sendAuthMailTransport({ EMAIL_PROVIDER:'brevo', EMAIL_API_URL:'https://api.brevo.com/v3/smtp/email', EMAIL_API_TOKEN:'synthetic-mail-secret', EMAIL_FROM:'sender@example.test' }, 'recipient@example.test', 'https://app.example.test/verify?token=synthetic-personal-token', 'Prueba sintética');
            return Response.json({ accepted:true });
          } catch (error) { return Response.json({ code:error.message }, { status:503 }); }
        }};`,
      },
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      logLevel: 'silent',
    });
    let status = 200;
    const calls = [];
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        name: 'outbound-runtime-test',
        script: bundle.outputFiles[0].text,
        modules: true,
        compatibilityDate: '2026-10-28',
        compatibilityFlags: ['nodejs_compat'],
        host: '127.0.0.1',
        port: 0,
        cf: false,
        log: new Log(LogLevel.NONE),
        outboundService: async (request) => {
          calls.push(request.url);
          assert.equal(request.method, 'POST');
          if (request.url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
            assert.match(
              request.headers.get('content-type'),
              /^application\/x-www-form-urlencoded/,
            );
            assert.equal(
              new URLSearchParams(await request.text()).get('secret'),
              'synthetic-turnstile-secret',
            );
            return Response.json(
              { success: true, hostname: 'app.example.test', action: 'registration' },
              {
                status,
                headers: { Location: 'https://untrusted.example.test/turnstile-secret' },
              },
            );
          }
          assert.equal(request.url, 'https://api.brevo.com/v3/smtp/email');
          assert.equal(request.headers.get('api-key'), 'synthetic-mail-secret');
          return new Response('PRIVATE_PROVIDER_DETAIL', {
            status,
            headers: { Location: 'https://untrusted.example.test/mail-secret' },
          });
        },
      }),
    );
    try {
      for (const path of ['/turnstile', '/email']) {
        status = 200;
        const start = calls.length;
        const success = await mf.dispatchFetch('https://app.example.test' + path);
        assert.equal(
          calls.length,
          start + 1,
          'El runtime debe alcanzar una única llamada al proveedor simulado.',
        );
        assert.equal(success.status, 200);
        assert.deepEqual(await success.json(), { accepted: true });
        assert.equal(calls.length, start + 1);
        for (status of [302, 307, 500]) {
          const previous = calls.length;
          const failure = await mf.dispatchFetch('https://app.example.test' + path);
          assert.equal(failure.status, 503);
          const body = await failure.text();
          assert.match(
            body,
            path === '/turnstile' ? /CHALLENGE_UNAVAILABLE/ : /EMAIL_DELIVERY_FAILED/,
          );
          assert.doesNotMatch(
            body,
            /synthetic-(?:turnstile|mail)-secret|PRIVATE_PROVIDER_DETAIL|untrusted\.example/,
          );
          assert.equal(calls.length, previous + 1, 'No sigue redirects ni reintenta el POST.');
        }
      }
    } finally {
      await mf.dispose();
    }
  },
);
