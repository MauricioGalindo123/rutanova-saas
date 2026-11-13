import { z } from 'zod';

export const manualPlanRequestSchema = z
  .object({
    planId: z.enum(['pro', 'empresa']),
    months: z.number().int().min(1).max(12),
  })
  .strict();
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
const instant = z
  .string()
  .datetime({ offset: true })
  .transform((s) => new Date(s).toISOString());
export const manualReviewSchema = z.discriminatedUnion('decision', [
  z
    .object({
      decision: z.literal('approve'),
      startsAt: instant,
      endsAt: instant,
      note: z.string().trim().min(4).max(500),
      confirmedExternally: z.literal(true),
    })
    .strict(),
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
}
export interface ManualRequest {
  id: string;
  tenant_id: string;
  tenant_name?: string;
  plan_id: string;
  plan_name: string;
  amount_cents: number;
  months: number;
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
}
