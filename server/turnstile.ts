import type { Env } from './types';

type TurnstileEnvironment = Pick<
  Env,
  'ENVIRONMENT' | 'TURNSTILE_SITE_KEY' | 'TURNSTILE_SECRET_KEY'
>;
interface VerificationContext {
  expectedHostname: string;
  idempotencyKey: string;
  remoteIp?: string;
  expectedAction?: 'shipment' | 'registration';
}
interface ChallengeFailure {
  status: 422 | 503;
  code: string;
  message: string;
}

// Only explicitly local development may omit Turnstile. Production always fails closed.
export async function verifyTurnstile(
  env: TurnstileEnvironment,
  token: string | undefined,
  context: VerificationContext,
  request: typeof fetch = fetch,
): Promise<ChallengeFailure | null> {
  if (env.ENVIRONMENT === 'development' && !env.TURNSTILE_SITE_KEY && !env.TURNSTILE_SECRET_KEY)
    return null;
  if (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY)
    return {
      status: 503,
      code: 'CHALLENGE_NOT_CONFIGURED',
      message: 'La protección del formulario requiere completar su configuración.',
    };
  if (!token?.trim())
    return {
      status: 422,
      code: 'CHALLENGE_REQUIRED',
      message: 'Completa la comprobación de seguridad.',
    };
  const invalid: ChallengeFailure = {
    status: 422,
    code: 'CHALLENGE_INVALID',
    message: 'La comprobación de seguridad venció o no es válida.',
  };
  if (token.length > 2048) return invalid;
  const payload = new URLSearchParams({
    secret: env.TURNSTILE_SECRET_KEY,
    response: token,
    idempotency_key: context.idempotencyKey,
  });
  if (context.remoteIp) payload.set('remoteip', context.remoteIp);
  let result: unknown;
  try {
    const response = await request('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: payload,
      // Workers supports manual/follow; non-2xx responses below fail closed.
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('challenge');
    result = await response.json();
  } catch {
    // Never log the provider response, secret, submitted token or client IP.
    return {
      status: 503,
      code: 'CHALLENGE_UNAVAILABLE',
      message: 'No se pudo comprobar la protección. Inténtalo nuevamente.',
    };
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) return invalid;
  const challenge = result as Record<string, unknown>;
  if (
    challenge.success !== true ||
    challenge.hostname !== context.expectedHostname ||
    challenge.action !== (context.expectedAction || 'shipment')
  )
    return invalid;
  return null;
}
