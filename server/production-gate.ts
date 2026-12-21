import {
  productionReady,
  productionDatabaseReady,
  PRODUCTION_ORIGIN,
  productionOrigin,
} from './production-policy.ts';
import type { Env } from './types.ts';
import { verificationMode, verificationRequestAllowed } from './production-verification.ts';
import { publicLegalResponse } from './public-legal.ts';
import { COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN } from '../shared/production-domains.ts';

function locked(request: Request) {
  const api = new URL(request.url).pathname.startsWith('/api/');
  const health = new URL(request.url).pathname === '/api/health';
  const body = api
    ? JSON.stringify({
        status: 'closed',
        error: 'La beta todavía no está habilitada.',
        code: 'PRODUCTION_CLOSED',
      })
    : '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RutaNova</title><main><h1>RutaNova</h1><p>Estamos preparando la apertura de la beta.</p><p>Contacto: rutanovasaas@gmail.com</p></main></html>';
  return new Response(request.method === 'HEAD' ? null : body, {
    status: health ? 200 : 503,
    headers: {
      'Content-Type': api ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Retry-After': '300',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
export async function productionFetch(
  request: Request,
  env: Env,
  context: ExecutionContext,
  next: (request: Request, env: Env, context: ExecutionContext) => Promise<Response>,
) {
  const inputUrl = new URL(request.url);
  const canonical = productionOrigin(env);
  // Keep the previous host operational for existing host-only sessions, buyer-memory
  // cookies, in-progress forms, email callbacks and signed webhook deliveries.
  if (canonical === COMMERCIAL_APP_ORIGIN && inputUrl.origin === LEGACY_APP_ORIGIN) {
    if (!productionReady(env)) return locked(request);
    env = {
      ...env,
      APP_ORIGIN: LEGACY_APP_ORIGIN,
      BETTER_AUTH_URL: LEGACY_APP_ORIGIN,
      CANONICAL_APP_ORIGIN: COMMERCIAL_APP_ORIGIN,
    };
  }
  const origin = productionOrigin(env);
  const legal = await publicLegalResponse(request, env);
  if (legal) return legal;
  // Prepared cutover only: the active configuration still uses workers.dev.
  // Never forward old-host request bodies, and never derive the target host from input.
  if (
    origin !== PRODUCTION_ORIGIN &&
    inputUrl.origin === PRODUCTION_ORIGIN &&
    productionReady(env) &&
    (await productionDatabaseReady(env))
  ) {
    if (!['GET', 'HEAD'].includes(request.method))
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    const target = new URL(origin);
    target.pathname = inputUrl.pathname;
    target.search = inputUrl.search;
    return new Response(null, {
      status: 303,
      headers: {
        Location: target.href,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }
  if (
    new URL(request.url).origin !== origin ||
    !productionReady(env) ||
    !(await productionDatabaseReady(env))
  )
    return locked(request);
  const url = new URL(request.url);
  if (verificationMode(env)) {
    if (url.pathname === '/' && ['GET', 'HEAD'].includes(request.method))
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/login',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
        },
      });
    if (!verificationRequestAllowed(request)) return locked(request);
  }
  const respond = async (input: Request) => {
    const response = await next(input, env, context);
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Cache-Control', 'private, no-store');
    headers.set(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=' +
        (/^\/form\/[a-z0-9-]+$/.test(url.pathname) ? '(self)' : '()') +
        ', payment=()',
    );
    headers.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
  if (!url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(request.method))
    return new Response(null, {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    });
  // No SPA fallback for unknown APIs, hidden files or arbitrary downloads.
  if (
    !url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/assets/') &&
    !['/favicon.svg', '/rutanova-mapa-integrado.webp'].includes(url.pathname)
  ) {
    if (
      !/^\/(?:$|login$|registro$|recuperar$|restablecer$|verificar-correo$|comprobacion$|app(?:\/[^.]*)?$|form\/[a-z0-9-]+(?:\/privacidad)?$|seguimiento\/[a-f0-9]{64}$|legal\/(?:privacidad|terminos|tratamiento)$)/.test(
        url.pathname,
      )
    )
      return new Response('No encontrado', {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    return respond(new Request(new URL('/index.html', url), request));
  }
  return respond(request);
}
