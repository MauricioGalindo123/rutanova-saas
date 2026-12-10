import { sql } from 'drizzle-orm';
import {
  integer,
  real,
  sqliteTable,
  text,
  index,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/sqlite-core';

// Auth dates use millisecond timestamps, as expected by Better Auth's Drizzle adapter.
export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  role: text('role').notNull().default('user'),
});
export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_user_idx').on(table.userId)],
);
export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('account_user_idx').on(table.userId),
    uniqueIndex('account_provider_idx').on(table.providerId, table.accountId),
  ],
);
export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

// Application constraints and atomic quota triggers live in the versioned D1 migrations.
export const tenants = sqliteTable('tenants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  phone: text('phone').notNull(),
  ruc: text('ruc'),
  senderAddress: text('sender_address').notNull().default(''),
  legalName: text('legal_name').notNull().default(''),
  logoKey: text('logo_key'),
  publicEmail: text('public_email').notNull().default(''),
  publicAddressEnabled: integer('public_address_enabled').notNull().default(0),
  reminderSettings: text('reminder_settings').notNull().default('{}'),
  retentionDays: integer('retention_days').notNull().default(365),
  retentionEnabled: integer('retention_enabled').notNull().default(0),
  retentionApprovedAt: text('retention_approved_at'),
  enabledCarriers: text('enabled_carriers').notNull(),
  fulfillmentSettings: text('fulfillment_settings').notNull().default('{}'),
  active: integer('active').notNull().default(1),
  termsVersion: text('terms_version').notNull().default('2026-10-28-draft'),
  termsAcceptedAt: text('terms_accepted_at').notNull(),
  createdAt: text('created_at').notNull(),
});
export const memberships = sqliteTable('memberships', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id')
    .notNull()
    .references(() => tenants.id),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  permissions: text('permissions').notNull().default('[]'),
  active: integer('active').notNull().default(1),
});
export const plans = sqliteTable('plans', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  monthlyLimit: integer('monthly_limit').notNull(),
  unlimitedShipments: integer('unlimited_shipments').notNull().default(0),
  commerciallyAvailable: integer('commercially_available').notNull().default(1),
  price: integer('price').notNull(),
  annualPriceCents: integer('annual_price_cents'),
  maxUsers: integer('max_users').notNull(),
  features: text('features').notNull(),
});
export const subscriptions = sqliteTable('subscriptions', {
  tenantId: text('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  planId: text('plan_id')
    .notNull()
    .references(() => plans.id),
  active: integer('active').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
});
export const carriers = sqliteTable('carriers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  active: integer('active').notNull().default(1),
});
export const locations = sqliteTable('locations', {
  id: text('id').primaryKey(),
  department: text('department').notNull(),
  province: text('province').notNull(),
  district: text('district').notNull(),
});
export const agencies = sqliteTable('agencies', {
  id: text('id').primaryKey(),
  carrierId: text('carrier_id')
    .notNull()
    .references(() => carriers.id),
  name: text('name').notNull(),
  locationId: text('location_id')
    .notNull()
    .references(() => locations.id),
  department: text('department').notNull(),
  province: text('province').notNull(),
  district: text('district').notNull(),
  address: text('address').notNull(),
  active: integer('active').notNull().default(1),
  isDemo: integer('is_demo').notNull().default(0),
  source: text('source').notNull(),
  externalProvider: text('external_provider'),
  externalId: text('external_id'),
  locality: text('locality').notNull().default(''),
  latitude: real('latitude'),
  longitude: real('longitude'),
  services: text('services').notNull().default('{}'),
  sourceUrl: text('source_url'),
  consultedAt: text('consulted_at'),
  reference: text('agency_reference').notNull().default(''),
  verificationStatus: text('catalog_verification').notNull().default('legacy'),
  operationalStatus: text('operational_status').notNull().default('desconocido'),
  licenseReference: text('license_reference'),
  identifierOrigin: text('identifier_origin'),
  serviceType: text('service_type'),
  csvNotes: text('csv_notes').notNull().default(''),
  sourceMetadata: text('source_metadata').notNull().default('{}'),
  sourcePublished: integer('source_published'),
  destinationSuggested: integer('destination_suggested'),
  requiresReview: integer('requires_review'),
  upstreamSyncedAt: text('upstream_synced_at'),
  syncedAt: text('synced_at'),
  updatedAt: text('updated_at').notNull(),
});
export const shipments = sqliteTable(
  'shipments',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    reference: text('reference').notNull().unique(),
    recipientName: text('recipient_name').notNull(),
    phone: text('phone').notNull(),
    documentType: text('document_type'),
    documentNumber: text('document_number'),
    department: text('department').notNull(),
    province: text('province').notNull(),
    district: text('district').notNull(),
    carrierId: text('carrier_id').references(() => carriers.id),
    agencyId: text('agency_id').references(() => agencies.id),
    deliveryMethod: text('delivery_method').notNull().default('agency'),
    scheduledDate: text('scheduled_date'),
    carrierNameSnapshot: text('carrier_name_snapshot'),
    agencyNameSnapshot: text('agency_name_snapshot'),
    agencyAddressSnapshot: text('agency_address_snapshot'),
    submissionNonce: text('submission_nonce'),
    quotaMonth: text('quota_month'),
    spamMarkedAt: text('spam_marked_at'),
    deliveryZoneId: text('delivery_zone_id'),
    deliveryAddress: text('delivery_address'),
    deliveryReference: text('delivery_reference'),
    deliveryFeeCents: integer('delivery_fee_cents'),
    deliveryPublicFeeCents: integer('delivery_public_fee_cents'),
    deliveryPublicHoursJson: text('delivery_public_hours'),
    notes: text('notes').notNull().default(''),
    reminderRevision: integer('reminder_revision').notNull().default(0),
    status: text('status').notNull().default('recibido'),
    privacyVersion: text('privacy_version').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('shipments_tenant_created_idx').on(table.tenantId, table.createdAt),
    uniqueIndex('shipments_idempotency_idx').on(table.tenantId, table.idempotencyKey),
  ],
);
export const monthlyUsage = sqliteTable(
  'monthly_usage',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    month: text('month').notNull(),
    used: integer('used').notNull().default(0),
  },
  (table) => [uniqueIndex('monthly_usage_idx').on(table.tenantId, table.month)],
);
export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id'),
  actorId: text('actor_id'),
  action: text('action').notNull(),
  resourceId: text('resource_id'),
  metadata: text('metadata').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
});
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull(),
  expiresAt: integer('expires_at').notNull(),
});
export const devMail = sqliteTable('dev_mail', {
  id: text('id').primaryKey(),
  recipient: text('recipient').notNull(),
  url: text('url').notNull(),
  createdAt: text('created_at').notNull(),
});

export const quotaAdjustments = sqliteTable('quota_adjustments', {
  shipmentId: text('shipment_id').primaryKey(),
  tenantId: text('tenant_id')
    .notNull()
    .references(() => tenants.id),
  actorId: text('actor_id')
    .notNull()
    .references(() => user.id),
  month: text('month').notNull(),
  reason: text('reason').notNull(),
  createdAt: text('created_at').notNull(),
});
export const maintenanceRuns = sqliteTable('maintenance_runs', {
  runKey: text('run_key').primaryKey(),
  runId: text('run_id').notNull(),
  mode: text('mode').notNull(),
  status: text('status').notNull(),
  attempts: integer('attempts').notNull().default(1),
  leaseExpiresAt: text('lease_expires_at').notNull(),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  scanned: integer('scanned').notNull().default(0),
  deleted: integer('deleted').notNull().default(0),
  errorCode: text('error_code'),
});
export const privacyRequests = sqliteTable('privacy_requests', {
  id: text('id').primaryKey(),
  reference: text('reference').notNull().unique(),
  tenantId: text('tenant_id')
    .notNull()
    .references(() => tenants.id),
  type: text('type').notNull(),
  email: text('email').notNull(),
  name: text('name').notNull().default(''),
  shipmentReference: text('shipment_reference').notNull().default(''),
  details: text('details').notNull(),
  consentVersion: text('consent_version').notNull(),
  acceptedAt: text('accepted_at').notNull(),
  status: text('status').notNull().default('pending_verification'),
  identityVerifiedAt: text('identity_verified_at'),
  reviewedBy: text('reviewed_by').references(() => user.id),
  reviewNotes: text('review_notes').notNull().default(''),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const catalogSyncRuns = sqliteTable('catalog_sync_runs', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  carrierId: text('carrier_id')
    .notNull()
    .references(() => carriers.id),
  status: text('status').notNull(),
  nextPage: integer('next_page').notNull().default(1),
  totalPages: integer('total_pages'),
  expectedTotal: integer('expected_total'),
  received: integer('received').notNull().default(0),
  uniqueCount: integer('unique_count').notNull().default(0),
  attempts: integer('attempts').notNull().default(0),
  errorCode: text('error_code'),
  leaseId: text('lease_id'),
  leaseUntil: text('lease_until'),
  nextAttemptAt: text('next_attempt_at'),
  sourceVersion: text('source_version'),
  startedAt: text('started_at').notNull(),
  completedAt: text('completed_at'),
  actorId: text('actor_id').references(() => user.id),
  licenseReference: text('license_reference').notNull(),
});
export const catalogSyncItems = sqliteTable(
  'catalog_sync_items',
  {
    runId: text('run_id')
      .notNull()
      .references(() => catalogSyncRuns.id, { onDelete: 'cascade' }),
    externalId: text('external_id').notNull(),
    payload: text('payload').notNull(),
  },
  (table) => [uniqueIndex('catalog_sync_items_unique').on(table.runId, table.externalId)],
);
export const catalogProviderGate = sqliteTable('catalog_provider_gate', {
  provider: text('provider').primaryKey(),
  nextRequestAt: text('next_request_at').notNull(),
});

// Additive operational tables introduced by migration 0011.
export const reminderRefresh = sqliteTable(
  'reminder_refresh',
  {
    shipmentId: text('shipment_id')
      .primaryKey()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    revision: integer('revision').notNull(),
    requestedAt: text('requested_at').notNull(),
  },
  (table) => [index('reminder_refresh_order_idx').on(table.requestedAt, table.shipmentId)],
);
export const reminderSchedule = sqliteTable(
  'reminder_schedule',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    shipmentId: text('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    notifyAt: text('notify_at').notNull(),
    targetAt: text('target_at').notNull(),
    revision: integer('revision').notNull(),
    active: integer('active').notNull().default(1),
  },
  (table) => [
    index('reminder_due_idx').on(table.active, table.notifyAt, table.id),
    index('reminder_shipment_active_idx').on(table.shipmentId, table.active),
    index('reminder_active_target_idx')
      .on(table.targetAt)
      .where(sql`${table.active}=1`),
  ],
);
export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    shipmentId: text('shipment_id')
      .notNull()
      .references(() => shipments.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    targetAt: text('target_at').notNull(),
    createdAt: text('created_at').notNull(),
    resolvedAt: text('resolved_at'),
  },
  (table) => [
    index('notification_tenant_idx').on(table.tenantId, table.resolvedAt, table.createdAt),
    index('notification_target_idx')
      .on(table.targetAt)
      .where(sql`${table.resolvedAt} IS NULL`),
  ],
);
export const notificationReads = sqliteTable(
  'notification_reads',
  {
    notificationId: text('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    readAt: text('read_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.notificationId, table.userId] })],
);
export const reminderJobGate = sqliteTable('reminder_job_gate', {
  id: integer('id').primaryKey(),
  leaseToken: text('lease_token'),
  leaseUntil: integer('lease_until').notNull().default(0),
});
