import { fail, hash, rateLimit, audit } from './lib';
import type { AppContext } from './lib';
import type { Env } from './types';
interface Ticket {
  tenant: string;
  client: string;
  nonce: string;
  issued: number;
  expires: number;
}
const encoder = new TextEncoder();
const encode = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const decode = (value: string) =>
  Uint8Array.from(
    atob(
      value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4),
    ),
    (c) => c.charCodeAt(0),
  );
async function signingKey(env: Env) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(env.BETTER_AUTH_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
async function clientHash(c: AppContext) {
  return hash(c.env.BETTER_AUTH_SECRET + ':form:' + (c.req.header('cf-connecting-ip') || 'local'));
}
export async function submissionProtection(c: AppContext, tenantId: string) {
  if (
    c.env.ENVIRONMENT === 'production' &&
    (!c.env.TURNSTILE_SITE_KEY || !c.env.TURNSTILE_SECRET_KEY)
  )
    fail(
      503,
      'Configura la protección del formulario antes de activarlo públicamente.',
      'CHALLENGE_NOT_CONFIGURED',
    );
  const issued = Date.now();
  const ticket: Ticket = {
    tenant: tenantId,
    client: await clientHash(c),
    nonce: crypto.randomUUID(),
    issued,
    expires: issued + 30 * 60 * 1000,
  };
  const body = encode(encoder.encode(JSON.stringify(ticket)));
  const signature = encode(
    new Uint8Array(await crypto.subtle.sign('HMAC', await signingKey(c.env), encoder.encode(body))),
  );
  return {
    formToken: body + '.' + signature,
    expiresAt: new Date(ticket.expires).toISOString(),
    minimumSubmitAt: new Date(issued + 1000).toISOString(),
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null,
  };
}
export async function verifySubmission(
  c: AppContext,
  tenantId: string,
  token: string,
  turnstileToken?: string,
) {
  let ticket: Ticket;
  try {
    const parts = token.split('.');
    if (parts.length !== 2 || token.length > 2000) throw new Error('ticket');
    const valid = await crypto.subtle.verify(
      'HMAC',
      await signingKey(c.env),
      decode(parts[1]),
      encoder.encode(parts[0]),
    );
    if (!valid) throw new Error('signature');
    ticket = JSON.parse(new TextDecoder().decode(decode(parts[0]))) as Ticket;
    if (
      ticket.tenant !== tenantId ||
      ticket.client !== (await clientHash(c)) ||
      !/^[a-f0-9-]{36}$/.test(ticket.nonce) ||
      !Number.isFinite(ticket.issued) ||
      !Number.isFinite(ticket.expires) ||
      ticket.expires <= Date.now() ||
      ticket.issued > Date.now() ||
      ticket.expires - ticket.issued !== 30 * 60 * 1000
    )
      throw new Error('expired');
  } catch {
    fail(
      422,
      'Renueva la protección del formulario e inténtalo de nuevo. Tus datos se conservan.',
      'FORM_TOKEN_INVALID',
    );
  }
  if (Date.now() - ticket.issued < 1000)
    fail(422, 'Espera un instante antes de registrar el envío.', 'FORM_TOO_FAST');
  if (c.env.TURNSTILE_SITE_KEY || c.env.TURNSTILE_SECRET_KEY) {
    if (!c.env.TURNSTILE_SITE_KEY || !c.env.TURNSTILE_SECRET_KEY)
      fail(
        503,
        'La protección del formulario requiere completar su configuración.',
        'CHALLENGE_NOT_CONFIGURED',
      );
    if (!turnstileToken) fail(422, 'Completa la comprobación de seguridad.', 'CHALLENGE_REQUIRED');
    const payload = new URLSearchParams({
      secret: c.env.TURNSTILE_SECRET_KEY,
      response: turnstileToken,
      idempotency_key: ticket.nonce,
    });
    const client = c.req.header('cf-connecting-ip');
    if (client) payload.set('remoteip', client);
    let result: { success?: boolean; hostname?: string; action?: string };
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: payload,
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('challenge');
      result = await response.json();
    } catch {
      fail(
        503,
        'No se pudo comprobar la protección. Inténtalo nuevamente.',
        'CHALLENGE_UNAVAILABLE',
      );
    }
    const expectedHostname = new URL(c.env.APP_ORIGIN || c.req.url).hostname;
    if (!result.success || result.hostname !== expectedHostname || result.action !== 'shipment')
      fail(422, 'La comprobación de seguridad venció o no es válida.', 'CHALLENGE_INVALID');
  }
  return ticket.nonce;
}
export async function protectPublicQuota(c: AppContext, tenantId: string) {
  const subscription = await c.env.DB.prepare(
    'SELECT p.id,p.monthly_limit AS monthlyLimit FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.tenant_id=?',
  )
    .bind(tenantId)
    .first<{ id: string; monthlyLimit: number }>();
  if (!subscription) fail(404, 'El formulario no está disponible.');
  const minute = subscription.id === 'gratis' ? 3 : subscription.id === 'pro' ? 6 : 15;
  const hour = subscription.id === 'gratis' ? 6 : subscription.id === 'pro' ? 20 : 60;
  try {
    await rateLimit(c, `public-burst:${tenantId}`, minute, 60);
    await rateLimit(c, `public-hour:${tenantId}`, hour, 3600);
  } catch (error) {
    await audit(c, 'public.submission_limited', tenantId, { plan: subscription.id }).catch(
      () => {},
    );
    throw error;
  }
}
