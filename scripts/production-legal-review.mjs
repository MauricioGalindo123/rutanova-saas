import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const LEGAL_REVIEW_VERSION = '2026-11-19-controlled-v1';
const sha = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

// Read the exact existing JSX copy without executing it or setting approval flags.
// A changed structure must be reviewed rather than silently producing a partial notice.
export function extractProductionLegalSections(source, provider) {
  if (!['brevo', 'resend'].includes(provider)) throw Error('LEGAL_PROVIDER_REQUIRED');
  const start = source.indexOf('function ProductionLegalDocument(');
  if (start < 0) throw Error('LEGAL_SOURCE_STRUCTURE_CHANGED');
  const result = {};
  for (const match of source
    .slice(start)
    .matchAll(
      /\{name === '(privacidad|terminos|tratamiento)' && \(\s*<>\s*([\s\S]*?)<\/>\s*\)\}/g,
    )) {
    if (result[match[1]]) throw Error('LEGAL_DUPLICATE_DOCUMENT');
    const rows = [];
    const remaining = match[2].replace(/<(h2|p)>([\s\S]*?)<\/\1>/g, (_, kind, text) => {
      const copy = text
        .replaceAll('{emailProvider}', provider === 'brevo' ? 'Brevo' : 'Resend')
        .replace(/\s+/g, ' ')
        .trim();
      if (/[<>{}]/.test(copy) || !copy) throw Error('LEGAL_SOURCE_STRUCTURE_CHANGED');
      rows.push({ kind, text: copy });
      return '';
    });
    if (remaining.trim() || rows.length < 6 || rows[0].kind !== 'h2')
      throw Error('LEGAL_SOURCE_STRUCTURE_CHANGED');
    result[match[1]] = rows;
  }
  if (Object.keys(result).sort().join(',') !== 'privacidad,terminos,tratamiento')
    throw Error('LEGAL_DOCUMENTS_INCOMPLETE');
  return result;
}

export function prepareLegalReview() {
  const privateDir = join(root, '.local-backups/production-private');
  const ignored = spawnSync(
    'git',
    ['check-ignore', '--quiet', '.local-backups/production-private/operator.json'],
    { cwd: root, windowsHide: true },
  );
  if (ignored.status !== 0) throw Error('LEGAL_PRIVATE_DIRECTORY_NOT_IGNORED');
  const operator = JSON.parse(readFileSync(join(privateDir, 'operator.json'), 'utf8'));
  if (!operator.legalOperatorName?.trim() || !operator.legalOperatorAddress?.trim())
    throw Error('LEGAL_OPERATOR_INCOMPLETE');
  const config = JSON.parse(readFileSync(join(root, 'wrangler.production.json'), 'utf8'));
  if (
    config.name !== 'rutanova-app' ||
    config.account_id !== '43eac60afc061c365125e19982232791' ||
    config.vars.PRODUCTION_RELEASE_MODE !== 'locked'
  )
    throw Error('LEGAL_DESTINATION_REQUIRES_REVIEW');
  const source = readFileSync(join(root, 'src/LegalPage.tsx'), 'utf8');
  const sections = extractProductionLegalSections(source, config.vars.EMAIL_PROVIDER);
  const directory = join(privateDir, 'legal-review-20261119');
  mkdirSync(directory, { recursive: true });
  const titles = {
    privacidad: 'Aviso de privacidad de RutaNova',
    terminos: 'Condiciones de la beta gratuita',
    tratamiento: 'Tratamiento de datos por cuenta del negocio',
  };
  const files = {};
  const safeLine = (value) =>
    String(value)
      .replace(/[\r\n]+/g, ' ')
      .trim();
  for (const [name, rows] of Object.entries(sections)) {
    const content =
      '# ' +
      titles[name] +
      '\n\nBORRADOR PRIVADO PARA REVISIÓN. NO APROBADO NI PUBLICADO.\n\n' +
      'Versión propuesta: ' +
      LEGAL_REVIEW_VERSION +
      '\n\n' +
      '## Operador y canal de atención\n\n' +
      safeLine(operator.legalOperatorName) +
      '\n\n' +
      (operator.legalOperatorRuc ? 'RUC: ' + safeLine(operator.legalOperatorRuc) + '\n\n' : '') +
      safeLine(operator.legalOperatorAddress) +
      '\n\n' +
      config.vars.LEGAL_CONTACT_EMAIL +
      '\n\n' +
      rows.map((row) => (row.kind === 'h2' ? '## ' : '') + row.text).join('\n\n') +
      '\n';
    const filename = name.toUpperCase() + '.md';
    writeFileSync(join(directory, filename), content);
    files[name] = {
      filename,
      sha256: sha(content),
      paragraphs: rows.filter((row) => row.kind === 'p').length,
    };
  }
  const pending = [
    'Owner must review publication of the exact legal name, address and contact; RUC remains optional.',
    'Review roles of operator/business and applicable account/customer privacy information.',
    'Confirm retention periods and handling of backups, exports, closure and rights requests; no automatic deletion is enabled.',
    'Review actual Cloudflare/Brevo contracting entities, subprocessors, transfers and appropriate safeguards; do not promise Peru-only hosting.',
    'Confirm monitored privacy channel, responsible person and incident/rights procedures before real customer beta.',
    'Approve these exact texts and version explicitly; commercial/public beta approval remains separate from technical tests.',
  ];
  const report = {
    preparedAt: new Date().toISOString(),
    privateOnly: true,
    source: 'src/LegalPage.tsx',
    sourceSha256: sha(source),
    proposedVersion: LEGAL_REVIEW_VERSION,
    provider: config.vars.EMAIL_PROVIDER,
    files,
    ownerIdentityComplete: true,
    rucRequired: false,
    legalApproved: false,
    approvalFlagsChanged: false,
    operatorFileChanged: false,
    cloudflareChanged: false,
    pending,
  };
  writeFileSync(
    join(directory, 'LEGAL_REVIEW_MANIFEST.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  writeFileSync(
    join(directory, 'LEEME.md'),
    '# Revisión privada de avisos\n\nLee PRIVACIDAD.md, TERMINOS.md y TRATAMIENTO.md. Incluyen tu identidad y domicilio del archivo privado, que serán visibles si autorizas su publicación posterior. No compartas esta carpeta en GitHub.\n\nEstos textos reproducen el contenido de producción existente; su extracción y huellas no certifican cumplimiento legal. La aprobación de esta revisión no se presume del llenado de operator.json.\n\nAntes de aprobar, confirma los puntos de pending en LEGAL_REVIEW_MANIFEST.json. No se ha cambiado approvedLegalVersion ni los flags de Cloudflare.\n\nLa referencia oficial para la revisión de protección de datos es https://www.gob.pe/institucion/anpd/campa%C3%B1as/128319-nuevo-reglamento-de-proteccion-de-datos-personales y el reglamento publicado en https://busquedas.elperuano.pe/dispositivo/SE/2349653-1 .\n',
  );
  return {
    prepared: true,
    privateOnly: true,
    files: Object.values(files).map((row) => row.filename),
    proposedVersion: LEGAL_REVIEW_VERSION,
    provider: report.provider,
    legalApproved: false,
    identityPrinted: false,
    cloudflareChanged: false,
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
