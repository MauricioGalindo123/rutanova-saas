import type { Env } from './types';
import { production, productionReady, productionEmailAdmitted } from './production-policy.ts';
import { restrictedStaging, allowedStagingEmail, stagingEmailAllowed } from './staging-access.ts';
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
    const response = await fetch(env.EMAIL_API_URL, {
      method: 'POST',
      headers: {
        ...(env.EMAIL_PROVIDER === 'brevo'
          ? { 'api-key': env.EMAIL_API_TOKEN }
          : { Authorization: `Bearer ${env.EMAIL_API_TOKEN}` }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        env.EMAIL_PROVIDER === 'brevo'
          ? {
              sender: { name: 'RutaNova', email: env.EMAIL_FROM },
              to: [{ email: recipient }],
              subject,
              textContent: `${subject}. Este enlace es personal y vence: ${url}`,
              replyTo: { email: 'rutanovasaas@gmail.com', name: 'RutaNova' },
            }
          : {
              from: env.EMAIL_FROM,
              to: recipient,
              subject,
              text: `${subject}. Este enlace es personal y vence: ${url}`,
            },
      ),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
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
