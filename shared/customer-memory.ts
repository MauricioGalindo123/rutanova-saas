import type { AgencyCarrierId } from './carriers';
import type { AgencyPickupStatus } from './fulfillment';

export interface CustomerMemoryDelivery {
  department: string;
  province: string;
  district: string;
  deliveryZoneId: string;
  deliveryAddress: string;
  deliveryReference: string;
}
export interface CustomerMemoryAgency {
  id: string;
  carrierId: string;
  name: string;
  department: string;
  province: string;
  district: string;
  address: string;
  locality: string;
  active: boolean;
  isDemo: boolean;
  source: string;
  updatedAt: string;
  verificationStatus?: string;
  operationalStatus?: string;
  pickupStatus?: AgencyPickupStatus;
}
export interface CustomerMemorySuggestion {
  common: { recipientName: string; phone: string };
  lastMethod?: AgencyCarrierId | 'delivery';
  delivery: CustomerMemoryDelivery | null;
  agencies: Partial<Record<AgencyCarrierId, CustomerMemoryAgency>>;
}
