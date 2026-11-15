import { readFileSync, writeFileSync, mkdirSync, realpathSync, lstatSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readCatalogWorkbook } from '../server/excel-import.ts';
import { analyzeCatalogWorkbook } from '../shared/catalog-workbook.ts';
import { csvIdentity, catalogCsvText } from '../shared/catalog-csv.ts';
import { classifyAgencyReview, AGENCY_REVIEW_STATES } from '../shared/catalog-verification.ts';
const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--file') throw Error('USE --file historical.xlsx');
const source = readFileSync(resolve(args[1]));
const sourceHash = createHash('sha256').update(source).digest('hex');
const today = '2026-11-13';
const a = analyzeCatalogWorkbook(readCatalogWorkbook(source), today);
const target = join(
  root,
  '.local-backups',
  'catalog-national-20261113',
  'outputs',
  'national-review',
);
mkdirSync(target, { recursive: true });
if (
  lstatSync(target).isSymbolicLink() ||
  !realpathSync(target).startsWith(realpathSync(root) + sep) ||
  spawnSync('git', ['check-ignore', '-q', '--', target], { cwd: root }).status !== 0
)
  throw Error('OUTPUT_MUST_BE_PRIVATE_AND_IGNORED');
const knownInconsistencies = new Set(['marvisur_9', 'marvisur_18', 'marvisur_25', 'marvisur_198']);
const seen = new Map();
const records = a.records.map((r) => {
  const fields = r.sourceMetadata.fields;
  const key = r.carrierId + '\0' + csvIdentity(r.name) + '\0' + csvIdentity(r.address);
  const duplicate = seen.get(key) || null;
  seen.set(key, r.externalId);
  const inconsistent = knownInconsistencies.has(r.externalId);
  const state = classifyAgencyReview(
    {
      carrierId: r.carrierId,
      published: r.sourcePublished === null ? null : r.sourcePublished === 1,
      inconsistent,
      currentOperationConfirmed: false,
      destinationCollectionConfirmed: false,
      closedConfirmed: false,
      restrictions: [],
      evidenceUrl: null,
      evidenceDate: null,
      commercialPermissionReference: null,
    },
    today,
  );
  return {
    carrier: r.carrierId,
    stableId: r.externalId,
    name: r.name,
    department: r.department,
    province: r.province,
    district: r.district,
    locality: r.locality,
    address: r.address,
    reference: r.reference,
    latitude: r.latitude,
    longitude: r.longitude,
    state: state.state,
    commerciallyEligible: false,
    active: false,
    historicalPublished: r.sourcePublished,
    historicalDispatch: r.services.dropOff ?? null,
    historicalCollectionFlag: r.services.pickup ?? null,
    currentOfficialListingConfirmed: null,
    currentOperationConfirmed: null,
    currentDispatchConfirmed: null,
    destinationCollectionConfirmed: null,
    homePickupConfirmed: null,
    historicalCandidate:
      r.sourcePublished === 1 &&
      r.destinationSuggested === 1 &&
      r.requiresReview === 0 &&
      r.services.pickup === true &&
      !!r.department &&
      !!r.province &&
      r.address.length >= 5,
    historicalRestriction: fields.cobertura_o_restricciones || '',
    historicalReviewRequired: r.requiresReview,
    reason: inconsistent
      ? r.notes
      : r.sourcePublished !== 1
        ? 'El Excel histórico no publica esta agencia. No se constató cierre ni operación actual.'
        : 'No existe evidencia individual actual suficiente de operación y retiro en destino; el directorio accesible por buscador no confirma esta fila. Se requiere comprobación manual y permiso comercial.',
    historicalSource: r.sourceUrl,
    historicalSourceDate: r.consultedAt,
    reviewDate: today,
    attemptedCurrentSource:
      r.carrierId === 'shalom'
        ? 'https://shalom.com.pe/agencias'
        : 'https://expresomarvisur.com/sucursales',
    currentEvidence:
      r.carrierId === 'shalom'
        ? 'Extracción web sin tabla. Comprobación posterior del agente principal en navegador: búsqueda Huancayo mostró 12 fichas con nombre, localidad y dirección. No se cotejó esta fila ni se acreditó operación, retiro o permiso comercial. Sin elusión ni API autenticada.'
        : 'Extracción web sin tabla. Comprobación posterior del agente principal en navegador: sucursales abrió con título Expreso Marvisur, sin listado accesible tras carga. No se acreditó esta fila ni operación, retiro o permiso comercial. Sin elusión ni API autenticada.',
    completeLocation: !!r.department && !!r.province && !!r.district && r.address.length >= 5,
    duplicateOf: duplicate,
    commercialPermissionReference: null,
    notes: r.notes,
  };
});
const byCarrier = ['shalom', 'marvisur'].map((carrier) => {
  const rows = records.filter((r) => r.carrier === carrier);
  return {
    carrier,
    historical: rows.length,
    completeLocation: rows.filter((r) => r.completeLocation).length,
    coordinates: rows.filter((r) => r.latitude !== null && r.longitude !== null).length,
    historicalCandidates: rows.filter((r) => r.historicalCandidate).length,
    states: Object.fromEntries(
      AGENCY_REVIEW_STATES.map((s) => [s, rows.filter((r) => r.state === s).length]),
    ),
    currentOperationConfirmed: 0,
    destinationCollectionConfirmed: 0,
    commerciallyEligible: 0,
    newAgenciesIndividuallyConfirmed: 0,
  };
});
const departments = [...new Set(records.map((r) => r.department || 'SIN DEPARTAMENTO'))]
  .sort()
  .map((department) => ({
    department,
    shalom: records.filter((r) => r.department === department && r.carrier === 'shalom').length,
    marvisur: records.filter((r) => r.department === department && r.carrier === 'marvisur').length,
  }));
const report = {
  date: today,
  sourceHash,
  historicalRecords: records.length,
  duplicatesRemovedByImporter: a.duplicatesRemoved,
  possiblePhysicalDuplicates: records.filter((r) => r.duplicateOf).length,
  byCarrier,
  departments,
  newAgenciesIndividuallyConfirmed: 0,
  currentOperationConfirmed: 0,
  commerciallyEligible: 0,
  authenticatedTrackingRequests: 0,
  remoteOperations: 0,
  commercialPermissionConfirmed: false,
  sourceLimitations: [
    'Directorio Shalom: extracción web sin filas legibles; comprobación posterior del agente principal en navegador mostró 12 fichas al buscar Huancayo, sin cotejo individual con el Excel.',
    'Directorio Marvisur y PDF: extracción web directa sin filas legibles; buscador sólo aporta fragmentos indexados.',
    'La comprobación posterior del agente principal en navegador abrió sucursales Marvisur sin listado accesible; no se eludieron bloqueos ni resolvieron captchas.',
    'La verificación HTTP de red fue cancelada durante aprobación; no se ejecutó.',
    'Las cifras de páginas de Tracking son declaraciones del proveedor y difieren del Excel; no son una verificación individual ni un catálogo descargado.',
  ],
  officialBrowserObservations: {
    observedBy: 'Agente principal',
    observedOn: today,
    shalom: {
      url: 'https://shalom.com.pe/agencias',
      query: 'Huancayo',
      visibleCards: 12,
      matchedHistoricalRows: 0,
      individuallyOperationallyVerified: 0,
      visibleNames: [
        'Huancayo Jr Ica',
        'Terminal Los Andes',
        'San Carlos Huancayo',
        'Chilca Huancayo',
        'Chilca Co Leoncio Prado',
        'Av Mariscal Castilla Parq Industrial',
        'Pio Pata',
        'Av Circunvalación Cruce Con Mariategui',
        'Ciudad Universitaria',
        'Pilcomayo',
        'San Agustin De Cajas',
        'Sapallanga',
      ],
      conclusion:
        'Se observó un ejemplo de búsqueda pública, no una certificación de operación, retiro, permisos ni cobertura completa.',
    },
    marvisur: {
      url: 'https://expresomarvisur.com/sucursales',
      title: 'Expreso Marvisur',
      accessibleListingObserved: false,
    },
  },
  publicTrackingDeclarations: {
    shalom: {
      count: 566,
      synchronized: '2026-11-10',
      url: 'https://tracking-peru.com/couriers/shalom',
    },
    marvisur: {
      count: 193,
      synchronized: '2026-10-22',
      url: 'https://tracking-peru.com/couriers/marvisur',
    },
  },
};
writeFileSync(join(target, 'master-review.json'), JSON.stringify({ report, records }, null, 2));
const cols = Object.keys(records[0]);
const csv = (selected) =>
  '\uFEFF' +
  catalogCsvText([
    cols,
    ...selected.map((r) =>
      cols.map((k) =>
        r[k] === null ? '' : typeof r[k] === 'boolean' ? (r[k] ? '1' : '0') : String(r[k]),
      ),
    ),
  ]);
writeFileSync(join(target, 'agencias_rutanova_revision.csv'), csv(records));
for (const carrier of ['shalom', 'marvisur'])
  writeFileSync(
    join(target, carrier + '_agencias_revision.csv'),
    csv(records.filter((r) => r.carrier === carrier)),
  );
writeFileSync(
  join(root, 'docs', 'CATALOG_NATIONAL_REVIEW_2026-11-13.json'),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(JSON.stringify({ output: target, ...report }, null, 2));
