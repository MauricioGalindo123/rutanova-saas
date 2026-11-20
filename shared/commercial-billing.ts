export {
  billingCycleLabels,
  priceForCycle,
  annualSavingCents,
  type BillingCycle,
} from './plan-pricing.ts';
export function addCalendarMonths(instant: string, months: number): string {
  // Subscription dates follow Peru's civil calendar (UTC-05), including instants
  // between 00:00 and 04:59 UTC that still belong to the previous day in Lima.
  const peruOffset = 5 * 3600000;
  const date = new Date(Date.parse(instant) - peruOffset);
  if (!Number.isFinite(date.getTime()) || !Number.isInteger(months) || months < 1 || months > 12)
    throw new RangeError('Vigencia inválida.');
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return new Date(date.getTime() + peruOffset).toISOString();
}
export function requestDuration(request: {
  months: number;
  billing_cycle?: string;
  duration_months?: number | null;
}): number {
  return request.billing_cycle === 'annual'
    ? 12
    : request.billing_cycle === 'monthly'
      ? 1
      : request.months;
}
export function requestCycleLabel(request: { months: number; billing_cycle?: string }): string {
  return request.billing_cycle === 'annual'
    ? 'Anual · 12 meses'
    : request.billing_cycle === 'monthly'
      ? 'Mensual · 1 mes'
      : `${request.months} mes(es) · condiciones anteriores`;
}
