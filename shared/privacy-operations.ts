export const privacyResponseBusinessDays: Record<string, number> = {
  information: 8,
  access: 20,
  rectification: 10,
  erasure: 10,
  objection: 10,
};

// Conservative initial reminder. An administrator confirms local holidays and legal exceptions.
// The day of receipt is excluded; dates use Peru's civil calendar (UTC-5).
export function privacyDeadline(receivedAt: string, type: string) {
  const received = new Date(receivedAt);
  if (!Number.isFinite(received.getTime()) || !privacyResponseBusinessDays[type]) return null;
  const peru = new Date(received.getTime() - 5 * 3600000);
  const date = new Date(Date.UTC(peru.getUTCFullYear(), peru.getUTCMonth(), peru.getUTCDate()));
  let remaining = privacyResponseBusinessDays[type];
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6) remaining--;
  }
  return date.toISOString().slice(0, 10);
}

export function validPrivacyDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
  );
}
