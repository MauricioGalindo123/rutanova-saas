import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWeeklyCatalogSync } from '../server/tracking-schedule.ts';
test('weekly preparation is inert without explicit approval and never installs cron or touches a database', async () => {
  const env = {
    DB: new Proxy(
      {},
      {
        get() {
          throw Error('UNEXPECTED_DATABASE_ACCESS');
        },
      },
    ),
  };
  const blocked = () => {
    throw Error('UNEXPECTED_EXTERNAL_REQUEST');
  };
  assert.deepEqual(await advanceWeeklyCatalogSync(env, Date.now(), blocked), {
    skipped: 'SCHEDULE_DISABLED',
    steps: [],
  });
  assert.deepEqual(
    await advanceWeeklyCatalogSync(
      { ...env, TRACKING_CATALOG_WEEKLY_ENABLED: 'true' },
      Date.now(),
      blocked,
    ),
    { skipped: 'SCHEDULE_APPROVAL_REQUIRED', steps: [] },
  );
});
