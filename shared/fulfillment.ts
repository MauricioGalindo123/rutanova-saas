import { z } from 'zod';
import { MAX_DELIVERY_ZONES, foldCoverage } from './delivery-coverage.ts';
import { findUbigeo, findUbigeoByNames } from './peru-ubigeo.ts';
const coverageKey = (zone: { department: string; province: string; district: string }) =>
  [zone.department, zone.province, zone.district].map(foldCoverage).join('|');
export const TIME_ZONE = 'America/Lima' as const;
export const DELIVERY_COST_NOTICE =
  'Costo de delivery por confirmar. El negocio te informará el costo de entrega según tu dirección.';
export const DELIVERY_COST_PENDING = 'Costo del delivery: pendiente de confirmación por el negocio';
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export const calendarDateSchema = z
  .string()
  .refine(validDate, 'Fecha inválida. Usa una fecha real AAAA-MM-DD.');
export const scheduleSchema = z
  .object({
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .refine((v) => new Set(v).size === v.length, 'Los días no deben repetirse.'),
    timeZone: z
      .string()
      .max(80)
      .refine((v) => {
        try {
          new Intl.DateTimeFormat('es', { timeZone: v });
          return true;
        } catch {
          return false;
        }
      }, 'Zona horaria inválida.')
      .optional(),
    dispatchTime: z
      .string()
      .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Hora de salida inválida.')
      .optional(),
    cutoffTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Hora límite inválida.'),
    minLeadDays: z.number().int().min(0).max(90),
    maxAdvanceDays: z.number().int().min(1).max(365),
    allowSameDay: z.boolean(),
    blockedDates: z.array(calendarDateSchema).max(366),
    extraDates: z.array(calendarDateSchema).max(366),
    vacations: z
      .array(
        z
          .object({
            from: calendarDateSchema,
            to: calendarDateSchema,
            label: z.string().trim().max(100).optional(),
          })
          .strict()
          .refine((v) => v.from <= v.to, 'El fin de las vacaciones debe ser posterior al inicio.'),
      )
      .max(24),
  })
  .strict()
  .refine(
    (v) => v.minLeadDays <= v.maxAdvanceDays,
    'La anticipación mínima no puede superar el plazo máximo.',
  );
export type Schedule = z.infer<typeof scheduleSchema>;
export const deliveryZoneSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    department: z.string().trim().min(2).max(100),
    province: z.string().trim().min(2).max(100),
    district: z.string().trim().min(2).max(100),
    ubigeo: z
      .string()
      .regex(/^\d{6}$/, 'El ubigeo debe tener seis dígitos.')
      .optional(),
    feeCents: z.number().int().min(0).max(10000000).nullable(),
  })
  .strict()
  .superRefine((zone, ctx) => {
    if (!zone.ubigeo) return;
    const official = findUbigeo(zone.ubigeo);
    if (!official || coverageKey(zone) !== coverageKey(official))
      ctx.addIssue({
        code: 'custom',
        path: ['ubigeo'],
        message: 'El ubigeo y la ubicación deben coincidir con el catálogo oficial.',
      });
  });
export type DeliveryZone = z.infer<typeof deliveryZoneSchema>;

// Read configurations accepted by the original schema without silently dropping old coverage.
// Stronger geographic uniqueness for new/changed entries is checked with tenant context below.
function compatibleCoverageNames(zones: readonly DeliveryZone[]) {
  const groups = new Map<string, { coded: boolean; legacyKeys: Set<string> }>();
  for (const zone of zones) {
    const key = coverageKey(zone);
    const legacyKey = [zone.department, zone.province, zone.district]
      .join('|')
      .toLocaleLowerCase('es');
    const previous = groups.get(key);
    if (previous && (zone.ubigeo || previous.coded || previous.legacyKeys.has(legacyKey)))
      return false;
    if (previous) previous.legacyKeys.add(legacyKey);
    else groups.set(key, { coded: !!zone.ubigeo, legacyKeys: new Set([legacyKey]) });
  }
  return true;
}

/** Unknown legacy locations remain editable only while their ID and geography stay intact. */
export function deliveryCoverageUpdateError(
  next: readonly DeliveryZone[],
  previous: readonly DeliveryZone[],
): string | null {
  const previousById = new Map(previous.map((zone) => [zone.id, zone]));
  if (new Set(next.map((zone) => zone.id)).size !== next.length)
    return 'Identificadores de zona repetidos.';
  const preservedLegacy = (zone: DeliveryZone) => {
    const old = previousById.get(zone.id);
    return (
      !zone.ubigeo &&
      !!old &&
      !old.ubigeo &&
      old.department === zone.department &&
      old.province === zone.province &&
      old.district === zone.district
    );
  };
  const groups = new Map<string, DeliveryZone[]>();
  for (const zone of next) {
    const key = coverageKey(zone);
    const group = groups.get(key);
    if (group) group.push(zone);
    else groups.set(key, [zone]);
  }
  for (const group of groups.values())
    if (group.length > 1 && !group.every(preservedLegacy)) return 'La zona de cobertura ya existe.';
  for (const zone of next) {
    if (zone.ubigeo) {
      const official = findUbigeo(zone.ubigeo);
      if (!official || coverageKey(zone) !== coverageKey(official))
        return 'El ubigeo y la ubicación deben coincidir con el catálogo oficial.';
      continue;
    }
    const legacy = previousById.get(zone.id);
    if (
      legacy &&
      !legacy.ubigeo &&
      legacy.department === zone.department &&
      legacy.province === zone.province &&
      legacy.district === zone.district
    )
      continue;
    if (!findUbigeoByNames(zone))
      return 'Selecciona departamento, provincia y distrito del catálogo oficial para las zonas nuevas o modificadas.';
  }
  return null;
}
export function normalizeWhatsApp(countryCode: string, number: string): string {
  const code = countryCode.replace(/^\+/, '');
  if (!/^[1-9]\d{0,2}$/.test(code) || !/^\+?[0-9 ()-]+$/.test(number.trim()))
    throw new Error('Selecciona un código de país y un número válido.');
  let national = number.trim().replace(/[ ()-]/g, '');
  if (national.startsWith('+')) {
    national = national.slice(1);
    if (!national.startsWith(code))
      throw new Error('El código del número no coincide con el país seleccionado.');
    national = national.slice(code.length);
  }
  if (!/^[1-9]\d{5,13}$/.test(national))
    throw new Error('Ingresa el número sin cero inicial ni código de país.');
  if (code === '51' && !(/^[1-8]\d{7}$/.test(national) || /^9\d{8}$/.test(national)))
    throw new Error(
      'Para Perú usa 9 dígitos de celular (inicia en 9) u 8 de teléfono fijo, sin +51.',
    );
  const full = code + national;
  if (!/^[1-9]\d{7,14}$/.test(full))
    throw new Error('El número internacional debe tener entre 8 y 15 dígitos.');
  return full;
}
export const fulfillmentSchema = z
  .object({
    whatsapp: z
      .object({
        enabled: z.boolean(),
        countryCode: z.string().regex(/^[1-9]\d{0,2}$/),
        number: z.string().trim().max(30),
      })
      .strict()
      .superRefine((v, ctx) => {
        if (v.enabled || v.number) {
          try {
            normalizeWhatsApp(v.countryCode, v.number);
          } catch (e) {
            ctx.addIssue({ code: 'custom', message: (e as Error).message, path: ['number'] });
          }
        }
      }),
    dispatchSchedule: scheduleSchema,
    delivery: z
      .object({
        enabled: z.boolean(),
        flatRate: z
          .object({
            enabled: z.boolean(),
            feeCents: z.number().int().min(0).max(10000000).nullable(),
          })
          .strict()
          .optional(),
        zones: z
          .array(deliveryZoneSchema)
          .max(MAX_DELIVERY_ZONES)
          .refine(
            (zones) => new Set(zones.map((z) => z.id)).size === zones.length,
            'Identificadores de zona repetidos.',
          )
          .refine(compatibleCoverageNames, 'La zona de cobertura ya existe.')
          .refine((zones) => {
            const codes = zones.flatMap((zone) => (zone.ubigeo ? [zone.ubigeo] : []));
            return new Set(codes).size === codes.length;
          }, 'El ubigeo de cobertura ya existe.'),
        schedule: scheduleSchema,
      })
      .strict()
      .refine(
        (v) => !v.enabled || v.zones.length > 0,
        'Agrega al menos una zona para habilitar delivery.',
      )
      .refine(
        (v) => !v.flatRate?.enabled || v.flatRate.feeCents !== null,
        'Completa el importe de la tarifa plana.',
      ),
  })
  .strict();
export type FulfillmentSettings = z.infer<typeof fulfillmentSchema>;
// Public coverage never includes the business's internal delivery fees.
export type PublicFulfillmentSettings = Omit<FulfillmentSettings, 'delivery'> & {
  delivery: Omit<FulfillmentSettings['delivery'], 'zones' | 'flatRate'> & {
    zones: Omit<DeliveryZone, 'feeCents'>[];
  };
};
export function deliveryFee(
  delivery: FulfillmentSettings['delivery'],
  zone: DeliveryZone,
): number | null {
  return delivery.flatRate?.enabled ? delivery.flatRate.feeCents : zone.feeCents;
}
export function defaultSchedule(): Schedule {
  return {
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    cutoffTime: '23:59',
    minLeadDays: 0,
    maxAdvanceDays: 90,
    allowSameDay: true,
    blockedDates: [],
    extraDates: [],
    vacations: [],
  };
}
export function defaultFulfillment(): FulfillmentSettings {
  return {
    whatsapp: { enabled: false, countryCode: '51', number: '' },
    dispatchSchedule: defaultSchedule(),
    delivery: { enabled: false, zones: [], schedule: defaultSchedule() },
  };
}
const clockFormats = new Map<string, Intl.DateTimeFormat>();
export function limaNow(
  now: Date = new Date(),
  timeZone: string = TIME_ZONE,
): { date: string; minuteOfDay: number } {
  let formatter = clockFormats.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    if (clockFormats.size >= 32) clockFormats.clear();
    clockFormats.set(timeZone, formatter);
  }
  const p = formatter.formatToParts(now);
  const part = (type: string) => p.find((x) => x.type === type)!.value;
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    minuteOfDay: Number(part('hour')) * 60 + Number(part('minute')),
  };
}
export function availability(
  schedule: Schedule,
  date: string,
  now: Date = new Date(),
): { available: boolean; reason: string } {
  const no = (reason: string) => ({ available: false, reason });
  if (!validDate(date)) return no('La fecha no es válida.');
  const clock = limaNow(now, schedule.timeZone || TIME_ZONE);
  const days = Math.round(
    (Date.parse(date + 'T12:00:00Z') - Date.parse(clock.date + 'T12:00:00Z')) / 86400000,
  );
  if (days < 0) return no('No se permiten fechas pasadas.');
  if (days > schedule.maxAdvanceDays)
    return no(`Solo puedes programar hasta ${schedule.maxAdvanceDays} días de anticipación.`);
  if (days < schedule.minLeadDays)
    return no(`Se requieren ${schedule.minLeadDays} días calendario de anticipación.`);
  if (days === 0) {
    if (!schedule.allowSameDay) return no('Este negocio no admite despachos del mismo día.');
    const [h, m] = schedule.cutoffTime.split(':').map(Number);
    if (clock.minuteOfDay >= h * 60 + m)
      return no(
        `La hora límite de hoy (${schedule.cutoffTime}, ${!schedule.timeZone || schedule.timeZone === TIME_ZONE ? 'Lima' : schedule.timeZone}) ya pasó.`,
      );
  }
  if (schedule.extraDates.includes(date))
    return { available: true, reason: 'Fecha habilitada excepcionalmente.' };
  if (schedule.blockedDates.includes(date)) return no('El negocio bloqueó esta fecha.');
  if (schedule.vacations.some((v) => v.from <= date && date <= v.to))
    return no('El negocio no atiende en esta fecha.');
  const weekday = new Date(date + 'T12:00:00Z').getUTCDay() || 7;
  if (!schedule.weekdays.includes(weekday))
    return no('El negocio no realiza despachos este día de la semana.');
  return { available: true, reason: 'Fecha disponible.' };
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
export interface SummaryShipment {
  reference: string;
  recipientName: string;
  phone: string;
  deliveryMethod?: string;
  carrierName?: string | null;
  agencyName?: string | null;
  department: string;
  province: string;
  district: string;
  scheduledDate?: string | null;
  status: string;
}
export function buildShipmentSummary(tenantName: string, s: SummaryShipment): string {
  const labels: Record<string, string> = {
    recibido: 'Recibido',
    preparacion: 'En preparación',
    empaquetado: 'Empaquetado',
    despachado: 'Despachado',
    cancelado: 'Cancelado',
  };
  const delivery = s.deliveryMethod === 'delivery';
  return [
    'RUTANOVA — REGISTRO DE ENVÍO',
    '',
    `Empresa: ${tenantName}`,
    `Código: ${s.reference}`,
    `Cliente: ${s.recipientName}`,
    `Teléfono: ${s.phone}`,
    `Método: ${delivery ? 'Delivery propio' : s.carrierName || 'Envío por agencia'}`,
    `Departamento: ${s.department}`,
    `Provincia: ${s.province}`,
    `Distrito: ${s.district}`,
    delivery ? `Zona de entrega: ${s.district}` : `Agencia: ${s.agencyName || 'Sin agencia'}`,
    ...(delivery ? [DELIVERY_COST_PENDING] : []),
    `${delivery ? 'Entrega programada (sujeta a confirmación)' : 'Fecha de despacho a la transportista'}: ${formatScheduledDate(s.scheduledDate)}`,
    `Estado: ${labels[s.status] || s.status}`,
    '',
    'Los datos del envío han sido registrados en RutaNova.',
    'El mensaje debe enviarse manualmente en WhatsApp.',
  ].join('\n');
}
export function buildWhatsAppUrl(countryCode: string, number: string, message: string): string {
  return `https://wa.me/${normalizeWhatsApp(countryCode, number)}?text=${encodeURIComponent(message)}`;
}
