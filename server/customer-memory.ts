import type { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import { csvPublicVisibility } from './csv-catalog.ts';
import { trackingPickupStatus, trackingPickupVisibility } from './catalog.ts';
import { isCarrierEnabled } from './carrier-policy.ts';
import { agencyCarrierIds, isAgencyCarrier, type AgencyCarrierId } from '../shared/carriers';
import { authorize, body, fail, hash, id, rateLimit, tenantFulfillment } from './lib';
import { purgeExpiredCustomerMemory } from './customer-memory-retention';
import { validBuyerWhatsApp } from '../shared/shipment-input';
import { enabledDeliveryZones } from '../shared/fulfillment';
import { consentVersion } from './privacy';
import type { AppContext } from './lib';
import type { AppEnvironment, Env, TenantRow } from './types';
import type { CustomerMemoryAgency, CustomerMemorySuggestion } from '../shared/customer-memory';

type MemoryEnvironment = Pick<Env, 'ENVIRONMENT' | 'BETTER_AUTH_SECRET'> & {
  CUSTOMER_MEMORY_ENABLED?: string;
};
export const customerMemoryEnabled = (env: MemoryEnvironment) =>
  env.CUSTOMER_MEMORY_ENABLED === 'true';
const lifetime = 30 * 86400;
const cookieName = '__Secure-rutanova-customer';
const localCookieName = 'rutanova-customer-local';
const path = (slug: string) => '/api/public/' + encodeURIComponent(slug);
const cookieFor = (c: AppContext) =>
  new URL(c.req.url).protocol === 'https:' ? cookieName : localCookieName;
const tokenFor = (c: AppContext) => {
  const value = getCookie(c, cookieFor(c));
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
};
const normalizePhone = (phone: string) => phone.replace(/\D/g, '').replace(/^51(?=9\d{8}$)/, '');
async function phoneHash(env: MemoryEnvironment, tenantId: string, phone: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.BETTER_AUTH_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return Array.from(
    new Uint8Array(
      await crypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode(tenantId + '\0' + normalizePhone(phone)),
      ),
    ),
  )
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
interface StoredPreferences {
  version: 1;
  lastMethod?: AgencyCarrierId | 'delivery';
  common: CustomerMemorySuggestion['common'];
  delivery?: NonNullable<CustomerMemorySuggestion['delivery']>;
  agencies: Partial<Record<AgencyCarrierId, string>>;
}
interface MemoryRow {
  id: string;
  preferences_json: string;
}
function preferences(row: MemoryRow): StoredPreferences | null {
  try {
    const value = JSON.parse(row.preferences_json);
    return value?.version === 1 &&
      typeof value.common?.recipientName === 'string' &&
      typeof value.common?.phone === 'string' &&
      value.agencies &&
      typeof value.agencies === 'object'
      ? value
      : null;
  } catch {
    return null;
  }
}
function sameOrigin(c: AppContext) {
  c.header('Cache-Control', 'private, no-store');
  c.header('Vary', 'Cookie');
  if (c.req.header('Origin') !== new URL(c.req.url).origin)
    fail(403, 'La solicitud no está autorizada.', 'MEMORY_ORIGIN_REQUIRED');
}
async function tenantFor(c: AppContext) {
  if (!customerMemoryEnabled(c.env)) fail(404, 'Esta opción no está disponible.');
  const tenant = await c.env.DB.prepare('SELECT * FROM tenants WHERE slug=? AND active=1')
    .bind(c.req.param('slug'))
    .first<TenantRow>();
  if (!tenant) fail(404, 'El formulario no está disponible.');
  return tenant;
}
const deviceMatch = '(device_hash=? OR (device_hash IS NULL AND token_hash=?))';
async function storedFor(c: AppContext, tenant: TenantRow, device: string, phone: string) {
  return c.env.DB.prepare(
    'SELECT id,preferences_json FROM customer_device_preferences WHERE tenant_id=? AND phone_hash=? AND expires_at>? AND ' +
      deviceMatch +
      ' ORDER BY updated_at DESC LIMIT 1',
  )
    .bind(tenant.id, phone, new Date().toISOString(), device, device)
    .first<MemoryRow>();
}
async function availableAgency(
  c: AppContext,
  tenant: TenantRow,
  carrier: AgencyCarrierId,
  agencyId: string,
) {
  if (!isCarrierEnabled(c.env, carrier) || !JSON.parse(tenant.enabled_carriers).includes(carrier))
    return null;
  const visibility = csvPublicVisibility(c.env, tenant.id);
  const query = `SELECT a.id,a.carrier_id AS carrierId,a.name,a.department,a.province,a.district,a.address,COALESCE(a.locality,'') AS locality,a.active,a.is_demo AS isDemo,a.source,a.updated_at AS updatedAt,a.catalog_verification AS verificationStatus,a.operational_status AS operationalStatus,${trackingPickupStatus} FROM agencies a JOIN carriers c ON c.id=a.carrier_id WHERE a.id=? AND a.carrier_id=? AND a.active=1 AND c.active=1 AND ${visibility.sql} AND ${trackingPickupVisibility(c.env)} AND (a.external_provider IS NULL OR a.external_provider<>'tracking-peru-direct')${c.env.ENVIRONMENT === 'production' ? ' AND a.is_demo=0' : ''}`;
  const row = await c.env.DB.prepare(query)
    .bind(agencyId, carrier, ...visibility.values)
    .first<CustomerMemoryAgency>();
  return row ? { ...row, active: Boolean(row.active), isDemo: Boolean(row.isDemo) } : null;
}
async function safeSuggestion(
  c: AppContext,
  tenant: TenantRow,
  stored: StoredPreferences,
): Promise<CustomerMemorySuggestion> {
  const settings = tenantFulfillment(tenant);
  const delivery = stored.delivery;
  const zone =
    delivery &&
    settings.delivery.enabled &&
    enabledDeliveryZones(settings.delivery.zones).find(
      (zone) =>
        zone.id === delivery.deliveryZoneId &&
        zone.department === delivery.department &&
        zone.province === delivery.province &&
        zone.district === delivery.district,
    );
  const agencies: CustomerMemorySuggestion['agencies'] = {};
  await Promise.all(
    agencyCarrierIds.map(async (carrier) => {
      const agencyId = stored.agencies[carrier];
      const agency = agencyId ? await availableAgency(c, tenant, carrier, agencyId) : null;
      if (agency) agencies[carrier] = agency;
    }),
  );
  return {
    common: { recipientName: stored.common.recipientName, phone: stored.common.phone },
    ...(stored.lastMethod === 'delivery' && zone
      ? { lastMethod: 'delivery' as const }
      : stored.lastMethod && isAgencyCarrier(stored.lastMethod) && agencies[stored.lastMethod]
        ? { lastMethod: stored.lastMethod }
        : {}),
    delivery:
      zone && delivery
        ? {
            department: delivery.department,
            province: delivery.province,
            district: delivery.district,
            deliveryZoneId: delivery.deliveryZoneId,
            deliveryAddress: delivery.deliveryAddress,
            deliveryReference: delivery.deliveryReference,
          }
        : null,
    agencies,
  };
}
export function registerCustomerMemory(app: Hono<AppEnvironment>) {
  app.post('/api/tenant/customer-memory/purge', async (c) => {
    const current = await authorize(c, undefined, true);
    await rateLimit(c, 'customer-memory-purge:' + current.tenant.id, 6, 3600);
    const input = await body(
      c,
      z.object({ dryRun: z.boolean(), confirm: z.literal(true).optional() }).strict(),
    );
    if (!input.dryRun && !input.confirm)
      fail(422, 'Revisa y confirma la eliminación de preferencias vencidas.');
    return c.json(
      await purgeExpiredCustomerMemory(c.env.DB, {
        tenantId: current.tenant.id,
        dryRun: input.dryRun,
      }),
    );
  });
  app.post('/api/public/:slug/customer-memory', async (c) => {
    sameOrigin(c);
    await rateLimit(c, 'customer-memory-read:' + c.req.param('slug'), 12, 60);
    const tenant = await tenantFor(c);
    const input = await body(
      c,
      z.object({ phone: z.string().max(25).refine(validBuyerWhatsApp) }).strict(),
    );
    const token = tokenFor(c);
    const row =
        token &&
        (await storedFor(
          c,
          tenant,
          await hash(token),
          await phoneHash(c.env, tenant.id, input.phone),
        )),
      saved = row && preferences(row);
    // Unknown number, missing/expired permission and another device are indistinguishable.
    return c.json(
      saved
        ? { available: true, profile: await safeSuggestion(c, tenant, saved) }
        : { available: false },
    );
  });
  app.delete('/api/public/:slug/customer-memory', async (c) => {
    sameOrigin(c);
    await rateLimit(c, 'customer-memory-forget:' + c.req.param('slug'), 6, 60);
    const tenant = await tenantFor(c),
      token = tokenFor(c);
    if (token) {
      const tokenHash = await hash(token);
      await c.env.DB.batch([
        c.env.DB.prepare(
          'DELETE FROM customer_device_preferences WHERE tenant_id=? AND ' + deviceMatch,
        ).bind(tenant.id, tokenHash, tokenHash),
        c.env.DB.prepare(
          "INSERT INTO audit_events(id,tenant_id,actor_id,action,metadata) SELECT ?,?,NULL,'customer_memory.forgotten',json_object('deviceCapability',1,'profiles',changes()) WHERE changes()>0",
        ).bind(id(), tenant.id),
      ]);
    }
    deleteCookie(c, cookieFor(c), {
      path: path(tenant.slug),
      secure: new URL(c.req.url).protocol === 'https:',
      sameSite: 'Strict',
      httpOnly: true,
    });
    return c.json({ forgotten: true });
  });
}
// Called only after a NEW, protected shipment was successfully persisted.
// The buyer's phone alone never grants this permission, and retries never issue it.
export async function rememberCustomerAfterShipment(
  c: AppContext,
  tenant: TenantRow,
  shipmentId: string,
  optedIn: boolean,
) {
  if (!customerMemoryEnabled(c.env)) return false;
  let token = tokenFor(c);
  if (!optedIn && !token) return false;
  const saved = await c.env.DB.prepare(
    'SELECT recipient_name,phone,delivery_method,department,province,district,delivery_zone_id,delivery_address,delivery_reference,carrier_id,agency_id FROM shipments WHERE tenant_id=? AND id=?',
  )
    .bind(tenant.id, shipmentId)
    .first<{
      recipient_name: string;
      phone: string;
      delivery_method: string;
      department: string;
      province: string;
      district: string;
      delivery_zone_id: string;
      delivery_address: string;
      delivery_reference: string | null;
      carrier_id: string | null;
      agency_id: string | null;
    }>();
  if (!saved) return false;
  const buyerHash = await phoneHash(c.env, tenant.id, saved.phone);
  let deviceHash = token ? await hash(token) : null;
  const row = deviceHash && (await storedFor(c, tenant, deviceHash, buyerHash));
  // Only this device's existing authorization can renew without a new explicit opt-in.
  if (!optedIn && (!row || !preferences(row))) return false;
  const value: StoredPreferences = {
    version: 1,
    ...(saved.delivery_method === 'delivery'
      ? { lastMethod: 'delivery' as const }
      : saved.carrier_id && isAgencyCarrier(saved.carrier_id)
        ? { lastMethod: saved.carrier_id }
        : {}),
    common: { recipientName: saved.recipient_name, phone: normalizePhone(saved.phone) },
    agencies: {},
  };
  if (saved.delivery_method === 'delivery')
    value.delivery = {
      department: saved.department,
      province: saved.province,
      district: saved.district,
      deliveryZoneId: saved.delivery_zone_id,
      deliveryAddress: saved.delivery_address,
      deliveryReference: saved.delivery_reference || '',
    };
  else if (
    saved.carrier_id &&
    isAgencyCarrier(saved.carrier_id) &&
    saved.agency_id &&
    (await availableAgency(c, tenant, saved.carrier_id, saved.agency_id))
  )
    value.agencies[saved.carrier_id] = saved.agency_id;
  const now = new Date().toISOString(),
    expiresAt = new Date(Date.now() + lifetime * 1000).toISOString();
  const auditStatement = (resource: string) =>
    c.env.DB.prepare(
      'INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,NULL,\'customer_memory.remembered\',?,\'{"deviceCapability":true,"identityDocumentsStored":false}\' WHERE changes()=1',
    ).bind(id(), tenant.id, resource);
  if (row) {
    let methodPath: string | undefined, methodValue: unknown;
    if (saved.delivery_method === 'delivery') {
      methodPath = '$.delivery';
      methodValue = value.delivery;
    } else if (
      saved.carrier_id &&
      isAgencyCarrier(saved.carrier_id) &&
      value.agencies[saved.carrier_id]
    ) {
      methodPath = '$.agencies.' + saved.carrier_id;
      methodValue = value.agencies[saved.carrier_id];
    }
    const update = c.env.DB.prepare(
      "UPDATE customer_device_preferences SET preferences_json=json_set(preferences_json,'$.common',json(?),'$.lastMethod',?" +
        (methodPath ? ",'" + methodPath + "',json(?)" : '') +
        '),expires_at=?,updated_at=? WHERE tenant_id=? AND id=? AND expires_at>? RETURNING id',
    ).bind(
      JSON.stringify(value.common),
      value.lastMethod || null,
      ...(methodPath ? [JSON.stringify(methodValue)] : []),
      expiresAt,
      now,
      tenant.id,
      row.id,
      now,
    );
    const result = await c.env.DB.batch([update, auditStatement(row.id)]);
    // A simultaneous 'forget' wins. Never recreate a revoked profile from a stale read.
    if (result[0].results.length !== 1) return false;
  } else {
    const currentDevice =
      deviceHash &&
      (await c.env.DB.prepare(
        'SELECT 1 FROM customer_device_preferences WHERE tenant_id=? AND expires_at>? AND ' +
          deviceMatch +
          ' LIMIT 1',
      )
        .bind(tenant.id, now, deviceHash, deviceHash)
        .first());
    if (!currentDevice) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      deviceHash = await hash(token);
    }
    const profileHash = await hash(deviceHash + ':' + buyerHash);
    const result = await c.env.DB.batch([
      c.env.DB.prepare(
        'INSERT INTO customer_device_preferences(id,tenant_id,token_hash,phone_hash,preferences_json,consent_version,consented_at,expires_at,updated_at,device_hash) ' +
          'SELECT ?,?,?,?,?,?,?,?,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM customer_device_preferences WHERE tenant_id=? AND expires_at>? AND ' +
          deviceMatch +
          ')) ' +
          'ON CONFLICT(tenant_id,token_hash) DO UPDATE SET preferences_json=excluded.preferences_json,consent_version=excluded.consent_version,consented_at=excluded.consented_at,expires_at=excluded.expires_at,updated_at=excluded.updated_at ' +
          'WHERE customer_device_preferences.expires_at<=? RETURNING id',
      ).bind(
        id(),
        tenant.id,
        profileHash,
        buyerHash,
        JSON.stringify(value),
        consentVersion(c.env),
        now,
        expiresAt,
        now,
        deviceHash,
        Number(Boolean(currentDevice)),
        tenant.id,
        now,
        deviceHash,
        deviceHash,
        now,
      ),
      c.env.DB.prepare(
        'INSERT INTO audit_events(id,tenant_id,actor_id,action,resource_id,metadata) SELECT ?,?,NULL,\'customer_memory.remembered\',id,\'{"deviceCapability":true,"identityDocumentsStored":false}\' FROM customer_device_preferences WHERE tenant_id=? AND token_hash=? AND changes()=1',
      ).bind(id(), tenant.id, tenant.id, profileHash),
    ]);
    if (result[0].results.length !== 1) return false;
  }
  setCookie(c, cookieFor(c), token!, {
    path: path(tenant.slug),
    maxAge: lifetime,
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
  });
  c.header('Cache-Control', 'private, no-store');
  return true;
}
