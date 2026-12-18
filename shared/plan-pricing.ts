// Public, pure price presentation helpers. No account, role or subscription state.
export const PRO_COMMERCIAL_PRICE = { price: 45, annualPriceCents: 45000 } as const;
export type BillingCycle = 'monthly' | 'annual';
export const billingCycleLabels: Record<BillingCycle, string> = {
  monthly: 'Mensual',
  annual: 'Anual',
};
export function priceForCycle(
  plan: { price: number; annualPriceCents?: number | null },
  cycle: BillingCycle,
): number {
  const value = cycle === 'annual' ? plan.annualPriceCents : Math.round(plan.price * 100);
  if (value == null || !Number.isSafeInteger(value) || value < 0 || value > 120000000)
    throw new RangeError('Precio no disponible.');
  return value;
}
export function annualSavingCents(plan: {
  price: number;
  annualPriceCents?: number | null;
}): number {
  return Math.max(0, Math.round(plan.price * 100) * 12 - priceForCycle(plan, 'annual'));
}
