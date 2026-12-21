import { PRO_COMMERCIAL_PRICE } from '../shared/plan-pricing.ts';
import {
  COMMERCIAL_APP_ORIGIN,
  COMMERCIAL_LANDING_ORIGIN,
  LEGACY_LANDING_ORIGIN,
  landingAppOrigin,
} from '../shared/production-domains.ts';
/** Public marketing Worker. This module has no SaaS/database/authentication dependency. */
export const PUBLIC_LANDING_ACCOUNT_ID = '43eac60afc061c365125e19982232791';
export const PUBLIC_LANDING_ORIGIN = 'https://rutanova-public.rutanova-saas.workers.dev';
export const PUBLIC_LANDING_CUSTOM_ORIGIN = LEGACY_LANDING_ORIGIN;
export const PUBLIC_LEGAL_PATHS = [
  '/legal/privacidad',
  '/legal/terminos',
  '/legal/tratamiento',
] as const;
// Approved commercial prices. Informational; no subscriptions/payments are created here.
export const PUBLIC_PLANS = [
  {
    id: 'gratis',
    name: 'Gratis',
    price: 0,
    annualPriceCents: 0,
    monthlyLimit: 30,
    unlimitedShipments: false,
    commerciallyAvailable: true,
    maxUsers: 1,
    features: [],
  },
  {
    id: 'pro',
    name: 'Pro',
    ...PRO_COMMERCIAL_PRICE,
    monthlyLimit: null,
    unlimitedShipments: true,
    commerciallyAvailable: true,
    maxUsers: 10,
    features: ['labels', 'exports', 'statistics', 'collaborators'],
  },
] as const;

interface PublicLandingEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  PUBLIC_ORIGIN?: string;
  ENVIRONMENT?: string;
  PUBLIC_APP_ACCESS?: 'closed' | 'open';
  PUBLIC_LOGIN_ACCESS?: 'true' | 'false';
}

function configuredOrigin(env: PublicLandingEnv): string | null {
  try {
    const url = new URL(env.PUBLIC_ORIGIN || '');
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      return null;
    if (
      env.ENVIRONMENT === 'production' &&
      [PUBLIC_LANDING_ORIGIN, PUBLIC_LANDING_CUSTOM_ORIGIN, COMMERCIAL_LANDING_ORIGIN].includes(
        url.origin,
      )
    )
      return url.origin;
    if (env.ENVIRONMENT === 'development' && ['127.0.0.1', 'localhost'].includes(url.hostname))
      return url.origin;
  } catch {
    /* Missing/invalid deployment policy fails closed. */
  }
  return null;
}

function headersFor(request: Request, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  for (const name of [
    'Set-Cookie',
    'WWW-Authenticate',
    'Access-Control-Allow-Origin',
    'Access-Control-Allow-Credentials',
    'Server',
  ])
    headers.delete(name);
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "frame-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      ...(new URL(request.url).protocol === 'https:' ? ['upgrade-insecure-requests'] : []),
    ].join('; '),
  );
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  if (new URL(request.url).protocol === 'https:')
    headers.set('Strict-Transport-Security', 'max-age=31536000');
  headers.set('Cache-Control', 'public, max-age=300');
  return headers;
}

function plain(request: Request, status: number, message: string, extra?: HeadersInit): Response {
  const headers = headersFor(request, extra);
  headers.set('Content-Type', 'text/plain; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(request.method === 'HEAD' ? null : message, { status, headers });
}

function assetMime(path: string): RegExp | null {
  if (path === '/rutanova-mapa-integrado.webp') return /^image\/webp(?:;|$)/i;
  if (path === '/favicon.svg') return /^image\/svg\+xml(?:;|$)/i;
  if (!/^\/assets\/[A-Za-z0-9_-]{1,180}\.(?:js|css|woff2?)$/.test(path)) return null;
  if (path.endsWith('.js')) return /^(?:application|text)\/javascript(?:;|$)/i;
  if (path.endsWith('.css')) return /^text\/css(?:;|$)/i;
  return /^(?:font\/woff2?|application\/font-woff2?)(?:;|$)/i;
}

export async function handlePublicLanding(
  request: Request,
  env: PublicLandingEnv,
): Promise<Response> {
  const origin = configuredOrigin(env);
  if (!origin) return plain(request, 503, 'Sitio no disponible.');
  const url = new URL(request.url);
  // No decoding aliases, doubled separators or extension guessing. No SPA fallback for private paths.
  if (url.pathname.length > 240 || /[%\\]/.test(url.pathname) || url.pathname.includes('//'))
    return plain(request, 404, 'No encontrado.');
  // Preserve links that were copied with the former landing hostname.
  if (
    origin === COMMERCIAL_LANDING_ORIGIN &&
    url.origin === LEGACY_LANDING_ORIGIN &&
    /^\/(?:form\/[a-z0-9-]+(?:\/privacidad)?|seguimiento\/[a-f0-9]{64})$/.test(url.pathname)
  ) {
    if (!['GET', 'HEAD'].includes(request.method))
      return plain(request, 405, 'Método no permitido.', { Allow: 'GET, HEAD' });
    const headers = headersFor(request, {
      Location: COMMERCIAL_APP_ORIGIN + url.pathname + url.search,
    });
    headers.set('Cache-Control', 'no-store');
    return new Response(null, { status: 307, headers });
  }
  const document = url.pathname === '/' || PUBLIC_LEGAL_PATHS.some((path) => path === url.pathname);
  const plans = url.pathname === '/api/plans';
  const siteConfig = url.pathname === '/api/site-config';
  const mime = assetMime(url.pathname);
  if (!document && !plans && !siteConfig && !mime) return plain(request, 404, 'No encontrado.');
  if (!['GET', 'HEAD'].includes(request.method))
    return plain(request, 405, 'Método no permitido.', { Allow: 'GET, HEAD' });
  if (url.origin !== origin) {
    if (
      origin === COMMERCIAL_LANDING_ORIGIN &&
      ['http:', 'https:'].includes(url.protocol) &&
      [new URL(LEGACY_LANDING_ORIGIN).host, new URL(PUBLIC_LANDING_ORIGIN).host].includes(url.host)
    ) {
      const headers = headersFor(request, {
        Location: new URL(url.pathname + url.search, origin).href,
      });
      headers.set('Cache-Control', 'no-store');
      return new Response(null, { status: 307, headers });
    }
    if (
      origin === PUBLIC_LANDING_CUSTOM_ORIGIN &&
      ['http:', 'https:'].includes(url.protocol) &&
      url.host === new URL(PUBLIC_LANDING_ORIGIN).host
    ) {
      const target = new URL(url.pathname + url.search, origin);
      return new Response(null, {
        status: 308,
        headers: headersFor(request, { Location: target.href }),
      });
    }
    // Canonical HTTPS redirect only for this public site's own hostname and allowed read routes.
    const expected = new URL(origin);
    if (url.protocol === 'http:' && expected.protocol === 'https:' && url.host === expected.host) {
      url.protocol = 'https:';
      return new Response(null, {
        status: 308,
        headers: headersFor(request, { Location: url.href }),
      });
    }
    return plain(request, 404, 'No encontrado.');
  }
  if (siteConfig) {
    const headers = headersFor(request, { 'Content-Type': 'application/json; charset=utf-8' });
    headers.set('Cache-Control', 'no-store');
    return new Response(
      request.method === 'HEAD'
        ? null
        : JSON.stringify({
            appAccessEnabled: env.PUBLIC_APP_ACCESS === 'open',
            ...(env.PUBLIC_LOGIN_ACCESS === 'true' ? { loginAccessEnabled: true } : {}),
          }),
      { headers },
    );
  }
  if (plans) {
    const headers = headersFor(request, { 'Content-Type': 'application/json; charset=utf-8' });
    return new Response(
      request.method === 'HEAD' ? null : JSON.stringify({ plans: PUBLIC_PLANS }),
      { headers },
    );
  }
  // One canonical release is rendered by the app's isolated read-only legal handler.
  // No operator identity, private documents or application assets enter this Worker.
  if (PUBLIC_LEGAL_PATHS.some((path) => path === url.pathname))
    return new Response(null, {
      status: 303,
      headers: headersFor(request, { Location: landingAppOrigin(origin) + url.pathname }),
    });
  if (!env.ASSETS || typeof env.ASSETS.fetch !== 'function')
    return plain(request, 503, 'Sitio no disponible.');
  try {
    const target = new URL(document ? '/index.html' : url.pathname, origin);
    const safeHeaders = new Headers();
    for (const name of ['Accept', 'If-None-Match', 'If-Modified-Since']) {
      const value = request.headers.get(name);
      if (value) safeHeaders.set(name, value);
    }
    const asset = await env.ASSETS.fetch(
      new Request(target, { method: request.method, headers: safeHeaders }),
    );
    if (asset.status === 304)
      return new Response(null, { status: 304, headers: headersFor(request, asset.headers) });
    if (asset.status !== 200) return plain(request, 404, 'No encontrado.');
    const expectedMime = document ? /^text\/html(?:;|$)/i : mime!;
    if (!expectedMime.test(asset.headers.get('Content-Type') || ''))
      return plain(request, 502, 'Sitio no disponible.');
    const headers = headersFor(request, asset.headers);
    if (url.pathname.startsWith('/assets/'))
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    return new Response(request.method === 'HEAD' ? null : asset.body, { status: 200, headers });
  } catch {
    return plain(request, 503, 'Sitio no disponible.');
  }
}

export default { fetch: handlePublicLanding };
