import { readReminders } from '../shared/operations.ts';
import { effectiveManualSubscription } from './manual-subscriptions';
import { commercialPilotEffective } from './production-pilots.ts';
import { production, productionPilot, commercialMode } from './production-policy.ts';
import { verificationMode, verificationEmailAllowed } from './production-verification.ts';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createAuth } from './auth';
import { stagingEmailAllowed } from './staging-access';
import { defaultFulfillment, fulfillmentSchema, validDate } from '../shared/fulfillment';
import type { FulfillmentSettings } from '../shared/fulfillment';
import type { AppEnvironment, Env, Permission, Principal, TenantRow } from './types';

export type AppContext = Context<AppEnvironment>;
export const permissions = [
  'shipments:read',
  'shipments:write',
  'labels:print',
  'exports:read',
  'statistics:read',
] as const;
export const statusSchema = z.enum([
  'recibido',
  'preparacion',
  'empaquetado',
  'despachado',
  'cancelado',
]);
export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Escribe un teléfono válido.');
export const passwordSchema = z.string().min(12, 'Usa al menos 12 caracteres.').max(128);
export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export function fail(
  status: 400 | 401 | 402 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503,
  message: string,
  code?: string,
): never {
  throw new HTTPException(status, { res: Response.json({ error: message, code }, { status }) });
}
export async function body<T extends z.ZodType>(c: AppContext, schema: T): Promise<z.infer<T>> {
  if (!/^application\/json(?:\s*;|$)/i.test(c.req.header('content-type') || ''))
    fail(415, 'Se requiere JSON.');
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    fail(400, 'JSON inválido.');
  }
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new HTTPException(422, {
      res: Response.json(
        {
          error: result.error.issues[0]?.message || 'Datos inválidos.',
          issues: result.error.issues.map((issue) => ({
            path: issue.path,
            message: issue.message,
          })),
        },
        { status: 422 },
      ),
    });
  return result.data;
}
export async function hash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function rateLimit(
  c: AppContext,
  scope: string,
  limit: number,
  windowSeconds: number,
  identityOverride?: string,
) {
  const timestamp = Math.floor(Date.now() / 1000);
  // Only Cloudflare's trusted client IP header is used; X-Forwarded-For is attacker-controlled.
  const client = identityOverride ?? (c.req.header('cf-connecting-ip') || 'local');
  const key = await hash(`${c.env.BETTER_AUTH_SECRET}:${scope}:${client}`);
  const result = await c.env.DB.prepare(
    'INSERT INTO rate_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE count+1 END, expires_at=CASE WHEN expires_at<=? THEN ? ELSE expires_at END WHERE expires_at<=? OR count<? RETURNING count',
  )
    .bind(
      key,
      timestamp + windowSeconds,
      timestamp,
      timestamp,
      timestamp + windowSeconds,
      timestamp,
      limit,
    )
    .first();
  if (!result) {
    c.header('Retry-After', String(windowSeconds));
    fail(429, 'Demasiados intentos. Vuelve a intentar en unos minutos.', 'RATE_LIMITED');
  }
}
export async function audit(
  c: AppContext,
  action: string,
  resourceId?: string,
  metadata: Record<string, unknown> = {},
) {
  const principal = c.get('principal');
  await c.env.DB.prepare(
    'INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,?,?,?)',
  )
    .bind(
      id(),
      principal?.tenant.id || null,
      principal?.user.id || null,
      action,
      resourceId || null,
      JSON.stringify(metadata),
    )
    .run();
}
export async function principal(c: AppContext): Promise<Principal> {
  const cached = c.get('principal');
  if (cached) return cached;
  const authSession = await createAuth(c.env).api.getSession({ headers: c.req.raw.headers });
  if (!authSession) fail(401, 'Inicia sesión para continuar.');
  if (verificationMode(c.env) && !verificationEmailAllowed(c.env, authSession.user.email))
    fail(
      403,
      'Esta cuenta no está autorizada para la comprobación.',
      'VERIFICATION_ACCESS_REQUIRED',
    );
  if (!stagingEmailAllowed(c.env, authSession.user.email))
    fail(403, 'Entorno de pruebas restringido al operador.', 'STAGING_ACCESS_RESTRICTED');
  if (!authSession.user.emailVerified)
    fail(403, 'Verifica tu correo para acceder a tu negocio.', 'EMAIL_NOT_VERIFIED');
  const commercial = production(c.env) && commercialMode(c.env);
  const subscriptionPlans = commercial ? 'commercial_subscription_plans' : 'subscriptions';
  const row = await c.env.DB.prepare(
    `SELECT t.*, m.role AS membership_role, m.permissions AS membership_permissions,
    p.id AS plan, p.name AS plan_name, p.max_users, p.monthly_limit, p.unlimited_shipments, p.price, p.features AS plan_features, s.active AS subscription_active,
    COALESCE(u.used,0) AS used FROM memberships m JOIN tenants t ON t.id=m.tenant_id
    JOIN ${subscriptionPlans} s ON s.tenant_id=t.id JOIN plans p ON p.id=s.plan_id
    LEFT JOIN monthly_usage u ON u.tenant_id=t.id AND u.month=strftime('%Y-%m','now','-5 hours')
    WHERE m.user_id=? AND m.active=1 AND t.active=1`,
  )
    .bind(authSession.user.id)
    .first<
      TenantRow & {
        membership_role: 'admin' | 'collaborator';
        membership_permissions: string;
        plan: string;
        plan_features: string;
        plan_name: string;
        max_users: number;
        monthly_limit: number;
        unlimited_shipments: number;
        price: number;
        subscription_active: number;
        used: number;
      }
    >();
  if (!row) fail(403, 'Tu acceso al negocio está desactivado.');
  const pilot = await productionPilot(c.env, row.id);
  const commercialPilot =
    production(c.env) && commercialMode(c.env) && row.plan === 'pro'
      ? await commercialPilotEffective(c.env.DB, row.id)
      : null;
  if (production(c.env) && !commercialMode(c.env) && !pilot)
    fail(403, 'Esta empresa no está admitida a la beta.', 'BETA_ACCESS_REQUIRED');
  const effectiveActive =
    Boolean(row.subscription_active) &&
    commercialPilot !== false &&
    (!production(c.env) || commercialMode(c.env) || !!pilot?.effective) &&
    ((commercial && row.plan === 'gratis') ||
      (await effectiveManualSubscription(c.env.DB, row.id)) !== false);
  if (
    row.membership_role === 'collaborator' &&
    (!effectiveActive || !JSON.parse(row.plan_features).includes('collaborators'))
  )
    fail(403, 'El plan actual no admite colaboradores.');
  const current: Principal = {
    user: {
      id: authSession.user.id,
      name: authSession.user.name,
      email: authSession.user.email,
      role: authSession.user.role || 'user',
    },
    tenant: row,
    membership: {
      role: row.membership_role,
      permissions:
        row.membership_role === 'admin' ? [...permissions] : JSON.parse(row.membership_permissions),
    },
    subscription: {
      plan: row.plan,
      name:
        commercialPilot !== null
          ? 'Pro — prueba gratuita'
          : pilot && !commercialMode(c.env)
            ? 'Piloto gratuito'
            : row.plan_name,
      maxUsers: row.max_users,
      features: JSON.parse(row.plan_features) as string[],
      monthlyLimit: row.unlimited_shipments === 1 ? null : row.monthly_limit,
      unlimitedShipments: row.unlimited_shipments === 1,
      price: commercialPilot !== null || (pilot && !commercialMode(c.env)) ? 0 : row.price,
      used: row.used,
      active: Number(effectiveActive),
    },
  };
  c.set('principal', current);
  return current;
}
export async function authorize(c: AppContext, permission?: Permission, adminOnly = false) {
  const current = await principal(c);
  if (production(c.env) && permission === 'shipments:write' && !current.subscription.active)
    fail(
      403,
      commercialMode(c.env)
        ? 'La suscripción está suspendida o fuera de vigencia.'
        : 'El piloto ha vencido o está suspendido.',
      'BETA_PILOT_INACTIVE',
    );
  if (adminOnly && current.membership.role !== 'admin')
    fail(403, 'Esta acción requiere un administrador.');
  if (permission && !current.membership.permissions.includes(permission))
    fail(403, 'No tienes permiso para esta función.');
  return current;
}
export async function superadmin(c: AppContext) {
  const current = await principal(c);
  // role comes from the live auth DB session, never from client input or tenant membership.
  if (current.user.role !== 'superadmin') fail(403, 'Acceso exclusivo de la plataforma.');
  return current;
}
export async function feature(
  c: AppContext,
  name: 'labels' | 'exports' | 'statistics' | 'collaborators',
) {
  const current = await principal(c);
  const plan = await c.env.DB.prepare('SELECT features FROM plans WHERE id=?')
    .bind(current.subscription.plan)
    .first<{ features: string }>();
  if (!current.subscription.active || !plan || !JSON.parse(plan.features).includes(name))
    fail(402, 'Esta función requiere un plan habilitado.', 'PLAN_REQUIRED');
  return current;
}
export function tenantFulfillment(tenant: TenantRow): FulfillmentSettings {
  const stored = JSON.parse(tenant.fulfillment_settings || '{}');
  return fulfillmentSchema.parse(Object.keys(stored).length ? stored : defaultFulfillment());
}
export function tenantJson(tenant: TenantRow) {
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    phone: tenant.phone,
    ruc: tenant.ruc || '',
    senderAddress: tenant.sender_address,
    legalName: tenant.legal_name,
    logoUrl: tenant.logo_key ? `/api/logos/${tenant.id}` : null,
    retentionDays: tenant.retention_days,
    retentionEnabled: Boolean(tenant.retention_enabled),
    retentionApprovedAt: tenant.retention_approved_at || null,
    enabledCarriers: JSON.parse(tenant.enabled_carriers) as string[],
    fulfillment: tenantFulfillment(tenant),
    publicEmail: tenant.public_email || '',
    showPublicAddress: Boolean(tenant.public_address_enabled),
    reminders: readReminders(tenant.reminder_settings),
  };
}
function shipmentQuery(includeDocument: boolean, includeDeliveryHours = false) {
  const document = includeDocument
    ? 's.document_type AS documentType,s.document_number AS documentNumber,'
    : '';
  const deliveryHours = includeDeliveryHours ? 's.delivery_public_hours AS deliveryPublicHoursJson,' : '';
  return `SELECT s.id,s.reference,s.recipient_name AS recipientName,s.phone,${document}${deliveryHours}
  s.department,s.province,s.district,s.carrier_id AS carrierId,CASE WHEN s.delivery_method='delivery' THEN 'Delivery propio' ELSE COALESCE(s.carrier_name_snapshot,c.name) END AS carrierName,s.agency_id AS agencyId,COALESCE(s.agency_name_snapshot,a.name) AS agencyName,COALESCE(s.agency_address_snapshot,a.address) AS agencyAddress,
  s.delivery_method AS deliveryMethod,s.scheduled_date AS scheduledDate,s.delivery_zone_id AS deliveryZoneId,s.delivery_address AS deliveryAddress,s.delivery_reference AS deliveryReference,s.delivery_fee_cents AS deliveryFeeCents,
  s.delivery_public_fee_cents AS deliveryPublicFeeCents,s.notes,s.status,s.created_at AS createdAt,s.updated_at AS updatedAt FROM shipments s LEFT JOIN carriers c ON c.id=s.carrier_id LEFT JOIN agencies a ON a.id=s.agency_id`;
}
// Complete documents are requested for authorized detail/export and the registered order's summary.
export const shipmentSelect = shipmentQuery(true);
export const shipmentConfirmationSelect = shipmentQuery(true, true);
export const shipmentSummarySelect = shipmentQuery(false);
export const shipmentContactSelect = shipmentQuery(false, true);
export { initialCatalog as catalog } from './catalog';
export function shipmentFilters(c: AppContext, tenantId: string) {
  const clauses = ['s.tenant_id=?'];
  const values: (string | number)[] = [tenantId];
  const query = c.req.query('q')?.trim().slice(0, 120);
  if (query) {
    // Literal substring matching avoids D1's 50-byte LIKE pattern limit.
    clauses.push(
      '(instr(lower(s.recipient_name),lower(?))>0 OR instr(lower(s.reference),lower(?))>0 OR instr(s.phone,?)>0 OR instr(lower(s.id),lower(?))>0)',
    );
    values.push(query, query, query, query);
  }
  const status = c.req.query('status');
  if (status) {
    const parsed = statusSchema.safeParse(status);
    if (!parsed.success) fail(422, 'Estado inválido.');
    clauses.push('s.status=?');
    values.push(status);
  }
  const carrier = c.req.query('carrierId');
  if (carrier) {
    clauses.push('s.carrier_id=?');
    values.push(carrier);
  }
  const agency = c.req.query('agency')?.trim().slice(0, 160);
  if (agency) {
    clauses.push("instr(lower(COALESCE(s.agency_name_snapshot,a.name,'')),lower(?))>0");
    values.push(agency);
  }
  const destination = c.req.query('destination')?.trim().slice(0, 200);
  if (destination) {
    clauses.push(
      "(instr(lower(s.department),lower(?))>0 OR instr(lower(s.province),lower(?))>0 OR instr(lower(s.district),lower(?))>0 OR instr(lower(COALESCE(s.delivery_address,s.agency_address_snapshot,a.address,'')),lower(?))>0)",
    );
    values.push(destination, destination, destination, destination);
  }
  const from = c.req.query('from');
  const to = c.req.query('to');
  const isDate = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  if (from) {
    if (!isDate(from)) fail(422, 'Fecha inicial inválida.');
    clauses.push('s.created_at>=?');
    values.push(`${from}T05:00:00.000Z`);
  }
  if (to) {
    if (!isDate(to)) fail(422, 'Fecha final inválida.');
    clauses.push('s.created_at<?');
    values.push(new Date(Date.parse(`${to}T05:00:00.000Z`) + 86400000).toISOString());
  }
  const method = c.req.query('deliveryMethod');
  if (method) {
    if (!['agency', 'delivery'].includes(method)) fail(422, 'Modalidad inválida.');
    clauses.push('s.delivery_method=?');
    values.push(method);
  }
  const scheduledFrom = c.req.query('scheduledFrom');
  const scheduledTo = c.req.query('scheduledTo');
  for (const [date, operator] of [
    [scheduledFrom, '>='],
    [scheduledTo, '<='],
  ] as const) {
    if (!date) continue;
    if (!validDate(date)) fail(422, 'Fecha programada inválida.');
    clauses.push(`s.scheduled_date${operator}?`);
    values.push(date);
  }
  if (scheduledFrom && scheduledTo && scheduledFrom > scheduledTo)
    fail(422, 'El rango programado es inválido.');
  const sort = c.req.query('sort') === 'recipientName' ? 's.recipient_name' : 's.created_at';
  const direction = c.req.query('direction') === 'asc' ? 'ASC' : 'DESC';
  const usualOrder = `${sort} ${direction},s.id ${direction}`;
  const scheduledNear = c.req.query('scheduledNear');
  const orderValues: string[] = [];
  let order = usualOrder;
  if (scheduledNear) {
    if (!validDate(scheduledNear)) fail(422, 'Fecha de proximidad inválida.');
    // Keep every matching shipment: current/future dates, past dates, then unscheduled.
    order = `CASE WHEN s.scheduled_date>=? THEN 0 WHEN s.scheduled_date<? THEN 1 ELSE 2 END ASC,
      CASE WHEN s.scheduled_date>=? THEN s.scheduled_date END ASC,
      CASE WHEN s.scheduled_date<? THEN s.scheduled_date END DESC,
      ${usualOrder}`;
    orderValues.push(scheduledNear, scheduledNear, scheduledNear, scheduledNear);
  }
  return { where: clauses.join(' AND '), values, order, orderValues };
}
