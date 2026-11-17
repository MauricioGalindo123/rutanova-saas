// Calendar-only helpers shared by public pages and fulfillment validation.
// Keep this module independent of schemas, delivery coverage and geographic catalogs.
export const TIME_ZONE = 'America/Lima' as const;

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function formatScheduledDate(date: string | null | undefined): string {
  if (!date || !validDate(date)) return 'Sin fecha programada';
  return new Intl.DateTimeFormat('es-PE', {
    timeZone: TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date + 'T12:00:00Z'));
}
