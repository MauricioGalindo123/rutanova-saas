import type { Env } from './types';
import { restrictedStaging, allowedStagingEmail } from './staging-access.ts';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
function deny(request: Request, status: number, challenge = false) {
  return new Response(request.method === 'HEAD' ? null : 'Acceso restringido a RutaNova staging.', {
    status,
    headers: {
      ...privateHeaders,
      ...(challenge
        ? { 'WWW-Authenticate': 'Basic realm="RutaNova staging", charset="UTF-8"' }
        : {}),
    },
  });
}
async function sameValue(a: string, b: string) {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ]);
  const x = new Uint8Array(left);
  const y = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < x.length; index++) difference |= x[index] ^ y[index];
  return difference === 0;
}
export async function stagingGate(request: Request, env: Env): Promise<Response | null> {
  const restricted = restrictedStaging(env);
  const enabled = env.STAGING_HTTP_GATE === 'true';
  if (!enabled) {
    return restricted && env.ENVIRONMENT === 'production' ? deny(request, 503) : null;
  }
  const email = allowedStagingEmail(env);
  const password = env.STAGING_HTTP_PASSWORD || '';
  if (!restricted || !email || password.length < 32) return deny(request, 503);
  const url = new URL(request.url);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(env.ENVIRONMENT === 'development' && local))
    return deny(request, 403);
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Basic ') || header.length > 2048) return deny(request, 401, true);
  let username = '',
    supplied = '';
  try {
    const decoded = atob(header.slice(6));
    const separator = decoded.indexOf(':');
    if (separator < 1) return deny(request, 401, true);
    username = decoded.slice(0, separator).trim().toLowerCase();
    supplied = decoded.slice(separator + 1);
  } catch {
    return deny(request, 401, true);
  }
  const [userValid, passwordValid] = await Promise.all([
    sameValue(username, email),
    sameValue(supplied, password),
  ]);
  return userValid && passwordValid ? null : deny(request, 401, true);
}
export function privateStagingResponse(response: Response, env: Env, request?: Request): Response {
  if (env.STAGING_HTTP_GATE !== 'true') return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(privateHeaders)) headers.set(name, value);
  // Called only after the full staging gate. Location permission stays limited to form documents.
  if (
    request &&
    response.status === 200 &&
    /^text\/html(?:;|$)/i.test(headers.get('Content-Type') || '') &&
    /^\/form\/[a-z0-9-]+\/?$/.test(new URL(request.url).pathname)
  )
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()');
  const vary = headers.get('Vary');
  headers.set('Vary', vary ? vary + ', Authorization' : 'Authorization');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
