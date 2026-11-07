import type { Env } from './types';
import {
  defaultFulfillment,
  fulfillmentSchema,
  type FulfillmentSettings,
} from '../shared/fulfillment.ts';
import { dispatchInstant, localInstant, readReminders } from '../shared/operations.ts';

interface RefreshRow {
  shipment_id: string;
  tenant_id: string;
  revision: number;
  status: string;
  scheduled_date: string | null;
  delivery_method: string;
  created_at: string;
  active: number;
  fulfillment_settings: string;
  reminder_settings: string;
}
interface PlannedReminder {
  id: string;
  tenant_id: string;
  shipment_id: string;
  revision: number;
  kind: string;
  notify_at: string;
  target_at: string;
}
interface TenantPlan {
  reminders: ReturnType<typeof readReminders>;
  settings: FulfillmentSettings | null;
  instants: Map<string, { dispatch: number | null; cutoff: number | null }>;
}
export interface ReminderResult {
  enabled: boolean;
  skipped: boolean;
  refreshed: number;
  delivered: number;
}

// IDs contain only a digest, never a recipient, address, email or phone number.
async function reminderId(tenant: string, shipment: string, kind: string, target: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([tenant, shipment, kind, target])),
  );
  return (
    'rem_' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  );
}

async function plan(
  row: RefreshRow,
  now: number,
  tenants: Map<string, TenantPlan>,
): Promise<PlannedReminder[]> {
  if (!row.active || ['despachado', 'cancelado'].includes(row.status)) return [];
  let tenant = tenants.get(row.tenant_id);
  if (!tenant) {
    const reminders = readReminders(row.reminder_settings);
    let settings: FulfillmentSettings | null = null;
    if (reminders.enabled) {
      try {
        const stored = JSON.parse(row.fulfillment_settings || '{}');
        settings = fulfillmentSchema.parse(
          Object.keys(stored).length ? stored : defaultFulfillment(),
        );
      } catch {
        // Invalid configuration fails closed until an authorized correction queues a refresh.
      }
    }
    tenant = { reminders, settings, instants: new Map() };
    tenants.set(row.tenant_id, tenant);
  }
  const { reminders, settings } = tenant;
  if (!reminders.enabled || !settings) return [];
  const events: { kind: string; notify: number; target: number }[] = [];
  // Several shipments share the same company/date/method; convert that wall clock only once.
  const key = JSON.stringify([row.scheduled_date, row.delivery_method]);
  let instants = tenant.instants.get(key);
  if (!instants) {
    const schedule =
      row.delivery_method === 'delivery' ? settings.delivery.schedule : settings.dispatchSchedule;
    instants = {
      dispatch: reminders.hoursBefore.length
        ? dispatchInstant(settings, row.scheduled_date, row.delivery_method)
        : null,
      cutoff:
        row.scheduled_date && reminders.cutoffMinutes > 0
          ? localInstant(row.scheduled_date, schedule.cutoffTime, schedule.timeZone)
          : null,
    };
    tenant.instants.set(key, instants);
  }
  const { dispatch, cutoff } = instants;
  if (dispatch !== null && dispatch > now) {
    for (const hours of reminders.hoursBefore)
      events.push({
        kind: 'dispatch:' + hours,
        notify: dispatch - hours * 3600000,
        target: dispatch,
      });
  }
  // Zero explicitly disables the additional cutoff notice.
  if (cutoff !== null && cutoff > now)
    events.push({
      kind: 'cutoff',
      notify: cutoff - reminders.cutoffMinutes * 60000,
      target: cutoff,
    });
  if (row.status === 'recibido' && reminders.pendingHours !== null) {
    const target = Date.parse(row.created_at) + reminders.pendingHours * 3600000;
    if (Number.isFinite(target)) events.push({ kind: 'pending', notify: target, target });
  }
  return Promise.all(
    events.map(async (event) => {
      const target = new Date(event.target).toISOString();
      return {
        id: await reminderId(row.tenant_id, row.shipment_id, event.kind, target),
        tenant_id: row.tenant_id,
        shipment_id: row.shipment_id,
        revision: row.revision,
        kind: event.kind,
        notify_at: new Date(event.notify).toISOString(),
        target_at: target,
      };
    }),
  );
}

/** Scheduled/outbox processing only. No browser, email, provider API or catalog dependency. */
export async function runReminders(env: Env, now = Date.now()): Promise<ReminderResult> {
  const result: ReminderResult = {
    enabled: env.REMINDERS_JOB_ENABLED === 'true',
    skipped: false,
    refreshed: 0,
    delivered: 0,
  };
  if (!result.enabled) return { ...result, skipped: true };
  if (!Number.isFinite(now)) throw new Error('REMINDER_INVALID_CLOCK');
  const at = new Date(now).toISOString();
  const token = crypto.randomUUID();
  const lease = await env.DB.prepare(
    `UPDATE reminder_job_gate SET lease_token=?,lease_until=?
    WHERE id=1 AND lease_until<=? RETURNING id`,
  )
    .bind(token, now + 60000, now)
    .first();
  if (!lease) return { ...result, skipped: true };
  const gate = `EXISTS(SELECT 1 FROM reminder_job_gate WHERE id=1 AND lease_token=?)`;
  try {
    // Only operational metadata is read, and every refresh belongs to its source tenant/revision.
    const rows = await env.DB.prepare(
      `SELECT r.shipment_id,r.tenant_id,r.revision,s.status,
      s.scheduled_date,s.delivery_method,s.created_at,t.active,t.fulfillment_settings,t.reminder_settings
      FROM reminder_refresh r JOIN shipments s ON s.id=r.shipment_id AND s.tenant_id=r.tenant_id
      AND s.reminder_revision=r.revision JOIN tenants t ON t.id=r.tenant_id
      ORDER BY r.requested_at,r.shipment_id LIMIT 5`,
    ).all<RefreshRow>();
    const refresh = JSON.stringify(
      rows.results.map(({ shipment_id, tenant_id, revision }) => ({
        shipment_id,
        tenant_id,
        revision,
      })),
    );
    const tenants = new Map<string, TenantPlan>();
    const events = JSON.stringify(
      (await Promise.all(rows.results.map((row) => plan(row, now, tenants)))).flat(),
    );
    const statements = [
      // Bounded cleanup; due selection also excludes expired events even before cleanup catches up.
      env.DB.prepare(
        `UPDATE reminder_schedule SET active=0 WHERE id IN
        (SELECT id FROM reminder_schedule WHERE active=1 AND kind<>'pending' AND target_at<=? LIMIT 20)
        AND ${gate}`,
      ).bind(at, token),
      env.DB.prepare(
        `UPDATE notifications SET resolved_at=? WHERE id IN
        (SELECT id FROM notifications WHERE resolved_at IS NULL AND kind<>'pending' AND target_at<=? LIMIT 20)
        AND ${gate}`,
      ).bind(at, at, token),
    ];
    if (rows.results.length) {
      statements.push(
        env.DB.prepare(
          `UPDATE reminder_schedule SET active=0 WHERE active=1
          AND shipment_id IN(SELECT json_extract(value,'$.shipment_id') FROM json_each(?)) AND EXISTS
          (SELECT 1 FROM json_each(?) j JOIN shipments s ON s.id=json_extract(j.value,'$.shipment_id')
          AND s.tenant_id=json_extract(j.value,'$.tenant_id') AND s.reminder_revision=json_extract(j.value,'$.revision')
          WHERE reminder_schedule.shipment_id=s.id AND reminder_schedule.tenant_id=s.tenant_id)
          AND ${gate}`,
        ).bind(refresh, refresh, token),
        env.DB.prepare(
          `INSERT INTO reminder_schedule(id,tenant_id,shipment_id,kind,notify_at,target_at,revision,active)
          SELECT json_extract(j.value,'$.id'),s.tenant_id,s.id,json_extract(j.value,'$.kind'),
          json_extract(j.value,'$.notify_at'),json_extract(j.value,'$.target_at'),s.reminder_revision,
          NOT EXISTS(SELECT 1 FROM notifications n WHERE n.id=json_extract(j.value,'$.id') AND n.resolved_at IS NULL)
          FROM json_each(?) j JOIN shipments s ON s.id=json_extract(j.value,'$.shipment_id')
          AND s.tenant_id=json_extract(j.value,'$.tenant_id') AND s.reminder_revision=json_extract(j.value,'$.revision')
          JOIN tenants t ON t.id=s.tenant_id WHERE t.active=1 AND s.status NOT IN('despachado','cancelado')
          AND (json_extract(j.value,'$.kind')<>'pending' OR s.status='recibido') AND ${gate}
          ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,notify_at=excluded.notify_at,active=excluded.active`,
        ).bind(events, token),
        env.DB.prepare(
          `DELETE FROM reminder_refresh WHERE shipment_id IN
          (SELECT json_extract(value,'$.shipment_id') FROM json_each(?)) AND EXISTS
          (SELECT 1 FROM json_each(?) j WHERE reminder_refresh.shipment_id=json_extract(j.value,'$.shipment_id')
          AND reminder_refresh.tenant_id=json_extract(j.value,'$.tenant_id')
          AND reminder_refresh.revision=json_extract(j.value,'$.revision'))
          AND ${gate} RETURNING shipment_id`,
        ).bind(refresh, refresh, token),
      );
    }
    const refreshed = await env.DB.batch<{ shipment_id: string }>(statements);
    if (rows.results.length) result.refreshed = refreshed[refreshed.length - 1].results.length;

    const due = await env.DB.prepare(
      `SELECT r.id,r.revision FROM reminder_schedule r
      JOIN shipments s ON s.id=r.shipment_id AND s.tenant_id=r.tenant_id AND s.reminder_revision=r.revision
      JOIN tenants t ON t.id=r.tenant_id WHERE r.active=1 AND r.notify_at<=? AND t.active=1
      AND s.status NOT IN('despachado','cancelado')
      AND ((r.kind='pending' AND s.status='recibido') OR (r.kind<>'pending' AND r.target_at>?))
      ORDER BY r.notify_at,r.id LIMIT 20`,
    )
      .bind(at, at)
      .all<{ id: string; revision: number }>();
    if (due.results.length) {
      const dueJson = JSON.stringify(due.results);
      const delivered = await env.DB.batch<{ id: string }>([
        env.DB.prepare(
          `INSERT INTO notifications(id,tenant_id,shipment_id,kind,target_at,created_at,resolved_at)
          SELECT r.id,r.tenant_id,r.shipment_id,r.kind,r.target_at,?,NULL FROM reminder_schedule r
          JOIN json_each(?) j ON r.id=json_extract(j.value,'$.id') AND r.revision=json_extract(j.value,'$.revision')
          JOIN shipments s ON s.id=r.shipment_id AND s.tenant_id=r.tenant_id AND s.reminder_revision=r.revision
          JOIN tenants t ON t.id=r.tenant_id WHERE r.active=1 AND t.active=1
          AND s.status NOT IN('despachado','cancelado') AND r.notify_at<=?
          AND ((r.kind='pending' AND s.status='recibido') OR (r.kind<>'pending' AND r.target_at>?)) AND ${gate}
          ON CONFLICT(id) DO UPDATE SET resolved_at=NULL RETURNING id`,
        ).bind(at, dueJson, at, at, token),
        env.DB.prepare(
          `UPDATE reminder_schedule SET active=0 WHERE active=1
          AND id IN(SELECT json_extract(value,'$.id') FROM json_each(?)) AND EXISTS
          (SELECT 1 FROM json_each(?) j JOIN shipments s ON s.id=reminder_schedule.shipment_id
          AND s.tenant_id=reminder_schedule.tenant_id AND s.reminder_revision=reminder_schedule.revision
          JOIN notifications n ON n.id=reminder_schedule.id AND n.resolved_at IS NULL
          WHERE reminder_schedule.id=json_extract(j.value,'$.id')
          AND reminder_schedule.revision=json_extract(j.value,'$.revision')) AND ${gate}`,
        ).bind(dueJson, dueJson, token),
      ]);
      result.delivered = delivered[0].results.length;
    }
    return result;
  } finally {
    await env.DB.prepare(
      'UPDATE reminder_job_gate SET lease_token=NULL,lease_until=0 WHERE id=1 AND lease_token=?',
    )
      .bind(token)
      .run();
  }
}
