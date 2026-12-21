import type { Env } from './types.ts';
import type { WorkbookAgency, WorkbookSourceMetadata } from '../shared/catalog-workbook.ts';
import { CatalogCsvError } from '../shared/catalog-csv.ts';
import { COMMERCIAL_APP_ORIGIN } from '../shared/production-domains.ts';

// Independent historical-import permission: this grants no carrier license or public visibility.
export const PRODUCTION_WORKBOOK_ORIGIN = 'https://rutanova-app.rutanova-saas.workers.dev';
export const PRODUCTION_WORKBOOK_CUSTOM_ORIGIN = 'https://app.rutanova.org.pe';
const productionWorkbookOrigins: readonly string[] = [
  PRODUCTION_WORKBOOK_ORIGIN,
  PRODUCTION_WORKBOOK_CUSTOM_ORIGIN,
  COMMERCIAL_APP_ORIGIN,
];
export const PRODUCTION_WORKBOOK_PURPOSE = 'rutanova-production-v1';
export const PRODUCTION_WORKBOOK_SHA256 =
  'd68dd7a2997b1fc9e1949cb534478e5e57744969b2840d55b444551533a2a887';
export type ProductionWorkbookEnvironment = Pick<Env, 'DB' | 'ENVIRONMENT' | 'APP_ORIGIN'> & {
  PRODUCTION_HISTORICAL_CATALOG?: string;
};

export function productionWorkbookAvailable(
  env: Pick<
    ProductionWorkbookEnvironment,
    'ENVIRONMENT' | 'APP_ORIGIN' | 'PRODUCTION_HISTORICAL_CATALOG'
  >,
  requestUrl?: string,
) {
  if (
    env.ENVIRONMENT !== 'production' ||
    !productionWorkbookOrigins.includes(env.APP_ORIGIN || '') ||
    env.PRODUCTION_HISTORICAL_CATALOG !== 'true'
  )
    return false;
  if (requestUrl === undefined) return true;
  try {
    const url = new URL(requestUrl);
    return url.origin === env.APP_ORIGIN && !url.username && !url.password;
  } catch {
    return false;
  }
}

export async function assertProductionWorkbookContext(
  env: ProductionWorkbookEnvironment,
  actorId: string,
  requestUrl?: string,
) {
  if (!actorId || !requestUrl || !productionWorkbookAvailable(env, requestUrl))
    throw new CatalogCsvError(
      'WORKBOOK_PRODUCTION_FORBIDDEN',
      'La importación histórica requiere el entorno de producción autorizado.',
    );
  try {
    const [identity, actor] = await Promise.all([
      env.DB.prepare('SELECT purpose FROM production_meta WHERE id=1').first<{ purpose: string }>(),
      env.DB.prepare("SELECT id FROM user WHERE id=? AND role='superadmin' AND email_verified=1")
        .bind(actorId)
        .first<{ id: string }>(),
    ]);
    if (identity?.purpose !== PRODUCTION_WORKBOOK_PURPOSE || actor?.id !== actorId)
      throw new Error('CONTEXT_MISMATCH');
  } catch {
    throw new CatalogCsvError(
      'WORKBOOK_PRODUCTION_CONTEXT_REQUIRED',
      'Se requiere la base de producción independiente y un superadministrador verificado.',
    );
  }
}

export async function assertProductionWorkbook(
  env: ProductionWorkbookEnvironment,
  actorId: string,
  bytes: Uint8Array,
  requestUrl?: string,
) {
  await assertProductionWorkbookContext(env, actorId, requestUrl);
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
  if (actual !== PRODUCTION_WORKBOOK_SHA256)
    throw new CatalogCsvError(
      'WORKBOOK_PRODUCTION_HASH_MISMATCH',
      'El archivo no corresponde al Excel histórico autorizado para producción.',
    );
}

export function productionWorkbookCandidate(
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

export function productionWorkbookMetadata(row: WorkbookAgency) {
  const sourceMetadata: WorkbookSourceMetadata = row.sourceMetadata;
  return {
    ...sourceMetadata,
    productionHistory: {
      version: 1,
      mode: 'historical-quarantine',
      origin: PRODUCTION_WORKBOOK_ORIGIN,
      sha256: PRODUCTION_WORKBOOK_SHA256,
      structuralCandidate: productionWorkbookCandidate(row),
      publicDisplayApproved: false,
      operationallyVerified: false,
    },
  };
}
