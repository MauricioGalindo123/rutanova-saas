import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { drizzle } from 'drizzle-orm/d1';
import { user, session, account, verification } from './db/schema';
import type { Env } from './types';

export const isLoopback = (hostname: string) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
export function allowedOrigins(env: Env): string[] {
  const configured = env.APP_ORIGIN || 'http://localhost:5180';
  const base = env.BETTER_AUTH_URL || 'http://localhost:8787';
  return env.ENVIRONMENT === 'production'
    ? [configured, base]
    : [
        ...new Set([
          configured,
          base,
          'http://localhost:5180',
          'http://127.0.0.1:5180',
          'http://localhost:8787',
          'http://127.0.0.1:8787',
        ]),
      ];
}
export function createAuth(env: Env) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32)
    throw new Error('AUTH_CONFIGURATION_MISSING');
  if (
    env.ENVIRONMENT === 'production' &&
    (!env.BETTER_AUTH_URL?.startsWith('https://') || !env.APP_ORIGIN?.startsWith('https://'))
  )
    throw new Error('HTTPS_CONFIGURATION_REQUIRED');
  return betterAuth({
    appName: 'RutaNova',
    baseURL: env.BETTER_AUTH_URL || 'http://localhost:8787',
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), {
      provider: 'sqlite',
      schema: { user, session, account, verification },
      transaction: false,
    }),
    trustedOrigins: allowedOrigins(env),
    logger: { disabled: true },
    user: {
      additionalFields: {
        role: { type: 'string', defaultValue: 'user', input: false, required: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 1800,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: recipient, url }, request) => {
        if (env.EMAIL_API_URL && env.EMAIL_API_TOKEN && env.EMAIL_FROM) {
          if (!env.EMAIL_API_URL.startsWith('https://')) throw new Error('EMAIL_REQUIRES_HTTPS');
          const response = await fetch(env.EMAIL_API_URL, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${env.EMAIL_API_TOKEN}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: env.EMAIL_FROM,
              to: recipient.email,
              subject: 'Restablece tu contraseña de RutaNova',
              text: `Restablece tu contraseña en los próximos 30 minutos: ${url}`,
            }),
          });
          if (!response.ok) throw new Error('EMAIL_DELIVERY_FAILED');
          return;
        }
        if (
          env.ENVIRONMENT !== 'development' ||
          !request ||
          !isLoopback(new URL(request.url).hostname)
        )
          throw new Error('EMAIL_NOT_CONFIGURED');
        await env.DB.prepare('INSERT INTO dev_mail(id,recipient,url) VALUES (?,?,?)')
          .bind(crypto.randomUUID(), recipient.email, url)
          .run();
      },
      onPasswordReset: async ({ user: actor }) => {
        await env.DB.prepare(
          "INSERT INTO audit_events(id,actor_id,action,resource_id) VALUES (?,?,'auth.password_reset',?)",
        )
          .bind(crypto.randomUUID(), actor.id, actor.id)
          .run();
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: 'rutanova',
      useSecureCookies: env.ENVIRONMENT === 'production',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      database: { generateId: () => crypto.randomUUID() },
    },
    // The enclosing Hono routes use an atomic D1 limiter shared across Worker instances.
    rateLimit: { enabled: false },
  });
}
