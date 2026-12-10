import { deliveryHoursSchema, type DeliveryHours } from './fulfillment.ts';

/** UI normalization only. The existing backend phone and document contracts remain unchanged. */
export function nationalWhatsAppInput(value: string): string {
  const compact = value.trim();
  const digits = compact.replace(/\D/g, '');
  if (/^\+51/.test(compact)) return digits.slice(2, 22);
  if (/^0051/.test(compact)) return digits.slice(4, 24);
  if (digits.length === 11 && digits.startsWith('51')) return digits.slice(2);
  return digits.slice(0, 20);
}
export function displayPublicWhatsApp(value: string | null | undefined): string {
  if (!value) return '';
  const national = nationalWhatsAppInput(value);
  return national.length === 9 ? '+51 ' + national : value;
}
export interface PublicShipmentReceipt {
  reference: string;
  recipientName?: string;
  phone?: string;
  scheduledDate?: string | null;
  deliveryMethod?: 'agency' | 'delivery';
  carrierName?: string;
  agencyName?: string;
  agencyAddress?: string | null;
  department?: string;
  province?: string;
  district?: string;
  deliveryAddress?: string | null;
  deliveryReference?: string | null;
  deliveryPublicFeeCents?: number;
  deliveryPublicHours?: DeliveryHours;
}
/** Pick only receipt fields. Never carry documents, internal prices or provider/session tokens. */
export function publicShipmentReceipt(value: unknown): PublicShipmentReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('No pudimos comprobar la confirmación. Reintenta sin cambiar tus datos.');
  const raw = value as Record<string, unknown>;
  if (typeof raw.reference !== 'string' || !raw.reference.trim() || raw.reference.length > 120)
    throw Error('No pudimos comprobar la confirmación. Reintenta sin cambiar tus datos.');
  const receipt: PublicShipmentReceipt = { reference: raw.reference };
  for (const field of [
    'recipientName',
    'phone',
    'scheduledDate',
    'carrierName',
    'agencyName',
    'agencyAddress',
    'department',
    'province',
    'district',
    'deliveryAddress',
    'deliveryReference',
  ] as const)
    if (typeof raw[field] === 'string') receipt[field] = raw[field] as string;
  if (raw.deliveryMethod === 'agency' || raw.deliveryMethod === 'delivery')
    receipt.deliveryMethod = raw.deliveryMethod;
  const fee = raw.deliveryPublicFeeCents;
  if (
    receipt.deliveryMethod === 'delivery' &&
    typeof fee === 'number' &&
    Number.isInteger(fee) &&
    fee >= 0 &&
    fee <= 10000000
  )
    receipt.deliveryPublicFeeCents = fee;
  if (receipt.deliveryMethod === 'delivery') {
    const hours = deliveryHoursSchema.safeParse(raw.deliveryPublicHours);
    if (hours.success) receipt.deliveryPublicHours = hours.data;
  }
  return receipt;
}
