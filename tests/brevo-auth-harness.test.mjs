import test from 'node:test';
import assert from 'node:assert/strict';
import { runBrevoAuthTest } from '../scripts/brevo-auth-check.mjs';

test(
  'Brevo: flujo completo de registro, activación, duplicados y recuperación sin red ni secretos reales',
  { timeout: 30000 },
  async () => {
    const result = await runBrevoAuthTest();
    assert.equal(result.authBackendFlowPassed, true, JSON.stringify(result));
    assert.equal(result.providerSimulated, true);
    assert.equal(result.realEmailAttempts, 0);
    assert.equal(result.realEmailsAccepted, 0);
    assert.equal(result.remoteAccountsCreated, 0);
    assert.equal(result.cloudflareChanged, false);
    assert.equal(result.localDatabaseDisposed, true);
    for (const value of Object.values(result.checks)) assert.equal(value, true);
  },
);
