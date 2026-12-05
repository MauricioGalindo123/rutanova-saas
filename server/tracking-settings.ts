import { z } from 'zod';
import { trackingLimits } from '../shared/tracking.ts';
import type { TrackingLimits } from '../shared/tracking.ts';
import type { Env, Principal } from './types';
import { trackingConfig, trackingLiveApproval, TrackingError } from './tracking-domain.ts';
export const trackingSettingsSchema = z
  .object({
    version: z.number().int().positive(),
    limits: z
      .object({
        monthlyRequests: z.number().int().min(1).max(20000),
        requestsPerMinute: z.number().int().min(1).max(60),
        globalActive: z.number().int().min(1).max(240),
        shalomActive: z.number().int().min(1).max(80),
        tenantProActive: z.number().int().min(1).max(10),
        tenantProShalomActive: z.number().int().min(1).max(3),
        tenantMonthlyActivations: z.number().int().min(1).max(30),
      })
      .strict(),
    confirmIncrease: z.boolean().optional(),
    approvalReference: z.string().trim().min(10).max(300).optional(),
  })
  .strict();
export async function readTrackingSettings(env: Env) {
  const row = await env.DB.prepare('SELECT * FROM tracking_settings WHERE id=1').first<
    TrackingLimits & { id: number; version: number }
  >();
  if (!row) throw new TrackingError('TRACKING_SETTINGS_REQUIRED', 503);
  return {
    version: row.version,
    limits: Object.fromEntries(
      Object.keys(trackingLimits).map((key) => [key, row[key as keyof TrackingLimits]]),
    ) as TrackingLimits,
  };
}
export async function trackingConfiguration(env: Env) {
  return { ...trackingConfig(env), ...(await readTrackingSettings(env)) };
}
export async function updateTrackingSettings(env: Env, p: Principal, raw: unknown) {
  if (p.user.role !== 'superadmin') throw new TrackingError('TRACKING_FORBIDDEN', 403);
  const parsed = trackingSettingsSchema.safeParse(raw);
  if (!parsed.success) throw new TrackingError('TRACKING_INVALID_SETTINGS', 422);
  const current = await readTrackingSettings(env),
    { limits, version } = parsed.data;
  if (version !== current.version) throw new TrackingError('TRACKING_SETTINGS_CHANGED');
  if (
    limits.shalomActive > limits.globalActive ||
    limits.tenantProActive > limits.globalActive ||
    limits.tenantProShalomActive > Math.min(limits.tenantProActive, limits.shalomActive)
  )
    throw new TrackingError('TRACKING_INVALID_SETTINGS', 422);
  if (
    Object.keys(trackingLimits).some(
      (key) => limits[key as keyof TrackingLimits] > current.limits[key as keyof TrackingLimits],
    )
  ) {
    trackingLiveApproval(env);
    const approval = JSON.parse(env.TRACKING_LIVE_AUTHORIZATION!);
    if (
      parsed.data.confirmIncrease !== true ||
      parsed.data.approvalReference !== approval.reference
    )
      throw new TrackingError('TRACKING_LIMIT_INCREASE_APPROVAL_REQUIRED', 403);
  }
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE tracking_settings SET monthlyRequests=?,requestsPerMinute=?,globalActive=?,shalomActive=?,tenantProActive=?,tenantProShalomActive=?,tenantMonthlyActivations=?,version=version+1 WHERE id=1 AND version=?',
    ).bind(
      limits.monthlyRequests,
      limits.requestsPerMinute,
      limits.globalActive,
      limits.shalomActive,
      limits.tenantProActive,
      limits.tenantProShalomActive,
      limits.tenantMonthlyActivations,
      version,
    ),
    env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?, 'tracking.settings_updated','tracking-settings',? WHERE changes()=1",
    ).bind(id, p.tenant.id, p.user.id, JSON.stringify({ version: version + 1, limits })),
  ]);
  if (!(await env.DB.prepare('SELECT id FROM audit_events WHERE id=?').bind(id).first()))
    throw new TrackingError('TRACKING_SETTINGS_CHANGED');
  return readTrackingSettings(env);
}
