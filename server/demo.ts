import { z } from 'zod';
import { availability, calendarDateSchema } from '../shared/fulfillment.ts';
import { DEMO_SLUG, DEMO_ZONE, DEMO_PROFILES, demoFulfillment } from '../shared/demo.ts';
import { verifyTurnstile } from './turnstile.ts';
export interface DemoEnvironment {
  DEMO_DB: D1Database;
  ASSETS?: Fetcher;
  ENVIRONMENT?: 'development' | 'production';
  DEMO_ORIGIN?: string;
  DEMO_SESSION_SECRET?: string;
  DEMO_ENABLED?: 'true' | 'false';
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}
interface Options {
  now?: () => number;
  verifyFetch?: typeof fetch;
}
interface Invite {
  id: string;
  expires_at: number;
  used: number;
  session_hash: string;
}
interface Ticket {
  invite: string;
  client: string;
  nonce: string;
  issued: number;
  expires: number;
}
interface ShipmentRow {
  id: string;
  reference: string;
  request_hash: string;
  profile_id: string;
  scheduled_date: string;
  created_at: number;
}
const encoder = new TextEncoder();
const secureHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
class DemoError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function deny(): never {
  throw new DemoError(
    401,
    'DEMO_INVITATION_REQUIRED',
    'La invitación no está disponible. Solicita una nueva al operador.',
  );
}
function failure(status: number, code: string, message: string): never {
  throw new DemoError(status, code, message);
}
const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
export async function demoDigest(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('');
}
const encode = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const decode = (s: string) =>
  Uint8Array.from(
    atob(s.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (s.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
async function signKey(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
async function keyed(secret: string, value: string) {
  return encode(
    new Uint8Array(await crypto.subtle.sign('HMAC', await signKey(secret), encoder.encode(value))),
  );
}
async function sessionDigest(secret: string, token: string) {
  return demoDigest(await keyed(secret, 'session:' + token));
}
export async function prepareDemoInvitation(options: { now?: number; ttlHours?: number } = {}) {
  const now = options.now ?? Date.now(),
    hours = options.ttlHours ?? 24;
  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !Number.isFinite(hours) ||
    hours * 3600000 < 1000 ||
    hours > 24
  )
    throw Error('DEMO_INVITATION_SETTINGS_INVALID');
  const token = random();
  return {
    token,
    hash: await demoDigest(token),
    tenantId: DEMO_SLUG,
    createdAt: now,
    expiresAt: now + Math.floor(hours * 3600000),
    maxSubmissions: 5 as const,
  };
}
function configuration(request: Request, env: DemoEnvironment) {
  const url = new URL(request.url),
    local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    env.DEMO_ENABLED !== 'true' ||
    !['development', 'production'].includes(env.ENVIRONMENT || '') ||
    !env.DEMO_SESSION_SECRET ||
    env.DEMO_SESSION_SECRET.trim().length < 32 ||
    !env.DEMO_DB ||
    !env.DEMO_ORIGIN
  )
    failure(503, 'DEMO_NOT_CONFIGURED', 'La demostración todavía no está habilitada.');
  const origin = new URL(env.DEMO_ORIGIN);
  if (
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== '/' ||
    origin.origin !== url.origin ||
    (env.ENVIRONMENT === 'production' && (url.protocol !== 'https:' || local)) ||
    (env.ENVIRONMENT === 'development' && (!local || !['http:', 'https:'].includes(url.protocol)))
  )
    failure(503, 'DEMO_NOT_CONFIGURED', 'La demostración todavía no está habilitada.');
  const keys = Object.keys(env);
  if (
    keys.some(
      (k) =>
        ['DB', 'FILES', 'BETTER_AUTH_SECRET', 'EMAIL_API_TOKEN', 'TRACKING_PERU_API_KEY'].includes(
          k,
        ) || k.startsWith('STAGING_'),
    )
  )
    failure(503, 'DEMO_BINDINGS_REJECTED', 'La configuración de demostración requiere revisión.');
  if (env.ENVIRONMENT === 'production' && (!env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY))
    failure(
      503,
      'CHALLENGE_NOT_CONFIGURED',
      'La protección del formulario requiere configuración.',
    );
  if (Boolean(env.TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET_KEY))
    failure(
      503,
      'CHALLENGE_NOT_CONFIGURED',
      'La protección del formulario requiere configuración.',
    );
  return {
    origin: origin.origin,
    cookie: env.ENVIRONMENT === 'production' ? '__Host-rutanova-demo' : 'rutanova_demo_local',
    secret: env.DEMO_SESSION_SECRET,
  };
}
async function ensureDatabase(env: DemoEnvironment) {
  const row = await env.DEMO_DB.prepare('SELECT purpose FROM demo_meta WHERE id=1').first<{
    purpose: string;
  }>();
  if (row?.purpose !== 'rutanova-invitation-demo-v1')
    failure(503, 'DEMO_DATABASE_REJECTED', 'La demostración todavía no está habilitada.');
}
async function client(request: Request, secret: string) {
  return keyed(secret, 'client:' + (request.headers.get('CF-Connecting-IP') || 'local'));
}
async function limit(
  env: DemoEnvironment,
  secret: string,
  name: string,
  max: number,
  window: number,
  now: number,
) {
  const bucket = Math.floor(now / window),
    id = await keyed(secret, 'rate:' + name + ':' + bucket),
    expires = (bucket + 1) * window;
  const row = await env.DEMO_DB.prepare(
    'INSERT INTO demo_limits(id,count,expires_at) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET count=count+1 WHERE count<? RETURNING count',
  )
    .bind(id, expires, max)
    .first();
  if (!row)
    failure(
      429,
      'DEMO_RATE_LIMIT',
      'Se alcanzó el límite temporal de la demostración. Inténtalo más tarde.',
    );
}
async function apiLimits(request: Request, env: DemoEnvironment, secret: string, now: number) {
  await limit(env, secret, 'global-api', 1000, 86400000, now);
  await limit(env, secret, 'ip-api:' + (await client(request, secret)), 90, 60000, now);
  // Bounded removal of expired anonymous counters; no user/tenant data is deleted.
  await env.DEMO_DB.prepare(
    'DELETE FROM demo_limits WHERE id IN(SELECT id FROM demo_limits WHERE expires_at<? ORDER BY expires_at LIMIT 20)',
  )
    .bind(now)
    .run();
}
function readCookie(request: Request, name: string) {
  const pairs = (request.headers.get('Cookie') || '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(name + '='));
  if (pairs.length !== 1) return '';
  const token = pairs[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
}
async function session(
  request: Request,
  env: DemoEnvironment,
  cookie: string,
  now: number,
): Promise<Invite> {
  const token = readCookie(request, cookie);
  if (!token) deny();
  const row = await env.DEMO_DB.prepare(
    'SELECT id,expires_at,used,session_hash FROM demo_invites WHERE session_hash=? AND tenant_id=? AND revoked_at IS NULL AND consumed_at IS NOT NULL AND created_at<=? AND expires_at>?',
  )
    .bind(await sessionDigest(env.DEMO_SESSION_SECRET!, token), DEMO_SLUG, now, now)
    .first<Invite>();
  if (!row) deny();
  return row!;
}
async function body(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
    failure(415, 'DEMO_JSON_REQUIRED', 'Envía los datos en formato JSON.');
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 16384)
    failure(413, 'DEMO_REQUEST_TOO_LARGE', 'La solicitud supera el tamaño permitido.');
  if (!request.body) failure(422, 'DEMO_DATA_INVALID', 'Revisa los datos de demostración.');
  const reader = request.body!.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.length;
    if (size > 16384) {
      await reader.cancel();
      failure(413, 'DEMO_REQUEST_TOO_LARGE', 'La solicitud supera el tamaño permitido.');
    }
    chunks.push(result.value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(all));
  } catch {
    failure(422, 'DEMO_DATA_INVALID', 'Revisa los datos de demostración.');
  }
}
async function ticket(
  request: Request,
  env: DemoEnvironment,
  invite: Invite,
  now: number,
  secret: string,
) {
  const value: Ticket = {
    invite: invite.id,
    client: await client(request, secret),
    nonce: crypto.randomUUID(),
    issued: now,
    expires: Math.min(now + 1800000, invite.expires_at),
  };
  const encoded = encode(encoder.encode(JSON.stringify(value)));
  return {
    formToken: encoded + '.' + (await keyed(secret, encoded)),
    expiresAt: new Date(value.expires).toISOString(),
    minimumSubmitAt: new Date(now + 1000).toISOString(),
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || null,
  };
}
async function verifyTicket(
  request: Request,
  env: DemoEnvironment,
  invite: Invite,
  value: string,
  now: number,
  secret: string,
) {
  let result: Ticket;
  try {
    const parts = value.split('.');
    if (
      parts.length !== 2 ||
      value.length > 2000 ||
      !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
      !/^[A-Za-z0-9_-]{43}$/.test(parts[1]) ||
      encode(decode(parts[0])) !== parts[0] ||
      encode(decode(parts[1])) !== parts[1] ||
      !(await crypto.subtle.verify(
        'HMAC',
        await signKey(secret),
        decode(parts[1]),
        encoder.encode(parts[0]),
      ))
    )
      throw Error();
    result = JSON.parse(new TextDecoder().decode(decode(parts[0]))) as Ticket;
    if (
      result.invite !== invite.id ||
      result.client !== (await client(request, secret)) ||
      !/^[0-9a-f-]{36}$/.test(result.nonce) ||
      !Number.isSafeInteger(result.issued) ||
      !Number.isSafeInteger(result.expires) ||
      result.issued > now ||
      result.expires <= now ||
      result.expires > result.issued + 1800000 ||
      result.expires > invite.expires_at
    )
      throw Error();
  } catch {
    failure(
      422,
      'FORM_TOKEN_INVALID',
      'Renueva la protección del formulario e inténtalo de nuevo.',
    );
  }
  if (now - result!.issued < 1000)
    failure(422, 'FORM_TOO_FAST', 'Espera un instante antes de registrar el envío.');
  return result!;
}
const empty = z.literal('').optional();
const shipmentSchema = z
  .object({
    demoProfileId: z.enum(['demo-a', 'demo-b']).optional(),
    recipientName: z.string().max(100),
    phone: z.literal('000000000'),
    department: z.literal('LIMA'),
    province: z.literal('LIMA'),
    district: z.literal('MIRAFLORES'),
    deliveryMethod: z.literal('delivery'),
    deliveryZoneId: z.literal('demo-miraflores'),
    deliveryAddress: z.string().max(100),
    deliveryReference: z.string().max(100),
    documentType: empty,
    documentNumber: empty,
    notes: empty,
    website: empty,
    scheduledDate: calendarDateSchema,
    privacyAccepted: z.literal(true),
    formToken: z.string().max(2000),
    turnstileToken: z.string().max(2048).optional(),
  })
  .strict();
function confirmation(row: ShipmentRow) {
  return {
    shipment: { id: row.id, reference: row.reference, scheduledDate: row.scheduled_date },
    whatsapp: {
      enabled: false,
      url: null,
      message: 'Datos DEMO sintéticos. No realizar envíos ni contactar a un destinatario real.',
    },
  };
}
const allowedApi = new Set([
  '/api/demo/exchange',
  '/api/demo/session',
  `/api/public/${DEMO_SLUG}`,
  `/api/public/${DEMO_SLUG}/challenge`,
  `/api/public/${DEMO_SLUG}/agencies`,
  `/api/public/${DEMO_SLUG}/shipments`,
]);
async function route(request: Request, env: DemoEnvironment, options: Options) {
  const url = new URL(request.url),
    path = url.pathname,
    now = (options.now || Date.now)(),
    config = configuration(request, env);
  if (!Number.isSafeInteger(now) || now < 0)
    failure(503, 'DEMO_NOT_CONFIGURED', 'La demostración todavía no está habilitada.');
  if (path.includes('%') || path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path))
    return new Response('No disponible.', { status: 404 });
  if (!path.startsWith('/api/')) {
    const shell =
      path === '/' ||
      path === `/form/${DEMO_SLUG}` ||
      ['/legal/privacidad', '/legal/terminos', '/legal/tratamiento'].includes(path);
    const asset =
      /^\/assets\/[A-Za-z0-9_-]+\.(?:js|css|woff2?|png|jpe?g|webp|svg)$/.test(path) ||
      path === '/demo-logo.svg' ||
      path === '/favicon.svg';
    if (
      !['GET', 'HEAD'].includes(request.method) ||
      (!shell && !asset) ||
      url.search ||
      !env.ASSETS
    )
      return new Response('No disponible.', { status: 404 });
    const target = new URL(shell ? '/index.html' : path, url.origin);
    const result = await env.ASSETS.fetch(new Request(target, { method: request.method }));
    if (!result.ok) return new Response('No disponible.', { status: 404 });
    const type = result.headers.get('Content-Type') || '';
    if ((shell && !type.startsWith('text/html')) || (asset && type.startsWith('text/html')))
      return new Response('No disponible.', { status: 404 });
    return result;
  }
  if (!allowedApi.has(path)) return json({ error: 'Ruta no disponible.' }, 404);
  const origin = request.headers.get('Origin');
  if (
    (origin && origin !== config.origin) ||
    request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
    (request.method === 'POST' && origin !== config.origin)
  )
    failure(403, 'DEMO_ORIGIN_REJECTED', 'Origen no autorizado.');
  const expected = path === '/api/demo/exchange' || path.endsWith('/shipments') ? 'POST' : 'GET';
  if (request.method !== expected)
    return json({ error: 'Método no disponible.' }, 405, { Allow: expected });
  if (url.search && path !== `/api/public/${DEMO_SLUG}/agencies`)
    failure(422, 'DEMO_PARAMETERS_REJECTED', 'Parámetros no autorizados.');
  await ensureDatabase(env);
  await apiLimits(request, env, config.secret, now);
  if (path === '/api/demo/exchange') {
    await limit(
      env,
      config.secret,
      'exchange:' + (await client(request, config.secret)),
      5,
      900000,
      now,
    );
    const parsed = z
      .object({ invitation: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
      .strict()
      .safeParse(await body(request));
    if (!parsed.success) deny();
    const token = random(),
      hash = await demoDigest(parsed.data!.invitation),
      sessionHash = await sessionDigest(config.secret, token);
    const invite = await env.DEMO_DB.prepare(
      'UPDATE demo_invites SET consumed_at=?,session_hash=? WHERE id=? AND tenant_id=? AND consumed_at IS NULL AND revoked_at IS NULL AND created_at<=? AND expires_at>? RETURNING expires_at',
    )
      .bind(now, sessionHash, hash, DEMO_SLUG, now, now)
      .first<{ expires_at: number }>();
    if (!invite) deny();
    const maxAge = Math.max(1, Math.min(86400, Math.floor((invite!.expires_at - now) / 1000)));
    return json(
      { authorized: true, expiresAt: new Date(invite!.expires_at).toISOString(), remaining: 5 },
      200,
      {
        'Set-Cookie': `${config.cookie}=${token}; Path=/; Max-Age=${maxAge}; Expires=${new Date(invite!.expires_at).toUTCString()}; HttpOnly; SameSite=Strict${env.ENVIRONMENT === 'production' ? '; Secure' : ''}`,
      },
    );
  }
  const invite = await session(request, env, config.cookie, now);
  if (path === '/api/demo/session')
    return json({
      authorized: true,
      expiresAt: new Date(invite.expires_at).toISOString(),
      remaining: 5 - invite.used,
      profiles: DEMO_PROFILES,
    });
  if (path === `/api/public/${DEMO_SLUG}`)
    return json({
      tenant: {
        name: 'Negocio DEMO — datos ficticios',
        slug: DEMO_SLUG,
        phone: '',
        logoUrl: '/demo-logo.svg',
        fulfillment: demoFulfillment(),
        publicContact: { email: null, address: null, whatsapp: null },
      },
      carriers: [],
      agencies: [],
      submissionProtection: await ticket(request, env, invite, now, config.secret),
      serverNow: new Date(now).toISOString(),
      demo: { profiles: DEMO_PROFILES, remaining: 5 - invite.used },
    });
  if (path.endsWith('/challenge')) {
    await limit(env, config.secret, 'challenge:' + invite.id, 20, 60000, now);
    return json(await ticket(request, env, invite, now, config.secret));
  }
  if (path.endsWith('/agencies'))
    return json({
      agencies: [],
      total: 0,
      page: 1,
      pageSize: 50,
      departments: [],
      provinces: [],
      districts: [],
    });
  await limit(env, config.secret, 'shipment:' + invite.id, 10, 60000, now);
  const parsed = shipmentSchema.safeParse(await body(request));
  if (!parsed.success)
    failure(
      422,
      'DEMO_DATA_INVALID',
      'Utiliza únicamente las fichas sintéticas de la demostración.',
    );
  const data = parsed.data!;
  const profile = DEMO_PROFILES.find(
    (p) =>
      p.recipientName === data.recipientName &&
      p.phone === data.phone &&
      p.deliveryAddress === data.deliveryAddress &&
      p.deliveryReference === data.deliveryReference &&
      (!data.demoProfileId || p.id === data.demoProfileId),
  );
  if (!profile)
    failure(
      422,
      'DEMO_DATA_INVALID',
      'Utiliza únicamente las fichas sintéticas de la demostración.',
    );
  const key = request.headers.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9_-]{16,100}$/.test(key))
    failure(422, 'IDEMPOTENCY_REQUIRED', 'Se requiere una clave de reintento válida.');
  const requestHash = await demoDigest(
    JSON.stringify({
      profile: profile.id,
      date: data.scheduledDate,
      privacyAccepted: data.privacyAccepted,
    }),
  );
  const existing = await env.DEMO_DB.prepare(
    'SELECT id,reference,request_hash,profile_id,scheduled_date,created_at FROM demo_shipments WHERE invite_id=? AND request_key=?',
  )
    .bind(invite.id, key)
    .first<ShipmentRow>();
  if (existing) {
    if (existing.request_hash !== requestHash)
      failure(409, 'IDEMPOTENCY_CONFLICT', 'La clave de reintento corresponde a otros datos.');
    await session(request, env, config.cookie, (options.now || Date.now)());
    return json(confirmation(existing));
  }
  const rule = availability(demoFulfillment().delivery.schedule, data.scheduledDate, new Date(now));
  if (!rule.available) failure(422, 'DATE_UNAVAILABLE', rule.reason);
  const verified = await verifyTicket(request, env, invite, data.formToken, now, config.secret);
  const challenge = await verifyTurnstile(
    env,
    data.turnstileToken,
    {
      expectedHostname: url.hostname,
      idempotencyKey: verified.nonce,
      remoteIp: request.headers.get('CF-Connecting-IP') || undefined,
    },
    options.verifyFetch || fetch,
  );
  if (challenge) failure(challenge.status, challenge.code, challenge.message);
  const fresh = (options.now || Date.now)(),
    id = crypto.randomUUID(),
    reference = 'DEMO-' + id.slice(0, 8).toUpperCase(),
    day = new Date(fresh - 18000000).toISOString().slice(0, 10);
  await session(request, env, config.cookie, fresh);
  if (verified.expires <= fresh)
    failure(422, 'FORM_TOKEN_INVALID', 'Renueva la protección del formulario.');
  const freshRule = availability(
    demoFulfillment().delivery.schedule,
    data.scheduledDate,
    new Date(fresh),
  );
  if (!freshRule.available) failure(422, 'DATE_UNAVAILABLE', freshRule.reason);
  try {
    const row = await env.DEMO_DB.prepare(
      `INSERT INTO demo_shipments(id,invite_id,tenant_id,reference,request_key,request_hash,nonce,profile_id,scheduled_date,created_at,day) SELECT ?,i.id,i.tenant_id,?,?,?,?,?,?,?,? FROM demo_invites i WHERE i.id=? AND i.session_hash=? AND i.revoked_at IS NULL AND i.consumed_at IS NOT NULL AND i.created_at<=? AND i.expires_at>? AND i.used<5 AND COALESCE((SELECT used FROM demo_day_usage WHERE day=?),0)<20 RETURNING id,reference,request_hash,profile_id,scheduled_date,created_at`,
    )
      .bind(
        id,
        reference,
        key,
        requestHash,
        verified.nonce,
        profile.id,
        data.scheduledDate,
        fresh,
        day,
        invite.id,
        invite.session_hash,
        fresh,
        fresh,
        day,
      )
      .first<ShipmentRow>();
    if (!row) {
      await session(request, env, config.cookie, fresh);
      failure(429, 'DEMO_QUOTA_EXHAUSTED', 'Se alcanzó el cupo de la demostración.');
    }
    return json(confirmation(row!), 201);
  } catch (error) {
    if (error instanceof DemoError) throw error;
    await session(request, env, config.cookie, (options.now || Date.now)());
    const saved = await env.DEMO_DB.prepare(
      'SELECT id,reference,request_hash,profile_id,scheduled_date,created_at FROM demo_shipments WHERE invite_id=? AND request_key=?',
    )
      .bind(invite.id, key)
      .first<ShipmentRow>();
    if (saved) {
      if (saved.request_hash !== requestHash)
        failure(409, 'IDEMPOTENCY_CONFLICT', 'La clave de reintento corresponde a otros datos.');
      return json(confirmation(saved));
    }
    const replay = await env.DEMO_DB.prepare(
      'SELECT id FROM demo_shipments WHERE invite_id=? AND nonce=?',
    )
      .bind(invite.id, verified.nonce)
      .first();
    if (!replay)
      failure(503, 'DEMO_UNAVAILABLE', 'La demostración requiere revisión. Inténtalo más tarde.');
    failure(
      409,
      'FORM_TOKEN_REPLAY',
      'Renueva la protección del formulario antes de registrar otro envío.',
    );
  }
}
export async function demoFetch(request: Request, env: DemoEnvironment, options: Options = {}) {
  let result: Response;
  try {
    result = await route(request, env, options);
  } catch (error) {
    result =
      error instanceof DemoError
        ? json({ error: error.message, code: error.code }, error.status)
        : json(
            {
              error: 'La demostración requiere revisión. Inténtalo más tarde.',
              code: 'DEMO_UNAVAILABLE',
            },
            503,
          );
  }
  const headers = new Headers(result.headers);
  for (const [k, v] of Object.entries(secureHeaders)) headers.set(k, v);
  headers.delete('WWW-Authenticate');
  headers.delete('Access-Control-Allow-Origin');
  if (new URL(request.url).protocol === 'https:')
    headers.set('Strict-Transport-Security', 'max-age=31536000');
  if (result.status === 429) headers.set('Retry-After', '60');
  return new Response(request.method === 'HEAD' ? null : result.body, {
    status: result.status,
    statusText: result.statusText,
    headers,
  });
}
export default { fetch: (request: Request, env: DemoEnvironment) => demoFetch(request, env) };
