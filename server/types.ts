export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  APP_ORIGIN?: string;
  ENVIRONMENT?: 'development' | 'production';
  EMAIL_FROM?: string;
  EMAIL_API_URL?: string;
  EMAIL_API_TOKEN?: string;
}

export type Role = 'admin' | 'collaborator';
export type Permission =
  'shipments:read' | 'shipments:write' | 'labels:print' | 'exports:read' | 'statistics:read';
export interface Principal {
  user: { id: string; name: string; email: string; role: string };
  tenant: TenantRow;
  membership: { role: Role; permissions: Permission[] };
  subscription: { plan: string; monthlyLimit: number; used: number; price: number; active: number };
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
  enabled_carriers: string;
  fulfillment_settings: string;
  active: number;
  created_at: string;
}
export type AppEnvironment = {
  Bindings: Env;
  Variables: { principal: Principal; requestId: string };
};
