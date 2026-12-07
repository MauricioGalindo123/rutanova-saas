import { z } from 'zod';
import {
  trackingCarriers,
  trackingLabels,
  trackingLimits,
  trackingStatuses,
} from '../shared/tracking.ts';
import type { TrackingCarrier, TrackingConfig, TrackingStatus } from '../shared/tracking.ts';
import type { Env, Principal } from './types';
import { isCarrierEnabled } from './carrier-policy.ts';
import type { DirectBudgetApproval } from './direct-logistics-quota.ts';

export class TrackingError extends Error {
  readonly code: string;
  readonly status: 403 | 404 | 409 | 422 | 429 | 503;
  readonly retryAfterSeconds: number;
  constructor(code: string, status: 403 | 404 | 409 | 422 | 429 | 503 = 409) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = code === 'TRACKING_MINUTE_REQUEST_LIMIT' ? 60 : 0;
  }
}
export const boundedTrackingText = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\x20-\x7e]+$/, 'Usa caracteres ASCII imprimibles.');
export const guideSchema = z
  .object({
    carrierId: z.enum(trackingCarriers),
    trackingNumber: boundedTrackingText,
    securityCode: boundedTrackingText.optional(),
  })
  .strict();
export const manualTrackingSchema = z
  .object({
    status: z.enum(trackingStatuses),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();
export const carrierMetadata = [
  {
    id: 'shalom',
    name: 'Shalom',
    requiresCode: true,
    certified: false,
    officialTrackingUrl: 'https://shalom.com.pe/rastrea/',
  },
  {
    id: 'marvisur',
    name: 'Marvisur',
    requiresCode: false,
    certified: false,
    officialTrackingUrl: 'https://www.expresomarvisur.com/',
  },
  {
    id: 'olva',
    name: 'Olva',
    requiresCode: false,
    certified: false,
    officialTrackingUrl: 'https://tracking.olvacourier.com/',
  },
] satisfies Omit<TrackingConfig['carriers'][number], 'enabled'>[];
export const canonicalStatus = (value: unknown): TrackingStatus =>
  trackingStatuses.includes(value as TrackingStatus) ? (value as TrackingStatus) : 'unknown';
export const canonicalLabel = (value: unknown) => trackingLabels[canonicalStatus(value)];
export function requireTrackingPlan(p: Principal, write = false) {
  if (!p.subscription.active || p.subscription.plan !== 'pro')
    throw new TrackingError('TRACKING_PRO_REQUIRED', 403);
  if (!p.membership.permissions.includes(write ? 'shipments:write' : 'shipments:read'))
    throw new TrackingError('TRACKING_FORBIDDEN', 403);
}
const approvalSchema = z
  .object({
    contractVerified: z.literal(true),
    planVerified: z.literal(true),
    lifecycleApproved: z.literal(true),
    approved: z.literal(true),
    plan: z.enum(['basic', 'plus', 'premium']),
    reference: z.string().trim().min(10).max(300),
    balance: z
      .object({
        id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/),
        remaining: z.number().int().positive(),
        checkedAt: z.iso.datetime({ offset: true }),
        reference: z.string().trim().min(10).max(300),
      })
      .strict(),
  })
  .strict();
/** Only an independently verified paid plan admits the operational budget. The old trial ledger is retained. */
export function trackingLiveApproval(
  env: Env,
  at = new Date(),
  requireCurrentBalance = true,
): DirectBudgetApproval {
  if (env.TRACKING_PROVIDER_ENABLED !== 'true')
    throw new TrackingError('TRACKING_PROVIDER_DISABLED', 503);
  if (!env.TRACKING_PERU_API_KEY?.trim()) throw new TrackingError('TRACKING_KEY_REQUIRED', 503);
  try {
    const parsed = approvalSchema.parse(JSON.parse(env.TRACKING_LIVE_AUTHORIZATION || '{}'));
    const checked = Date.parse(parsed.balance.checkedAt);
    if (
      checked > at.getTime() ||
      (requireCurrentBalance &&
        (at.getTime() - checked > 31 * 86400000 ||
          new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Lima',
            year: 'numeric',
            month: '2-digit',
          }).format(new Date(checked)) !==
            new Intl.DateTimeFormat('en-CA', {
              timeZone: 'America/Lima',
              year: 'numeric',
              month: '2-digit',
            }).format(at))) ||
      JSON.stringify(parsed).includes(env.TRACKING_PERU_API_KEY)
    )
      throw Error();
    return parsed.balance;
  } catch {
    throw new TrackingError('TRACKING_LIVE_APPROVAL_REQUIRED', 503);
  }
}
export function trackingPlanCaps(env: Env) {
  const plan = JSON.parse(env.TRACKING_LIVE_AUTHORIZATION || '{}').plan;
  return plan === 'premium'
    ? { monthlyRequests: 100000, requestsPerMinute: 300, globalActive: 1500, shalomActive: 300 }
    : plan === 'plus'
      ? { monthlyRequests: 25000, requestsPerMinute: 120, globalActive: 300, shalomActive: 100 }
      : { monthlyRequests: 5000, requestsPerMinute: 60, globalActive: 50, shalomActive: 50 };
}
export function trackingConfig(env: Env, at = new Date()): TrackingConfig {
  const blockers: string[] = [];
  try {
    trackingLiveApproval(env, at);
  } catch (e) {
    blockers.push(e instanceof TrackingError ? e.code : 'TRACKING_LIVE_APPROVAL_REQUIRED');
  }
  if (env.TRACKING_AUTOMATIC_ENABLED !== 'true') blockers.push('TRACKING_AUTOMATIC_DISABLED');
  if (env.TRACKING_WEBHOOKS_ENABLED !== 'true' || !env.TRACKING_WEBHOOK_SECRET?.trim())
    blockers.push('TRACKING_WEBHOOKS_NOT_READY');
  return {
    manualEnabled: env.TRACKING_MANUAL_ENABLED === 'true',
    automaticEnabled: env.TRACKING_AUTOMATIC_ENABLED === 'true',
    publicEnabled: env.TRACKING_PUBLIC_ENABLED === 'true',
    providerEnabled: env.TRACKING_PROVIDER_ENABLED === 'true',
    webhooksEnabled: env.TRACKING_WEBHOOKS_ENABLED === 'true',
    liveReady: blockers.length === 0,
    blockers,
    limits: trackingLimits,
    carriers: carrierMetadata.map((c) => ({ ...c, enabled: isCarrierEnabled(env, c.id) })),
  };
}
export async function digestTracking(value: string | Uint8Array) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function newTrackingToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
/** Verify exactly the received raw bytes with WebCrypto's HMAC verification. */
export async function verifyTrackingSignature(
  secret: string,
  header: string,
  raw: Uint8Array,
  now = Date.now(),
  toleranceSeconds = 300,
) {
  const match = /^t=([0-9]{1,12}),v1=([a-fA-F0-9]{64})$/.exec(header);
  if (!secret.trim() || !match || !Number.isSafeInteger(now)) return false;
  const timestamp = Number(match[1]);
  const tolerance = Number.isFinite(toleranceSeconds)
    ? Math.min(900, Math.max(30, toleranceSeconds))
    : 300;
  if (Math.abs(now / 1000 - timestamp) > tolerance) return false;
  const prefix = new TextEncoder().encode(match[1] + '.');
  const signed = new Uint8Array(prefix.length + raw.length);
  signed.set(prefix);
  signed.set(raw, prefix.length);
  const signature = new Uint8Array(match[2].match(/../g)!.map((v) => parseInt(v, 16)));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return crypto.subtle.verify('HMAC', key, signature, signed);
}
const providerStatus = z.string().max(80);
export const webhookSchema = z.object({
  id: z.string().min(1).max(160),
  event: z.enum(['tracking.updated', 'tracking.delivered', 'tracking.expired']),
  occurred_at: z.iso.datetime({ offset: true }),
  data: z.object({
    subscription_id: z
      .union([z.string().min(1).max(160), z.number().int().nonnegative()])
      .transform(String),
    carrier: z.enum(trackingCarriers),
    tracking_number: boundedTrackingText,
    status: providerStatus.optional(),
    delivered: z.boolean().optional(),
    terminal: z.boolean().optional(),
    shipment: z
      .object({
        carrier: z.enum(trackingCarriers).optional(),
        tracking_number: boundedTrackingText.optional(),
        status: providerStatus,
        terminal: z.boolean().optional(),
        delivered: z.boolean().optional(),
        events: z
          .array(
            z.object({
              seq: z.number().int().nonnegative(),
              status: providerStatus,
              occurred_at: z.iso.datetime({ offset: true }).nullable().optional(),
            }),
          )
          .max(1000)
          .optional(),
        fetched_at: z.iso.datetime({ offset: true }).optional(),
      })
      .optional(),
  }),
});
export function safeWebhookSnapshot(parsed: z.infer<typeof webhookSchema>) {
  const d = parsed.data,
    shipment = d.shipment;
  if (
    (shipment?.carrier && shipment.carrier !== d.carrier) ||
    (shipment?.tracking_number && shipment.tracking_number !== d.tracking_number)
  )
    throw new TrackingError('TRACKING_WEBHOOK_MISMATCH', 422);
  const delivered =
    parsed.event === 'tracking.delivered' || d.delivered === true || shipment?.delivered === true;
  return {
    status: delivered ? ('delivered' as const) : canonicalStatus(shipment?.status ?? d.status),
    delivered,
    terminal: delivered || d.terminal === true || shipment?.terminal === true,
    sequence: Math.max(-1, ...(shipment?.events || []).map((e) => e.seq)),
    occurredAt: new Date(parsed.occurred_at).toISOString(),
  };
}
export const providerTrackingSchema = z.object({
  carrier: z.enum(trackingCarriers),
  tracking_number: boundedTrackingText,
  status: providerStatus,
  terminal: z.boolean(),
  delivered: z.boolean(),
  fetched_at: z.iso.datetime({ offset: true }),
  events: z
    .array(
      z.object({
        seq: z.number().int().nonnegative(),
        status: providerStatus,
        occurred_at: z.iso.datetime({ offset: true }).nullable().optional(),
      }),
    )
    .max(1000)
    .optional(),
});
