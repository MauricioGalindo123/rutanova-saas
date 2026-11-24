import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPROVED_LEGAL_DOCUMENTS, APPROVED_LEGAL_VERSION } from '../shared/approved-legal.ts';
const root = fileURLToPath(new URL('..', import.meta.url));
export const LEGAL_REVIEW_VERSION = APPROVED_LEGAL_VERSION;
const sha = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

// Approved content is independent from JSX. Never regenerate or overwrite the
// owner's private approved originals from a rendered component.
export function extractProductionLegalSections(source, provider) {
  if (provider !== 'brevo') throw Error('LEGAL_PROVIDER_REQUIRED');
  if (
    !source.includes("import('./ApprovedLegalDocument')") ||
    !source.includes('<ApprovedLegalDocument name={document} />')
  )
    throw Error('LEGAL_SOURCE_STRUCTURE_CHANGED');
  return Object.fromEntries(
    APPROVED_LEGAL_DOCUMENTS.map((doc) => [
      doc.id,
      doc.markdown
        .split(/\n\n/)
        .filter((p) => p.trim() && !p.startsWith('# '))
        .map((text) => ({
          kind: text.startsWith('## ') ? 'h2' : 'p',
          text: text.replace(/^## /, ''),
        })),
    ]),
  );
}
export function prepareLegalReview() {
  const directories = {
    '2026-11-20-controlled-v2': 'legal-review-20261120-v2',
    '2026-11-21-commercial-v1': 'legal-commercial-proposal-20261121',
    '2026-11-23-commercial-v2': 'legal-commercial-approved-20261123',
  };
  const folder = directories[APPROVED_LEGAL_VERSION];
  if (!folder) throw Error('LEGAL_APPROVED_SOURCE_VERSION_CHANGED');
  const directory = join(root, '.local-backups/production-private', folder);
  const manifest = JSON.parse(readFileSync(join(directory, 'LEGAL_REVIEW_MANIFEST.json'), 'utf8'));
  if (manifest.proposedVersion !== APPROVED_LEGAL_VERSION)
    throw Error('LEGAL_APPROVED_SOURCE_VERSION_CHANGED');
  for (const row of Object.values(manifest.files))
    if (sha(readFileSync(join(directory, row.filename), 'utf8')) !== row.sha256)
      throw Error('LEGAL_APPROVED_ORIGINAL_CHANGED');
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  extractProductionLegalSections(
    readFileSync(join(root, 'src/LegalPage.tsx'), 'utf8'),
    config.vars.EMAIL_PROVIDER,
  );
  return {
    prepared: true,
    privateOnly: true,
    approvedVersion: APPROVED_LEGAL_VERSION,
    files: ['PRIVACIDAD.md', 'TERMINOS.md', 'TRATAMIENTO.md'],
    source: 'shared/approved-legal.ts',
    originalsPreserved: true,
    reviewFilesOverwritten: false,
    cloudflareChanged: false,
    approvalFlagsChanged: false,
    identityPrinted: false,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw Error('LEGAL_LOCAL_PREPARATION_ONLY');
    console.log(JSON.stringify(prepareLegalReview(), null, 2));
  } catch (error) {
    console.error(
      JSON.stringify({
        prepared: false,
        code: /^LEGAL_[A-Z_]+$/.test(error.message || '')
          ? error.message
          : 'LEGAL_REVIEW_REQUIRES_ATTENTION',
        privateValuesPrinted: false,
        remoteChanges: false,
      }),
    );
    process.exitCode = 1;
  }
}
