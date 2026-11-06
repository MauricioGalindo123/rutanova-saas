import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import { analyzeCatalogCsv, CATALOG_CSV_HEADERS } from '../shared/catalog-csv.ts';
import { limaNow } from '../shared/fulfillment.ts';
const file = process.argv[2];
if (!file) {
  console.error('Uso: npm run catalog:csv:check -- ruta/catalogo.csv');
  process.exit(2);
}
try {
  const bytes = readFileSync(file),
    csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (csv.trim().replace(/^\uFEFF/, '') === CATALOG_CSV_HEADERS.join(',')) {
    console.log(
      JSON.stringify(
        {
          file: basename(file),
          templateOnly: true,
          records: 0,
          commercialPermissionEstablished: false,
        },
        null,
        2,
      ),
    );
  } else {
    const result = analyzeCatalogCsv(csv, limaNow().date);
    console.log(
      JSON.stringify(
        {
          file: basename(file),
          sha256: createHash('sha256').update(bytes).digest('hex'),
          records: result.records.length,
          duplicatesRemoved: result.duplicatesRemoved,
          byCarrier: result.byCarrier,
          issueCounts: Object.fromEntries(
            [...new Set(result.issues.map((i) => i.code))].map((code) => [
              code,
              result.issues.filter((i) => i.code === code).length,
            ]),
          ),
          issues: result.issues,
          commercialPermissionEstablished: false,
          note: 'Validar un CSV no acredita permiso comercial ni habilita agencias. Requiere revisión documental en el servidor.',
        },
        null,
        2,
      ),
    );
  }
} catch (error) {
  console.error(
    JSON.stringify({
      valid: false,
      code: error.code || 'CSV_READ_FAILED',
      row: error.row,
      message: error.message,
    }),
  );
  process.exitCode = 1;
}
