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
type PilotAction = 'renew' | 'suspend';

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
