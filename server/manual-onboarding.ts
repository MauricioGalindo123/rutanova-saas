import { z } from 'zod';
import type { Env } from './types.ts';
import { productionOrigin } from './production-policy.ts';

const emailSchema = z
  .email()
  .max(254)
  .transform((email) => email.trim().toLowerCase());
export const onboardingSchema = z
  .object({
    email: z.string().trim().pipe(emailSchema),
    days: z.number().int().min(1).max(30).default(7),
    reason: z.string().trim().min(10).max(300),
  })
  .strict();
export const onboardingRevocationSchema = z
  .object({
    version: z.number().int().min(1),
    reason: z.string().trim().min(10).max(300),
  })
  .strict();
type Environment = Pick<Env, 'DB' | 'ENVIRONMENT' | 'APP_ORIGIN' | 'PRODUCTION_RELEASE_MODE'>;
type Actor = { id: string; role: string };
export interface OnboardingGrant {
  id: string;
  version: number;
}
export class OnboardingError extends Error {
  status: 403 | 404 | 409 | 422 | 503;
  code: string;
  constructor(status: 403 | 404 | 409 | 422 | 503, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
/** Used only for closed commercial registration; no public email lookup endpoint exists. */
export async function manualOnboardingGrant(
  db: D1Database,
  email: unknown,
): Promise<OnboardingGrant | null> {
  const parsed = typeof email === 'string' ? emailSchema.safeParse(email.trim()) : null;
  if (!parsed?.success) return null;
  return db
    .prepare(
      "SELECT id,version FROM production_onboarding WHERE email=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') LIMIT 1",
    )
    .bind(parsed.data)
    .first<OnboardingGrant>();
}
async function operator(env: Environment, actor: Actor) {
  if (
    env.ENVIRONMENT !== 'production' ||
    env.PRODUCTION_RELEASE_MODE !== 'commercial' ||
    env.APP_ORIGIN !== productionOrigin(env)
  )
    throw new OnboardingError(404, 'ONBOARDING_UNAVAILABLE', 'Ruta no disponible.');
  if (!actor?.id || actor.role !== 'superadmin')
    throw new OnboardingError(403, 'ONBOARDING_FORBIDDEN', 'Acceso exclusivo de la plataforma.');
  const [identity, admin] = await Promise.all([
    env.DB.prepare('SELECT purpose FROM production_meta WHERE id=1').first<{ purpose: string }>(),
    env.DB.prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
      .bind(actor.id)
      .first(),
  ]);
  if (identity?.purpose !== 'rutanova-production-v1')
    throw new OnboardingError(
      503,
      'ONBOARDING_DATABASE_REQUIRED',
      'La base de producción no está disponible.',
    );
  if (!admin)
    throw new OnboardingError(403, 'ONBOARDING_FORBIDDEN', 'Acceso exclusivo de la plataforma.');
}
const authorizedSql =
  " AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1) AND EXISTS(SELECT 1 FROM production_meta WHERE id=1 AND purpose='rutanova-production-v1')";
function audit(db: D1Database, actor: Actor, id: string, action: string, metadata: object) {
  return db
    .prepare(
      'INSERT INTO audit_events(id,actor_id,action,resource_id,metadata) SELECT ?,?,?,?,? WHERE changes()=1',
    )
    .bind(crypto.randomUUID(), actor.id, action, id, JSON.stringify(metadata));
}
export async function listOnboarding(env: Environment, actor: Actor) {
  await operator(env, actor);
  const rows = await env.DB.prepare(
    'SELECT id,email,expires_at AS expiresAt,revoked_at AS revokedAt,version,created_at AS createdAt FROM production_onboarding ORDER BY created_at DESC,id DESC LIMIT 100',
  ).all();
  return { authorizations: rows.results, registrationPath: '/registro' };
}
export async function authorizeOnboarding(env: Environment, actor: Actor, input: unknown) {
  await operator(env, actor);
  const parsed = onboardingSchema.safeParse(input);
  if (!parsed.success)
    throw new OnboardingError(
      422,
      'ONBOARDING_INVALID',
      'Revisa el correo, la vigencia y el motivo.',
    );
  const data = parsed.data;
  if (
    await env.DB.prepare('SELECT id FROM user WHERE email=? COLLATE NOCASE')
      .bind(data.email)
      .first()
  )
    throw new OnboardingError(
      409,
      'ONBOARDING_EXISTING_ACCOUNT',
      'El correo ya tiene una cuenta. Gestiona su negocio existente.',
    );
  const id = crypto.randomUUID(),
    at = new Date().toISOString();
  const expiresAt = new Date(Date.parse(at) + data.days * 86400000).toISOString();
  let results;
  try {
    results = await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO production_onboarding(id,email,created_by,expires_at,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM user WHERE email=? COLLATE NOCASE)' +
          authorizedSql +
          ' RETURNING id',
      ).bind(id, data.email, actor.id, expiresAt, at, at, data.email, actor.id),
      audit(env.DB, actor, id, 'production.onboarding_authorized', {
        expiresAt,
        reason: data.reason,
      }),
    ]);
  } catch {
    throw new OnboardingError(
      409,
      'ONBOARDING_CHANGED',
      'Ya existe una autorización sin revocar para ese correo. Actualiza la lista antes de reintentar.',
    );
  }
  if (!results[0].results.length)
    throw new OnboardingError(
      409,
      'ONBOARDING_CHANGED',
      'La autorización cambió. Actualiza la lista antes de reintentar.',
    );
  return {
    id,
    version: 1,
    expiresAt,
    registrationPath: '/registro',
    emailSent: false,
    accountCreated: false,
  };
}
export async function revokeOnboarding(env: Environment, actor: Actor, id: string, input: unknown) {
  await operator(env, actor);
  const parsed = onboardingRevocationSchema.safeParse(input);
  if (!parsed.success || !id || id.length > 100)
    throw new OnboardingError(422, 'ONBOARDING_INVALID', 'Revisa la autorización y el motivo.');
  const at = new Date().toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(
      'UPDATE production_onboarding SET revoked_at=?,updated_at=?,version=version+1 WHERE id=? AND version=? AND revoked_at IS NULL' +
        authorizedSql +
        ' RETURNING id',
    ).bind(at, at, id, parsed.data.version, actor.id),
    audit(env.DB, actor, id, 'production.onboarding_revoked', { reason: parsed.data.reason }),
  ]);
  if (!results[0].results.length)
    throw new OnboardingError(
      409,
      'ONBOARDING_CHANGED',
      'La autorización cambió. Actualiza la lista antes de reintentar.',
    );
  return { revoked: true, existingAccountsChanged: false };
}
