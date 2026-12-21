import type { Env } from './types.ts';
import { legalEffectiveAt } from './legal-documents.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';
import { trackingProductionReady } from './tracking-production.ts';
import { manualOnboardingGrant } from './manual-onboarding.ts';
import { COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN } from '../shared/production-domains.ts';

export const PRODUCTION_ORIGIN = 'https://rutanova-app.rutanova-saas.workers.dev';
export const PLANNED_PRODUCTION_ORIGIN = LEGACY_APP_ORIGIN;
export function productionOrigin(env: Pick<Env, 'APP_ORIGIN'>) {
  return env.APP_ORIGIN === COMMERCIAL_APP_ORIGIN || env.APP_ORIGIN === PLANNED_PRODUCTION_ORIGIN
    ? env.APP_ORIGIN
    : PRODUCTION_ORIGIN;
}
export const production = (env: Pick<Env, 'PRODUCTION_RELEASE_MODE'>) =>
  env.PRODUCTION_RELEASE_MODE !== undefined;
export const commercialMode = (env: Pick<Env, 'PRODUCTION_RELEASE_MODE'>) =>
  env.PRODUCTION_RELEASE_MODE === 'commercial';
export const publicRegistrationEnabled = (
  env: Pick<Env, 'PRODUCTION_RELEASE_MODE' | 'PRODUCTION_PUBLIC_REGISTRATION'>,
) => commercialMode(env) && env.PRODUCTION_PUBLIC_REGISTRATION === 'true';
export function productionRegistrationAdmitted(env: Env, email: unknown) {
  return (
    typeof email === 'string' &&
    (publicRegistrationEnabled(env) || betaEmails(env).includes(email.trim().toLowerCase()))
  );
}
export async function productionRegistrationEmailAdmitted(env: Env, email: unknown) {
  if (productionRegistrationAdmitted(env, email)) return true;
  return commercialMode(env) && !!(await manualOnboardingGrant(env.DB, email));
}
export function betaEmails(env: Pick<Env, 'PRODUCTION_BETA_EMAILS'>): string[] {
  try {
    const rows: unknown = JSON.parse(env.PRODUCTION_BETA_EMAILS || '[]');
    if (!Array.isArray(rows) || rows.length > 100) return [];
    if (
      !rows.every(
        (x) =>
          typeof x === 'string' &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) &&
          x === x.trim().toLowerCase(),
      )
    )
      return [];
    return [...new Set(rows)];
  } catch {
    return [];
  }
}
export function pilotDays(env: Pick<Env, 'PRODUCTION_PILOT_DAYS'>) {
  const days = Number(env.PRODUCTION_PILOT_DAYS || '14');
  if (!Number.isInteger(days) || days < 1 || days > 90)
    throw Error('PRODUCTION_PILOT_CONFIGURATION');
  return days;
}
export function productionReady(env: Env) {
  if (
    !production(env) ||
    !['verification', 'beta', 'commercial'].includes(env.PRODUCTION_RELEASE_MODE || '')
  )
    return false;
  try {
    const provider = env.EMAIL_PROVIDER || 'resend';
    const expectedUrl =
      provider === 'brevo'
        ? 'https://api.brevo.com/v3/smtp/email'
        : 'https://api.resend.com/emails';
    const from = (env.EMAIL_FROM || '').trim();
    return (
      env.ENVIRONMENT === 'production' &&
      env.APP_ORIGIN === productionOrigin(env) &&
      env.BETTER_AUTH_URL === productionOrigin(env) &&
      !env.STAGING_RESTRICTED &&
      !env.STAGING_HTTP_GATE &&
      !env.STAGING_FILES_MODE &&
      !env.FILES &&
      env.PRODUCTION_LOGO_STORAGE === 'd1' &&
      env.PRODUCTION_LEGAL_APPROVED === 'true' &&
      env.PRODUCTION_LEGAL_VERSION === APPROVED_LEGAL_VERSION &&
      !!legalEffectiveAt(env) &&
      !!env.LEGAL_OPERATOR_NAME?.trim() &&
      !!env.LEGAL_OPERATOR_ADDRESS?.trim() &&
      env.LEGAL_CONTACT_EMAIL === 'rutanovasaas@gmail.com' &&
      env.PRODUCTION_EMAIL_APPROVED === 'true' &&
      ['resend', 'brevo'].includes(provider) &&
      env.EMAIL_API_URL === expectedUrl &&
      !!env.EMAIL_API_TOKEN &&
      /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from) &&
      !/@resend\.dev$/i.test(from) &&
      (provider !== 'resend' ||
        !/@(?:gmail\.com|googlemail\.com|outlook\.com|hotmail\.com|live\.com|yahoo\.[a-z.]+|icloud\.com|aol\.com)$/i.test(
          from,
        )) &&
      !!env.TURNSTILE_SITE_KEY &&
      !!env.TURNSTILE_SECRET_KEY &&
      (env.BETTER_AUTH_SECRET || '').length >= 32 &&
      betaEmails(env).length > 0 &&
      (env.PRODUCTION_PUBLIC_REGISTRATION === undefined ||
        ['false', 'true'].includes(env.PRODUCTION_PUBLIC_REGISTRATION)) &&
      (env.PRODUCTION_PUBLIC_REGISTRATION !== 'true' || commercialMode(env)) &&
      pilotDays(env) > 0 &&
      (env.PAID_SUBSCRIPTIONS_ENABLED === 'false' ||
        (commercialMode(env) && env.PAID_SUBSCRIPTIONS_ENABLED === 'true')) &&
      env.TRACKING_DIRECT_MODE !== 'live' &&
      trackingProductionReady(env) &&
      env.RETENTION_MODE === 'dry-run' &&
      env.REMINDERS_JOB_ENABLED !== 'true'
    );
  } catch {
    return false;
  }
}
export async function productionDatabaseReady(env: Env) {
  try {
    const row = await env.DB.prepare('SELECT purpose FROM production_meta WHERE id=1').first<{
      purpose: string;
    }>();
    return row?.purpose === 'rutanova-production-v1';
  } catch {
    return false;
  }
}
export async function productionPilot(env: Env, tenantId: string, at = new Date().toISOString()) {
  if (!production(env)) return null;
  return env.DB.prepare(
    'SELECT starts_at,ends_at,active,trial_plan_id FROM production_pilots WHERE tenant_id=?',
  )
    .bind(tenantId)
    .first<{ starts_at: string; ends_at: string; active: number; trial_plan_id: 'pro' | null }>()
    .then((row) =>
      row
        ? { ...row, effective: row.active === 1 && row.starts_at <= at && row.ends_at > at }
        : null,
    );
}
export async function productionEmailAdmitted(env: Env, email: string) {
  if (!production(env)) return true;
  if (publicRegistrationEnabled(env)) return true;
  const normalized = email.trim().toLowerCase();
  if (betaEmails(env).includes(normalized)) return true;
  if (env.PRODUCTION_RELEASE_MODE === 'verification') return false;
  if (commercialMode(env))
    return Boolean(
      await env.DB.prepare(
        'SELECT m.id FROM user u JOIN memberships m ON m.user_id=u.id JOIN tenants t ON t.id=m.tenant_id WHERE u.email=? AND m.active=1 AND t.active=1 LIMIT 1',
      )
        .bind(normalized)
        .first(),
    );
  return Boolean(
    await env.DB.prepare(
      'SELECT m.id FROM user u JOIN memberships m ON m.user_id=u.id JOIN production_pilots p ON p.tenant_id=m.tenant_id WHERE u.email=? AND m.active=1 AND p.active=1 AND p.starts_at<=? AND p.ends_at>? LIMIT 1',
    )
      .bind(normalized, new Date().toISOString(), new Date().toISOString())
      .first(),
  );
}
export function pilotProvisioning(env: Env, tenantId: string, actorId: string) {
  if (!production(env) || commercialMode(env)) return [];
  const starts = new Date().toISOString(),
    ends = new Date(Date.now() + pilotDays(env) * 86400000).toISOString();
  return [
    env.DB.prepare(
      'INSERT INTO production_pilots(tenant_id,starts_at,ends_at,granted_by,reason) VALUES (?,?,?,?,?)',
    ).bind(
      tenantId,
      starts,
      ends,
      actorId,
      'Piloto gratuito admitido por la lista autorizada del operador',
    ),
    env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'production.pilot_granted',?,?)",
    ).bind(
      crypto.randomUUID(),
      tenantId,
      actorId,
      tenantId,
      JSON.stringify({ free: true, startsAt: starts, endsAt: ends, plan: 'empresa' }),
    ),
  ];
}
