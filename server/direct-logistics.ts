import {
  TrackingPeruClient,
  LogisticsError,
  logisticsCarriers,
  logisticsReady,
} from './logistics.ts';
import type { NormalizedAgency, LogisticsCarrier } from './logistics.ts';
import type { Env } from './types.ts';
import {
  DirectQuotaError,
  reserveDirectRequest,
  directQuotaCooldown,
} from './direct-logistics-quota.ts';
import { z } from 'zod';

export class DirectLogisticsError extends Error {
  code: string;
  status: 403 | 409 | 422 | 429 | 503;
  retryAfterSeconds: number;
  constructor(code: string, status: 403 | 409 | 422 | 429 | 503 = 503, retryAfterSeconds = 0) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const approvalSchema = z
  .object({
    id: z.string().min(3).max(100),
    remaining: z.number().int().nonnegative(),
    checkedAt: z.string(),
    reference: z.string().min(10).max(300),
  })
  .strict();
const authorizationSchema = z
  .object({
    displayApproved: z.literal(true),
    displayReference: z.string().min(10).max(300),
    retentionApproved: z.boolean().optional(),
    retentionReference: z.string().min(10).max(300).optional(),
    balance: approvalSchema,
    cache: z
      .discriminatedUnion('approved', [
        z.object({ approved: z.literal(false) }).strict(),
        z
          .object({
            approved: z.literal(true),
            reference: z.string().min(10).max(300),
            ttlSeconds: z.number().int().min(1).max(60),
          })
          .strict(),
      ])
      .optional(),
  })
  .strict();
const syntheticStartedAt = new Date().toISOString();
export function directMode(env: Pick<Env, 'TRACKING_DIRECT_MODE' | 'ENVIRONMENT'>) {
  const mode = env.TRACKING_DIRECT_MODE;
  if (!mode || mode === 'off') return null;
  if (mode === 'synthetic' && env.ENVIRONMENT !== 'development')
    throw new DirectLogisticsError('DIRECT_SYNTHETIC_FORBIDDEN', 403);
  if (mode !== 'synthetic' && mode !== 'live')
    throw new DirectLogisticsError('DIRECT_MODE_INVALID');
  return mode;
}
export function directPolicy(env: Env) {
  const mode = directMode(env);
  if (!mode) throw new DirectLogisticsError('DIRECT_MODE_DISABLED');
  if (mode === 'synthetic') {
    let balance = {
      id: 'synthetic-direct-initial-50',
      remaining: 50,
      checkedAt: syntheticStartedAt,
      reference: 'Synthetic local fixture balance; not a provider account check',
    };
    if (env.TRACKING_DIRECT_AUTHORIZATION) {
      try {
        balance = approvalSchema.parse(JSON.parse(env.TRACKING_DIRECT_AUTHORIZATION).balance);
      } catch {
        throw new DirectLogisticsError('DIRECT_BUDGET_UNCONFIRMED');
      }
    }
    return {
      mode,
      displayReference: 'Synthetic local fixture authorization only',
      retentionReference: 'Synthetic local fixture retention only',
      balance,
      cache: undefined,
    };
  }
  if (
    env.ENVIRONMENT === 'production' &&
    (env.STAGING_RESTRICTED !== 'true' ||
      env.STAGING_HTTP_GATE !== 'true' ||
      env.APP_ORIGIN !== 'https://rutanova-staging.tiendamm.workers.dev')
  )
    throw new DirectLogisticsError('DIRECT_PRIVATE_STAGING_REQUIRED', 403);
  let data: z.infer<typeof authorizationSchema>;
  try {
    data = authorizationSchema.parse(JSON.parse(env.TRACKING_DIRECT_AUTHORIZATION || '{}'));
    if (env.TRACKING_PERU_API_KEY && JSON.stringify(data).includes(env.TRACKING_PERU_API_KEY))
      throw Error('secret in policy');
  } catch {
    throw new DirectLogisticsError('DIRECT_PERMISSION_REQUIRED', 403);
  }
  if (!env.TRACKING_PERU_API_KEY?.trim()) throw new DirectLogisticsError('DIRECT_KEY_MISSING');
  return {
    mode,
    ...data,
    retentionReference: data.retentionApproved ? data.retentionReference : undefined,
    cache: data.cache?.approved === true ? data.cache : undefined,
  };
}
export const syntheticDirectRecords = ['shalom', 'marvisur'].flatMap((carrier) =>
  Array.from({ length: carrier === 'shalom' ? 3 : 2 }, (_, i) => ({
    carrier,
    id: 'local-' + carrier + '-' + (i + 1),
    name: 'DEMO Agencia local ' + carrier + ' ' + (i + 1),
    location: {
      department: 'LIMA',
      province: 'LIMA',
      district: carrier === 'shalom' ? '' : 'MIRAFLORES',
      address: 'Dirección ficticia ' + (i + 1) + ' para prueba local',
    },
    services: carrier === 'shalom' && i === 1 ? {} : { pickup: !(carrier === 'shalom' && i === 2) },
    active: true,
    synced_at: '2026-11-06T00:00:00Z',
    extra: { ciudad: 'Localidad ficticia' },
  })),
);
export const syntheticDirectFetch: typeof fetch = async (input) => {
  const url = new URL(String(input));
  const parts = url.pathname.split('/');
  if (url.pathname === '/v1/agencies') {
    const rows = syntheticDirectRecords.filter(
      (a) => a.carrier === url.searchParams.get('carrier'),
    );
    const page = Number(url.searchParams.get('page')),
      size = Number(url.searchParams.get('per_page'));
    return Response.json({
      agencies: rows.slice((page - 1) * size, page * size),
      pagination: {
        page,
        per_page: size,
        total: rows.length,
        total_pages: Math.ceil(rows.length / size),
      },
    });
  }
  if (parts.length === 5 && parts[1] === 'v1' && parts[2] === 'agencies') {
    const row = syntheticDirectRecords.find(
      (a) => a.carrier === parts[3] && a.id === decodeURIComponent(parts[4]),
    );
    return row
      ? Response.json(row)
      : Response.json({ error: { code: 'not_found' } }, { status: 404 });
  }
  return Response.json({ error: { code: 'not_supported' } }, { status: 400 });
};
function directAgency(a: NormalizedAgency) {
  return { ...a, id: 'tpd-' + a.id.slice(3) };
}
export function directEligible(a: NormalizedAgency) {
  return (
    a.active &&
    a.services.pickup === true &&
    Boolean(a.name && a.department && a.province && a.address.trim().length >= 5)
  );
}
async function sha(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const decode = (s: string) =>
  Uint8Array.from(
    atob(s.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (s.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
const selectionSchema = z
  .object({
    v: z.literal(1),
    mode: z.enum(['synthetic', 'live']),
    tenant: z.string(),
    client: z.string(),
    carrier: z.enum(logisticsCarriers),
    externalId: z.string().min(1).max(160),
    agencyId: z.string().max(100),
    fingerprint: z.string().length(64),
    issued: z.number(),
    expires: z.number(),
  })
  .strict();
async function signingKey(env: Env) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.BETTER_AUTH_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}
async function fingerprint(a: NormalizedAgency) {
  return sha(
    JSON.stringify([
      a.id,
      a.carrierId,
      a.externalId,
      a.name,
      a.department,
      a.province,
      a.district,
      a.address,
      a.locality,
      a.latitude,
      a.longitude,
      a.services.pickup,
      a.active,
    ]),
  );
}
async function selectionToken(
  env: Env,
  tenant: string,
  client: string,
  agency: NormalizedAgency,
  now: number,
) {
  const body = encode(
    new TextEncoder().encode(
      JSON.stringify({
        v: 1,
        mode: directMode(env),
        tenant,
        client: await sha(env.BETTER_AUTH_SECRET + ':direct:' + client),
        carrier: agency.carrierId,
        externalId: agency.externalId,
        agencyId: agency.id,
        fingerprint: await fingerprint(agency),
        issued: now,
        expires: now + 300000,
      }),
    ),
  );
  return (
    body +
    '.' +
    encode(
      new Uint8Array(
        await crypto.subtle.sign(
          'HMAC',
          await signingKey(env),
          new TextEncoder().encode('tracking-direct-selection:' + body),
        ),
      ),
    )
  );
}
async function readSelection(env: Env, tenant: string, client: string, token: string, now: number) {
  try {
    const parts = token.split('.');
    if (parts.length !== 2 || token.length > 4096) throw Error();
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        await signingKey(env),
        decode(parts[1]),
        new TextEncoder().encode('tracking-direct-selection:' + parts[0]),
      ))
    )
      throw Error();
    const data = selectionSchema.parse(JSON.parse(new TextDecoder().decode(decode(parts[0]))));
    if (
      data.mode !== directMode(env) ||
      data.tenant !== tenant ||
      data.client !== (await sha(env.BETTER_AUTH_SECRET + ':direct:' + client)) ||
      data.issued > now ||
      data.expires <= now ||
      data.expires - data.issued !== 300000
    )
      throw Error();
    return data;
  } catch {
    throw new DirectLogisticsError('DIRECT_SELECTION_INVALID', 422);
  }
}
type Page = Awaited<ReturnType<TrackingPeruClient['page']>>;
const caches = new WeakMap<object, Map<string, { expires: number; page: Page }>>();
function assertBalance(balance: ReturnType<typeof directPolicy>['balance'], now: number) {
  const checked = Date.parse(balance.checkedAt);
  if (
    !Number.isFinite(checked) ||
    checked > now ||
    now - checked > 86400000 ||
    balance.remaining < 1
  )
    throw new DirectLogisticsError('DIRECT_BUDGET_UNCONFIRMED');
}
async function callDirectClient<T>(
  env: Env,
  policy: ReturnType<typeof directPolicy>,
  request: typeof fetch | undefined,
  now: number,
  call: (client: TrackingPeruClient) => Promise<T>,
): Promise<T> {
  assertBalance(policy.balance, now);
  const source = policy.mode === 'synthetic' ? request || syntheticDirectFetch : request || fetch;
  let quotaError: unknown;
  const guarded: typeof fetch = async (input, options) => {
    try {
      await reserveDirectRequest(env.DB, policy.balance, now);
    } catch (error) {
      quotaError = error;
      throw error;
    }
    const res = await source(input, options);
    if (res.status === 429)
      await directQuotaCooldown(env.DB, Number(res.headers.get('retry-after')) || 60, now);
    return res;
  };
  const client = new TrackingPeruClient(
    policy.mode === 'synthetic' ? 'synthetic-direct-no-real-key' : env.TRACKING_PERU_API_KEY!,
    guarded,
  );
  try {
    return await call(client);
  } catch (error) {
    throw quotaError || error;
  }
}
function mappedError(error: unknown): never {
  if (error instanceof DirectLogisticsError) throw error;
  if (error instanceof DirectQuotaError)
    throw new DirectLogisticsError(
      error.code,
      error.code === 'DIRECT_RATE_LIMITED' ? 429 : 503,
      error.retryAfterSeconds,
    );
  if (error instanceof LogisticsError)
    throw new DirectLogisticsError(
      error.code === 'PROVIDER_RATE_LIMITED'
        ? 'DIRECT_PROVIDER_RATE_LIMITED'
        : 'DIRECT_PROVIDER_UNAVAILABLE',
      error.code === 'PROVIDER_RATE_LIMITED' ? 429 : 503,
      error.retryAfterSeconds,
    );
  throw new DirectLogisticsError('DIRECT_SERVICE_UNAVAILABLE');
}
export async function directCarriers(env: Env, enabled: string[]) {
  directPolicy(env);
  const rows = await env.DB.prepare(
    "SELECT id,name,active FROM carriers WHERE active=1 AND id IN ('shalom','marvisur') AND id IN(SELECT value FROM json_each(?)) ORDER BY name,id",
  )
    .bind(JSON.stringify(enabled))
    .all<{ id: string; name: string; active: number }>();
  return rows.results.map((row) => ({ ...row, active: Boolean(row.active) }));
}
export async function directAgencyPage(
  env: Env,
  tenant: string,
  client: string,
  enabled: string[],
  query: Record<string, string | undefined>,
  request?: typeof fetch,
  now = Date.now(),
) {
  const policy = directPolicy(env);
  assertBalance(policy.balance, now);
  if (
    (query.q?.length || 0) > 200 ||
    ['department', 'province', 'district'].some((f) => (query[f]?.length || 0) > 100)
  )
    throw new DirectLogisticsError('DIRECT_FILTER_INVALID', 422);
  const carrier = query.carrierId as LogisticsCarrier;
  if (!logisticsCarriers.includes(carrier) || !enabled.includes(carrier))
    throw new DirectLogisticsError('DIRECT_CARRIER_NOT_ENABLED', 422);
  const allowed = await directCarriers(env, enabled);
  if (!allowed.some((c) => c.id === carrier))
    throw new DirectLogisticsError('DIRECT_CARRIER_NOT_ENABLED', 422);
  const pageNumber = Number(query.page || 1),
    size = Number(query.pageSize || 20);
  if (
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > 20000 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 20
  )
    throw new DirectLogisticsError('DIRECT_PAGE_INVALID', 422);
  let page: Page;
  try {
    const cacheKey = await sha(
      [
        env.TRACKING_PERU_API_KEY || policy.mode,
        policy.displayReference,
        policy.cache?.reference || '',
        carrier,
        pageNumber,
        size,
      ].join('\0'),
    );
    let cache = caches.get(env);
    if (!cache) {
      cache = new Map();
      caches.set(env, cache);
    }
    const hit = policy.cache ? cache.get(cacheKey) : undefined;
    if (hit && hit.expires > now) page = hit.page;
    else {
      page = await callDirectClient(env, policy, request, now, (c) =>
        c.page(carrier, pageNumber, size),
      );
      if (policy.cache) {
        if (cache.size >= 20) cache.delete(cache.keys().next().value!);
        cache.set(cacheKey, { expires: now + policy.cache.ttlSeconds * 1000, page });
      }
    }
  } catch (error) {
    mappedError(error);
  }
  const raw = page.agencies.map(directAgency);
  if (policy.mode === 'synthetic' && raw.some((a) => !/^DEMO\b/.test(a.name)))
    throw new DirectLogisticsError('DIRECT_SYNTHETIC_DATA_REQUIRED');
  const eligible = raw.filter(directEligible);
  const match = (a: NormalizedAgency) =>
    ['department', 'province', 'district'].every(
      (f) => !query[f] || a[f as 'department'] === query[f],
    ) &&
    (!query.q ||
      [a.name, a.address, a.locality, a.department, a.province, a.district]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.q.toLocaleLowerCase()));
  const rows = eligible.filter(match);
  return {
    agencies: await Promise.all(
      rows.map(async (a) => ({
        ...a,
        selectionToken: await selectionToken(env, tenant, client, a, now),
        source:
          policy.mode === 'synthetic'
            ? 'DEMO — fixture local sin API real'
            : 'Tracking Perú — consulta directa',
        isDemo: policy.mode === 'synthetic',
        updatedAt: new Date(now).toISOString(),
      })),
    ),
    total: page.pagination.total,
    page: pageNumber,
    pageSize: size,
    departments: [...new Set(eligible.map((a) => a.department))].sort(),
    provinces: [
      ...new Set(
        eligible
          .filter((a) => !query.department || a.department === query.department)
          .map((a) => a.province),
      ),
    ].sort(),
    districts: [
      ...new Set(
        eligible
          .filter(
            (a) =>
              (!query.department || a.department === query.department) &&
              (!query.province || a.province === query.province),
          )
          .map((a) => a.district),
      ),
    ]
      .filter(Boolean)
      .sort(),
    catalog: {
      filterScope: 'page',
      providerTotal: page.pagination.total,
      excludedOnPage: raw.length - eligible.length,
      lastSyncedAt: null,
    },
  };
}
export async function resolveDirectSelection(
  env: Env,
  tenant: string,
  client: string,
  enabled: string[],
  data: {
    agencySelectionToken?: string;
    carrierId?: string | null;
    agencyId?: string | null;
    department: string;
    province: string;
    district: string;
  },
  request?: typeof fetch,
  now = Date.now(),
) {
  const policy = directPolicy(env);
  if (!policy.retentionReference)
    throw new DirectLogisticsError('DIRECT_RETENTION_PERMISSION_REQUIRED', 403);
  const token = await readSelection(env, tenant, client, data.agencySelectionToken || '', now);
  if (
    token.carrier !== data.carrierId ||
    token.agencyId !== data.agencyId ||
    !enabled.includes(token.carrier) ||
    (await directCarriers(env, enabled)).every((c) => c.id !== token.carrier)
  )
    throw new DirectLogisticsError('DIRECT_SELECTION_INVALID', 422);
  let agency: NormalizedAgency;
  try {
    agency = directAgency(
      await callDirectClient(env, policy, request, now, (c) =>
        c.agency(token.carrier, token.externalId),
      ),
    );
  } catch (error) {
    mappedError(error);
  }
  if (
    !directEligible(agency) ||
    (await fingerprint(agency)) !== token.fingerprint ||
    agency.department !== data.department ||
    agency.province !== data.province ||
    agency.district !== data.district
  )
    throw new DirectLogisticsError('DIRECT_SELECTION_CHANGED', 409);
  if (policy.mode === 'synthetic' && !/^DEMO\b/.test(agency.name))
    throw new DirectLogisticsError('DIRECT_SYNTHETIC_DATA_REQUIRED');
  return {
    agency,
    synthetic: policy.mode === 'synthetic',
    retentionReference: policy.retentionReference,
  };
}
export async function selectedAgencyStatements(
  env: Env,
  selection: Awaited<ReturnType<typeof resolveDirectSelection>>,
) {
  const policy = directPolicy(env);
  if (
    !policy.retentionReference ||
    policy.retentionReference !== selection.retentionReference ||
    (policy.mode === 'synthetic') !== selection.synthetic
  )
    throw new DirectLogisticsError('DIRECT_RETENTION_PERMISSION_REQUIRED', 403);
  const a = selection.agency;
  if (!directEligible(a) || (selection.synthetic && !/^DEMO\b/.test(a.name)))
    throw new DirectLogisticsError('DIRECT_SELECTION_INVALID', 422);
  const prior = await env.DB.prepare(
    'SELECT carrier_id AS carrierId,external_provider AS provider,external_id AS externalId,is_demo AS isDemo FROM agencies WHERE id=?',
  )
    .bind(a.id)
    .first<{ carrierId: string; provider: string; externalId: string; isDemo: number }>();
  if (
    prior &&
    (prior.carrierId !== a.carrierId ||
      prior.provider !== 'tracking-peru-direct' ||
      prior.externalId !== a.externalId ||
      Boolean(prior.isDemo) !== selection.synthetic)
  )
    throw new DirectLogisticsError('DIRECT_AGENCY_ID_CONFLICT', 409);
  const loc = 'loc-' + (await sha([a.department, a.province, a.district].join('\0'))).slice(0, 24),
    timestamp = new Date().toISOString();
  return [
    env.DB.prepare(
      'INSERT INTO locations(id,department,province,district) VALUES (?,?,?,?) ON CONFLICT DO NOTHING',
    ).bind(loc, a.department, a.province, a.district),
    env.DB.prepare(
      `INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,external_provider,external_id,locality,latitude,longitude,services,upstream_synced_at,synced_at,updated_at,license_reference) VALUES (?,?,?,(SELECT id FROM locations WHERE department=? AND province=? AND district=?),?,?,?,?,1,?,?,'tracking-peru-direct',?,?,?,?,?,?,?, ?,?) ON CONFLICT(id) DO UPDATE SET name=CASE WHEN agencies.external_provider='tracking-peru-direct' AND agencies.carrier_id=excluded.carrier_id AND agencies.external_id=excluded.external_id AND agencies.is_demo=excluded.is_demo THEN excluded.name ELSE NULL END,location_id=excluded.location_id,department=excluded.department,province=excluded.province,district=excluded.district,address=excluded.address,active=1,source=excluded.source,locality=excluded.locality,latitude=excluded.latitude,longitude=excluded.longitude,services=excluded.services,upstream_synced_at=excluded.upstream_synced_at,synced_at=excluded.synced_at,updated_at=excluded.updated_at,license_reference=excluded.license_reference`,
    ).bind(
      a.id,
      a.carrierId,
      a.name,
      a.department,
      a.province,
      a.district,
      a.department,
      a.province,
      a.district,
      a.address,
      Number(selection.synthetic),
      selection.synthetic
        ? 'DEMO — selección sintética local'
        : 'Tracking Perú — selección operativa autorizada',
      a.externalId,
      a.locality,
      a.latitude,
      a.longitude,
      JSON.stringify(a.services),
      a.upstreamSyncedAt,
      timestamp,
      timestamp,
      selection.retentionReference,
    ),
  ];
}

export async function directLogisticsStatus(env: Env) {
  const mode = directMode(env);
  let displayAuthorized = false,
    retentionAuthorized = false,
    cacheAuthorized = false,
    balanceConfirmationFresh = false;
  if (mode) {
    try {
      const p = directPolicy(env);
      displayAuthorized = true;
      retentionAuthorized = Boolean(p.retentionReference);
      cacheAuthorized = Boolean(p.cache);
      try {
        assertBalance(p.balance, Date.now());
        balanceConfirmationFresh = true;
      } catch {
        /* No confirmed balance: live requests remain blocked. */
      }
    } catch {
      /* Report only flags; never private policy contents. */
    }
  }
  const budget = mode
    ? await env.DB.prepare(
        'SELECT max_requests AS maxRequests,used_requests AS usedRequests,balance_checked_at AS balanceCheckedAt FROM tracking_direct_budget WHERE id=1',
      ).first()
    : null;
  return {
    mode: mode || 'off',
    displayAuthorized,
    retentionAuthorized,
    cacheAuthorized,
    balanceConfirmationFresh,
    budget,
    configuredMaximum: 50,
    globalAttemptsPerMinute: 20,
    persistentCatalogSyncEnabled: logisticsReady(env),
  };
}
