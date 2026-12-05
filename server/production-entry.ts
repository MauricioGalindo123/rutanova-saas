import application from './index.ts';
import { productionFetch } from './production-gate.ts';
import type { Env } from './types.ts';
import { advanceWeeklyCatalogSync } from './tracking-schedule.ts';
export default {
  fetch: (request: Request, env: Env, context: ExecutionContext) =>
    productionFetch(request, env, context, application.fetch),
  scheduled: (event: ScheduledEvent, env: Env, context: ExecutionContext) =>
    context.waitUntil(advanceWeeklyCatalogSync(env, event.scheduledTime)),
};
