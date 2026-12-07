import type { Env } from './types.ts';
import { productionOrigin } from './production-policy.ts';

type PilotEnvironment = Pick<Env, 'DB' | 'ENVIRONMENT' | 'APP_ORIGIN' | 'PRODUCTION_RELEASE_MODE'>;
export interface ProductionPilotSnapshot {
  ends_at: string;
  updated_at: string;
  active: number;
}
interface PilotActor {
  id: string;
  role: string;
}
interface PilotChange {
  reason: string;
  days?: number;
}
type PilotAction = 'grant' | 'renew' | 'suspend' | 'finish';

export class ProductionPilotError extends Error {
  status: 403 | 404 | 409 | 422 | 503;
  code: string;
  constructor(status: 403 | 404 | 409 | 422 | 503, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** expectedSnapshot is an internal concurrency seam; it is never read from an HTTP request. */
export async function changeProductionPilot(
  env: PilotEnvironment,
  actor: PilotActor,
  tenantId: string,
  action: PilotAction,
  input: PilotChange,
  expectedSnapshot?: ProductionPilotSnapshot,
) {
  if (env.PRODUCTION_RELEASE_MODE === 'commercial')
    return changeCommercialPilot(env, actor, tenantId, action, input);
  if (
    env.ENVIRONMENT !== 'production' ||
    env.APP_ORIGIN !== productionOrigin(env) ||
    env.PRODUCTION_RELEASE_MODE !== 'beta'
  )
    throw new ProductionPilotError(404, 'PRODUCTION_PILOT_UNAVAILABLE', 'Ruta no disponible.');
  if (!actor?.id || actor.role !== 'superadmin')
    throw new ProductionPilotError(
      403,
      'PRODUCTION_PILOT_FORBIDDEN',
      'Acceso exclusivo de la plataforma.',
    );
  let purpose: { purpose: string } | null;
  let authorized: { id: string } | null;
  try {
    [purpose, authorized] = await Promise.all([
      env.DB.prepare('SELECT purpose FROM production_meta WHERE id=1').first<{ purpose: string }>(),
      env.DB.prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
        .bind(actor.id)
        .first<{ id: string }>(),
    ]);
  } catch {
    throw new ProductionPilotError(
      503,
      'PRODUCTION_PILOT_DATABASE_REQUIRED',
      'La base de producción no está disponible.',
    );
  }
  if (purpose?.purpose !== 'rutanova-production-v1')
    throw new ProductionPilotError(
      503,
      'PRODUCTION_PILOT_DATABASE_REQUIRED',
      'La base de producción no está disponible.',
    );
  if (authorized?.id !== actor.id)
    throw new ProductionPilotError(
      403,
      'PRODUCTION_PILOT_FORBIDDEN',
      'Acceso exclusivo de la plataforma.',
    );
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (
    !tenantId ||
    !['renew', 'suspend'].includes(action) ||
    reason.length < 10 ||
    reason.length > 300 ||
    (input.days !== undefined &&
      (!Number.isInteger(input.days) || input.days < 1 || input.days > 90))
  )
    throw new ProductionPilotError(
      422,
      'PRODUCTION_PILOT_INVALID',
      'Revisa el motivo y la vigencia del piloto.',
    );
  const old =
    expectedSnapshot ||
    (await env.DB.prepare(
      'SELECT ends_at,updated_at,active FROM production_pilots WHERE tenant_id=?',
    )
      .bind(tenantId)
      .first<ProductionPilotSnapshot>());
  if (!old)
    throw new ProductionPilotError(404, 'PRODUCTION_PILOT_NOT_FOUND', 'Piloto no encontrado.');
  if (
    !Number.isFinite(Date.parse(old.ends_at)) ||
    !Number.isFinite(Date.parse(old.updated_at)) ||
    ![0, 1].includes(old.active)
  )
    throw new ProductionPilotError(
      409,
      'PRODUCTION_PILOT_CHANGED',
      'El piloto cambió. Actualiza antes de reintentar.',
    );
  const now = Date.now();
  const ends =
    action === 'renew'
      ? new Date(
          Math.max(now, Date.parse(old.ends_at)) + (input.days ?? 14) * 86400000,
        ).toISOString()
      : old.ends_at;
  if (action === 'renew' && Date.parse(ends) > now + 90 * 86400000)
    throw new ProductionPilotError(
      422,
      'PRODUCTION_PILOT_TOO_LONG',
      'La vigencia no puede superar 90 días desde hoy.',
    );
  // Advance the CAS version even if two suspensions happen within the same millisecond.
  const at = new Date(Math.max(now, Date.parse(old.updated_at) + 1)).toISOString();
  const active = Number(action === 'renew');
  const results = await env.DB.batch([
    env.DB.prepare(
      'UPDATE production_pilots SET ends_at=?,active=?,reason=?,granted_by=?,updated_at=? ' +
        'WHERE tenant_id=? AND ends_at=? AND updated_at=? AND active=? ' +
        'AND EXISTS(SELECT 1 FROM subscriptions WHERE tenant_id=?) ' +
        "AND EXISTS(SELECT 1 FROM production_meta WHERE id=1 AND purpose='rutanova-production-v1') " +
        "AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1) RETURNING tenant_id",
    ).bind(
      ends,
      active,
      reason,
      actor.id,
      at,
      tenantId,
      old.ends_at,
      old.updated_at,
      old.active,
      tenantId,
      actor.id,
    ),
    env.DB.prepare(
      "UPDATE subscriptions SET plan_id='empresa',active=?,updated_at=? WHERE tenant_id=? AND changes()=1",
    ).bind(active, at, tenantId),
    env.DB.prepare(
      'INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?,?,?,? WHERE changes()=1',
    ).bind(
      crypto.randomUUID(),
      tenantId,
      actor.id,
      'production.pilot_' + action,
      tenantId,
      JSON.stringify({
        free: true,
        reason,
        endsAt: ends,
        active,
        previous: { endsAt: old.ends_at, active: old.active },
      }),
    ),
  ]);
  if (!results[0].results.length)
    throw new ProductionPilotError(
      409,
      'PRODUCTION_PILOT_CHANGED',
      'El piloto cambió. Actualiza antes de reintentar.',
    );
  return { updated: true, free: true, paymentsProcessed: false, endsAt: ends };
}

/** null preserves all historical subscriptions; a boolean applies only to a new Pro trial. */
export async function commercialPilotEffective(
  db: D1Database,
  tenantId: string,
  at = new Date().toISOString(),
): Promise<boolean | null> {
  const row = await db
    .prepare(
      "SELECT p.active,p.starts_at,p.ends_at FROM production_pilots p JOIN subscriptions s ON s.tenant_id=p.tenant_id AND s.plan_id='pro' WHERE p.tenant_id=? AND p.trial_plan_id='pro' AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods m WHERE m.tenant_id=p.tenant_id AND m.status='active' AND m.starts_at<=? AND m.ends_at>?)",
    )
    .bind(tenantId, at, at)
    .first<{ active: number; starts_at: string; ends_at: string }>();
  return row ? row.active === 1 && row.starts_at <= at && row.ends_at > at : null;
}

/** Free, audited Pro trials reuse the existing pilot ledger; no fake payments or acceptance. */
async function changeCommercialPilot(
  env: PilotEnvironment,
  actor: PilotActor,
  tenantId: string,
  action: PilotAction,
  input: PilotChange,
) {
  const reject = (status: 403 | 404 | 409 | 422 | 503, code: string, message: string): never => {
    throw new ProductionPilotError(status, code, message);
  };
  if (env.ENVIRONMENT !== 'production' || env.APP_ORIGIN !== productionOrigin(env))
    reject(404, 'PRODUCTION_PILOT_UNAVAILABLE', 'Ruta no disponible.');
  if (!actor?.id || actor.role !== 'superadmin')
    reject(403, 'PRODUCTION_PILOT_FORBIDDEN', 'Acceso exclusivo de la plataforma.');
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (
    !tenantId ||
    !['grant', 'renew', 'suspend', 'finish'].includes(action) ||
    reason.length < 10 ||
    reason.length > 300 ||
    (input.days !== undefined &&
      (!Number.isInteger(input.days) || input.days < 1 || input.days > 90))
  )
    reject(422, 'PRODUCTION_PILOT_INVALID', 'Revisa el motivo y la vigencia del piloto.');
  const [identity, authorized, subscription, old] = await Promise.all([
    env.DB.prepare('SELECT purpose FROM production_meta WHERE id=1').first<{ purpose: string }>(),
    env.DB.prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
      .bind(actor.id)
      .first(),
    env.DB.prepare(
      'SELECT s.plan_id,s.active,s.updated_at FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id AND t.active=1 WHERE s.tenant_id=?',
    )
      .bind(tenantId)
      .first<{ plan_id: string; active: number; updated_at: string }>(),
    env.DB.prepare(
      'SELECT starts_at,ends_at,active,updated_at,trial_plan_id FROM production_pilots WHERE tenant_id=?',
    )
      .bind(tenantId)
      .first<ProductionPilotSnapshot & { starts_at: string; trial_plan_id: string | null }>(),
  ]);
  if (identity?.purpose !== 'rutanova-production-v1')
    reject(503, 'PRODUCTION_PILOT_DATABASE_REQUIRED', 'La base de producción no está disponible.');
  if (!authorized) reject(403, 'PRODUCTION_PILOT_FORBIDDEN', 'Acceso exclusivo de la plataforma.');
  if (!subscription) return reject(404, 'PRODUCTION_PILOT_NOT_FOUND', 'Empresa no encontrada.');
  if (
    action === 'grant'
      ? subscription.plan_id !== 'gratis' || !subscription.active || !!old
      : subscription.plan_id !== 'pro' || old?.trial_plan_id !== 'pro'
  )
    reject(
      409,
      'PRODUCTION_PILOT_PLAN_CONFLICT',
      'Sólo se habilitan pruebas nuevas desde Gratis; las suscripciones históricas se conservan.',
    );
  const paidHistory = await env.DB.prepare(
    'SELECT id FROM manual_subscription_periods WHERE tenant_id=? LIMIT 1',
  )
    .bind(tenantId)
    .first();
  if (paidHistory)
    reject(
      409,
      'PRODUCTION_PILOT_PAID_CONFLICT',
      'Revisa la suscripción manual existente antes de conceder una prueba.',
    );
  const owner = await env.DB.prepare(
    "SELECT m.id FROM memberships m JOIN user u ON u.id=m.user_id WHERE m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1 LIMIT 1",
  )
    .bind(tenantId)
    .first();
  if (!owner)
    reject(
      409,
      'PRODUCTION_PILOT_OWNER_UNVERIFIED',
      'El administrador del negocio debe verificar primero su correo.',
    );
  const now = Date.now();
  const renewed = action === 'grant' || action === 'renew';
  const ends = renewed
    ? new Date(
        (action === 'grant' ? now : Math.max(now, Date.parse(old!.ends_at))) +
          (input.days ?? 15) * 86400000,
      ).toISOString()
    : old!.ends_at;
  if (Date.parse(ends) > now + 90 * 86400000)
    reject(422, 'PRODUCTION_PILOT_TOO_LONG', 'La vigencia no puede superar 90 días desde hoy.');
  const at = new Date(
    Math.max(now, Date.parse(old?.updated_at || new Date(now - 1).toISOString()) + 1),
  ).toISOString();
  const active = Number(renewed);
  const guard =
    " AND EXISTS(SELECT 1 FROM production_meta WHERE id=1 AND purpose='rutanova-production-v1')" +
    ' AND EXISTS(SELECT 1 FROM tenants WHERE id=? AND active=1)' +
    " AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1)" +
    ' AND EXISTS(SELECT 1 FROM subscriptions WHERE tenant_id=? AND plan_id=? AND active=? AND updated_at=?)' +
    ' AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods WHERE tenant_id=?)' +
    " AND EXISTS(SELECT 1 FROM memberships m JOIN user u ON u.id=m.user_id WHERE m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1)";
  const guards = [
    tenantId,
    actor.id,
    tenantId,
    subscription.plan_id,
    subscription.active,
    subscription.updated_at,
    tenantId,
    tenantId,
  ];
  const first =
    action === 'grant'
      ? env.DB.prepare(
          "INSERT INTO production_pilots(tenant_id,starts_at,ends_at,active,granted_by,reason,updated_at,trial_plan_id) SELECT ?,?,?,1,?,?,?,'pro' WHERE NOT EXISTS(SELECT 1 FROM production_pilots WHERE tenant_id=?)" +
            guard +
            ' RETURNING tenant_id',
        ).bind(tenantId, at, ends, actor.id, reason, at, tenantId, ...guards)
      : env.DB.prepare(
          "UPDATE production_pilots SET ends_at=?,active=?,reason=?,granted_by=?,updated_at=? WHERE tenant_id=? AND trial_plan_id='pro' AND ends_at=? AND updated_at=? AND active=?" +
            guard +
            ' RETURNING tenant_id',
        ).bind(
          ends,
          active,
          reason,
          actor.id,
          at,
          tenantId,
          old!.ends_at,
          old!.updated_at,
          old!.active,
          ...guards,
        );
  let results;
  try {
    results = await env.DB.batch([
      first,
      env.DB.prepare(
        'UPDATE subscriptions SET plan_id=?,active=?,updated_at=? WHERE tenant_id=? AND changes()=1',
      ).bind(
        action === 'finish' ? 'gratis' : 'pro',
        action === 'finish' ? 1 : active,
        at,
        tenantId,
      ),
      env.DB.prepare(
        'INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?,?,?,? WHERE changes()=1',
      ).bind(
        crypto.randomUUID(),
        tenantId,
        actor.id,
        'production.pro_pilot_' + action,
        tenantId,
        JSON.stringify({
          free: true,
          reason,
          plan: action === 'finish' ? 'gratis' : 'pro',
          endsAt: ends,
          active,
          previous: old
            ? { startsAt: old.starts_at, endsAt: old.ends_at, active: old.active }
            : null,
        }),
      ),
    ]);
  } catch {
    reject(409, 'PRODUCTION_PILOT_CHANGED', 'El piloto cambió. Actualiza antes de reintentar.');
  }
  if (!results![0].results.length)
    reject(409, 'PRODUCTION_PILOT_CHANGED', 'El piloto cambió. Actualiza antes de reintentar.');
  return {
    updated: true,
    free: true,
    paymentsProcessed: false,
    endsAt: ends,
    plan: action === 'finish' ? 'gratis' : 'pro',
  };
}
