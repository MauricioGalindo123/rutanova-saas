import { z } from 'zod';
import { trackingLimits } from '../shared/tracking.ts';
import type { TrackingLimits } from '../shared/tracking.ts';
import type { Env, Principal } from './types';
import {
  trackingConfig,
  trackingLiveApproval,
  trackingPlanCaps,
  TrackingError,
} from './tracking-domain.ts';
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
  if (env.TRACKING_PROVIDER_ENABLED === 'true') {
    trackingLiveApproval(env);
    const caps = trackingPlanCaps(env);
    if (
      limits.monthlyRequests > caps.monthlyRequests ||
      limits.requestsPerMinute > caps.requestsPerMinute ||
      limits.globalActive > caps.globalActive ||
      limits.shalomActive > caps.shalomActive
    )
      throw new TrackingError('TRACKING_PLAN_LIMIT', 422);
  }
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

const tenantLimitsSchema = z
  .object({
    version: z.number().int().min(0),
    maxActive: z.number().int().min(1).max(240),
    maxShalom: z.number().int().min(1).max(80),
    monthlyActivations: z.number().int().min(1).max(200),
    active: z.boolean(),
    reason: z.string().trim().min(10).max(300),
  })
  .strict();

/** A temporary pilot exception never grants capacity outside the unchanged global limits. */
export async function updateTrackingTenantLimits(
  env: Env,
  p: Principal,
  tenantId: string,
  raw: unknown,
  at = new Date(),
) {
  if (p.user.role !== 'superadmin') throw new TrackingError('TRACKING_FORBIDDEN', 403);
  const actor = await env.DB.prepare(
    "SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1",
  )
    .bind(p.user.id)
    .first();
  if (!actor) throw new TrackingError('TRACKING_FORBIDDEN', 403);
  const parsed = tenantLimitsSchema.safeParse(raw);
  if (!parsed.success || !tenantId || tenantId.length > 160)
    throw new TrackingError('TRACKING_INVALID_SETTINGS', 422);
  const data = parsed.data,
    stamp = at.toISOString();
  const current = await readTrackingSettings(env);
  if (
    data.maxActive > current.limits.globalActive ||
    data.maxShalom > Math.min(data.maxActive, current.limits.shalomActive)
  )
    throw new TrackingError('TRACKING_PLAN_LIMIT', 422);
  const pilot = await env.DB.prepare(
    "SELECT p.ends_at FROM production_pilots p JOIN subscriptions s ON s.tenant_id=p.tenant_id JOIN tenants t ON t.id=p.tenant_id WHERE p.tenant_id=? AND p.trial_plan_id='pro' AND p.active=1 AND p.starts_at<=? AND p.ends_at>? AND s.plan_id='pro' AND s.active=1 AND t.active=1",
  )
    .bind(tenantId, stamp, stamp)
    .first<{ ends_at: string }>();
  if (!pilot) throw new TrackingError('TRACKING_PILOT_REQUIRED', 403);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO tracking_tenant_overrides(tenant_id,max_active,max_shalom,monthly_activations,active,expires_at,reason,approved_by,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM tracking_tenant_overrides WHERE tenant_id=? AND version=?)) AND EXISTS(SELECT 1 FROM production_pilots p JOIN subscriptions s ON s.tenant_id=p.tenant_id JOIN tenants t ON t.id=p.tenant_id WHERE p.tenant_id=? AND p.active=1 AND p.trial_plan_id='pro' AND p.starts_at<=? AND p.ends_at=? AND p.ends_at>? AND s.plan_id='pro' AND s.active=1 AND t.active=1) AND EXISTS(SELECT 1 FROM tracking_settings WHERE id=1 AND globalActive>=? AND shalomActive>=?) ON CONFLICT(tenant_id) DO UPDATE SET max_active=excluded.max_active,max_shalom=excluded.max_shalom,monthly_activations=excluded.monthly_activations,active=excluded.active,expires_at=excluded.expires_at,reason=excluded.reason,approved_by=excluded.approved_by,updated_at=excluded.updated_at,version=tracking_tenant_overrides.version+1 WHERE tracking_tenant_overrides.version=?",
    ).bind(
      tenantId,
      data.maxActive,
      data.maxShalom,
      data.monthlyActivations,
      Number(data.active),
      pilot.ends_at,
      data.reason,
      p.user.id,
      stamp,
      data.version,
      tenantId,
      data.version,
      tenantId,
      stamp,
      pilot.ends_at,
      stamp,
      data.maxActive,
      data.maxShalom,
      data.version,
    ),
    env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?, 'tracking.pilot_limits_updated',?,? WHERE changes()=1",
    ).bind(
      id,
      tenantId,
      p.user.id,
      tenantId,
      JSON.stringify({
        maxActive: data.maxActive,
        maxShalom: data.maxShalom,
        monthlyActivations: data.monthlyActivations,
        active: data.active,
        expiresAt: pilot.ends_at,
        reason: data.reason,
        expectedVersion: data.version,
      }),
    ),
  ]);
  if (!(await env.DB.prepare('SELECT id FROM audit_events WHERE id=?').bind(id).first()))
    throw new TrackingError('TRACKING_SETTINGS_CHANGED');
  return env.DB.prepare(
    'SELECT tenant_id AS tenantId,version,max_active AS maxActive,max_shalom AS maxShalom,monthly_activations AS monthlyActivations,active,expires_at AS expiresAt FROM tracking_tenant_overrides WHERE tenant_id=?',
  )
    .bind(tenantId)
    .first();
}
