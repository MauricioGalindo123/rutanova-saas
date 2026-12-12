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
  tenantFulfillment,
  now,
} from './lib.ts';
import { shipmentWorkbook } from './excel-export.ts';
export function registerOperations(app: Hono<AppEnvironment>) {
  registerShalomExport(app);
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
      `${shipmentSelect.replace(' FROM shipments s', ',g.tracking_number AS trackingNumber FROM shipments s')} LEFT JOIN shipment_tracking g ON g.shipment_id=s.id AND g.tenant_id=s.tenant_id WHERE ${where} ORDER BY ${f.order} LIMIT 10001`,
    )
      .bind(...values)
      .all();
    if (ids && rows.results.length !== ids.length)
      fail(404, 'Uno o más registros no están disponibles.');
    if (rows.results.length > 10000)
      fail(422, 'La exportación supera 10.000 registros. Acota los filtros.');
    const bytes = shipmentWorkbook(
      rows.results,
      tenantFulfillment(p.tenant).dispatchSchedule.timeZone || 'America/Lima',
    );
    await audit(c, 'shipment.export', undefined, {
      format: 'xlsx',
      count: rows.results.length,
      selected: Boolean(ids),
    });
    return new Response(bytes.buffer as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="rutanova-envios-${p.tenant.slug}-${new Date().toISOString().slice(0, 10)}.xlsx"`,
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
