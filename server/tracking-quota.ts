import type { Env } from './types';
import { z } from 'zod';
import {
  TrackingError,
  trackingLiveApproval,
  trackingPlanCaps,
  digestTracking,
} from './tracking-domain.ts';
import { limaNow } from '../shared/fulfillment.ts';
export const trackingMonth = (at: Date) => limaNow(at).date.slice(0, 7);
const catalogApprovalSchema = z
  .object({
    storageApproved: z.literal(true),
    publicDisplayApproved: z.literal(true),
    planVerified: z.literal(true),
    plan: z.enum(['basic', 'plus', 'premium']),
    permissionReference: z.string().trim().min(10).max(300),
    minimumIntervalHours: z.number().int().min(24).max(744).default(168),
    // Legacy balance metadata may be retained for history; it is not authorization or a catalogue quota.
    balance: z.unknown().optional(),
  })
  .strict();
/** Catalogue storage/display consent is distinct from guide tracking and its monthly billed balance. */
export function trackingCatalogApproval(env: Env) {
  const parsed = catalogApprovalSchema.safeParse(
    (() => {
      try {
        return JSON.parse(env.TRACKING_SYNC_AUTHORIZATION || '{}');
      } catch {
        return null;
      }
    })(),
  );
  if (
    !parsed.success ||
    env.LOGISTICS_CATALOG_CACHE_APPROVED !== 'true' ||
    parsed.data.permissionReference !== env.LOGISTICS_LICENSE_REFERENCE?.trim() ||
    (env.TRACKING_PERU_API_KEY && JSON.stringify(parsed.data).includes(env.TRACKING_PERU_API_KEY))
  )
    throw new TrackingError('TRACKING_CATALOG_APPROVAL_REQUIRED', 503);
  return parsed.data;
}
/** Operational paid-plan ledger. The immutable trial ledger is never reset or rewritten. */
export async function reserveTrackingRequest(
  env: Env,
  operation: 'query' | 'subscribe' | 'webhook' | 'catalog',
  at = new Date(),
) {
  if (operation === 'catalog') {
    trackingCatalogApproval(env);
    if (env.TRACKING_PROVIDER_ENABLED !== 'true' || env.TRACKING_CATALOG_SYNC_ENABLED !== 'true')
      throw new TrackingError('TRACKING_PROVIDER_DISABLED', 503);
    if (!env.TRACKING_PERU_API_KEY?.trim()) throw new TrackingError('TRACKING_KEY_REQUIRED', 503);
    const id = crypto.randomUUID();
    try {
      // Existing SQL trigger enforces the shared rolling HTTP window/cooldown. No balance row is needed.
      await env.DB.prepare(
        "INSERT INTO tracking_provider_attempts(id,occurred_at,month,operation) VALUES(?,?,?,'catalog')",
      )
        .bind(id, at.getTime(), trackingMonth(at))
        .run();
    } catch (e) {
      const code = ['TRACKING_MINUTE_REQUEST_LIMIT', 'TRACKING_PROVIDER_COOLDOWN'].find((code) =>
        String(e).includes(code),
      );
      if (code) throw new TrackingError(code, 429);
      throw e;
    }
    return id;
  }
  const approval = trackingLiveApproval(env, at);
  const caps = trackingPlanCaps(env);
  const id = crypto.randomUUID(),
    checked = Date.parse(approval.checkedAt);
  const maximum = Math.min(approval.remaining, caps.monthlyRequests);
  const hash = await digestTracking(JSON.stringify(approval));
  try {
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO tracking_operational_balances(id,approval_hash,remaining,checked_at,month,reference) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
      ).bind(approval.id, hash, maximum, checked, trackingMonth(at), approval.reference),
      env.DB.prepare(
        'INSERT INTO tracking_provider_attempts(id,occurred_at,month,operation,approval_id,approval_hash) VALUES(?,?,?,?,?,?)',
      ).bind(id, at.getTime(), trackingMonth(at), operation, approval.id, hash),
    ]);
  } catch (e) {
    const code = [
      'TRACKING_MONTHLY_REQUEST_LIMIT',
      'TRACKING_MINUTE_REQUEST_LIMIT',
      'TRACKING_BALANCE_REVIEW_REQUIRED',
      'TRACKING_PROVIDER_COOLDOWN',
    ].find((c) => String(e).includes(c));
    if (code)
      throw new TrackingError(code, code === 'TRACKING_BALANCE_REVIEW_REQUIRED' ? 503 : 429);
    throw e;
  }
  return id;
}
/** Only observed 2xx direct queries are billable. Unknown transport outcomes remain reserved. */
export async function settleTrackingRequest(env: Env, id: string, response: Response) {
  await env.DB.prepare(
    "UPDATE tracking_provider_attempts SET outcome=? WHERE id=? AND outcome='pending'",
  )
    .bind(response.ok ? 'success' : 'rejected', id)
    .run();
}
