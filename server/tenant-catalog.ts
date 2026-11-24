import type { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnvironment, Env } from './types.ts';
import type { AppContext } from './lib.ts';
import { CATALOG_CSV_HEADERS, catalogCsvText, CatalogCsvError } from '../shared/catalog-csv.ts';
import {
  assertTenantCatalogActor,
  csvPublicVisibility,
  importTenantCatalogCsv,
} from './csv-catalog.ts';

const permissionSchema = z
  .object({
    permissionReference: z.string().trim().min(10).max(500),
    storageApproved: z.literal(true),
    publicDisplayApproved: z.literal(true),
    expiresOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();
const importSchema = z
  .object({
    csv: z.string().max(1024 * 1024),
    authorization: permissionSchema,
    dryRun: z.boolean(),
    confirm: z.boolean().optional(),
    revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    expectedDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

export async function tenantCatalogStatus(
  env: Pick<Env, 'DB' | 'CSV_CATALOG_LICENSES' | 'ENVIRONMENT' | 'APP_ORIGIN'>,
  actorId: string,
  tenantId: string,
) {
  await assertTenantCatalogActor(env, actorId, tenantId);
  const visible = csvPublicVisibility(env, tenantId);
  const selectionVisibility =
    visible.sql +
    ' AND EXISTS(SELECT 1 FROM tenants t,json_each(t.enabled_carriers) e WHERE t.id=a.catalog_tenant_id AND e.value=a.carrier_id)';
  const [state, agencies, grants, runs, counts] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare('SELECT revision FROM tenant_catalog_state WHERE tenant_id=?').bind(tenantId),
    env.DB.prepare(
      'SELECT a.id,a.carrier_id AS carrierId,a.external_id AS externalId,a.name,a.department,a.province,a.district,a.address,a.active,a.catalog_verification AS verificationStatus,a.operational_status AS operationalStatus,a.source_url AS sourceUrl,a.consulted_at AS consultedAt,CASE WHEN a.active=1 AND c.active=1 AND ' +
        selectionVisibility +
        ' THEN 1 ELSE 0 END AS selectable FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.catalog_tenant_id=? ORDER BY a.carrier_id,a.department,a.province,a.name,a.id LIMIT 1000',
    ).bind(...visible.values, tenantId),
    env.DB.prepare(
      'SELECT id,permission_reference AS permissionReference,active,expires_on AS expiresOn,created_at AS createdAt,revoked_at AS revokedAt FROM tenant_catalog_grants WHERE tenant_id=? ORDER BY created_at DESC,id DESC LIMIT 100',
    ).bind(tenantId),
    env.DB.prepare(
      'SELECT id,revision,record_count AS records,active_count AS active,created_at AS createdAt FROM catalog_csv_imports WHERE tenant_id=? ORDER BY revision DESC LIMIT 10',
    ).bind(tenantId),
    env.DB.prepare(
      'SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN a.active=1 AND c.active=1 AND ' +
        selectionVisibility +
        ' THEN 1 ELSE 0 END),0) AS selectable FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.catalog_tenant_id=?',
    ).bind(...visible.values, tenantId),
  ]);
  return {
    revision: Number(state.results[0]?.revision || 0),
    total: Number(counts.results[0]?.total || 0),
    selectable: Number(counts.results[0]?.selectable || 0),
    agencies: agencies.results.map((row) => ({
      ...row,
      active: Boolean(row.active),
      selectable: Boolean(row.selectable),
    })),
    grants: grants.results.map((row) => ({ ...row, active: Boolean(row.active) })),
    runs: runs.results,
    scope: 'this-business-only',
    physicalVerificationByRutaNova: false,
    externalProviderRequests: 0,
  };
}

export async function revokeTenantCatalogGrant(
  env: Pick<Env, 'DB'>,
  actorId: string,
  tenantId: string,
  grantId: string,
) {
  await assertTenantCatalogActor(env, actorId, tenantId);
  const grant = await env.DB.prepare(
    'SELECT id,active FROM tenant_catalog_grants WHERE id=? AND tenant_id=?',
  )
    .bind(grantId, tenantId)
    .first<{ id: string; active: number }>();
  if (!grant)
    throw new CatalogCsvError(
      'TENANT_CATALOG_NOT_FOUND',
      'No se encontró esa autorización en este negocio.',
    );
  if (!grant.active) return { revoked: true, alreadyRevoked: true };
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE tenant_catalog_grants SET active=0,revoked_at=? WHERE id=? AND tenant_id=? AND active=1 AND EXISTS(SELECT 1 FROM memberships m JOIN user u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.tenant_id=? AND m.role='admin' AND m.active=1 AND u.email_verified=1 AND t.active=1) RETURNING id",
    ).bind(new Date().toISOString(), grantId, tenantId, actorId, tenantId),
    env.DB.prepare(
      'UPDATE tenant_catalog_state SET revision=revision+1 WHERE tenant_id=? AND changes()=1',
    ).bind(tenantId),
    env.DB.prepare(
      "INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,?,'catalog.tenant_grant_revoked',?,'{}' WHERE changes()=1",
    ).bind(crypto.randomUUID(), tenantId, actorId, grantId),
  ]);
  if (!results[0].results.length)
    throw new CatalogCsvError(
      'TENANT_CATALOG_REVISION_CONFLICT',
      'La autorización cambió. Actualiza antes de continuar.',
    );
  return { revoked: true, alreadyRevoked: false, historyPreserved: true };
}

type Dependencies = Pick<typeof import('./lib.ts'), 'authorize' | 'body' | 'rateLimit'>;
async function respond(c: AppContext, operation: () => Promise<unknown>) {
  try {
    return c.json(await operation());
  } catch (error) {
    if (!(error instanceof CatalogCsvError)) throw error;
    const status =
      error.code === 'TENANT_CATALOG_FORBIDDEN'
        ? 403
        : error.code === 'TENANT_CATALOG_NOT_FOUND'
          ? 404
          : /REVISION|TRANSACTION/.test(error.code)
            ? 409
            : 422;
    return c.json({ error: error.message, code: error.code }, status);
  }
}
export function registerTenantCatalog(app: Hono<AppEnvironment>, dependencies: Dependencies) {
  app.get('/api/tenant/catalog', async (c) => {
    const current = await dependencies.authorize(c, undefined, true);
    return respond(c, () => tenantCatalogStatus(c.env, current.user.id, current.tenant.id));
  });
  app.get('/api/tenant/catalog/template.csv', async (c) => {
    const current = await dependencies.authorize(c, undefined, true);
    await assertTenantCatalogActor(c.env, current.user.id, current.tenant.id);
    return new Response('\uFEFF' + catalogCsvText([[...CATALOG_CSV_HEADERS]]), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="catalogo-propio-rutanova.csv"',
        'Cache-Control': 'no-store',
      },
    });
  });
  app.post('/api/tenant/catalog/import', async (c) => {
    const current = await dependencies.authorize(c, undefined, true);
    const input = await dependencies.body(c, importSchema);
    await dependencies.rateLimit(
      c,
      `tenant-catalog:${current.tenant.id}:${input.dryRun ? 'preview' : 'import'}`,
      input.dryRun ? 20 : 5,
      3600,
    );
    return respond(c, () =>
      importTenantCatalogCsv(c.env, current.user.id, input, {
        ...input.authorization,
        tenantId: current.tenant.id,
      }),
    );
  });
  app.post('/api/tenant/catalog/grants/:id/revoke', async (c) => {
    const current = await dependencies.authorize(c, undefined, true);
    await dependencies.rateLimit(c, `tenant-catalog-revoke:${current.tenant.id}`, 20, 3600);
    return respond(c, () =>
      revokeTenantCatalogGrant(c.env, current.user.id, current.tenant.id, c.req.param('id')),
    );
  });
}
