import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CreditCard } from 'lucide-react';
import { useAuth } from './context';
import { Field, Notice, PageTitle, Spinner, useLoad } from './components';
import { api, json, formatDate } from './lib/api';
import { manualStatusLabels } from '../shared/manual-subscriptions';
import type { ManualBillingOverview, ManualRequest } from '../shared/manual-subscriptions';
import ProductionPilotNotice, { type ProductionBillingState } from './ProductionPilotNotice';
import BillingCyclePicker from './BillingCyclePicker';
import { planFeatures, type CommercialPlan } from './lib/plans';
import {
  subscriptionPlanName,
  subscriptionStatusLabels,
  subscriptionWhatsAppUrl,
} from './lib/subscription-display';
import {
  annualSavingCents,
  priceForCycle,
  requestCycleLabel,
  type BillingCycle,
} from '../shared/commercial-billing';

const money = (cents: number) =>
  new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(cents / 100);
export default function ManualSubscriptionsPage() {
  const { session } = useAuth();
  const allowed = session?.membership.role === 'admin';
  const billing = useLoad<ManualBillingOverview & { production?: ProductionBillingState }>(
    allowed ? '/api/billing' : null,
  );
  const plans = useLoad<{ plans: CommercialPlan[] }>('/api/plans');
  const contact = useLoad<{ whatsappUrl: string | null }>(allowed ? '/api/platform/contact' : null);
  const [params] = useSearchParams();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [preferredCycle, setBillingCycle] = useState<BillingCycle>(
    params.get('cycle') === 'annual' ? 'annual' : 'monthly',
  );
  const current = session!.subscription;
  const visiblePlan = current.plan === 'empresa' ? 'pro' : current.plan;
  const selected =
    billing.data?.plans.find((plan) => plan.id === 'pro') ??
    plans.data?.plans.find((plan) => plan.id === 'pro');
  const billingCycle =
    preferredCycle === 'annual' && selected?.annualPriceCents == null ? 'monthly' : preferredCycle;
  const pending = billing.data?.requests.find((r) =>
    ['requested', 'payment_reported'].includes(r.status),
  );
  async function send(path: string, data: unknown) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(path, { method: 'POST', body: json(data) });
      billing.reload();
      setMessage('Solicitud guardada. RutaNova verificará el pago antes de activar el plan.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (billing.data?.production?.beta) {
    return (
      <>
        <PageTitle
          title="Mi plan"
          description="Consulta la vigencia y los recursos de tu piloto gratuito."
        />
        {billing.error && <Notice kind="error">{billing.error}</Notice>}
        <section className="panel">
          <div className="panel-form form-stack">
            <h2>Piloto gratuito</h2>
            <ProductionPilotNotice
              pilot={billing.data.production.pilot}
              supportEmail={billing.data.production.supportEmail}
            />
            {billing.data.production.pilot?.effective && (
              <p>
                Funciones de {session?.subscription.name} habilitadas durante el piloto, sin cobro.
              </p>
            )}
            <p>
              Registros del mes:{' '}
              <strong>
                {session?.subscription.used ?? 0}
                {session?.subscription.monthlyLimit === null
                  ? ' · pedidos ilimitados'
                  : ' de ' + (session?.subscription.monthlyLimit ?? 0)}
              </strong>
              . Hasta {session?.subscription.maxUsers ?? 1} usuarios según el acceso habilitado.
            </p>
            <p className="footnote">
              Los precios de los planes se mantienen para una etapa posterior. No necesitas
              contratar un plan de pago para utilizar este piloto.
            </p>
            <BillingCyclePicker
              value={billingCycle}
              onChange={setBillingCycle}
              annualAvailable={billing.data.plans.some(
                (p) => p.id !== 'gratis' && p.annualPriceCents != null,
              )}
            />
            {billing.data.plans.map((p) => (
              <p key={p.id}>
                {p.name}: {money(priceForCycle(p, billingCycle))} /{' '}
                {billingCycle === 'annual' ? 'año' : 'mes'}.
                {billingCycle === 'annual' && ` Ahorro anual: ${money(annualSavingCents(p))}.`}
              </p>
            ))}
          </div>
        </section>
      </>
    );
  }
  const subscription = billing.data?.subscription;
  const status =
    subscription?.status ??
    (current.plan === 'empresa'
      ? 'historical'
      : current.active
        ? current.plan === 'gratis'
          ? 'free'
          : 'active'
        : 'suspended');
  const renew = Boolean(
    billing.data?.periods.length || status === 'historical' || status === 'active',
  );
  const whatsapp =
    allowed && selected
      ? subscriptionWhatsAppUrl(
          contact.data?.whatsappUrl,
          session!.tenant.name,
          selected,
          billingCycle,
          renew,
        )
      : null;
  return (
    <>
      <PageTitle title="Mi plan" description="Consulta tu suscripción y el uso de tu negocio." />
      {(error || billing.error || plans.error) && (
        <Notice kind="error">{error || billing.error || plans.error}</Notice>
      )}
      {message && <Notice kind="success">{message}</Notice>}
      {(billing.loading || plans.loading) && <Spinner />}
      {billing.data?.notice && <Notice>{billing.data.notice.message}</Notice>}
      <section className="panel subscription-current">
        <div className="stat-icon orange">
          <CreditCard size={26} aria-hidden="true" />
        </div>
        <div>
          <span>PLAN ACTUAL</span>
          <h2>{subscriptionPlanName(current.plan, current.name)}</h2>
          {subscription?.startsAt && <p>Inicio: {formatDate(subscription.startsAt)}</p>}
          {subscription?.endsAt && <p>Vencimiento: {formatDate(subscription.endsAt)}</p>}
          {subscription?.daysRemaining != null && (
            <p>
              {subscription.daysRemaining === 1
                ? '1 día restante'
                : subscription.daysRemaining + ' días restantes'}
            </p>
          )}
          <p>
            {current.monthlyLimit === null
              ? `${current.used} pedidos registrados este mes · Pedidos ilimitados.`
              : `${current.used} de ${current.monthlyLimit} pedidos válidos usados este mes.`}
          </p>
          {current.monthlyLimit !== null && (
            <progress
              aria-label="Cupo mensual de pedidos"
              value={current.used}
              max={current.monthlyLimit}
            />
          )}
        </div>
        <span className="demo-tag">{subscriptionStatusLabels[status]}</span>
      </section>
      {selected && (
        <BillingCyclePicker
          value={billingCycle}
          annualAvailable={selected.annualPriceCents != null}
          onChange={setBillingCycle}
        />
      )}
      <div className="plans-grid app-plans">
        {plans.data?.plans
          .filter((plan) => ['gratis', 'pro'].includes(plan.id))
          .map((plan) => {
            const annual = billingCycle === 'annual' && plan.annualPriceCents != null;
            const cents = priceForCycle(plan, annual ? 'annual' : 'monthly');
            return (
              <article
                className={'plan ' + (plan.id === visiblePlan ? 'current-plan' : '')}
                key={plan.id}
              >
                <h3>{plan.name}</h3>
                <div className="plan-price">
                  <small>S/</small>
                  {cents / 100}
                  <span>{annual ? '/ año' : '/ mes'}</span>
                </div>
                {annual && plan.id === 'pro' && (
                  <p>
                    <strong>2 meses gratis</strong> · 12 meses de acceso con un solo pago. Ahorra{' '}
                    {money(annualSavingCents(plan))}.
                  </p>
                )}
                <ul>
                  {planFeatures(plan).map((feature) => (
                    <li key={feature}>
                      <Check size={16} aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
                {plan.id === visiblePlan && <strong className="plan-state">Tu plan actual</strong>}
                {plan.id === 'pro' && whatsapp && (
                  <a className="button" href={whatsapp} target="_blank" rel="noopener noreferrer">
                    Solicitar plan o renovación
                  </a>
                )}
              </article>
            );
          })}
      </div>
      {allowed && (
        <p>
          Solicita tu suscripción por WhatsApp. RutaNova la activa después de verificar el pago por
          Yape, Plin o transferencia.
        </p>
      )}
      {allowed && !contact.loading && !contact.data?.whatsappUrl && (
        <Notice>Por el momento no pudimos cargar el contacto comercial de RutaNova.</Notice>
      )}
      {allowed && billing.data && (
        <section className="panel">
          <div className="panel-form form-stack">
            <h2>Historial reciente</h2>
            {pending?.status === 'requested' &&
              billing.data.production?.paymentsEnabled !== false && (
                <div className="form-stack">
                  <h3>Reportar un pago de una solicitud existente</h3>
                  <PaymentReport request={pending} busy={busy} send={send} />
                </div>
              )}
            {!billing.data?.requests.length && <p>Todavía no hay solicitudes.</p>}
            {billing.data?.requests.map((r) => (
              <article key={r.id} className="panel-note">
                <p>
                  <strong>{subscriptionPlanName(r.plan_id, r.plan_name)}</strong> ·{' '}
                  {money(r.amount_cents)} · {manualStatusLabels[r.status]}
                </p>
                <p>
                  {formatDate(r.created_at)} · {requestCycleLabel(r)}
                </p>
                {r.review_note && <p>Revisión: {r.review_note}</p>}
              </article>
            ))}
            {Boolean(billing.data?.periods.length) && <h3>Períodos aprobados</h3>}
            {billing.data?.periods.map((p) => (
              <p key={p.id}>
                {subscriptionPlanName(p.plan_id)} · {formatDate(p.starts_at)} a{' '}
                {formatDate(p.ends_at)} · {manualStatusLabels[p.status]}
                {p.suspension_note ? `: ${p.suspension_note}` : ''}
              </p>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
function PaymentReport({
  request,
  busy,
  send,
}: {
  request: ManualRequest;
  busy: boolean;
  send: (path: string, value: unknown) => Promise<void>;
}) {
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    await send(`/api/billing/requests/${request.id}/payment`, {
      method: data.get('method'),
      reference: data.get('reference'),
      amountCents: Math.round(Number(data.get('amount')) * 100),
    });
  }
  return (
    <form className="form-stack" onSubmit={submit}>
      <Field label="Medio utilizado">
        <select name="method">
          <option value="yape">Yape</option>
          <option value="plin">Plin</option>
          <option value="transferencia">Transferencia bancaria</option>
        </select>
      </Field>
      <Field
        label="Número de operación"
        hint="Escribe únicamente la referencia de la operación; no adjuntes información bancaria sensible."
      >
        <input name="reference" required minLength={4} maxLength={80} autoComplete="off" />
      </Field>
      <Field label="Importe reportado (S/)">
        <input
          name="amount"
          type="number"
          inputMode="decimal"
          min="0.01"
          step="0.01"
          required
          defaultValue={(request.amount_cents / 100).toFixed(2)}
        />
      </Field>
      <button className="button" disabled={busy}>
        {busy ? 'Guardando…' : 'Reportar pago para revisión'}
      </button>
    </form>
  );
}
