import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  inspectAuthCredential,
  inspectTurnstileKeys,
} from '../scripts/production-access-prepare.mjs';
import { extractProductionLegalSections } from '../scripts/production-legal-review.mjs';

test('preparación de autenticación rechaza secretos débiles o reutilizados sin revelarlos', () => {
  const sample = 'd6f4a3b2e190857c6d4e03af1867c5d2f1e094b7386a52d1f07b6c9d234a8e15';
  assert.equal(inspectAuthCredential(sample).readyForIndependentUpload, true);
  assert.equal(inspectAuthCredential(sample, [sample]).readyForIndependentUpload, false);
  for (const value of [
    undefined,
    '',
    'a'.repeat(96),
    'short',
    'synthetic-' + sample,
    sample + '\n',
  ])
    assert.equal(inspectAuthCredential(value).readyForIndependentUpload, false);
  assert.equal(JSON.stringify(inspectAuthCredential(sample)).includes(sample), false);
});

test('preparación Turnstile distingue formato de validación real y rechaza claves de prueba oficiales', () => {
  for (const value of [
    undefined,
    '',
    '1x00000000000000000000AA',
    '1x0000000000000000000000000000000AA',
    '2x00000000000000000000AB',
    '3x00000000000000000000FF',
    'synthetic-key-for-testing-only',
  ]) {
    const result = inspectTurnstileKeys({ TURNSTILE_SITE_KEY: value, TURNSTILE_SECRET_KEY: value });
    assert.equal(result.TURNSTILE_SITE_KEY.formatValid, false);
    assert.equal(result.TURNSTILE_SECRET_KEY.formatValid, false);
  }
});

test('revisión legal obtiene tres avisos actuales sin aprobarlos y conserva el proveedor seleccionado', () => {
  const source = readFileSync(new URL('../src/LegalPage.tsx', import.meta.url), 'utf8');
  const brevo = extractProductionLegalSections(source, 'brevo');
  assert.deepEqual(Object.keys(brevo).sort(), ['privacidad', 'terminos', 'tratamiento']);
  assert.match(JSON.stringify(brevo), /Brevo/);
  assert.doesNotMatch(JSON.stringify(brevo), /Resend|BORRADOR|\{emailProvider\}/);
  assert.throws(() => extractProductionLegalSections(source, 'resend'), /LEGAL_PROVIDER_REQUIRED/);
  assert.throws(() => extractProductionLegalSections(source, 'unknown'), /LEGAL_PROVIDER_REQUIRED/);
  assert.throws(
    () =>
      extractProductionLegalSections(
        source.replace('<ApprovedLegalDocument name={document} />', '<ChangedLegalDocument />'),
        'brevo',
      ),
    /LEGAL_SOURCE_STRUCTURE_CHANGED/,
  );
  assert.throws(
    () =>
      extractProductionLegalSections(
        source.replace("import('./ApprovedLegalDocument')", "import('./ChangedLegalDocument')"),
        'brevo',
      ),
    /LEGAL_SOURCE_STRUCTURE_CHANGED/,
  );
});
