/** Narrow exceptions only; tracking routes still enforce feature flags, token/HMAC and ownership. */
export const publicTrackingApiRequest = (method: string, path: string) =>
  ['GET', 'HEAD'].includes(method) && /^\/api\/public\/tracking\/[a-f0-9]{64}$/.test(path);
export const trackingWebhookRequest = (method: string, path: string) =>
  method === 'POST' && path === '/api/integrations/tracking-peru/webhook';
