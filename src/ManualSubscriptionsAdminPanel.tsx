import { useState, type FormEvent } from 'react';
import { useAuth } from './context';
import { Field, Notice, Spinner, useLoad } from './components';
import { api, json, formatDate } from './lib/api';
import { manualStatusLabels } from '../shared/manual-subscriptions';
import type { ManualPeriod, ManualRequest } from '../shared/manual-subscriptions';
import type { ProductionStatus } from './ProductionPilotNotice';
import { priceForCycle, requestCycleLabel, type BillingCycle } from '../shared/commercial-billing';
import ManualOnboardingAdmin from './ManualOnboardingAdmin';
import { subscriptionPlanName } from './lib/subscription-display';
import type { CommercialPlan } from './lib/plans';

type BillingTenant = { id: string; name: string; plan: string; active: number };

export default function ManualSubscriptionsAdminPanel({
  tenants = [],
}: {
  tenants?: BillingTenant[];
}) {
  const { session } = useAuth();
  const allowed = session?.user.role === 'superadmin';
  const mode = useLoad<ProductionStatus & { commercial?: boolean }>(
    allowed ? '/api/production/status' : null,
  );
  if (!allowed) return <Notice kind="error">Acceso exclusivo de la plataforma.</Notice>;
  if (mode.loading) return <Spinner />;
  if (mode.error || !mode.data)
    return <Notice kind="error">No se pudo comprobar el modo de contratación. {mode.error}</Notice>;
  return mode.data.beta ? (
    <ProductionPilotsAdmin pilotDays={mode.data.pilotDays || 14} />
  ) : (
    <>
      {mode.data.commercial && <ProductionPilotsAdmin pilotDays={15} commercial />}
      <ManualBillingAdmin
        tenants={tenants}
        verifiedPayments={mode.data.commercial && mode.data.paymentsEnabled === true}
      />
    </>
  );
}

interface PilotRow {
  plan?: string;
  trialPlan?: string | null;
  tenantId: string;
  tenantName: string;
  startsAt: string | null;
  endsAt: string | null;
  active: number | boolean | null;
  effective?: boolean;
  reason?: string | null;
}

function ProductionPilotsAdmin({
  pilotDays,
  commercial = false,
}: {
  pilotDays: number;
  commercial?: boolean;
}) {
  const { refresh } = useAuth();
  const list = useLoad<{ pilots: PilotRow[] }>('/api/admin/production/pilots');
  const [selected, setSelected] = useState<PilotRow | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    const action = String(form.get('action'));
    const reason = String(form.get('reason') || '').trim();
    const days = Number(form.get('days'));
    if (
      !(commercial ? ['grant', 'renew', 'suspend', 'finish'] : ['renew', 'suspend']).includes(
        action,
      ) ||
      reason.length < 10 ||
      reason.length > 300 ||
      (['grant', 'renew'].includes(action) && (!Number.isInteger(days) || days < 1 || days > 90))
    ) {
      setError('Revisa la vigencia y escribe un motivo de 10 a 300 caracteres.');
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(
        '/api/admin/production/pilots/' + encodeURIComponent(selected.tenantId) + '/' + action,
        {
          method: 'POST',
          body: json({ reason, ...(['grant', 'renew'].includes(action) ? { days } : {}) }),
        },
      );
      setSelected(null);
      list.reload();
      await refresh();
      setMessage(
        ['grant', 'renew'].includes(action)
          ? 'Piloto gratuito habilitado o renovado.'
          : action === 'finish'
            ? 'Prueba finalizada. El negocio vuelve a Gratis y conserva sus registros.'
            : 'Piloto suspendido. Los registros del negocio se conservan.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-form form-stack">
        {commercial && <ManualOnboardingAdmin />}
        <h2>Pilotos gratuitos</h2>
        <Notice>
          {commercial
            ? 'Concede Pro temporal sin cobros a un negocio registrado cuyo administrador haya verificado su correo. No modifica suscripciones históricas ni crea comprobantes.'
            : 'Durante la beta no se reciben ni se aprueban pagos. Habilita o revisa la vigencia de cada negocio sin crear comprobantes ficticios.'}
        </Notice>
        {(error || list.error) && <Notice kind="error">{error || list.error}</Notice>}
        {message && <Notice kind="success">{message}</Notice>}
        {list.loading && <Spinner />}
        {!list.loading && !list.error && !list.data?.pilots.length && (
          <p>No hay negocios para revisar.</p>
        )}
        {list.data?.pilots.map((pilot) => (
          <article className="panel-note" key={pilot.tenantId}>
            <h3>{pilot.tenantName}</h3>
            <p>
              {(pilot.effective ??
              (Boolean(pilot.active) &&
                Date.parse(pilot.startsAt || '') <= Date.now() &&
                Date.parse(pilot.endsAt || '') > Date.now()))
                ? 'Piloto vigente'
                : pilot.startsAt
                  ? 'Piloto sin acceso habilitado'
                  : 'Pendiente de habilitación'}
            </p>
            {pilot.startsAt && pilot.endsAt && (
              <p>
                {formatDate(pilot.startsAt)} a {formatDate(pilot.endsAt)}
              </p>
            )}
            {pilot.reason && <p>{pilot.reason}</p>}
            <button
              className="button secondary"
              disabled={busy || (commercial && pilot.plan === 'gratis' && !!pilot.startsAt)}
              aria-label={'Gestionar piloto de ' + pilot.tenantName}
              onClick={() => {
                setSelected(pilot);
                setError('');
                setMessage('');
              }}
            >
              {commercial && pilot.plan === 'gratis' && pilot.startsAt
                ? 'Prueba finalizada'
                : 'Gestionar piloto'}
            </button>
          </article>
        ))}
        {selected && (
          <form className="form-stack" key={selected.tenantId} onSubmit={submit}>
            <h3>Gestionar piloto de {selected.tenantName}</h3>
            <Field label="Acción">
              <select
                name="action"
                defaultValue={commercial && !selected.startsAt ? 'grant' : 'renew'}
                disabled={busy}
              >
                {commercial && !selected.startsAt ? (
                  <option value="grant">Habilitar prueba gratuita Pro</option>
                ) : (
                  <option value="renew">Habilitar o renovar piloto gratuito</option>
                )}
                {Boolean(selected.active) && (
                  <option value="suspend">Suspender acceso sin borrar datos</option>
                )}
                {commercial && selected.startsAt && (
                  <option value="finish">Finalizar prueba y volver a Gratis</option>
                )}
              </select>
            </Field>
            <Field
              label="Vigencia del piloto (días)"
              hint="De 1 a 90 días. Se aplica al habilitar o renovar el piloto."
            >
              <input
                name="days"
                type="number"
                inputMode="numeric"
                min={1}
                max={90}
                defaultValue={pilotDays}
                required
                disabled={busy}
              />
            </Field>
            <Field
              label="Motivo del cambio"
              hint="Quedará asociado a la revisión del piloto. No incluyas datos bancarios o documentos personales."
            >
              <textarea
                name="reason"
                minLength={10}
                maxLength={300}
                required
                rows={3}
                disabled={busy}
              />
            </Field>
            <div className="form-actions">
              <button className="button" disabled={busy}>
                {busy ? 'Guardando…' : 'Guardar cambio de piloto'}
              </button>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

function ManualBillingAdmin({
  tenants,
  verifiedPayments,
}: {
  tenants: BillingTenant[];
  verifiedPayments?: boolean;
}) {
  const { session, refresh } = useAuth();
  const allowed = session?.user.role === 'superadmin';
  const [page, setPage] = useState(1);
  const list = useLoad<{ requests: ManualRequest[]; periods?: ManualPeriod[] }>(
    allowed ? `/api/admin/billing/requests?page=${page}` : null,
  );
  const [selected, setSelected] = useState<ManualRequest | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const plans = useLoad<{ plans: CommercialPlan[] }>(
    allowed && verifiedPayments ? '/api/plans' : null,
  );
  const [cycle, setCycle] = useState<BillingCycle>('monthly');
  const [paymentKey, setPaymentKey] = useState(() => crypto.randomUUID());
  const pro = plans.data?.plans.find((plan) => plan.id === 'pro');
  const amount =
    pro && (cycle === 'monthly' || pro.annualPriceCents != null) ? priceForCycle(pro, cycle) : 0;
  const period = list.data?.periods?.find((period) => period.id === selected?.id);
  if (!allowed) return <Notice kind="error">Acceso exclusivo de la plataforma.</Notice>;
  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (!amount || !fields.get('confirmed')) return;
    const id = String(fields.get('tenant'));
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/api/admin/billing/tenants/${encodeURIComponent(id)}/verified-payment`, {
        method: 'POST',
        headers: { 'Idempotency-Key': paymentKey },
        body: json({
          billingCycle: cycle,
          method: fields.get('method'),
          reference: fields.get('reference'),
          amountCents: amount,
          note: fields.get('note'),
          confirmedExternally: true,
        }),
      });
      form.reset();
      setCycle('monthly');
      setPaymentKey(crypto.randomUUID());
      list.reload();
      await refresh();
      setMessage('Pago verificado y vigencia guardada.');
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    const form = new FormData(e.currentTarget);
    const decision = String(form.get('decision'));
    let path = `/api/admin/billing/requests/${selected.id}/review`;
    let data: Record<string, unknown> = { decision, note: form.get('note') };
    if (decision === 'suspend' || decision === 'reactivate') {
      path = `/api/admin/billing/periods/${selected.id}/${decision}`;
      data = { note: form.get('note') };
    } else if (decision === 'approve') {
      if (!form.get('confirmed')) {
        setError('Verifica el pago fuera de RutaNova antes de aprobarlo.');
        return;
      }
      if (
        (!selected.billing_cycle || selected.billing_cycle === 'legacy') &&
        (!form.get('startsAt') || !form.get('endsAt'))
      ) {
        setError('Indica el inicio y fin de la vigencia.');
        return;
      }
      data = {
        ...data,
        confirmedExternally: true,
        ...(!selected.billing_cycle || selected.billing_cycle === 'legacy'
          ? {
              startsAt: new Date(String(form.get('startsAt'))).toISOString(),
              endsAt: new Date(String(form.get('endsAt'))).toISOString(),
            }
          : {}),
      };
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(path, { method: 'POST', body: json(data) });
      setSelected(null);
      list.reload();
      await refresh();
      setMessage('Revisión guardada y auditada.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-form form-stack">
        <h2>Planes y pagos manuales</h2>
        <Notice>
          Una referencia o comprobante no acredita un pago. Comprueba la operación en el canal de
          cobro y evita reutilizarla. No hay pasarela ni cobro automático.
        </Notice>
        {(error || list.error) && <Notice kind="error">{error || list.error}</Notice>}
        {message && <Notice kind="success">{message}</Notice>}
        {verifiedPayments && (
          <details>
            <summary>Registrar un pago verificado</summary>
            <form className="form-stack" onSubmit={recordPayment}>
              <Field label="Empresa">
                <select name="tenant" required defaultValue="">
                  <option value="" disabled>
                    Elige una empresa
                  </option>
                  {tenants
                    .filter((tenant) => tenant.active && tenant.plan !== 'empresa')
                    .map((tenant) => (
                      <option key={tenant.id} value={tenant.id}>
                        {tenant.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Vigencia del plan Pro">
                <select
                  value={cycle}
                  onChange={(e) => setCycle(e.target.value === 'annual' ? 'annual' : 'monthly')}
                >
                  <option value="monthly">Mensual</option>
                  <option value="annual" disabled={pro?.annualPriceCents == null}>
                    Anual
                  </option>
                </select>
              </Field>
              {amount > 0 && <p>Importe recibido para verificar: S/ {amount / 100}</p>}
              <Field label="Medio de pago">
                <select name="method" required>
                  <option value="yape">Yape</option>
                  <option value="plin">Plin</option>
                  <option value="transferencia">Transferencia</option>
                </select>
              </Field>
              <Field label="Número de operación">
                <input name="reference" required minLength={4} maxLength={80} autoComplete="off" />
              </Field>
              <Field label="Nota de verificación">
                <textarea name="note" required minLength={4} maxLength={500} />
              </Field>
              <label className="check-label">
                <input type="checkbox" name="confirmed" required /> Verifiqué el importe y la
                operación en el canal de pago.
              </label>
              <button className="button" disabled={busy || !amount}>
                Registrar pago y activar vigencia
              </button>
            </form>
          </details>
        )}
        {list.loading && <Spinner />}
        {!list.loading && !list.data?.requests.length && <p>No hay solicitudes en esta página.</p>}
        {list.data?.requests.map((r) => (
          <article key={r.id} className="panel-note">
            <p>
              <strong>{r.tenant_name}</strong> · {subscriptionPlanName(r.plan_id, r.plan_name)} · S/{' '}
              {(r.amount_cents / 100).toFixed(2)} · {requestCycleLabel(r)}
            </p>
            <p>
              {manualStatusLabels[r.status]}
              {r.payment_method
                ? ` · ${r.payment_method} · operación ${r.payment_reference} · S/ ${(Number(r.reported_amount_cents) / 100).toFixed(2)}`
                : ''}
            </p>
            {r.review_note && <p>{r.review_note}</p>}
            {list.data?.periods
              ?.filter((p) => p.id === r.id)
              .map((p) => (
                <p key={p.id}>
                  {formatDate(p.starts_at)} a {formatDate(p.ends_at)} ·{' '}
                  {p.status === 'suspended'
                    ? 'Suspendido'
                    : Date.parse(p.ends_at) <= Date.now()
                      ? 'Vencido'
                      : 'Vigencia aprobada'}
                </p>
              ))}
            {r.status !== 'rejected' && (
              <button
                className="button secondary"
                onClick={() => {
                  setSelected(r);
                  setError('');
                }}
              >
                Revisar {r.status === 'approved' ? 'vigencia' : 'solicitud'}
              </button>
            )}
          </article>
        ))}
        <div className="form-actions">
          <button
            className="button secondary"
            disabled={page === 1 || list.loading}
            onClick={() => setPage((p) => p - 1)}
          >
            Anterior
          </button>
          <span>Página {page}</span>
          <button
            className="button secondary"
            disabled={list.loading || (list.data?.requests.length || 0) < 20}
            onClick={() => setPage((p) => p + 1)}
          >
            Siguiente
          </button>
        </div>
        {selected && (
          <form key={selected.id} className="form-stack" onSubmit={submit}>
            <h3>
              Revisar {selected.tenant_name} · {selected.plan_name}
            </h3>
            <Field label="Decisión">
              <select
                name="decision"
                defaultValue={
                  selected.status === 'approved'
                    ? period?.status === 'suspended'
                      ? 'reactivate'
                      : 'suspend'
                    : 'reject'
                }
              >
                {selected.status === 'approved' ? (
                  period?.status === 'suspended' ? (
                    <option value="reactivate">Reactivar período</option>
                  ) : (
                    <option value="suspend">Suspender período sin borrar datos</option>
                  )
                ) : (
                  <>
                    <option value="reject">Rechazar solicitud</option>
                    {selected.status === 'payment_reported' && (
                      <option value="approve">Aprobar pago y activar período</option>
                    )}
                  </>
                )}
              </select>
            </Field>
            {selected.status === 'payment_reported' && (
              <>
                {selected.billing_cycle && selected.billing_cycle !== 'legacy' ? (
                  <Notice>
                    El servidor calculará{' '}
                    {selected.billing_cycle === 'annual' ? 'doce meses' : 'un mes'} calendario desde
                    la activación efectiva, o desde el fin de la vigencia del mismo plan al renovar.
                    Las cuotas de pedidos siguen siendo mensuales.
                  </Notice>
                ) : (
                  <>
                    <Field label="Inicio de vigencia (hora de este dispositivo)">
                      <input type="datetime-local" name="startsAt" />
                    </Field>
                    <Field label="Fin de vigencia (hora de este dispositivo)">
                      <input type="datetime-local" name="endsAt" />
                    </Field>
                  </>
                )}
                <label>
                  <input name="confirmed" type="checkbox" /> Verifiqué el ingreso real y que esta
                  operación no se utilizó antes.
                </label>
              </>
            )}
            <Field label="Motivo o nota visible para el negocio">
              <textarea name="note" minLength={4} maxLength={500} required />
            </Field>
            <button className="button" disabled={busy}>
              {busy ? 'Guardando…' : 'Confirmar revisión manual'}
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Cancelar
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
