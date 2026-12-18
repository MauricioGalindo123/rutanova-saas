import {
  directMode,
  directPolicy,
  directCarriers,
  directAgencyPage,
  resolveDirectSelection,
  selectedAgencyStatements,
  DirectLogisticsError,
} from './direct-logistics.ts';
import { logisticsCarriers } from './logistics.ts';
import { csvPublicVisibility } from './csv-catalog.ts';
import { isCarrierEnabled } from './carrier-policy.ts';
import { stagingWorkbookAvailable } from './staging-workbook.ts';
import { agencyPage, trackingPickupVisibility } from './catalog';
import { submissionProtection, verifySubmission, protectPublicQuota } from './public-protection';
import { consentVersion } from './privacy';
import { legalPacket, validatePublicLegalSelection } from './legal-documents';
import {
  customerMemoryEnabled,
  registerCustomerMemory,
  rememberCustomerAfterShipment,
} from './customer-memory';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  availability,
  buildShipmentSummary,
  buildWhatsAppUrl,
  calendarDateSchema,
  deliveryFee,
  deliveryPresentation,
  deliveryHoursSchema,
  deliveryZoneEnabled,
  publicDeliveryZones,
  publicDeliveryFee,
} from '../shared/fulfillment';
import {
  recipientDocumentError,
  validBuyerWhatsApp,
  validRecipientName,
} from '../shared/shipment-input';
import type { SummaryShipment } from '../shared/fulfillment';
import {
  audit,
  authorize,
  body,
  catalog,
  fail,
  hash,
  id,
  phoneSchema,
  rateLimit,
  shipmentConfirmationSelect,
  tenantFulfillment,
} from './lib';
import type { AppContext } from './lib';
import type { AppEnvironment, TenantRow } from './types';

export const shipmentFields = z.object({
  recipientName: z
    .string()
    .trim()
    .min(3)
    .max(140)
    .refine(validRecipientName, 'Completa el nombre del destinatario.'),
  phone: phoneSchema,
  documentType: z.enum(['', 'DNI', 'CE', 'PASAPORTE', 'RUC']).optional(),
  documentNumber: z
    .string()
    .trim()
    .max(20)
    .regex(/^[a-zA-Z0-9-]*$/)
    .optional(),
  department: z.string().trim().max(100),
  province: z.string().trim().max(100),
  district: z.string().trim().max(100),
  carrierId: z.string().min(1).max(80).optional(),
  agencyId: z.string().min(1).max(100).optional(),
  deliveryMethod: z.enum(['agency', 'delivery']).default('agency'),
  scheduledDate: calendarDateSchema,
  deliveryZoneId: z.string().min(1).max(100).optional(),
  deliveryAddress: z.string().trim().min(5).max(300).optional(),
  deliveryReference: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export function validDocument(
  data: {
    documentType?: string | null;
    documentNumber?: string | null;
    carrierId?: string | null;
    deliveryMethod?: string | null;
  },
  requireRecipient = false,
) {
  if (requireRecipient && data.deliveryMethod !== 'delivery') {
    const error = recipientDocumentError(
      data.carrierId || '',
      data.documentType,
      data.documentNumber,
    );
    if (error) fail(422, error, 'RECIPIENT_DOCUMENT_INVALID');
  }
  if (Boolean(data.documentType) !== Boolean(data.documentNumber))
    fail(422, 'Completa el tipo y número de documento.');
  if (data.documentType === 'DNI' && !/^\d{8}$/.test(data.documentNumber || ''))
    fail(422, 'El DNI debe tener 8 dígitos.');
  if (data.documentType === 'RUC' && !/^\d{11}$/.test(data.documentNumber || ''))
    fail(422, 'El RUC debe tener 11 dígitos.');
}
export async function validateAgency(
  c: AppContext,
  tenant: TenantRow,
  data: {
    carrierId?: string | null;
    agencyId?: string | null;
    department: string;
    province: string;
    district: string;
  },
) {
  if (!data.carrierId || !data.agencyId) fail(422, 'Selecciona transportista y agencia.');
  if (
    !isCarrierEnabled(c.env, data.carrierId) ||
    !(JSON.parse(tenant.enabled_carriers) as string[]).includes(data.carrierId)
  )
    fail(422, 'Transportista no habilitado.');
  const csvVisible = csvPublicVisibility(c.env, tenant.id);
  const agency = await c.env.DB.prepare(
    'SELECT a.department,a.province,a.district,a.external_provider AS provider,a.is_demo AS isDemo,a.license_reference AS licenseReference FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=? AND a.carrier_id=? AND a.active=1 AND c.active=1 AND (?=0 OR a.is_demo=0) AND ' +
      csvVisible.sql +
      ' AND ' +
      trackingPickupVisibility(c.env),
  )
    .bind(
      data.agencyId,
      data.carrierId,
      Number(c.env.ENVIRONMENT === 'production'),
      ...csvVisible.values,
    )
    .first<{
      department: string;
      province: string;
      district: string;
      provider: string | null;
      isDemo: number;
      licenseReference: string | null;
    }>();
  if (agency?.provider === 'tracking-peru-direct') {
    const mode = directMode(c.env);
    if (!mode || Boolean(agency.isDemo) !== (mode === 'synthetic'))
      fail(422, 'La agencia directa requiere una selección autorizada.');
    const permission = directPolicy(c.env).retentionReference;
    if (!permission || agency.licenseReference !== permission)
      fail(422, 'La agencia directa requiere una selección autorizada.');
  }
  if (
    !agency ||
    agency.department !== data.department ||
    agency.province !== data.province ||
    agency.district !== data.district
  )
    fail(422, 'La agencia no corresponde al transportista o ubicación seleccionados.');
}
export async function validateFulfillment(
  c: AppContext,
  tenant: TenantRow,
  data: {
    deliveryMethod?: string;
    scheduledDate: string;
    carrierId?: string | null;
    agencyId?: string | null;
    department: string;
    province: string;
    district: string;
    deliveryZoneId?: string | null;
    deliveryAddress?: string | null;
    deliveryReference?: string | null;
  },
  validateDirectDestination?: () => Promise<void>,
) {
  const settings = tenantFulfillment(tenant);
  const delivery = data.deliveryMethod === 'delivery';
  const available = availability(
    delivery ? settings.delivery.schedule : settings.dispatchSchedule,
    data.scheduledDate,
  );
  if (!available.available) fail(422, available.reason, 'DATE_UNAVAILABLE');
  if (delivery) {
    if (!settings.delivery.enabled) fail(422, 'El negocio no tiene habilitado delivery.');
    if (data.carrierId || data.agencyId)
      fail(422, 'Delivery no utiliza transportista ni agencia.');
    const zone = settings.delivery.zones.find(
      (zone) => zone.id === data.deliveryZoneId && deliveryZoneEnabled(zone),
    );
    if (
      !zone ||
      zone.department !== data.department ||
      zone.province !== data.province ||
      zone.district !== data.district
    )
      fail(422, 'La dirección está fuera de la cobertura de delivery.');
    if (!data.deliveryAddress || data.deliveryAddress.trim().length < 5)
      fail(422, 'Completa la dirección de entrega.');
    return {
      internal: deliveryFee(settings.delivery, zone),
      published: publicDeliveryFee(settings.delivery, zone),
    };
  }
  if (data.deliveryZoneId || data.deliveryAddress || data.deliveryReference)
    fail(422, 'La entrega por agencia no utiliza campos de delivery.');
  if (validateDirectDestination) await validateDirectDestination();
  else await validateAgency(c, tenant, data);
  return { internal: null, published: null };
}
export function whatsappFor(tenant: TenantRow, shipment: SummaryShipment) {
  const settings = tenantFulfillment(tenant).whatsapp;
  const message = buildShipmentSummary(tenant.name, shipment);
  return {
    enabled: settings.enabled,
    url: settings.enabled ? buildWhatsAppUrl(settings.countryCode, settings.number, message) : null,
    message,
  };
}
interface SavedShipment extends SummaryShipment {
  id: string;
  request_hash?: string;
  deliveryPublicHoursJson?: string | null;
  documentNumber?: string | null;
  documentType?: string | null;
  [key: string]: unknown;
}
export function savedDeliveryHours(shipment: Pick<SavedShipment, 'deliveryMethod' | 'deliveryPublicHoursJson'>) {
  if (shipment.deliveryMethod !== 'delivery' || !shipment.deliveryPublicHoursJson)
    return undefined;
  try {
    const hours = deliveryHoursSchema.safeParse(JSON.parse(shipment.deliveryPublicHoursJson));
    return hours.success ? hours.data : undefined;
  } catch {
    return undefined;
  }
}
async function confirmation(c: AppContext, tenant: TenantRow, shipmentId: string) {
  const saved = await c.env.DB.prepare(`${shipmentConfirmationSelect} WHERE s.tenant_id=? AND s.id=?`)
    .bind(tenant.id, shipmentId)
    .first<SavedShipment>();
  if (!saved) fail(404, 'Registro no encontrado.');
  // Only this response carries confirmation data. There is no unauthenticated lookup by ID.
  const {
    documentNumber: _number,
    documentType: _type,
    deliveryFeeCents: _internalFee,
    deliveryPublicHoursJson: _storedHours,
    ...safe
  } = saved;
  const hours = savedDeliveryHours(saved);
  return {
    shipment: { ...safe, ...(hours ? { deliveryPublicHours: hours } : {}) },
    whatsapp: whatsappFor(tenant, { ...saved, deliveryPublicHours: hours }),
  };
}
export function registerFulfillment(app: Hono<AppEnvironment>) {
  registerCustomerMemory(app);
  app.get('/api/public/:slug', async (c) => {
    await rateLimit(c, 'public-catalog', 180, 60);
    const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE slug=? AND active=1')
      .bind(c.req.param('slug'))
      .first<TenantRow>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    const fulfillment = tenantFulfillment(tenant);
    if (directMode(c.env)) c.header('Cache-Control', 'private, no-store');
    // Customers need availability ranges, not the business's internal exception labels.
    fulfillment.dispatchSchedule.vacations = fulfillment.dispatchSchedule.vacations.map(
      ({ from, to }) => ({ from, to }),
    );
    fulfillment.delivery.schedule.vacations = fulfillment.delivery.schedule.vacations.map(
      ({ from, to }) => ({ from, to }),
    );
    const legal = c.env.PRODUCTION_RELEASE_MODE ? await legalPacket(c.env) : null;
    return c.json({
      customerMemoryEnabled: customerMemoryEnabled(c.env),
      ...(legal ? { legalNotice: { version: legal.version, digest: legal.digest } } : {}),
      tenant: {
        name: tenant.name,
        slug: tenant.slug,
        phone: tenant.phone,
        publicContact: {
          email: tenant.public_email || null,
          address: tenant.public_address_enabled ? tenant.sender_address : null,
          whatsapp: fulfillment.whatsapp.enabled
            ? { countryCode: fulfillment.whatsapp.countryCode, number: fulfillment.whatsapp.number }
            : null,
        },
        logoUrl: tenant.logo_key ? `/api/logos/${tenant.id}` : null,
        fulfillment: {
          ...fulfillment,
          delivery: {
            enabled: fulfillment.delivery.enabled,
            schedule: fulfillment.delivery.schedule,
            zones: publicDeliveryZones(fulfillment.delivery.zones, fulfillment.delivery),
            presentation: deliveryPresentation(fulfillment.delivery),
          },
        },
      },
      submissionProtection: await submissionProtection(c, tenant.id),
      serverNow: new Date().toISOString(),
      catalogTestOnly: stagingWorkbookAvailable(c.env),
      ...(directMode(c.env)
        ? {
            logisticsMode: 'direct-' + directMode(c.env),
            carriers: [
              ...(await directCarriers(c.env, JSON.parse(tenant.enabled_carriers))),
              ...(
                await catalog(
                  c.env,
                  JSON.parse(tenant.enabled_carriers).filter(
                    (id: string) => !logisticsCarriers.includes(id as 'shalom'),
                  ),
                  false,
                  tenant.id,
                )
              ).carriers,
            ],
            agencies: [],
          }
        : await catalog(c.env, JSON.parse(tenant.enabled_carriers), false, tenant.id)),
    });
  });
  app.get('/api/public/:slug/challenge', async (c) => {
    await rateLimit(c, 'public-challenge', 30, 60);
    const tenant = await c.env.DB.prepare('SELECT id FROM tenants WHERE slug=? AND active=1')
      .bind(c.req.param('slug'))
      .first<{ id: string }>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    return c.json(await submissionProtection(c, tenant.id));
  });
  app.get('/api/public/:slug/agencies', async (c) => {
    await rateLimit(c, 'public-catalog', 180, 60);
    const tenant = await c.env.DB.prepare(
      'SELECT id,enabled_carriers FROM tenants WHERE slug=? AND active=1',
    )
      .bind(c.req.param('slug'))
      .first<{ id: string; enabled_carriers: string }>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    if (directMode(c.env)) c.header('Cache-Control', 'private, no-store');
    if (directMode(c.env) && logisticsCarriers.includes(c.req.query('carrierId') as 'shalom'))
      return c.json(
        await directAgencyPage(
          c.env,
          tenant.id,
          c.req.header('cf-connecting-ip') || 'local',
          JSON.parse(tenant.enabled_carriers),
          Object.fromEntries(
            ['carrierId', 'page', 'pageSize', 'department', 'province', 'district', 'q'].map(
              (k) => [k, c.req.query(k)],
            ),
          ),
        ),
      );
    return c.json(
      await agencyPage(c, JSON.parse(tenant.enabled_carriers), false, true, undefined, tenant.id),
    );
  });
  app.post('/api/public/:slug/agencies/nearby', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    await rateLimit(c, 'public-catalog-nearby', 60, 60);
    if (directMode(c.env))
      fail(
        422,
        'La cercanía está disponible para el catálogo local autorizado.',
        'DIRECT_GEO_DISABLED',
      );
    const origin = await body(
      c,
      z
        .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
        .strict(),
    );
    const tenant = await c.env.DB.prepare(
      'SELECT id,enabled_carriers FROM tenants WHERE slug=? AND active=1',
    )
      .bind(c.req.param('slug'))
      .first<{ id: string; enabled_carriers: string }>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    return c.json(
      await agencyPage(c, JSON.parse(tenant.enabled_carriers), false, true, origin, tenant.id),
    );
  });
  app.post('/api/public/:slug/shipments', async (c) => {
    const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE slug=? AND active=1')
      .bind(c.req.param('slug'))
      .first<TenantRow>();
    if (!tenant) fail(404, 'El formulario no está disponible.');
    const data = await body(
      c,
      shipmentFields
        .extend({
          privacyAccepted: z.literal(true),
          privacyLegalVersion: z.string().max(100).optional(),
          privacyLegalDigest: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
          website: z.literal('').optional(),
          formToken: z.string().max(2000),
          turnstileToken: z.string().max(2048).optional(),
          agencySelectionToken: z.string().max(4096).optional(),
          rememberCustomer: z.boolean().optional(),
          deliveryQuotedFeeCents: z.number().int().min(0).max(10000000).nullable().optional(),
        })
        .strict(),
    );
    if (!validBuyerWhatsApp(data.phone))
      fail(
        422,
        'Escribe un WhatsApp peruano de 9 dígitos que empiece en 9.',
        'BUYER_PHONE_INVALID',
      );
    if (data.deliveryMethod === 'delivery') {
      // Delivery does not need identity documents. Never persist stale fields from another method.
      delete data.documentType;
      delete data.documentNumber;
    }
    validDocument(data, true);
    const key = c.req.header('Idempotency-Key');
    if (!key || !/^[A-Za-z0-9_-]{16,100}$/.test(key))
      fail(422, 'Se requiere una clave de reintento válida.', 'IDEMPOTENCY_REQUIRED');
    const { formToken, turnstileToken, agencySelectionToken, rememberCustomer, ...shipmentData } =
      data;
    if (data.deliveryMethod === 'delivery' && agencySelectionToken)
      fail(422, 'Delivery no utiliza agencia directa.');
    const requestHash = await hash(JSON.stringify(shipmentData));
    const existing = await c.env.DB.prepare(
      'SELECT id,request_hash FROM shipments WHERE tenant_id=? AND idempotency_key=?',
    )
      .bind(tenant.id, key)
      .first<{ id: string; request_hash: string }>();
    if (existing) {
      if (existing.request_hash !== requestHash)
        fail(409, 'La clave de reintento ya corresponde a otros datos.', 'IDEMPOTENCY_CONFLICT');
      return c.json(await confirmation(c, tenant, existing.id));
    }
    await validatePublicLegalSelection(c.env, data);
    const nonce = await verifySubmission(c, tenant.id, formToken, turnstileToken);
    await protectPublicQuota(c, tenant.id);
    let directSelection: Awaited<ReturnType<typeof resolveDirectSelection>> | undefined;
    const fee = await validateFulfillment(
      c,
      tenant,
      data,
      directMode(c.env) &&
        data.deliveryMethod === 'agency' &&
        logisticsCarriers.includes(data.carrierId as 'shalom')
        ? async () => {
            directSelection = await resolveDirectSelection(
              c.env,
              tenant.id,
              c.req.header('cf-connecting-ip') || 'local',
              JSON.parse(tenant.enabled_carriers),
              data,
            );
          }
        : undefined,
    );
    if (
      data.deliveryMethod === 'delivery' &&
      (fee.published !== null || data.deliveryQuotedFeeCents !== undefined) &&
      data.deliveryQuotedFeeCents !== fee.published
    )
      fail(
        409,
        'El precio de delivery cambió. Revisa el importe actualizado y vuelve a enviar.',
        'DELIVERY_QUOTE_CHANGED',
      );
    const hours = data.deliveryMethod === 'delivery'
      ? deliveryPresentation(tenantFulfillment(tenant).delivery).hours
      : undefined;
    const shipmentId = id();
    const reference = `RN-${id().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
    // Concurrent retries skip INSERT entirely, therefore also skip quota increment.
    const values = [
      shipmentId,
      tenant.id,
      reference,
      data.recipientName,
      data.phone,
      data.documentType || null,
      data.documentNumber || null,
      data.department,
      data.province,
      data.district,
      data.carrierId || null,
      data.agencyId || null,
      data.deliveryMethod === 'delivery' ? data.notes || '' : '',
      consentVersion(c.env),
      key,
      requestHash,
      data.deliveryMethod,
      data.scheduledDate,
      data.deliveryZoneId || null,
      data.deliveryAddress || null,
      data.deliveryReference || null,
      fee.internal,
      fee.published,
      hours ? JSON.stringify(hours) : null,
      nonce,
    ];
    const shipmentStatement = c.env.DB.prepare(
      `INSERT INTO shipments(id,tenant_id,reference,recipient_name,phone,document_type,document_number,department,province,district,carrier_id,agency_id,notes,privacy_version,idempotency_key,request_hash,delivery_method,scheduled_date,delivery_zone_id,delivery_address,delivery_reference,delivery_fee_cents,delivery_public_fee_cents,delivery_public_hours,submission_nonce)
      SELECT ${values.map(() => '?').join(',')} WHERE NOT EXISTS(SELECT 1 FROM shipments WHERE tenant_id=? AND idempotency_key=?)`,
    ).bind(...values, tenant.id, key);
    if (directSelection)
      await c.env.DB.batch([
        ...(await selectedAgencyStatements(c.env, directSelection)),
        shipmentStatement,
      ]);
    else await shipmentStatement.run();
    const saved = await c.env.DB.prepare(
      'SELECT id,request_hash FROM shipments WHERE tenant_id=? AND idempotency_key=?',
    )
      .bind(tenant.id, key)
      .first<{ id: string; request_hash: string }>();
    if (!saved || saved.request_hash !== requestHash)
      fail(409, 'La clave de reintento ya corresponde a otros datos.', 'IDEMPOTENCY_CONFLICT');
    let customerRemembered = false;
    if (saved.id === shipmentId) {
      try {
        customerRemembered = await rememberCustomerAfterShipment(
          c,
          tenant,
          saved.id,
          rememberCustomer === true,
        );
      } catch {
        // Optional preferences must never turn an already saved order into a failed retry.
        customerRemembered = false;
      }
    }
    return c.json(
      {
        ...(await confirmation(c, tenant, saved.id)),
        ...(rememberCustomer || customerRemembered ? { customerRemembered } : {}),
      },
      saved.id === shipmentId ? 201 : 200,
    );
  });
  app.get('/api/shipments/:id/whatsapp', async (c) => {
    const current = await authorize(c, 'shipments:read');
    const shipment = await c.env.DB.prepare(`${shipmentConfirmationSelect} WHERE s.tenant_id=? AND s.id=?`)
      .bind(current.tenant.id, c.req.param('id'))
      .first<SavedShipment>();
    if (!shipment) fail(404, 'Registro no encontrado.');
    await audit(c, 'shipment.whatsapp_summary', shipment.id);
    return c.json(whatsappFor(current.tenant, { ...shipment, deliveryPublicHours: savedDeliveryHours(shipment) }));
  });
}
