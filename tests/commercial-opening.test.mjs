import test from 'node:test';
import assert from 'node:assert/strict';
import {
  probeCommercialOpening,
  COMMERCIAL_APP_ORIGIN,
} from '../scripts/commercial-opening-check.mjs';
import { legalPacket } from '../server/legal-documents.ts';
import { APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';

const packet = await legalPacket({
  PRODUCTION_LEGAL_APPROVED: 'true',
  PRODUCTION_LEGAL_VERSION: APPROVED_LEGAL_VERSION,
  PRODUCTION_LEGAL_EFFECTIVE_AT: '2026-11-20T17:00:00.000Z',
  LEGAL_OPERATOR_NAME: 'Persona ficticia de prueba',
  LEGAL_OPERATOR_ADDRESS: 'Dirección ficticia privada',
  LEGAL_CONTACT_EMAIL: 'rutanovasaas@gmail.com',
});
function fixture(changes = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    assert.equal(new URL(url).origin, COMMERCIAL_APP_ORIGIN);
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, undefined);
    const path = new URL(url).pathname;
    calls.push(path);
    if (changes[path]) return changes[path]();
    if (path === '/api/health') return Response.json({ status: 'ok' });
    if (path === '/api/production/status')
      return Response.json({
        commercial: true,
        publicRegistrationEnabled: true,
        paymentsEnabled: false,
      });
    if (path === '/api/legal/documents') return Response.json(packet);
    return new Response('<html><script src="/assets/application-build.js"></script></html>', {
      headers: { 'content-type': 'text/html' },
    });
  };
  return { fetch, calls };
}
test('preflight HTTPS sólo declara disponibilidad con registro comercial explícito, legales exactos y pagos apagados', async () => {
  const f = fixture(),
    report = await probeCommercialOpening(f.fetch);
  assert.equal(report.httpReady, true);
  assert.equal(f.calls.length, 5);
  assert.equal(report.realAccountJourneyTested, false);
  assert.equal(report.remoteWrites, 0);
  assert.doesNotMatch(
    JSON.stringify(report),
    /Persona ficticia|Dirección ficticia|markdown|operator|cookie/,
  );
});
test('closed503, verification, beta, allowlist y pagos activos impiden abrir botones', async () => {
  for (const change of [
    { '/login': () => new Response('closed', { status: 503 }) },
    { '/api/health': () => Response.json({ status: 'closed' }) },
    {
      '/api/production/status': () =>
        Response.json({
          verification: true,
          publicRegistrationEnabled: false,
          paymentsEnabled: false,
        }),
    },
    {
      '/api/production/status': () =>
        Response.json({ beta: true, publicRegistrationEnabled: false, paymentsEnabled: false }),
    },
    {
      '/api/production/status': () =>
        Response.json({
          commercial: true,
          publicRegistrationEnabled: false,
          paymentsEnabled: false,
        }),
    },
    {
      '/api/production/status': () =>
        Response.json({ commercial: true, publicRegistrationEnabled: true, paymentsEnabled: true }),
    },
    { '/registro': () => Response.redirect('https://untrusted.example') },
  ])
    assert.equal((await probeCommercialOpening(fixture(change).fetch)).httpReady, false);
});
test('preflight no acepta otros textos legales, versiones, huellas ni una pantalla de mantenimiento200', async () => {
  for (const change of [
    { '/api/legal/documents': () => Response.json({ ...packet, version: 'old' }) },
    { '/api/legal/documents': () => Response.json({ ...packet, digest: '0'.repeat(64) }) },
    {
      '/api/legal/documents': () =>
        Response.json({
          ...packet,
          documents: packet.documents.map((doc) => ({
            ...doc,
            markdown: doc.markdown + 'modificado',
          })),
        }),
    },
    {
      '/registro': () =>
        new Response('<html>Mantenimiento</html>', { headers: { 'content-type': 'text/html' } }),
    },
    {
      '/login': () => {
        throw Error('NETWORK');
      },
    },
  ])
    assert.equal((await probeCommercialOpening(fixture(change).fetch)).httpReady, false);
});
