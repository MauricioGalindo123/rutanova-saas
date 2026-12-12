/** Shipment transport tracking is separate from RutaNova's internal fulfillment status. */
export const trackingStatuses = [
  'registered',
  'at_origin',
  'in_transit',
  'at_destination',
  'out_for_delivery',
  'available_for_pickup',
  'delivered',
  'delayed',
  'returning',
  'returned',
  'exception',
  'unknown',
] as const;
export type TrackingStatus = (typeof trackingStatuses)[number];
export const trackingLabels: Record<TrackingStatus, string> = {
  registered: 'Registrado por el transportista',
  at_origin: 'En origen',
  in_transit: 'En tránsito',
  at_destination: 'En destino',
  out_for_delivery: 'En reparto',
  available_for_pickup: 'Disponible para recoger',
  delivered: 'Entregado',
  delayed: 'Demorado',
  returning: 'En devolución',
  returned: 'Devuelto',
  exception: 'Incidencia',
  unknown: 'Sin información confirmada',
};
export const trackingCarriers = ['shalom', 'marvisur', 'olva'] as const;
export type TrackingCarrier = (typeof trackingCarriers)[number];
export const trackingLimits = {
  monthlyRequests: 4000,
  requestsPerMinute: 30,
  globalActive: 40,
  shalomActive: 40,
  tenantProActive: 5,
  tenantProShalomActive: 3,
  tenantMonthlyActivations: 20,
} as const;
export type TrackingLimits = { [K in keyof typeof trackingLimits]: number };
export interface TrackingHistoryItem {
  status: TrackingStatus;
  label: string;
  occurredAt: string;
  source: 'manual' | 'provider';
}
export interface TrackingHistoryPage {
  items: TrackingHistoryItem[];
  nextCursor: number | null;
}
export interface TrackingPublicDTO {
  automaticUpdatesAvailable: boolean;
  shipmentReference: string;
  business: { name: string; logoUrl: string | null; contactUrl: string | null };
  officialTrackingUrl: string | null;
  carrierId: TrackingCarrier | null;
  internalOnly?: boolean;
  status: TrackingStatus;
  label: string;
  terminal: boolean;
  delivered: boolean;
  updatedAt: string;
  history: TrackingHistoryPage;
}
export interface TrackingPrivateDTO {
  id: string;
  shipmentId: string;
  carrierId: TrackingCarrier;
  trackingNumber: string;
  status: TrackingStatus;
  label: string;
  terminal: boolean;
  delivered: boolean;
  updatedAt: string;
  hasPublicLink: boolean;
  requiresCode: boolean;
  automatic: { state: string; reservedSlot: boolean; reconciliationPending: boolean } | null;
}
export interface TrackingConfig {
  manualEnabled: boolean;
  automaticEnabled: boolean;
  publicEnabled: boolean;
  providerEnabled: boolean;
  webhooksEnabled: boolean;
  liveReady: boolean;
  blockers: string[];
  limits: TrackingLimits;
  carriers: {
    id: TrackingCarrier;
    name: string;
    requiresCode: boolean;
    enabled: boolean;
    certified: boolean;
    officialTrackingUrl: string;
  }[];
}
