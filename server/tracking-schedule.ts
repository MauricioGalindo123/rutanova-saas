import type { Env } from './types.ts';
import {
  advanceCatalogSync,
  startCatalogSync,
  logisticsCarriers,
  LogisticsError,
} from './logistics.ts';
import { isCarrierEnabled } from './carrier-policy.ts';

type ScheduledCatalogEnv = Env & { TRACKING_SYNC_OPERATOR_ID?: string };
/** One bounded existing-sync step per carrier. Interval/due checks remain in the existing importer.
 * A future separately approved scheduler may tick frequently; completed catalogs are due only
 * after TRACKING_SYNC_AUTHORIZATION.minimumIntervalHours (168 by default). No new cron is installed.
 */
export async function advanceWeeklyCatalogSync(
  env: ScheduledCatalogEnv,
  now = Date.now(),
  request: typeof fetch = fetch,
) {
  if (env.TRACKING_CATALOG_WEEKLY_ENABLED !== 'true')
    return { skipped: 'SCHEDULE_DISABLED', steps: [] };
  if (
    env.TRACKING_PROVIDER_ENABLED !== 'true' ||
    env.TRACKING_CATALOG_SYNC_ENABLED !== 'true' ||
    env.LOGISTICS_CATALOG_CACHE_APPROVED !== 'true' ||
    !env.TRACKING_SYNC_OPERATOR_ID
  )
    return { skipped: 'SCHEDULE_APPROVAL_REQUIRED', steps: [] };
  const operator = await env.DB.prepare(
    "SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1",
  )
    .bind(env.TRACKING_SYNC_OPERATOR_ID)
    .first<{ id: string }>();
  if (!operator) return { skipped: 'SCHEDULE_OPERATOR_REQUIRED', steps: [] };
  const steps: { carrierId: string; status: string }[] = [];
  for (const carrier of logisticsCarriers.filter((id) => isCarrierEnabled(env, id))) {
    try {
      const run = await startCatalogSync(env, carrier, operator.id, new Date(now));
      const result = await advanceCatalogSync(env, run.id, request, new Date(now));
      steps.push({ carrierId: carrier, status: result.status });
    } catch (error) {
      steps.push({
        carrierId: carrier,
        status: error instanceof LogisticsError ? error.code : 'SYNC_REVIEW_REQUIRED',
      });
    }
  }
  return { skipped: null, steps };
}
