export interface DirectBudgetApproval {
  id: string;
  remaining: number;
  checkedAt: string;
  reference: string;
}
export type DirectQuotaCode =
  | 'DIRECT_BUDGET_UNCONFIRMED'
  | 'DIRECT_BUDGET_EXHAUSTED'
  | 'DIRECT_RATE_LIMITED'
  | 'DIRECT_BUDGET_REVIEW_REQUIRED';
export class DirectQuotaError extends Error {
  readonly code: DirectQuotaCode;
  readonly retryAfterSeconds: number;
  constructor(code: DirectQuotaCode, retryAfterSeconds = 0) {
    super(code);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
const approvalLifetime = 24 * 60 * 60 * 1000;
function validateApproval(approval: DirectBudgetApproval, now: number) {
  const checked = Date.parse(approval?.checkedAt);
  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    !approval ||
    typeof approval.id !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/.test(approval.id) ||
    !Number.isSafeInteger(approval.remaining) ||
    approval.remaining < 1 ||
    typeof approval.checkedAt !== 'string' ||
    !Number.isFinite(checked) ||
    checked > now ||
    now - checked > approvalLifetime ||
    typeof approval.reference !== 'string' ||
    approval.reference.trim().length < 10 ||
    approval.reference.length > 300 ||
    /[\u0000-\u001f\u007f]/.test(approval.reference)
  )
    throw new DirectQuotaError('DIRECT_BUDGET_UNCONFIRMED');
  return checked;
}
async function approvalHash(approval: DirectBudgetApproval, checked: number) {
  const data = JSON.stringify([
    approval.id,
    approval.remaining,
    checked,
    approval.reference.trim(),
  ]);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}
async function retryDelay(DB: D1Database, now: number) {
  try {
    const gate = await DB.prepare(
      'SELECT window_started_at,window_used,cooldown_until FROM tracking_direct_gate WHERE id=1',
    ).first<{ window_started_at: number; window_used: number; cooldown_until: number }>();
    const recent = await DB.prepare(
      'SELECT min(occurred_at) AS oldest,count(*) AS n FROM tracking_direct_attempts WHERE occurred_at>?',
    )
      .bind(now - 60000)
      .first<{ oldest: number | null; n: number }>();
    const until = Math.max(
      gate?.cooldown_until || 0,
      (recent?.n || 0) >= 20 ? (recent?.oldest || 0) + 60000 : 0,
      (gate?.window_started_at || 0) > now ? gate?.window_started_at || 0 : 0,
    );
    return Math.max(1, Math.min(3600, Math.ceil((until - now) / 1000)));
  } catch {
    return 60;
  }
}
/** Reserves a provider attempt BEFORE its HTTP call. There is deliberately no refund/reset API. */
export async function reserveDirectRequest(
  DB: D1Database,
  approval: DirectBudgetApproval,
  now = Date.now(),
): Promise<void> {
  const checked = validateApproval(approval, now);
  const hash = await approvalHash(approval, checked);
  try {
    await DB.batch([
      DB.prepare(
        'INSERT INTO tracking_direct_budget(id,approval_id,approval_hash,approved_remaining,balance_checked_at,approval_reference,max_requests) VALUES(1,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
      ).bind(
        approval.id,
        hash,
        approval.remaining,
        checked,
        approval.reference.trim(),
        Math.min(50, approval.remaining),
      ),
      DB.prepare(
        'INSERT INTO tracking_direct_attempts(id,approval_id,approval_hash,occurred_at) VALUES(?,?,?,?)',
      ).bind(crypto.randomUUID(), approval.id, hash, now),
    ]);
  } catch (error) {
    // Emit only stable codes. SQLite/provider messages are never forwarded to clients.
    const message = error instanceof Error ? error.message : '';
    const codes: DirectQuotaCode[] = [
      'DIRECT_BUDGET_REVIEW_REQUIRED',
      'DIRECT_BUDGET_EXHAUSTED',
      'DIRECT_RATE_LIMITED',
      'DIRECT_BUDGET_UNCONFIRMED',
    ];
    const code = codes.find((value) => message.includes(value)) || 'DIRECT_BUDGET_UNCONFIRMED';
    throw new DirectQuotaError(
      code,
      code === 'DIRECT_RATE_LIMITED' ? await retryDelay(DB, now) : 0,
    );
  }
}
/** A provider 429 blocks all businesses. Invalid durations conservatively use 30 seconds. */
export async function directQuotaCooldown(
  DB: D1Database,
  seconds: number,
  now = Date.now(),
): Promise<void> {
  if (!Number.isSafeInteger(now) || now < 0)
    throw new DirectQuotaError('DIRECT_BUDGET_UNCONFIRMED');
  const duration =
    Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.min(3600, Math.ceil(seconds))) : 30;
  try {
    await DB.prepare(
      'UPDATE tracking_direct_gate SET cooldown_until=max(cooldown_until,?) WHERE id=1',
    )
      .bind(now + duration * 1000)
      .run();
  } catch {
    throw new DirectQuotaError('DIRECT_BUDGET_UNCONFIRMED');
  }
}
