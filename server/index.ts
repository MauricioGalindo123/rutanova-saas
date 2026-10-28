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
  statusSchema,
  superadmin,
  tenantJson,
} from './lib';
import type { AppContext } from './lib';
import type { AppEnvironment, Env, TenantRow } from './types';
import { registerManagement } from './management';

const app = new Hono<AppEnvironment>();
app.use('/api/*', secureHeaders());
app.use(
  '/api/*',
  cors({
    origin: (origin, c) => (allowedOrigins(c.env).includes(origin) ? origin : ''),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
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
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin');
    if (
      (origin && !allowedOrigins(c.env).includes(origin)) ||
      c.req.header('sec-fetch-site') === 'cross-site'
    )
      fail(403, 'Origen no autorizado.');
  }
  await next();
});
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse();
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
  if (message.includes('UNIQUE constraint'))
    return c.json({ error: 'Ya existe un registro con esos datos.', code: 'CONFLICT' }, 409);
  if (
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
  })
  .strict();
app.post('/api/register', async (c) => {
  await rateLimit(c, 'register', 10, 3600);
  const data = await body(c, registerSchema);
  const auth = createAuth(c.env);
  const result = await auth.api.signUpEmail({
    body: { name: data.name, email: data.email, password: data.password },
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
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
      c.env.DB.prepare('INSERT INTO tenants(id,name,slug,phone,ruc) VALUES (?,?,?,?,?)').bind(
        tenantId,
        data.businessName,
        slug,
        data.phone,
        data.ruc || null,
      ),
      c.env.DB.prepare("INSERT INTO subscriptions(tenant_id,plan_id) VALUES (?,'gratis')").bind(
        tenantId,
      ),
      c.env.DB.prepare(
        "INSERT INTO memberships(id,tenant_id,user_id,role) VALUES (?,?,?,'admin')",
      ).bind(id(), tenantId, result.response.user.id),
      c.env.DB.prepare(
        "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id) VALUES (?,?,?,'tenant.register',?)",
      ).bind(id(), tenantId, result.response.user.id, tenantId),
    ]);
  } catch (error) {
    // Auth and D1 provisioning cannot share a transaction; compensate without exposing an orphan account.
    await c.env.DB.prepare('DELETE FROM user WHERE id=?').bind(result.response.user.id).run();
    throw error;
  }
  for (const cookie of result.headers.getSetCookie())
    c.header('Set-Cookie', cookie, { append: true });
  const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE id=?')
    .bind(tenantId)
    .first<TenantRow>();
  const plan = await c.env.DB.prepare(
    "SELECT monthly_limit,price FROM plans WHERE id='gratis'",
  ).first<{ monthly_limit: number; price: number }>();
  return c.json(
    {
      user: { id: result.response.user.id, name: data.name, email: data.email, role: 'user' },
      tenant: tenantJson(tenant!),
      membership: { role: 'admin', permissions },
      subscription: {
        plan: 'gratis',
        monthlyLimit: plan!.monthly_limit,
        price: plan!.price,
        used: 0,
      },
    },
    201,
  );
});

// Keep the auth surface small. All account creation goes through tenant provisioning above.
const authPaths = new Set([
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
  await rateLimit(
    c,
    `auth:${path === '/sign-in/email' ? 'signin' : path.startsWith('/reset-password') ? 'reset' : path}`,
    path === '/sign-in/email' ? 20 : path === '/get-session' ? 180 : 12,
    60,
  );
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
  return createAuth(c.env).handler(c.req.raw);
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
    enabledCarriers: z.array(z.string().max(80)).min(1).max(30).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'No hay cambios para guardar.');
app.patch('/api/tenant', async (c) => {
  const current = await authorize(c, undefined, true);
  const data = await body(c, tenantPatch);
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
  const mapping: Record<string, string> = {
    name: 'name',
    slug: 'slug',
    phone: 'phone',
    ruc: 'ruc',
    senderAddress: 'sender_address',
    legalName: 'legal_name',
    retentionDays: 'retention_days',
    enabledCarriers: 'enabled_carriers',
  };
  const entries = Object.entries(data);
  const values = entries.map(([key, value]) =>
    key === 'enabledCarriers' ? JSON.stringify(value) : (value as string | number),
  );
  await c.env.DB.prepare(
    `UPDATE tenants SET ${entries.map(([key]) => `${mapping[key]}=?`).join(',')} WHERE id=?`,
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
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
  try {
    await c.env.DB.prepare('UPDATE tenants SET logo_key=? WHERE id=?')
      .bind(key, current.tenant.id)
      .run();
  } catch (error) {
    await c.env.FILES.delete(key);
    throw error;
  }
  if (current.tenant.logo_key) await c.env.FILES.delete(current.tenant.logo_key);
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
  const object = await c.env.FILES.get(tenant.logo_key);
  if (!object) fail(404, 'Logo no encontrado.');
  c.header('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
  c.header('Content-Disposition', 'inline');
  c.header('Cache-Control', 'public, max-age=300');
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(object.body);
});
app.get('/api/catalog', async (c) => {
  await principal(c);
  return c.json(await catalog(c.env));
});
app.get('/api/public/:slug', async (c) => {
  await rateLimit(c, 'public-catalog', 180, 60);
  const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE slug=? AND active=1')
    .bind(c.req.param('slug'))
    .first<TenantRow>();
  if (!tenant) fail(404, 'El formulario no está disponible.');
  return c.json({
    tenant: {
      name: tenant.name,
      slug: tenant.slug,
      phone: tenant.phone,
      logoUrl: tenant.logo_key ? `/api/logos/${tenant.id}` : null,
    },
    ...(await catalog(c.env, JSON.parse(tenant.enabled_carriers))),
  });
});

const shipmentFields = z.object({
  recipientName: z.string().trim().min(3).max(140),
  phone: phoneSchema,
  documentType: z.enum(['', 'DNI', 'CE', 'PASAPORTE', 'RUC']).optional(),
  documentNumber: z
    .string()
    .trim()
    .max(20)
    .regex(/^[a-zA-Z0-9-]*$/)
    .optional(),
  department: z.string().trim().min(2).max(100),
  province: z.string().trim().min(2).max(100),
  district: z.string().trim().min(2).max(100),
  carrierId: z.string().min(1).max(80),
  agencyId: z.string().min(1).max(100),
  notes: z.string().trim().max(1000).optional(),
});
function validDocument(data: { documentType?: string | null; documentNumber?: string | null }) {
  if (Boolean(data.documentType) !== Boolean(data.documentNumber))
    fail(422, 'Completa el tipo y número de documento.');
  if (data.documentType === 'DNI' && !/^\d{8}$/.test(data.documentNumber || ''))
    fail(422, 'El DNI debe tener 8 dígitos.');
  if (data.documentType === 'RUC' && !/^\d{11}$/.test(data.documentNumber || ''))
    fail(422, 'El RUC debe tener 11 dígitos.');
}
async function validateAgency(
  c: AppContext,
  tenant: TenantRow,
  data: {
    carrierId: string;
    agencyId: string;
    department: string;
    province: string;
    district: string;
  },
) {
  if (!(JSON.parse(tenant.enabled_carriers) as string[]).includes(data.carrierId))
    fail(422, 'Transportista no habilitado.');
  const agency = await c.env.DB.prepare(
    'SELECT a.department,a.province,a.district FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=? AND a.carrier_id=? AND a.active=1 AND c.active=1',
  )
    .bind(data.agencyId, data.carrierId)
    .first<{ department: string; province: string; district: string }>();
  if (
    !agency ||
    agency.department !== data.department ||
    agency.province !== data.province ||
    agency.district !== data.district
  )
    fail(422, 'La agencia no corresponde al transportista o ubicación seleccionados.');
}
app.post('/api/public/:slug/shipments', async (c) => {
  const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE slug=? AND active=1')
    .bind(c.req.param('slug'))
    .first<TenantRow>();
  if (!tenant) fail(404, 'El formulario no está disponible.');
  const data = await body(
    c,
    shipmentFields
      .extend({ privacyAccepted: z.literal(true), website: z.literal('').optional() })
      .strict(),
  );
  validDocument(data);
  const key = c.req.header('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9_-]{16,100}$/.test(key))
    fail(422, 'Se requiere una clave de reintento válida.', 'IDEMPOTENCY_REQUIRED');
  const requestHash = await hash(JSON.stringify(data));
  const existing = await c.env.DB.prepare(
    'SELECT id,reference,status,request_hash FROM shipments WHERE tenant_id=? AND idempotency_key=?',
  )
    .bind(tenant.id, key)
    .first<{ id: string; reference: string; status: string; request_hash: string }>();
  if (existing) {
    if (existing.request_hash !== requestHash)
      fail(409, 'La clave de reintento ya corresponde a otros datos.', 'IDEMPOTENCY_CONFLICT');
    return c.json({
      shipment: { id: existing.id, reference: existing.reference, status: existing.status },
    });
  }
  await rateLimit(c, `public-submit:${tenant.id}`, 120, 3600);
  await validateAgency(c, tenant, data);
  const shipmentId = id();
  const reference = `RN-${id().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
  // INSERT SELECT skips the quota trigger for a concurrent retry that has already committed.
  await c.env.DB.prepare(
    `INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,document_type,document_number,department,province,district,carrier_id,agency_id,notes,privacy_version,idempotency_key,request_hash)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM shipments WHERE tenant_id=? AND idempotency_key=?)`,
  )
    .bind(
      shipmentId,
      tenant.id,
      reference,
      data.recipientName,
      data.phone,
      data.documentType || null,
      data.documentNumber || null,
      data.department,
      data.province,
      data.district,
      data.carrierId,
      data.agencyId,
      data.notes || '',
      '2026-10-28-draft',
      key,
      requestHash,
      tenant.id,
      key,
    )
    .run();
  const saved = await c.env.DB.prepare(
    'SELECT id,reference,status,request_hash FROM shipments WHERE tenant_id=? AND idempotency_key=?',
  )
    .bind(tenant.id, key)
    .first<{ id: string; reference: string; status: string; request_hash: string }>();
  if (saved!.request_hash !== requestHash)
    fail(409, 'La clave de reintento ya corresponde a otros datos.', 'IDEMPOTENCY_CONFLICT');
  return c.json(
    { shipment: { id: saved!.id, reference: saved!.reference, status: saved!.status } },
    saved!.id === shipmentId ? 201 : 200,
  );
});

app.get('/api/shipments', async (c) => {
  const current = await authorize(c, 'shipments:read');
  const filters = shipmentFilters(c, current.tenant.id);
  const page = Math.floor(Math.max(1, Math.min(100000, Number(c.req.query('page')) || 1)));
  const pageSize = Math.floor(Math.max(1, Math.min(1000, Number(c.req.query('pageSize')) || 1000)));
  const result = await c.env.DB.prepare(
    `${shipmentSelect} WHERE ${filters.where} ORDER BY ${filters.order} LIMIT ? OFFSET ?`,
  )
    .bind(...filters.values, pageSize, (page - 1) * pageSize)
    .all();
  const total = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total FROM shipments s WHERE ${filters.where}`,
  )
    .bind(...filters.values)
    .first<{ total: number }>();
  return c.json({ shipments: result.results, total: total!.total, page, pageSize });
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
  const placeholders = ids.map(() => '?').join(',');
  const owned = await c.env.DB.prepare(
    `SELECT id FROM shipments WHERE tenant_id=? AND id IN (${placeholders})`,
  )
    .bind(current.tenant.id, ...ids)
    .all();
  if (owned.results.length !== ids.length) fail(404, 'Uno o más registros no están disponibles.');
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE shipments SET status=?,updated_at=? WHERE tenant_id=? AND id IN (${placeholders})`,
    ).bind(data.status, now(), current.tenant.id, ...ids),
    c.env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,metadata) VALUES (?,?,?,'shipment.bulk_status',?)",
    ).bind(id(), current.tenant.id, current.user.id, JSON.stringify({ ids, status: data.status })),
  ]);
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
  validDocument(merged);
  if (['carrierId', 'agencyId', 'department', 'province', 'district'].some((key) => key in data))
    await validateAgency(c, current.tenant, merged);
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
  };
  const entries = Object.entries(data);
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
  const grouped = await c.env.DB.prepare(
    'SELECT status,COUNT(*) AS count FROM shipments WHERE tenant_id=? GROUP BY status',
  )
    .bind(current.tenant.id)
    .all<{ status: string; count: number }>();
  for (const row of grouped.results) {
    counts[row.status] = row.count;
    counts.total += row.count;
  }
  const byCarrier = await c.env.DB.prepare(
    'SELECT c.name,COUNT(*) AS count FROM shipments s JOIN carriers c ON c.id=s.carrier_id WHERE s.tenant_id=? GROUP BY c.id,c.name ORDER BY count DESC',
  )
    .bind(current.tenant.id)
    .all();
  const recent = await c.env.DB.prepare(
    `${shipmentSelect} WHERE s.tenant_id=? ORDER BY s.created_at DESC LIMIT 5`,
  )
    .bind(current.tenant.id)
    .all();
  return c.json({ counts, byCarrier: byCarrier.results, recent: recent.results });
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
    `${shipmentSelect} WHERE s.tenant_id=? AND s.id IN (${ids.map(() => '?').join(',')}) ORDER BY s.created_at DESC`,
  )
    .bind(current.tenant.id, ...ids)
    .all();
  if (result.results.length !== ids.length) fail(404, 'Uno o más registros no están disponibles.');
  await audit(c, 'shipment.labels', undefined, { count: ids.length });
  return c.json({
    tenant: tenantJson(current.tenant),
    shipments: result.results,
    disclaimer: 'Etiqueta interna RutaNova. No es una guía oficial de transporte.',
  });
});
app.get('/api/exports/shipments.csv', async (c) => {
  const current = await authorize(c, 'exports:read');
  await feature(c, 'exports');
  const filters = shipmentFilters(c, current.tenant.id);
  const rows = await c.env.DB.prepare(
    `${shipmentSelect} WHERE ${filters.where} ORDER BY ${filters.order} LIMIT 10000`,
  )
    .bind(...filters.values)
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
      ...rows.results.map((row) => columns.map((column) => cell(row[column])).join(',')),
    ].join('\r\n');
  await audit(c, 'shipment.export', undefined, { count: rows.results.length, format: 'csv' });
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="rutanova-envios.csv"');
  return c.body(csv);
});

registerManagement(app);
app.notFound((c) => c.json({ error: 'Ruta no encontrada.' }, 404));
export { app };
export default {
  fetch: app.fetch,
  scheduled: (_event: ScheduledEvent, env: Env, context: ExecutionContext) =>
    context.waitUntil(maintenance(env)),
};

async function maintenance(env: Env) {
  // Cron is intentionally not activated by the starter config; operators schedule this after review.
  const results = await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM shipments WHERE id IN (SELECT s.id FROM shipments s JOIN tenants t ON t.id=s.tenant_id WHERE s.created_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-'||t.retention_days||' days') LIMIT 5000)",
    ),
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(
      Math.floor(Date.now() / 1000),
    ),
    env.DB.prepare(
      "DELETE FROM dev_mail WHERE created_at<strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 minutes')",
    ),
    env.DB.prepare('DELETE FROM verification WHERE expires_at<?').bind(Date.now()),
    env.DB.prepare('DELETE FROM session WHERE expires_at<?').bind(Date.now()),
  ]);
  await env.DB.prepare(
    "INSERT INTO audit_events(id,action,metadata) VALUES (?,'maintenance.retention',?)",
  )
    .bind(id(), JSON.stringify({ deletedShipments: results[0].meta.changes }))
    .run();
}
