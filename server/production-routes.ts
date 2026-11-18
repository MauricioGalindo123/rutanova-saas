import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnvironment } from './types.ts';
import { superadmin, body, fail, rateLimit } from './lib.ts';
import { production } from './production-policy.ts';
import { changeProductionPilot, ProductionPilotError } from './production-pilots.ts';
export function registerProductionRoutes(app: Hono<AppEnvironment>) {
  app.get('/api/admin/production/pilots', async (c) => {
    await superadmin(c);
    if (!production(c.env)) return c.json({ pilots: [] });
    const rows = await c.env.DB.prepare(
      'SELECT p.tenant_id AS tenantId,t.name AS tenantName,p.starts_at AS startsAt,p.ends_at AS endsAt,p.active,p.reason FROM production_pilots p JOIN tenants t ON t.id=p.tenant_id ORDER BY p.ends_at,p.tenant_id LIMIT 100',
    ).all();
    return c.json({ pilots: rows.results, paymentsEnabled: false });
  });
  for (const action of ['renew', 'suspend'] as const)
    app.post('/api/admin/production/pilots/:tenantId/' + action, async (c) => {
      const actor = await superadmin(c);
      if (!production(c.env)) fail(404, 'Ruta no disponible.');
      await rateLimit(c, 'production-pilot-admin', 20, 3600, actor.user.id);
      const data = await body(
        c,
        z
          .object({
            reason: z.string().trim().min(10).max(300),
            days: z.number().int().min(1).max(90).optional(),
          })
          .strict(),
      );
      const tenantId = c.req.param('tenantId');
      if (!tenantId) fail(404, 'Piloto no encontrado.');
      try {
        return c.json(await changeProductionPilot(c.env, actor.user, tenantId, action, data));
      } catch (error) {
        if (error instanceof ProductionPilotError) fail(error.status, error.message, error.code);
        throw error;
      }
    });
}
