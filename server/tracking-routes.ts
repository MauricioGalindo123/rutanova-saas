import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnvironment } from './types';
import { authorize, body, fail, rateLimit, superadmin } from './lib';
import {
  boundedTrackingText,
  digestTracking,
  trackingConfig,
  TrackingError,
  verifyTrackingSignature,
  webhookSchema,
} from './tracking-domain.ts';
import {
  activateAutomaticTracking,
  applyTrackingWebhook,
  disableAutomaticTracking,
  getShipmentTracking,
  issueTrackingLink,
  publicTracking,
  refreshTracking,
  revokeTrackingLink,
  saveTrackingGuide,
  setManualTracking,
  trackingAdminStatus,
} from './tracking-service.ts';
import {
  trackingConfiguration,
  updateTrackingSettings,
  updateTrackingTenantLimits,
} from './tracking-settings.ts';

/** Dependency injection keeps route tests synthetic and uses the application's existing auth guards. */
type Guards = {
  authorize: typeof authorize;
  superadmin: typeof superadmin;
  body: typeof body;
  rateLimit: typeof rateLimit;
};
export function registerTracking(
  app: Hono<AppEnvironment>,
  guards: Guards = { authorize, superadmin, body, rateLimit },
) {
  app.get('/api/tracking/config', async (c) => {
    await guards.authorize(c, 'shipments:read');
    return c.json(await trackingConfiguration(c.env));
  });
  app.get('/api/admin/tracking', async (c) => {
    await guards.superadmin(c);
    return c.json(await trackingAdminStatus(c.env));
  });
  const cursor = (value?: string) => {
    if (value === undefined) return undefined;
    if (!/^[1-9][0-9]{0,15}$/.test(value) || !Number.isSafeInteger(Number(value)))
      throw new TrackingError('TRACKING_INVALID_CURSOR', 422);
    return Number(value);
  };
  const wrap = async <T>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof TrackingError)
        fail(
          e.status,
          'No se pudo completar el seguimiento. Revisa su estado y configuración.',
          e.code,
        );
      throw e;
    }
  };
  app.patch('/api/admin/tracking/settings', async (c) => {
    const p = await guards.superadmin(c);
    await guards.rateLimit(c, 'tracking-settings', 10, 60, p.user.id);
    const input = await guards.body(c, z.unknown());
    return c.json(await wrap(() => updateTrackingSettings(c.env, p, input)));
  });
  app.patch('/api/admin/tracking/tenants/:tenantId/limits', async (c) => {
    const p = await guards.superadmin(c);
    await guards.rateLimit(c, 'tracking-pilot-limits', 10, 60, p.user.id);
    const input = await guards.body(c, z.unknown());
    return c.json(
      await wrap(() => updateTrackingTenantLimits(c.env, p, c.req.param('tenantId'), input)),
    );
  });
  app.get('/api/shipments/:id/tracking', async (c) => {
    const p = await guards.authorize(c, 'shipments:read');
    return c.json(
      await wrap(() =>
        getShipmentTracking(c.env, p, c.req.param('id'), cursor(c.req.query('cursor'))),
      ),
    );
  });
  app.put('/api/shipments/:id/tracking', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    await guards.rateLimit(c, 'tracking-guide', 30, 60, p.tenant.id);
    const input = await guards.body(c, z.unknown());
    return c.json(await wrap(() => saveTrackingGuide(c.env, p, c.req.param('id'), input)));
  });
  app.post('/api/shipments/:id/tracking/manual', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    await guards.rateLimit(c, 'tracking-manual', 30, 60, p.tenant.id);
    const input = await guards.body(c, z.unknown());
    return c.json(await wrap(() => setManualTracking(c.env, p, c.req.param('id'), input)));
  });
  app.post('/api/shipments/:id/tracking/public-link', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    await guards.rateLimit(c, 'tracking-public-link', 10, 60, p.tenant.id);
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    return c.json(await wrap(() => issueTrackingLink(c.env, p, c.req.param('id'))));
  });
  app.delete('/api/shipments/:id/tracking/public-link', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    return c.json(await wrap(() => revokeTrackingLink(c.env, p, c.req.param('id'))));
  });
  app.post('/api/shipments/:id/tracking/automatic', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    await guards.rateLimit(c, 'tracking-automatic', 5, 60, p.tenant.id);
    const data = await guards.body(
      c,
      z.object({ securityCode: boundedTrackingText.optional() }).strict(),
    );
    return c.json(
      await wrap(() => activateAutomaticTracking(c.env, p, c.req.param('id'), data.securityCode)),
    );
  });
  app.post('/api/shipments/:id/tracking/refresh', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    await guards.rateLimit(c, 'tracking-refresh', 5, 60, p.tenant.id);
    const data = await guards.body(
      c,
      z.object({ securityCode: boundedTrackingText.optional() }).strict(),
    );
    return c.json(
      await wrap(() => refreshTracking(c.env, p, c.req.param('id'), data.securityCode)),
    );
  });
  app.delete('/api/shipments/:id/tracking/automatic', async (c) => {
    const p = await guards.authorize(c, 'shipments:write');
    return c.json(await wrap(() => disableAutomaticTracking(c.env, p, c.req.param('id'))));
  });
  app.get('/api/public/tracking/:token', async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Robots-Tag', 'noindex, nofollow');
    await guards.rateLimit(c, 'public-tracking', 60, 60);
    return c.json(
      await wrap(() => publicTracking(c.env, c.req.param('token'), cursor(c.req.query('cursor')))),
    );
  });
  // This endpoint deliberately has no session/tenant auth: only raw-body provider HMAC.
  app.post('/api/integrations/tracking-peru/webhook', async (c) => {
    const now = Date.now(),
      registration = c.req.query('registration') || '';
    const expiry = z.iso
      .datetime({ offset: true })
      .safeParse(c.env.TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT);
    const expiresAt = expiry.success ? Date.parse(expiry.data) : 0;
    const bootstrap =
      !c.env.TRACKING_WEBHOOK_SECRET?.trim() &&
      c.env.TRACKING_AUTOMATIC_ENABLED !== 'true' &&
      c.env.TRACKING_WEBHOOKS_ENABLED !== 'true' &&
      /^[a-f0-9]{64}$/.test(c.env.TRACKING_WEBHOOK_BOOTSTRAP_SHA256 || '') &&
      /^[a-f0-9]{64}$/.test(registration) &&
      expiresAt > now &&
      expiresAt - now <= 300000;
    if (
      !bootstrap &&
      (c.env.TRACKING_WEBHOOKS_ENABLED !== 'true' || !c.env.TRACKING_WEBHOOK_SECRET?.trim())
    )
      return c.json({ error: 'WEBHOOK_DISABLED' }, 503);
    const declaredLength = Number(c.req.header('content-length'));
    if (declaredLength > 131072) return c.json({ error: 'WEBHOOK_TOO_LARGE' }, 413);
    const reader = c.req.raw.body?.getReader();
    if (!reader) return c.json({ error: 'WEBHOOK_INVALID' }, 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > 131072) {
          await reader.cancel();
          return c.json({ error: 'WEBHOOK_TOO_LARGE' }, 413);
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const raw = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      raw.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (bootstrap) {
      if ((await digestTracking(registration)) !== c.env.TRACKING_WEBHOOK_BOOTSTRAP_SHA256)
        return c.json({ error: 'WEBHOOK_BOOTSTRAP_UNAUTHORIZED' }, 401);
      let input: unknown;
      try {
        input = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
      } catch {
        return c.json({ error: 'WEBHOOK_INVALID' }, 422);
      }
      const ping = z
        .object({
          event: z.literal('webhook.ping').optional(),
          data: z.object({ challenge: z.string().min(1).max(4096) }),
        })
        .safeParse(input);
      if (c.req.header('X-Webhook-Event') !== 'webhook.ping' || !ping.success)
        return c.json({ error: 'WEBHOOK_BOOTSTRAP_PING_REQUIRED' }, 422);
      // This atomic metadata receipt is the only write permitted for an unsigned initial ping.
      // No raw token/challenge is retained; retries cannot register a second logical bootstrap.
      const receipt = await c.env.DB.prepare(
        "INSERT INTO tracking_webhook_events(event_id,event_type,payload_hash,processing_key,received_at) VALUES(?,'webhook.ping.bootstrap',?,'bootstrap-consumed',?) ON CONFLICT(event_id) DO NOTHING RETURNING event_id",
      )
        .bind(
          'bootstrap:' + c.env.TRACKING_WEBHOOK_BOOTSTRAP_SHA256,
          await digestTracking(raw),
          new Date(now).toISOString(),
        )
        .first();
      if (!receipt) return c.json({ error: 'WEBHOOK_BOOTSTRAP_USED' }, 409);
      return c.text(ping.data.data.challenge);
    }
    const secret = c.env.TRACKING_WEBHOOK_SECRET;
    if (!secret?.trim()) return c.json({ error: 'WEBHOOK_DISABLED' }, 503);
    const signature = c.req.header('X-Webhook-Signature') || '';
    if (
      !(await verifyTrackingSignature(
        secret,
        signature,
        raw,
        Date.now(),
        Number(c.env.TRACKING_WEBHOOK_TOLERANCE_SECONDS || 300),
      ))
    )
      return c.json({ error: 'WEBHOOK_UNAUTHORIZED' }, 401);
    const eventType = c.req.header('X-Webhook-Event') || '',
      eventId = c.req.header('X-Webhook-Event-Id') || '';
    if (!/^[\x21-\x7e]{1,160}$/.test(eventId)) return c.json({ error: 'WEBHOOK_INVALID' }, 422);
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw));
    } catch {
      return c.json({ error: 'WEBHOOK_INVALID' }, 422);
    }
    if (eventType === 'webhook.ping') {
      const challenge = z.string().min(1).max(4096);
      const ping = z
        .union([z.object({ data: z.object({ challenge }) }), z.object({ challenge })])
        .safeParse(data);
      return ping.success
        ? c.text('data' in ping.data ? ping.data.data.challenge : ping.data.challenge)
        : c.json({ error: 'WEBHOOK_INVALID' }, 422);
    }
    const parsed = webhookSchema.safeParse(data);
    if (!parsed.success) return c.json({ error: 'WEBHOOK_INVALID' }, 422);
    return c.json(
      await wrap(() => applyTrackingWebhook(c.env, eventId, eventType, raw, parsed.data)),
    );
  });
}
