import test from 'node:test';
import assert from 'node:assert/strict';
import { TIME_ZONE, validDate, formatScheduledDate } from '../shared/calendar-date.ts';
import * as fulfillment from '../shared/fulfillment.ts';

test('las utilidades ligeras de calendario conservan los exports históricos y fechas reales', () => {
  assert.equal(TIME_ZONE, 'America/Lima');
  assert.equal(fulfillment.TIME_ZONE, TIME_ZONE);
  assert.equal(fulfillment.validDate, validDate);
  assert.equal(fulfillment.formatScheduledDate, formatScheduledDate);
  for (const date of ['2026-11-17', '2028-02-29', '2026-01-01']) {
    assert.equal(validDate(date), true);
    assert.equal(fulfillment.calendarDateSchema.safeParse(date).success, true);
  }
  for (const date of [
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-1-01',
    '2026-11-17T00:00:00Z',
  ]) {
    assert.equal(validDate(date), false);
    assert.equal(fulfillment.calendarDateSchema.safeParse(date).success, false);
    assert.equal(formatScheduledDate(date), 'Sin fecha programada');
  }
  assert.equal(formatScheduledDate('2028-02-29'), '29/02/2028');
  assert.equal(formatScheduledDate('2026-01-01'), '01/01/2026');
  assert.equal(formatScheduledDate(null), 'Sin fecha programada');
  assert.equal(formatScheduledDate(undefined), 'Sin fecha programada');
});
