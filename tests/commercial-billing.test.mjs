import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarMonths,
  priceForCycle,
  annualSavingCents,
  requestDuration,
} from '../shared/commercial-billing.ts';
import { PUBLIC_PLANS } from '../server/public-landing.ts';

test('oferta mensual aprobada coincide con landing y no inventa precio anual pendiente', () => {
  const expected = { gratis: [0, 0, 0], pro: [5900, null, null] };
  assert.deepEqual(
    PUBLIC_PLANS.map((plan) => plan.id),
    ['gratis', 'pro'],
  );
  for (const plan of PUBLIC_PLANS) {
    assert.equal(priceForCycle(plan, 'monthly'), expected[plan.id][0]);
    if (expected[plan.id][1] === null) {
      assert.equal(plan.annualPriceCents, null);
      assert.throws(() => priceForCycle(plan, 'annual'), /Precio no disponible/);
      assert.throws(() => annualSavingCents(plan), /Precio no disponible/);
    } else {
      assert.equal(priceForCycle(plan, 'annual'), expected[plan.id][1]);
      assert.equal(annualSavingCents(plan), expected[plan.id][2]);
    }
  }
  assert.throws(() => priceForCycle({ price: 45 }, 'annual'), /Precio no disponible/);
});

test('contrato histórico conserva precio mensual45/anual465 y ahorro75 sin convertirse en nueva oferta', () => {
  const historicalOffer = { price: 45, annualPriceCents: 46500 };
  assert.equal(priceForCycle(historicalOffer, 'monthly'), 4500);
  assert.equal(priceForCycle(historicalOffer, 'annual'), 46500);
  assert.equal(annualSavingCents(historicalOffer), 7500);
});

test('vigencias suman meses calendario con fin de mes y años bisiestos', () => {
  const cases = [
    ['2026-01-31T18:15:30.123Z', 1, '2026-02-28T18:15:30.123Z'],
    ['2028-01-31T18:15:30.123Z', 1, '2028-02-29T18:15:30.123Z'],
    ['2028-02-29T18:15:30.123Z', 12, '2029-02-28T18:15:30.123Z'],
    ['2026-11-30T18:15:30.123Z', 12, '2027-11-30T18:15:30.123Z'],
    ['2026-12-31T18:15:30.123Z', 1, '2027-01-31T18:15:30.123Z'],
    ['2026-03-01T01:00:00.000Z', 1, '2026-03-29T01:00:00.000Z'],
    ['2028-03-01T01:00:00.000Z', 12, '2029-03-01T01:00:00.000Z'],
    ['2026-02-01T02:00:00.000Z', 1, '2026-03-01T02:00:00.000Z'],
  ];
  for (const [starts, months, ends] of cases) assert.equal(addCalendarMonths(starts, months), ends);
  for (const months of [0, -1, 13, 1.5])
    assert.throws(() => addCalendarMonths(cases[0][0], months));
  assert.throws(() => addCalendarMonths('invalid', 1));
});

test('duración comercial anual es independiente de unidad cobrada y conserva legacy', () => {
  assert.equal(requestDuration({ months: 1, billing_cycle: 'annual', duration_months: 12 }), 12);
  assert.equal(requestDuration({ months: 1, billing_cycle: 'monthly', duration_months: 1 }), 1);
  assert.equal(requestDuration({ months: 7, billing_cycle: 'legacy' }), 7);
  assert.equal(requestDuration({ months: 3 }), 3);
});
