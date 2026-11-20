import type { Hono } from 'hono';
import { z } from 'zod';
import { audit, authorize, body, fail, id, now, rateLimit } from './lib';
import { retentionPreview } from './maintenance';
import type { AppEnvironment, Env } from './types';
import { privacyDeadline, validPrivacyDate } from '../shared/privacy-operations';
import { registerPrivacyOperations } from './privacy-operations';

export const CONSENT_VERSION = '2026-11-05-draft-v3';
export const TERMS_VERSION = CONSENT_VERSION;
export function consentVersion(env: Env) {
  return env.PRODUCTION_RELEASE_MODE ? env.PRODUCTION_LEGAL_VERSION || '' : CONSENT_VERSION;
}
const requestTypes = ['access', 'rectification', 'erasure', 'objection', 'information'] as const;
const statuses = ['pending_verification', 'in_progress', 'completed', 'rejected'] as const;
const intakeSchema = z
  .object({
    type: z.enum(requestTypes),
    email: z
      .email()
      .max(254)
      .transform((value) => value.toLowerCase()),
    name: z.string().trim().max(100).default(''),
    reference: z.string().trim().max(64).default(''),
    details: z
      .string()
      .trim()
      .min(10, 'Describe la solicitud con al menos 10 caracteres.')
      .max(1500),
    privacyAccepted: z.literal(true),
    website: z.literal('').optional(),
  })
  .strict();
const retentionSchema = z
  .object({
    retentionDays: z.number().int().min(30).max(1825),
    enabled: z.boolean(),
    acknowledgement: z.string().optional(),
  })
  .strict();

export function legalConfiguration(env: Env) {
  const operator = {
    name: env.LEGAL_OPERATOR_NAME?.trim() || '',
    ruc: env.LEGAL_OPERATOR_RUC?.trim() || '',
    address: env.LEGAL_OPERATOR_ADDRESS?.trim() || '',
    contactEmail: env.LEGAL_CONTACT_EMAIL?.trim() || '',
    contactUrl: env.LEGAL_CONTACT_URL?.trim() || '',
  };
  if (operator.contactEmail && !z.email().safeParse(operator.contactEmail).success)
    operator.contactEmail = '';
  if (operator.ruc && !/^\d{11}$/.test(operator.ruc)) operator.ruc = '';
  if (operator.contactUrl && !/^https:\/\//.test(operator.contactUrl)) operator.contactUrl = '';
  const pendingFields = Object.entries(operator)
    .filter(
      ([key, value]) =>
        key !== 'contactUrl' && !(env.PRODUCTION_RELEASE_MODE && key === 'ruc') && !value,
    )
    .map(([key]) => key);
  return {
    operator,
    configured:
      pendingFields.length === 0 &&
      (!env.PRODUCTION_RELEASE_MODE || env.PRODUCTION_LEGAL_APPROVED === 'true'),
    ...(env.PRODUCTION_RELEASE_MODE
      ? {
          production: true,
          emailProvider: env.EMAIL_PROVIDER || 'resend',
          legalVersion: env.PRODUCTION_LEGAL_VERSION || '',
        }
      : {}),
    pendingFields,
    consentVersion: consentVersion(env),
    retention: { mode: env.RETENTION_MODE === 'delete' ? 'delete' : 'dry-run' },
  };
}
function policy(
  env: Env,
  tenant: {
    retention_days: number;
    retention_enabled?: number;
    retention_approved_at?: string | null;
  },
) {
  return {
    retentionDays: tenant.retention_days,
    enabled: tenant.retention_enabled === 1,
    approvedAt: tenant.retention_approved_at || null,
    mode: env.RETENTION_MODE === 'delete' ? 'delete' : 'dry-run',
    automaticDeletionActive:
      env.RETENTION_MODE === 'delete' &&
      tenant.retention_enabled === 1 &&
      Boolean(tenant.retention_approved_at),
  };
}
export function registerPrivacy(app: Hono<AppEnvironment>) {
  registerPrivacyOperations(app);
  app.get('/api/legal/config', (c) => c.json(legalConfiguration(c.env)));
  app.get('/api/public/:slug/privacy-config', async (c) => {
    const tenant = await c.env.DB.prepare('SELECT name FROM tenants WHERE slug=?')
      .bind(c.req.param('slug'))
      .first<{ name: string }>();
    if (!tenant) fail(404, 'El negocio no está disponible para esta solicitud.');
    return c.json({
      tenant: { name: tenant.name },
      requestChannel: 'manual_review',
      subscriptionRequired: false,
    });
  });
  app.post('/api/public/:slug/privacy-requests', async (c) => {
    await rateLimit(c, 'privacy-request-global', 20, 3600);
    const tenant = await c.env.DB.prepare('SELECT id FROM tenants WHERE slug=?')
      .bind(c.req.param('slug'))
      .first<{ id: string }>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    await rateLimit(c, `privacy-request:${tenant.id}`, 5, 3600);
    const data = await body(c, intakeSchema);
    const requestId = id();
    const reference = 'DR-' + id().replaceAll('-', '').slice(0, 16).toUpperCase();
    const at = now();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO privacy_requests(id,reference,tenant_id,type,email,name,shipment_reference,
        details,consent_version,accepted_at,due_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        requestId,
        reference,
        tenant.id,
        data.type,
        data.email,
        data.name,
        data.reference,
        data.details,
        consentVersion(c.env),
        at,
        privacyDeadline(at, data.type),
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,action,resource_id,metadata)
        VALUES (?,?,'privacy.requested',?,?)`,
      ).bind(
        id(),
        tenant.id,
        requestId,
        JSON.stringify({ type: data.type, consentVersion: consentVersion(c.env) }),
      ),
    ]);
    return c.json(
      {
        reference,
        status: 'pending_verification',
        message:
          'Solicitud registrada. El negocio debe verificar tu identidad antes de entregar o modificar datos.',
      },
      201,
    );
  });
  app.get('/api/privacy/requests', async (c) => {
    const current = await authorize(c, undefined, true);
    const page = Math.floor(Math.max(1, Math.min(100000, Number(c.req.query('page')) || 1)));
    const pageSize = Math.floor(Math.max(1, Math.min(50, Number(c.req.query('pageSize')) || 20)));
    const status = c.req.query('status');
    if (status && !statuses.includes(status as (typeof statuses)[number]))
      fail(422, 'Estado de solicitud inválido.');
    const where = 'tenant_id=?' + (status ? ' AND status=?' : '');
    const args = [current.tenant.id, ...(status ? [status] : [])];
    const results = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT id,reference,type,email,name,shipment_reference AS shipmentReference,details,
        consent_version AS consentVersion,accepted_at AS acceptedAt,status,identity_verified_at AS identityVerifiedAt,
        review_notes AS notes,assigned_to AS assignedTo,due_date AS dueDate,
        deadline_confirmed_at AS deadlineConfirmedAt,deadline_notes AS deadlineNotes,
        response_at AS responseAt,response_channel AS responseChannel,response_reference AS responseReference,
        created_at AS createdAt,updated_at AS updatedAt FROM privacy_requests
        WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
      ).bind(...args, pageSize, (page - 1) * pageSize),
      c.env.DB.prepare(`SELECT COUNT(*) AS total FROM privacy_requests WHERE ${where}`).bind(
        ...args,
      ),
    ]);
    return c.json({
      requests: results[0].results.map((row) => {
        const request = row as Record<string, unknown>;
        return {
          ...request,
          dueDate:
            request.dueDate || privacyDeadline(String(request.acceptedAt), String(request.type)),
          deadlineRequiresConfirmation: !request.deadlineConfirmedAt,
        };
      }),
      total: Number((results[1].results[0] as { total: number }).total),
      page,
      pageSize,
    });
  });
  app.patch('/api/privacy/requests/:id', async (c) => {
    const current = await authorize(c, undefined, true);
    await rateLimit(c, 'privacy-review', 20, 3600, current.user.id);
    const data = await body(
      c,
      z
        .object({
          status: z.enum(statuses),
          identityVerified: z.boolean(),
          notes: z.string().trim().max(1000).default(''),
          assignedTo: z.string().max(100).optional(),
          dueDate: z.string().refine(validPrivacyDate, 'Fecha de vencimiento inválida.').optional(),
          deadlineConfirmed: z.boolean().default(false),
          deadlineNotes: z.string().trim().max(1000).default(''),
          responseAt: z.iso.datetime({ offset: true }).optional(),
          responseChannel: z.enum(['email', 'postal', 'other']).optional(),
          responseReference: z.string().trim().max(300).default(''),
        })
        .strict(),
    );
    const request = await c.env.DB.prepare(
      'SELECT id,identity_verified_at,assigned_to,due_date,deadline_confirmed_at,accepted_at,type,response_at,response_channel,response_reference FROM privacy_requests WHERE tenant_id=? AND id=?',
    )
      .bind(current.tenant.id, c.req.param('id'))
      .first<{
        id: string;
        identity_verified_at: string | null;
        assigned_to: string | null;
        due_date: string | null;
        deadline_confirmed_at: string | null;
        accepted_at: string;
        type: string;
        response_at: string | null;
        response_channel: string | null;
        response_reference: string;
      }>();
    if (!request) fail(404, 'Solicitud no disponible.');
    if (
      ['in_progress', 'completed'].includes(data.status) &&
      !(data.identityVerified || request.identity_verified_at)
    )
      fail(
        422,
        'Verifica la identidad del titular antes de tramitar o completar la solicitud.',
        'IDENTITY_VERIFICATION_REQUIRED',
      );
    const assignedTo = data.assignedTo || request.assigned_to || current.user.id;
    const responsible = await c.env.DB.prepare(
      'SELECT id FROM memberships WHERE tenant_id=? AND user_id=? AND active=1',
    )
      .bind(current.tenant.id, assignedTo)
      .first();
    if (!responsible) fail(422, 'Selecciona una persona activa de la misma empresa.');
    if (data.deadlineConfirmed && data.deadlineNotes.length < 10)
      fail(422, 'Documenta la revisión del plazo y feriados antes de confirmarlo.');
    if (data.dueDate && data.dueDate !== request.due_date && !data.deadlineConfirmed)
      fail(422, 'Confirma y justifica el plazo ajustado.');
    if (
      data.responseAt &&
      (Date.parse(data.responseAt) > Date.now() ||
        Date.parse(data.responseAt) < Date.parse(request.accepted_at))
    )
      fail(422, 'La fecha de respuesta debe estar entre la recepción y el momento actual.');
    const responseAt = data.responseAt || request.response_at;
    const responseChannel = data.responseChannel || request.response_channel;
    const responseReference = data.responseReference || request.response_reference;
    if (
      ['completed', 'rejected'].includes(data.status) &&
      (!responseAt || !responseChannel || responseReference.length < 5)
    )
      fail(
        422,
        'Registra la fecha, el canal y la referencia de la respuesta manual antes de cerrar.',
        'RESPONSE_EVIDENCE_REQUIRED',
      );
    if (data.status === 'rejected' && data.notes.length < 10)
      fail(422, 'Documenta el motivo comunicado y la vía de tutela al titular.');
    const at = now();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE privacy_requests SET status=?,identity_verified_at=?,reviewed_by=?,review_notes=?,updated_at=?,
        assigned_to=?,due_date=?,deadline_confirmed_at=?,deadline_notes=?,response_at=?,response_channel=?,response_reference=?
        WHERE tenant_id=? AND id=?`,
      ).bind(
        data.status,
        request.identity_verified_at || (data.identityVerified ? at : null),
        current.user.id,
        data.notes,
        at,
        assignedTo,
        data.dueDate || request.due_date || privacyDeadline(request.accepted_at, request.type),
        data.deadlineConfirmed ? at : request.deadline_confirmed_at,
        data.deadlineNotes,
        responseAt || null,
        responseChannel || null,
        responseReference,
        current.tenant.id,
        request.id,
      ),
      c.env.DB.prepare(
        `INSERT INTO privacy_actions(id,tenant_id,request_id,actor_id,kind,status,note,details,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`,
      ).bind(
        id(),
        current.tenant.id,
        request.id,
        current.user.id,
        data.responseAt ? 'response' : 'review',
        data.status,
        data.notes,
        JSON.stringify({
          assignedTo,
          dueDate:
            data.dueDate || request.due_date || privacyDeadline(request.accepted_at, request.type),
          deadlineConfirmed: data.deadlineConfirmed,
          deadlineNotes: data.deadlineNotes,
          responseAt,
          responseChannel,
          responseReference,
        }),
        at,
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata)
        VALUES (?,?,?,'privacy.reviewed',?,?)`,
      ).bind(
        id(),
        current.tenant.id,
        current.user.id,
        request.id,
        JSON.stringify({
          status: data.status,
          identityVerified: Boolean(request.identity_verified_at || data.identityVerified),
          assigned: true,
          deadlineConfirmed: Boolean(request.deadline_confirmed_at || data.deadlineConfirmed),
          responseRecorded: Boolean(responseAt && responseChannel && responseReference),
        }),
      ),
    ]);
    return c.json({ updated: true, status: data.status });
  });
  app.get('/api/privacy/retention', async (c) => {
    const current = await authorize(c, undefined, true);
    return c.json(policy(c.env, current.tenant));
  });
  app.patch('/api/privacy/retention', async (c) => {
    const current = await authorize(c, undefined, true);
    const data = await body(c, retentionSchema);
    if (data.enabled && data.acknowledgement !== 'CONFIRMAR RETENCION')
      fail(
        422,
        'Confirma expresamente el plazo antes de autorizar la retención.',
        'RETENTION_APPROVAL_REQUIRED',
      );
    const at = data.enabled ? now() : null;
    await c.env.DB.batch([
      c.env.DB.prepare(
        'UPDATE tenants SET retention_days=?,retention_enabled=?,retention_approved_at=? WHERE id=?',
      ).bind(data.retentionDays, Number(data.enabled), at, current.tenant.id),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata)
        VALUES (?,?,?,'privacy.retention_policy',?,?)`,
      ).bind(
        id(),
        current.tenant.id,
        current.user.id,
        current.tenant.id,
        JSON.stringify({
          days: data.retentionDays,
          enabled: data.enabled,
          mode: c.env.RETENTION_MODE === 'delete' ? 'delete' : 'dry-run',
        }),
      ),
    ]);
    return c.json(
      policy(c.env, {
        retention_days: data.retentionDays,
        retention_enabled: Number(data.enabled),
        retention_approved_at: at,
      }),
    );
  });
  app.post('/api/privacy/retention/preview', async (c) => {
    const current = await authorize(c, undefined, true);
    const eligible = await retentionPreview(c.env.DB, current.tenant.id);
    return c.json({ ...policy(c.env, current.tenant), eligible, deleted: 0, simulation: true });
  });
}
