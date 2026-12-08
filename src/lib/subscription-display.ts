import { priceForCycle, type BillingCycle } from '../../shared/plan-pricing.ts';

export const subscriptionPlanName = (planId: string, name?: string) =>
  planId === 'empresa'
    ? 'Pro (condiciones históricas)'
    : name || (planId === 'gratis' ? 'Gratis' : planId === 'pro' ? 'Pro' : planId);

export const subscriptionStatusLabels: Record<string, string> = {
  free: 'Gratis',
  active: 'Vigente',
  suspended: 'Suspendido',
  expired: 'Vencido',
  scheduled: 'Programado',
  historical: 'Condiciones históricas',
  trial: 'Prueba gratuita',
};

export function subscriptionWhatsAppUrl(
  platformContact: string | null | undefined,
  business: string,
  plan: { price: number; annualPriceCents?: number | null },
  cycle: BillingCycle,
  renewal: boolean,
) {
  if (!platformContact || (cycle === 'annual' && plan.annualPriceCents == null)) return null;
  let url: URL;
  try {
    url = new URL(platformContact);
  } catch {
    return null;
  }
  if (url.origin !== 'https://wa.me' || !/^\/[1-9]\d{7,14}$/.test(url.pathname)) return null;
  const businessName = business.trim().replace(/\s+/g, ' ');
  const amount = priceForCycle(plan, cycle) / 100;
  const message = [
    'Hola, quisiera solicitar una suscripción de RutaNova.',
    '',
    'Empresa: ' + businessName,
    'Plan: Pro',
    'Modalidad: ' + (cycle === 'annual' ? 'Anual' : 'Mensual'),
    'Importe: S/' + amount,
    'Solicitud: ' + (renewal ? 'Renovación' : 'Activación'),
    '',
    'Quisiera coordinar el pago y la activación de mi suscripción.',
  ].join('\n');
  url.search = new URLSearchParams({ text: message }).toString();
  url.hash = '';
  return url.href;
}
