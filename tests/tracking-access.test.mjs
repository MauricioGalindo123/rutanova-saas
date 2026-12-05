import test from 'node:test';
import assert from 'node:assert/strict';
import { publicTrackingApiRequest, trackingWebhookRequest } from '../server/tracking-access.ts';
test('tracking public exceptions are exact GET/HEAD capabilities, never tenant paths or writes', () => {
  const path = '/api/public/tracking/' + 'a'.repeat(64);
  assert(publicTrackingApiRequest('GET', path));
  assert(publicTrackingApiRequest('HEAD', path));
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
    assert(!publicTrackingApiRequest(method, path));
  for (const value of [
    path + '/extra',
    '/api/public/business',
    path.slice(0, -1),
    path + 'a',
    '/api/public/tracking/' + 'z'.repeat(64),
  ])
    assert(!publicTrackingApiRequest('GET', value));
});
test('only signed-webhook POST gets browser-CSRF exemption; HMAC remains mandatory in route', () => {
  assert(trackingWebhookRequest('POST', '/api/integrations/tracking-peru/webhook'));
  for (const path of [
    '/api/register',
    '/api/integrations/tracking-peru/webhook/',
    '/api/integrations/tracking-peru/webhook/extra',
  ])
    assert(!trackingWebhookRequest('POST', path));
  assert(!trackingWebhookRequest('GET', '/api/integrations/tracking-peru/webhook'));
});
