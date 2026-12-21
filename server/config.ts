import type { Env } from './types';
import { production, productionReady, productionEmailAdmitted } from './production-policy.ts';
import { restrictedStaging, allowedStagingEmail, stagingEmailAllowed } from './staging-access.ts';
import { sendAuthMailTransport } from './email-transport.ts';
import { COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN } from '../shared/production-domains.ts';

export function canonicalAuthMailUrl(env: Env, url: string) {
  if (env.CANONICAL_APP_ORIGIN !== COMMERCIAL_APP_ORIGIN || env.APP_ORIGIN !== LEGACY_APP_ORIGIN)
    return url;
  const link = new URL(url);
  if (link.origin !== LEGACY_APP_ORIGIN) return url;
  link.host = new URL(COMMERCIAL_APP_ORIGIN).host;
  const callback = link.searchParams.get('callbackURL');
  if (callback) {
    const target = new URL(callback, LEGACY_APP_ORIGIN);
    if (target.origin === LEGACY_APP_ORIGIN) {
      target.host = link.host;
      link.searchParams.set('callbackURL', target.href);
    }
  }
  return link.href;
}
export const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);
export function validateEnvironment(env: Env, requestUrl?: string) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.trim().length < 32)
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (!['development', 'production'].includes(env.ENVIRONMENT || ''))
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  const app = new URL(env.APP_ORIGIN || 'http://localhost:5180');
  const auth = new URL(env.BETTER_AUTH_URL || 'http://localhost:8787');
  if (
    [app, auth].some(
      (url) =>
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/' ||
        !['http:', 'https:'].includes(url.protocol),
    )
  )
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (env.ENVIRONMENT === 'production') {
    if (
      !env.APP_ORIGIN ||
      !env.BETTER_AUTH_URL ||
      app.protocol !== 'https:' ||
      auth.protocol !== 'https:' ||
      loopback(app.hostname) ||
      loopback(auth.hostname) ||
      app.origin !== auth.origin
    )
      throw new Error('RUNTIME_CONFIGURATION_INVALID');
  } else if (
    !loopback(app.hostname) ||
    !loopback(auth.hostname) ||
    (requestUrl && !loopback(new URL(requestUrl).hostname))
  )
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (
    (env.TURNSTILE_SITE_KEY && !env.TURNSTILE_SECRET_KEY) ||
    (!env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)
  )
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (
    (env.STAGING_RESTRICTED !== undefined && !['true', 'false'].includes(env.STAGING_RESTRICTED)) ||
    (restrictedStaging(env) && !allowedStagingEmail(env))
  )
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (
    (env.STAGING_FILES_MODE !== undefined &&
      (env.STAGING_FILES_MODE !== 'd1' || !restrictedStaging(env))) ||
    (env.STAGING_HTTP_GATE !== undefined && env.STAGING_HTTP_GATE !== 'true') ||
    (restrictedStaging(env) &&
      env.ENVIRONMENT === 'production' &&
      (env.STAGING_HTTP_GATE !== 'true' || (env.STAGING_HTTP_PASSWORD || '').length < 32))
  )
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
  if (env.EMAIL_API_URL && new URL(env.EMAIL_API_URL).protocol !== 'https:')
    throw new Error('RUNTIME_CONFIGURATION_INVALID');
}
export function mailAvailable(env: Env) {
  return (
    Boolean(env.EMAIL_API_URL && env.EMAIL_API_TOKEN && env.EMAIL_FROM) ||
    env.ENVIRONMENT === 'development'
  );
}
export async function sendAuthMail(
  env: Env,
  recipient: string,
  url: string,
  subject: string,
  request?: Request,
) {
  if (!stagingEmailAllowed(env, recipient)) throw new Error('STAGING_ACCESS_RESTRICTED');
  if (
    production(env) &&
    (!productionReady(env) || !(await productionEmailAdmitted(env, recipient)))
  )
    throw new Error('PRODUCTION_EMAIL_NOT_AUTHORIZED');
  if (env.EMAIL_API_URL && env.EMAIL_API_TOKEN && env.EMAIL_FROM) {
    await sendAuthMailTransport(env, recipient, canonicalAuthMailUrl(env, url), subject);
    return;
  }
  if (
    env.ENVIRONMENT !== 'development' ||
    !loopback(new URL(env.BETTER_AUTH_URL || 'http://localhost:8787').hostname) ||
    (request && !loopback(new URL(request.url).hostname))
  )
    throw new Error('EMAIL_NOT_CONFIGURED');
  await env.DB.prepare('INSERT INTO dev_mail(id,recipient,url) VALUES (?,?,?)')
    .bind(crypto.randomUUID(), recipient, url)
    .run();
}
