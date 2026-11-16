import type { Env } from './types.ts';
import type { WorkbookAgency, WorkbookSourceMetadata } from '../shared/catalog-workbook.ts';
import { CatalogCsvError } from '../shared/catalog-csv.ts';
import { allowedStagingEmail } from './staging-access.ts';

// This exception covers one reviewed workbook and one private staging origin only.
// It supplies neither commercial permission nor independent operational verification.
export const STAGING_WORKBOOK_SHA256 =
  'd68dd7a2997b1fc9e1949cb534478e5e57744969b2840d55b444551533a2a887';
export const STAGING_WORKBOOK_ORIGIN = 'https://rutanova-staging.tiendamm.workers.dev';
export type StagingWorkbookEnvironment = Pick<
  Env,
  | 'STAGING_EXCEL_CATALOG'
  | 'ENVIRONMENT'
  | 'APP_ORIGIN'
  | 'STAGING_RESTRICTED'
  | 'STAGING_HTTP_GATE'
  | 'STAGING_ALLOWED_EMAIL'
  | 'STAGING_HTTP_PASSWORD'
>;

export function stagingWorkbookAvailable(env: StagingWorkbookEnvironment, requestUrl?: string) {
  if (
    env.STAGING_EXCEL_CATALOG !== 'true' ||
    env.ENVIRONMENT !== 'production' ||
    env.APP_ORIGIN !== STAGING_WORKBOOK_ORIGIN ||
    env.STAGING_RESTRICTED !== 'true' ||
    env.STAGING_HTTP_GATE !== 'true' ||
    !allowedStagingEmail(env) ||
    !env.STAGING_HTTP_PASSWORD ||
    env.STAGING_HTTP_PASSWORD.length < 32
  )
    return false;
  if (requestUrl === undefined) return true;
  try {
    const url = new URL(requestUrl);
    return url.origin === STAGING_WORKBOOK_ORIGIN && !url.username && !url.password;
  } catch {
    return false;
  }
}

export async function assertStagingWorkbook(
  env: StagingWorkbookEnvironment,
  bytes: Uint8Array,
  requestUrl?: string,
) {
  if (!requestUrl || !stagingWorkbookAvailable(env, requestUrl))
    throw new CatalogCsvError(
      'WORKBOOK_STAGING_FORBIDDEN',
      'El catálogo de prueba sólo admite el staging privado configurado y protegido.',
    );
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  if (actual !== STAGING_WORKBOOK_SHA256)
    throw new CatalogCsvError(
      'WORKBOOK_STAGING_HASH_MISMATCH',
      'El archivo no corresponde al Excel autorizado para esta prueba privada.',
    );
}

export function stagingWorkbookCandidate(
  row: Pick<
    WorkbookAgency,
    | 'sourcePublished'
    | 'destinationSuggested'
    | 'requiresReview'
    | 'services'
    | 'department'
    | 'province'
    | 'address'
  >,
) {
  return (
    row.sourcePublished === 1 &&
    row.destinationSuggested === 1 &&
    row.requiresReview === 0 &&
    row.services.pickup === true &&
    Boolean(row.department && row.province && row.address.length >= 5)
  );
}

export function stagingWorkbookMetadata(sourceMetadata: WorkbookSourceMetadata) {
  return {
    ...sourceMetadata,
    stagingWorkbook: {
      version: 1,
      mode: 'private-staging-test',
      origin: STAGING_WORKBOOK_ORIGIN,
      sha256: STAGING_WORKBOOK_SHA256,
    },
  };
}

/** Shared by catalog listing and direct selection through csvPublicVisibility. */
export function stagingWorkbookVisibility(env: StagingWorkbookEnvironment) {
  if (!stagingWorkbookAvailable(env)) return { sql: '0=1', values: [] as string[] };
  return {
    sql:
      "(a.external_provider='manual-csv' AND a.active=1 AND a.is_demo=0 AND a.license_reference IS NULL" +
      " AND a.catalog_verification='pendiente' AND a.operational_status='desconocido'" +
      " AND json_extract(a.source_metadata,'$.stagingWorkbook.version')=1" +
      " AND json_extract(a.source_metadata,'$.stagingWorkbook.mode')='private-staging-test'" +
      " AND json_extract(a.source_metadata,'$.stagingWorkbook.origin')=?" +
      " AND json_extract(a.source_metadata,'$.stagingWorkbook.sha256')=?" +
      ' AND a.source_published=1 AND a.destination_suggested=1 AND a.requires_review=0' +
      " AND json_extract(a.services,'$.pickup')=1 AND a.department<>'' AND a.province<>'' AND length(a.address)>=5)",
    values: [STAGING_WORKBOOK_ORIGIN, STAGING_WORKBOOK_SHA256],
  };
}
