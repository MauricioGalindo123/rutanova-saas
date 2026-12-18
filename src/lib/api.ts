import type { ReminderSettings } from '../../shared/operations';
import type {
  FulfillmentSettings,
  AgencyPickupStatus,
  DeliveryHours,
} from '../../shared/fulfillment';
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public issues: { path: (string | number)[]; message: string }[] = [],
    public code?: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const r = await fetch(path, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...options.headers,
    },
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new ApiError(
      b.error?.message || b.error || b.message || 'No pudimos completar la solicitud.',
      r.status,
      Array.isArray(b.issues) ? b.issues : [],
      typeof b.code === 'string' ? b.code : undefined,
    );
  return b as T;
}
export const json = (body: unknown) => JSON.stringify(body);
export interface Tenant {
  id: string;
  name: string;
  slug: string;
  phone: string;
  ruc?: string;
  senderAddress?: string;
  legalName?: string;
  logoUrl?: string;
  publicEmail?: string;
  showPublicAddress?: boolean;
  reminders?: ReminderSettings;
  retentionDays: number;
  enabledCarriers: string[];
  fulfillment: FulfillmentSettings;
}
export interface Session {
  user: { id: string; name: string; email: string; role?: string };
  tenant: Tenant;
  membership: { role: 'admin' | 'collaborator'; permissions: string[] };
  subscription: {
    plan: 'gratis' | 'pro' | 'empresa';
    name: string;
    features: string[];
    maxUsers: number;
    active: boolean;
    monthlyLimit: number | null;
    unlimitedShipments?: boolean;
    used: number;
    price: number;
  };
}
export interface Carrier {
  id: string;
  name: string;
  active: boolean;
}
export interface Agency {
  id: string;
  carrierId: string;
  name: string;
  department: string;
  province: string;
  district: string;
  address: string;
  active: boolean;
  isDemo: boolean;
  source: string;
  updatedAt: string;
  externalProvider?: string | null;
  externalId?: string | null;
  locality?: string;
  latitude?: number | null;
  longitude?: number | null;
  distanceKm?: number | null;
  services?: Record<string, boolean | null>;
  pickupStatus?: AgencyPickupStatus;
  syncedAt?: string | null;
  upstreamSyncedAt?: string | null;
  sourceUrl?: string | null;
  consultedAt?: string | null;
  reference?: string;
  verificationStatus?: string;
  operationalStatus?: string;
  selectionToken?: string;
}
export type Status = 'recibido' | 'preparacion' | 'empaquetado' | 'despachado' | 'cancelado';
export interface Shipment {
  id: string;
  reference: string;
  recipientName: string;
  phone: string;
  documentType?: string;
  documentNumber?: string;
  department: string;
  province: string;
  district: string;
  carrierId: string;
  carrierName: string;
  agencyId: string;
  agencyName: string;
  agencyAddress?: string | null;
  notes?: string;
  status: Status;
  createdAt: string;
  deliveryMethod?: 'agency' | 'delivery';
  scheduledDate?: string | null;
  deliveryZoneId?: string | null;
  deliveryAddress?: string | null;
  deliveryReference?: string | null;
  deliveryFeeCents?: number | null;
  deliveryPublicFeeCents?: number | null;
  deliveryPublicHours?: DeliveryHours;
}
export const statusLabels: Record<Status, string> = {
  recibido: 'Recibido',
  preparacion: 'En preparación',
  empaquetado: 'Empaquetado',
  despachado: 'Despachado',
  cancelado: 'Cancelado',
};
export const formatDate = (v: string, timeZone: string = 'America/Lima') =>
  new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(v));
export { formatScheduledDate } from '../../shared/calendar-date';
export interface WhatsAppSummary {
  enabled: boolean;
  url: string | null;
  message: string;
}
