import { z } from 'zod';
import type { Env } from './types';
import { isCarrierEnabled } from './carrier-policy.ts';
import {
  reserveTrackingRequest,
  settleTrackingRequest,
  trackingCatalogApproval,
} from './tracking-quota.ts';
import { TrackingError } from './tracking-domain.ts';
import { limaNow } from '../shared/fulfillment.ts';
import {
  DirectQuotaError,
  reserveDirectRequest,
  directQuotaCooldown,
} from './direct-logistics-quota.ts';

export const logisticsCarriers = ['shalom', 'marvisur', 'olva'] as const;
export type LogisticsCarrier = (typeof logisticsCarriers)[number];
export const TRACKING_PERU_ORIGIN = 'https://api.tracking-peru.com';
// A provider listing or active flag does not establish destination pickup capability.
export const trackingPickupVisibility =
  "(a.external_provider IS NULL OR a.external_provider NOT IN ('tracking-peru','tracking-peru-direct') OR json_type(a.services,'$.pickup')='true')";
export class LogisticsError extends Error {
  code: string;
  retryAfterSeconds: number;
  constructor(code: string, retryAfterSeconds = 0) {
    super(code);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
const text = (max: number) => z.string().trim().max(max);
const agencySchema = z.object({
  carrier: z.enum(logisticsCarriers),
  id: z.union([text(160).min(1), z.number().int().nonnegative()]).transform(String),
  name: text(200).min(1),
  location: z.object({
    address: text(500).nullish(),
    department: text(100).nullish(),
    province: text(100).nullish(),
    district: text(100).nullish(),
    name: text(200).nullish(),
  }),
  geo: z
    .object({
      lat: z.number().min(-90).max(90).nullish(),
      lng: z.number().min(-180).max(180).nullish(),
    })
    .nullish(),
  services: z.record(z.string(), z.boolean()).nullish(),
  active: z.boolean().optional(),
  synced_at: z.iso.datetime({ offset: true }).nullish(),
  extra: z.object({ ciudad: text(200).nullish(), lugar_over: text(200).nullish() }).nullish(),
});
const pageSchema = z.object({
  agencies: z.array(agencySchema).max(100),
  pagination: z.object({
    page: z.number().int().min(1),
    per_page: z.number().int().min(1).max(100),
    total: z.number().int().min(0).max(20000),
    total_pages: z.number().int().min(0).max(20000),
  }),
  meta: z
    .object({
      sources: z
        .array(
          z.object({
            carrier: z.string(),
            version_token: z.string().optional(),
            synced_at: z.string().optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});
export interface NormalizedAgency {
  id: string;
  carrierId: LogisticsCarrier;
  externalId: string;
  name: string;
  department: string;
  province: string;
  district: string;
  address: string;
  locality: string;
  latitude: number | null;
  longitude: number | null;
  services: Record<string, boolean>;
  active: boolean;
  upstreamSyncedAt: string | null;
}
async function stableId(carrier: string, externalId: string) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(carrier + ':' + externalId),
  );
  return (
    'tp-' +
    carrier +
    '-' +
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32)
  );
}
export async function normalizeAgency(
  raw: unknown,
  carrier: LogisticsCarrier,
): Promise<NormalizedAgency> {
  const parsed = agencySchema.safeParse(raw);
  if (!parsed.success || parsed.data.carrier !== carrier)
    throw new LogisticsError('PROVIDER_INVALID_AGENCY');
  const a = parsed.data;
  return {
    id: await stableId(carrier, a.id),
    carrierId: carrier,
    externalId: a.id,
    name: a.name,
    department: a.location.department || '',
    province: a.location.province || '',
    district: a.location.district || '',
    address: a.location.address || '',
    locality: a.extra?.ciudad || a.extra?.lugar_over || a.location.name || '',
    latitude: a.geo?.lat ?? null,
    longitude: a.geo?.lng ?? null,
    services: a.services || {},
    active: a.active !== false,
    upstreamSyncedAt: a.synced_at || null,
  };
}
async function monthlyQuotaExceeded(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const decoder = new TextDecoder();
  let bytes = 0,
    text = '';
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 8192) {
        await reader.cancel();
        return false;
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode())?.error?.code === 'quota_exceeded';
  } catch {
    return false;
  } finally {
    reader.releaseLock();
  }
}
export class TrackingPeruClient {
  private key: string;
  private request: typeof fetch;
  constructor(key: string, request: typeof fetch = fetch) {
    this.key = key;
    // Native Worker fetch must not receive this client instance as its receiver.
    this.request = (input, options) => request(input, options);
    if (!key.trim()) throw new LogisticsError('LOGISTICS_KEY_MISSING');
  }
  private async send(path: string, payload?: Record<string, string>, method?: 'DELETE') {
    let response: Response;
    try {
      response = await this.request(TRACKING_PERU_ORIGIN + path, {
        headers: { 'X-API-Key': this.key, Accept: 'application/json' },
        ...(method ? { method } : {}),
        ...(payload
          ? {
              method: 'POST',
              body: JSON.stringify(payload),
              headers: {
                'X-API-Key': this.key,
                Accept: 'application/json',
                'Content-Type': 'application/json',
              },
            }
          : {}),
        // workerd supports manual/follow. A redirect is rejected below without forwarding the key.
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      // A local quota denial is not a network failure and must never be retried.
      if (error instanceof DirectQuotaError || error instanceof TrackingError) throw error;
      throw new LogisticsError('PROVIDER_UNAVAILABLE', 30);
    }
    if (!response.ok) {
      if (response.status === 429 && (await monthlyQuotaExceeded(response)))
        throw new LogisticsError('PROVIDER_QUOTA_EXCEEDED');
      const delay = Math.min(3600, Math.max(3, Number(response.headers.get('retry-after')) || 30));
      throw new LogisticsError(
        response.status === 401
          ? 'PROVIDER_UNAUTHORIZED'
          : response.status === 403
            ? 'PROVIDER_FORBIDDEN'
            : response.status === 429
              ? 'PROVIDER_RATE_LIMITED'
              : response.status >= 500
                ? 'PROVIDER_UNAVAILABLE'
                : 'PROVIDER_REQUEST_REJECTED',
        response.status === 429 || response.status >= 500 ? delay : 0,
      );
    }
    if (Number(response.headers.get('content-length')) > 2 * 1024 * 1024)
      throw new LogisticsError('PROVIDER_RESPONSE_TOO_LARGE');
    const value = await response.text();
    if (method === 'DELETE' && !value.trim()) return { deleted: true };
    if (value.length > 2 * 1024 * 1024) throw new LogisticsError('PROVIDER_RESPONSE_TOO_LARGE');
    try {
      return JSON.parse(value) as unknown;
    } catch {
      throw new LogisticsError('PROVIDER_INVALID_RESPONSE');
    }
  }
  private get(path: string) {
    return this.send(path);
  }
  /** DELETE was separately confirmed by the provider to the owner; no response body is assumed. */
  async deleteTrackingSubscription(id: string) {
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(id))
      throw new LogisticsError('PROVIDER_INVALID_SUBSCRIPTION');
    return this.send('/v1/tracking/subscriptions/' + encodeURIComponent(id), undefined, 'DELETE');
  }
  async tracking(carrier: string, number: string, code?: string) {
    return this.get(
      '/v1/tracking?' + new URLSearchParams({ carrier, number, ...(code ? { code } : {}) }),
    );
  }
  async subscribeTracking(carrier: string, number: string, code?: string) {
    return this.send('/v1/tracking/subscriptions', { carrier, number, ...(code ? { code } : {}) });
  }
  async registerTrackingWebhook(url: string) {
    return this.send('/v1/webhooks', { url });
  }
  async carriers() {
    const value = z
      .object({
        carriers: z.array(
          z.object({
            id: z.string(),
            enabled: z.boolean().optional(),
            requires_code: z.boolean().optional(),
            verified: z
              .object({ level: z.enum(['live', 'code_derived', 'contract_only', 'none']) })
              .passthrough()
              .optional(),
          }),
        ),
      })
      .safeParse(await this.get('/v1/carriers'));
    if (!value.success) throw new LogisticsError('PROVIDER_INVALID_RESPONSE');
    return value.data.carriers;
  }
  async agency(carrier: LogisticsCarrier, externalId: string) {
    return normalizeAgency(
      await this.get(
        '/v1/agencies/' + encodeURIComponent(carrier) + '/' + encodeURIComponent(externalId),
      ),
      carrier,
    );
  }
  async page(carrier: LogisticsCarrier, page: number, perPage = 100) {
    if (
      !logisticsCarriers.includes(carrier) ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 20000 ||
      !Number.isInteger(perPage) ||
      perPage < 1 ||
      perPage > 100
    )
      throw new LogisticsError('PROVIDER_INVALID_PAGINATION');
    const value = pageSchema.safeParse(
      await this.get(
        '/v1/agencies?' +
          new URLSearchParams({ carrier, page: String(page), per_page: String(perPage) }),
      ),
    );
    if (
      !value.success ||
      value.data.pagination.page !== page ||
      value.data.pagination.per_page !== perPage
    )
      throw new LogisticsError('PROVIDER_INVALID_PAGINATION');
    const p = value.data.pagination;
    if (
      p.total_pages !== Math.ceil(p.total / p.per_page) ||
      value.data.agencies.length !==
        (page < p.total_pages ? p.per_page : p.total - (page - 1) * p.per_page)
    )
      throw new LogisticsError('PROVIDER_INCOMPLETE_PAGE');
    const agencies = await Promise.all(value.data.agencies.map((a) => normalizeAgency(a, carrier)));
    const source = value.data.meta?.sources?.find((s) => s.carrier === carrier);
    return { agencies, pagination: p, version: source?.version_token || source?.synced_at || null };
  }
}
export interface SyncRun {
  id: string;
  carrier_id: LogisticsCarrier;
  status: string;
  next_page: number;
  total_pages: number | null;
  expected_total: number | null;
  received: number;
  unique_count: number;
  attempts: number;
  error_code: string | null;
  lease_id: string | null;
  lease_until: string | null;
  next_attempt_at: string | null;
  source_version: string | null;
  started_at: string;
  completed_at: string | null;
}
export function logisticsReady(env: Env) {
  try {
    syncApproval(env, new Date());
  } catch {
    return false;
  }
  return (
    Boolean(env.TRACKING_PERU_API_KEY?.trim()) &&
    env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true' &&
    Boolean(env.LOGISTICS_LICENSE_REFERENCE?.trim())
  );
}
const syncApprovalSchema = z
  .object({
    storageApproved: z.literal(true),
    publicDisplayApproved: z.literal(true),
    permissionReference: z.string().trim().min(10).max(300),
    minimumIntervalHours: z.number().int().min(24).max(744).default(168),
    balance: z
      .object({
        id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/),
        remaining: z.number().int().positive(),
        checkedAt: z.string(),
        reference: z.string().trim().min(10).max(300),
      })
      .strict(),
  })
  .strict();
function syncApproval(env: Env, at: Date) {
  if (env.ENVIRONMENT !== 'production' && !env.TRACKING_SYNC_AUTHORIZATION) return null;
  try {
    if (env.ENVIRONMENT === 'production') return trackingCatalogApproval(env);
    const value = syncApprovalSchema.parse(JSON.parse(env.TRACKING_SYNC_AUTHORIZATION || '{}'));
    const checked = Date.parse(value.balance.checkedAt);
    if (
      value.permissionReference !== env.LOGISTICS_LICENSE_REFERENCE?.trim() ||
      !Number.isFinite(checked) ||
      checked > at.getTime() ||
      at.getTime() - checked > 86400000 ||
      (env.TRACKING_PERU_API_KEY && JSON.stringify(value).includes(env.TRACKING_PERU_API_KEY))
    )
      throw Error('approval');
    return value;
  } catch {
    throw new LogisticsError('LOGISTICS_SYNC_PERMISSION_REQUIRED');
  }
}
export function catalogSyncPolicyStatus(env: Env) {
  try {
    const approval = syncApproval(env, new Date());
    return {
      ready: true,
      minimumIntervalHours: approval?.minimumIntervalHours ?? null,
      maximumControlledRequests: env.ENVIRONMENT === 'production' ? null : 50,
      balanceCheckedAt:
        env.ENVIRONMENT === 'production'
          ? null
          : ((approval?.balance as { checkedAt?: string } | undefined)?.checkedAt ?? null),
    };
  } catch {
    return {
      ready: false,
      minimumIntervalHours: null,
      maximumControlledRequests: 50,
      balanceCheckedAt: null,
    };
  }
}
function configured(env: Env, at = new Date()) {
  if (!env.TRACKING_PERU_API_KEY?.trim()) throw new LogisticsError('LOGISTICS_KEY_MISSING');
  if (env.LOGISTICS_CATALOG_CACHE_APPROVED !== 'true' || !env.LOGISTICS_LICENSE_REFERENCE?.trim())
    throw new LogisticsError('LOGISTICS_LICENSE_NOT_APPROVED');
  const approval = syncApproval(env, at);
  if (env.ENVIRONMENT === 'production') {
    if (env.TRACKING_CATALOG_SYNC_ENABLED !== 'true' || env.TRACKING_PROVIDER_ENABLED !== 'true')
      throw new LogisticsError('LOGISTICS_SYNC_DISABLED');
  }
  return approval;
}
export async function startCatalogSync(
  env: Env,
  carrier: LogisticsCarrier,
  actorId: string,
  at = new Date(),
  options: { daily?: boolean } = {},
) {
  const approval = configured(env, at);
  if (!isCarrierEnabled(env, carrier)) throw new LogisticsError('PROVIDER_CARRIER_UNAVAILABLE');
  const active = await env.DB.prepare(
    "SELECT * FROM catalog_sync_runs WHERE provider='tracking-peru' AND carrier_id=? AND status IN ('pending','running','retrying')",
  )
    .bind(carrier)
    .first<SyncRun>();
  if (active) return active;
  if (approval) {
    if (
      env.ENVIRONMENT === 'production' &&
      approval.minimumIntervalHours === 24 &&
      options.daily === true
    ) {
      const previous = await env.DB.prepare(
        "SELECT started_at FROM catalog_sync_runs WHERE provider='tracking-peru' AND carrier_id=? ORDER BY started_at DESC LIMIT 1",
      )
        .bind(carrier)
        .first<{ started_at: string }>();
      if (previous && limaNow(new Date(previous.started_at)).date === limaNow(at).date)
        throw new LogisticsError('SYNC_NOT_DUE');
    } else {
      const previous = await env.DB.prepare(
        "SELECT completed_at FROM catalog_sync_runs WHERE provider='tracking-peru' AND carrier_id=? AND status='completed' ORDER BY completed_at DESC LIMIT 1",
      )
        .bind(carrier)
        .first<{ completed_at: string }>();
      if (
        previous &&
        at.getTime() - Date.parse(previous.completed_at) < approval.minimumIntervalHours * 3600000
      )
        throw new LogisticsError('SYNC_NOT_DUE');
    }
  }
  const runId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO catalog_sync_runs(id,provider,carrier_id,status,started_at,actor_id,license_reference) VALUES (?,'tracking-peru',?,'pending',?,?,?)",
  )
    .bind(
      runId,
      carrier,
      at.toISOString(),
      actorId,
      env.LOGISTICS_LICENSE_REFERENCE!.trim().slice(0, 300),
    )
    .run();
  return (await env.DB.prepare('SELECT * FROM catalog_sync_runs WHERE id=?')
    .bind(runId)
    .first<SyncRun>())!;
}
export async function advanceCatalogSync(
  env: Env,
  runId: string,
  request: typeof fetch = fetch,
  at = new Date(),
): Promise<SyncRun> {
  const approval = configured(env, at);
  const stamp = at.toISOString();
  const leaseId = crypto.randomUUID();
  const run = await env.DB.prepare(
    "UPDATE catalog_sync_runs SET lease_id=?,lease_until=?,status='running' WHERE id=? AND status IN ('pending','running','retrying') AND (lease_until IS NULL OR lease_until<=?) AND (next_attempt_at IS NULL OR next_attempt_at<=?) RETURNING *",
  )
    .bind(leaseId, new Date(at.getTime() + 45000).toISOString(), runId, stamp, stamp)
    .first<SyncRun>();
  if (!run) {
    const current = await env.DB.prepare('SELECT * FROM catalog_sync_runs WHERE id=?')
      .bind(runId)
      .first<SyncRun>();
    if (!current) throw new LogisticsError('SYNC_NOT_FOUND');
    return current;
  }
  if (!isCarrierEnabled(env, run.carrier_id)) {
    await env.DB.prepare(
      "UPDATE catalog_sync_runs SET status='failed',error_code='PROVIDER_CARRIER_UNAVAILABLE',lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=?",
    )
      .bind(runId, leaseId)
      .run();
    throw new LogisticsError('PROVIDER_CARRIER_UNAVAILABLE');
  }
  try {
    const gate = await env.DB.prepare(
      "INSERT INTO catalog_provider_gate(provider,next_request_at) VALUES ('tracking-peru',?) ON CONFLICT(provider) DO UPDATE SET next_request_at=excluded.next_request_at WHERE next_request_at<=? RETURNING provider",
    )
      .bind(new Date(at.getTime() + 2200).toISOString(), stamp)
      .first();
    if (!gate) {
      await env.DB.prepare(
        "UPDATE catalog_sync_runs SET status='pending',lease_id=NULL,lease_until=NULL,next_attempt_at=(SELECT next_request_at FROM catalog_provider_gate WHERE provider='tracking-peru') WHERE id=? AND lease_id=?",
      )
        .bind(runId, leaseId)
        .run();
      return (await env.DB.prepare('SELECT * FROM catalog_sync_runs WHERE id=?')
        .bind(runId)
        .first<SyncRun>())!;
    }
    const guardedRequest: typeof fetch = approval
      ? async (input, options) => {
          const reservation =
            env.ENVIRONMENT === 'production'
              ? await reserveTrackingRequest(env, 'catalog', at)
              : null;
          if (!reservation)
            await reserveDirectRequest(
              env.DB,
              approval.balance as import('./direct-logistics-quota.ts').DirectBudgetApproval,
              at.getTime(),
            );
          const response = await request(input, options);
          if (reservation) await settleTrackingRequest(env, reservation, response);
          if (response.status === 429)
            await directQuotaCooldown(
              env.DB,
              Number(response.headers.get('retry-after')) || 60,
              at.getTime(),
            );
          return response;
        }
      : request;
    const client = new TrackingPeruClient(env.TRACKING_PERU_API_KEY!, guardedRequest);
    if (run.next_page === 1) {
      const carriers = await client.carriers();
      if (!carriers.some((c) => c.id === run.carrier_id && c.enabled !== false))
        throw new LogisticsError('PROVIDER_CARRIER_UNAVAILABLE');
      await env.DB.prepare(
        "UPDATE catalog_sync_runs SET next_attempt_at=?,lease_id=NULL,lease_until=NULL,status='pending',next_page=0 WHERE id=? AND lease_id=?",
      )
        .bind(new Date(at.getTime() + 2200).toISOString(), runId, leaseId)
        .run();
      return (await env.DB.prepare('SELECT * FROM catalog_sync_runs WHERE id=?')
        .bind(runId)
        .first<SyncRun>())!;
    }
    const page = run.next_page === 0 ? 1 : run.next_page;
    const response = await client.page(run.carrier_id, page);
    if (
      run.total_pages !== null &&
      (response.pagination.total_pages !== run.total_pages ||
        response.pagination.total !== run.expected_total ||
        response.version !== run.source_version)
    )
      throw new LogisticsError('PROVIDER_CATALOG_CHANGED');
    const payloads = new Map<string, string>();
    for (const agency of response.agencies) {
      const encoded = JSON.stringify(agency);
      if (payloads.has(agency.externalId) && payloads.get(agency.externalId) !== encoded)
        throw new LogisticsError('PROVIDER_DUPLICATE_CONFLICT');
      payloads.set(agency.externalId, encoded);
    }
    const prior = await env.DB.prepare(
      'SELECT external_id,payload FROM catalog_sync_items WHERE run_id=? AND external_id IN(SELECT value FROM json_each(?))',
    )
      .bind(runId, JSON.stringify([...payloads.keys()]))
      .all<{ external_id: string; payload: string }>();
    for (const row of prior.results)
      if (payloads.get(row.external_id) !== row.payload)
        throw new LogisticsError('PROVIDER_DUPLICATE_CONFLICT');
    const items = [...payloads].map(([externalId, payload]) => ({ externalId, payload }));
    const completed = page >= response.pagination.total_pages;
    if (completed && response.pagination.total === 0)
      throw new LogisticsError('PROVIDER_EMPTY_CATALOG');
    if (completed) {
      const staged = await env.DB.prepare(
        'SELECT count(*) AS n FROM catalog_sync_items WHERE run_id=?',
      )
        .bind(runId)
        .first<{ n: number }>();
      const priorIds = new Set(prior.results.map((row) => row.external_id));
      const uniqueTotal =
        (staged?.n || 0) + items.filter((item) => !priorIds.has(item.externalId)).length;
      if (
        run.received + response.agencies.length !== response.pagination.total ||
        uniqueTotal !== response.pagination.total
      )
        throw new LogisticsError('PROVIDER_CATALOG_INCOMPLETE');
    }
    const statements = [
      env.DB.prepare(
        "INSERT OR IGNORE INTO catalog_sync_items(run_id,external_id,payload) SELECT ?,json_extract(value,'$.externalId'),json_extract(value,'$.payload') FROM json_each(?) WHERE EXISTS(SELECT 1 FROM catalog_sync_runs WHERE id=? AND lease_id=?)",
      ).bind(runId, JSON.stringify(items), runId, leaseId),
      env.DB.prepare(
        "UPDATE catalog_sync_runs SET next_page=?,total_pages=?,expected_total=?,received=received+?,source_version=?,error_code=NULL,attempts=0,status='pending',next_attempt_at=? WHERE id=? AND lease_id=?",
      ).bind(
        page + 1,
        response.pagination.total_pages,
        response.pagination.total,
        response.agencies.length,
        response.version,
        new Date(at.getTime() + 2200).toISOString(),
        runId,
        leaseId,
      ),
    ];
    if (completed) {
      // Publication is a single transaction only after every validated page has arrived.
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO locations(id,department,province,district) SELECT 'tp-loc-'||json_extract(payload,'$.id'),json_extract(payload,'$.department'),json_extract(payload,'$.province'),json_extract(payload,'$.district') FROM catalog_sync_items WHERE run_id=? AND EXISTS(SELECT 1 FROM catalog_sync_runs WHERE id=? AND lease_id=?)",
        ).bind(runId, runId, leaseId),
      );
      statements.push(
        env.DB.prepare(
          `INSERT INTO agencies(id,carrier_id,name,location_id,department,province,district,address,active,is_demo,source,external_provider,external_id,locality,latitude,longitude,services,upstream_synced_at,synced_at,updated_at,license_reference)
        SELECT json_extract(payload,'$.id'),json_extract(payload,'$.carrierId'),json_extract(payload,'$.name'),(SELECT id FROM locations WHERE department=json_extract(payload,'$.department') AND province=json_extract(payload,'$.province') AND district=json_extract(payload,'$.district')),json_extract(payload,'$.department'),json_extract(payload,'$.province'),json_extract(payload,'$.district'),json_extract(payload,'$.address'),json_extract(payload,'$.active'),0,'Tracking Perú — catálogo independiente','tracking-peru',external_id,json_extract(payload,'$.locality'),json_extract(payload,'$.latitude'),json_extract(payload,'$.longitude'),json_extract(payload,'$.services'),json_extract(payload,'$.upstreamSyncedAt'),?,?,? FROM catalog_sync_items WHERE run_id=? AND EXISTS(SELECT 1 FROM catalog_sync_runs WHERE id=? AND lease_id=?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,location_id=excluded.location_id,department=excluded.department,province=excluded.province,district=excluded.district,address=excluded.address,active=excluded.active,locality=excluded.locality,latitude=excluded.latitude,longitude=excluded.longitude,services=excluded.services,upstream_synced_at=excluded.upstream_synced_at,synced_at=excluded.synced_at,updated_at=excluded.updated_at,license_reference=excluded.license_reference`,
        ).bind(stamp, stamp, env.LOGISTICS_LICENSE_REFERENCE!.trim(), runId, runId, leaseId),
      );
      statements.push(
        env.DB.prepare(
          "UPDATE agencies SET active=0,updated_at=? WHERE external_provider='tracking-peru' AND carrier_id=? AND external_id NOT IN(SELECT external_id FROM catalog_sync_items WHERE run_id=?) AND EXISTS(SELECT 1 FROM catalog_sync_runs WHERE id=? AND lease_id=?)",
        ).bind(stamp, run.carrier_id, runId, runId, leaseId),
      );
      statements.push(
        env.DB.prepare(
          "UPDATE catalog_sync_runs SET status='completed',completed_at=?,unique_count=(SELECT count(*) FROM catalog_sync_items WHERE run_id=?),next_attempt_at=NULL,lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=? AND received=expected_total",
        ).bind(stamp, runId, runId, leaseId),
      );
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO audit_events(id,actor_id,action,resource_id,metadata) SELECT ?,actor_id,'catalog.synced',id,json_object('provider',provider,'carrier',carrier_id,'count',unique_count) FROM catalog_sync_runs WHERE id=? AND status='completed'",
        ).bind('catalog-sync-' + runId, runId),
      );
      statements.push(
        env.DB.prepare(
          "DELETE FROM catalog_sync_items WHERE run_id=? AND EXISTS(SELECT 1 FROM catalog_sync_runs WHERE id=? AND status='completed')",
        ).bind(runId, runId),
      );
    }
    await env.DB.batch(statements);
    if (!completed)
      await env.DB.prepare(
        'UPDATE catalog_sync_runs SET lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=?',
      )
        .bind(runId, leaseId)
        .run();
  } catch (error) {
    const safe =
      error instanceof LogisticsError
        ? error
        : error instanceof DirectQuotaError || error instanceof TrackingError
          ? new LogisticsError(error.code, error.retryAfterSeconds)
          : new LogisticsError('CATALOG_SYNC_FAILED');
    const retry = safe.retryAfterSeconds > 0 && run.attempts < 3;
    await env.DB.prepare(
      'UPDATE catalog_sync_runs SET status=?,error_code=?,attempts=attempts+1,next_attempt_at=?,lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=?',
    )
      .bind(
        retry ? 'retrying' : 'failed',
        safe.code,
        retry ? new Date(at.getTime() + safe.retryAfterSeconds * 1000).toISOString() : null,
        runId,
        leaseId,
      )
      .run();
  }
  return (await env.DB.prepare('SELECT * FROM catalog_sync_runs WHERE id=?')
    .bind(runId)
    .first<SyncRun>())!;
}
