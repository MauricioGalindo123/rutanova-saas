import { billingCycleLabels, type BillingCycle } from '../shared/plan-pricing';

export default function BillingCyclePicker({
  value,
  onChange,
  annualAvailable = true,
}: {
  value: BillingCycle;
  onChange: (value: BillingCycle) => void;
  annualAvailable?: boolean;
}) {
  return (
    <div className="form-actions" role="group" aria-label="Período del plan">
      {(['monthly', ...(annualAvailable ? (['annual'] as const) : [])] as const).map((cycle) => (
        <button
          key={cycle}
          type="button"
          className={'button ' + (value === cycle ? '' : 'secondary')}
          aria-pressed={value === cycle}
          onClick={() => onChange(cycle)}
        >
          {billingCycleLabels[cycle]}
        </button>
      ))}
    </div>
  );
}
