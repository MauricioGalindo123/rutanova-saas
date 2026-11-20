import type { Hono } from 'hono';
import { z } from 'zod';
import { authorize, body, fail, id, now, rateLimit, superadmin } from './lib';
import type { AppContext } from './lib';
import type { AppEnvironment } from './types';

const shortNote = z.string().trim().min(10).max(1500);
const reference = z.string().trim().max(300).default('');
async function responsible(c: AppContext, tenant: string, user: string) {
  const found = await c.env.DB.prepare(
    'SELECT id FROM memberships WHERE tenant_id=? AND user_id=? AND active=1',
  )
    .bind(tenant, user)
    .first();
  if (!found) fail(422, 'Selecciona una persona activa de la misma empresa.');
}
const closureSelect = `SELECT id,tenant_id AS tenantId,reference,requested_by AS requestedBy,reason,status,
 authority_verified_at AS authorityVerifiedAt,export_disposition AS exportDisposition,export_reference AS exportReference,
 retention_decision AS retentionDecision,backup_decision AS backupDecision,review_notes AS notes,
 reviewed_by AS reviewedBy,reviewed_at AS reviewedAt,suspended_at AS suspendedAt,created_at AS createdAt
 FROM account_closure_requests`;

export function registerPrivacyOperations(app: Hono<AppEnvironment>) {
  app.get('/api/privacy/responsibles', async (c) => {
    const p = await authorize(c, undefined, true);
    const users = await c.env.DB.prepare(
      `SELECT u.id,u.name FROM memberships m JOIN user u ON u.id=m.user_id
      WHERE m.tenant_id=? AND m.active=1 ORDER BY u.name,u.id`,
    )
      .bind(p.tenant.id)
      .all();
    return c.json({ users: users.results });
  });
  app.get('/api/privacy/requests/:id/actions', async (c) => {
    const p = await authorize(c, undefined, true);
    const request = await c.env.DB.prepare(
      'SELECT id FROM privacy_requests WHERE id=? AND tenant_id=?',
    )
      .bind(c.req.param('id'), p.tenant.id)
      .first();
    if (!request) fail(404, 'Solicitud no disponible.');
    const actions = await c.env.DB.prepare(
      `SELECT id,actor_id AS actorId,kind,status,note,details,created_at AS createdAt
      FROM privacy_actions WHERE tenant_id=? AND request_id=? ORDER BY created_at,id`,
    )
      .bind(p.tenant.id, c.req.param('id'))
      .all();
    return c.json({ actions: actions.results });
  });
  app.get('/api/privacy/closure', async (c) => {
    const p = await authorize(c, undefined, true);
    const requests = await c.env.DB.prepare(
      closureSelect + ' WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100',
    )
      .bind(p.tenant.id)
      .all();
    return c.json({ requests: requests.results, automaticDeletion: false });
  });
  app.post('/api/privacy/closure', async (c) => {
    const p = await authorize(c, undefined, true);
    await rateLimit(c, 'privacy-closure', 20, 3600, p.user.id);
    const data = await body(
      c,
      z.object({ reason: shortNote, acknowledge: z.literal('SOLICITAR CIERRE') }).strict(),
    );
    const existing = await c.env.DB.prepare(
      "SELECT id FROM account_closure_requests WHERE tenant_id=? AND status IN ('requested','in_review')",
    )
      .bind(p.tenant.id)
      .first();
    if (existing) fail(409, 'Ya existe una solicitud de cierre pendiente.');
    const requestId = id(),
      at = now(),
      ref = 'CL-' + id().slice(0, 12).toUpperCase();
    const created = await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO account_closure_requests(id,tenant_id,reference,requested_by,reason,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?) RETURNING id`,
      ).bind(requestId, p.tenant.id, ref, p.user.id, data.reason, at, at),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata)
        SELECT ?,?,?,'privacy.closure_requested',?,'{}' WHERE EXISTS(SELECT 1 FROM account_closure_requests WHERE id=? AND tenant_id=?)`,
      ).bind(id(), p.tenant.id, p.user.id, requestId, requestId, p.tenant.id),
    ]);
    if (!created[0].results.length) fail(409, 'Ya existe una solicitud de cierre pendiente.');
    return c.json({ reference: ref, status: 'requested', accessSuspended: false, deleted: 0 }, 201);
  });
  app.get('/api/admin/privacy/closures', async (c) => {
    await superadmin(c);
    const requests = await c.env.DB.prepare(
      closureSelect + ' ORDER BY created_at DESC LIMIT 500',
    ).all();
    return c.json({ requests: requests.results, automaticDeletion: false });
  });
  app.patch('/api/admin/privacy/closures/:id', async (c) => {
    const p = await superadmin(c);
    await rateLimit(c, 'privacy-closure-review', 20, 3600, p.user.id);
    const data = await body(
      c,
      z
        .object({
          status: z.enum(['in_review', 'suspended', 'cancelled']),
          authorityVerified: z.boolean().default(false),
          exportDisposition: z.enum(['not_needed', 'delivered']).optional(),
          exportReference: reference,
          retentionDecision: z.string().trim().max(1500).default(''),
          backupDecision: z.string().trim().max(1500).default(''),
          notes: shortNote,
          acknowledgement: z.string().optional(),
        })
        .strict(),
    );
    const row = await c.env.DB.prepare(
      'SELECT id,tenant_id,status,authority_verified_at FROM account_closure_requests WHERE id=?',
    )
      .bind(c.req.param('id'))
      .first<{
        id: string;
        tenant_id: string;
        status: string;
        authority_verified_at: string | null;
      }>();
    if (!row) fail(404, 'Solicitud no disponible.');
    if (!['requested', 'in_review'].includes(row.status))
      fail(409, 'La solicitud ya fue resuelta.');
    if (data.status === 'suspended') {
      if (row.status !== 'in_review') fail(409, 'Revisa la solicitud antes de suspender accesos.');
      if (
        !(data.authorityVerified || row.authority_verified_at) ||
        !data.exportDisposition ||
        data.retentionDecision.length < 10 ||
        data.backupDecision.length < 10 ||
        (data.exportDisposition === 'delivered' && data.exportReference.length < 5) ||
        data.acknowledgement !== 'SUSPENDER EMPRESA SIN BORRAR'
      )
        fail(
          422,
          'Completa la verificación de representación, devolución, conservación y respaldos antes de confirmar.',
        );
      if (row.tenant_id === p.tenant.id)
        fail(422, 'El operador no puede suspender su propia empresa desde esta revisión.');
    }
    const at = now(),
      operation = id();
    const statements = [
      c.env.DB.prepare(
        `UPDATE account_closure_requests SET status=?,authority_verified_at=?,export_disposition=?,
      export_reference=?,retention_decision=?,backup_decision=?,review_notes=?,reviewed_by=?,reviewed_at=?,
      suspended_at=?,last_operation_id=?,updated_at=? WHERE id=? AND tenant_id=? AND status=? RETURNING id`,
      ).bind(
        data.status,
        row.authority_verified_at || (data.authorityVerified ? at : null),
        data.exportDisposition || null,
        data.exportReference,
        data.retentionDecision,
        data.backupDecision,
        data.notes,
        p.user.id,
        at,
        data.status === 'suspended' ? at : null,
        operation,
        at,
        row.id,
        row.tenant_id,
        row.status,
      ),
    ];
    if (data.status === 'suspended')
      statements.push(
        c.env.DB.prepare(
          `UPDATE tenants SET active=0 WHERE id=? AND EXISTS(
      SELECT 1 FROM account_closure_requests WHERE id=? AND tenant_id=? AND status='suspended' AND last_operation_id=?)`,
        ).bind(row.tenant_id, row.id, row.tenant_id, operation),
      );
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata)
      SELECT ?,?,?, 'privacy.closure_reviewed',?,? WHERE EXISTS(SELECT 1 FROM account_closure_requests WHERE id=? AND last_operation_id=?)`,
      ).bind(
        id(),
        row.tenant_id,
        p.user.id,
        row.id,
        JSON.stringify({
          status: data.status,
          accessSuspended: data.status === 'suspended',
          deleted: 0,
        }),
        row.id,
        operation,
      ),
    );
    const result = await c.env.DB.batch(statements);
    if (!result[0].results.length)
      fail(409, 'Otra revisión cambió esta solicitud. Actualiza la pantalla.');
    return c.json({
      updated: true,
      status: data.status,
      accessSuspended: data.status === 'suspended',
      deleted: 0,
      sessionScope: 'tenant_access_disabled',
      backupsDeleted: false,
    });
  });
  app.get('/api/privacy/incidents', async (c) => {
    const p = await authorize(c, undefined, true);
    const incidents = await c.env.DB.prepare(
      `SELECT id,reference,summary,severity,status,assigned_to AS assignedTo,
      detected_at AS detectedAt,review_due_at AS reviewDueAt,authority_notification AS authorityNotification,
      notification_reason AS notificationReason,communication_reference AS communicationReference,
      reviewed_at AS reviewedAt,created_at AS createdAt FROM privacy_incidents WHERE tenant_id=? ORDER BY created_at DESC LIMIT 200`,
    )
      .bind(p.tenant.id)
      .all();
    return c.json({
      incidents: incidents.results,
      communicationMode: 'manual',
      deadlineRequiresAssessment: true,
    });
  });
  app.post('/api/privacy/incidents', async (c) => {
    const p = await authorize(c, undefined, true);
    await rateLimit(c, 'privacy-incident', 20, 3600, p.user.id);
    const data = await body(
      c,
      z
        .object({
          summary: shortNote,
          severity: z.enum(['low', 'medium', 'high', 'critical']),
          detectedAt: z.iso.datetime({ offset: true }),
          assignedTo: z.string().max(100).optional(),
        })
        .strict(),
    );
    if (Date.parse(data.detectedAt) > Date.now())
      fail(422, 'La detección no puede estar en el futuro.');
    const assignedTo = data.assignedTo || p.user.id;
    await responsible(c, p.tenant.id, assignedTo);
    const requestId = id(),
      at = now(),
      ref = 'IN-' + id().slice(0, 12).toUpperCase();
    const reviewDue = new Date(Date.parse(data.detectedAt) + 48 * 3600000).toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO privacy_incidents(id,tenant_id,reference,reported_by,summary,severity,assigned_to,detected_at,review_due_at,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        requestId,
        p.tenant.id,
        ref,
        p.user.id,
        data.summary,
        data.severity,
        assignedTo,
        data.detectedAt,
        reviewDue,
        at,
        at,
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES(?,?,?,'privacy.incident_reported',?,?)`,
      ).bind(id(), p.tenant.id, p.user.id, requestId, JSON.stringify({ severity: data.severity })),
    ]);
    return c.json(
      {
        reference: ref,
        status: 'reported',
        reviewDueAt: reviewDue,
        communicationMode: 'manual',
        deadlineRequiresAssessment: true,
      },
      201,
    );
  });
  app.patch('/api/privacy/incidents/:id', async (c) => {
    const p = await authorize(c, undefined, true);
    await rateLimit(c, 'privacy-incident-review', 20, 3600, p.user.id);
    const data = await body(
      c,
      z
        .object({
          status: z.enum(['reviewing', 'escalated', 'closed']),
          assignedTo: z.string().max(100),
          authorityNotification: z.enum(['pending', 'required', 'not_required']),
          notificationReason: shortNote,
          communicationReference: reference,
        })
        .strict(),
    );
    await responsible(c, p.tenant.id, data.assignedTo);
    const incident = await c.env.DB.prepare(
      'SELECT id,status FROM privacy_incidents WHERE id=? AND tenant_id=?',
    )
      .bind(c.req.param('id'), p.tenant.id)
      .first<{ id: string; status: string }>();
    if (!incident) fail(404, 'Incidente no disponible.');
    if (incident.status === 'closed') fail(409, 'El incidente ya está cerrado.');
    if (
      data.status === 'closed' &&
      (data.authorityNotification === 'pending' ||
        (data.authorityNotification === 'required' && data.communicationReference.length < 5))
    )
      fail(422, 'Documenta la evaluación y la comunicación manual requerida antes de cerrar.');
    const at = now();
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE privacy_incidents SET status=?,assigned_to=?,authority_notification=?,notification_reason=?,
        communication_reference=?,reviewed_by=?,reviewed_at=?,updated_at=? WHERE id=? AND tenant_id=?`,
      ).bind(
        data.status,
        data.assignedTo,
        data.authorityNotification,
        data.notificationReason,
        data.communicationReference,
        p.user.id,
        at,
        at,
        incident.id,
        p.tenant.id,
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) VALUES(?,?,?,'privacy.incident_reviewed',?,?)`,
      ).bind(
        id(),
        p.tenant.id,
        p.user.id,
        incident.id,
        JSON.stringify({ status: data.status, authorityNotification: data.authorityNotification }),
      ),
    ]);
    return c.json({ updated: true, communicationMode: 'manual' });
  });
}
