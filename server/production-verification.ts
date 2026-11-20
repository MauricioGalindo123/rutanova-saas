import { betaEmails } from './production-policy.ts';
import type { Env } from './types.ts';

export const verificationMode = (env: Pick<Env, 'PRODUCTION_RELEASE_MODE'>) =>
  env.PRODUCTION_RELEASE_MODE === 'verification';

const pages = new Set([
  '/login',
  '/registro',
  '/recuperar',
  '/restablecer',
  '/verificar-correo',
  '/comprobacion',
  '/legal/privacidad',
  '/legal/terminos',
  '/legal/tratamiento',
  '/favicon.svg',
]);
const readApis = new Set([
  '/api/health',
  '/api/production/status',
  '/api/legal/config',
  '/api/legal/documents',
  '/api/me',
]);
const writeApis = new Set([
  '/api/register',
  '/api/auth/sign-in/email',
  '/api/auth/send-verification-email',
  '/api/auth/request-password-reset',
  '/api/auth/reset-password',
  '/api/auth/sign-out',
]);

// This allowlist is enforced both at the Worker entry and inside the application.
export function verificationRequestAllowed(request: Request) {
  const path = new URL(request.url).pathname;
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (pages.has(path) || /^\/assets\/[^/][^\\]*$/.test(path)) return true;
    if (readApis.has(path)) return true;
    // Callbacks consume tokens: HEAD must never trigger them.
    return (
      request.method === 'GET' &&
      (path === '/api/auth/verify-email' || /^\/api\/auth\/reset-password\/[^/]+$/.test(path))
    );
  }
  return request.method === 'POST' && writeApis.has(path);
}

export function verificationEmailAllowed(env: Pick<Env, 'PRODUCTION_BETA_EMAILS'>, email: unknown) {
  return typeof email === 'string' && betaEmails(env).includes(email.trim().toLowerCase());
}

// Rejection filter only. Better Auth must still verify the signature, expiry and purpose.
export function verificationTokenAllowed(env: Pick<Env, 'PRODUCTION_BETA_EMAILS'>, token: unknown) {
  if (typeof token !== 'string' || token.length > 8192) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')));
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      verificationEmailAllowed(env, payload.email) &&
      (payload.updateTo === undefined || verificationEmailAllowed(env, payload.updateTo))
    );
  } catch {
    return false;
  }
}
