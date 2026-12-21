export interface Env {
  DB: D1Database;
  FILES?: R2Bucket;
  ASSETS?: Fetcher;
  STAGING_FILES_MODE?: 'd1';
  STAGING_HTTP_GATE?: 'true';
  STAGING_HTTP_PASSWORD?: string;
  STAGING_EXCEL_CATALOG?: 'true' | 'false';
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  APP_ORIGIN?: string;
  // Internal, request-scoped marker for the former production hostname.
  CANONICAL_APP_ORIGIN?: string;
  ENVIRONMENT?: 'development' | 'production';
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  RETENTION_MODE?: 'dry-run' | 'delete';
  LEGAL_OPERATOR_NAME?: string;
  LEGAL_OPERATOR_RUC?: string;
  LEGAL_OPERATOR_ADDRESS?: string;
  LEGAL_CONTACT_EMAIL?: string;
  LEGAL_CONTACT_URL?: string;
  TRACKING_PERU_API_KEY?: string;
  OLVA_ENABLED?: 'true' | 'false';
  TRACKING_PROVIDER_ENABLED?: 'true' | 'false';
  TRACKING_MANUAL_ENABLED?: 'true' | 'false';
  TRACKING_AUTOMATIC_ENABLED?: 'true' | 'false';
  TRACKING_SUBSCRIPTION_DELETE_APPROVED?: 'true' | 'false';
  TRACKING_WEBHOOKS_ENABLED?: 'true' | 'false';
  TRACKING_PUBLIC_ENABLED?: 'true' | 'false';
  TRACKING_WEBHOOK_SECRET?: string;
  TRACKING_WEBHOOK_BOOTSTRAP_SHA256?: string;
  TRACKING_WEBHOOK_BOOTSTRAP_EXPIRES_AT?: string;
  TRACKING_WEBHOOK_TOLERANCE_SECONDS?: string;
  TRACKING_LIVE_AUTHORIZATION?: string;
  TRACKING_HISTORY_RETENTION_DAYS?: string;
  TRACKING_CATALOG_SYNC_ENABLED?: 'true' | 'false';
  TRACKING_CATALOG_WEEKLY_ENABLED?: 'true' | 'false';
  TRACKING_DIRECT_MODE?: 'off' | 'synthetic' | 'live';
  TRACKING_UNCONFIRMED_PICKUP_ENABLED?: 'true' | 'false';
  TRACKING_DIRECT_AUTHORIZATION?: string;
  TRACKING_SYNC_AUTHORIZATION?: string;
  CSV_CATALOG_LICENSES?: string;
  LOGISTICS_CATALOG_CACHE_APPROVED?: string;
  CUSTOMER_MEMORY_ENABLED?: 'true' | 'false';
  LOGISTICS_LICENSE_REFERENCE?: string;
  RUTANOVA_COMMERCIAL_WHATSAPP?: string;
  STAGING_RESTRICTED?: 'true' | 'false';
  STAGING_ALLOWED_EMAIL?: string;
  REMINDERS_JOB_ENABLED?: 'true' | 'false';
  EMAIL_FROM?: string;
  EMAIL_API_URL?: string;
  EMAIL_API_TOKEN?: string;
  EMAIL_PROVIDER?: 'resend' | 'brevo';
  PRODUCTION_RELEASE_MODE?: 'locked' | 'verification' | 'beta' | 'commercial';
  PRODUCTION_PUBLIC_REGISTRATION?: 'false' | 'true';
  PRODUCTION_BETA_EMAILS?: string;
  PRODUCTION_LEGAL_APPROVED?: string;
  PRODUCTION_LEGAL_VERSION?: string;
  PRODUCTION_LEGAL_EFFECTIVE_AT?: string;
  PRODUCTION_EMAIL_APPROVED?: string;
  PRODUCTION_LOGO_STORAGE?: 'd1';
  PRODUCTION_PILOT_DAYS?: string;
  PRODUCTION_HISTORICAL_CATALOG?: string;
  PRODUCTION_SUPPORT_EMAIL?: string;
  PAID_SUBSCRIPTIONS_ENABLED?: string;
}

export type Role = 'admin' | 'collaborator';
export type Permission =
  'shipments:read' | 'shipments:write' | 'labels:print' | 'exports:read' | 'statistics:read';
export interface Principal {
  user: { id: string; name: string; email: string; role: string };
  tenant: TenantRow;
  membership: { role: Role; permissions: Permission[] };
  subscription: {
    plan: string;
    name: string;
    maxUsers: number;
    features: string[];
    monthlyLimit: number | null;
    unlimitedShipments: boolean;
    used: number;
    price: number;
    active: number;
  };
}
export interface TenantRow {
  id: string;
  name: string;
  slug: string;
  phone: string;
  ruc: string | null;
  sender_address: string;
  legal_name: string;
  logo_key: string | null;
  retention_days: number;
  retention_enabled?: number;
  retention_approved_at?: string | null;
  enabled_carriers: string;
  fulfillment_settings: string;
  public_email?: string;
  public_address_enabled?: number;
  reminder_settings?: string;
  active: number;
  created_at: string;
}
export type AppEnvironment = {
  Bindings: Env;
  Variables: { principal: Principal; requestId: string };
};
