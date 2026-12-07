import { useState, type FormEvent } from 'react';
import { useAuth } from './context';
import { Field, Notice, PageTitle, Spinner, useLoad } from './components';
import { api, json, formatDate } from './lib/api';
import { manualStatusLabels } from '../shared/manual-subscriptions';
import type { ManualBillingOverview, ManualRequest } from '../shared/manual-subscriptions';
import ProductionPilotNotice, { type ProductionBillingState } from './ProductionPilotNotice';
import BillingCyclePicker from './BillingCyclePicker';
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
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [planId, setPlanId] = useState('pro');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  if (!allowed)
    return <Notice kind="error">Solo el administrador del negocio puede gestionar el plan.</Notice>;
  const pending = billing.data?.requests.find((r) =>
    ['requested', 'payment_reported'].includes(r.status),
  );
  async function send(path: string, data: unknown, headers?: HeadersInit) {
    if (
      !billing.data ||
      billing.data.production?.beta ||
      billing.data.production?.paymentsEnabled === false
    ) {
      setError('Los pagos están deshabilitados. Consulta a RutaNova para revisar tu piloto.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(path, { method: 'POST', body: json(data), headers });
      billing.reload();
      setMessage('Solicitud guardada. RutaNova verificará el pago antes de activar el plan.');
      setKey(crypto.randomUUID());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function request(e: FormEvent) {
    e.preventDefault();
    await send('/api/billing/requests', { planId, billingCycle }, { 'Idempotency-Key': key });
  }
  const selected = billing.data?.plans.find((p) => p.id === planId);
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
  return (
    <>
      <PageTitle
        title="Mi plan"
        description={
          billing.data
            ? 'Solicita o renueva tu plan. Los pagos se verifican de forma manual.'
            : 'Consulta los datos de tu plan.'
        }
      />
      {(error || billing.error) && <Notice kind="error">{error || billing.error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {billing.loading && <Spinner />}
      {billing.data?.notice && <Notice>{billing.data.notice.message}</Notice>}
      <section className="panel">
        <div className="panel-form form-stack">
          <h2>Plan actual: {session?.subscription.name}</h2>
          {billing.data?.production?.pilot?.trial_plan_id === 'pro' && (
            <ProductionPilotNotice
              pilot={billing.data.production.pilot}
              commercial
              supportEmail={billing.data.production.supportEmail}
            />
          )}
          {billing.data?.current && (
            <p>
              Vigencia: {formatDate(billing.data.current.starts_at)} a{' '}
              {formatDate(billing.data.current.ends_at)}.
            </p>
          )}
          {billing.data && (
            <Notice>
              Reportar un pago no activa el plan automáticamente. Confirma con RutaNova los datos de
              cobro antes de realizar una transferencia. No envíes claves, códigos de seguridad ni
              datos de tarjetas.
            </Notice>
          )}
          {!pending && billing.data && (
            <form className="form-stack" onSubmit={request}>
              <Field label="Plan">
                <select
                  value={planId}
                  onChange={(e) => {
                    setPlanId(e.target.value);
                    setKey(crypto.randomUUID());
                  }}
                >
                  {billing.data.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {money(priceForCycle(p, billingCycle))} por{' '}
                      {billingCycle === 'annual' ? 'año' : 'mes'}
                    </option>
                  ))}
                </select>
              </Field>
              <BillingCyclePicker
                value={billingCycle}
                annualAvailable={selected?.annualPriceCents != null}
                onChange={(cycle) => {
                  setBillingCycle(cycle);
                  setKey(crypto.randomUUID());
                }}
              />
              {selected && (
                <p>
                  Total de la solicitud:{' '}
                  <strong>{money(priceForCycle(selected, billingCycle))}</strong>.
                  {billingCycle === 'annual' &&
                    ` Ahorro anual: ${money(annualSavingCents(selected))}.`}{' '}
                  La vigencia de{' '}
                  {billingCycle === 'annual' ? '12 meses calendario' : 'un mes calendario'} comienza
                  al aprobar el pago. Las cuotas de pedidos siguen siendo mensuales.
                </p>
              )}
              <button className="button" disabled={busy || !selected}>
                {busy ? 'Guardando…' : 'Solicitar plan o renovación'}
              </button>
            </form>
          )}
          {pending && (
            <>
              <h3>
                {pending.plan_name} · {money(pending.amount_cents)} · {requestCycleLabel(pending)}
              </h3>
              <p>{manualStatusLabels[pending.status]}</p>
              <a
                className="button secondary"
                target="_blank"
                rel="noopener noreferrer"
                href={
                  'https://wa.me/51924868826?text=' +
                  encodeURIComponent(
                    `Hola, solicité el plan ${pending.plan_name} ${requestCycleLabel(pending)} por ${money(pending.amount_cents)} en RutaNova. Mi referencia de solicitud es ${pending.id}. Necesito las instrucciones para el pago manual.`,
                  )
                }
              >
                Consultar instrucciones por WhatsApp
              </a>
              {pending.status === 'requested' && (
                <PaymentReport request={pending} busy={busy} send={send} />
              )}
            </>
          )}
        </div>
      </section>
      <section className="panel">
        <div className="panel-form form-stack">
          <h2>Historial reciente</h2>
          {!billing.data?.requests.length && <p>Todavía no hay solicitudes.</p>}
          {billing.data?.requests.map((r) => (
            <article key={r.id} className="panel-note">
              <p>
                <strong>{r.plan_name}</strong> · {money(r.amount_cents)} ·{' '}
                {manualStatusLabels[r.status]}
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
              {p.plan_id} · {formatDate(p.starts_at)} a {formatDate(p.ends_at)} ·{' '}
              {manualStatusLabels[p.status]}
              {p.suspension_note ? `: ${p.suspension_note}` : ''}
            </p>
          ))}
        </div>
      </section>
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
