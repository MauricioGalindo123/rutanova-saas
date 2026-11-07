import { trackingPickupVisibility } from './logistics.ts';
import { csvPublicVisibility } from './csv-catalog.ts';
import type { Env } from './types';
import type { AppContext } from './lib';
export async function getCarriers(env: Env, enabled?: string[], includeInactive = false) {
  const where = [includeInactive ? '1=1' : 'active=1'];
  const values: string[] = [];
  if (env.ENVIRONMENT === 'production' && !includeInactive)
    where.push(
      'EXISTS(SELECT 1 FROM agencies a WHERE a.carrier_id=carriers.id AND a.active=1 AND a.is_demo=0 AND ' +
        csvPublicVisibility(env).sql +
        ' AND ' +
        trackingPickupVisibility +
        " AND (a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')" +
        ')',
    );
  if (env.ENVIRONMENT === 'production' && !includeInactive)
    values.push(...csvPublicVisibility(env).values);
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
const selection =
  'SELECT a.id,a.carrier_id AS carrierId,a.name,a.department,a.province,a.district,a.address,a.active,a.is_demo AS isDemo,a.source,a.updated_at AS updatedAt,a.external_provider AS externalProvider,a.external_id AS externalId,a.locality,a.latitude,a.longitude,a.services,a.synced_at AS syncedAt,a.upstream_synced_at AS upstreamSyncedAt,a.source_url AS sourceUrl,a.consulted_at AS consultedAt,a.agency_reference AS reference,a.catalog_verification AS verificationStatus,a.operational_status AS operationalStatus FROM agencies a JOIN carriers c ON c.id=a.carrier_id';
export async function agencyPage(
  c: AppContext,
  enabled?: string[],
  includeInactive = false,
  facets = false,
) {
  const carrierId = (c.req.query('carrierId') || '').trim().slice(0, 80);
  const department = (c.req.query('department') || '').trim().slice(0, 100);
  const province = (c.req.query('province') || '').trim().slice(0, 100);
  const district = (c.req.query('district') || '').trim().slice(0, 100);
  const q = (c.req.query('q') || '').trim().slice(0, 120);
  const page = Math.floor(Math.max(1, Math.min(100000, Number(c.req.query('page')) || 1)));
  const pageSize = Math.floor(Math.max(1, Math.min(100, Number(c.req.query('pageSize')) || 50)));
  const browse = facets && c.req.query('browse') === '1';
  const clauses = [includeInactive ? '1=1' : 'a.active=1 AND c.active=1'];
  if (c.env.ENVIRONMENT === 'production' && !includeInactive) clauses.push('a.is_demo=0');
  const values: string[] = [];
  if (!includeInactive) {
    const visible = csvPublicVisibility(c.env);
    clauses.push(
      visible.sql,
      trackingPickupVisibility,
      "(a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')",
    );
    values.push(...visible.values);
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
    if (value) {
      clauses.push(`a.${column}=?`);
      values.push(value);
    }
  if (q) {
    clauses.push(
      '(instr(lower(a.name),lower(?))>0 OR instr(lower(a.address),lower(?))>0 OR instr(lower(a.department),lower(?))>0 OR instr(lower(a.province),lower(?))>0 OR instr(lower(a.district),lower(?))>0 OR instr(lower(a.locality),lower(?))>0)',
    );
    values.push(q, q, q, q, q, q);
  }
  if (facets && (!carrierId || (!browse && (!department || !province || !district))))
    clauses.push('0=1');
  const where = clauses.join(' AND ');
  const queries = [
    c.env.DB.prepare(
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
  return {
    agencies: result[0].results.map((row) => ({
      ...row,
      services: JSON.parse(String(row.services || '{}')) as Record<string, boolean>,
      active: Boolean(row.active),
      isDemo: Boolean(row.isDemo),
    })),
    total: Number(result[1].results[0]?.total || 0),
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
export async function initialCatalog(env: Env, enabled?: string[], includeInactive = false) {
  const carriers = await getCarriers(env, enabled, includeInactive);
  const where = includeInactive
    ? '1=1'
    : 'a.active=1 AND c.active=1' + (env.ENVIRONMENT === 'production' ? ' AND a.is_demo=0' : '');
  const visible = csvPublicVisibility(env);
  const visibilityClause = includeInactive
    ? ''
    : ' AND ' +
      visible.sql +
      ' AND ' +
      trackingPickupVisibility +
      " AND (a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')";
  const enabledClause = enabled ? ' AND a.carrier_id IN (SELECT value FROM json_each(?))' : '';
  const values = [
    ...(includeInactive ? [] : visible.values),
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
      active: Boolean(row.active),
      isDemo: Boolean(row.isDemo),
    })),
  };
}
