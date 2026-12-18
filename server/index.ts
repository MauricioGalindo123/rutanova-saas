import { labelTrackingLinks } from './tracking-service.ts';
import { hashPassword } from 'better-auth/crypto';
import {
  production,
  productionReady,
  productionRegistrationAdmitted,
  productionRegistrationEmailAdmitted,
  publicRegistrationEnabled,
  productionEmailAdmitted,
  productionPilot,
  pilotProvisioning,
  commercialMode,
} from './production-policy.ts';
import { manualOnboardingGrant } from './manual-onboarding.ts';
import {
  registerLegalAcceptance,
  legalAcceptanceFields,
  validateLegalRegistration,
  legalRegistrationStatements,
} from './legal-acceptance';
import { verifyTurnstile } from './turnstile.ts';
import {
  verificationMode,
  verificationRequestAllowed,
  verificationEmailAllowed,
  verificationTokenAllowed,
} from './production-verification.ts';
import { registerProductionRoutes } from './production-routes.ts';
import {
  reserveAuthMail,
  limitSignInAccount,
  registrationReply,
  normalizeSignInFailure,
  passwordChangeBody,
} from './auth-guards';
import { runReminders } from './reminders';
import { registerOperations } from './operations.ts';
import { reminderSettingsSchema } from '../shared/operations.ts';
import { DirectLogisticsError } from './direct-logistics.ts';
import { replaceLogo, getLogo } from './logo-storage';
import { stagingGate, privateStagingResponse } from './staging-gate';
import { registerLogistics } from './logistics-routes';
import { registerTracking } from './tracking-routes';
import { publicTrackingApiRequest, trackingWebhookRequest } from './tracking-access';
import { agencyPage, getCarriers, configurableCarriers, shipmentCarrierFilters } from './catalog';
import { registerManualSubscriptions } from './manual-subscriptions';
import { registerTenantCatalog } from './tenant-catalog';
import { registerHistoricalCatalogPublication } from './historical-catalog';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { allowedOrigins, createAuth, isLoopback } from './auth';
import {
  audit,
  authorize,
  body,
  catalog,
  fail,
  feature,
  hash,
  id,
  now,
  passwordSchema,
  permissions,
  phoneSchema,
  principal,
  rateLimit,
  shipmentFilters,
  shipmentSelect,
  shipmentSummarySelect,
  shipmentContactSelect,
  statusSchema,
  superadmin,
  tenantJson,
  tenantFulfillment,
} from './lib';
import type { AppContext } from './lib';
import type { AppEnvironment, Env, TenantRow } from './types';
import { registerManagement } from './management';
import { validateEnvironment, mailAvailable } from './config';
import {
  restrictedStaging,
  stagingEmailAllowed,
  stagingVerificationAllowed,
} from './staging-access';
import { registerPrivacy, consentVersion, TERMS_VERSION } from './privacy';
import { runMaintenance } from './maintenance';
import {
  fulfillmentSchema,
  deliveryCoverageUpdateError,
  enabledDeliveryZones,
} from '../shared/fulfillment';
import {
  registerFulfillment,
  savedDeliveryHours,
  shipmentFields,
  validDocument,
  validateAgency,
  validateFulfillment,
} from './fulfillment';

const app = new Hono<AppEnvironment>();
app.use('/api/*', secureHeaders());
app.use('/api/*', async (c, next) => {
  try {
    validateEnvironment(c.env, c.req.url);
  } catch {
    fail(503, 'La configuración del servidor requiere revisión.', 'SERVER_CONFIGURATION');
  }
  await next();
});
app.use(
  '/api/*',
  cors({
    origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : ''),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Idempotency-Key'],
    exposeHeaders: ['Content-Disposition', 'X-Request-Id'],
    maxAge: 600,
  }),
);
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 3 * 1024 * 1024,
    onError: (c) => c.json({ error: 'El archivo o solicitud supera el tamaño permitido.' }, 413),
  }),
);
app.use('/api/*', async (c, next) => {
  c.set('requestId', id());
  c.header('X-Request-Id', c.get('requestId'));
  c.header('Cache-Control', 'no-store');
  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
    !trackingWebhookRequest(c.req.method, c.req.path)
  ) {
    const origin = c.req.header('origin');
    if (
      (origin && !allowedOrigins(c.env).includes(origin)) ||
      c.req.header('sec-fetch-site') === 'cross-site'
    )
      fail(403, 'Origen no autorizado.');
  }
  await next();
});
app.use('/api/*', async (c, next) => {
  if (!production(c.env)) return next();
  if (!productionReady(c.env))
    return c.json({ error: 'La beta todavía no está habilitada.', code: 'PRODUCTION_CLOSED' }, 503);
  if (verificationMode(c.env) && !verificationRequestAllowed(c.req.raw))
    return c.json(
      {
        error: 'Sólo están habilitadas las comprobaciones de acceso.',
        code: 'PRODUCTION_VERIFICATION_ONLY',
      },
      503,
    );
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
    const path = new URL(c.req.url).pathname;
    if (
      !(commercialMode(c.env) && c.env.PAID_SUBSCRIPTIONS_ENABLED === 'true') &&
      (path.startsWith('/api/billing/requests') ||
        /^\/api\/admin\/billing\/requests\/.+\/review$/.test(path) ||
        /^\/api\/admin\/tenants\/.+\/subscription$/.test(path) ||
        path.startsWith('/api/admin/plans'))
    )
      return c.json(
        {
          error: 'La beta es gratuita. Los cobros todavía no están habilitados.',
          code: 'PAID_SUBSCRIPTIONS_DISABLED',
        },
        403,
      );
    if (path === '/api/register' || path === '/api/auth/sign-in/email') {
      const data = (await c.req.raw
        .clone()
        .json()
        .catch(() => null)) as { email?: unknown } | null;
      if (
        typeof data?.email !== 'string' ||
        (path === '/api/register'
          ? !(await productionRegistrationEmailAdmitted(c.env, data.email))
          : !(await productionEmailAdmitted(c.env, data.email)))
      )
        return c.json(
          { error: 'La beta admite únicamente cuentas autorizadas.', code: 'BETA_ACCESS_REQUIRED' },
          403,
        );
    }
  }
  const slug = new URL(c.req.url).pathname.match(/^\/api\/public\/([^/]+)/)?.[1];
  const privacyRoute = /^\/api\/public\/[^/]+\/(?:privacy-config|privacy-requests)$/.test(
    c.req.path,
  );
  if (slug && !privacyRoute && !publicTrackingApiRequest(c.req.method, c.req.path)) {
    const tenant = await c.env.DB.prepare('SELECT id FROM tenants WHERE slug=? AND active=1')
      .bind(slug)
      .first<{ id: string }>();
    if (
      !tenant ||
      (!commercialMode(c.env) && !(await productionPilot(c.env, tenant.id))?.effective)
    )
      return c.json(
        { error: 'El formulario no está disponible.', code: 'BETA_PILOT_INACTIVE' },
        403,
      );
  }
  await next();
});
app.get('/api/production/status', (c) =>
  c.json(
    production(c.env)
      ? {
          beta: c.env.PRODUCTION_RELEASE_MODE === 'beta',
          commercial: commercialMode(c.env),
          publicRegistrationEnabled: publicRegistrationEnabled(c.env),
          verification: verificationMode(c.env),
          paymentsEnabled: commercialMode(c.env) && c.env.PAID_SUBSCRIPTIONS_ENABLED === 'true',
          supportEmail: 'rutanovasaas@gmail.com',
          turnstileSiteKey: c.env.TURNSTILE_SITE_KEY,
          pilotDays: Number(c.env.PRODUCTION_PILOT_DAYS || '14'),
        }
      : { beta: false },
  ),
);
const stagingPublicAccess = async (c: AppContext, next: () => Promise<void>) => {
  if (restrictedStaging(c.env)) {
    const current = await principal(c);
    if (current.tenant.slug !== c.req.param('slug'))
      fail(403, 'Entorno de pruebas restringido al operador.', 'STAGING_ACCESS_RESTRICTED');
  }
  await next();
};
app.use('/api/public/:slug', stagingPublicAccess);
app.use('/api/public/:slug/*', stagingPublicAccess);
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
  if (error instanceof DirectLogisticsError) {
    if (error.retryAfterSeconds) c.header('Retry-After', String(error.retryAfterSeconds));
    const messages: Record<string, string> = {
      DIRECT_RETENTION_PERMISSION_REQUIRED:
        'El registro por agencia directa requiere autorización de conservación. Tus datos permanecen en el formulario.',
      DIRECT_SELECTION_INVALID: 'Selecciona nuevamente una agencia disponible.',
      DIRECT_SELECTION_CHANGED:
        'La agencia cambió o no tiene recojo confirmado. Selecciona nuevamente.',
      DIRECT_BUDGET_EXHAUSTED: 'Se agotó el presupuesto de consultas de esta prueba.',
      DIRECT_RATE_LIMITED: 'Espera un momento antes de consultar otra página.',
      DIRECT_PROVIDER_RATE_LIMITED:
        'El proveedor limitó temporalmente las consultas. Intenta más tarde.',
      DIRECT_BUDGET_UNCONFIRMED: 'Falta confirmar el saldo disponible para estas pruebas.',
      DIRECT_BUDGET_REVIEW_REQUIRED: 'El presupuesto requiere revisión del operador.',
      DIRECT_PERMISSION_REQUIRED: 'La consulta directa todavía no tiene autorización configurada.',
    };
    return c.json(
      {
        error:
          messages[error.code] ||
          'Las agencias no están disponibles temporalmente. Conserva tus datos e intenta más tarde.',
        code: error.code,
      },
      error.status,
    );
  }
  // Never emit raw SQL errors, credentials, documents, phones, or request bodies.
  const message = String(error.message);
  if (message.includes('MONTHLY_LIMIT_REACHED'))
    return c.json(
      {
        error: 'Tu negocio alcanzó el límite mensual de registros.',
        code: 'MONTHLY_LIMIT_REACHED',
      },
      402,
    );
  if (message.includes('SUBSCRIPTION_INACTIVE'))
    return c.json(
      { error: 'La suscripción está desactivada.', code: 'SUBSCRIPTION_INACTIVE' },
      403,
    );
  if (message.includes('USER_LIMIT_REACHED'))
    return c.json(
      { error: 'El plan alcanzó el límite de usuarios.', code: 'USER_LIMIT_REACHED' },
      402,
    );
  if (message.includes('SPAM_REFUND_INELIGIBLE'))
    return c.json(
      {
        error:
          'Solo puedes recuperar cupo de solicitudes recibidas recientemente en el mes actual.',
        code: 'SPAM_REFUND_INELIGIBLE',
      },
      422,
    );
  if (message.includes('SPAM_REFUND_REVIEW_REQUIRED'))
    return c.json(
      {
        error: 'Se alcanzó el límite de recuperación directa. Solicita una revisión del operador.',
        code: 'SPAM_REFUND_REVIEW_REQUIRED',
      },
      409,
    );
  if (message.includes('SPAM_REFUND_FORBIDDEN'))
    return c.json({ error: 'Esta recuperación requiere un administrador autorizado.' }, 403);
  if (message.includes('UNIQUE constraint'))
    return c.json({ error: 'Ya existe un registro con esos datos.', code: 'CONFLICT' }, 409);
  if (
    message.includes('RUNTIME_CONFIGURATION_INVALID') ||
    message.includes('AUTH_CONFIGURATION_MISSING') ||
    message.includes('HTTPS_CONFIGURATION_REQUIRED')
  )
    return c.json(
      {
        error: 'Configura las variables de autenticación del servidor.',
        code: 'SERVER_CONFIGURATION',
      },
      503,
    );
  if (typeof (error as { statusCode?: unknown }).statusCode === 'number') {
    const status = (error as unknown as { statusCode: number }).statusCode;
    if (status >= 400 && status < 500)
      return c.json(
        {
          error:
            status === 401
              ? 'Correo o contraseña incorrectos.'
              : status === 422
                ? 'El correo ya está registrado o los datos no son válidos.'
                : 'No se pudo completar la operación de autenticación.',
        },
        status as 400,
      );
  }
  console.error(
    JSON.stringify({
      event: 'request_failed',
      requestId: c.get('requestId'),
      route: c.req.routePath,
      kind: error.name,
    }),
  );
  return c.json(
    { error: 'No se pudo completar la operación.', requestId: c.get('requestId') },
    500,
  );
});
app.get('/api/health', (c) => c.json({ status: 'ok', service: 'rutanova-api' }));

app.get('/api/plans', async (c) => {
  const result = await c.env.DB.prepare(
    'SELECT id,name,price,annual_price_cents AS annualPriceCents,CASE WHEN unlimited_shipments=1 THEN NULL ELSE monthly_limit END AS monthlyLimit,unlimited_shipments AS unlimitedShipments,commercially_available AS commerciallyAvailable,max_users AS maxUsers,features FROM plans WHERE commercially_available=1 ORDER BY price,id',
  ).all<{
    id: string;
    name: string;
    price: number;
    annualPriceCents: number;
    monthlyLimit: number | null;
    unlimitedShipments: number;
    commerciallyAvailable: number;
    maxUsers: number;
    features: string;
  }>();
  return c.json({
    plans: result.results.map((plan) => ({
      ...plan,
      unlimitedShipments: plan.unlimitedShipments === 1,
      commerciallyAvailable: plan.commerciallyAvailable === 1,
      features: JSON.parse(plan.features) as string[],
    })),
  });
});

const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    password: passwordSchema,
    businessName: z.string().trim().min(2).max(120),
    phone: phoneSchema,
    ruc: z
      .union([z.literal(''), z.string().regex(/^\d{11}$/, 'El RUC debe tener 11 dígitos.')])
      .optional(),
    termsAccepted: z.literal(true),
    ...legalAcceptanceFields,
    turnstileToken: z.string().max(2048).optional(),
  })
  .strict();
app.post('/api/register', async (c) => {
  await rateLimit(c, 'register', 10, 3600);
  const data = await body(c, registerSchema);
  if (production(c.env)) {
    const challenge = await verifyTurnstile(c.env, data.turnstileToken, {
      expectedHostname: new URL(c.req.url).hostname,
      idempotencyKey: crypto.randomUUID(),
      expectedAction: 'registration',
      remoteIp: c.req.header('CF-Connecting-IP'),
    });
    if (challenge)
      return c.json({ error: challenge.message, code: challenge.code }, challenge.status);
  }
  if (!stagingEmailAllowed(c.env, data.email))
    fail(403, 'Entorno de pruebas restringido al operador.', 'STAGING_ACCESS_RESTRICTED');
  const privateGrant =
    production(c.env) && !productionRegistrationAdmitted(c.env, data.email)
      ? await manualOnboardingGrant(c.env.DB, data.email)
      : null;
  if (production(c.env) && !productionRegistrationAdmitted(c.env, data.email) && !privateGrant)
    fail(403, 'Esta cuenta necesita una autorización vigente de RutaNova.', 'BETA_ACCESS_REQUIRED');
  await validateLegalRegistration(c.env, data);
  if (!mailAvailable(c.env))
    fail(
      503,
      'Configura el envío de correo antes de activar nuevas cuentas.',
      'EMAIL_NOT_CONFIGURED',
    );
  await reserveAuthMail(c, 'register', data.email);
  if (await c.env.DB.prepare('SELECT id FROM user WHERE email=?').bind(data.email).first()) {
    await hashPassword(data.password);
    return c.json(registrationReply(data.email), 201);
  }
  const auth = createAuth(c.env);
  const result = await auth.api.signUpEmail({
    body: { name: data.name, email: data.email, password: data.password },
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  const persisted = await c.env.DB.prepare('SELECT id FROM user WHERE email=?')
    .bind(data.email)
    .first<{ id: string }>();
  if (persisted?.id !== result.response.user.id) return c.json(registrationReply(data.email), 201);
  const tenantId = id();
  const slug = `${
    data.businessName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'negocio'
  }-${id().slice(0, 8)}`;
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        'INSERT INTO tenants(id,name,slug,phone,ruc,terms_version,terms_accepted_at,enabled_carriers) ' +
          (privateGrant
            ? "SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM production_onboarding WHERE id=? AND version=? AND email=? AND revoked_at IS NULL AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
            : 'VALUES (?,?,?,?,?,?,?,?)'),
      ).bind(
        tenantId,
        data.businessName,
        slug,
        data.phone,
        data.ruc || null,
        production(c.env) ? c.env.PRODUCTION_LEGAL_VERSION! : TERMS_VERSION,
        now(),
        JSON.stringify(production(c.env) ? ['shalom', 'marvisur'] : ['shalom', 'marvisur', 'olva']),
        ...(privateGrant ? [privateGrant.id, privateGrant.version, data.email] : []),
      ),
      c.env.DB.prepare(
        `INSERT INTO subscriptions(tenant_id,plan_id) VALUES (?,'${production(c.env) && !commercialMode(c.env) ? 'empresa' : 'gratis'}')`,
      ).bind(tenantId),
      c.env.DB.prepare(
        "INSERT INTO memberships(id,tenant_id,user_id,role) VALUES (?,?,?,'admin')",
      ).bind(id(), tenantId, result.response.user.id),
      ...(await legalRegistrationStatements(c.env, tenantId, result.response.user.id, data)),
      ...pilotProvisioning(c.env, tenantId, result.response.user.id),
      c.env.DB.prepare(
        "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'tenant.register',?,?)",
      ).bind(
        id(),
        tenantId,
        result.response.user.id,
        tenantId,
        JSON.stringify({
          termsAccepted: true,
          termsVersion: production(c.env) ? c.env.PRODUCTION_LEGAL_VERSION : TERMS_VERSION,
          privacyVersion: consentVersion(c.env),
          acceptedAt: now(),
          ...(production(c.env)
            ? { legalDigest: data.legalDigest, dpaAccepted: true, authorityConfirmed: true }
            : {}),
        }),
      ),
    ]);
  } catch (error) {
    // Auth and D1 provisioning cannot share a transaction; compensate without exposing an orphan account.
    await c.env.DB.prepare('DELETE FROM user WHERE id=?').bind(result.response.user.id).run();
    throw error;
  }
  try {
    await auth.api.sendVerificationEmail({
      body: {
        email: data.email,
        callbackURL: new URL('/verificar-correo?verified=1', c.env.APP_ORIGIN || c.req.url).href,
      },
      headers: new Headers({ Origin: new URL(c.env.APP_ORIGIN || c.req.url).origin }),
    });
  } catch {
    await c.env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action) VALUES (?,?,?,'auth.verification_delivery_failed')",
    )
      .bind(id(), tenantId, result.response.user.id)
      .run();
  }
  return c.json(registrationReply(data.email), 201);
});

// Keep the auth surface small. All account creation goes through tenant provisioning above.
const authPaths = new Set([
  '/verify-email',
  '/send-verification-email',
  '/sign-in/email',
  '/sign-out',
  '/get-session',
  '/request-password-reset',
  '/reset-password',
  '/change-password',
  '/update-user',
]);
app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
  const path = c.req.path.slice('/api/auth'.length);
  if (!authPaths.has(path) && !path.startsWith('/reset-password/'))
    fail(404, 'Ruta de autenticación no disponible.');
  if (verificationMode(c.env) && path !== '/sign-out') {
    const reject = () =>
      fail(
        403,
        'Esta cuenta no está autorizada para la comprobación.',
        'VERIFICATION_ACCESS_REQUIRED',
      );
    const raw =
      c.req.method === 'POST'
        ? await c.req.raw
            .clone()
            .json()
            .catch(() => null)
        : null;
    const data =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    if (
      ['/sign-in/email', '/send-verification-email', '/request-password-reset'].includes(path) &&
      !verificationEmailAllowed(c.env, data.email)
    )
      reject();
    if (path === '/verify-email' && !verificationTokenAllowed(c.env, c.req.query('token')))
      reject();
    if (path === '/reset-password' || path.startsWith('/reset-password/')) {
      const token = path.startsWith('/reset-password/')
        ? path.slice('/reset-password/'.length)
        : data.token || c.req.query('token');
      if (typeof token !== 'string' || !token || token.length > 512) reject();
      const target = await c.env.DB.prepare(
        'SELECT u.email FROM verification v JOIN user u ON u.id=v.value WHERE v.identifier=?',
      )
        .bind('reset-password:' + token)
        .first<{ email: string }>();
      if (!target || !verificationEmailAllowed(c.env, target.email)) reject();
    }
  }
  if (restrictedStaging(c.env) && path !== '/sign-out') {
    const reject = () =>
      fail(403, 'Entorno de pruebas restringido al operador.', 'STAGING_ACCESS_RESTRICTED');
    const authSession = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
    if (authSession && !stagingEmailAllowed(c.env, authSession.user.email)) reject();
    const raw =
      c.req.method === 'POST'
        ? await c.req.raw
            .clone()
            .json()
            .catch(() => null)
        : null;
    const data =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    if (
      ['/sign-in/email', '/send-verification-email', '/request-password-reset'].includes(path) &&
      !stagingEmailAllowed(c.env, data.email)
    )
      reject();
    if (path === '/verify-email' && !stagingVerificationAllowed(c.env, c.req.query('token')))
      reject();
    if (path === '/reset-password' || path.startsWith('/reset-password/')) {
      const token = path.startsWith('/reset-password/')
        ? path.slice('/reset-password/'.length)
        : data.token || c.req.query('token');
      if (typeof token !== 'string' || !token || token.length > 512) reject();
      const target = await c.env.DB.prepare(
        'SELECT u.email FROM verification v JOIN user u ON u.id=v.value WHERE v.identifier=?',
      )
        .bind('reset-password:' + token)
        .first<{ email: string }>();
      if (!target || !stagingEmailAllowed(c.env, target.email)) reject();
    }
  }
  await rateLimit(
    c,
    `auth:${path === '/sign-in/email' ? 'signin' : path.startsWith('/reset-password') ? 'reset' : path}`,
    path === '/sign-in/email' ? 20 : path === '/get-session' ? 180 : 12,
    60,
  );
  if (
    ['/sign-in/email', '/send-verification-email', '/request-password-reset'].includes(path) &&
    c.req.method === 'POST'
  ) {
    const input = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
    const email =
      input && typeof input === 'object' && !Array.isArray(input)
        ? (input as Record<string, unknown>).email
        : undefined;
    if (typeof email === 'string' && z.email().safeParse(email.trim()).success) {
      if (path === '/sign-in/email') await limitSignInAccount(c, email);
      else
        await reserveAuthMail(
          c,
          path === '/request-password-reset' ? 'reset' : 'verification',
          email,
        );
    }
  }
  if (path === '/send-verification-email') {
    // Recipient limits are independent of IP and reserved with the global mail budget above.
    if (!mailAvailable(c.env))
      fail(503, 'La activación requiere configurar el envío de correo.', 'EMAIL_NOT_CONFIGURED');
  }
  if (
    path === '/request-password-reset' &&
    c.env.ENVIRONMENT !== 'development' &&
    !(c.env.EMAIL_API_URL && c.env.EMAIL_API_TOKEN && c.env.EMAIL_FROM)
  )
    fail(
      503,
      'La recuperación de contraseña requiere configurar el envío de correo.',
      'EMAIL_NOT_CONFIGURED',
    );
  let request = c.req.raw;
  if (path === '/change-password' && c.req.method === 'POST') {
    try {
      request = await passwordChangeBody(request);
    } catch {
      fail(400, 'JSON inválido.');
    }
  }
  const response = await createAuth(c.env).handler(request);
  return path === '/sign-in/email' ? normalizeSignInFailure(response) : response;
});
app.get('/api/dev/mail', async (c) => {
  if (c.env.ENVIRONMENT !== 'development' || !isLoopback(new URL(c.req.url).hostname))
    fail(404, 'No disponible.');
  const rows = await c.env.DB.prepare(
    "SELECT id,recipient,url,created_at AS createdAt FROM dev_mail WHERE created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 minutes') ORDER BY created_at DESC LIMIT 10",
  ).all();
  return c.json({ messages: rows.results });
});
app.get('/api/me', async (c) => {
  const current = await principal(c);
  return c.json({
    user: current.user,
    tenant: tenantJson(current.tenant),
    membership: current.membership,
    subscription: current.subscription,
  });
});
app.get('/api/tenant', async (c) => c.json({ tenant: tenantJson((await principal(c)).tenant) }));
const tenantPatch = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .min(3)
      .max(80)
      .optional(),
    phone: phoneSchema.optional(),
    ruc: z.union([z.literal(''), z.string().regex(/^\d{11}$/)]).optional(),
    senderAddress: z.string().trim().max(300).optional(),
    legalName: z.string().trim().max(160).optional(),
    retentionDays: z.number().int().min(30).max(1825).optional(),
    enabledCarriers: z.array(z.string().max(80)).max(30).optional(),
    fulfillment: fulfillmentSchema.optional(),
    publicEmail: z.union([z.literal(''), z.email().max(254)]).optional(),
    showPublicAddress: z.boolean().optional(),
    reminders: reminderSettingsSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'No hay cambios para guardar.');
app.patch('/api/tenant', async (c) => {
  const current = await authorize(c, undefined, true);
  const data = await body(c, tenantPatch);
  if (data.fulfillment) {
    const coverageError = deliveryCoverageUpdateError(
      data.fulfillment.delivery.zones,
      tenantFulfillment(current.tenant).delivery.zones,
    );
    if (coverageError) fail(422, coverageError, 'DELIVERY_ZONE_INVALID');
  }
  if (data.enabledCarriers) {
    const active = (
      await c.env.DB.prepare('SELECT id FROM carriers WHERE active=1').all<{ id: string }>()
    ).results.map((row) => row.id);
    if (
      new Set(data.enabledCarriers).size !== data.enabledCarriers.length ||
      data.enabledCarriers.some((carrier) => !active.includes(carrier))
    )
      fail(422, 'Selecciona transportistas activos.');
  }
  const mergedFulfillment = data.fulfillment || tenantFulfillment(current.tenant);
  const mergedCarriers =
    data.enabledCarriers || (JSON.parse(current.tenant.enabled_carriers) as string[]);
  if (
    !mergedCarriers.length &&
    (!mergedFulfillment.delivery.enabled ||
      !enabledDeliveryZones(mergedFulfillment.delivery.zones).length)
  )
    fail(422, 'Habilita al menos un transportista o delivery con cobertura.');
  const mapping: Record<string, string> = {
    name: 'name',
    slug: 'slug',
    phone: 'phone',
    ruc: 'ruc',
    senderAddress: 'sender_address',
    legalName: 'legal_name',
    retentionDays: 'retention_days',
    enabledCarriers: 'enabled_carriers',
    fulfillment: 'fulfillment_settings',
    publicEmail: 'public_email',
    showPublicAddress: 'public_address_enabled',
    reminders: 'reminder_settings',
  };
  const entries = Object.entries(data);
  const values = entries.map(([key, value]) =>
    ['enabledCarriers', 'fulfillment', 'reminders'].includes(key)
      ? JSON.stringify(value)
      : typeof value === 'boolean'
        ? Number(value)
        : (value as string | number),
  );
  await c.env.DB.prepare(
    `UPDATE tenants SET ${entries.map(([key]) => `${mapping[key]}=?`).join(',')}${data.retentionDays !== undefined && data.retentionDays !== current.tenant.retention_days ? ',retention_enabled=0,retention_approved_at=NULL' : ''} WHERE id=?`,
  )
    .bind(...values, current.tenant.id)
    .run();
  await audit(c, 'tenant.update', current.tenant.id, { fields: entries.map(([key]) => key) });
  return c.json({
    tenant: tenantJson(
      (await c.env.DB.prepare('SELECT * FROM tenants WHERE id=?')
        .bind(current.tenant.id)
        .first<TenantRow>())!,
    ),
  });
});
app.post('/api/tenant/logo', async (c) => {
  const current = await authorize(c, undefined, true);
  await rateLimit(c, `logo:${current.tenant.id}`, 10, 3600);
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0 || file.size > 2 * 1024 * 1024)
    fail(422, 'Sube un PNG, JPG o WebP de hasta 2 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      ? 'image/png'
      : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        ? 'image/jpeg'
        : String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
          ? 'image/webp'
          : null;
  if (!mime || file.type !== mime) fail(422, 'Formato de imagen no permitido.');
  const key = `logos/${current.tenant.id}/${id()}`;
  if (!(await replaceLogo(c.env, current.tenant.id, current.tenant.logo_key, key, bytes, mime)))
    fail(409, 'El logo cambió durante la carga. Vuelve a intentarlo.');
  await audit(c, 'tenant.logo_update', current.tenant.id);
  return c.json({
    logoUrl: `/api/logos/${current.tenant.id}`,
    tenant: tenantJson({ ...current.tenant, logo_key: key }),
  });
});
app.get('/api/logos/:tenantId', async (c) => {
  const tenant = await c.env.DB.prepare('SELECT logo_key FROM tenants WHERE id=? AND active=1')
    .bind(c.req.param('tenantId'))
    .first<{ logo_key: string | null }>();
  if (!tenant?.logo_key) fail(404, 'Logo no encontrado.');
  const object = await getLogo(c.env, tenant.logo_key);
  if (!object) fail(404, 'Logo no encontrado.');
  c.header('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
  c.header('Content-Disposition', 'inline');
  c.header('Cache-Control', 'public, max-age=300');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(object.body);
});
app.get('/api/catalog/carriers', async (c) => {
  const current = await principal(c);
  if (c.req.query('scope') === 'history') {
    await authorize(c, 'shipments:read');
    return c.json({ carriers: await shipmentCarrierFilters(c.env, current.tenant.id) });
  }
  if (c.req.query('scope') === 'configuration') {
    await authorize(c, undefined, true);
    return c.json({ carriers: await configurableCarriers(c.env, current.tenant.id) });
  }
  return c.json({ carriers: await getCarriers(c.env, undefined, false, current.tenant.id) });
});
app.get('/api/catalog', async (c) => {
  const current = await principal(c);
  return c.json({
    carriers: await getCarriers(c.env, undefined, false, current.tenant.id),
    ...(await agencyPage(c, undefined, false, false, undefined, current.tenant.id)),
  });
});
registerFulfillment(app);
registerOperations(app);
registerManualSubscriptions(app, { authorize, superadmin, body, rateLimit });
registerTenantCatalog(app, { authorize, body, rateLimit });
registerHistoricalCatalogPublication(app, { superadmin, body, rateLimit });
registerLegalAcceptance(app);
registerPrivacy(app);

app.get('/api/shipments', async (c) => {
  const current = await authorize(c, 'shipments:read');
  const filters = shipmentFilters(c, current.tenant.id);
  const page = Math.floor(Math.max(1, Math.min(100000, Number(c.req.query('page')) || 1)));
  const pageSize = Math.floor(Math.max(1, Math.min(1000, Number(c.req.query('pageSize')) || 1000)));
  const result = await c.env.DB.prepare(
    `${shipmentContactSelect} WHERE ${filters.where} ORDER BY ${filters.order} LIMIT ? OFFSET ?`,
  )
    .bind(...filters.values, ...filters.orderValues, pageSize, (page - 1) * pageSize)
    .all<{ deliveryMethod?: string; deliveryPublicHoursJson?: string | null; [key: string]: unknown }>();
  const total = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM shipments s LEFT JOIN agencies a ON a.id=s.agency_id WHERE ${filters.where}`,
  )
    .bind(...filters.values)
    .first<{ total: number }>();
  const shipments = result.results.map((row) => {
    const { deliveryPublicHoursJson: _storedHours, ...safe } = row;
    const hours = savedDeliveryHours(row);
    return { ...safe, ...(hours ? { deliveryPublicHours: hours } : {}) };
  });
  return c.json({ shipments, total: total!.total, page, pageSize });
});
app.post('/api/shipments/:id/spam', async (c) => {
  const current = await authorize(c, 'shipments:write', true);
  const data = await body(
    c,
    z.object({ confirm: z.literal(true), reason: z.string().trim().min(10).max(300) }).strict(),
  );
  const shipment = await c.env.DB.prepare('SELECT id FROM shipments WHERE id=? AND tenant_id=?')
    .bind(c.req.param('id'), current.tenant.id)
    .first();
  if (!shipment) fail(404, 'El registro no está disponible.');
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO quota_adjustments(shipment_id,tenant_id,actor_id,month,reason) VALUES (?,?,?,strftime('%Y-%m','now','-5 hours'),?)",
    ).bind(c.req.param('id'), current.tenant.id, current.user.id, data.reason),
    c.env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'shipment.spam_refund',?,?)",
    ).bind(
      id(),
      current.tenant.id,
      current.user.id,
      c.req.param('id'),
      JSON.stringify({ source: 'admin_review', refunded: 1 }),
    ),
  ]);
  return c.json({ refunded: true });
});

app.post('/api/shipments/bulk-status', async (c) => {
  const current = await authorize(c, 'shipments:write');
  const data = await body(
    c,
    z
      .object({ ids: z.array(z.string().min(1).max(100)).min(1).max(100), status: statusSchema })
      .strict(),
  );
  const ids = [...new Set(data.ids)];
  const encodedIds = JSON.stringify(ids);
  const placeholders = 'SELECT value FROM json_each(?)';
  // Recheck all IDs inside the write transaction so a concurrent deletion cannot leave a partial lot.
  const allOwned = `(SELECT COUNT(*) FROM shipments WHERE tenant_id=? AND id IN (${placeholders}))=?`;
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE shipments SET status=?,updated_at=? WHERE tenant_id=? AND id IN (${placeholders}) AND ${allOwned} RETURNING id`,
    ).bind(
      data.status,
      now(),
      current.tenant.id,
      encodedIds,
      current.tenant.id,
      encodedIds,
      ids.length,
    ),
    c.env.DB.prepare(
      `INSERT INTO audit_events(id,tenant_id,actor_id,action,metadata) SELECT ?,?,?,'shipment.bulk_status',? WHERE ${allOwned}`,
    ).bind(
      id(),
      current.tenant.id,
      current.user.id,
      JSON.stringify({ ids, status: data.status }),
      current.tenant.id,
      encodedIds,
      ids.length,
    ),
  ]);
  if (updated.results.length !== ids.length) fail(404, 'Uno o más registros no están disponibles.');
  return c.json({ updated: ids.length });
});
app.get('/api/shipments/:id', async (c) => {
  const current = await authorize(c, 'shipments:read');
  const shipment = await c.env.DB.prepare(`${shipmentSelect} WHERE s.tenant_id=? AND s.id=?`)
    .bind(current.tenant.id, c.req.param('id'))
    .first();
  if (!shipment) fail(404, 'Registro no encontrado.');
  return c.json({ shipment });
});
app.patch('/api/shipments/:id', async (c) => {
  const current = await authorize(c, 'shipments:write');
  const data = await body(
    c,
    shipmentFields
      .omit({ deliveryMethod: true })
      .partial()
      .extend({ status: statusSchema.optional() })
      .strict()
      .refine((value) => Object.keys(value).length > 0, 'No hay cambios.'),
  );
  const original = await c.env.DB.prepare(`${shipmentSelect} WHERE s.tenant_id=? AND s.id=?`)
    .bind(current.tenant.id, c.req.param('id'))
    .first<Record<string, unknown>>();
  if (!original) fail(404, 'Registro no encontrado.');
  const merged = { ...original, ...data } as z.infer<typeof shipmentFields>;
  if (merged.deliveryMethod === 'delivery' && (data.documentType || data.documentNumber))
    fail(
      422,
      'El delivery no solicita documento del destinatario.',
      'RECIPIENT_DOCUMENT_NOT_ALLOWED',
    );
  // Preserve ordinary edits of legacy records, but do not let an explicit change
  // remove the recipient document or bypass the selected carrier's document policy.
  const documentPolicyChanged = ['documentType', 'documentNumber', 'carrierId', 'agencyId'].some(
    (key) => key in data && data[key as keyof typeof data] !== original[key],
  );
  validDocument(merged, documentPolicyChanged);
  const fulfillmentChanged = [
    'scheduledDate',
    'carrierId',
    'agencyId',
    'department',
    'province',
    'district',
    'deliveryZoneId',
    'deliveryAddress',
    'deliveryReference',
  ].some((key) => key in data);
  let deliveryFeeCents: number | null | undefined;
  if (fulfillmentChanged) {
    if (merged.scheduledDate) {
      const fee = await validateFulfillment(c, current.tenant, merged);
      if ('deliveryZoneId' in data) deliveryFeeCents = fee.internal;
    } else {
      // Historical records retain their nullable schedule until explicitly scheduled.
      await validateAgency(c, current.tenant, merged);
      if (data.deliveryZoneId || data.deliveryAddress || data.deliveryReference)
        fail(422, 'El registro utiliza agencia.');
    }
  }
  const columns: Record<string, string> = {
    recipientName: 'recipient_name',
    phone: 'phone',
    documentType: 'document_type',
    documentNumber: 'document_number',
    department: 'department',
    province: 'province',
    district: 'district',
    carrierId: 'carrier_id',
    agencyId: 'agency_id',
    notes: 'notes',
    status: 'status',
    scheduledDate: 'scheduled_date',
    deliveryZoneId: 'delivery_zone_id',
    deliveryAddress: 'delivery_address',
    deliveryReference: 'delivery_reference',
    deliveryFeeCents: 'delivery_fee_cents',
  };
  const entries = Object.entries(data) as [string, string | number | null][];
  if (deliveryFeeCents !== undefined) entries.push(['deliveryFeeCents', deliveryFeeCents]);
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE shipments SET ${entries.map(([key]) => `${columns[key]}=?`).join(',')},updated_at=? WHERE tenant_id=? AND id=?`,
    ).bind(...entries.map(([, value]) => value), now(), current.tenant.id, c.req.param('id')),
    c.env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'shipment.update',?,?)",
    ).bind(
      id(),
      current.tenant.id,
      current.user.id,
      c.req.param('id'),
      JSON.stringify({ fields: entries.map(([key]) => key) }),
    ),
  ]);
  return c.json({
    shipment: await c.env.DB.prepare(`${shipmentSelect} WHERE s.tenant_id=? AND s.id=?`)
      .bind(current.tenant.id, c.req.param('id'))
      .first(),
  });
});
app.delete('/api/shipments/:id', async (c) => {
  const current = await authorize(c, undefined, true);
  const owned = await c.env.DB.prepare('SELECT id FROM shipments WHERE tenant_id=? AND id=?')
    .bind(current.tenant.id, c.req.param('id'))
    .first();
  if (!owned) fail(404, 'Registro no encontrado.');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM shipments WHERE tenant_id=? AND id=?').bind(
      current.tenant.id,
      c.req.param('id'),
    ),
    c.env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id) VALUES (?,?,?,'shipment.delete',?)",
    ).bind(id(), current.tenant.id, current.user.id, c.req.param('id')),
  ]);
  return c.json({ deleted: true });
});
app.get('/api/dashboard', async (c) => {
  const current = await authorize(c, 'shipments:read');
  const counts: Record<string, number> = {
    recibido: 0,
    preparacion: 0,
    empaquetado: 0,
    despachado: 0,
    cancelado: 0,
    total: 0,
  };
  // Independent reads share one D1 batch, reducing round trips and keeping one read snapshot.
  const [grouped, byCarrier, recent, upcoming] = await c.env.DB.batch([
    c.env.DB.prepare(
      'SELECT status,COUNT(*) AS count FROM shipments WHERE tenant_id=? GROUP BY status',
    ).bind(current.tenant.id),
    c.env.DB.prepare(
      "SELECT CASE WHEN s.delivery_method='delivery' THEN 'Delivery propio' ELSE COALESCE(s.carrier_name_snapshot,c.name) END AS name,COUNT(*) AS count FROM shipments s LEFT JOIN carriers c ON c.id=s.carrier_id WHERE s.tenant_id=? GROUP BY s.delivery_method,c.id,COALESCE(s.carrier_name_snapshot,c.name) ORDER BY count DESC",
    ).bind(current.tenant.id),
    c.env.DB.prepare(
      `${shipmentSummarySelect} WHERE s.tenant_id=? ORDER BY s.created_at DESC LIMIT 5`,
    ).bind(current.tenant.id),
    c.env.DB.prepare(
      `${shipmentSummarySelect} WHERE s.tenant_id=? AND s.scheduled_date>=date('now','-5 hours') AND s.status NOT IN ('despachado','cancelado') ORDER BY s.scheduled_date,s.created_at LIMIT 10`,
    ).bind(current.tenant.id),
  ]);
  for (const item of grouped.results) {
    const row = item as { status: string; count: number };
    counts[row.status] = row.count;
    counts.total += row.count;
  }
  return c.json({
    counts,
    byCarrier: byCarrier.results,
    recent: recent.results,
    upcoming: upcoming.results,
  });
});
app.get('/api/statistics', async (c) => {
  const current = await authorize(c, 'statistics:read');
  await feature(c, 'statistics');
  const daily = await c.env.DB.prepare(
    "SELECT date(created_at,'-5 hours') AS date,COUNT(*) AS count FROM shipments WHERE tenant_id=? AND created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days') GROUP BY date(created_at,'-5 hours') ORDER BY date",
  )
    .bind(current.tenant.id)
    .all();
  return c.json({ daily: daily.results });
});
app.post('/api/labels', async (c) => {
  const current = await authorize(c, 'labels:print');
  await feature(c, 'labels');
  const data = await body(
    c,
    z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(100) }).strict(),
  );
  const ids = [...new Set(data.ids)];
  const result = await c.env.DB.prepare(
    `${shipmentSelect} WHERE s.tenant_id=? AND s.id IN (SELECT value FROM json_each(?)) ORDER BY s.created_at DESC`,
  )
    .bind(current.tenant.id, JSON.stringify(ids))
    .all();
  if (result.results.length !== ids.length) fail(404, 'Uno o más registros no están disponibles.');
  await audit(c, 'shipment.labels', undefined, { count: ids.length });
  c.header('Cache-Control', 'private, no-store');
  const paths = await labelTrackingLinks(c.env, current, ids);
  return c.json({
    tenant: tenantJson(current.tenant),
    shipments: result.results.map((row) => ({
      ...row,
      documentType: row.deliveryMethod === 'delivery' ? null : row.documentType,
      documentNumber: row.deliveryMethod === 'delivery' ? null : row.documentNumber,
      publicTrackingPath: paths.get(String(row.id)) ?? null,
    })),
    canManageTracking:
      c.env.TRACKING_PUBLIC_ENABLED === 'true' &&
      current.subscription.plan === 'pro' &&
      current.membership.permissions.includes('shipments:write'),
    disclaimer: 'No es una guía oficial de transporte.',
  });
});
app.get('/api/exports/shipments.csv', async (c) => {
  const current = await authorize(c, 'exports:read');
  await feature(c, 'exports');
  const filters = shipmentFilters(c, current.tenant.id);
  const rows = await c.env.DB.prepare(
    `${shipmentSelect} WHERE ${filters.where} ORDER BY ${filters.order} LIMIT 10000`,
  )
    .bind(...filters.values, ...filters.orderValues)
    .all<Record<string, unknown>>();
  const columns = [
    'reference',
    'recipientName',
    'phone',
    'documentType',
    'documentNumber',
    'department',
    'province',
    'district',
    'carrierName',
    'agencyName',
    'deliveryMethod',
    'scheduledDate',
    'deliveryAddress',
    'deliveryReference',
    'deliveryFeeCents',
    'notes',
    'status',
    'createdAt',
  ];
  const cell = (value: unknown) => {
    let text = String(value ?? '');
    if (/^[\u0000-\u0020]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv =
    '\uFEFF' +
    [
      columns.map(cell).join(','),
      ...rows.results.map((row) =>
        columns
          .map((column) =>
            cell(
              column === 'carrierName' && row.deliveryMethod === 'delivery'
                ? 'Delivery'
                : row[column],
            ),
          )
          .join(','),
      ),
    ].join('\r\n');
  await audit(c, 'shipment.export', undefined, { count: rows.results.length, format: 'csv' });
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="rutanova-envios.csv"');
  return c.body(csv);
});

registerManagement(app);
registerProductionRoutes(app);
registerLogistics(app);
registerTracking(app);
app.notFound((c) => c.json({ error: 'Ruta no encontrada.' }, 404));
export { app };
export default {
  fetch: async (request: Request, env: Env, context: ExecutionContext) => {
    const denied = await stagingGate(request, env);
    if (denied) return denied;
    const url = new URL(request.url);
    const response =
      !url.pathname.startsWith('/api/') && env.ASSETS
        ? await env.ASSETS.fetch(request)
        : await app.fetch(request, env, context);
    return privateStagingResponse(response, env, request);
  },
  scheduled: (event: ScheduledEvent, env: Env, context: ExecutionContext) =>
    context.waitUntil(maintenance(env, event.scheduledTime)),
};

async function maintenance(env: Env, now = Date.now()) {
  await runMaintenance(env);
  await runReminders(env, now);
}
