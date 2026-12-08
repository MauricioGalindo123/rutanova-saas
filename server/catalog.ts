import { rankAgenciesByDistance, validCoordinates, type Coordinates } from '../shared/proximity.ts';
import { HTTPException } from 'hono/http-exception';
function proximityFailure(status: 422 | 503, message: string, code: string): never {
  throw new HTTPException(status, { res: Response.json({ error: message, code }, { status }) });
}
import { csvPublicVisibility } from './csv-catalog.ts';
import { carrierVisibilitySql } from './carrier-policy.ts';
import type { Env } from './types';
import type { AppContext } from './lib';

const unknownPickupCandidate =
  "a.external_provider='tracking-peru' AND a.carrier_id IN ('shalom','olva') AND coalesce(json_type(a.services,'$.pickup'),'null')='null'";
const unknownPickupEnabled = (env: Env) => env.TRACKING_UNCONFIRMED_PICKUP_ENABLED === 'true';

/** A carrier listing cannot establish pickup capability. Only the tenant can allow an unknown. */
export function trackingPickupVisibility(env: Env, tenantId?: string) {
  const allowUnknown = unknownPickupEnabled(env) && Boolean(tenantId);
  return {
    sql:
      "(a.external_provider IS NULL OR a.external_provider NOT IN ('tracking-peru','tracking-peru-direct') OR json_type(a.services,'$.pickup')='true'" +
      (allowUnknown
        ? ` OR (${unknownPickupCandidate} AND EXISTS(SELECT 1 FROM tenants t WHERE t.id=? AND t.active=1 AND json_type(t.fulfillment_settings,'$.agencyPickupUnknown.' || a.carrier_id)='true')))`
        : ')'),
    values: allowUnknown ? [tenantId!] : [],
  };
}

export const trackingPickupStatus =
  "CASE WHEN a.external_provider IN ('tracking-peru','tracking-peru-direct') THEN CASE json_type(a.services,'$.pickup') WHEN 'true' THEN 'confirmed' WHEN 'false' THEN 'unavailable' ELSE 'unknown' END END AS pickupStatus";

export async function getCarriers(
  env: Env,
  enabled?: string[],
  includeInactive = false,
  tenantId?: string,
) {
  const where = [includeInactive ? '1=1' : 'active=1', carrierVisibilitySql(env, 'id')];
  const values: string[] = [];
  if (env.ENVIRONMENT === 'production' && !includeInactive) {
    const visible = csvPublicVisibility(env, tenantId);
    const pickup = trackingPickupVisibility(env, tenantId);
    where.push(
      'EXISTS(SELECT 1 FROM agencies a WHERE a.carrier_id=carriers.id AND a.active=1 AND a.is_demo=0 AND ' +
        visible.sql +
        ' AND ' +
        pickup.sql +
        " AND (a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')" +
        ')',
    );
    values.push(...visible.values, ...pickup.values);
  }
  if (enabled) {
    where.push('id IN (SELECT value FROM json_each(?))');
    values.push(JSON.stringify(enabled));
  }
  const rows = await env.DB.prepare(
    `SELECT id,name,active FROM carriers WHERE ${where.join(' AND ')} ORDER BY name,id`,
  )
    .bind(...values)
    .all<{ id: string; name: string; active: number }>();
  return rows.results.map((row) => ({ ...row, active: Boolean(row.active) }));
}
/** Keep filters usable for existing orders even when a carrier is unavailable for new orders. */
export async function shipmentCarrierFilters(env: Env, tenantId: string) {
  const [current, historical] = await Promise.all([
    getCarriers(env, undefined, false, tenantId),
    env.DB.prepare(
      'SELECT DISTINCT c.id,c.name,c.active FROM carriers c JOIN shipments s ON s.carrier_id=c.id WHERE s.tenant_id=? ORDER BY c.name,c.id',
    )
      .bind(tenantId)
      .all<{ id: string; name: string; active: number }>(),
  ]);
  const carriers = new Map(current.map((carrier) => [carrier.id, carrier]));
  for (const row of historical.results)
    carriers.set(row.id, { ...row, active: Boolean(row.active) });
  return [...carriers.values()].sort((a, b) => a.name.localeCompare(b.name, 'es-PE'));
}
/** Configuration must remain available even while the publishable catalog is empty/quarantined. */
export async function configurableCarriers(env: Env, tenantId?: string) {
  const all = await env.DB.prepare(
    'SELECT id,name,active FROM carriers WHERE active=1 AND ' +
      carrierVisibilitySql(env, 'id') +
      ' ORDER BY name,id',
  ).all<{ id: string; name: string; active: number }>();
  const publishable = new Set(
    (await getCarriers(env, undefined, false, tenantId)).map((carrier) => carrier.id),
  );
  const visible = csvPublicVisibility(env, tenantId);
  const unknown = unknownPickupEnabled(env)
    ? await env.DB.prepare(
        `SELECT DISTINCT a.carrier_id AS id FROM agencies a WHERE a.active=1 AND a.is_demo=0 AND ${unknownPickupCandidate} AND ${visible.sql}`,
      )
        .bind(...visible.values)
        .all<{ id: string }>()
    : null;
  const allowUnknown = new Set(unknown?.results.map(({ id }) => id));
  return all.results.map((row) => ({
    ...row,
    active: Boolean(row.active),
    selectable: publishable.has(row.id),
    allowsUnknownPickup: allowUnknown.has(row.id),
    unavailableReason: publishable.has(row.id)
      ? null
      : allowUnknown.has(row.id)
        ? 'Para ofrecer los destinos con recojo por confirmar, activa la opción correspondiente más abajo.'
        : 'No hay destinos publicables para tu negocio. Puedes aportar un catálogo propio con permiso de uso o conservar esta preferencia mientras se autoriza el catálogo general.',
  }));
}
function searchable(column: string): string {
  let expression = column;
  for (const [letters, replacement] of [
    ['áÁ', 'a'],
    ['éÉ', 'e'],
    ['íÍ', 'i'],
    ['óÓ', 'o'],
    ['úÚüÜ', 'u'],
    ['ñÑ', 'n'],
  ])
    for (const letter of letters)
      expression = 'replace(' + expression + ", '" + letter + "', '" + replacement + "')";
  return 'lower(' + expression + ')';
}
const selection = `SELECT a.id,a.carrier_id AS carrierId,a.name,a.department,a.province,a.district,a.address,a.active,a.is_demo AS isDemo,a.source,a.updated_at AS updatedAt,a.external_provider AS externalProvider,a.external_id AS externalId,a.locality,a.latitude,a.longitude,a.services,a.synced_at AS syncedAt,a.upstream_synced_at AS upstreamSyncedAt,a.source_url AS sourceUrl,a.consulted_at AS consultedAt,a.agency_reference AS reference,a.catalog_verification AS verificationStatus,a.operational_status AS operationalStatus,${trackingPickupStatus} FROM agencies a JOIN carriers c ON c.id=a.carrier_id`;
export async function agencyPage(
  c: AppContext,
  enabled?: string[],
  includeInactive = false,
  facets = false,
  proximity?: Coordinates,
  tenantId?: string,
) {
  if (proximity && !validCoordinates(proximity.latitude, proximity.longitude))
    proximityFailure(422, 'La ubicación no es válida.', 'GEO_COORDINATES_INVALID');
  const carrierId = (c.req.query('carrierId') || '').trim().slice(0, 80);
  const department = (c.req.query('department') || '').trim().slice(0, 100);
  const province = (c.req.query('province') || '').trim().slice(0, 100);
  const district = (c.req.query('district') || '').trim().slice(0, 100);
  const q = (c.req.query('q') || '').trim().slice(0, 120);
  const page = Math.floor(Math.max(1, Math.min(100000, Number(c.req.query('page')) || 1)));
  const pageSize = Math.floor(Math.max(1, Math.min(100, Number(c.req.query('pageSize')) || 50)));
  const browse = facets && c.req.query('browse') === '1';
  const clauses = [
    includeInactive ? 'a.catalog_tenant_id IS NULL' : 'a.active=1 AND c.active=1',
    carrierVisibilitySql(c.env, 'a.carrier_id'),
  ];
  if (c.env.ENVIRONMENT === 'production' && !includeInactive) clauses.push('a.is_demo=0');
  const values: string[] = [];
  if (!includeInactive) {
    const visible = csvPublicVisibility(c.env, tenantId);
    const pickup = trackingPickupVisibility(c.env, tenantId);
    clauses.push(
      visible.sql,
      pickup.sql,
      "(a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')",
    );
    values.push(...visible.values, ...pickup.values);
  }
  if (enabled) {
    clauses.push('a.carrier_id IN (SELECT value FROM json_each(?))');
    values.push(JSON.stringify(enabled));
  }
  if (carrierId) {
    clauses.push('a.carrier_id=?');
    values.push(carrierId);
  }
  const facetBase = clauses.join(' AND '),
    facetValues = [...values];
  for (const [column, value] of [
    ['department', department],
    ['province', province],
    ['district', district],
  ])
    if (value && !proximity) {
      clauses.push(`a.${column}=?`);
      values.push(value);
    }
  if (q) {
    clauses.push(
      '(' +
        ['a.name', 'a.address', 'a.department', 'a.province', 'a.district', 'a.locality']
          .map((column) => 'instr(' + searchable(column) + ',?)>0')
          .join(' OR ') +
        ')',
    );
    const folded = q.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    values.push(folded, folded, folded, folded, folded, folded);
  }
  if (facets && (!carrierId || (!browse && (!department || !province || !district))))
    clauses.push('0=1');
  const where = clauses.join(' AND ');
  // Bound the complete authorized candidate set, then rank it before slicing a page.
  const proximityLimit = 2000;
  const queries = [
    proximity
      ? c.env.DB.prepare(`${selection} WHERE ${where} ORDER BY a.id LIMIT ?`).bind(
          ...values,
          proximityLimit + 1,
        )
      : c.env.DB.prepare(
          `${selection} WHERE ${where} ORDER BY a.department,a.province,a.district,a.name,a.id LIMIT ? OFFSET ?`,
        ).bind(...values, pageSize, (page - 1) * pageSize),
    c.env.DB.prepare(
      `SELECT count(*) AS total FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE ${where}`,
    ).bind(...values),
  ];
  if (facets) {
    queries.push(
      c.env.DB.prepare(
        `SELECT DISTINCT a.department AS value FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE ${facetBase} ORDER BY value`,
      ).bind(...facetValues),
    );
    queries.push(
      c.env.DB.prepare(
        `SELECT DISTINCT a.province AS value FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE ${facetBase} AND a.department=? ORDER BY value`,
      ).bind(...facetValues, department),
    );
    queries.push(
      c.env.DB.prepare(
        `SELECT DISTINCT a.district AS value FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE ${facetBase} AND a.department=? AND a.province=? ORDER BY value`,
      ).bind(...facetValues, department, province),
    );
  }
  if (facets)
    queries.push(
      c.env.DB.prepare(
        `SELECT MAX(a.synced_at) AS lastSyncedAt FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE ${facetBase}`,
      ).bind(...facetValues),
    );
  const result = await c.env.DB.batch<Record<string, unknown>>(queries);
  const total = Number(result[1].results[0]?.total || 0);
  if (proximity && total > proximityLimit)
    proximityFailure(
      503,
      'Hay demasiadas agencias para ordenar. Elige un transportista o afina la búsqueda.',
      'GEO_DATASET_LIMIT',
    );
  const ranked = proximity
    ? rankAgenciesByDistance(
        result[0].results as (Record<string, unknown> & { id: unknown; name: unknown })[],
        proximity,
      )
    : null;
  const pageRows = ranked
    ? ranked.slice((page - 1) * pageSize, page * pageSize)
    : result[0].results;
  return {
    agencies: pageRows.map((row) => ({
      ...row,
      services: JSON.parse(String(row.services || '{}')) as Record<string, boolean | null>,
      active: Boolean(row.active),
      isDemo: Boolean(row.isDemo),
    })),
    total,
    ...(ranked
      ? {
          proximity: {
            mode: 'straight-line',
            filtersExpanded: true,
            coordinatesMissing: ranked.filter((row) => row.distanceKm === null).length,
          },
        }
      : {}),
    page,
    pageSize,
    ...(facets && carrierId
      ? { catalog: { lastSyncedAt: result[5]?.results[0]?.lastSyncedAt || null } }
      : {}),
    ...(facets
      ? {
          departments: carrierId
            ? result[2].results.map((row) => String(row.value)).filter(Boolean)
            : [],
          provinces: department
            ? result[3].results.map((row) => String(row.value)).filter(Boolean)
            : [],
          districts:
            department && province ? result[4].results.map((row) => String(row.value)) : [],
        }
      : {}),
  };
}
export async function initialCatalog(
  env: Env,
  enabled?: string[],
  includeInactive = false,
  tenantId?: string,
) {
  const carriers = await getCarriers(env, enabled, includeInactive, tenantId);
  const where =
    (includeInactive
      ? 'a.catalog_tenant_id IS NULL'
      : 'a.active=1 AND c.active=1' +
        (env.ENVIRONMENT === 'production' ? ' AND a.is_demo=0' : '')) +
    ' AND ' +
    carrierVisibilitySql(env, 'a.carrier_id');
  const visible = csvPublicVisibility(env, tenantId);
  const pickup = trackingPickupVisibility(env, tenantId);
  const visibilityClause = includeInactive
    ? ''
    : ' AND ' +
      visible.sql +
      ' AND ' +
      pickup.sql +
      " AND (a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')";
  const enabledClause = enabled ? ' AND a.carrier_id IN (SELECT value FROM json_each(?))' : '';
  const values = [
    ...(includeInactive ? [] : [...visible.values, ...pickup.values]),
    ...(enabled ? [JSON.stringify(enabled)] : []),
  ];
  const rows = await env.DB.prepare(
    `${selection} WHERE ${where}${visibilityClause}${enabledClause} ORDER BY a.name,a.id LIMIT 50`,
  )
    .bind(...values)
    .all();
  return {
    carriers,
    agencies: rows.results.map((row) => ({
      ...row,
      services: JSON.parse(String(row.services || '{}')) as Record<string, boolean | null>,
      active: Boolean(row.active),
      isDemo: Boolean(row.isDemo),
    })),
  };
}
