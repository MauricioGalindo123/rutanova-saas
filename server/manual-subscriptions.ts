import type { Hono, Context } from 'hono';
import type { z } from 'zod';
import type { AppEnvironment, Principal } from './types.ts';
import {
  manualPlanRequestSchema,
  manualPaymentSchema,
  manualReviewSchema,
  manualSuspensionSchema,
  manualVerifiedPaymentSchema,
  subscriptionNotice,
} from '../shared/manual-subscriptions.ts';
import type {
  ManualRequest,
  ManualPeriod,
  ManualSubscriptionState,
} from '../shared/manual-subscriptions.ts';
import { production, productionPilot } from './production-policy.ts';
import { addCalendarMonths, priceForCycle, requestDuration } from '../shared/commercial-billing.ts';

type Actor = {
  user: { id: string; role: string };
  tenant: { id: string };
  membership: { role: string };
};
export class ManualBillingError extends Error {
  status: 403 | 404 | 409 | 422;
  constructor(status: 403 | 404 | 409 | 422, message: string) {
    super(message);
    this.status = status;
  }
}
const reject = (status: 403 | 404 | 409 | 422, message: string): never => {
  throw new ManualBillingError(status, message);
};
function billingTimeline(
  period: ManualPeriod | null,
  plan: { plan_id: string; active: number; updated_at: string },
  now: number,
): ManualSubscriptionState {
  if (!period || period.plan_id !== plan.plan_id)
    return {
      status: !plan.active ? 'suspended' : plan.plan_id === 'gratis' ? 'free' : 'historical',
      startsAt: plan.updated_at,
      endsAt: null,
      daysRemaining: null,
    };
  const remaining = Date.parse(period.ends_at) - now;
  const status =
    remaining <= 0
      ? 'expired'
      : !plan.active || period.status === 'suspended'
        ? 'suspended'
        : Date.parse(period.starts_at) > now
          ? 'scheduled'
          : 'active';
  return {
    status,
    startsAt: period.starts_at,
    endsAt: period.ends_at,
    daysRemaining: Math.max(0, Math.ceil(remaining / 86400000)),
  };
}
function owner(actor: Actor) {
  if (actor.membership.role !== 'admin')
    reject(403, 'Solo el administrador del negocio puede gestionar su plan.');
}
function platform(actor: Actor) {
  if (actor.user.role !== 'superadmin') reject(403, 'Acceso exclusivo de la plataforma.');
}
function recordAudit(
  db: D1Database,
  actor: Actor,
  tenantId: string,
  action: string,
  resource: string,
  metadata: Record<string, unknown> = {},
  onlyAfterChange = false,
) {
  return db
    .prepare(
      `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?,?,?,?${onlyAfterChange ? ' WHERE changes()=1' : ''}`,
    )
    .bind(crypto.randomUUID(), tenantId, actor.user.id, action, resource, JSON.stringify(metadata));
}
function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) return reject(422, parsed.error.issues[0]?.message || 'Datos inválidos.');
  return parsed.data;
}
async function atomic(db: D1Database, statements: D1PreparedStatement[], firstMustChange = false) {
  try {
    const results = await db.batch(statements);
    if (firstMustChange && !results[0]?.results.length)
      reject(409, 'El registro cambió. Actualiza antes de intentarlo de nuevo.');
  } catch {
    reject(
      409,
      'La solicitud cambió o entra en conflicto con otro período. Actualiza e inténtalo de nuevo.',
    );
  }
}
export async function effectiveManualSubscription(
  db: D1Database,
  tenantId: string,
  at = new Date().toISOString(),
) {
  const any = await db
    .prepare('SELECT id FROM manual_subscription_periods WHERE tenant_id=? LIMIT 1')
    .bind(tenantId)
    .first();
  if (!any) return null; // Existing plans retain their current behavior until explicitly migrated by an administrator.
  return Boolean(
    await db
      .prepare(
        `SELECT p.id FROM manual_subscription_periods p JOIN subscriptions s ON s.tenant_id=p.tenant_id AND s.plan_id=p.plan_id AND s.active=1 WHERE p.tenant_id=? AND p.status='active' AND p.starts_at<=? AND p.ends_at>? LIMIT 1`,
      )
      .bind(tenantId, at, at)
      .first(),
  );
}
export class ManualBillingService {
  private db: D1Database;
  private actor: Actor;
  constructor(db: D1Database, actor: Actor) {
    this.db = db;
    this.actor = actor;
  }
  async overview() {
    owner(this.actor);
    const tenant = this.actor.tenant.id;
    const [plans, requests, periods, subscriptions] = await this.db.batch([
      this.db.prepare(
        "SELECT id,name,price,annual_price_cents AS annualPriceCents FROM plans WHERE id='pro' ORDER BY price",
      ),
      this.db
        .prepare(
          'SELECT * FROM manual_plan_requests WHERE tenant_id=? ORDER BY created_at DESC,id DESC LIMIT 50',
        )
        .bind(tenant),
      this.db
        .prepare(
          'SELECT * FROM manual_subscription_periods WHERE tenant_id=? ORDER BY ends_at DESC LIMIT 50',
        )
        .bind(tenant),
      this.db
        .prepare('SELECT plan_id,active,updated_at FROM subscriptions WHERE tenant_id=?')
        .bind(tenant),
    ]);
    const all = periods.results as unknown as ManualPeriod[];
    const now = new Date().toISOString();
    const current = all.find((p) => p.starts_at <= now && p.ends_at > now) || all[0] || null;
    const plan = subscriptions.results[0] as
      { plan_id: string; active: number; updated_at: string } | undefined;
    return {
      plans: plans.results,
      requests: requests.results,
      periods: all,
      current,
      notice: subscriptionNotice(current),
      ...(plan ? { subscription: billingTimeline(current, plan, Date.parse(now)) } : {}),
    };
  }
  async request(input: unknown, key: string) {
    owner(this.actor);
    const data = validate(manualPlanRequestSchema, input);
    const cycle = 'billingCycle' in data ? data.billingCycle : 'legacy';
    const months = 'months' in data ? data.months : 1;
    const durationMonths = cycle === 'annual' ? 12 : cycle === 'monthly' ? 1 : null;
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(key))
      reject(422, 'Se requiere una clave de idempotencia válida.');
    const tenant = this.actor.tenant.id;
    const previous = await this.db
      .prepare('SELECT * FROM manual_plan_requests WHERE tenant_id=? AND idempotency_key=?')
      .bind(tenant, key)
      .first<ManualRequest>();
    if (previous) {
      if (
        previous.plan_id !== data.planId ||
        previous.months !== months ||
        (previous.billing_cycle || 'legacy') !== cycle
      )
        reject(409, 'La clave ya pertenece a otra solicitud.');
      return previous;
    }
    if (data.planId !== 'pro')
      reject(
        422,
        'Empresa se conserva para suscripciones históricas; las nuevas contrataciones usan Pro.',
      );
    const plan = await this.db
      .prepare('SELECT name,price,annual_price_cents AS annualPriceCents FROM plans WHERE id=?')
      .bind(data.planId)
      .first<{ name: string; price: number; annualPriceCents: number | null }>();
    if (!plan || plan.price <= 0) reject(422, 'El plan requiere revisión por RutaNova.');
    let unitPrice: number;
    try {
      unitPrice = priceForCycle(plan!, cycle === 'annual' ? 'annual' : 'monthly');
    } catch {
      return reject(422, 'El precio del plan no está disponible.');
    }
    if (unitPrice <= 0) return reject(422, 'El precio del plan requiere revisión.');
    const id = crypto.randomUUID();
    await atomic(this.db, [
      this.db
        .prepare(
          'INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key,billing_cycle,duration_months) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        )
        .bind(
          id,
          tenant,
          this.actor.user.id,
          data.planId,
          plan!.name,
          unitPrice,
          months,
          unitPrice * months,
          key,
          cycle,
          durationMonths,
        ),
      recordAudit(this.db, this.actor, tenant, 'billing.requested', id, {
        planId: data.planId,
        months: durationMonths || months,
        billingCycle: cycle,
      }),
    ]);
    return this.db
      .prepare('SELECT * FROM manual_plan_requests WHERE tenant_id=? AND id=?')
      .bind(tenant, id)
      .first();
  }
  async report(requestId: string, input: unknown) {
    owner(this.actor);
    const data = validate(manualPaymentSchema, input);
    const tenant = this.actor.tenant.id;
    const row = await this.db
      .prepare('SELECT * FROM manual_plan_requests WHERE id=? AND tenant_id=?')
      .bind(requestId, tenant)
      .first<ManualRequest>();
    if (!row) return reject(404, 'Solicitud no encontrada.');
    if (
      row.status === 'payment_reported' &&
      row.payment_method === data.method &&
      row.payment_reference === data.reference &&
      row.reported_amount_cents === data.amountCents
    )
      return { reported: true, activated: false };
    if (row.status !== 'requested') reject(409, 'La solicitud ya está en revisión o fue resuelta.');
    await atomic(
      this.db,
      [
        this.db
          .prepare(
            "UPDATE manual_plan_requests SET status='payment_reported',payment_method=?,payment_reference=?,reported_amount_cents=?,payment_reported_at=? WHERE id=? AND tenant_id=? RETURNING id",
          )
          .bind(
            data.method,
            data.reference,
            data.amountCents,
            new Date().toISOString(),
            requestId,
            tenant,
          ),
        recordAudit(
          this.db,
          this.actor,
          tenant,
          'billing.payment_reported',
          requestId,
          {
            method: data.method,
            verified: false,
          },
          true,
        ),
      ],
      true,
    );
    return { reported: true, activated: false };
  }
  async queue(page = 1) {
    platform(this.actor);
    if (!Number.isInteger(page) || page < 1 || page > 10000) reject(422, 'Página inválida.');
    const rows = await this.db
      .prepare(
        "SELECT r.*,t.name AS tenant_name FROM manual_plan_requests r JOIN tenants t ON t.id=r.tenant_id ORDER BY CASE r.status WHEN 'payment_reported' THEN 0 WHEN 'requested' THEN 1 ELSE 2 END,r.created_at DESC LIMIT 20 OFFSET ?",
      )
      .bind((page - 1) * 20)
      .all();
    const periods = await this.db
      .prepare(
        'SELECT * FROM manual_subscription_periods WHERE id IN (SELECT value FROM json_each(?))',
      )
      .bind(JSON.stringify(rows.results.map(({ id }) => id)))
      .all();
    return { requests: rows.results, periods: periods.results, page, pageSize: 20 };
  }
  private async verifiedOperator() {
    platform(this.actor);
    const operator = await this.db
      .prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
      .bind(this.actor.user.id)
      .first();
    if (!operator) reject(403, 'Se requiere un operador con correo verificado.');
  }
  async verifiedPayment(tenantId: string, input: unknown, key: string) {
    await this.verifiedOperator();
    const data = validate(manualVerifiedPaymentSchema, input);
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(key))
      reject(422, 'Se requiere una clave de idempotencia válida.');
    const previous = await this.db
      .prepare('SELECT * FROM manual_plan_requests WHERE tenant_id=? AND idempotency_key=?')
      .bind(tenantId, key)
      .first<ManualRequest & { reviewed_by: string }>();
    if (previous) {
      const exactRetry =
        previous.plan_id === 'pro' &&
        previous.billing_cycle === data.billingCycle &&
        previous.payment_method === data.method &&
        previous.payment_reference === data.reference &&
        previous.amount_cents === data.amountCents &&
        previous.review_note === data.note &&
        previous.status === 'approved' &&
        previous.reviewed_by === this.actor.user.id;
      if (!exactRetry) return reject(409, 'La clave ya pertenece a otro pago.');
      const period = await this.db
        .prepare('SELECT * FROM manual_subscription_periods WHERE tenant_id=? AND id=?')
        .bind(tenantId, previous.id)
        .first<ManualPeriod>();
      if (!period) return reject(409, 'El período anterior requiere revisión.');
      return { activated: true, idempotent: true, request: previous, period };
    }
    const [subscription, plan] = await Promise.all([
      this.db
        .prepare(
          'SELECT s.plan_id,s.active,s.updated_at FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id AND t.active=1 WHERE s.tenant_id=?',
        )
        .bind(tenantId)
        .first<{ plan_id: string; active: number; updated_at: string }>(),
      this.db
        .prepare(
          "SELECT name,price,annual_price_cents AS annualPriceCents FROM plans WHERE id='pro' AND commercially_available=1",
        )
        .first<{ name: string; price: number; annualPriceCents: number | null }>(),
    ]);
    if (!subscription) return reject(404, 'Empresa no encontrada.');
    if (!subscription.active) return reject(409, 'Revisa primero la suspensión de esta empresa.');
    if (subscription.plan_id === 'empresa')
      return reject(409, 'Esta empresa conserva sus condiciones históricas.');
    if (!plan) return reject(422, 'El plan requiere revisión por RutaNova.');
    let expectedAmount: number;
    try {
      expectedAmount = priceForCycle(plan, data.billingCycle);
    } catch {
      return reject(422, 'El precio del plan no está disponible.');
    }
    if (!expectedAmount || expectedAmount !== data.amountCents)
      return reject(422, 'El importe verificado debe coincidir con el precio vigente.');
    const at = new Date().toISOString();
    const latest = await this.db
      .prepare(
        "SELECT MAX(ends_at) AS ends FROM manual_subscription_periods WHERE tenant_id=? AND plan_id='pro'",
      )
      .bind(tenantId)
      .first<{ ends: string | null }>();
    if (
      latest?.ends &&
      latest.ends > at &&
      !(await effectiveManualSubscription(this.db, tenantId, at))
    )
      return reject(409, 'Reactiva o revisa el período todavía vigente antes de renovar.');
    const startsAt = latest?.ends && latest.ends > at ? latest.ends : at;
    const months = data.billingCycle === 'annual' ? 12 : 1;
    const endsAt = addCalendarMonths(startsAt, months);
    const id = crypto.randomUUID();
    const operator = this.actor.user.id;
    await atomic(
      this.db,
      [
        this.db
          .prepare(
            `INSERT INTO manual_plan_requests(id,tenant_id,requested_by,plan_id,plan_name,unit_price_cents,months,amount_cents,idempotency_key,billing_cycle,duration_months,status,payment_method,payment_reference,reported_amount_cents,payment_reported_at,reviewed_by,review_note,reviewed_at)
           SELECT ?,?,?,'pro',?, ?,1,?,?,?,?, 'approved',?,?,?,?,?,?,?
           WHERE EXISTS(SELECT 1 FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id AND t.active=1 WHERE s.tenant_id=? AND s.plan_id=? AND s.active=1 AND s.updated_at=?)
           AND EXISTS(SELECT 1 FROM plans p WHERE p.id='pro' AND p.commercially_available=1 AND (CASE WHEN ?='annual' THEN p.annual_price_cents ELSE p.price*100 END)=?)
           RETURNING id`,
          )
          .bind(
            id,
            tenantId,
            operator,
            plan.name,
            expectedAmount,
            expectedAmount,
            key,
            data.billingCycle,
            months,
            data.method,
            data.reference,
            expectedAmount,
            at,
            operator,
            data.note,
            at,
            tenantId,
            subscription.plan_id,
            subscription.updated_at,
            data.billingCycle,
            expectedAmount,
          ),
        recordAudit(
          this.db,
          this.actor,
          tenantId,
          'billing.verified_payment',
          id,
          {
            billingCycle: data.billingCycle,
            amountCents: expectedAmount,
            startsAt,
            endsAt,
            verifiedExternally: true,
          },
          true,
        ),
        this.db
          .prepare(
            'INSERT INTO manual_subscription_periods(id,tenant_id,plan_id,starts_at,ends_at,activated_by) SELECT id,tenant_id,plan_id,?,?,? FROM manual_plan_requests WHERE id=? AND tenant_id=?',
          )
          .bind(startsAt, endsAt, operator, id, tenantId),
        this.db
          .prepare(
            "UPDATE subscriptions SET plan_id='pro',updated_at=? WHERE tenant_id=? AND EXISTS(SELECT 1 FROM manual_subscription_periods WHERE tenant_id=? AND id=?)",
          )
          .bind(at, tenantId, tenantId, id),
      ],
      true,
    );
    const [request, period] = await Promise.all([
      this.db
        .prepare('SELECT * FROM manual_plan_requests WHERE tenant_id=? AND id=?')
        .bind(tenantId, id)
        .first<ManualRequest>(),
      this.db
        .prepare('SELECT * FROM manual_subscription_periods WHERE tenant_id=? AND id=?')
        .bind(tenantId, id)
        .first<ManualPeriod>(),
    ]);
    return { activated: true, idempotent: false, request, period };
  }
  async review(requestId: string, input: unknown) {
    platform(this.actor);
    const data = validate(manualReviewSchema, input);
    const row = await this.db
      .prepare('SELECT * FROM manual_plan_requests WHERE id=?')
      .bind(requestId)
      .first<ManualRequest>();
    if (!row) return reject(404, 'Solicitud no encontrada.');
    if (row.status === 'approved' || row.status === 'rejected') {
      const prior = await this.db
        .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
        .bind(requestId)
        .first<ManualPeriod>();
      if (
        (data.decision === 'reject' &&
          row.status === 'rejected' &&
          row.review_note === data.note) ||
        (data.decision === 'approve' &&
          row.status === 'approved' &&
          prior &&
          ((!data.startsAt && row.billing_cycle !== 'legacy') ||
            (prior.starts_at === data.startsAt && prior.ends_at === data.endsAt)) &&
          row.review_note === data.note)
      )
        return { reviewed: true, idempotent: true };
      reject(409, 'Esta solicitud ya fue resuelta.');
    }
    const timestamp = new Date().toISOString();
    let startsAt = data.decision === 'approve' ? data.startsAt : undefined;
    let endsAt = data.decision === 'approve' ? data.endsAt : undefined;
    const statements: D1PreparedStatement[] = [];
    if (data.decision === 'approve') {
      if (row.status !== 'payment_reported' || row.reported_amount_cents !== row.amount_cents)
        reject(422, 'Revisa el pago y el importe antes de activar el plan.');
      const months = requestDuration(row);
      const existing = await this.db
        .prepare('SELECT plan_id FROM subscriptions WHERE tenant_id=?')
        .bind(row.tenant_id)
        .first<{ plan_id: string }>();
      if (existing?.plan_id === 'empresa' && row.plan_id !== 'empresa')
        return reject(409, 'Esta empresa conserva sus condiciones históricas.');
      const currentActive = await effectiveManualSubscription(this.db, row.tenant_id, timestamp);
      if (!startsAt || !endsAt) {
        if (!row.billing_cycle || row.billing_cycle === 'legacy')
          return reject(422, 'Indica la vigencia de la solicitud anterior.');
        const latest =
          existing?.plan_id === row.plan_id && currentActive === true
            ? await this.db
                .prepare(
                  "SELECT MAX(ends_at) ends FROM manual_subscription_periods WHERE tenant_id=? AND plan_id=? AND status='active'",
                )
                .bind(row.tenant_id, row.plan_id)
                .first<{ ends: string | null }>()
            : null;
        startsAt = latest?.ends && latest.ends > timestamp ? latest.ends : timestamp;
        endsAt = addCalendarMonths(startsAt, months);
      }
      const duration = Date.parse(endsAt) - Date.parse(startsAt);
      if (
        duration < 86400000 ||
        duration > (months * 31 + 1) * 86400000 ||
        duration < (months * 28 - 1) * 86400000 ||
        (row.billing_cycle !== 'legacy' &&
          row.billing_cycle != null &&
          endsAt !== addCalendarMonths(startsAt, months)) ||
        (row.billing_cycle !== 'legacy' &&
          row.billing_cycle != null &&
          startsAt < new Date(Date.parse(timestamp) - 300000).toISOString()) ||
        endsAt <= timestamp
      )
        reject(422, 'La vigencia debe corresponder al período solicitado y no estar vencida.');
      if (startsAt > timestamp && (existing?.plan_id !== row.plan_id || currentActive !== true))
        reject(
          422,
          'Una vigencia inicial debe comenzar ahora. Solo un período manual vigente permite renovar el mismo plan a futuro.',
        );
    }
    statements.push(
      this.db
        .prepare(
          'UPDATE manual_plan_requests SET status=?,reviewed_by=?,review_note=?,reviewed_at=? WHERE id=? RETURNING id',
        )
        .bind(
          data.decision === 'approve' ? 'approved' : 'rejected',
          this.actor.user.id,
          data.note,
          timestamp,
          requestId,
        ),
    );
    if (data.decision === 'approve') {
      statements.push(
        this.db
          .prepare(
            "INSERT INTO manual_subscription_periods(id,tenant_id,plan_id,starts_at,ends_at,activated_by) SELECT id,tenant_id,plan_id,?,?,? FROM manual_plan_requests WHERE id=? AND status='approved' AND reviewed_at=?",
          )
          .bind(startsAt!, endsAt!, this.actor.user.id, requestId, timestamp),
      );
      statements.push(
        this.db
          .prepare(
            'UPDATE subscriptions SET plan_id=?,active=1,updated_at=? WHERE tenant_id=? AND EXISTS(SELECT 1 FROM manual_subscription_periods WHERE id=? AND activated_by=?)',
          )
          .bind(row.plan_id, timestamp, row.tenant_id, requestId, this.actor.user.id),
      );
    }
    // Keep the audit immediately after the guarded UPDATE: changes() must
    // describe this transition, never a later statement in the same batch.
    statements.splice(
      1,
      0,
      recordAudit(
        this.db,
        this.actor,
        row.tenant_id,
        `billing.${data.decision === 'approve' ? 'approved' : 'rejected'}`,
        requestId,
        data.decision === 'approve'
          ? {
              startsAt,
              endsAt,
              verifiedExternally: true,
              billingCycle: row.billing_cycle || 'legacy',
              months: requestDuration(row),
            }
          : {},
        true,
      ),
    );
    await atomic(this.db, statements, true);
    return { reviewed: true, activated: data.decision === 'approve' };
  }
  async suspend(periodId: string, input: unknown) {
    await this.verifiedOperator();
    const data = validate(manualSuspensionSchema, input);
    const period = await this.db
      .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
      .bind(periodId)
      .first<ManualPeriod>();
    if (!period) return reject(404, 'Período no encontrado.');
    if (period.status === 'suspended') return { suspended: true };
    await atomic(
      this.db,
      [
        this.db
          .prepare(
            "UPDATE manual_subscription_periods SET status='suspended',suspension_note=?,suspended_by=?,suspended_at=? WHERE id=? AND status='active' AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1) RETURNING id",
          )
          .bind(
            data.note,
            this.actor.user.id,
            new Date().toISOString(),
            periodId,
            this.actor.user.id,
          ),
        recordAudit(this.db, this.actor, period.tenant_id, 'billing.suspended', periodId, {}, true),
      ],
      true,
    );
    return { suspended: true, historyPreserved: true };
  }
  async reactivate(periodId: string, input: unknown) {
    await this.verifiedOperator();
    const data = validate(manualSuspensionSchema, input);
    const period = await this.db
      .prepare('SELECT * FROM manual_subscription_periods WHERE id=?')
      .bind(periodId)
      .first<ManualPeriod>();
    if (!period) return reject(404, 'Período no encontrado.');
    if (Date.parse(period.ends_at) <= Date.now())
      return reject(409, 'El período ya venció. Registra una renovación.');
    if (period.status === 'active') return { activated: true, idempotent: true };
    await atomic(
      this.db,
      [
        this.db
          .prepare(
            `UPDATE manual_subscription_periods SET status='active'
           WHERE id=? AND status='suspended' AND ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
             AND EXISTS(SELECT 1 FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id AND t.active=1 WHERE s.tenant_id=manual_subscription_periods.tenant_id AND s.active=1 AND s.plan_id=manual_subscription_periods.plan_id)
             AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1)
           RETURNING id`,
          )
          .bind(periodId, this.actor.user.id),
        recordAudit(
          this.db,
          this.actor,
          period.tenant_id,
          'billing.reactivated',
          periodId,
          { note: data.note },
          true,
        ),
      ],
      true,
    );
    return { activated: true, idempotent: false, historyPreserved: true };
  }
}
type C = Context<AppEnvironment>;
type Guards = {
  authorize: (c: C, permission?: undefined, adminOnly?: boolean) => Promise<Principal>;
  superadmin: (c: C) => Promise<Principal>;
  body: <T extends z.ZodType>(c: C, schema: T) => Promise<z.infer<T>>;
  rateLimit: (
    c: C,
    scope: string,
    limit: number,
    seconds: number,
    identity?: string,
  ) => Promise<void>;
};
export function registerManualSubscriptions(app: Hono<AppEnvironment>, guards: Guards) {
  const route =
    (admin: boolean, action: (service: ManualBillingService, c: C) => Promise<unknown>) =>
    async (c: C) => {
      const p = admin ? await guards.superadmin(c) : await guards.authorize(c, undefined, true);
      if (
        c.req.method !== 'GET' &&
        production(c.env) &&
        (c.env.PRODUCTION_RELEASE_MODE !== 'commercial' ||
          c.env.PAID_SUBSCRIPTIONS_ENABLED !== 'true')
      )
        return c.json(
          {
            error: 'La contratación pagada aún no está habilitada en este entorno.',
            code: 'PAID_SUBSCRIPTIONS_DISABLED',
          },
          403,
        );
      if (c.req.method !== 'GET') await guards.rateLimit(c, 'manual-billing', 20, 3600, p.user.id);
      try {
        return c.json(await action(new ManualBillingService(c.env.DB, p), c));
      } catch (error) {
        if (error instanceof ManualBillingError)
          return c.json({ error: error.message, code: 'MANUAL_BILLING' }, error.status);
        throw error;
      }
    };
  app.get(
    '/api/billing',
    route(false, async (s, c) => {
      const overview = await s.overview();
      if (!production(c.env)) return overview;
      const commercial = c.env.PRODUCTION_RELEASE_MODE === 'commercial';
      const pilot = await productionPilot(c.env, c.get('principal').tenant.id);
      const subscription: ManualSubscriptionState | undefined =
        pilot?.trial_plan_id === 'pro' &&
        overview.subscription?.status === 'historical' &&
        c.get('principal').subscription?.plan === 'pro'
          ? {
              status: pilot.effective ? 'trial' : pilot.active ? 'expired' : 'suspended',
              startsAt: pilot.starts_at,
              endsAt: pilot.ends_at,
              daysRemaining: Math.max(
                0,
                Math.ceil((Date.parse(pilot.ends_at) - Date.now()) / 86400000),
              ),
            }
          : overview.subscription;
      return {
        ...overview,
        subscription,
        production: {
          beta: c.env.PRODUCTION_RELEASE_MODE === 'beta',
          commercial,
          paymentsEnabled: commercial && c.env.PAID_SUBSCRIPTIONS_ENABLED === 'true',
          pilot,
        },
      };
    }),
  );
  app.post(
    '/api/billing/requests',
    route(false, async (s, c) =>
      s.request(
        await guards.body(c, manualPlanRequestSchema),
        c.req.header('Idempotency-Key') || '',
      ),
    ),
  );
  app.post(
    '/api/billing/requests/:id/payment',
    route(false, async (s, c) =>
      s.report(c.req.param('id')!, await guards.body(c, manualPaymentSchema)),
    ),
  );
  app.get(
    '/api/admin/billing/requests',
    route(true, (s, c) => s.queue(Number(c.req.query('page') || 1))),
  );
  app.post(
    '/api/admin/billing/tenants/:id/verified-payment',
    route(true, async (s, c) =>
      s.verifiedPayment(
        c.req.param('id')!,
        await guards.body(c, manualVerifiedPaymentSchema),
        c.req.header('Idempotency-Key') || '',
      ),
    ),
  );
  app.post(
    '/api/admin/billing/requests/:id/review',
    route(true, async (s, c) =>
      s.review(c.req.param('id')!, await guards.body(c, manualReviewSchema)),
    ),
  );
  app.post(
    '/api/admin/billing/periods/:id/suspend',
    route(true, async (s, c) =>
      s.suspend(c.req.param('id')!, await guards.body(c, manualSuspensionSchema)),
    ),
  );
  app.post(
    '/api/admin/billing/periods/:id/reactivate',
    route(true, async (s, c) =>
      s.reactivate(c.req.param('id')!, await guards.body(c, manualSuspensionSchema)),
    ),
  );
}
