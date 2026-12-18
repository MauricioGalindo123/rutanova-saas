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

export function generalReportFilename(
  contentDisposition?: string | null,
  now: Date = new Date(),
): string {
  const provided = contentDisposition?.match(
    /filename="(ReporteGeneral_\d{4}-\d{2}-\d{2}\.xlsx)"/,
  )?.[1];
  if (provided) return provided;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
  return `ReporteGeneral_${part('year')}-${part('month')}-${part('day')}.xlsx`;
}
