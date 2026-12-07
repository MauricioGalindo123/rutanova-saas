import type { Env } from './types';
import {
  TrackingError,
  trackingLiveApproval,
  trackingPlanCaps,
  digestTracking,
} from './tracking-domain.ts';
import { limaNow } from '../shared/fulfillment.ts';
export const trackingMonth = (at: Date) => limaNow(at).date.slice(0, 7);
/** Operational paid-plan ledger. The immutable trial ledger is never reset or rewritten. */
export async function reserveTrackingRequest(
  env: Env,
  operation: 'query' | 'subscribe' | 'webhook' | 'catalog',
  at = new Date(),
) {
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
