import application from './index.ts';
import { productionFetch } from './production-gate.ts';
import type { Env } from './types.ts';
export default {
  fetch: (request: Request, env: Env, context: ExecutionContext) =>
    productionFetch(request, env, context, application.fetch),
};
