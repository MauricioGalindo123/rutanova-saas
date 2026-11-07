import type { AppContext } from './lib.ts';
import { hash, rateLimit } from './lib.ts';

export type AuthMailAction = 'register' | 'collaborator' | 'verification' | 'reset';
const globalIdentity = 'all-clients';
const normalizedEmail = (email: string) => email.trim().toLowerCase();

/** Reserves attempts, not delivery receipts. Failed deliveries are deliberately not refunded. */
export async function reserveAuthMail(c: AppContext, action: AuthMailAction, email: string) {
  if (action === 'verification' || action === 'reset') {
    await rateLimit(
      c,
      `auth-mail:recipient:${action}:${await hash(normalizedEmail(email))}`,
      3,
      3600,
      globalIdentity,
    );
  }
  const daily =
    c.env.ENVIRONMENT === 'development' ? 1000 : c.env.STAGING_RESTRICTED === 'true' ? 20 : 80;
  await rateLimit(c, 'auth-mail:global', daily, 86400, globalIdentity);
}

/** Account budget complements, rather than replaces, the enclosing per-IP login limiter. */
export async function limitSignInAccount(c: AppContext, email: string) {
  await rateLimit(
    c,
    `auth-signin:account:${await hash(normalizedEmail(email))}`,
    10,
    900,
    globalIdentity,
  );
}

/** Same shape for an accepted new registration and an already registered destination. */
export function registrationReply(email: string) {
  return { requiresVerification: true, email };
}

/** Does not normalize 429/5xx: callers must retain operational errors and retry budgets. */
export function normalizeSignInFailure(response: Response): Response {
  if (![401, 403].includes(response.status)) return response;
  const headers = new Headers();
  for (const [name, value] of response.headers) {
    if (
      /^(?:content-security-policy(?:-report-only)?|strict-transport-security|x-content-type-options|x-frame-options|permissions-policy|referrer-policy|cross-origin-(?:opener|embedder|resource)-policy|origin-agent-cluster|x-robots-tag|x-dns-prefetch-control|x-download-options|x-permitted-cross-domain-policies|x-xss-protection|access-control-[a-z-]+|vary|x-request-id|retry-after|pragma|expires)$/i.test(
        name,
      )
    )
      headers.set(name, value);
  }
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  // In particular, no Set-Cookie, Location, WWW-Authenticate, or provider-specific error headers.
  return new Response(
    JSON.stringify({ error: 'No pudimos iniciar sesión con esos datos.', code: 'LOGIN_FAILED' }),
    { status: 401, headers },
  );
}

/** Force session revocation on successful password changes, independent of client preferences. */
export async function passwordChangeBody(request: Request): Promise<Request> {
  let data: unknown;
  try {
    data = await request.clone().json();
  } catch {
    throw Error('AUTH_JSON_INVALID');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('AUTH_JSON_INVALID');
  const headers = new Headers(request.headers);
  headers.delete('Content-Length');
  headers.set('Content-Type', 'application/json');
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify({ ...data, revokeOtherSessions: true }),
    redirect: request.redirect,
    signal: request.signal,
  });
}
export const securePasswordChange = passwordChangeBody;
