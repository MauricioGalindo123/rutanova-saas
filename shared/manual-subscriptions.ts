import { z } from 'zod';

export const manualPlanRequestSchema = z.union([
  z
    .object({ planId: z.enum(['pro', 'empresa']), billingCycle: z.enum(['monthly', 'annual']) })
    .strict(),
  // Preserve retries and integrations for requests created with the previous contract.
  z
    .object({ planId: z.enum(['pro', 'empresa']), months: z.number().int().min(1).max(12) })
    .strict(),
]);
export const manualPaymentSchema = z
  .object({
    method: z.enum(['yape', 'plin', 'transferencia']),
    reference: z
      .string()
      .trim()
      .min(4)
      .max(80)
      .regex(/^[\p{L}\p{N} ._/-]+$/u, 'Referencia inválida.'),
    amountCents: z.number().int().min(1).max(120000000),
  })
  .strict();
export const manualVerifiedPaymentSchema = manualPaymentSchema.extend({
  billingCycle: z.enum(['monthly', 'annual']),
  note: z.string().trim().min(4).max(500),
  confirmedExternally: z.literal(true),
});
const instant = z
  .string()
  .datetime({ offset: true })
  .transform((s) => new Date(s).toISOString());
export const manualReviewSchema = z.discriminatedUnion('decision', [
  z
    .object({
      decision: z.literal('approve'),
      startsAt: instant.optional(),
      endsAt: instant.optional(),
      note: z.string().trim().min(4).max(500),
      confirmedExternally: z.literal(true),
    })
    .strict()
    .refine(
      (value) => Boolean(value.startsAt) === Boolean(value.endsAt),
      'Indica inicio y fin juntos.',
    ),
  z.object({ decision: z.literal('reject'), note: z.string().trim().min(4).max(500) }).strict(),
]);
export const manualSuspensionSchema = z
  .object({ note: z.string().trim().min(4).max(500) })
  .strict();
export const manualStatusLabels: Record<string, string> = {
  requested: 'Solicitud recibida',
  payment_reported: 'Pago en revisión',
  approved: 'Aprobado',
  rejected: 'Rechazado',
  active: 'Vigente',
  suspended: 'Suspendido',
};
export function subscriptionNotice(
  period: { status: string; starts_at: string; ends_at: string } | null,
  instant: number = Date.now(),
) {
  if (!period) return null;
  if (period.status === 'suspended')
    return {
      kind: 'suspended',
      message: 'Tu plan está suspendido. Contacta a RutaNova para revisar el motivo.',
    };
  if (Date.parse(period.starts_at) > instant)
    return { kind: 'scheduled', message: 'El próximo período todavía no ha comenzado.' };
  const remaining = Date.parse(period.ends_at) - instant;
  if (remaining <= 0)
    return {
      kind: 'expired',
      message: 'Tu plan venció. Solicita una renovación; tus registros se conservan.',
    };
  if (remaining <= 7 * 86400000)
    return {
      kind: 'expiring',
      message: 'Tu plan vence en los próximos 7 días. Puedes solicitar su renovación.',
    };
  return null;
}
export interface ManualPlan {
  id: string;
  name: string;
  price: number;
  annualPriceCents: number | null;
}
export interface ManualRequest {
  id: string;
  tenant_id: string;
  tenant_name?: string;
  plan_id: string;
  plan_name: string;
  amount_cents: number;
  months: number;
  billing_cycle?: 'legacy' | 'monthly' | 'annual';
  duration_months?: number | null;
  status: string;
  payment_method: string | null;
  payment_reference: string | null;
  reported_amount_cents: number | null;
  review_note: string | null;
  created_at: string;
}
export interface ManualPeriod {
  id: string;
  tenant_id: string;
  plan_id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  suspension_note: string | null;
}
export interface ManualBillingOverview {
  plans: ManualPlan[];
  requests: ManualRequest[];
  periods: ManualPeriod[];
  current: ManualPeriod | null;
  notice: ReturnType<typeof subscriptionNotice>;
  subscription?: ManualSubscriptionState;
}
export interface ManualSubscriptionState {
  status: 'free' | 'active' | 'suspended' | 'expired' | 'scheduled' | 'historical' | 'trial';
  startsAt: string | null;
  endsAt: string | null;
  daysRemaining: number | null;
}
