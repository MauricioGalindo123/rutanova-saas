import type { Env } from './types';
import { reserveDirectRequest } from './direct-logistics-quota.ts';
import { TrackingError, trackingLiveApproval } from './tracking-domain.ts';
import { limaNow } from '../shared/fulfillment.ts';
export const trackingMonth = (at: Date) => limaNow(at).date.slice(0, 7);
/** Shared by all new provider operations; it deliberately preserves the old immutable 50-attempt ledger. */
export async function reserveTrackingRequest(
  env: Env,
  operation: 'query' | 'subscribe' | 'webhook' | 'catalog',
  at = new Date(),
) {
  const approval = trackingLiveApproval(env, at);
  await reserveDirectRequest(env.DB, approval, at.getTime());
  try {
    await env.DB.prepare(
      'INSERT INTO tracking_provider_attempts(id,occurred_at,month,operation) VALUES(?,?,?,?)',
    )
      .bind(crypto.randomUUID(), at.getTime(), trackingMonth(at), operation)
      .run();
  } catch (e) {
    const code = ['TRACKING_MONTHLY_REQUEST_LIMIT', 'TRACKING_MINUTE_REQUEST_LIMIT'].find((c) =>
      String(e).includes(c),
    );
    if (code) throw new TrackingError(code, 429);
    throw e;
  }
}
