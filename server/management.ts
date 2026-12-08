import { hashPassword } from 'better-auth/crypto';
import { reserveAuthMail } from './auth-guards';
import { agencyPage, getCarriers } from './catalog';
import { readAgencyWorkbook } from './excel-import';
import { isCarrierEnabled } from './carrier-policy.ts';
import type { Hono } from 'hono';
import { z } from 'zod';
import { createAuth } from './auth';
import { mailAvailable } from './config';
import { stagingEmailAllowed } from './staging-access';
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
  superadmin,
} from './lib';
import type { AppContext } from './lib';
import { commercialMode } from './production-policy.ts';
import type { AppEnvironment } from './types';

const permissionList = z
  .array(z.enum(permissions))
  .max(permissions.length)
  .refine((values) => new Set(values).size === values.length, 'Permisos repetidos.');
const userSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    password: passwordSchema,
    permissions: permissionList.default(['shipments:read']),
  })
  .strict();
const carrierSchema = z
  .object({
    id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,79}$/)
      .optional(),
    name: z.string().trim().min(2).max(100),
    active: z.boolean().default(true),
  })
  .strict();
const agencySchema = z
  .object({
    id: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,99}$/)
      .optional(),
    carrierId: z.string().min(1).max(80),
    name: z.string().trim().min(3).max(160),
    department: z.string().trim().min(2).max(100),
    province: z.string().trim().min(2).max(100),
    district: z.string().trim().min(2).max(100),
    address: z.string().trim().min(3).max(300),
    active: z.boolean().default(true),
    isDemo: z.boolean().default(false),
    source: z.string().trim().min(5).max(300),
  })
  .strict();

async function agencyStatements(
  c: AppContext,
  input: z.infer<typeof agencySchema>,
  agencyId: string,
) {
  if (!isCarrierEnabled(c.env, input.carrierId))
    fail(422, 'Transportista no habilitado.', 'CARRIER_NOT_ENABLED');
  if (input.carrierId === 'olva' && input.active && !input.isDemo)
    fail(
      403,
      'La publicación de agencias reales de Olva Courier requiere un catálogo autorizado compatible.',
      'OLVA_CATALOG_NOT_CERTIFIED',
    );
  const prior = await c.env.DB.prepare(
    'SELECT carrier_id AS carrierId,external_provider AS provider FROM agencies WHERE id=?',
  )
    .bind(agencyId)
    .first<{ carrierId: string; provider: string | null }>();
  if (
    prior &&
    (prior.carrierId !== input.carrierId ||
      ['manual-csv', 'tracking-peru-direct'].includes(prior.provider || ''))
  )
    fail(
      422,
      'Usa el importador CSV verificado para actualizar IDs de su catálogo; no se reasignan transportistas.',
    );
  if (['shalom', 'marvisur'].includes(input.carrierId) && input.active && !input.isDemo)
    fail(
      403,
      'Para publicar agencias reales de este transportista usa CSV verificable con autorización documental.',
      'CSV_LICENSE_REQUIRED',
    );
  const carrier = await c.env.DB.prepare('SELECT id FROM carriers WHERE id=?')
    .bind(input.carrierId)
    .first();
  if (!carrier) fail(422, 'El transportista no existe.');
  const locationId = `loc-${(await hash(`${input.department}\0${input.province}\0${input.district}`)).slice(0, 24)}`;
  return [
    c.env.DB.prepare(
      'INSERT INTO locations(id,department,province,district) VALUES (?,?,?,?) ON CONFLICT(department,province,district) DO NOTHING',
    ).bind(locationId, input.department, input.province, input.district),
    c.env.DB.prepare(
      `INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,updated_at)
      VALUES (?,?,?,(SELECT id FROM locations WHERE department=? AND province=? AND district=?),?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET carrier_id=excluded.carrier_id,name=excluded.name,location_id=excluded.location_id,department=excluded.department,province=excluded.province,district=excluded.district,address=excluded.address,active=excluded.active,is_demo=excluded.is_demo,source=excluded.source,updated_at=excluded.updated_at`,
    ).bind(
      agencyId,
      input.carrierId,
      input.name,
      input.department,
      input.province,
      input.district,
      input.department,
      input.province,
      input.district,
      input.address,
      Number(input.active),
      Number(input.isDemo),
      input.source,
      now(),
    ),
  ];
}

// RFC 4180 quoting, CRLF, commas inside cells, and escaped quotes are supported.
function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  const normalized = csv.replace(/^\uFEFF/, '');
  for (let index = 0; index < normalized.length; index++) {
    const character = normalized[index];
    if (character === '"') {
      if (quoted && normalized[index + 1] === '"') {
        value += '"';
        index++;
      } else {
        if (!quoted && value.length) fail(422, 'CSV inválido: comillas fuera de posición.');
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      row.push(value);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = '';
      if (character === '\r' && normalized[index + 1] === '\n') index++;
      if (rows.length > 501) fail(422, 'Importa un máximo de 500 agencias por archivo.');
    } else value += character;
  }
  if (quoted) fail(422, 'CSV inválido: comillas sin cerrar.');
  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function registerManagement(app: Hono<AppEnvironment>) {
  app.get('/api/users', async (c) => {
    const current = await authorize(c, undefined, true);
    const users = await c.env.DB.prepare(
      'SELECT u.id,u.name,u.email,m.role,m.permissions,m.active FROM memberships m JOIN user u ON u.id=m.user_id WHERE m.tenant_id=? ORDER BY m.role,u.name',
    )
      .bind(current.tenant.id)
      .all<{
        id: string;
        name: string;
        email: string;
        role: string;
        permissions: string;
        active: number;
      }>();
    return c.json({
      users: users.results.map((user) => ({
        ...user,
        permissions: user.role === 'admin' ? [...permissions] : JSON.parse(user.permissions),
        active: Boolean(user.active),
      })),
    });
  });
  app.post('/api/users', async (c) => {
    const current = await authorize(c, undefined, true);
    await feature(c, 'collaborators');
    const data = await body(c, userSchema);
    if (!stagingEmailAllowed(c.env, data.email))
      fail(403, 'Entorno de pruebas restringido al operador.', 'STAGING_ACCESS_RESTRICTED');
    if (!mailAvailable(c.env))
      fail(
        503,
        'Configura el envío de correo antes de crear colaboradores.',
        'EMAIL_NOT_CONFIGURED',
      );
    await reserveAuthMail(c, 'collaborator', data.email);
    const accepted = { requiresVerification: true, requestAccepted: true };
    if (await c.env.DB.prepare('SELECT id FROM user WHERE email=?').bind(data.email).first()) {
      await hashPassword(data.password);
      return c.json(accepted, 201);
    }
    const auth = createAuth(c.env);
    const result = await auth.api.signUpEmail({
      body: { name: data.name, email: data.email, password: data.password },
      headers: c.req.raw.headers,
    });
    const persisted = await c.env.DB.prepare('SELECT id FROM user WHERE email=?')
      .bind(data.email)
      .first<{ id: string }>();
    if (persisted?.id !== result.user.id) return c.json(accepted, 201);
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          "INSERT INTO memberships(id,tenant_id,user_id,role,permissions) VALUES (?,?,?,'collaborator',?)",
        ).bind(id(), current.tenant.id, result.user.id, JSON.stringify(data.permissions)),
        c.env.DB.prepare('DELETE FROM session WHERE user_id=?').bind(result.user.id),
        c.env.DB.prepare(
          "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id) VALUES (?,?,?,'membership.create',?)",
        ).bind(id(), current.tenant.id, current.user.id, result.user.id),
      ]);
    } catch (error) {
      await c.env.DB.prepare('DELETE FROM user WHERE id=?').bind(result.user.id).run();
      throw error;
    }
    await auth.api
      .sendVerificationEmail({
        body: {
          email: data.email,
          callbackURL: new URL('/verificar-correo?verified=1', c.env.APP_ORIGIN || c.req.url).href,
        },
        headers: new Headers({ Origin: new URL(c.env.APP_ORIGIN || c.req.url).origin }),
      })
      .catch(async () => {
        await audit(c, 'auth.verification_delivery_failed', result.user.id);
      });
    return c.json(accepted, 201);
  });
  app.patch('/api/users/:id', async (c) => {
    const current = await authorize(c, undefined, true);
    await feature(c, 'collaborators');
    const data = await body(
      c,
      z
        .object({ permissions: permissionList.optional(), active: z.boolean().optional() })
        .strict()
        .refine((value) => Object.keys(value).length > 0, 'No hay cambios.'),
    );
    const membership = await c.env.DB.prepare(
      'SELECT id,role,permissions,active FROM memberships WHERE tenant_id=? AND user_id=?',
    )
      .bind(current.tenant.id, c.req.param('id'))
      .first<{ id: string; role: string; permissions: string; active: number }>();
    if (!membership) fail(404, 'Usuario no encontrado.');
    if (membership.role === 'admin') fail(403, 'Esta ruta solo gestiona colaboradores.');
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE memberships SET permissions=?,active=? WHERE tenant_id=? AND user_id=?',
      ).bind(
        data.permissions ? JSON.stringify(data.permissions) : membership.permissions,
        data.active === undefined ? membership.active : Number(data.active),
        current.tenant.id,
        c.req.param('id'),
      ),
      c.env.DB.prepare('DELETE FROM session WHERE user_id=?').bind(c.req.param('id')),
      c.env.DB.prepare(
        "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'membership.update',?,?)",
      ).bind(
        id(),
        current.tenant.id,
        current.user.id,
        c.req.param('id'),
        JSON.stringify({ fields: Object.keys(data) }),
      ),
    ]);
    return c.json({ updated: true });
  });

  app.get('/api/admin/overview', async (c) => {
    await superadmin(c);
    const subscriptionPlans = commercialMode(c.env)
      ? 'commercial_subscription_plans'
      : 'subscriptions';
    const tenants = await c.env.DB.prepare(
      `SELECT t.id,t.name,t.slug,t.active,t.created_at AS createdAt,s.plan_id AS plan,s.active AS subscriptionActive,CASE WHEN p.unlimited_shipments=1 THEN NULL ELSE p.monthly_limit END AS monthlyLimit,p.unlimited_shipments AS unlimitedShipments,
      COALESCE(u.used,0) AS used,(SELECT COUNT(*) FROM memberships m WHERE m.tenant_id=t.id AND m.active=1) AS userCount
      FROM tenants t JOIN ${subscriptionPlans} s ON s.tenant_id=t.id JOIN plans p ON p.id=s.plan_id LEFT JOIN monthly_usage u ON u.tenant_id=t.id AND u.month=strftime('%Y-%m','now','-5 hours') ORDER BY t.created_at DESC LIMIT 1000`,
    ).all();
    const plans = await c.env.DB.prepare(
      'SELECT id,name,CASE WHEN unlimited_shipments=1 THEN NULL ELSE monthly_limit END AS monthlyLimit,unlimited_shipments AS unlimitedShipments,commercially_available AS commerciallyAvailable,price,annual_price_cents AS annualPriceCents,max_users AS maxUsers,features FROM plans ORDER BY price',
    ).all<{ features: string; unlimitedShipments: number; commerciallyAvailable: number }>();
    const counts = await c.env.DB.prepare(
      'SELECT (SELECT COUNT(*) FROM tenants) AS tenants,(SELECT COUNT(*) FROM user) AS users,(SELECT COUNT(*) FROM shipments) AS shipments,(SELECT COUNT(*) FROM agencies WHERE active=1) AS agencies',
    ).first();
    await audit(c, 'platform.overview');
    return c.json({
      counts,
      tenants: tenants.results,
      plans: plans.results.map((plan) => ({
        ...plan,
        unlimitedShipments: plan.unlimitedShipments === 1,
        commerciallyAvailable: plan.commerciallyAvailable === 1,
        features: JSON.parse(plan.features),
      })),
    });
  });
  app.get('/api/admin/plans', async (c) => {
    await superadmin(c);
    const plans = await c.env.DB.prepare(
      'SELECT id,name,CASE WHEN unlimited_shipments=1 THEN NULL ELSE monthly_limit END AS monthlyLimit,unlimited_shipments AS unlimitedShipments,commercially_available AS commerciallyAvailable,price,annual_price_cents AS annualPriceCents,max_users AS maxUsers,features FROM plans ORDER BY price',
    ).all<{ features: string; unlimitedShipments: number; commerciallyAvailable: number }>();
    return c.json({
      plans: plans.results.map((plan) => ({
        ...plan,
        unlimitedShipments: plan.unlimitedShipments === 1,
        commerciallyAvailable: plan.commerciallyAvailable === 1,
        features: JSON.parse(plan.features),
      })),
    });
  });
  app.patch('/api/admin/plans/:id', async (c) => {
    await superadmin(c);
    const data = await body(
      c,
      z
        .object({
          name: z.string().trim().min(2).max(50).optional(),
          monthlyLimit: z.number().int().min(1).max(1000000).optional(),
          unlimitedShipments: z.boolean().optional(),
          commerciallyAvailable: z.boolean().optional(),
          price: z.number().int().min(0).max(100000).optional(),
          annualPriceCents: z.number().int().min(0).max(120000000).nullable().optional(),
          maxUsers: z.number().int().min(1).max(1000).optional(),
          features: z
            .array(z.enum(['labels', 'exports', 'statistics', 'collaborators']))
            .max(4)
            .optional(),
        })
        .strict()
        .refine((value) => Object.keys(value).length > 0, 'No hay cambios.'),
    );
    const plan = await c.env.DB.prepare('SELECT id FROM plans WHERE id=?')
      .bind(c.req.param('id'))
      .first();
    if (!plan) fail(404, 'Plan no encontrado.');
    if (
      (c.req.param('id') === 'pro' && data.unlimitedShipments === false) ||
      (c.req.param('id') === 'gratis' &&
        (data.unlimitedShipments === true ||
          (data.monthlyLimit !== undefined && data.monthlyLimit !== 30))) ||
      (c.req.param('id') === 'empresa' && data.commerciallyAvailable === true) ||
      (['gratis', 'pro'].includes(c.req.param('id')) && data.commerciallyAvailable === false)
    )
      fail(
        422,
        'Conserva Gratis con 30 pedidos, Pro ilimitado y Empresa sólo como plan histórico.',
      );
    const columns: Record<string, string> = {
      name: 'name',
      monthlyLimit: 'monthly_limit',
      unlimitedShipments: 'unlimited_shipments',
      commerciallyAvailable: 'commercially_available',
      price: 'price',
      annualPriceCents: 'annual_price_cents',
      maxUsers: 'max_users',
      features: 'features',
    };
    const entries = Object.entries(data);
    await c.env.DB.prepare(
      `UPDATE plans SET ${entries.map(([key]) => `${columns[key]}=?`).join(',')} WHERE id=?`,
    )
      .bind(
        ...entries.map(([key, value]) =>
          key === 'features'
            ? JSON.stringify(value)
            : typeof value === 'boolean'
              ? Number(value)
              : value,
        ),
        c.req.param('id'),
      )
      .run();
    await audit(c, 'platform.plan_update', c.req.param('id'), { fields: Object.keys(data) });
    return c.json({ updated: true });
  });
  app.patch('/api/admin/tenants/:id/subscription', async (c) => {
    await superadmin(c);
    const data = await body(
      c,
      z
        .object({ plan: z.enum(['gratis', 'pro', 'empresa']), active: z.boolean().optional() })
        .strict(),
    );
    const tenant = await c.env.DB.prepare(
      'SELECT tenant_id,plan_id FROM subscriptions WHERE tenant_id=?',
    )
      .bind(c.req.param('id'))
      .first<{ tenant_id: string; plan_id: string }>();
    if (!tenant) fail(404, 'Negocio no encontrado.');
    if (c.env.PRODUCTION_RELEASE_MODE && (data.active !== false || data.plan !== tenant.plan_id))
      fail(
        403,
        'La activación o cambio de plan requiere una solicitud de pago verificada y aprobada.',
        'MANUAL_APPROVAL_REQUIRED',
      );
    if (data.plan === 'empresa' && tenant.plan_id !== 'empresa')
      fail(
        422,
        'Empresa se conserva para suscripciones históricas; selecciona Pro para nuevos accesos.',
      );
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE subscriptions SET plan_id=?,active=COALESCE(?,active),updated_at=? WHERE tenant_id=?',
      ).bind(
        data.plan,
        data.active === undefined ? null : Number(data.active),
        now(),
        c.req.param('id'),
      ),
      c.env.DB.prepare(
        "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES (?,?,?,'platform.subscription_update',?,?)",
      ).bind(
        id(),
        c.req.param('id'),
        c.get('principal').user.id,
        c.req.param('id'),
        JSON.stringify(data),
      ),
    ]);
    return c.json({ updated: true, paymentsProcessed: false });
  });
  app.patch('/api/admin/tenants/:id', async (c) => {
    await superadmin(c);
    const data = await body(c, z.object({ active: z.boolean() }).strict());
    const result = await c.env.DB.prepare('UPDATE tenants SET active=? WHERE id=? RETURNING id')
      .bind(Number(data.active), c.req.param('id'))
      .first();
    if (!result) fail(404, 'Negocio no encontrado.');
    await audit(c, 'platform.tenant_status', c.req.param('id'), { active: data.active });
    return c.json({ updated: true });
  });
  app.get('/api/admin/carriers', async (c) => {
    await superadmin(c);
    return c.json({
      carriers: await getCarriers(c.env, undefined, true),
      ...(await agencyPage(c, undefined, true)),
    });
  });
  app.get('/api/admin/agencies', async (c) => {
    await superadmin(c);
    return c.json({
      carriers: await getCarriers(c.env, undefined, true),
      ...(await agencyPage(c, undefined, true)),
    });
  });
  app.post('/api/admin/carriers', async (c) => {
    await superadmin(c);
    const data = await body(c, carrierSchema);
    const carrierId = data.id || `carrier-${id()}`;
    await c.env.DB.prepare('INSERT INTO carriers(id,name,active) VALUES (?,?,?)')
      .bind(carrierId, data.name, Number(data.active))
      .run();
    await audit(c, 'platform.carrier_create', carrierId);
    return c.json({ carrier: { ...data, id: carrierId } }, 201);
  });
  app.patch('/api/admin/carriers/:id', async (c) => {
    await superadmin(c);
    const data = await body(
      c,
      z
        .object({
          name: z.string().trim().min(2).max(100).optional(),
          active: z.boolean().optional(),
        })
        .strict()
        .refine((value) => Object.keys(value).length > 0, 'No hay cambios.'),
    );
    const carrier = await c.env.DB.prepare('SELECT name,active FROM carriers WHERE id=?')
      .bind(c.req.param('id'))
      .first<{ name: string; active: number }>();
    if (!carrier) fail(404, 'Transportista no encontrado.');
    await c.env.DB.prepare('UPDATE carriers SET name=?,active=? WHERE id=?')
      .bind(
        data.name ?? carrier.name,
        data.active === undefined ? carrier.active : Number(data.active),
        c.req.param('id'),
      )
      .run();
    await audit(c, 'platform.carrier_update', c.req.param('id'), { fields: Object.keys(data) });
    return c.json({ updated: true });
  });
  app.post('/api/admin/agencies', async (c) => {
    await superadmin(c);
    const data = await body(c, agencySchema);
    const agencyId = data.id || id();
    if (await c.env.DB.prepare('SELECT id FROM agencies WHERE id=?').bind(agencyId).first())
      fail(409, 'La agencia ya existe.');
    await c.env.DB.batch(await agencyStatements(c, data, agencyId));
    await audit(c, 'platform.agency_create', agencyId, {
      source: data.source,
      isDemo: data.isDemo,
    });
    return c.json({ agency: { ...data, id: agencyId, updatedAt: now() } }, 201);
  });
  app.patch('/api/admin/agencies/:id', async (c) => {
    await superadmin(c);
    const patch = await body(
      c,
      agencySchema
        .omit({ id: true })
        .extend({ active: z.boolean().optional(), isDemo: z.boolean().optional() })
        .partial()
        .strict()
        .refine((value) => Object.keys(value).length > 0, 'No hay cambios.'),
    );
    const original = await c.env.DB.prepare(
      'SELECT carrier_id AS carrierId,name,department,province,district,address,active,is_demo AS isDemo,source FROM agencies WHERE id=?',
    )
      .bind(c.req.param('id'))
      .first<Record<string, unknown>>();
    if (!original) fail(404, 'Agencia no encontrada.');
    const merged = agencySchema.parse({
      ...original,
      active: Boolean(original.active),
      isDemo: Boolean(original.isDemo),
      ...patch,
    });
    await c.env.DB.batch(await agencyStatements(c, merged, c.req.param('id')));
    await audit(c, 'platform.agency_update', c.req.param('id'), { fields: Object.keys(patch) });
    return c.json({ updated: true });
  });
  app.post('/api/admin/agencies/import', async (c) => {
    await superadmin(c);
    const data = await body(
      c,
      z
        .object({
          csv: z
            .string()
            .min(1)
            .max(1024 * 1024),
          source: z.string().trim().min(5).max(300),
          authorized: z.literal(true),
          isDemo: z.boolean().default(false),
        })
        .strict(),
    );
    if (!data.isDemo)
      fail(
        403,
        'Para datos reales usa CSV verificable con autorización documental.',
        'CSV_LICENSE_REQUIRED',
      );
    const rows = parseCsv(data.csv);
    if (rows.length < 2 || rows.length > 501)
      fail(422, 'El CSV requiere cabecera y entre 1 y 500 agencias.');
    const headers = rows[0].map((cell) => cell.trim());
    const required = ['carrierId', 'name', 'department', 'province', 'district', 'address'];
    if (
      required.some((header) => !headers.includes(header)) ||
      new Set(headers).size !== headers.length ||
      headers.some((header) => ![...required, 'id'].includes(header))
    )
      fail(422, `Cabeceras permitidas: id (opcional), ${required.join(', ')}.`);
    const records = rows.slice(1).map((row, index) => {
      if (row.length !== headers.length)
        fail(422, `La fila ${index + 2} tiene un número incorrecto de columnas.`);
      const record = Object.fromEntries(
        headers.map((header, position) => [header, row[position].trim()]),
      );
      if (!record.id) delete record.id;
      const parsed = agencySchema.safeParse({
        ...record,
        source: data.source,
        isDemo: data.isDemo,
        active: true,
      });
      if (!parsed.success) fail(422, `Fila ${index + 2}: ${parsed.error.issues[0]?.message}`);
      return parsed.data;
    });
    const statements: D1PreparedStatement[] = [];
    for (const record of records)
      statements.push(...(await agencyStatements(c, record, record.id || id())));
    // D1 batch is transactional: a bad row cannot leave a partially imported directory.
    await c.env.DB.batch(statements);
    await audit(c, 'platform.agency_import', undefined, {
      count: records.length,
      source: data.source,
      isDemo: data.isDemo,
    });
    return c.json({ imported: records.length }, 201);
  });
  app.post('/api/admin/agencies/import-excel', async (c) => {
    await superadmin(c);
    const form = await c.req.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.xlsx'))
      fail(422, 'Selecciona un archivo Excel .xlsx.');
    const metadata = z
      .object({
        source: z.string().trim().min(5).max(300),
        authorized: z.literal('true'),
        isDemo: z.enum(['true', 'false']).default('false'),
      })
      .safeParse({
        source: form.get('source'),
        authorized: form.get('authorized'),
        isDemo: form.get('isDemo') ?? 'false',
      });
    if (!metadata.success) fail(422, 'Indica la fuente y confirma la autorización del directorio.');
    if (metadata.data.isDemo !== 'true')
      fail(
        403,
        'Para datos reales usa CSV verificable con autorización documental.',
        'CSV_LICENSE_REQUIRED',
      );
    let rows: string[][];
    try {
      rows = readAgencyWorkbook(new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      fail(422, (error as Error).message);
    }
    if (rows.length < 2 || rows.length > 501)
      fail(422, 'El Excel requiere cabecera y entre 1 y 500 agencias.');
    const headers = rows[0].map((cell) => cell.trim());
    const required = ['carrierId', 'name', 'department', 'province', 'district', 'address'];
    if (
      required.some((header) => !headers.includes(header)) ||
      new Set(headers).size !== headers.length ||
      headers.some((header) => ![...required, 'id'].includes(header))
    )
      fail(422, `Cabeceras permitidas: id (opcional), ${required.join(', ')}.`);
    const records = rows.slice(1).map((row, index) => {
      if (row.length !== headers.length)
        fail(422, `La fila ${index + 2} tiene un número incorrecto de columnas.`);
      const record = Object.fromEntries(
        headers.map((header, position) => [header, row[position].trim()]),
      );
      if (!record.id) delete record.id;
      const parsed = agencySchema.safeParse({
        ...record,
        source: metadata.data.source,
        isDemo: metadata.data.isDemo === 'true',
        active: true,
      });
      if (!parsed.success) fail(422, `Fila ${index + 2}: ${parsed.error.issues[0]?.message}`);
      return parsed.data;
    });
    const statements: D1PreparedStatement[] = [];
    for (const record of records)
      statements.push(...(await agencyStatements(c, record, record.id || id())));
    await c.env.DB.batch(statements);
    await audit(c, 'platform.agency_import', undefined, {
      count: records.length,
      source: metadata.data.source,
      isDemo: metadata.data.isDemo === 'true',
      format: 'xlsx',
    });
    return c.json({ imported: records.length }, 201);
  });
  app.get('/api/admin/audit', async (c) => {
    await superadmin(c);
    const rows = await c.env.DB.prepare(
      'SELECT id,tenant_id AS tenantId,actor_id AS actorId,action,resource_id AS resourceId,metadata,created_at AS createdAt FROM audit_events ORDER BY created_at DESC LIMIT 200',
    ).all();
    await audit(c, 'platform.audit_read');
    return c.json({ events: rows.results });
  });
}
