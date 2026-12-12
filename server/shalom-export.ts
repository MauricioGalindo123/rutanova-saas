import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  authorize,
  feature,
  shipmentFilters,
  shipmentSelect,
  body,
  fail,
  audit,
  now,
} from './lib.ts';
import {
  resolveShalomRow,
  shalomDefaultsSchema,
  shalomInputSchema,
} from '../shared/shalom-export.ts';
import type { AppEnvironment } from './types.ts';
import { shalomWorkbook } from './excel-export.ts';

const pageSize = 25;
const exportLimit = 10000;
const exportRequest = z
  .object({
    ids: z.array(z.string().min(1).max(100)).min(1).max(100).optional(),
    defaults: shalomDefaultsSchema,
    changes: z
      .record(z.string().min(1).max(100), shalomInputSchema)
      .refine((changes) => Object.keys(changes).length <= exportLimit),
  })
  .strict();

export function registerShalomExport(app: Hono<AppEnvironment>) {
  app.get('/api/exports/shalom/defaults', async (c) => {
    const p = await authorize(c, 'exports:read');
    await feature(c, 'exports');
    const row = await c.env.DB.prepare(
      'SELECT settings_json FROM tenant_shalom_export_defaults WHERE tenant_id=?',
    )
      .bind(p.tenant.id)
      .first<{ settings_json: string }>();
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      defaults: row ? shalomDefaultsSchema.parse(JSON.parse(row.settings_json)) : {},
      canSave: p.membership.role === 'admin',
    });
  });
  app.put('/api/exports/shalom/defaults', async (c) => {
    const p = await authorize(c, 'exports:read', true);
    await feature(c, 'exports');
    const defaults = await body(c, shalomDefaultsSchema);
    await c.env.DB.prepare(
      'INSERT INTO tenant_shalom_export_defaults(tenant_id,settings_json,updated_at) VALUES(?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET settings_json=excluded.settings_json,updated_at=excluded.updated_at',
    )
      .bind(p.tenant.id, JSON.stringify(defaults), now())
      .run();
    await audit(c, 'shipment.export.shalom.defaults');
    return c.json({ defaults });
  });

  async function run(c: Context<AppEnvironment>, preview: boolean) {
    const p = await authorize(c, 'exports:read');
    await feature(c, 'exports');
    const input = await body(c, exportRequest);
    const f = shipmentFilters(c, p.tenant.id);
    const ids = input.ids && [...new Set(input.ids)];
    const where = ids ? f.where + ' AND s.id IN(SELECT value FROM json_each(?))' : f.where;
    const values = [...f.values, ...(ids ? [JSON.stringify(ids)] : [])];
    if (ids) {
      const count = await c.env.DB.prepare(
        `SELECT count(*) AS n FROM (${shipmentSelect} WHERE ${where})`,
      )
        .bind(...values)
        .first<{ n: number }>();
      if (count?.n !== ids.length)
        fail(404, 'Uno o más pedidos ya no están disponibles en esta selección.');
    }
    const rows = await c.env.DB.prepare(
      `${shipmentSelect} WHERE ${where} AND s.carrier_id='shalom' AND s.delivery_method='agency' ORDER BY ${f.order} LIMIT ${exportLimit + 1}`,
    )
      .bind(...values, ...f.orderValues)
      .all();
    if (rows.results.length > exportLimit)
      fail(422, 'La exportación supera 10.000 pedidos de Shalom. Acota los filtros.');
    const resolved = rows.results.map((row) => ({
      id: String(row.id),
      reference: String(row.reference),
      agency: String(row.agencyName || ''),
      location: [row.district, row.province, row.department].filter(Boolean).join(' / '),
      ...resolveShalomRow(row, input.defaults, input.changes[String(row.id)] || {}),
    }));
    const incomplete = resolved.filter((row) => row.missing.length);
    if (preview) {
      const page = Number(c.req.query('reviewPage') || 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > Math.ceil(exportLimit / pageSize))
        fail(422, 'Página inválida.');
      const shown = c.req.query('incomplete') === '1' ? incomplete : resolved;
      c.header('Cache-Control', 'private, no-store');
      return c.json({
        rows: shown
          .slice((page - 1) * pageSize, page * pageSize)
          .map(({ values: _values, ...row }) => row),
        total: resolved.length,
        incomplete: incomplete.length,
        pages: Math.max(1, Math.ceil(shown.length / pageSize)),
      });
    }
    if (!resolved.length) fail(422, 'No hay pedidos de Shalom en este alcance.');
    if (incomplete.length)
      fail(
        422,
        `Hay ${incomplete.length} pedidos con datos pendientes o inválidos. Actualiza la revisión de Shalom.`,
      );
    const bytes = shalomWorkbook(resolved.map((row) => row.values));
    await audit(c, 'shipment.export', undefined, {
      format: 'xlsx-shalom',
      count: resolved.length,
      selected: Boolean(ids),
    });
    return new Response(bytes.buffer as ArrayBuffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="rutanova-shalom.xlsx"',
        'Cache-Control': 'private, no-store',
      },
    });
  }
  app.post('/api/exports/shalom/preview', (c) => run(c, true));
  app.post('/api/exports/shalom.xlsx', (c) => run(c, false));
}
