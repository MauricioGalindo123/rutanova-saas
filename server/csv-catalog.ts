import { readCatalogWorkbook } from './excel-import.ts';
import { analyzeCatalogWorkbook } from '../shared/catalog-workbook.ts';
import type { WorkbookAgency } from '../shared/catalog-workbook.ts';
import type { Env } from './types.ts';
import { limaNow, validDate } from '../shared/fulfillment.ts';
import { findUbigeoByNames } from '../shared/peru-ubigeo.ts';
import {
  analyzeCatalogCsv,
  CatalogCsvError,
  CSV_CARRIERS,
  physicalIdentity,
  csvGeoCompatible,
} from '../shared/catalog-csv.ts';
import type { CsvAgency, CsvCarrier } from '../shared/catalog-csv.ts';
import {
  assertStagingWorkbook,
  stagingWorkbookCandidate,
  stagingWorkbookMetadata,
  stagingWorkbookVisibility,
  STAGING_WORKBOOK_SHA256,
} from './staging-workbook.ts';
import type { StagingWorkbookEnvironment } from './staging-workbook.ts';
import {
  assertProductionWorkbook,
  productionWorkbookCandidate,
  productionWorkbookMetadata,
  PRODUCTION_WORKBOOK_SHA256,
} from './production-workbook.ts';
import type { ProductionWorkbookEnvironment } from './production-workbook.ts';

type CsvEnv = Pick<
  Env,
  'DB' | 'CSV_CATALOG_LICENSES' | 'LOGISTICS_CATALOG_CACHE_APPROVED' | 'LOGISTICS_LICENSE_REFERENCE'
> &
  StagingWorkbookEnvironment &
  ProductionWorkbookEnvironment;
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
export function csvPublicVisibility(
  env: Pick<
    Env,
    'CSV_CATALOG_LICENSES' | 'LOGISTICS_CATALOG_CACHE_APPROVED' | 'LOGISTICS_LICENSE_REFERENCE'
  > &
    StagingWorkbookEnvironment,
  tenantId?: string,
) {
  const grants = Object.entries(csvLicenseGrants(env)).map(([carrier, grant]) => ({
    carrier,
    reference: grant.reference,
  }));
  const staging = stagingWorkbookVisibility(env);
  const trackingPermission =
    env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true' &&
    Boolean(env.LOGISTICS_LICENSE_REFERENCE?.trim());
  const trackingSql =
    env.ENVIRONMENT !== 'production'
      ? '1=1'
      : "(a.external_provider IS NULL OR a.external_provider<>'tracking-peru'" +
        (trackingPermission ? ' OR a.license_reference=?)' : ')');
  const matchingGrant =
    "EXISTS(SELECT 1 FROM json_each(?) g WHERE json_extract(g.value,'$.carrier')=a.carrier_id AND json_extract(g.value,'$.reference')=a.license_reference)";
  const historical =
    "(a.external_provider='manual-csv' AND json_extract(a.source_metadata,'$.productionHistory.sha256')='" +
    PRODUCTION_WORKBOOK_SHA256 +
    "' AND json_extract(a.source_metadata,'$.productionHistory.publicDisplayApproved')=1 AND json_extract(a.source_metadata,'$.productionHistory.structuralCandidate')=1 AND a.source_published=1 AND a.destination_suggested=1 AND a.requires_review=0 AND json_extract(a.services,'$.pickup')=1 AND a.catalog_verification<>'descartada' AND a.operational_status<>'cerrada' AND a.department<>'' AND a.province<>'' AND length(a.address)>=5 AND " +
    matchingGrant +
    ')';
  return {
    sql:
      '((a.catalog_tenant_id IS NULL AND ' +
      trackingSql +
      " AND (a.external_provider IS NULL OR a.external_provider<>'manual-csv' OR (a.catalog_verification='verificada' AND a.operational_status='activa' AND (a.source_metadata='{}' OR (a.source_published=1 AND a.destination_suggested=1 AND a.requires_review=0)) AND json_extract(a.services,'$.pickup')=1 AND a.department<>'' AND a.province<>'' AND length(a.address)>=5 AND a.consulted_at>=date('now','-5 hours','-90 days') AND (a.is_demo=1 OR " +
      matchingGrant +
      ')) OR ' +
      historical +
      ' OR ' +
      staging.sql +
      '))' +
      (tenantId
        ? " OR (a.catalog_tenant_id=? AND a.external_provider='tenant-csv' AND json_extract(a.source_metadata,'$.structuralCandidate')=1 AND a.catalog_verification<>'descartada' AND a.operational_status='activa' AND json_extract(a.services,'$.pickup')=1 AND a.department<>'' AND a.province<>'' AND a.district<>'' AND length(a.address)>=5 AND a.consulted_at>=date('now','-5 hours','-90 days') AND EXISTS(SELECT 1 FROM tenant_catalog_grants tg WHERE tg.id=a.tenant_catalog_grant_id AND tg.tenant_id=a.catalog_tenant_id AND tg.active=1 AND tg.storage_approved=1 AND tg.public_display_approved=1 AND (tg.expires_on IS NULL OR tg.expires_on>=date('now','-5 hours'))))"
        : '') +
      ')',
    values: [
      ...(env.ENVIRONMENT === 'production' && trackingPermission
        ? [env.LOGISTICS_LICENSE_REFERENCE!.trim()]
        : []),
      JSON.stringify(grants),
      JSON.stringify(grants),
      ...staging.values,
      ...(tenantId ? [tenantId] : []),
    ],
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
    'SELECT id,is_demo AS isDemo,record_count AS records,active_count AS active,revision,created_at AS createdAt FROM catalog_csv_imports WHERE tenant_id IS NULL ORDER BY revision DESC LIMIT 10',
  ).all();
  return {
    revision: state?.revision || 0,
    licenses: Object.fromEntries(CSV_CARRIERS.map((c) => [c, Boolean(grants[c])])),
    runs: runs.results,
    trackingPeruRequired: false,
  };
}
function eligible(
  row: CsvAgency & {
    sourceMetadata?: unknown;
    sourcePublished?: number | null;
    destinationSuggested?: number | null;
    requiresReview?: number | null;
  },
  today: string,
) {
  return (
    (!row.sourceMetadata ||
      (row.sourcePublished === 1 && row.destinationSuggested === 1 && row.requiresReview === 0)) &&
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
export interface TenantCatalogAuthorization {
  tenantId: string;
  permissionReference: string;
  storageApproved: true;
  publicDisplayApproved: true;
  expiresOn?: string;
}
export function tenantCatalogCandidate(row: CsvAgency, today = limaNow().date) {
  return (
    row.verificationStatus !== 'descartada' &&
    row.operationalStatus === 'activa' &&
    row.services.pickup === true &&
    row.address.length >= 5 &&
    Boolean(findUbigeoByNames(row)) &&
    Date.parse(today) - Date.parse(row.consultedAt) <= 90 * 86400000
  );
}
export async function assertTenantCatalogActor(
  env: Pick<Env, 'DB'>,
  actorId: string,
  tenantId: string,
) {
  const actor = await env.DB.prepare(
    "SELECT m.id FROM memberships m JOIN user u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1 AND t.active=1",
  )
    .bind(actorId, tenantId)
    .first();
  if (!actor)
    throw new CatalogCsvError(
      'TENANT_CATALOG_FORBIDDEN',
      'Sólo el administrador verificado de este negocio puede gestionar su catálogo.',
    );
}
export async function importTenantCatalogCsv(
  env: CsvEnv,
  actorId: string,
  options: Omit<CsvImportOptions, 'isDemo'>,
  authorization: TenantCatalogAuthorization,
) {
  if (
    !authorization ||
    authorization.storageApproved !== true ||
    authorization.publicDisplayApproved !== true ||
    typeof authorization.permissionReference !== 'string' ||
    authorization.permissionReference.trim().length < 10 ||
    authorization.permissionReference.length > 500 ||
    (authorization.expiresOn !== undefined &&
      (!validDate(authorization.expiresOn) || authorization.expiresOn < limaNow().date))
  )
    throw new CatalogCsvError(
      'TENANT_CATALOG_PERMISSION_REQUIRED',
      'Declara el permiso para almacenar y mostrar este catálogo, con su referencia y vigencia.',
    );
  await assertTenantCatalogActor(env, actorId, authorization.tenantId);
  return importNormalizedCatalog(
    env,
    actorId,
    {
      csv: options.csv,
      isDemo: false,
      dryRun: options.dryRun,
      confirm: options.confirm,
      revision: options.revision,
      expectedDigest: options.expectedDigest,
      tenantScope: {
        ...authorization,
        permissionReference: authorization.permissionReference.trim(),
      },
    },
    analyzeCatalogCsv(options.csv, limaNow().date),
  );
}
export async function importCatalogCsv(env: CsvEnv, actorId: string, options: CsvImportOptions) {
  // Project the CSV contract: runtime extra properties must never enable the XLSX-only gate.
  const csvOptions: CsvImportOptions = {
    csv: options.csv,
    isDemo: options.isDemo,
    dryRun: options.dryRun,
    confirm: options.confirm,
    revision: options.revision,
    expectedDigest: options.expectedDigest,
  };
  return importNormalizedCatalog(
    env,
    actorId,
    csvOptions,
    analyzeCatalogCsv(csvOptions.csv, limaNow().date),
  );
}
export interface WorkbookImportOptions extends Omit<CsvImportOptions, 'csv'> {
  quarantine?: boolean;
  stagingTest?: boolean;
  productionHistory?: boolean;
  requestUrl?: string;
}
export function workbookQuarantineAvailable(env: Pick<Env, 'ENVIRONMENT'>, requestUrl?: string) {
  try {
    const url = new URL(requestUrl || '');
    return (
      env.ENVIRONMENT === 'development' &&
      ['http:', 'https:'].includes(url.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
export async function importCatalogWorkbook(
  env: CsvEnv,
  actorId: string,
  bytes: Uint8Array,
  options: WorkbookImportOptions,
) {
  const stagingTest = options.stagingTest === true;
  const productionHistory = options.productionHistory === true;
  if (productionHistory) {
    if (options.isDemo || stagingTest || options.quarantine !== true)
      throw new CatalogCsvError(
        'WORKBOOK_PRODUCTION_FORBIDDEN',
        'La importación histórica exige cuarentena real y no admite excepciones de staging.',
      );
    await assertProductionWorkbook(env, actorId, bytes, options.requestUrl);
  }
  if (stagingTest) {
    if (options.isDemo || options.quarantine)
      throw new CatalogCsvError(
        'WORKBOOK_STAGING_FORBIDDEN',
        'La prueba privada no admite modo DEMO ni cuarentena local.',
      );
    await assertStagingWorkbook(env, bytes, options.requestUrl);
  }
  if (
    options.quarantine &&
    !productionHistory &&
    (options.isDemo || !workbookQuarantineAvailable(env, options.requestUrl))
  )
    throw new CatalogCsvError(
      'WORKBOOK_QUARANTINE_FORBIDDEN',
      'La cuarentena sólo admite catálogo real en una base local de desarrollo autorizada.',
    );
  let analysis: ReturnType<typeof analyzeCatalogWorkbook>;
  try {
    analysis = analyzeCatalogWorkbook(readCatalogWorkbook(bytes), limaNow().date);
  } catch (error) {
    if (error instanceof CatalogCsvError) throw error;
    throw new CatalogCsvError(
      'WORKBOOK_INVALID',
      error instanceof Error ? error.message : 'Libro no válido.',
    );
  }
  return importNormalizedCatalog(
    env,
    actorId,
    {
      csv: analysis.csv,
      isDemo: options.isDemo,
      dryRun: options.dryRun,
      confirm: options.confirm,
      revision: options.revision,
      expectedDigest: options.expectedDigest,
      quarantine: options.quarantine,
      stagingTest,
      productionHistory,
    },
    analysis,
  );
}
type ImportAnalysis = ReturnType<typeof analyzeCatalogCsv> & {
  workbookSummary?: ReturnType<typeof analyzeCatalogWorkbook>['workbookSummary'];
};
async function importNormalizedCatalog(
  env: CsvEnv,
  actorId: string,
  options: CsvImportOptions & {
    quarantine?: boolean;
    stagingTest?: boolean;
    productionHistory?: boolean;
    tenantScope?: TenantCatalogAuthorization;
  },
  analysis: ImportAnalysis,
) {
  const today = limaNow().date,
    now = new Date().toISOString();
  const grants = csvLicenseGrants(env, today);
  const tenantScope = options.tenantScope;
  const provider = tenantScope ? 'tenant-csv' : 'manual-csv';
  const licenseContext = options.isDemo
    ? 'synthetic'
    : tenantScope
      ? {
          tenantId: tenantScope.tenantId,
          permissionReference: tenantScope.permissionReference,
          storage: true,
          publicDisplay: true,
          expiresOn: tenantScope.expiresOn || null,
        }
      : options.productionHistory
        ? 'PRODUCTION-HISTORICAL-QUARANTINE-NO-LICENSE'
        : options.quarantine
          ? 'LOCAL-QUARANTINE-NO-LICENSE'
          : options.stagingTest
            ? 'PRIVATE-STAGING-TEST-NO-LICENSE'
            : CSV_CARRIERS.filter((carrier) =>
                analysis.records.some((row) => row.carrierId === carrier),
              ).map((carrier) => [
                carrier,
                grants[carrier]?.reference || null,
                grants[carrier]?.expiresOn || null,
              ]);
  const hash = await digest(
    JSON.stringify({
      csv: options.csv,
      isDemo: options.isDemo,
      quarantine: Boolean(options.quarantine),
      ...(options.stagingTest ? { stagingWorkbookSha256: STAGING_WORKBOOK_SHA256 } : {}),
      ...(options.productionHistory
        ? { productionHistory: true, productionWorkbookSha256: PRODUCTION_WORKBOOK_SHA256 }
        : {}),
      licenses: licenseContext,
      workbook: analysis.workbookSummary ? analysis.records : undefined,
    }),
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
    } else if (
      !tenantScope &&
      (!grants[row.carrierId] || !officialHosts[row.carrierId].includes(host))
    )
      missing.add(row.carrierId);
  }
  const state = tenantScope
    ? (await env.DB.prepare('SELECT revision FROM tenant_catalog_state WHERE tenant_id=?')
        .bind(tenantScope.tenantId)
        .first<{ revision: number }>()) || { revision: 0 }
    : await env.DB.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').first<{
        revision: number;
      }>();
  if (!state)
    throw new CatalogCsvError(
      'CSV_MIGRATION_REQUIRED',
      'Falta preparar la migración aditiva del catálogo CSV.',
    );
  const payload = await Promise.all(
    analysis.records.map(async (source) => {
      const row = source as CsvAgency & Partial<WorkbookAgency>;
      return {
        ...row,
        id:
          (tenantScope ? 'tcsv-' : 'csv-') +
          (
            await digest(
              (tenantScope ? tenantScope.tenantId + '\0' : '') +
                row.carrierId +
                '\0' +
                row.externalId,
            )
          ).slice(0, 40),
        locationId:
          'loc-' +
          (await digest(row.department + '\0' + row.province + '\0' + row.district)).slice(0, 24),
        active: Number(
          !options.quarantine &&
            (options.stagingTest
              ? stagingWorkbookCandidate(row as WorkbookAgency)
              : tenantScope
                ? tenantCatalogCandidate(row, today)
                : eligible(row, today)),
        ),
        sourceMetadata: tenantScope
          ? {
              tenantSupplied: true,
              verificationClaim: row.verificationStatus,
              operationalClaim: row.operationalStatus,
              physicalVerificationByRutaNova: false,
              structuralCandidate: tenantCatalogCandidate(row, today),
            }
          : options.productionHistory && row.sourceMetadata
            ? productionWorkbookMetadata(row as WorkbookAgency)
            : options.stagingTest && row.sourceMetadata
              ? stagingWorkbookMetadata(row.sourceMetadata)
              : row.sourceMetadata || undefined,
        sourcePublished: row.sourcePublished ?? null,
        destinationSuggested: row.destinationSuggested ?? null,
        requiresReview: row.requiresReview ?? null,
        verificationStatus:
          tenantScope && row.verificationStatus === 'descartada'
            ? ('descartada' as const)
            : options.quarantine || options.stagingTest || tenantScope
              ? ('pendiente' as const)
              : row.verificationStatus,
        operationalStatus:
          options.stagingTest || options.productionHistory
            ? ('desconocido' as const)
            : row.operationalStatus,
        isDemo: Number(options.isDemo),
        licenseReference: tenantScope
          ? tenantScope.permissionReference
          : options.isDemo
            ? 'SYNTHETIC-TEST-ONLY'
            : options.quarantine || options.stagingTest
              ? null
              : grants[row.carrierId]?.reference || '',
      };
    }),
  );
  const carriers = [...new Set(payload.map((row) => row.carrierId))];
  const existing = await env.DB.prepare(
    'SELECT id,carrier_id AS carrierId,name,address,external_provider AS externalProvider,external_id AS externalId,department,province,district,locality,source_url AS sourceUrl,consulted_at AS consultedAt,catalog_verification AS verificationStatus,operational_status AS operationalStatus,active,latitude,longitude,agency_reference AS reference,identifier_origin AS identifierOrigin,service_type AS serviceType,csv_notes AS notes,license_reference AS licenseReference,is_demo AS isDemo,services,source_metadata AS sourceMetadata,source_published AS sourcePublished,destination_suggested AS destinationSuggested,requires_review AS requiresReview FROM agencies WHERE carrier_id IN (SELECT value FROM json_each(?)) AND ' +
      (tenantScope ? 'catalog_tenant_id=?' : 'catalog_tenant_id IS NULL') +
      ' LIMIT 10001',
  )
    .bind(JSON.stringify(carriers), ...(tenantScope ? [tenantScope.tenantId] : []))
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
    // Legacy CSV updates cannot erase source exclusions/review flags on workbook-managed IDs.
    if (
      !tenantScope &&
      previous &&
      !row.sourceMetadata &&
      previous.sourceMetadata &&
      previous.sourceMetadata !== '{}'
    ) {
      row.sourceMetadata = JSON.parse(String(previous.sourceMetadata));
      row.sourcePublished = previous.sourcePublished as 0 | 1 | null;
      row.destinationSuggested = previous.destinationSuggested as 0 | 1 | null;
      row.requiresReview = previous.requiresReview as 0 | 1 | null;
      row.active = Number(!options.quarantine && eligible(row, today));
    }
    if (
      previous &&
      (previous.carrierId !== row.carrierId ||
        previous.externalProvider !== provider ||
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
        'sourcePublished',
        'destinationSuggested',
        'requiresReview',
      ].some((key) => previous[key] !== row[key as keyof typeof row])
    )
      changes.updated++;
    else if (
      JSON.stringify(JSON.parse(String(previous.services || '{}'))) !== JSON.stringify(row.services)
    )
      changes.updated++;
    else if (
      JSON.stringify(JSON.parse(String(previous.sourceMetadata || '{}'))) !==
      JSON.stringify(row.sourceMetadata || {})
    )
      changes.updated++;
    else changes.unchanged++;
  }
  const incoming = new Set(payload.map((row) => row.id));
  changes.absentKept = existing.results.filter(
    (row) => row.externalProvider === provider && !incoming.has(row.id),
  ).length;
  const issues = analysis.issues.filter(
    (issue) => !tenantScope || issue.code !== 'VERIFICATION_PENDING',
  );
  if (tenantScope)
    for (const row of payload)
      if (!row.active)
        issues.push({
          row: row.row,
          code: 'TENANT_SOURCE_NOT_SELECTABLE',
          message:
            'Se conserva sin publicar: requiere ubicación oficial completa, dirección, recojo afirmado, estado activo y una consulta vigente; no se exige una visita física.',
        });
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
      verified: payload.filter(
        (row) => row.carrierId === group.carrierId && row.verificationStatus === 'verificada',
      ).length,
      pendingReview: payload.filter(
        (row) => row.carrierId === group.carrierId && issues.some((issue) => issue.row === row.row),
      ).length,
    })),
    issues,
    changes,
    canImport: Boolean(options.quarantine || options.stagingTest) || missing.size === 0,
    quarantine: Boolean(options.quarantine),
    ...(options.stagingTest
      ? { stagingTest: true, stagingWorkbookSha256: STAGING_WORKBOOK_SHA256 }
      : {}),
    ...(options.productionHistory
      ? {
          productionHistory: true,
          productionWorkbookSha256: PRODUCTION_WORKBOOK_SHA256,
          structuralCandidates: analysis.records.filter((row) =>
            productionWorkbookCandidate(row as WorkbookAgency),
          ).length,
          structurallyRestricted: analysis.records.filter(
            (row) => !productionWorkbookCandidate(row as WorkbookAgency),
          ).length,
          publicDisplayApproved: false,
        }
      : {}),
    ...(analysis.workbookSummary ? { workbookSummary: analysis.workbookSummary } : {}),
    missingLicenses: [...missing],
    activeRecords: payload.filter((row) => row.active).length,
    pendingRecords: payload.filter((row) => !row.active).length,
    isDemo: options.isDemo,
    ...(tenantScope
      ? {
          tenantScoped: true,
          permissionDeclaredByBusiness: true,
          operationallyVerifiedByRutaNova: false,
        }
      : {}),
    records: payload.slice(0, 20).map((row) => ({
      id: row.externalId,
      carrierId: row.carrierId,
      name: row.name,
      active: Boolean(row.active),
    })),
  };
  if (options.dryRun) return { ...preview, applied: false, alreadyImported: false };
  if (missing.size && !options.quarantine && !options.stagingTest)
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
  const runId = crypto.randomUUID();
  const boundedPayload = payload.map((row) => ({
    ...row,
    sourceMetadata: row.sourceMetadata || {},
    sourcePublished: row.sourcePublished ?? null,
    destinationSuggested: row.destinationSuggested ?? null,
    requiresReview: row.requiresReview ?? null,
    catalogTenantId: tenantScope?.tenantId || null,
    tenantCatalogGrantId: tenantScope ? runId : null,
  }));
  const encoded = JSON.stringify(boundedPayload);
  // The pinned historical workbook preserves 47 original columns per agency.
  // Expanded metadata is bounded separately from its much smaller XLSX upload;
  // D1 statements below still receive chunks under 500 KB in one transaction.
  const maximumPayloadBytes = (options.productionHistory ? 4 : 2) * 1024 * 1024;
  if (new TextEncoder().encode(encoded).length > maximumPayloadBytes)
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
    ['source_metadata', 'sourceMetadata'],
    ['source_published', 'sourcePublished'],
    ['destination_suggested', 'destinationSuggested'],
    ['requires_review', 'requiresReview'],
    ['catalog_tenant_id', 'catalogTenantId'],
    ['tenant_catalog_grant_id', 'tenantCatalogGrantId'],
  ];
  const columns = fields
    .map(([column]) => column)
    .concat(['location_id', 'external_provider', 'source', 'synced_at', 'updated_at']);
  const selection = fields
    .map(([, key]) => "json_extract(j.value,'$." + key + "')")
    .concat([
      "(SELECT id FROM locations WHERE department=json_extract(j.value,'$.department') AND province=json_extract(j.value,'$.province') AND district=json_extract(j.value,'$.district'))",
      "'" + provider + "'",
      tenantScope
        ? "'Catálogo aportado y autorizado por este negocio; datos declarados, operación pendiente de confirmación'"
        : options.productionHistory
          ? "'Excel histórico en cuarentena de producción; sin autorización de exhibición comercial ni verificación operativa'"
          : options.quarantine
            ? "'Excel local en cuarentena; sin autorización comercial'"
            : options.stagingTest
              ? "'Excel para prueba privada de staging; sin autorización comercial ni verificación operativa'"
              : analysis.workbookSummary
                ? "'Excel manual autorizado'"
                : "'CSV manual verificado'",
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
    " WHERE agencies.carrier_id=excluded.carrier_id AND agencies.external_provider='" +
    provider +
    "' AND agencies.external_id=excluded.external_id AND agencies.catalog_tenant_id IS excluded.catalog_tenant_id";
  const chunks: string[] = [];
  let group: string[] = [],
    groupBytes = 2;
  for (const row of boundedPayload) {
    const encodedRow = JSON.stringify(row),
      rowBytes = new TextEncoder().encode(encodedRow).length;
    if (rowBytes > 490000)
      throw new CatalogCsvError('CSV_TOO_LARGE', 'Una agencia supera el límite de metadatos.');
    if (groupBytes + rowBytes + 1 > 500000) {
      chunks.push('[' + group.join(',') + ']');
      group = [];
      groupBytes = 2;
    }
    group.push(encodedRow);
    groupBytes += rowBytes + 1;
  }
  if (group.length) chunks.push('[' + group.join(',') + ']');
  if (chunks.length > 10)
    throw new CatalogCsvError(
      'CSV_TOO_LARGE',
      'El catálogo supera el límite transaccional de importación.',
    );
  try {
    await env.DB.batch([
      ...(tenantScope
        ? [
            env.DB.prepare(
              "INSERT INTO tenant_catalog_state(tenant_id,revision) SELECT ?,0 WHERE EXISTS(SELECT 1 FROM memberships m JOIN user u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1 AND t.active=1) ON CONFLICT(tenant_id) DO NOTHING",
            ).bind(tenantScope.tenantId, actorId, tenantScope.tenantId),
          ]
        : []),
      env.DB.prepare(
        'INSERT INTO catalog_csv_imports(id,digest,is_demo,revision,actor_id,record_count,active_count,license_references,created_at,tenant_id) SELECT ?,?,?,revision+1,?,?,?,?,?,? FROM ' +
          (tenantScope
            ? 'tenant_catalog_state WHERE tenant_id=?'
            : 'catalog_csv_state WHERE id=1') +
          ' AND revision=?' +
          (tenantScope
            ? " AND EXISTS(SELECT 1 FROM memberships m JOIN user u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1 AND t.active=1)"
            : '') +
          (options.productionHistory
            ? " AND EXISTS(SELECT 1 FROM production_meta WHERE id=1 AND purpose='rutanova-production-v1') AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1)"
            : ''),
      ).bind(
        runId,
        hash,
        Number(options.isDemo),
        actorId,
        payload.length,
        preview.activeRecords,
        JSON.stringify(
          options.quarantine || options.stagingTest
            ? {}
            : Object.fromEntries(
                carriers.map((c) => [
                  c,
                  tenantScope
                    ? tenantScope.permissionReference
                    : options.isDemo
                      ? 'SYNTHETIC'
                      : grants[c]?.reference,
                ]),
              ),
        ),
        now,
        tenantScope?.tenantId || null,
        ...(tenantScope ? [tenantScope.tenantId] : []),
        options.revision,
        ...(tenantScope ? [actorId, tenantScope.tenantId] : []),
        ...(options.productionHistory ? [actorId] : []),
      ),
      ...(tenantScope
        ? [
            env.DB.prepare(
              'INSERT INTO tenant_catalog_grants(id,tenant_id,permission_reference,storage_approved,public_display_approved,declared_by,expires_on,created_at) SELECT ?,?,?,1,1,?,?,? WHERE ' +
                gate,
            ).bind(
              runId,
              tenantScope.tenantId,
              tenantScope.permissionReference,
              actorId,
              tenantScope.expiresOn || null,
              now,
              runId,
            ),
          ]
        : []),
      ...chunks.flatMap((chunk) => [
        env.DB.prepare(locationSql).bind(chunk, runId),
        env.DB.prepare(upsertSql).bind(now, now, chunk, runId),
      ]),
      env.DB.prepare(
        'UPDATE ' +
          (tenantScope
            ? 'tenant_catalog_state SET revision=revision+1 WHERE tenant_id=?'
            : 'catalog_csv_state SET revision=revision+1 WHERE id=1') +
          ' AND revision=? AND ' +
          gate,
      ).bind(...(tenantScope ? [tenantScope.tenantId] : []), options.revision, runId),
      env.DB.prepare(
        "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?,'" +
          (tenantScope ? 'catalog.tenant_csv_import' : 'catalog.csv_import') +
          "',?,? WHERE " +
          gate,
      ).bind(
        crypto.randomUUID(),
        tenantScope?.tenantId || null,
        actorId,
        runId,
        JSON.stringify({
          count: payload.length,
          carriers,
          isDemo: options.isDemo,
          quarantine: Boolean(options.quarantine),
          ...(options.stagingTest
            ? { stagingTest: true, stagingWorkbookSha256: STAGING_WORKBOOK_SHA256 }
            : {}),
          ...(options.productionHistory
            ? { productionHistory: true, productionWorkbookSha256: PRODUCTION_WORKBOOK_SHA256 }
            : {}),
          digest: hash,
        }),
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
