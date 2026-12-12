import { trackingLabels } from '../shared/tracking.ts';
import type {
  TrackingHistoryPage,
  TrackingPrivateDTO,
  TrackingPublicDTO,
  TrackingCarrier,
  TrackingStatus,
} from '../shared/tracking.ts';
import type { Env, Principal } from './types';
import { isCarrierEnabled } from './carrier-policy.ts';
import { TrackingPeruClient } from './logistics.ts';
import { directQuotaCooldown } from './direct-logistics-quota.ts';
import { reserveTrackingRequest, settleTrackingRequest, trackingMonth } from './tracking-quota.ts';
export { reserveTrackingRequest } from './tracking-quota.ts';
import {
  boundedTrackingText,
  canonicalStatus,
  carrierMetadata,
  digestTracking,
  guideSchema,
  manualTrackingSchema,
  newTrackingToken,
  providerTrackingSchema,
  requireTrackingPlan,
  safeWebhookSnapshot,
  trackingConfig,
  TrackingError,
  trackingLiveApproval,
  webhookSchema,
} from './tracking-domain.ts';
import type { z } from 'zod';
import { trackingConfiguration } from './tracking-settings.ts';
import { normalizeWhatsApp } from '../shared/fulfillment.ts';
import { effectiveManualSubscription } from './manual-subscriptions.ts';
import { commercialPilotEffective } from './production-pilots.ts';

interface Guide {
  id: string;
  shipment_id: string;
  tenant_id: string;
  carrier_id: TrackingCarrier;
  tracking_number: string;
  version: number;
  status: TrackingStatus;
  terminal: number;
  delivered: number;
  updated_at: string;
  public_token_hash: string | null;
  provider_occurred_at: number;
  provider_seq: number;
}
interface Subscription {
  id: string;
  state: string;
  reserved_slot: number;
  tracking_id: string;
  guide_version: number;
}
const month = trackingMonth;
function validateProviderGuide(g: Pick<Guide, 'carrier_id' | 'tracking_number'>) {
  // Published Marvisur id_format: V###-#######, excluding series V000.
  // Formats from authenticated carrier discovery (2026-12-07); capture remains historical/text-safe.
  if (
    !boundedTrackingText.safeParse(g.tracking_number).success ||
    (g.carrier_id === 'marvisur' && !/^V(?!000)\d{3}-?\d{1,7}$/.test(g.tracking_number)) ||
    (g.carrier_id === 'shalom' && !/^\d+$/.test(g.tracking_number)) ||
    (g.carrier_id === 'olva' && !/^(?:\d{8}-?\d{2}|\d{12})$/.test(g.tracking_number))
  )
    throw new TrackingError('TRACKING_INVALID_PROVIDER_GUIDE', 422);
}
function safeMovements(
  events: { seq: number; status: string; occurred_at?: string | null }[],
  trackingId: string,
  version: number,
  at: Date,
) {
  const unique = new Map<string, { status: TrackingStatus; occurredAt: string; key: string }>();
  for (const movement of events) {
    if (!movement.occurred_at || Date.parse(movement.occurred_at) > at.getTime() + 300000) continue;
    const occurredAt = new Date(movement.occurred_at).toISOString(),
      status = canonicalStatus(movement.status);
    unique.set(occurredAt + ':' + status, {
      status,
      occurredAt,
      key: `movement:${trackingId}:${version}:${movement.seq}:${occurredAt}:${status}`,
    });
  }
  return JSON.stringify([...unique.values()]);
}
function enabled(
  env: Env,
  key: 'TRACKING_MANUAL_ENABLED' | 'TRACKING_PUBLIC_ENABLED' | 'TRACKING_AUTOMATIC_ENABLED',
) {
  if (env[key] !== 'true') throw new TrackingError(key + '_DISABLED', 403);
}
async function shipment(env: Env, p: Principal, shipmentId: string) {
  const row = await env.DB.prepare(
    'SELECT id,carrier_id,delivery_method,status FROM shipments WHERE id=? AND tenant_id=?',
  )
    .bind(shipmentId, p.tenant.id)
    .first<{ id: string; carrier_id: string; delivery_method: string; status: string }>();
  if (!row) throw new TrackingError('TRACKING_NOT_FOUND', 404);
  return row;
}
async function guide(env: Env, p: Principal, shipmentId: string) {
  await shipment(env, p, shipmentId);
  const row = await env.DB.prepare(
    'SELECT * FROM shipment_tracking WHERE shipment_id=? AND tenant_id=?',
  )
    .bind(shipmentId, p.tenant.id)
    .first<Guide>();
  if (!row) throw new TrackingError('TRACKING_NOT_FOUND', 404);
  return row;
}
async function trackingAudit(env: Env, p: Principal, action: string, id: string) {
  await env.DB.prepare(
    "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES(?,?,?,?,?,'{}')",
  )
    .bind(crypto.randomUUID(), p.tenant.id, p.user.id, action, id)
    .run();
}
export async function trackingHistory(
  env: Env,
  g: Pick<Guide, 'id' | 'version'>,
  cursor?: number,
  limit = 25,
): Promise<TrackingHistoryPage> {
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 1))
    throw new TrackingError('TRACKING_INVALID_CURSOR', 422);
  const size = Math.max(1, Math.min(50, Math.trunc(limit) || 25));
  const boundary =
    cursor === undefined
      ? null
      : await env.DB.prepare(
          'SELECT occurred_at FROM tracking_history WHERE id=? AND tracking_id=? AND guide_version=?',
        )
          .bind(cursor, g.id, g.version)
          .first<{ occurred_at: string }>();
  if (cursor !== undefined && !boundary) throw new TrackingError('TRACKING_INVALID_CURSOR', 422);
  const rows = await env.DB.prepare(
    'SELECT id,status,occurred_at,source FROM tracking_history WHERE tracking_id=? AND guide_version=? AND (occurred_at<? OR (occurred_at=? AND id<?)) ORDER BY occurred_at DESC,id DESC LIMIT ?',
  )
    .bind(
      g.id,
      g.version,
      boundary?.occurred_at ?? '9999',
      boundary?.occurred_at ?? '9999',
      cursor ?? Number.MAX_SAFE_INTEGER,
      size + 1,
    )
    .all<{ id: number; status: string; occurred_at: string; source: 'manual' | 'provider' }>();
  return {
    items: rows.results.slice(0, size).map((r) => ({
      status: canonicalStatus(r.status),
      label: trackingLabels[canonicalStatus(r.status)],
      occurredAt: r.occurred_at,
      source: r.source,
    })),
    nextCursor: rows.results.length > size ? rows.results[size - 1].id : null,
  };
}
async function privateDTO(env: Env, g: Guide): Promise<TrackingPrivateDTO> {
  const sub = await env.DB.prepare(
    'SELECT state,reserved_slot,ended_reason FROM tracking_subscriptions WHERE tracking_id=? AND guide_version=? ORDER BY created_at DESC,id DESC LIMIT 1',
  )
    .bind(g.id, g.version)
    .first<Subscription>();
  return {
    id: g.id,
    shipmentId: g.shipment_id,
    carrierId: g.carrier_id,
    trackingNumber: g.tracking_number,
    status: canonicalStatus(g.status),
    label: trackingLabels[canonicalStatus(g.status)],
    terminal: Boolean(g.terminal),
    delivered: Boolean(g.delivered),
    updatedAt: g.updated_at,
    hasPublicLink: Boolean(g.public_token_hash),
    requiresCode: g.carrier_id === 'shalom',
    automatic: sub
      ? {
          state:
            (sub as Subscription & { ended_reason?: string }).ended_reason === 'cancelled'
              ? 'disabled'
              : sub.state,
          reservedSlot: Boolean(sub.reserved_slot),
          reconciliationPending: ['reserved', 'disabled_pending', 'failed_pending'].includes(
            sub.state,
          ),
        }
      : null,
  };
}
export async function getShipmentTracking(
  env: Env,
  p: Principal,
  shipmentId: string,
  cursor?: number,
) {
  requireTrackingPlan(p);
  await shipment(env, p, shipmentId);
  const g = await env.DB.prepare(
    'SELECT * FROM shipment_tracking WHERE shipment_id=? AND tenant_id=?',
  )
    .bind(shipmentId, p.tenant.id)
    .first<Guide>();
  const tracking = g ? await privateDTO(env, g) : null;
  if (tracking && !tracking.hasPublicLink) {
    tracking.hasPublicLink = Boolean(
      await env.DB.prepare(
        'SELECT 1 FROM shipment_public_tracking WHERE tenant_id=? AND shipment_id=? AND expires_at>?',
      )
        .bind(p.tenant.id, shipmentId, new Date().toISOString())
        .first(),
    );
  }
  return {
    tracking,
    history: g ? await trackingHistory(env, g, cursor) : { items: [], nextCursor: null },
  };
}
export async function saveTrackingGuide(
  env: Env,
  p: Principal,
  shipmentId: string,
  raw: unknown,
  at = new Date(),
) {
  requireTrackingPlan(p, true);
  enabled(env, 'TRACKING_MANUAL_ENABLED');
  const input = guideSchema.safeParse(raw);
  if (!input.success) throw new TrackingError('TRACKING_INVALID_GUIDE', 422);
  const s = await shipment(env, p, shipmentId),
    data = input.data;
  if (s.delivery_method !== 'agency' || s.carrier_id !== data.carrierId || s.status === 'cancelado')
    throw new TrackingError('TRACKING_SHIPMENT_MISMATCH', 422);
  if (!isCarrierEnabled(env, data.carrierId))
    throw new TrackingError('TRACKING_CARRIER_DISABLED', 403);
  // securityCode is transient input only. No column, audit field, history or DTO can store it.
  const current = await env.DB.prepare(
    'SELECT * FROM shipment_tracking WHERE shipment_id=? AND tenant_id=?',
  )
    .bind(shipmentId, p.tenant.id)
    .first<Guide>();
  if (current?.carrier_id === data.carrierId && current.tracking_number === data.trackingNumber)
    return getShipmentTracking(env, p, shipmentId);
  if (
    current &&
    (await env.DB.prepare(
      'SELECT id FROM tracking_subscriptions WHERE tracking_id=? AND reserved_slot=1',
    )
      .bind(current.id)
      .first())
  )
    throw new TrackingError('TRACKING_RECONCILIATION_REQUIRED');
  const stamp = at.toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO shipment_tracking(id,shipment_id,tenant_id,carrier_id,tracking_number,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(shipment_id) DO UPDATE SET carrier_id=excluded.carrier_id,tracking_number=excluded.tracking_number,version=shipment_tracking.version+1,status='unknown',terminal=0,delivered=0,provider_occurred_at=0,provider_seq=-1,public_token_hash=NULL,public_token_expires_at=NULL,updated_at=excluded.updated_at WHERE shipment_tracking.tenant_id=excluded.tenant_id",
    )
      .bind(
        crypto.randomUUID(),
        shipmentId,
        p.tenant.id,
        data.carrierId,
        data.trackingNumber,
        stamp,
        stamp,
      )
      .run();
  } catch (e) {
    if (String(e).includes('TRACKING_RECONCILIATION_REQUIRED'))
      throw new TrackingError('TRACKING_RECONCILIATION_REQUIRED');
    throw e;
  }
  await trackingAudit(
    env,
    p,
    current ? 'tracking.guide_corrected' : 'tracking.guide_saved',
    shipmentId,
  );
  return getShipmentTracking(env, p, shipmentId);
}
export async function setManualTracking(
  env: Env,
  p: Principal,
  shipmentId: string,
  raw: unknown,
  at = new Date(),
) {
  requireTrackingPlan(p, true);
  enabled(env, 'TRACKING_MANUAL_ENABLED');
  const input = manualTrackingSchema.safeParse(raw);
  if (!input.success) throw new TrackingError('TRACKING_INVALID_STATUS', 422);
  const g = await guide(env, p, shipmentId),
    occurredAt = input.data.occurredAt
      ? new Date(input.data.occurredAt).toISOString()
      : at.toISOString();
  if (
    Date.parse(occurredAt) > at.getTime() + 300000 ||
    Date.parse(occurredAt) < Date.parse(g.updated_at)
  )
    throw new TrackingError('TRACKING_OUT_OF_ORDER');
  if (
    await env.DB.prepare(
      'SELECT id FROM tracking_subscriptions WHERE tracking_id=? AND tenant_id=? AND guide_version=? AND reserved_slot=1',
    )
      .bind(g.id, p.tenant.id, g.version)
      .first()
  ) {
    // A business note must not replace a carrier snapshot or block its future updates.
    const inserted = await env.DB.prepare(
      "INSERT INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT id,version,?,?,'manual',? FROM shipment_tracking WHERE id=? AND tenant_id=? AND version=? RETURNING id",
    )
      .bind(input.data.status, occurredAt, crypto.randomUUID(), g.id, p.tenant.id, g.version)
      .first();
    if (!inserted) throw new TrackingError('TRACKING_GUIDE_CHANGED');
    await trackingAudit(env, p, 'tracking.manual_note_recorded', shipmentId);
    return getShipmentTracking(env, p, shipmentId);
  }
  if (g.terminal) throw new TrackingError('TRACKING_TERMINAL');
  const status = input.data.status,
    terminal = status === 'delivered' || status === 'returned';
  const dedup = crypto.randomUUID();
  const changed = await env.DB.batch([
    env.DB.prepare(
      'UPDATE shipment_tracking SET status=?,terminal=?,delivered=?,updated_at=? WHERE id=? AND tenant_id=? AND version=? AND terminal=0 AND updated_at<=? AND NOT EXISTS(SELECT 1 FROM tracking_subscriptions WHERE tracking_id=shipment_tracking.id AND reserved_slot=1) RETURNING id',
    ).bind(
      status,
      Number(terminal),
      Number(status === 'delivered'),
      occurredAt,
      g.id,
      p.tenant.id,
      g.version,
      occurredAt,
    ),
    env.DB.prepare(
      "INSERT INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT id,version,status,updated_at,'manual',? FROM shipment_tracking WHERE id=? AND tenant_id=? AND changes()=1",
    ).bind(dedup, g.id, p.tenant.id),
  ]);
  if (!changed[0].results?.length) throw new TrackingError('TRACKING_GUIDE_CHANGED');
  await trackingAudit(env, p, 'tracking.manual_updated', shipmentId);
  return getShipmentTracking(env, p, shipmentId);
}
interface TrackLink {
  shipment_id: string;
  seed: string;
  token_hash: string;
}

async function linkSigningKey(env: Env) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.BETTER_AUTH_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}
async function linkToken(key: CryptoKey, tenantId: string, shipmentId: string, seed: string) {
  const bytes = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(JSON.stringify(['shipment-tracking-v1', tenantId, shipmentId, seed])),
  );
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function labelTrackingLinks(
  env: Env,
  p: Principal,
  shipmentIds: string[],
  at = new Date(),
) {
  const paths = new Map<string, string>();
  if (
    env.TRACKING_PUBLIC_ENABLED !== 'true' ||
    !p.subscription.active ||
    p.subscription.plan !== 'pro'
  )
    return paths;
  const rows = await env.DB.prepare(
    'SELECT shipment_id,seed,token_hash FROM shipment_public_tracking WHERE tenant_id=? AND expires_at>? AND shipment_id IN (SELECT value FROM json_each(?))',
  )
    .bind(p.tenant.id, at.toISOString(), JSON.stringify(shipmentIds))
    .all<TrackLink>();
  if (rows.results.length === 0) return paths;
  const key = await linkSigningKey(env);
  await Promise.all(
    rows.results.map(async (row) => {
      const token = await linkToken(key, p.tenant.id, row.shipment_id, row.seed);
      if ((await digestTracking(token)) === row.token_hash)
        paths.set(row.shipment_id, '/seguimiento/' + token);
    }),
  );
  return paths;
}

export async function issueTrackingLink(
  env: Env,
  p: Principal,
  shipmentId: string,
  at = new Date(),
) {
  requireTrackingPlan(p, true);
  enabled(env, 'TRACKING_PUBLIC_ENABLED');
  await shipment(env, p, shipmentId);
  const seed = newTrackingToken();
  const token = await linkToken(await linkSigningKey(env), p.tenant.id, shipmentId, seed);
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO shipment_public_tracking(shipment_id,tenant_id,seed,token_hash,expires_at) VALUES(?,?,?,?,?) ON CONFLICT(shipment_id) DO UPDATE SET seed=excluded.seed,token_hash=excluded.token_hash,expires_at=excluded.expires_at WHERE shipment_public_tracking.tenant_id=excluded.tenant_id',
    ).bind(
      shipmentId,
      p.tenant.id,
      seed,
      await digestTracking(token),
      new Date(at.getTime() + 30 * 86400000).toISOString(),
    ),
    env.DB.prepare(
      'UPDATE shipment_tracking SET public_token_hash=NULL,public_token_expires_at=NULL WHERE shipment_id=? AND tenant_id=?',
    ).bind(shipmentId, p.tenant.id),
  ]);
  await trackingAudit(env, p, 'tracking.public_link_rotated', shipmentId);
  return { token, urlPath: '/seguimiento/' + token };
}

export async function revokeTrackingLink(env: Env, p: Principal, shipmentId: string) {
  requireTrackingPlan(p, true);
  await shipment(env, p, shipmentId);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM shipment_public_tracking WHERE shipment_id=? AND tenant_id=?').bind(
      shipmentId,
      p.tenant.id,
    ),
    env.DB.prepare(
      'UPDATE shipment_tracking SET public_token_hash=NULL,public_token_expires_at=NULL WHERE shipment_id=? AND tenant_id=?',
    ).bind(shipmentId, p.tenant.id),
  ]);
  await trackingAudit(env, p, 'tracking.public_link_revoked', shipmentId);
  return { revoked: true };
}

interface PublicOrder {
  shipment_id: string;
  tenant_id: string;
  reference: string;
  internal_status: string;
  shipment_updated: string;
  order_carrier: TrackingCarrier | null;
  business_name: string;
  fulfillment_settings: string;
  logo_key: string | null;
}
const internalLabels: Record<string, string> = {
  recibido: 'Pedido registrado',
  preparacion: 'En preparación',
  empaquetado: 'Preparado',
  despachado: 'Despachado',
  cancelado: 'Cancelado',
};

export async function publicTracking(
  env: Env,
  token: string,
  cursor?: number,
  at = new Date(),
): Promise<TrackingPublicDTO> {
  enabled(env, 'TRACKING_PUBLIC_ENABLED');
  if (!/^[a-f0-9]{64}$/.test(token)) throw new TrackingError('TRACKING_NOT_FOUND', 404);
  const hash = await digestTracking(token);
  const timestamp = at.toISOString();
  const order = await env.DB.prepare(
    `SELECT s.id AS shipment_id,s.tenant_id,s.reference,s.status AS internal_status,s.updated_at AS shipment_updated,
       s.carrier_id AS order_carrier,t.name AS business_name,t.fulfillment_settings,t.logo_key
     FROM (
       SELECT shipment_id,tenant_id FROM shipment_public_tracking WHERE token_hash=? AND expires_at>?
       UNION ALL
       SELECT shipment_id,tenant_id FROM shipment_tracking WHERE public_token_hash=? AND public_token_expires_at>?
     ) link JOIN shipments s ON s.id=link.shipment_id AND s.tenant_id=link.tenant_id
     JOIN tenants t ON t.id=s.tenant_id JOIN subscriptions sub ON sub.tenant_id=t.id
     WHERE t.active=1 AND sub.active=1 AND sub.plan_id='pro'`,
  )
    .bind(hash, timestamp, hash, timestamp)
    .first<PublicOrder>();
  if (
    !order ||
    (await effectiveManualSubscription(env.DB, order.tenant_id, timestamp)) === false ||
    (await commercialPilotEffective(env.DB, order.tenant_id, timestamp)) === false
  )
    throw new TrackingError('TRACKING_NOT_FOUND', 404);
  let contactUrl: string | null = null;
  try {
    const whatsapp = JSON.parse(order.fulfillment_settings || '{}').whatsapp;
    if (whatsapp?.enabled === true)
      contactUrl = 'https://wa.me/' + normalizeWhatsApp(whatsapp.countryCode, whatsapp.number);
  } catch {
    /* Invalid or disabled public contact is never inferred from private phone. */
  }
  const business = {
    name: order.business_name,
    logoUrl: order.logo_key ? '/api/logos/' + encodeURIComponent(order.tenant_id) : null,
    contactUrl,
  };
  const g = await env.DB.prepare(
    'SELECT * FROM shipment_tracking WHERE shipment_id=? AND tenant_id=?',
  )
    .bind(order.shipment_id, order.tenant_id)
    .first<Guide>();
  if (!g) {
    return {
      automaticUpdatesAvailable: false,
      internalOnly: true,
      shipmentReference: order.reference,
      business,
      officialTrackingUrl: null,
      carrierId: carrierMetadata.find((carrier) => carrier.id === order.order_carrier)?.id ?? null,
      status: 'unknown',
      label: internalLabels[order.internal_status] ?? 'Estado desconocido',
      terminal: order.internal_status === 'cancelado',
      delivered: false,
      updatedAt: order.shipment_updated,
      history: { items: [], nextCursor: null },
    };
  }
  const activeSubscription = await env.DB.prepare(
    "SELECT id FROM tracking_subscriptions WHERE tracking_id=? AND guide_version=? AND tenant_id=? AND state='active' AND reserved_slot=1 LIMIT 1",
  )
    .bind(g.id, g.version, g.tenant_id)
    .first();
  return {
    automaticUpdatesAvailable:
      Boolean(activeSubscription) &&
      env.TRACKING_PROVIDER_ENABLED === 'true' &&
      env.TRACKING_AUTOMATIC_ENABLED === 'true' &&
      env.TRACKING_WEBHOOKS_ENABLED === 'true' &&
      Boolean(env.TRACKING_WEBHOOK_SECRET?.trim()),
    shipmentReference: order.reference,
    business,
    officialTrackingUrl: carrierMetadata.find((c) => c.id === g.carrier_id)!.officialTrackingUrl,
    carrierId: g.carrier_id,
    status: canonicalStatus(g.status),
    label: trackingLabels[canonicalStatus(g.status)],
    terminal: Boolean(g.terminal),
    delivered: Boolean(g.delivered),
    updatedAt: g.updated_at,
    history: await trackingHistory(env, g, cursor),
  };
}
export async function activateAutomaticTracking(
  env: Env,
  p: Principal,
  shipmentId: string,
  code?: string,
  request: typeof fetch = fetch,
  at = new Date(),
) {
  requireTrackingPlan(p, true);
  enabled(env, 'TRACKING_AUTOMATIC_ENABLED');
  if (!trackingConfig(env, at).liveReady)
    throw new TrackingError('TRACKING_LIVE_APPROVAL_REQUIRED', 503);
  trackingLiveApproval(env, at);
  const g = await guide(env, p, shipmentId);
  if (!isCarrierEnabled(env, g.carrier_id))
    throw new TrackingError('TRACKING_CARRIER_DISABLED', 403);
  validateProviderGuide(g);
  if (g.terminal) throw new TrackingError('TRACKING_TERMINAL');
  if (
    (g.carrier_id === 'shalom' && !code) ||
    (code !== undefined && !boundedTrackingText.safeParse(code).success)
  )
    throw new TrackingError('TRACKING_SECURITY_CODE_REQUIRED', 422);
  const reservation = crypto.randomUUID(),
    stamp = at.toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO tracking_subscriptions(id,tracking_id,tenant_id,guide_version,carrier_id,tracking_number,state,activation_month,created_at,updated_at) VALUES(?,?,?,?,?,?,'reserved',?,?,?)",
    )
      .bind(
        reservation,
        g.id,
        p.tenant.id,
        g.version,
        g.carrier_id,
        g.tracking_number,
        month(at),
        stamp,
        stamp,
      )
      .run();
  } catch (e) {
    const known = [
      'TRACKING_PRO_REQUIRED',
      'TRACKING_GLOBAL_ACTIVE_LIMIT',
      'TRACKING_SHALOM_ACTIVE_LIMIT',
      'TRACKING_TENANT_ACTIVE_LIMIT',
      'TRACKING_TENANT_SHALOM_LIMIT',
      'TRACKING_MONTHLY_ACTIVATION_LIMIT',
    ].find((c) => String(e).includes(c));
    throw new TrackingError(known || 'TRACKING_ALREADY_RESERVED');
  }
  let providerAttempted = false;
  try {
    const reservationId = await reserveTrackingRequest(env, 'subscribe', at);
    const guarded: typeof fetch = async (input, options) => {
      providerAttempted = true;
      const response = await request(input, options);
      await settleTrackingRequest(env, reservationId, response);
      if (response.status === 429)
        await directQuotaCooldown(
          env.DB,
          Number(response.headers.get('retry-after')) || 60,
          at.getTime(),
        );
      return response;
    };
    const response = (await new TrackingPeruClient(
      env.TRACKING_PERU_API_KEY!,
      guarded,
    ).subscribeTracking(g.carrier_id, g.tracking_number, code)) as Record<string, unknown>;
    const data =
      response?.subscription && typeof response.subscription === 'object'
        ? (response.subscription as Record<string, unknown>)
        : response;
    const providerId = data?.id ?? data?.subscription_id;
    if (!(
      (typeof providerId === 'string' && /^[\x21-\x7e]{1,160}$/.test(providerId)) ||
      (typeof providerId === 'number' && Number.isSafeInteger(providerId) && providerId >= 0)
    ))
      throw new TrackingError('TRACKING_PROVIDER_RESPONSE_UNCONFIRMED', 503);
    await env.DB.prepare(
      "UPDATE tracking_subscriptions SET provider_subscription_id=?,state='active',updated_at=? WHERE id=? AND state='reserved'",
    )
      .bind(String(providerId), stamp, reservation)
      .run();
  } catch (e) {
    if (!providerAttempted) {
      // A local quota denial proves there was no remote creation: release only our local reservation.
      await env.DB.prepare(
        "UPDATE tracking_subscriptions SET state='expired',ended_reason='local_denied',activation_charged=0,reserved_slot=0,updated_at=? WHERE id=? AND state='reserved'",
      )
        .bind(stamp, reservation)
        .run();
      throw e;
    }
    // Any uncertain remote result retains capacity until a signed terminal proof or successful DELETE.
    await env.DB.prepare(
      "UPDATE tracking_subscriptions SET state='failed_pending',updated_at=? WHERE id=? AND reserved_slot=1",
    )
      .bind(stamp, reservation)
      .run();
    if (e instanceof TrackingError) throw e;
    throw new TrackingError('TRACKING_ACTIVATION_RECONCILIATION_REQUIRED', 503);
  }
  await trackingAudit(env, p, 'tracking.automatic_activated', shipmentId);
  return getShipmentTracking(env, p, shipmentId);
}
export async function disableAutomaticTracking(
  env: Env,
  p: Principal,
  shipmentId: string,
  at = new Date(),
  request: typeof fetch = fetch,
) {
  requireTrackingPlan(p, true);
  const g = await guide(env, p, shipmentId);
  const sub = await env.DB.prepare(
    'SELECT id,provider_subscription_id FROM tracking_subscriptions WHERE tracking_id=? AND tenant_id=? AND reserved_slot=1',
  )
    .bind(g.id, p.tenant.id)
    .first<{ id: string; provider_subscription_id: string | null }>();
  if (!sub) return getShipmentTracking(env, p, shipmentId);
  await env.DB.prepare(
    "UPDATE tracking_subscriptions SET state='disabled_pending',updated_at=? WHERE tracking_id=? AND tenant_id=? AND reserved_slot=1",
  )
    .bind(at.toISOString(), g.id, p.tenant.id)
    .run();
  await trackingAudit(env, p, 'tracking.automatic_disabled_pending', shipmentId);
  if (
    sub.provider_subscription_id &&
    env.TRACKING_PROVIDER_ENABLED === 'true' &&
    (env.ENVIRONMENT !== 'production' || env.TRACKING_SUBSCRIPTION_DELETE_APPROVED === 'true')
  ) {
    trackingLiveApproval(env, at);
    const reservation = await reserveTrackingRequest(env, 'subscribe', at);
    try {
      const guarded: typeof fetch = async (input, options) => {
        const response = await request(input, options);
        await settleTrackingRequest(env, reservation, response);
        if (response.status === 429)
          await directQuotaCooldown(
            env.DB,
            Number(response.headers.get('retry-after')) || 60,
            at.getTime(),
          );
        return response;
      };
      await new TrackingPeruClient(env.TRACKING_PERU_API_KEY!, guarded).deleteTrackingSubscription(
        sub.provider_subscription_id,
      );
      // Only a successful authenticated DELETE proves this exact remote slot was released.
      await env.DB.prepare(
        "UPDATE tracking_subscriptions SET state='expired',ended_reason='cancelled',reserved_slot=0,updated_at=? WHERE id=? AND tenant_id=? AND provider_subscription_id=? AND reserved_slot=1",
      )
        .bind(at.toISOString(), sub.id, p.tenant.id, sub.provider_subscription_id)
        .run();
      await trackingAudit(env, p, 'tracking.automatic_cancelled', shipmentId);
    } catch {
      throw new TrackingError('TRACKING_CANCELLATION_RECONCILIATION_REQUIRED', 503);
    }
  }
  return getShipmentTracking(env, p, shipmentId);
}
export async function applyTrackingWebhook(
  env: Env,
  eventId: string,
  eventType: string,
  raw: Uint8Array,
  data: z.infer<typeof webhookSchema>,
  at = new Date(),
) {
  if (data.event !== eventType || data.id !== eventId)
    throw new TrackingError('TRACKING_WEBHOOK_MISMATCH', 422);
  const snap = safeWebhookSnapshot(data),
    payloadHash = await digestTracking(raw),
    processingKey = crypto.randomUUID();
  if (Date.parse(snap.occurredAt) > at.getTime() + 300000)
    throw new TrackingError('TRACKING_WEBHOOK_FUTURE_EVENT', 422);
  const sub = await env.DB.prepare(
    'SELECT id,state,reserved_slot,tracking_id,guide_version FROM tracking_subscriptions WHERE provider_subscription_id=? AND carrier_id=? AND tracking_number=?',
  )
    .bind(data.data.subscription_id, data.data.carrier, data.data.tracking_number)
    .first<Subscription>();
  const statements = [
    env.DB.prepare(
      'INSERT OR IGNORE INTO tracking_webhook_events(event_id,event_type,payload_hash,processing_key,received_at) VALUES(?,?,?,?,?)',
    ).bind(eventId, eventType, payloadHash, processingKey, at.toISOString()),
  ];
  if (sub) {
    const occurred = Date.parse(snap.occurredAt);
    const allowUpdates =
      "EXISTS(SELECT 1 FROM tracking_subscriptions current WHERE current.id=? AND current.state<>'disabled_pending' AND coalesce(current.ended_reason,'') NOT IN ('cancelled','disabled'))";
    // Timestamp AND sequence guards prevent stale snapshots and terminal regressions.
    const accept =
      'EXISTS(SELECT 1 FROM tracking_webhook_events WHERE event_id=? AND processing_key=?) AND provider_occurred_at<=? AND (provider_occurred_at<? OR provider_seq<?) AND (?<0 OR provider_seq<=?) AND terminal=0';
    statements.push(
      env.DB.prepare(
        `UPDATE shipment_tracking SET status=?,terminal=?,delivered=?,provider_occurred_at=?,provider_seq=max(provider_seq,?),updated_at=? WHERE id=? AND version=? AND ${accept} AND ${allowUpdates}`,
      ).bind(
        snap.status,
        Number(snap.terminal),
        Number(snap.delivered),
        occurred,
        snap.sequence,
        snap.occurredAt,
        sub.tracking_id,
        sub.guide_version,
        eventId,
        processingKey,
        occurred,
        occurred,
        snap.sequence,
        snap.sequence,
        snap.sequence,
        sub.id,
      ),
    );
    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT g.id,g.version,g.status,g.updated_at,'provider',? FROM shipment_tracking g WHERE g.id=? AND g.version=? AND changes()=1 AND NOT EXISTS(SELECT 1 FROM tracking_history h WHERE h.tracking_id=g.id AND h.guide_version=g.version AND h.status=g.status AND h.occurred_at=g.updated_at AND h.source='provider')",
      ).bind('webhook:' + eventId, sub.tracking_id, sub.guide_version),
    );
    const movements = safeMovements(
      data.data.shipment?.events || [],
      sub.tracking_id,
      sub.guide_version,
      at,
    );
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT g.id,g.version,json_extract(j.value,'$.status'),json_extract(j.value,'$.occurredAt'),'provider',json_extract(j.value,'$.key') FROM shipment_tracking g,json_each(?) j WHERE g.id=? AND g.version=? AND EXISTS(SELECT 1 FROM tracking_webhook_events WHERE event_id=? AND processing_key=?) AND ${allowUpdates} AND NOT EXISTS(SELECT 1 FROM tracking_history h WHERE h.tracking_id=g.id AND h.guide_version=g.version AND h.status=json_extract(j.value,'$.status') AND h.occurred_at=json_extract(j.value,'$.occurredAt') AND h.source='provider')`,
      ).bind(movements, sub.tracking_id, sub.guide_version, eventId, processingKey, sub.id),
    );
    // A signed terminal/expiry event proves this immutable remote subscription ended,
    // even if a newer one-shot GET already made the local shipment snapshot terminal.
    if (snap.terminal || eventType === 'tracking.expired')
      statements.push(
        env.DB.prepare(
          "UPDATE tracking_subscriptions SET state=?,reserved_slot=0,updated_at=?,ended_reason=CASE WHEN state='disabled_pending' THEN 'disabled' ELSE ended_reason END WHERE id=? AND provider_subscription_id=? AND EXISTS(SELECT 1 FROM tracking_webhook_events WHERE event_id=? AND processing_key=?)",
        ).bind(
          eventType === 'tracking.expired' ? 'expired' : 'terminal',
          snap.occurredAt,
          sub.id,
          data.data.subscription_id,
          eventId,
          processingKey,
        ),
      );
  }
  await env.DB.batch(statements);
  return { accepted: true };
}
/** Authenticated one-shot lookup only; the public page never invokes this function. */
export async function refreshTracking(
  env: Env,
  p: Principal,
  shipmentId: string,
  code?: string,
  request: typeof fetch = fetch,
  at = new Date(),
) {
  requireTrackingPlan(p, true);
  enabled(env, 'TRACKING_MANUAL_ENABLED');
  trackingLiveApproval(env, at);
  const g = await guide(env, p, shipmentId);
  if (!isCarrierEnabled(env, g.carrier_id))
    throw new TrackingError('TRACKING_CARRIER_DISABLED', 403);
  validateProviderGuide(g);
  if (
    (g.carrier_id === 'shalom' && !code) ||
    (code !== undefined && !boundedTrackingText.safeParse(code).success)
  )
    throw new TrackingError('TRACKING_SECURITY_CODE_REQUIRED', 422);
  const reservation = await reserveTrackingRequest(env, 'query', at);
  const guarded: typeof fetch = async (input, options) => {
    const response = await request(input, options);
    await settleTrackingRequest(env, reservation, response);
    if (response.status === 429)
      await directQuotaCooldown(
        env.DB,
        Number(response.headers.get('retry-after')) || 60,
        at.getTime(),
      );
    return response;
  };
  let response: unknown;
  try {
    response = await new TrackingPeruClient(env.TRACKING_PERU_API_KEY!, guarded).tracking(
      g.carrier_id,
      g.tracking_number,
      code,
    );
  } catch {
    throw new TrackingError('TRACKING_QUERY_FAILED', 503);
  }
  const record =
    response && typeof response === 'object' && 'shipment' in response
      ? (response as { shipment: unknown }).shipment
      : response;
  const parsed = providerTrackingSchema.safeParse(record);
  if (
    !parsed.success ||
    parsed.data.carrier !== g.carrier_id ||
    parsed.data.tracking_number !== g.tracking_number
  )
    throw new TrackingError('TRACKING_PROVIDER_RESPONSE_UNCONFIRMED', 503);
  const data = parsed.data;
  if (Date.parse(data.fetched_at) > at.getTime() + 300000)
    throw new TrackingError('TRACKING_PROVIDER_RESPONSE_UNCONFIRMED', 503);
  const delivered = data.delivered,
    terminal = data.terminal || delivered,
    status = delivered ? 'delivered' : canonicalStatus(data.status),
    occurred = Date.parse(data.fetched_at),
    sequence = Math.max(-1, ...(data.events || []).map((e) => e.seq));
  const statements = [
    env.DB.prepare(
      'UPDATE shipment_tracking SET status=?,terminal=?,delivered=?,provider_occurred_at=?,provider_seq=max(provider_seq,?),updated_at=? WHERE id=? AND version=? AND tenant_id=? AND terminal=0 AND provider_occurred_at<=? AND (?<0 OR provider_seq<=?)',
    ).bind(
      status,
      Number(terminal),
      Number(delivered),
      occurred,
      sequence,
      new Date(data.fetched_at).toISOString(),
      g.id,
      g.version,
      p.tenant.id,
      occurred,
      sequence,
      sequence,
    ),
    env.DB.prepare(
      "INSERT OR IGNORE INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT g.id,g.version,g.status,g.updated_at,'provider',? FROM shipment_tracking g WHERE g.id=? AND g.version=? AND changes()=1 AND NOT EXISTS(SELECT 1 FROM tracking_history h WHERE h.tracking_id=g.id AND h.guide_version=g.version AND h.status=g.status AND h.occurred_at=g.updated_at AND h.source='provider')",
    ).bind(`query:${g.id}:${g.version}:${occurred}:${status}`, g.id, g.version),
  ];
  const movements = safeMovements(data.events || [], g.id, g.version, at);
  statements.push(
    env.DB.prepare(
      "INSERT OR IGNORE INTO tracking_history(tracking_id,guide_version,status,occurred_at,source,dedup_key) SELECT g.id,g.version,json_extract(j.value,'$.status'),json_extract(j.value,'$.occurredAt'),'provider',json_extract(j.value,'$.key') FROM shipment_tracking g,json_each(?) j WHERE g.id=? AND g.version=? AND g.tenant_id=? AND NOT EXISTS(SELECT 1 FROM tracking_history h WHERE h.tracking_id=g.id AND h.guide_version=g.version AND h.status=json_extract(j.value,'$.status') AND h.occurred_at=json_extract(j.value,'$.occurredAt') AND h.source='provider')",
    ).bind(movements, g.id, g.version, p.tenant.id),
  );
  // A one-shot GET does not prove remote subscription cancellation: its slot remains reserved.
  await env.DB.batch(statements);
  await trackingAudit(env, p, 'tracking.provider_refreshed', shipmentId);
  return getShipmentTracking(env, p, shipmentId);
}
export async function trackingRetentionReport(env: Env, at = new Date()) {
  const configured = Number(env.TRACKING_HISTORY_RETENTION_DAYS || 90),
    days =
      Number.isSafeInteger(configured) && configured >= 30 && configured <= 365 ? configured : 90;
  const cutoff = new Date(at.getTime() - days * 86400000).toISOString();
  const history = await env.DB.prepare(
    'SELECT count(*) AS count FROM tracking_history WHERE occurred_at<?',
  )
    .bind(cutoff)
    .first<{ count: number }>();
  const receipts = await env.DB.prepare(
    'SELECT count(*) AS count FROM tracking_webhook_events WHERE received_at<?',
  )
    .bind(cutoff)
    .first<{ count: number }>();
  return {
    mode: 'dry-run' as const,
    days,
    cutoff,
    historyCandidates: history?.count || 0,
    webhookReceiptCandidates: receipts?.count || 0,
    deletionEnabled: false,
  };
}
export async function trackingAdminStatus(env: Env, at = new Date()) {
  const counts = await env.DB.prepare(
    "SELECT count(*) AS globalActive,coalesce(sum(carrier_id='shalom'),0) AS shalomActive,coalesce(sum(state IN ('disabled_pending','failed_pending','reserved')),0) AS reconciliationPending FROM tracking_subscriptions WHERE reserved_slot=1",
  ).first();
  const legacyBudget = await env.DB.prepare(
    'SELECT max_requests AS maxRequests,used_requests AS usedRequests,balance_checked_at AS balanceCheckedAt FROM tracking_direct_budget WHERE id=1',
  ).first();
  const currentMonth = month(at);
  const budget = await env.DB.prepare(
    "SELECT b.remaining AS maxRequests,b.checked_at AS balanceCheckedAt,(SELECT count(*) FROM tracking_provider_attempts a WHERE a.operation='query' AND a.outcome IN ('pending','success') AND a.month=b.month AND a.occurred_at>=b.checked_at) AS usedRequests FROM tracking_operational_balances b WHERE b.month=? ORDER BY b.checked_at DESC,id DESC LIMIT 1",
  )
    .bind(currentMonth)
    .first();
  const usage = await env.DB.prepare(
    "SELECT coalesce(sum(operation='query' AND outcome IN ('pending','success')),0) AS monthlyRequests,coalesce(sum(operation='query' AND outcome='success'),0) AS successfulDirectQueries,coalesce(sum(operation='query' AND outcome='pending'),0) AS pendingDirectQueries,coalesce(sum(operation='catalog'),0) AS catalogRequests,coalesce(sum(operation='subscribe'),0) AS subscriptionRequests,coalesce(sum(operation='webhook'),0) AS webhookRegistrationRequests,count(*) AS externalRequests FROM tracking_provider_attempts WHERE month=?",
  )
    .bind(month(at))
    .first();
  const alerts = await env.DB.prepare(
    'SELECT metric,period,threshold,created_at AS createdAt FROM tracking_alerts ORDER BY created_at DESC LIMIT 30',
  ).all();
  const events = await env.DB.prepare(
    'SELECT event_type AS eventType,received_at AS receivedAt FROM tracking_webhook_events ORDER BY received_at DESC LIMIT 20',
  ).all();
  const activeByTenant = await env.DB.prepare(
    "SELECT tenant_id AS tenantId,count(*) AS active,coalesce(sum(carrier_id='shalom'),0) AS shalomActive FROM tracking_subscriptions WHERE reserved_slot=1 GROUP BY tenant_id ORDER BY active DESC LIMIT 100",
  ).all();
  const carrierCounts = await env.DB.prepare(
    'SELECT carrier_id AS carrierId,count(*) AS active FROM tracking_subscriptions WHERE reserved_slot=1 GROUP BY carrier_id',
  ).all();
  const pending = await env.DB.prepare(
    "SELECT state,count(*) AS count FROM tracking_subscriptions WHERE state IN ('reserved','failed_pending','disabled_pending') GROUP BY state",
  ).all();
  const pilotOverrides = await env.DB.prepare(
    'SELECT o.tenant_id AS tenantId,t.name AS businessName,o.version,o.max_active AS maxActive,o.max_shalom AS maxShalom,o.monthly_activations AS monthlyActivations,o.active,o.expires_at AS expiresAt FROM tracking_tenant_overrides o JOIN tenants t ON t.id=o.tenant_id ORDER BY o.updated_at DESC LIMIT 100',
  ).all();
  return {
    config: await trackingConfiguration(env),
    keyConfigured: Boolean(env.TRACKING_PERU_API_KEY?.trim()),
    webhookSecretConfigured: Boolean(env.TRACKING_WEBHOOK_SECRET?.trim()),
    budget: {
      ...(budget || { maxRequests: 0, usedRequests: 0, balanceCheckedAt: null }),
    },
    legacyBudget,
    active: counts,
    activeByTenant: activeByTenant.results,
    carrierCounts: carrierCounts.results,
    usage,
    alerts: alerts.results,
    events: events.results,
    errors: pending.results,
    pilotOverrides: pilotOverrides.results,
    retention: await trackingRetentionReport(env, at),
  };
}
