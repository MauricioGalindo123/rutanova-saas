import type { Hono } from 'hono';
import { z } from 'zod';
import type { Env, AppEnvironment } from './types.ts';
import { CatalogCsvError, CSV_CARRIERS, type CsvCarrier } from '../shared/catalog-csv.ts';
import { csvLicenseGrants } from './csv-catalog.ts';
import {
  assertProductionWorkbookContext,
  productionWorkbookCandidate,
  PRODUCTION_WORKBOOK_SHA256,
} from './production-workbook.ts';

type Environment = Pick<
  Env,
  'DB' | 'ENVIRONMENT' | 'APP_ORIGIN' | 'PRODUCTION_HISTORICAL_CATALOG' | 'CSV_CATALOG_LICENSES'
>;
interface HistoricalRow {
  id: string;
  carrierId: CsvCarrier;
  name: string;
  address: string;
  department: string;
  province: string;
  district: string;
  services: string;
  sourcePublished: 0 | 1 | null;
  destinationSuggested: 0 | 1 | null;
  requiresReview: 0 | 1 | null;
  sourceMetadata: string;
  verificationStatus: string;
  operationalStatus: string;
  sourceUrl: string;
  licenseReference: string | null;
  source: string;
}
const sourceHosts: Record<CsvCarrier, string[]> = {
  shalom: ['shalom.com.pe', 'www.shalom.com.pe'],
  marvisur: ['expresomarvisur.com', 'www.expresomarvisur.com'],
};
const hash = async (value: unknown) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))),
    ),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('');
const error = (code: string, message: string): never => {
  throw new CatalogCsvError(code, message);
};
export interface HistoricalPublicationOptions {
  dryRun: boolean;
  confirm?: boolean;
  revision?: number;
  expectedDigest?: string;
  requestUrl: string;
  carriers?: CsvCarrier[];
}
/** This operation changes publication only. It never claims current physical operation. */
export async function publishHistoricalCatalog(
  env: Environment,
  actorId: string,
  options: HistoricalPublicationOptions,
) {
  await assertProductionWorkbookContext(env, actorId, options.requestUrl);
  const carriers = options.carriers || [...CSV_CARRIERS];
  if (
    !carriers.length ||
    new Set(carriers).size !== carriers.length ||
    carriers.some((c) => !CSV_CARRIERS.includes(c))
  )
    error('HISTORICAL_CARRIERS_INVALID', 'Selecciona Shalom, Marvisur o ambos.');
  const grants = csvLicenseGrants(env);
  const result = await env.DB.prepare(
    "SELECT id,carrier_id AS carrierId,name,address,department,province,district,services,source_published AS sourcePublished,destination_suggested AS destinationSuggested,requires_review AS requiresReview,source_metadata AS sourceMetadata,catalog_verification AS verificationStatus,operational_status AS operationalStatus,source_url AS sourceUrl,license_reference AS licenseReference,source FROM agencies WHERE catalog_tenant_id IS NULL AND external_provider='manual-csv' AND json_extract(source_metadata,'$.productionHistory.sha256')=? ORDER BY id LIMIT 1001",
  )
    .bind(PRODUCTION_WORKBOOK_SHA256)
    .all<HistoricalRow>();
  const all = result.results;
  const complete =
    all.length === 760 &&
    all.filter((r) => r.carrierId === 'shalom').length === 565 &&
    all.filter((r) => r.carrierId === 'marvisur').length === 195;
  const state = await env.DB.prepare('SELECT revision FROM catalog_csv_state WHERE id=1').first<{
    revision: number;
  }>();
  if (!state) error('CSV_MIGRATION_REQUIRED', 'Falta preparar el catálogo histórico.');
  const selected = all.filter((r) => carriers.includes(r.carrierId));
  const missingLicenses = carriers.filter((c) => !grants[c]);
  const stamp = new Date().toISOString();
  const plan = selected.map((row) => {
    const metadata = JSON.parse(row.sourceMetadata),
      services = JSON.parse(row.services);
    let officialSource = false;
    try {
      const source = new URL(row.sourceUrl);
      officialSource =
        source.protocol === 'https:' &&
        !source.username &&
        !source.password &&
        sourceHosts[row.carrierId].includes(source.hostname);
    } catch {}
    const structurallyApt =
      metadata.productionHistory?.structuralCandidate === true &&
      productionWorkbookCandidate({ ...row, services });
    const eligible =
      structurallyApt &&
      officialSource &&
      row.verificationStatus !== 'descartada' &&
      row.operationalStatus !== 'cerrada';
    const active = eligible && Boolean(grants[row.carrierId]);
    const originalHistory = { ...metadata.productionHistory };
    delete originalHistory.publicDisplayApproved;
    delete originalHistory.publicationApprovedAt;
    delete originalHistory.publicationAuthorizationDigest;
    return {
      row,
      structurallyApt,
      active: Number(active),
      metadata: {
        ...metadata,
        productionHistory: {
          ...metadata.productionHistory,
          publicDisplayApproved: active,
          publicationApprovedAt: stamp,
        },
      },
      canonical: {
        id: row.id,
        carrierId: row.carrierId,
        name: row.name,
        address: row.address,
        department: row.department,
        province: row.province,
        district: row.district,
        services,
        sourcePublished: row.sourcePublished,
        destinationSuggested: row.destinationSuggested,
        requiresReview: row.requiresReview,
        verificationStatus: row.verificationStatus,
        operationalStatus: row.operationalStatus,
        sourceUrl: row.sourceUrl,
        sourceFields: metadata.fields,
        history: originalHistory,
      },
      licenseReference: active ? grants[row.carrierId]!.reference : row.licenseReference,
    };
  });
  const authorizationContext = carriers.map((carrier) => ({
    carrier,
    reference: grants[carrier]?.reference || null,
    expiresOn: grants[carrier]?.expiresOn || null,
  }));
  const digest = await hash({
    source: PRODUCTION_WORKBOOK_SHA256,
    authorizationContext,
    records: plan.map((p) => p.canonical),
  });
  const preview = {
    digest,
    revision: state!.revision,
    sourceComplete: complete,
    records: selected.length,
    sourceRecords: all.length,
    structuralCandidates: plan.filter((p) => p.structurallyApt).length,
    blockedByData: plan.filter((p) => !p.structurallyApt).length,
    publishable: plan.filter((p) => p.active).length,
    missingLicenses,
    canPublish: complete && missingLicenses.length === 0 && plan.some((p) => p.active),
    operationallyVerified: false,
    physicalVisitsRequired: false,
    carriers,
  };
  if (options.dryRun) return { ...preview, applied: false, alreadyApplied: false };
  if (!complete)
    error(
      'HISTORICAL_SOURCE_INCOMPLETE',
      'Importa primero los 760 registros históricos completos.',
    );
  if (missingLicenses.length)
    error(
      'CSV_LICENSE_REQUIRED',
      'Falta permiso documentado de almacenamiento y exhibición comercial para: ' +
        missingLicenses.join(', ') +
        '.',
    );
  if (!options.confirm || options.expectedDigest !== digest || !Number.isInteger(options.revision))
    error('CSV_PREVIEW_REQUIRED', 'Revisa y confirma la vista previa actual antes de publicar.');
  const prior = await env.DB.prepare(
    'SELECT id,revision FROM catalog_publication_runs WHERE digest=?',
  )
    .bind(digest)
    .first<{ id: string; revision: number }>();
  if (prior)
    return {
      ...preview,
      revision: prior.revision,
      applied: false,
      alreadyApplied: true,
      publicationId: prior.id,
    };
  const runId = crypto.randomUUID(),
    authorizationDigest = await hash(authorizationContext);
  const chunks: string[] = [];
  let chunk: unknown[] = [];
  let size = 2;
  for (const item of plan) {
    const row = {
      id: item.row.id,
      active: item.active,
      licenseReference: item.licenseReference,
      metadata: {
        ...item.metadata,
        productionHistory: {
          ...item.metadata.productionHistory,
          publicationAuthorizationDigest: authorizationDigest,
        },
      },
      source: item.active
        ? 'Directorio histórico con permiso de publicación; operación actual por confirmar'
        : item.row.source,
    };
    const encoded = JSON.stringify(row),
      bytes = new TextEncoder().encode(encoded).length;
    if (size + bytes + 1 > 450000) {
      chunks.push(JSON.stringify(chunk));
      chunk = [];
      size = 2;
    }
    chunk.push(row);
    size += bytes + 1;
  }
  if (chunk.length) chunks.push(JSON.stringify(chunk));
  if (chunks.length > 10)
    error('CSV_TOO_LARGE', 'El catálogo excede el lote seguro de publicación.');
  const gate = 'EXISTS(SELECT 1 FROM catalog_publication_runs WHERE id=?)';
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO catalog_publication_runs(id,digest,revision,actor_id,record_count,active_count,created_at) SELECT ?,?,revision+1,?,?,?,? FROM catalog_csv_state WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM production_meta WHERE id=1 AND purpose='rutanova-production-v1') AND EXISTS(SELECT 1 FROM user WHERE id=? AND role='superadmin' AND email_verified=1)",
      ).bind(
        runId,
        digest,
        actorId,
        plan.length,
        preview.publishable,
        stamp,
        options.revision,
        actorId,
      ),
      ...chunks.map((encoded) =>
        env.DB.prepare(
          "UPDATE agencies AS a SET active=json_extract(j.value,'$.active'),license_reference=json_extract(j.value,'$.licenseReference'),source_metadata=json_extract(j.value,'$.metadata'),source=json_extract(j.value,'$.source'),updated_at=? FROM json_each(?) j WHERE a.id=json_extract(j.value,'$.id') AND a.catalog_tenant_id IS NULL AND a.external_provider='manual-csv' AND json_extract(a.source_metadata,'$.productionHistory.sha256')=? AND " +
            gate,
        ).bind(stamp, encoded, PRODUCTION_WORKBOOK_SHA256, runId),
      ),
      env.DB.prepare(
        'UPDATE catalog_csv_state SET revision=revision+1 WHERE id=1 AND revision=? AND ' + gate,
      ).bind(options.revision, runId),
      env.DB.prepare(
        "INSERT INTO audit_events(id,actor_id,action,resource_id,metadata) SELECT ?,?,'catalog.historical_publication',?,? WHERE " +
          gate,
      ).bind(
        crypto.randomUUID(),
        actorId,
        runId,
        JSON.stringify({
          records: plan.length,
          published: preview.publishable,
          sourceSha256: PRODUCTION_WORKBOOK_SHA256,
          authorizationDigest,
          physicalVerificationClaimed: false,
        }),
        runId,
      ),
    ]);
  } catch {
    error('CSV_TRANSACTION_FAILED', 'No se publicó el lote; el catálogo anterior se conserva.');
  }
  const saved = await env.DB.prepare('SELECT id,revision FROM catalog_publication_runs WHERE id=?')
    .bind(runId)
    .first<{ id: string; revision: number }>();
  if (!saved)
    error(
      'CSV_REVISION_CONFLICT',
      'El catálogo o los permisos cambiaron; revisa una vista previa nueva.',
    );
  return {
    ...preview,
    revision: saved!.revision,
    applied: true,
    alreadyApplied: false,
    publicationId: runId,
  };
}

type Dependencies = Pick<typeof import('./lib.ts'), 'superadmin' | 'body' | 'rateLimit'>;
const schema = z
  .object({
    dryRun: z.boolean(),
    confirm: z.boolean().optional(),
    revision: z.number().int().min(0).optional(),
    expectedDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    carriers: z.array(z.enum(CSV_CARRIERS)).min(1).max(2).optional(),
  })
  .strict();
export function registerHistoricalCatalogPublication(
  app: Hono<AppEnvironment>,
  dependencies: Dependencies,
) {
  app.post('/api/admin/catalog/workbook/publication', async (c) => {
    const current = await dependencies.superadmin(c),
      input = await dependencies.body(c, schema);
    await dependencies.rateLimit(c, 'historical-publication:' + current.user.id, 10, 3600);
    try {
      return c.json(
        await publishHistoricalCatalog(c.env, current.user.id, { ...input, requestUrl: c.req.url }),
      );
    } catch (error) {
      if (!(error instanceof CatalogCsvError)) throw error;
      const status = /FORBIDDEN|CONTEXT_REQUIRED/.test(error.code)
        ? 403
        : /REVISION|TRANSACTION/.test(error.code)
          ? 409
          : 422;
      return c.json({ error: error.message, code: error.code }, status);
    }
  });
}
