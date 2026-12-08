import { fail, hash, rateLimit, audit } from './lib';
import { effectiveManualSubscription } from './manual-subscriptions';
import { commercialPilotEffective } from './production-pilots.ts';
import { commercialMode } from './production-policy.ts';
import type { AppContext } from './lib';
import type { Env } from './types';
import { verifyTurnstile } from './turnstile';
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
  const challenge = await verifyTurnstile(c.env, turnstileToken, {
    expectedHostname: new URL(c.env.APP_ORIGIN || c.req.url).hostname,
    idempotencyKey: ticket.nonce,
    remoteIp: c.req.header('cf-connecting-ip'),
  });
  if (challenge) fail(challenge.status, challenge.message, challenge.code);
  return ticket.nonce;
}
export async function protectPublicQuota(c: AppContext, tenantId: string) {
  const commercial = commercialMode(c.env);
  const subscriptionPlans = commercial ? 'commercial_subscription_plans' : 'subscriptions';
  const subscription = await c.env.DB.prepare(
    `SELECT plan_id AS id,active FROM ${subscriptionPlans} WHERE tenant_id=?`,
  )
    .bind(tenantId)
    .first<{ id: string; active: number }>();
  if (!subscription) fail(404, 'El formulario no está disponible.');
  if (
    !subscription.active ||
    (!(commercial && subscription.id === 'gratis') &&
      (await effectiveManualSubscription(c.env.DB, tenantId)) === false) ||
    (commercial && (await commercialPilotEffective(c.env.DB, tenantId)) === false)
  )
    fail(
      402,
      'El negocio debe renovar o reactivar su suscripción para recibir nuevas solicitudes.',
      'SUBSCRIPTION_INACTIVE',
    );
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
