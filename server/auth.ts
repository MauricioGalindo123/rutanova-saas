import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { drizzle } from 'drizzle-orm/d1';
import { user, session, account, verification } from './db/schema';
import type { Env } from './types';
import { validateEnvironment, sendAuthMail } from './config';
import { PLANNED_PRODUCTION_ORIGIN, PRODUCTION_ORIGIN } from './production-policy';
import { COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN } from '../shared/production-domains';

export const isLoopback = (hostname: string) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
export function allowedOrigins(env: Env): string[] {
  validateEnvironment(env);
  const configured = new URL(env.APP_ORIGIN || 'http://localhost:5180').origin;
  const base = new URL(env.BETTER_AUTH_URL || 'http://localhost:8787').origin;
  return env.ENVIRONMENT === 'production'
    ? [
        ...new Set([
          configured,
          base,
          ...(env.PRODUCTION_RELEASE_MODE && configured === PLANNED_PRODUCTION_ORIGIN
            ? [PRODUCTION_ORIGIN]
            : []),
          ...(env.PRODUCTION_RELEASE_MODE &&
          (configured === COMMERCIAL_APP_ORIGIN ||
            env.CANONICAL_APP_ORIGIN === COMMERCIAL_APP_ORIGIN)
            ? [COMMERCIAL_APP_ORIGIN, LEGACY_APP_ORIGIN, PRODUCTION_ORIGIN]
            : []),
        ]),
      ]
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
  validateEnvironment(env);
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.trim().length < 32)
    throw new Error('AUTH_CONFIGURATION_MISSING');
  if (
    env.ENVIRONMENT === 'production' &&
    (!env.BETTER_AUTH_URL?.startsWith('https://') || !env.APP_ORIGIN?.startsWith('https://'))
  )
    throw new Error('HTTPS_CONFIGURATION_REQUIRED');
  return betterAuth({
    appName: 'RutaNova',
    baseURL: new URL(env.BETTER_AUTH_URL || 'http://localhost:8787').origin,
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
    emailVerification: {
      sendOnSignUp: false,
      autoSignInAfterVerification: false,
      expiresIn: 3600,
      sendVerificationEmail: async ({ user: recipient, url }, request) => {
        await sendAuthMail(env, recipient.email, url, 'Verifica tu correo de RutaNova', request);
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 1800,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user: recipient, url }, request) => {
        await sendAuthMail(
          env,
          recipient.email,
          url,
          'Restablece tu contraseña de RutaNova',
          request,
        );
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
