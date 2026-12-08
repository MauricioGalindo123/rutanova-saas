import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { fixture } from './tracking-fixture.mjs';
import { saveTrackingGuide, issueTrackingLink } from '../server/tracking-service.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';
import { productionFetch } from '../server/production-gate.ts';
import { digestTracking } from '../server/tracking-domain.ts';
import { createHmac } from 'node:crypto';

mkdirSync(new URL('../.test-state/', import.meta.url), { recursive: true });
const outfile = new URL('../.test-state/tracking-integration-entry.mjs', import.meta.url);
await build({
  entryPoints: [
    new URL('../server/index.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  ],
  outfile: outfile.pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  platform: 'node',
  format: 'esm',
  packages: 'external',
  bundle: true,
  logLevel: 'silent',
});
const { app } = await import(
  pathToFileURL(outfile.pathname.replace(/^\/([A-Za-z]:)/, '$1')).href + '?tracking-integration'
);
const context = { waitUntil() {}, passThroughOnException() {} };
function runtime(env) {
  const origin = 'https://app.rutanova.org.pe';
  return {
    ...env,
    ENVIRONMENT: 'production',
    APP_ORIGIN: origin,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: 'SYNTHETIC_AUTH_SECRET_ONLY_012345678901234567890',
    PRODUCTION_RELEASE_MODE: 'commercial',
    PRODUCTION_PUBLIC_REGISTRATION: 'false',
    PAID_SUBSCRIPTIONS_ENABLED: 'false',
    PRODUCTION_LEGAL_APPROVED: 'true',
    PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
    PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-23T12:00:00.000Z',
    LEGAL_OPERATOR_NAME: 'Operador sintético',
    LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia',
    LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
    PRODUCTION_EMAIL_APPROVED: 'true',
    EMAIL_PROVIDER: 'brevo',
    EMAIL_API_URL: 'https://api.brevo.com/v3/smtp/email',
    EMAIL_API_TOKEN: 'SYNTHETIC_EMAIL_ONLY',
    EMAIL_FROM: 'owner@example.test',
    TURNSTILE_SITE_KEY: 'SYNTHETIC_SITE',
    TURNSTILE_SECRET_KEY: 'SYNTHETIC_TURNSTILE',
    PRODUCTION_BETA_EMAILS: '["one@example.test"]',
    PRODUCTION_LOGO_STORAGE: 'd1',
    PRODUCTION_PILOT_DAYS: '14',
    RETENTION_MODE: 'dry-run',
    TRACKING_DIRECT_MODE: 'off',
    LOGISTICS_CATALOG_CACHE_APPROVED: 'false',
    REMINDERS_JOB_ENABLED: 'false',
  };
}
test('real app middleware admits token GET without tenant slug/session, and repeated views never fetch provider', async () => {
  const f = fixture(),
    originalFetch = globalThis.fetch;
  let external = 0;
  globalThis.fetch = async () => {
    external++;
    throw Error('EXTERNAL_REQUEST_FORBIDDEN');
  };
  try {
    await saveTrackingGuide(f.env, f.p, 'one', {
      carrierId: 'marvisur',
      trackingNumber: 'SYNTHETIC-GUIDE',
    });
    const link = await issueTrackingLink(f.env, f.p, 'one');
    const env = runtime(f.env);
    for (let index = 0; index < 5; index++) {
      const response = await app.fetch(
        new Request('https://app.rutanova.org.pe/api/public/tracking/' + link.token),
        env,
        context,
      );
      assert.equal(response.status, 200, await response.clone().text());
      const text = await response.text();
      assert(
        !/PRIVATE RECIPIENT|999111222|12345678|PRIVATE NOTES|SYNTHETIC-GUIDE|securityCode/.test(
          text,
        ),
      );
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    }
    assert.equal(external, 0);
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_provider_attempts').get().n, 0);
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_direct_attempts').get().n, 0);
  } finally {
    globalThis.fetch = originalFetch;
    f.db.close();
  }
});
test('real browser-CSRF middleware exception accepts signed raw ping but still rejects invalid HMAC', async () => {
  const f = fixture();
  try {
    const env = {
      ...runtime(f.env),
      TRACKING_WEBHOOKS_ENABLED: 'true',
      TRACKING_WEBHOOK_SECRET: 'SYNTHETIC_WEBHOOK_SECRET_0123456789',
    };
    const body = '{ "challenge": "SYNTHETIC-CHALLENGE" }',
      stamp = String(Math.floor(Date.now() / 1000));
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(env.TRACKING_WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const signature = Buffer.from(
      await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(stamp + '.' + body)),
    ).toString('hex');
    const headers = {
      'Content-Type': 'application/json',
      Origin: 'https://external-provider.example.test',
      'Sec-Fetch-Site': 'cross-site',
      'X-Webhook-Event': 'webhook.ping',
      'X-Webhook-Event-Id': 'synthetic-ping',
      'X-Webhook-Signature': `t=${stamp},v1=${signature}`,
    };
    const valid = await app.fetch(
      new Request('https://app.rutanova.org.pe/api/integrations/tracking-peru/webhook', {
        method: 'POST',
        headers,
        body,
      }),
      env,
      context,
    );
    assert.equal(valid.status, 200, await valid.clone().text());
    assert.equal(await valid.text(), 'SYNTHETIC-CHALLENGE');
    const invalid = await app.fetch(
      new Request('https://app.rutanova.org.pe/api/integrations/tracking-peru/webhook', {
        method: 'POST',
        headers: { ...headers, 'X-Webhook-Signature': `t=${stamp},v1=${'0'.repeat(64)}` },
        body,
      }),
      env,
      context,
    );
    assert.equal(invalid.status, 401);
  } finally {
    f.db.close();
  }
});
test('production asset allowlist serves only token tracking route with noindex, never arbitrary routes', async () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TABLE production_meta(id INTEGER PRIMARY KEY,purpose TEXT); INSERT INTO production_meta VALUES(1,'rutanova-production-v1')",
    );
    const env = {
      ...runtime(f.env),
      ASSETS: {
        fetch: async () =>
          new Response('<!doctype html><main>synthetic assets</main>', {
            headers: { 'Content-Type': 'text/html' },
          }),
      },
    };
    for (const path of [
      '/seguimiento/' + 'a'.repeat(64),
      '/seguimiento/invalid',
      '/seguimiento/' + 'a'.repeat(64) + '/extra',
    ]) {
      const response = await productionFetch(
        new Request('https://app.rutanova.org.pe' + path),
        env,
        context,
        async (request) => env.ASSETS.fetch(request),
      );
      assert.equal(response.status, path === '/seguimiento/' + 'a'.repeat(64) ? 200 : 404);
      if (response.status === 200) assert.match(response.headers.get('x-robots-tag'), /noindex/);
    }
  } finally {
    f.db.close();
  }
});

test('initial nested ping passes production and CSRF gates once atomically, writing only a metadata receipt', async () => {
  const f = fixture(),
    originalFetch = globalThis.fetch;
  let external = 0;
  globalThis.fetch = async () => {
    external++;
    throw Error('EXTERNAL_REQUEST_FORBIDDEN');
  };
  try {
    f.db.exec(
      "CREATE TABLE production_meta(id INTEGER PRIMARY KEY,purpose TEXT); INSERT INTO production_meta VALUES(1,'rutanova-production-v1')",
    );
    const token = 'a'.repeat(64),
      tokenHash = await digestTracking(token);
    const env = {
      ...runtime(f.env),
      TRACKING_AUTOMATIC_ENABLED: 'false',
      TRACKING_WEBHOOKS_ENABLED: 'false',
      TRACKING_WEBHOOK_BOOTSTRAP_SHA256: tokenHash,
      TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT: new Date(Date.now() + 120000).toISOString(),
    };
    const body = JSON.stringify({
      event: 'webhook.ping',
      data: { challenge: 'INITIAL-SYNTHETIC-CHALLENGE' },
    });
    const send = () =>
      productionFetch(
        new Request(
          'https://app.rutanova.org.pe/api/integrations/tracking-peru/webhook?registration=' +
            token,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: 'https://external-provider.example.test',
              'Sec-Fetch-Site': 'cross-site',
              'X-Webhook-Event': 'webhook.ping',
            },
            body,
          },
        ),
        env,
        context,
        (request, bindings, ctx) => app.fetch(request, bindings, ctx),
      );
    const before = f.db.prepare('SELECT total_changes() AS n').get().n;
    const responses = await Promise.all([send(), send()]);
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
    assert.equal(
      await responses.find((r) => r.status === 200).text(),
      'INITIAL-SYNTHETIC-CHALLENGE',
    );
    assert.equal(
      (await responses.find((r) => r.status === 409).json()).error,
      'WEBHOOK_BOOTSTRAP_USED',
    );
    assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n - before, 1);
    const receipt = f.db.prepare('SELECT * FROM tracking_webhook_events').get();
    assert.equal(receipt.event_id, 'bootstrap:' + tokenHash);
    assert.equal(receipt.event_type, 'webhook.ping.bootstrap');
    assert.equal(receipt.payload_hash, await digestTracking(new TextEncoder().encode(body)));
    assert.equal(receipt.processing_key, 'bootstrap-consumed');
    assert.equal(JSON.stringify(receipt).includes(token), false);
    assert.equal(JSON.stringify(receipt).includes('INITIAL-SYNTHETIC-CHALLENGE'), false);
    assert.equal(external, 0);
  } finally {
    globalThis.fetch = originalFetch;
    f.db.close();
  }
});

test('bootstrap rejects bad nonce, expired or overlong window, unsigned non-ping and existing normal operation without writes', async () => {
  const f = fixture();
  try {
    const token = 'a'.repeat(64);
    const base = {
      ...runtime(f.env),
      TRACKING_AUTOMATIC_ENABLED: 'false',
      TRACKING_WEBHOOKS_ENABLED: 'false',
      TRACKING_WEBHOOK_BOOTSTRAP_SHA256: await digestTracking(token),
      TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT: new Date(Date.now() + 120000).toISOString(),
    };
    const nested = { event: 'webhook.ping', data: { challenge: 'SYNTHETIC-CHALLENGE' } };
    const cases = [
      { env: base, token: 'b'.repeat(64), status: 401, error: 'WEBHOOK_BOOTSTRAP_UNAUTHORIZED' },
      {
        env: {
          ...base,
          TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT: new Date(Date.now() - 1000).toISOString(),
        },
        status: 503,
      },
      {
        env: {
          ...base,
          TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT: new Date(Date.now() + 600000).toISOString(),
        },
        status: 503,
      },
      { env: { ...base, TRACKING_AUTOMATIC_ENABLED: 'true' }, status: 503 },
      { env: { ...base, TRACKING_WEBHOOKS_ENABLED: 'true' }, status: 503 },
      { env: { ...base, TRACKING_WEBHOOK_SECRET: 'ALREADY-INSTALLED-SECRET' }, status: 503 },
      {
        env: base,
        event: 'tracking.updated',
        status: 422,
        error: 'WEBHOOK_BOOTSTRAP_PING_REQUIRED',
      },
      {
        env: base,
        body: { event: 'tracking.updated', data: nested.data },
        status: 422,
        error: 'WEBHOOK_BOOTSTRAP_PING_REQUIRED',
      },
      {
        env: base,
        body: { challenge: 'ROOT-ONLY-UNSIGNED' },
        status: 422,
        error: 'WEBHOOK_BOOTSTRAP_PING_REQUIRED',
      },
      {
        env: {
          ...base,
          TRACKING_WEBHOOK_SECRET: 'ALREADY-INSTALLED-SECRET',
          TRACKING_WEBHOOKS_ENABLED: 'true',
        },
        status: 401,
        error: 'WEBHOOK_UNAUTHORIZED',
      },
    ];
    const before = f.db.prepare('SELECT total_changes() AS n').get().n;
    for (const item of cases) {
      const response = await app.fetch(
        new Request(
          'https://app.rutanova.org.pe/api/integrations/tracking-peru/webhook?registration=' +
            (item.token || token),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Webhook-Event': item.event || 'webhook.ping',
            },
            body: JSON.stringify(item.body || nested),
          },
        ),
        item.env,
        context,
      );
      assert.equal(response.status, item.status, await response.clone().text());
      if (item.error) assert.equal((await response.json()).error, item.error);
    }
    assert.equal(f.db.prepare('SELECT total_changes() AS n').get().n, before);
  } finally {
    f.db.close();
  }
});

test('installed secret accepts canonical nested signed ping and always rejects unsigned ping', async () => {
  const f = fixture();
  try {
    const env = {
      ...runtime(f.env),
      TRACKING_WEBHOOKS_ENABLED: 'true',
      TRACKING_WEBHOOK_SECRET: 'INSTALLED-SYNTHETIC-SECRET',
    };
    const body = JSON.stringify({
        event: 'webhook.ping',
        data: { challenge: 'NESTED-SIGNED-CHALLENGE' },
      }),
      stamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', env.TRACKING_WEBHOOK_SECRET)
      .update(stamp + '.' + body)
      .digest('hex');
    for (const signed of [true, false]) {
      const response = await app.fetch(
        new Request('https://app.rutanova.org.pe/api/integrations/tracking-peru/webhook', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Webhook-Event': 'webhook.ping',
            'X-Webhook-Event-Id': 'signed-nested-ping',
            ...(signed ? { 'X-Webhook-Signature': `t=${stamp},v1=${signature}` } : {}),
          },
          body,
        }),
        env,
        context,
      );
      assert.equal(response.status, signed ? 200 : 401);
      if (signed) assert.equal(await response.text(), 'NESTED-SIGNED-CHALLENGE');
    }
    assert.equal(f.db.prepare('SELECT count(*) AS n FROM tracking_webhook_events').get().n, 0);
  } finally {
    f.db.close();
  }
});
