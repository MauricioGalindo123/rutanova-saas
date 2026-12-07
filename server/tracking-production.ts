import type { Env } from './types.ts';
import { trackingLiveApproval } from './tracking-domain.ts';
import { catalogSyncPolicyStatus } from './logistics.ts';

/** Preserve the old closed defaults; an installed key is not proof of approval. No I/O. */
export function trackingProductionReady(env: Env) {
  const requested =
    Boolean(env.TRACKING_PERU_API_KEY) ||
    env.TRACKING_PROVIDER_ENABLED === 'true' ||
    env.TRACKING_AUTOMATIC_ENABLED === 'true' ||
    env.TRACKING_CATALOG_SYNC_ENABLED === 'true' ||
    env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true';
  if (!requested) return true;
  try {
    // Expired/exhausted operational balances block provider calls, never unrelated order registration.
    trackingLiveApproval(env, new Date(), false);
    if (
      env.TRACKING_AUTOMATIC_ENABLED === 'true' &&
      (env.TRACKING_WEBHOOKS_ENABLED !== 'true' || !env.TRACKING_WEBHOOK_SECRET?.trim())
    )
      return false;
    if (
      env.TRACKING_CATALOG_SYNC_ENABLED === 'true' ||
      env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true'
    )
      return (
        env.TRACKING_CATALOG_SYNC_ENABLED === 'true' &&
        env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true' &&
        (env.LOGISTICS_LICENSE_REFERENCE || '').trim().length >= 10 &&
        catalogSyncPolicyStatus(env).ready
      );
    return true;
  } catch {
    return false;
  }
}
