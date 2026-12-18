import { registerShalomExport } from './shalom-export.ts';
import type { Hono, Context } from 'hono';
import { z } from 'zod';
import type { AppEnvironment } from './types.ts';
import {
  authorize,
  feature,
  body,
  shipmentFilters,
  shipmentSelect,
  audit,
  fail,
  now,
  id,
} from './lib.ts';
import { generalReportFilename } from '../shared/calendar-date.ts';
import { shipmentWorkbook } from './excel-export.ts';
export function registerOperations(app: Hono<AppEnvironment>) {
  registerShalomExport(app);
  app.post('/api/shipments/bulk-delete', async (c) => {
    const current = await authorize(c, 'shipments:write', true);
    const data = await body(
      c,
      z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(100) }).strict(),
    );
    const ids = [...new Set(data.ids)];
    const tenantId = current.tenant.id;
    const encodedIds = JSON.stringify(ids);
    const owned = 's.tenant_id=? AND s.id IN (SELECT value FROM json_each(?))';
    // Preserve provider subscriptions and their quota/history, even after closure.
    const eligible = `${owned} AND NOT EXISTS (
      SELECT 1 FROM shipment_tracking t JOIN tracking_subscriptions sub ON sub.tracking_id=t.id
      WHERE t.shipment_id=s.id
    )`;
    // All checks, audit and deletion share one transaction. Materialized targets keep
    // the count stable while rows are being deleted.
    const [counts, , deleted] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT count(*) AS owned, sum(CASE WHEN ${eligible} THEN 1 ELSE 0 END) AS eligible
         FROM shipments s WHERE ${owned}`,
      ).bind(tenantId, encodedIds, tenantId, encodedIds),
      c.env.DB.prepare(
        `INSERT INTO audit_events(id,tenant_id,actor_id,action,metadata)
         SELECT ?,?,?,'shipment.bulk_delete',?
         WHERE (SELECT count(*) FROM shipments s WHERE ${eligible})=?`,
      ).bind(
        id(),
        tenantId,
        current.user.id,
        JSON.stringify({ ids }),
        tenantId,
        encodedIds,
        ids.length,
      ),
      c.env.DB.prepare(
        `WITH targets AS MATERIALIZED (SELECT s.id FROM shipments s WHERE ${eligible})
         DELETE FROM shipments WHERE tenant_id=? AND id IN (
           SELECT id FROM targets WHERE (SELECT count(*) FROM targets)=?
         ) RETURNING id`,
      ).bind(tenantId, encodedIds, tenantId, ids.length),
    ]);
    const count = counts.results[0] as { owned: number; eligible: number | null };
    if (count.owned !== ids.length) fail(404, 'Uno o más registros no están disponibles.');
    if (count.eligible !== ids.length)
      fail(
        409,
        'La selección contiene envíos vinculados a un seguimiento externo. Retíralos de la selección.',
      );
    if (deleted.results.length !== ids.length)
      fail(409, 'No se pudo eliminar la selección completa.');
    return c.json({ deleted: ids.length });
  });
  app.get('/api/shipments/counts', async (c) => {
    const p = await authorize(c, 'shipments:read');
    const f = shipmentFilters(c, p.tenant.id);
    const rows = await c.env.DB.prepare(
      `SELECT s.status,count(*) AS count FROM shipments s LEFT JOIN agencies a ON a.id=s.agency_id LEFT JOIN carriers c ON c.id=s.carrier_id WHERE ${f.where} GROUP BY s.status`,
    )
      .bind(...f.values)
      .all<{ status: string; count: number }>();
    return c.json({ counts: Object.fromEntries(rows.results.map((r) => [r.status, r.count])) });
  });
  const xlsx = async (c: Context<AppEnvironment>) => {
    const p = await authorize(c, 'exports:read');
    await feature(c, 'exports');
    let ids: string[] | undefined;
    if (c.req.method === 'POST') {
      const data = await body(
        c,
        z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(100) }).strict(),
      );
      ids = [...new Set(data.ids)];
    }
    const f = shipmentFilters(c, p.tenant.id);
    const where = ids ? f.where + ' AND s.id IN(SELECT value FROM json_each(?))' : f.where;
    const values = [...f.values, ...(ids ? [JSON.stringify(ids)] : []), ...f.orderValues];
    const rows = await c.env.DB.prepare(
      `${shipmentSelect} WHERE ${where} ORDER BY ${f.order} LIMIT 10001`,
    )
      .bind(...values)
      .all();
    if (ids && rows.results.length !== ids.length)
      fail(404, 'Uno o más registros no están disponibles.');
    if (rows.results.length > 10000)
      fail(422, 'La exportación supera 10.000 registros. Acota los filtros.');
    const bytes = shipmentWorkbook(rows.results);
    await audit(c, 'shipment.export', undefined, {
      format: 'xlsx',
      count: rows.results.length,
      selected: Boolean(ids),
    });
    return new Response(bytes.buffer as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${generalReportFilename()}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  };
  app.get('/api/exports/shipments.xlsx', xlsx);
  app.post('/api/exports/shipments.xlsx', xlsx);
  app.get('/api/notifications', async (c) => {
    const p = await authorize(c, 'shipments:read');
    const requestedPage = Number(c.req.query('page') || 1);
    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > 100000)
      fail(422, 'Página inválida.');
    const page = requestedPage;
    const history = c.req.query('history') === '1';
    const [rows, count] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT n.id,n.kind,n.target_at AS targetAt,n.created_at AS createdAt,n.resolved_at AS resolvedAt,n.shipment_id AS shipmentId,s.reference,s.recipient_name AS recipientName,s.delivery_method AS deliveryMethod,r.read_at AS readAt FROM notifications n JOIN shipments s ON s.id=n.shipment_id AND s.tenant_id=n.tenant_id LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=? WHERE n.tenant_id=? ${history ? '' : 'AND n.resolved_at IS NULL'} ORDER BY n.created_at DESC,n.id LIMIT 20 OFFSET ?`,
      ).bind(p.user.id, p.tenant.id, (page - 1) * 20),
      c.env.DB.prepare(
        'SELECT count(*) AS unread FROM notifications n WHERE n.tenant_id=? AND n.resolved_at IS NULL AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.user_id=?)',
      ).bind(p.tenant.id, p.user.id),
    ]);
    return c.json({
      notifications: rows.results,
      unread: Number((count.results[0] as { unread: number } | undefined)?.unread || 0),
      page,
      pageSize: 20,
    });
  });
  app.post('/api/notifications/read-all', async (c) => {
    const p = await authorize(c, 'shipments:read');
    await c.env.DB.prepare(
      'INSERT INTO notification_reads(notification_id,user_id,read_at) SELECT id,?,? FROM notifications WHERE tenant_id=? AND resolved_at IS NULL ON CONFLICT(notification_id,user_id) DO NOTHING',
    )
      .bind(p.user.id, now(), p.tenant.id)
      .run();
    return c.json({ read: true });
  });
  app.post('/api/notifications/:id/read', async (c) => {
    const p = await authorize(c, 'shipments:read');
    const row = await c.env.DB.prepare('SELECT id FROM notifications WHERE id=? AND tenant_id=?')
      .bind(c.req.param('id'), p.tenant.id)
      .first();
    if (!row) fail(404, 'Notificación no disponible.');
    await c.env.DB.prepare(
      'INSERT INTO notification_reads(notification_id,user_id,read_at) VALUES(?,?,?) ON CONFLICT(notification_id,user_id) DO NOTHING',
    )
      .bind(c.req.param('id'), p.user.id, now())
      .run();
    return c.json({ read: true });
  });
}
