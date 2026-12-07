import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnvironment } from './types.ts';
import { superadmin, body, fail, rateLimit, type AppContext } from './lib.ts';
import { commercialMode, production } from './production-policy.ts';
import { changeProductionPilot, ProductionPilotError } from './production-pilots.ts';
import {
  authorizeOnboarding,
  listOnboarding,
  revokeOnboarding,
  onboardingSchema,
  onboardingRevocationSchema,
  OnboardingError,
} from './manual-onboarding.ts';
export function registerProductionRoutes(app: Hono<AppEnvironment>) {
  const onboarding =
    (action: (c: AppContext, actor: { id: string; role: string }) => Promise<unknown>) =>
    async (c: AppContext) => {
      const actor = await superadmin(c);
      if (c.req.method !== 'GET')
        await rateLimit(c, 'production-onboarding-admin', 20, 3600, actor.user.id);
      try {
        return c.json(await action(c, actor.user));
      } catch (error) {
        if (error instanceof OnboardingError) fail(error.status, error.message, error.code);
        throw error;
      }
    };
  app.get(
    '/api/admin/production/onboarding',
    onboarding((c, actor) => listOnboarding(c.env, actor)),
  );
  app.post(
    '/api/admin/production/onboarding',
    onboarding(async (c, actor) =>
      authorizeOnboarding(c.env, actor, await body(c, onboardingSchema)),
    ),
  );
  app.post(
    '/api/admin/production/onboarding/:id/revoke',
    onboarding(async (c, actor) =>
      revokeOnboarding(c.env, actor, c.req.param('id')!, await body(c, onboardingRevocationSchema)),
    ),
  );
  app.get('/api/admin/production/pilots', async (c) => {
    await superadmin(c);
    if (!production(c.env)) return c.json({ pilots: [] });
    const rows = await c.env.DB.prepare(
      commercialMode(c.env)
        ? "SELECT t.id AS tenantId,t.name AS tenantName,s.plan_id AS plan,p.trial_plan_id AS trialPlan,p.starts_at AS startsAt,p.ends_at AS endsAt,p.active,p.reason FROM tenants t JOIN subscriptions s ON s.tenant_id=t.id LEFT JOIN production_pilots p ON p.tenant_id=t.id WHERE t.active=1 AND (s.plan_id='gratis' OR (s.plan_id='pro' AND p.trial_plan_id='pro')) AND NOT EXISTS(SELECT 1 FROM manual_subscription_periods m WHERE m.tenant_id=t.id) ORDER BY p.ends_at,t.id LIMIT 100"
        : 'SELECT p.tenant_id AS tenantId,t.name AS tenantName,p.starts_at AS startsAt,p.ends_at AS endsAt,p.active,p.reason FROM production_pilots p JOIN tenants t ON t.id=p.tenant_id ORDER BY p.ends_at,p.tenant_id LIMIT 100',
    ).all();
    return c.json({ pilots: rows.results, paymentsEnabled: false });
  });
  for (const action of ['grant', 'renew', 'suspend', 'finish'] as const)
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
