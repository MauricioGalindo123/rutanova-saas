import type { Env } from './types.ts';
import { limaNow, validDate } from '../shared/fulfillment.ts';
import {
  analyzeCatalogCsv,
  CatalogCsvError,
  CSV_CARRIERS,
  physicalIdentity,
  csvGeoCompatible,
} from '../shared/catalog-csv.ts';
import type { CsvAgency, CsvCarrier } from '../shared/catalog-csv.ts';

type CsvEnv = Pick<Env, 'DB' | 'ENVIRONMENT' | 'CSV_CATALOG_LICENSES'>;
interface Grant {
  reference: string;
  commercialUse: true;
  storage: true;
  publicDisplay: true;
  expiresOn?: string;
}
const officialHosts: Record<CsvCarrier, string[]> = {
  shalom: ['shalom.com.pe', 'www.shalom.com.pe'],
  marvisur: ['expresomarvisur.com', 'www.expresomarvisur.com'],
};
export function csvLicenseGrants(env: Pick<Env, 'CSV_CATALOG_LICENSES'>, today = limaNow().date) {
  const grants: Partial<Record<CsvCarrier, Grant>> = {};
  try {
    const input = JSON.parse(env.CSV_CATALOG_LICENSES || '{}');
    for (const carrier of CSV_CARRIERS) {
      const g = input[carrier];
      if (
        g &&
        typeof g.reference === 'string' &&
        g.reference.trim().length >= 10 &&
        g.reference.length <= 500 &&
        g.commercialUse === true &&
        g.storage === true &&
        g.publicDisplay === true &&
        (g.expiresOn === undefined ||
          (typeof g.expiresOn === 'string' && validDate(g.expiresOn) && g.expiresOn >= today))
      )
        grants[carrier] = g;
    }
  } catch {
    /* Missing or malformed documentary authorization fails closed. */
  }
  return grants;
}
// Applied both to public lists and to direct submission validation, including revoked grants.
export function csvPublicVisibility(env: Pick<Env, 'CSV_CATALOG_LICENSES'>) {
  const grants = Object.entries(csvLicenseGrants(env)).map(([carrier, grant]) => ({
    carrier,
    reference: grant.reference,
  }));
  return {
    sql: "(a.external_provider IS NULL OR a.external_provider<>'manual-csv' OR (a.catalog_verification='verificada' AND a.operational_status='activa' AND json_extract(a.services,'$.pickup')=1 AND a.department<>'' AND a.province<>'' AND length(a.address)>=5 AND a.consulted_at>=date('now','-5 hours','-90 days') AND (a.is_demo=1 OR EXISTS(SELECT 1 FROM json_each(?) g WHERE json_extract(g.value,'$.carrier')=a.carrier_id AND json_extract(g.value,'$.reference')=a.license_reference))))",
    values: [JSON.stringify(grants)],
  };
}
async function digest(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function csvCatalogStatus(env: CsvEnv) {
  const grants = csvLicenseGrants(env);
  const state = await env.DB.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').first<{
    revision: number;
  }>();
  const runs = await env.DB.prepare(
    'SELECT id,is_demo AS isDemo,record_count AS records,active_count AS active,revision,created_at AS createdAt FROM catalog_csv_imports ORDER BY revision DESC LIMIT 10',
  ).all();
  return {
    revision: state?.revision || 0,
    licenses: Object.fromEntries(CSV_CARRIERS.map((c) => [c, Boolean(grants[c])])),
    runs: runs.results,
    trackingPeruRequired: false,
  };
}
function eligible(row: CsvAgency, today: string) {
  return (
    row.verificationStatus === 'verificada' &&
    row.operationalStatus === 'activa' &&
    row.services.pickup === true &&
    Boolean(row.department && row.province && row.address.length >= 5) &&
    Date.parse(today) - Date.parse(row.consultedAt) <= 90 * 86400000
  );
}
type Existing = Record<string, unknown> & {
  id: string;
  carrierId: CsvCarrier;
  name: string;
  department: string;
  province: string;
  district: string;
  address: string;
  externalProvider: string | null;
};
export interface CsvImportOptions {
  csv: string;
  isDemo: boolean;
  dryRun: boolean;
  confirm?: boolean;
  revision?: number;
  expectedDigest?: string;
}
export async function importCatalogCsv(env: CsvEnv, actorId: string, options: CsvImportOptions) {
  const today = limaNow().date,
    now = new Date().toISOString();
  const analysis = analyzeCatalogCsv(options.csv, today);
  const grants = csvLicenseGrants(env, today);
  const licenseContext = options.isDemo
    ? 'synthetic'
    : CSV_CARRIERS.filter((carrier) =>
        analysis.records.some((row) => row.carrierId === carrier),
      ).map((carrier) => [
        carrier,
        grants[carrier]?.reference || null,
        grants[carrier]?.expiresOn || null,
      ]);
  const hash = await digest(
    JSON.stringify({ csv: options.csv, isDemo: options.isDemo, licenses: licenseContext }),
  );
  const missing = new Set<string>();
  for (const row of analysis.records) {
    const host = new URL(row.sourceUrl).hostname;
    if (options.isDemo) {
      if (!/^DEMO\b/i.test(row.name) || !['example.test', 'example.invalid'].includes(host))
        throw new CatalogCsvError(
          'CSV_SYNTHETIC_REQUIRED',
          'El modo DEMO exige nombres DEMO y fuentes example.test o example.invalid.',
          row.row,
        );
    } else if (!grants[row.carrierId] || !officialHosts[row.carrierId].includes(host))
      missing.add(row.carrierId);
  }
  const state = await env.DB.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').first<{
    revision: number;
  }>();
  if (!state)
    throw new CatalogCsvError(
      'CSV_MIGRATION_REQUIRED',
      'Falta preparar la migración aditiva del catálogo CSV.',
    );
  const payload = await Promise.all(
    analysis.records.map(async (row) => ({
      ...row,
      id: 'csv-' + (await digest(row.carrierId + '\0' + row.externalId)).slice(0, 40),
      locationId:
        'loc-' +
        (await digest(row.department + '\0' + row.province + '\0' + row.district)).slice(0, 24),
      active: Number(eligible(row, today)),
      isDemo: Number(options.isDemo),
      licenseReference: options.isDemo
        ? 'SYNTHETIC-TEST-ONLY'
        : grants[row.carrierId]?.reference || '',
    })),
  );
  const carriers = [...new Set(payload.map((row) => row.carrierId))];
  const existing = await env.DB.prepare(
    'SELECT id,carrier_id AS carrierId,name,address,external_provider AS externalProvider,external_id AS externalId,department,province,district,locality,source_url AS sourceUrl,consulted_at AS consultedAt,catalog_verification AS verificationStatus,operational_status AS operationalStatus,active,latitude,longitude,agency_reference AS reference,identifier_origin AS identifierOrigin,service_type AS serviceType,csv_notes AS notes,license_reference AS licenseReference,is_demo AS isDemo,services FROM agencies WHERE carrier_id IN (SELECT value FROM json_each(?)) LIMIT 10001',
  )
    .bind(JSON.stringify(carriers))
    .all<Existing>();
  if (existing.results.length > 10000)
    throw new CatalogCsvError(
      'CSV_REVIEW_LIMIT',
      'El catálogo requiere revisión por lotes antes de importar.',
    );
  const byId = new Map(existing.results.map((row) => [row.id, row]));
  const byPhysical = new Map<string, Existing[]>();
  for (const previous of existing.results.filter((row) => row.address)) {
    const key = physicalIdentity(previous);
    byPhysical.set(key, [...(byPhysical.get(key) || []), previous]);
  }
  const changes = { inserted: 0, updated: 0, unchanged: 0, absentKept: 0 };
  for (const row of payload) {
    const previous = byId.get(row.id);
    if (
      previous &&
      (previous.carrierId !== row.carrierId ||
        previous.externalProvider !== 'manual-csv' ||
        previous.externalId !== row.externalId)
    )
      throw new CatalogCsvError(
        'CSV_ID_COLLISION',
        'El identificador colisiona con otra agencia; no se sobrescribió.',
        row.row,
      );
    const physical = (byPhysical.get(physicalIdentity(row)) || []).find(
      (previous) => previous.id !== row.id && csvGeoCompatible(previous, row),
    );
    if (row.address && physical && physical.id !== row.id)
      throw new CatalogCsvError(
        'CSV_EXISTING_DUPLICATE',
        'Existe una agencia equivalente con otro ID/proveedor. Revisa su identidad sin crear duplicados.',
        row.row,
      );
    if (!previous) changes.inserted++;
    else if (
      [
        'name',
        'address',
        'department',
        'province',
        'district',
        'locality',
        'sourceUrl',
        'consultedAt',
        'verificationStatus',
        'operationalStatus',
        'active',
        'latitude',
        'longitude',
        'reference',
        'identifierOrigin',
        'serviceType',
        'notes',
        'licenseReference',
        'isDemo',
      ].some((key) => previous[key] !== row[key as keyof typeof row])
    )
      changes.updated++;
    else if (
      JSON.stringify(JSON.parse(String(previous.services || '{}'))) !== JSON.stringify(row.services)
    )
      changes.updated++;
    else changes.unchanged++;
  }
  const incoming = new Set(payload.map((row) => row.id));
  changes.absentKept = existing.results.filter(
    (row) => row.externalProvider === 'manual-csv' && !incoming.has(row.id),
  ).length;
  const issues = [...analysis.issues];
  for (const row of payload)
    if (Date.parse(today) - Date.parse(row.consultedAt) > 90 * 86400000)
      issues.push({
        row: row.row,
        code: 'SOURCE_STALE',
        message: 'Consulta de hace más de 90 días; agencia no publicable hasta revisar.',
      });
  const preview = {
    digest: hash,
    revision: state.revision,
    rowsRead: analysis.rowsRead,
    uniqueRecords: payload.length,
    duplicatesRemoved: analysis.duplicatesRemoved,
    byCarrier: analysis.byCarrier.map((group) => ({
      ...group,
      pendingReview: payload.filter(
        (row) => row.carrierId === group.carrierId && issues.some((issue) => issue.row === row.row),
      ).length,
    })),
    issues,
    changes,
    canImport: missing.size === 0,
    missingLicenses: [...missing],
    activeRecords: payload.filter((row) => row.active).length,
    pendingRecords: payload.filter((row) => !row.active).length,
    isDemo: options.isDemo,
    records: payload.slice(0, 20).map((row) => ({
      id: row.externalId,
      carrierId: row.carrierId,
      name: row.name,
      active: Boolean(row.active),
    })),
  };
  if (options.dryRun) return { ...preview, applied: false, alreadyImported: false };
  if (missing.size)
    throw new CatalogCsvError(
      'CSV_LICENSE_REQUIRED',
      'Falta autorización documental de almacenamiento, uso comercial y consulta pública para: ' +
        [...missing].join(', ') +
        '.',
    );
  if (!options.confirm || options.expectedDigest !== hash || !Number.isInteger(options.revision))
    throw new CatalogCsvError(
      'CSV_PREVIEW_REQUIRED',
      'Valida el archivo actual y confirma la vista previa antes de importar.',
    );
  const prior = await env.DB.prepare(
    'SELECT id,revision FROM catalog_csv_imports WHERE digest=? AND is_demo=?',
  )
    .bind(hash, Number(options.isDemo))
    .first<{ id: string; revision: number }>();
  if (prior)
    return {
      ...preview,
      revision: prior.revision,
      applied: false,
      alreadyImported: true,
      importId: prior.id,
    };
  const runId = crypto.randomUUID(),
    encoded = JSON.stringify(payload);
  if (new TextEncoder().encode(encoded).length > 1500000)
    throw new CatalogCsvError(
      'CSV_TOO_LARGE',
      'Reduce el archivo y conserva sus identificadores para importar por lotes.',
    );
  const gate = ' EXISTS(SELECT 1 FROM catalog_csv_imports WHERE id=?) ';
  const locationSql =
    "INSERT INTO locations(id,department,province,district) SELECT json_extract(j.value,'$.locationId'),json_extract(j.value,'$.department'),json_extract(j.value,'$.province'),json_extract(j.value,'$.district') FROM json_each(?) j WHERE " +
    gate +
    ' ON CONFLICT DO NOTHING';
  const fields = [
    ['id', 'id'],
    ['carrier_id', 'carrierId'],
    ['name', 'name'],
    ['department', 'department'],
    ['province', 'province'],
    ['district', 'district'],
    ['address', 'address'],
    ['active', 'active'],
    ['is_demo', 'isDemo'],
    ['external_id', 'externalId'],
    ['locality', 'locality'],
    ['latitude', 'latitude'],
    ['longitude', 'longitude'],
    ['services', 'services'],
    ['source_url', 'sourceUrl'],
    ['consulted_at', 'consultedAt'],
    ['agency_reference', 'reference'],
    ['catalog_verification', 'verificationStatus'],
    ['operational_status', 'operationalStatus'],
    ['license_reference', 'licenseReference'],
    ['identifier_origin', 'identifierOrigin'],
    ['service_type', 'serviceType'],
    ['csv_notes', 'notes'],
  ];
  const columns = fields
    .map(([column]) => column)
    .concat(['location_id', 'external_provider', 'source', 'synced_at', 'updated_at']);
  const selection = fields
    .map(([, key]) => "json_extract(j.value,'$." + key + "')")
    .concat([
      "(SELECT id FROM locations WHERE department=json_extract(j.value,'$.department') AND province=json_extract(j.value,'$.province') AND district=json_extract(j.value,'$.district'))",
      "'manual-csv'",
      "'CSV manual verificado'",
      '?',
      '?',
    ]);
  const updates = columns
    .filter((column) => !['id', 'carrier_id', 'external_provider', 'external_id'].includes(column))
    .map((column) => column + '=excluded.' + column);
  const upsertSql =
    'INSERT INTO agencies(' +
    columns.join(',') +
    ') SELECT ' +
    selection.join(',') +
    ' FROM json_each(?) j WHERE ' +
    gate +
    ' ON CONFLICT(id) DO UPDATE SET ' +
    updates.join(',') +
    " WHERE agencies.carrier_id=excluded.carrier_id AND agencies.external_provider='manual-csv' AND agencies.external_id=excluded.external_id";
  try {
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO catalog_csv_imports(id,digest,is_demo,revision,actor_id,record_count,active_count,license_references,created_at) SELECT ?,?,?,revision+1,?,?,?,?,? FROM catalog_csv_state WHERE id=1 AND revision=?',
      ).bind(
        runId,
        hash,
        Number(options.isDemo),
        actorId,
        payload.length,
        preview.activeRecords,
        JSON.stringify(
          Object.fromEntries(
            carriers.map((c) => [c, options.isDemo ? 'SYNTHETIC' : grants[c]?.reference]),
          ),
        ),
        now,
        options.revision,
      ),
      env.DB.prepare(locationSql).bind(encoded, runId),
      env.DB.prepare(upsertSql).bind(now, now, encoded, runId),
      env.DB.prepare(
        'UPDATE catalog_csv_state SET revision=revision+1 WHERE id=1 AND revision=? AND ' + gate,
      ).bind(options.revision, runId),
      env.DB.prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,metadata) SELECT ?,?,'catalog.csv_import',?,? WHERE " +
          gate,
      ).bind(
        crypto.randomUUID(),
        actorId,
        runId,
        JSON.stringify({ count: payload.length, carriers, isDemo: options.isDemo, digest: hash }),
        runId,
      ),
    ]);
  } catch {
    const repeated = await env.DB.prepare(
      'SELECT id,revision FROM catalog_csv_imports WHERE digest=? AND is_demo=?',
    )
      .bind(hash, Number(options.isDemo))
      .first<{ id: string; revision: number }>();
    if (repeated)
      return {
        ...preview,
        revision: repeated.revision,
        applied: false,
        alreadyImported: true,
        importId: repeated.id,
      };
    throw new CatalogCsvError(
      'CSV_TRANSACTION_FAILED',
      'La importación se revirtió completa; el catálogo anterior se conserva.',
    );
  }
  const saved = await env.DB.prepare('SELECT id,revision FROM catalog_csv_imports WHERE id=?')
    .bind(runId)
    .first<{ id: string; revision: number }>();
  if (!saved) {
    const repeated = await env.DB.prepare(
      'SELECT id,revision FROM catalog_csv_imports WHERE digest=? AND is_demo=?',
    )
      .bind(hash, Number(options.isDemo))
      .first<{ id: string; revision: number }>();
    if (repeated)
      return {
        ...preview,
        revision: repeated.revision,
        applied: false,
        alreadyImported: true,
        importId: repeated.id,
      };
  }
  if (!saved)
    throw new CatalogCsvError(
      'CSV_REVISION_CONFLICT',
      'El catálogo cambió después de validar; vuelve a generar la vista previa.',
    );
  return {
    ...preview,
    revision: saved.revision,
    applied: true,
    alreadyImported: false,
    importId: saved.id,
  };
}
