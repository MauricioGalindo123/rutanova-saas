/** Stable carrier IDs used by existing agency orders and device preferences. */
export const agencyCarrierIds = ['shalom', 'marvisur', 'olva'] as const;
export type AgencyCarrierId = (typeof agencyCarrierIds)[number];
export const isAgencyCarrier = (value: string): value is AgencyCarrierId =>
  agencyCarrierIds.includes(value as AgencyCarrierId);

export function carrierDisplayName(id: string, fallback = id): string {
  return id === 'shalom'
    ? 'Shalom'
    : id === 'marvisur'
      ? 'Marvisur'
      : id === 'olva'
        ? 'Olva Courier'
        : fallback;
}
