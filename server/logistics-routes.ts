import { directLogisticsStatus } from './direct-logistics.ts';
import { productionWorkbookAvailable } from './production-workbook.ts';
import {
  importCatalogCsv,
  importCatalogWorkbook,
  workbookQuarantineAvailable,
  csvCatalogStatus,
} from './csv-catalog.ts';
import { CatalogCsvError } from '../shared/catalog-csv';
import type { Hono } from 'hono';
import { z } from 'zod';
import { audit, body, fail, superadmin, rateLimit } from './lib';
import type { AppEnvironment } from './types';
import {
  advanceCatalogSync,
  logisticsReady,
  catalogSyncPolicyStatus,
  LogisticsError,
  logisticsCarriers,
  startCatalogSync,
} from './logistics';

export const RUTANOVA_COMMERCIAL_MESSAGE =
  'Hola, vi RutaNova en un formulario de envíos y estoy interesado en utilizar el sistema para mi negocio. ¿Podrían explicarme qué otras funcionalidades ofrece y cuáles son sus planes?';
export function commercialContact(number?: string) {
  const phone = (number || '').replace(/[+ ()-]/g, '');
  return {
    whatsappUrl: /^[1-9][0-9]{7,14}$/.test(phone)
      ? 'https://wa.me/' + phone + '?text=' + encodeURIComponent(RUTANOVA_COMMERCIAL_MESSAGE)
      : null,
  };
}
export function registerLogistics(app: Hono<AppEnvironment>) {
  app.get('/api/admin/logistics/direct', async (c) => {
    await superadmin(c);
    return c.json(await directLogisticsStatus(c.env));
  });
  app.get('/api/admin/logistics/csv', async (c) => {
    await superadmin(c);
    return c.json({
      ...(await csvCatalogStatus(c.env)),
      quarantineAvailable: workbookQuarantineAvailable(c.env, c.req.url),
      quarantineAllowed: workbookQuarantineAvailable(c.env, c.req.url),
      productionHistoryAvailable: productionWorkbookAvailable(c.env, c.req.url),
    });
  });
  app.post('/api/admin/logistics/import-workbook', async (c) => {
    const actor = await superadmin(c);
    await rateLimit(c, 'catalog-workbook-import', 10, 60);
    if (!/^multipart\/form-data(?:\s*;|$)/i.test(c.req.header('content-type') || ''))
      fail(415, 'Se requiere un archivo Excel multipart.');
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      fail(422, 'Formulario multipart inválido.');
    }
    const allowed = [
      'file',
      'isDemo',
      'dryRun',
      'confirm',
      'quarantine',
      'productionHistory',
      'revision',
      'expectedDigest',
    ];
    for (const key of new Set(form.keys()))
      if (!allowed.includes(key) || form.getAll(key).length !== 1)
        fail(422, 'Campos desconocidos o repetidos.');
    const file = form.get('file');
    if (
      !(file instanceof File) ||
      !file.size ||
      file.size > 2 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith('.xlsx') ||
      ![
        '',
        'application/octet-stream',
        'application/zip',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ].includes(file.type)
    )
      fail(422, 'Adjunta un Excel .xlsx de hasta 2 MB.');
    const flag = (name: string, fallback: boolean) => {
      const value = form.get(name);
      if (value === null) return fallback;
      if (value !== 'true' && value !== 'false') fail(422, 'Indicador inválido: ' + name + '.');
      return value === 'true';
    };
    const revision = form.get('revision'),
      expectedDigest = form.get('expectedDigest');
    if (revision !== null && (typeof revision !== 'string' || !/^\d{1,9}$/.test(revision)))
      fail(422, 'Revisión inválida.');
    if (
      expectedDigest !== null &&
      (typeof expectedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedDigest))
    )
      fail(422, 'Huella inválida.');
    try {
      const result = await importCatalogWorkbook(
        c.env,
        actor.user.id,
        new Uint8Array(await file.arrayBuffer()),
        {
          isDemo: flag('isDemo', false),
          dryRun: flag('dryRun', true),
          confirm: flag('confirm', false),
          quarantine: flag('quarantine', false),
          productionHistory: flag('productionHistory', false),
          revision: revision === null ? undefined : Number(revision),
          expectedDigest: expectedDigest === null ? undefined : String(expectedDigest),
          requestUrl: c.req.url,
        },
      );
      return c.json(result, result.applied ? 201 : 200);
    } catch (error) {
      if (error instanceof CatalogCsvError)
        fail(
          error.code === 'CSV_REVISION_CONFLICT'
            ? 409
            : [
                  'CSV_LICENSE_REQUIRED',
                  'WORKBOOK_QUARANTINE_FORBIDDEN',
                  'WORKBOOK_PRODUCTION_FORBIDDEN',
                  'WORKBOOK_PRODUCTION_CONTEXT_REQUIRED',
                ].includes(error.code)
              ? 403
              : 422,
          (error.row ? 'Fila ' + error.row + ': ' : '') + error.message,
          error.code,
        );
      throw error;
    }
  });
  app.post('/api/admin/logistics/import-csv', async (c) => {
    const actor = await superadmin(c);
    await rateLimit(c, 'catalog-csv-import', 10, 60);
    const data = await body(
      c,
      z
        .object({
          csv: z
            .string()
            .min(1)
            .max(1024 * 1024),
          isDemo: z.boolean(),
          dryRun: z.boolean().default(true),
          confirm: z.boolean().optional(),
          revision: z.number().int().nonnegative().optional(),
          expectedDigest: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
        })
        .strict(),
    );
    try {
      const result = await importCatalogCsv(c.env, actor.user.id, data);
      return c.json(result, result.applied ? 201 : 200);
    } catch (error) {
      if (error instanceof CatalogCsvError)
        fail(
          error.code === 'CSV_REVISION_CONFLICT'
            ? 409
            : error.code === 'CSV_LICENSE_REQUIRED'
              ? 403
              : 422,
          (error.row ? 'Fila ' + error.row + ': ' : '') + error.message,
          error.code,
        );
      throw error;
    }
  });
  app.get('/api/platform/contact', (c) =>
    c.json(commercialContact(c.env.RUTANOVA_COMMERCIAL_WHATSAPP)),
  );
  app.get('/api/admin/logistics', async (c) => {
    await superadmin(c);
    const counts = await c.env.DB.prepare(
      "SELECT carrier_id AS carrierId,count(*) AS total,sum(active) AS active,max(synced_at) AS syncedAt,max(upstream_synced_at) AS upstreamSyncedAt FROM agencies WHERE external_provider='tracking-peru' GROUP BY carrier_id",
    ).all();
    const runs = await c.env.DB.prepare(
      'SELECT id,carrier_id AS carrierId,status,next_page AS nextPage,total_pages AS totalPages,received,expected_total AS expectedTotal,unique_count AS uniqueCount,error_code AS errorCode,next_attempt_at AS nextAttemptAt,started_at AS startedAt,completed_at AS completedAt FROM catalog_sync_runs ORDER BY started_at DESC LIMIT 20',
    ).all();
    return c.json({
      configured: logisticsReady(c.env),
      syncAuthorization: catalogSyncPolicyStatus(c.env),
      keyConfigured: Boolean(c.env.TRACKING_PERU_API_KEY),
      cacheApproved:
        c.env.LOGISTICS_CATALOG_CACHE_APPROVED === 'true' &&
        Boolean(c.env.LOGISTICS_LICENSE_REFERENCE),
      counts: counts.results,
      runs: runs.results,
    });
  });
  app.post('/api/admin/logistics/sync', async (c) => {
    const actor = await superadmin(c);
    const data = await body(
      c,
      z.object({ carrier: z.enum(logisticsCarriers), confirm: z.literal(true) }).strict(),
    );
    try {
      const run = await startCatalogSync(c.env, data.carrier, actor.user.id);
      await audit(c, 'catalog.sync_requested', run.id, { carrier: data.carrier });
      return c.json({ runId: run.id, status: run.status }, 202);
    } catch (error) {
      if (error instanceof LogisticsError)
        fail(
          503,
          'Completa la clave y la autorización de uso del catálogo antes de sincronizar.',
          error.code,
        );
      throw error;
    }
  });
  app.post('/api/admin/logistics/sync/:id/advance', async (c) => {
    await superadmin(c);
    try {
      const run = await advanceCatalogSync(c.env, c.req.param('id'));
      return c.json({
        runId: run.id,
        status: run.status,
        page: run.next_page,
        totalPages: run.total_pages,
        received: run.received,
        total: run.expected_total,
        uniqueCount: run.unique_count,
        errorCode: run.error_code,
        nextAttemptAt: run.next_attempt_at,
      });
    } catch (error) {
      if (error instanceof LogisticsError)
        fail(
          error.code === 'SYNC_NOT_FOUND' ? 404 : 503,
          'La sincronización requiere revisar su configuración.',
          error.code,
        );
      throw error;
    }
  });
}
