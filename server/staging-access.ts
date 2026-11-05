import type { Env } from './types';

type StagingEnvironment = Pick<Env, 'STAGING_RESTRICTED' | 'STAGING_ALLOWED_EMAIL'>;
export const restrictedStaging = (env: StagingEnvironment) => env.STAGING_RESTRICTED === 'true';
export function allowedStagingEmail(env: StagingEnvironment): string | null {
  const email = env.STAGING_ALLOWED_EMAIL?.trim().toLowerCase() || '';
  return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : null;
}
export function stagingEmailAllowed(env: StagingEnvironment, email: unknown): boolean {
  if (!restrictedStaging(env)) return true;
  const allowed = allowedStagingEmail(env);
  return Boolean(allowed && typeof email === 'string' && email.trim().toLowerCase() === allowed);
}
// This is only a rejection filter. Better Auth still verifies the JWT signature and expiry.
export function stagingVerificationAllowed(env: StagingEnvironment, token: unknown): boolean {
  if (!restrictedStaging(env)) return true;
  if (typeof token !== 'string' || token.length > 8192) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')));
    return (
      payload &&
      typeof payload === 'object' &&
      stagingEmailAllowed(env, payload.email) &&
      (payload.updateTo === undefined || stagingEmailAllowed(env, payload.updateTo))
    );
  } catch {
    return false;
  }
}
