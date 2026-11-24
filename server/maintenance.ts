import type { Env } from './types';
import { purgeExpiredCustomerMemory } from './customer-memory-retention';

export interface MaintenanceOptions {
  now?: Date;
  batchSize?: number;
  maxBatches?: number;
  retryDelayMs?: number;
}
export interface MaintenanceResult {
  mode: 'dry-run' | 'delete';
  skipped: boolean;
  eligible: number;
  deleted: number;
  batches: number;
  more: boolean;
}
const eligibility = `t.retention_enabled=1 AND t.retention_approved_at IS NOT NULL
  AND t.retention_days BETWEEN 30 AND 1825
  AND s.created_at<strftime('%Y-%m-%dT%H:%M:%fZ',?,'-'||t.retention_days||' days')`;

export async function retentionPreview(db: D1Database, tenantId: string, at = new Date()) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS eligible FROM shipments s JOIN tenants t ON t.id=s.tenant_id
    WHERE t.id=? AND t.retention_days BETWEEN 30 AND 1825 AND s.created_at<strftime('%Y-%m-%dT%H:%M:%fZ',?,'-'||t.retention_days||' days')`,
    )
    .bind(tenantId, at.toISOString())
    .first<{ eligible: number }>();
  return Number(row?.eligible || 0);
}

// All deletions are bounded and recheck the tenant's current approval in the DELETE statement.
export async function runMaintenance(
  env: Env,
  options: MaintenanceOptions = {},
): Promise<MaintenanceResult> {
  const clock = options.now || new Date();
  const at = clock.toISOString();
  const mode = env.RETENTION_MODE === 'delete' ? 'delete' : 'dry-run';
  const size = Math.min(500, Math.max(1, Math.floor(options.batchSize || 500)));
  const maxBatches = Math.min(5, Math.max(1, Math.floor(options.maxBatches || 3)));
  const runKey = 'retention:' + at.slice(0, 13);
  const runId = crypto.randomUUID();
  const retry = async <T>(operation: () => Promise<T>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await operation();
      } catch (error) {
        if (attempt >= 2) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(1000, options.retryDelayMs ?? 100) * (attempt + 1)),
        );
      }
    }
  };
  const lease = await retry(() =>
    env.DB.prepare(
      `INSERT INTO maintenance_runs
    (run_key,run_id,mode,status,attempts,lease_expires_at,started_at)
    VALUES (?,?,?,'running',1,?,?) ON CONFLICT(run_key) DO UPDATE SET
    run_id=excluded.run_id,mode=excluded.mode,status='running',attempts=maintenance_runs.attempts+1,
    lease_expires_at=excluded.lease_expires_at,started_at=excluded.started_at,completed_at=NULL,error_code=NULL
    WHERE maintenance_runs.attempts<3 AND (maintenance_runs.status='failed'
      OR (maintenance_runs.status='running' AND maintenance_runs.lease_expires_at<?)) RETURNING run_id`,
    )
      .bind(runKey, runId, mode, new Date(clock.getTime() + 300000).toISOString(), at, at)
      .first(),
  );
  if (!lease) return { mode, skipped: true, eligible: 0, deleted: 0, batches: 0, more: false };
  let eligible = 0;
  let deleted = 0;
  let batches = 0;
  let more = false;
  try {
    eligible = Number(
      (
        await retry(() =>
          env.DB.prepare(
            `SELECT COUNT(*) AS count FROM shipments s
      JOIN tenants t ON t.id=s.tenant_id WHERE ${eligibility}`,
          )
            .bind(at)
            .first<{ count: number }>(),
        )
      )?.count || 0,
    );
    if (mode === 'delete') {
      for (; batches < maxBatches; batches++) {
        const result = await retry(() =>
          env.DB.prepare(
            `DELETE FROM shipments WHERE id IN
          (SELECT s.id FROM shipments s JOIN tenants t ON t.id=s.tenant_id WHERE ${eligibility}
          ORDER BY s.created_at,s.id LIMIT ?) RETURNING id`,
          )
            .bind(at, size)
            .all<{ id: string }>(),
        );
        deleted += result.results.length;
        if (result.results.length < size) {
          batches++;
          break;
        }
      }
      // Expired credentials and counters are housekeeping, never returned or logged.
      await retry(() =>
        env.DB.batch([
          env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(
            Math.floor(clock.getTime() / 1000),
          ),
          env.DB.prepare('DELETE FROM verification WHERE expires_at<?').bind(clock.getTime()),
          env.DB.prepare('DELETE FROM session WHERE expires_at<?').bind(clock.getTime()),
          env.DB.prepare(
            "DELETE FROM dev_mail WHERE created_at<strftime('%Y-%m-%dT%H:%M:%fZ',?,'-30 minutes')",
          ).bind(at),
        ]),
      );
      // Reuses the already authorized maintenance path; no additional cron is enabled.
      await retry(() =>
        purgeExpiredCustomerMemory(env.DB, { now: clock, batchSize: size, dryRun: false }),
      );
      more =
        Number(
          (
            await retry(() =>
              env.DB.prepare(
                `SELECT COUNT(*) AS count FROM shipments s JOIN tenants t ON t.id=s.tenant_id
        WHERE ${eligibility}`,
              )
                .bind(at)
                .first<{ count: number }>(),
            )
          )?.count || 0,
        ) > 0;
    } else more = eligible > 0;
    const metadata = JSON.stringify({ mode, eligible, deleted, batches, more });
    const eventId = crypto.randomUUID();
    await retry(() =>
      env.DB.batch([
        env.DB.prepare(
          `UPDATE maintenance_runs SET status='completed',completed_at=?,scanned=?,deleted=?
        WHERE run_key=? AND run_id=?`,
        ).bind(at, eligible, deleted, runKey, runId),
        env.DB.prepare(
          "INSERT OR IGNORE INTO audit_events(id,action,metadata) VALUES (?,'maintenance.retention',?)",
        ).bind(eventId, metadata),
      ]),
    );
    return { mode, skipped: false, eligible, deleted, batches, more };
  } catch {
    await env.DB.prepare(
      `UPDATE maintenance_runs SET status='failed',completed_at=?,error_code='MAINTENANCE_FAILED',
      scanned=?,deleted=? WHERE run_key=? AND run_id=?`,
    )
      .bind(at, eligible, deleted, runKey, runId)
      .run()
      .catch(() => {});
    console.error(
      JSON.stringify({ event: 'maintenance_failed', mode, code: 'MAINTENANCE_FAILED' }),
    );
    throw new Error('MAINTENANCE_FAILED');
  }
}
