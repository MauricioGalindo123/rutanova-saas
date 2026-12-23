import { z } from 'zod';
import { MAX_DELIVERY_ZONES, foldCoverage, deliveryZoneEnabled } from './delivery-coverage.ts';
export { deliveryZoneEnabled, enabledDeliveryZones } from './delivery-coverage.ts';
import { findUbigeo, findUbigeoByNames } from './peru-ubigeo.ts';
import { TIME_ZONE, validDate, formatScheduledDate } from './calendar-date.ts';
export { TIME_ZONE, validDate, formatScheduledDate } from './calendar-date.ts';
const coverageKey = (zone: { department: string; province: string; district: string }) =>
  [zone.department, zone.province, zone.district].map(foldCoverage).join('|');
export const DELIVERY_COST_NOTICE =
  'Costo de delivery por confirmar. El negocio te informará el costo de entrega según tu dirección.';
export const DELIVERY_COST_PENDING = 'Costo del delivery: pendiente de confirmación por el negocio';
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
export type AgencyPickupStatus = 'confirmed' | 'unavailable' | 'unknown';
// Accept the preference stored by the previous editor when loading or saving older tenants.
const agencyPickupUnknownSchema = z
  .object({ shalom: z.boolean().default(false), olva: z.boolean().default(false) })
  .strict();
export const deliveryZoneSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    department: z.string().trim().min(2).max(100),
    province: z.string().trim().min(2).max(100),
    district: z.string().trim().min(2).max(100),
    enabled: z.boolean().optional(),
    ubigeo: z
      .string()
      .regex(/^\d{6}$/, 'El ubigeo debe tener seis dígitos.')
      .optional(),
    feeCents: z.number().int().min(0).max(10000000).nullable(),
    publicFeeCents: z.number().int().min(0).max(10000000).nullable().optional(),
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
const deliveryClock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const deliveryHoursSchema = z
  .object({ start: deliveryClock, end: deliveryClock })
  .strict()
  .refine(({ start, end }) => start < end, 'La hora final debe ser posterior a la inicial.');
export type DeliveryHours = z.infer<typeof deliveryHoursSchema>;
export const DELIVERY_COVERAGE_NAME_MAX_LENGTH = 80;

const fulfillmentSettingsSchema = z
  .object({
    agencyPickupUnknown: agencyPickupUnknownSchema.optional(),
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
        pricingMode: z.enum(['pending', 'flat', 'district']).optional(),
        coverageName: z
          .string()
          .trim()
          .max(DELIVERY_COVERAGE_NAME_MAX_LENGTH)
          .regex(/^[^\u0000-\u001f\u007f]*$/, 'Escribe el nombre en una sola línea.')
          .optional(),
        deliveryMessage: z.string().trim().max(300).optional(),
        deliveryWindow: z
          .object({
            start: deliveryClock,
            end: deliveryClock,
            published: z.boolean(),
          })
          .strict()
          .refine(({ start, end }) => start < end, 'La hora final debe ser posterior a la inicial.')
          .optional(),
        flatRate: z
          .object({
            enabled: z.boolean(),
            feeCents: z.number().int().min(0).max(10000000).nullable(),
            publicFeeCents: z.number().int().min(0).max(10000000).nullable().optional(),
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
        (v) => !v.enabled || v.zones.some(deliveryZoneEnabled),
        'Habilita al menos una zona para activar delivery.',
      )
      .superRefine((delivery, ctx) => {
        if (
          (delivery.pricingMode === 'flat' &&
            delivery.enabled &&
            delivery.flatRate?.publicFeeCents == null) ||
          (delivery.pricingMode === undefined &&
            delivery.flatRate?.enabled &&
            delivery.flatRate.feeCents === null)
        )
          ctx.addIssue({
            code: 'custom',
            path: ['flatRate', delivery.pricingMode === 'flat' ? 'publicFeeCents' : 'feeCents'],
            message: 'Completa el importe de la tarifa plana.',
          });
        if (delivery.enabled && delivery.pricingMode === 'district')
          delivery.zones.forEach((zone, index) => {
            if (deliveryZoneEnabled(zone) && zone.publicFeeCents == null)
              ctx.addIssue({
                code: 'custom',
                path: ['zones', index, 'publicFeeCents'],
                message:
                  'Completa el precio de delivery para ' +
                  zone.district +
                  ', ' +
                  zone.province +
                  '.',
              });
          });
      }),
  })
  .strict();
// Older tenants may have a single saved dispatch calendar. Seed only a missing
// delivery calendar from it; already independent calendars retain their values.
// This normalizes reads/updates without writing tenants or historical orders.
export const fulfillmentSchema = z.preprocess((input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const settings = input as Record<string, unknown>;
  const delivery = settings.delivery;
  if (
    !settings.dispatchSchedule ||
    !delivery ||
    typeof delivery !== 'object' ||
    Array.isArray(delivery) ||
    Object.hasOwn(delivery, 'schedule')
  )
    return input;
  return { ...settings, delivery: { ...delivery, schedule: settings.dispatchSchedule } };
}, fulfillmentSettingsSchema);
export type FulfillmentSettings = z.infer<typeof fulfillmentSchema>;
export type DeliverySettings = FulfillmentSettings['delivery'];
export interface DeliveryPresentation {
  coverageName?: string;
  message?: string;
  hours?: DeliveryHours;
}
// Public coverage never includes the business's internal delivery fees.
export type PublicFulfillmentSettings = Omit<FulfillmentSettings, 'delivery'> & {
  delivery: Pick<DeliverySettings, 'enabled' | 'schedule'> & {
    zones: (Omit<DeliveryZone, 'feeCents' | 'enabled' | 'publicFeeCents'> & {
      publicFeeCents?: number;
    })[];
    presentation?: DeliveryPresentation;
  };
};
export function publicDeliveryZones(
  zones: readonly DeliveryZone[],
  delivery?: DeliverySettings,
): PublicFulfillmentSettings['delivery']['zones'] {
  return zones.filter(deliveryZoneEnabled).map((zone) => {
    const {
      feeCents: _feeCents,
      enabled: _enabled,
      publicFeeCents: _configuredFee,
      ...publicZone
    } = zone;
    const fee = delivery ? publicDeliveryFee(delivery, zone) : null;
    return fee === null ? publicZone : { ...publicZone, publicFeeCents: fee };
  });
}
export function deliveryCoverageLabel(
  zones: readonly Pick<DeliveryZone, 'department' | 'province' | 'district'>[],
): string {
  if (!zones.length) return '';
  const display = (value: string) =>
    value
      .toLocaleLowerCase('es-PE')
      .replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toLocaleUpperCase('es-PE'));
  if (zones.length === 1) return display(zones[0].district);
  const departments = [
    ...new Map(zones.map((z) => [foldCoverage(z.department), z.department])).values(),
  ];
  if (departments.length > 2)
    return zones.length + ' distritos en ' + departments.length + ' departamentos';
  if (departments.length === 2) return 'Distritos de ' + departments.map(display).join(' y ');
  const provinces = new Set(zones.map((z) => foldCoverage(z.province)));
  return (
    zones.length +
    ' distritos de ' +
    display(provinces.size === 1 ? zones[0].province : departments[0])
  );
}
export function publicDeliveryFee(delivery: DeliverySettings, zone: DeliveryZone): number | null {
  if (delivery.pricingMode === 'flat') return delivery.flatRate?.publicFeeCents ?? null;
  if (delivery.pricingMode === 'district') return zone.publicFeeCents ?? null;
  return null;
}
export function deliveryPresentation(delivery: DeliverySettings): DeliveryPresentation {
  const window = delivery.deliveryWindow;
  return {
    ...(delivery.coverageName?.trim() ? { coverageName: delivery.coverageName.trim() } : {}),
    ...(delivery.deliveryMessage ? { message: delivery.deliveryMessage.trim() } : {}),
    ...(window?.published && window.start < window.end
      ? { hours: { start: window.start, end: window.end } }
      : {}),
  };
}
export function deliveryCostLabel(fee?: number | null) {
  return fee == null
    ? DELIVERY_COST_PENDING
    : fee === 0
      ? 'Delivery gratis'
      : 'Costo de entrega: S/ ' + (fee / 100).toFixed(2);
}
export function deliveryTimeLabel(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  return (
    (hour % 12 || 12) + ':' + String(minute).padStart(2, '0') + (hour < 12 ? ' a. m.' : ' p. m.')
  );
}
export function deliveryHoursLabel(hours: DeliveryHours): string {
  return deliveryTimeLabel(hours.start) + ' a ' + deliveryTimeLabel(hours.end);
}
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
export interface SummaryShipment {
  reference: string;
  recipientName: string;
  phone: string;
  documentType?: string | null;
  documentNumber?: string | null;
  deliveryMethod?: string;
  carrierName?: string | null;
  agencyName?: string | null;
  department: string;
  province: string;
  district: string;
  scheduledDate?: string | null;
  deliveryAddress?: string | null;
  deliveryReference?: string | null;
  deliveryPublicFeeCents?: number | null;
  deliveryPublicHours?: DeliveryHours;
  status: string;
}
export function shortShipmentDate(date?: string | null): string {
  if (!date || !validDate(date)) return 'Fecha por confirmar';
  // A scheduled date is a Peru calendar day, never a browser-local timestamp.
  const day = new Date(date + 'T12:00:00Z');
  const weekday = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    timeZone: TIME_ZONE,
  }).format(day);
  return `${weekday} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
}
export function buildShipmentSummary(_tenantName: string, s: SummaryShipment): string {
  const text = (value?: string | null) => (value || '').trim().replace(/[\r\n]+/g, ' ');
  const delivery = s.deliveryMethod === 'delivery';
  const carrier = /marvisur/i.test(s.carrierName || '')
    ? 'Marvisur'
    : /shalom/i.test(s.carrierName || '')
      ? 'Shalom'
      : /olva/i.test(s.carrierName || '')
        ? 'Olva Courier'
        : text(s.carrierName) || 'Agencia';
  const destination = [s.district, s.province, s.department]
    .map(text)
    .filter(
      (value, index, values) =>
        value &&
        !values
          .slice(0, index)
          .some(
            (previous) => previous.toLocaleLowerCase('es-PE') === value.toLocaleLowerCase('es-PE'),
          ),
    )
    .join(' · ');
  return [
    `📦 NUEVO ENVÍO (${delivery ? 'DELIVERY' : carrier.toLocaleUpperCase('es-PE')})`,
    `👤 ${text(s.recipientName)}`,
    `📱 ${text(s.phone)}`,
    ...(!delivery && text(s.documentNumber)
      ? [`🪪 ${text(s.documentType).toUpperCase() || 'Documento'}: ${text(s.documentNumber)}`]
      : []),
    `📍 ${delivery ? text(s.district) : destination}`,
    ...(delivery
      ? [
          ...(text(s.deliveryAddress) ? [`🏠 ${text(s.deliveryAddress)}`] : []),
          ...(text(s.deliveryReference) ? [`🗺️ Ref: ${text(s.deliveryReference)}`] : []),
        ]
      : [`🏢 Agencia: ${text(s.agencyName) || 'Por confirmar'}`]),
    `🚚 ${delivery ? 'Delivery' : carrier}`,
    ...(delivery && s.deliveryPublicFeeCents != null
      ? [deliveryCostLabel(s.deliveryPublicFeeCents)]
      : []),
    `📅 ${shortShipmentDate(s.scheduledDate)}`,
    ...(delivery && s.deliveryPublicHours
      ? [`🕒 Horario aproximado de entrega: ${deliveryHoursLabel(s.deliveryPublicHours)}`]
      : []),
  ].join('\n');
}
export function buildWhatsAppUrl(countryCode: string, number: string, message: string): string {
  return `https://wa.me/${normalizeWhatsApp(countryCode, number)}?text=${encodeURIComponent(message)}`;
}

/** Opens the recipient's own chat with an editable, unsent message. */
export function buyerWhatsAppUrl(tenantName: string, s: SummaryShipment): string | null {
  const raw = s.phone.trim();
  if (!/^\+?[0-9 ()-]+$/.test(raw)) return null;
  const number = raw.replace(/[ ()-]/g, '');
  const international = number.startsWith('+') || number.startsWith('00');
  let destination: string;
  try {
    if (international) {
      destination = number.replace(/^(?:\+|00)/, '');
      if (!/^[1-9]\d{7,14}$/.test(destination)) return null;
      if (destination.startsWith('51')) destination = normalizeWhatsApp('51', '+' + destination);
    } else {
      destination = normalizeWhatsApp(
        '51',
        /^51(?:9\d{8}|[1-8]\d{7})$/.test(number) ? '+' + number : number,
      );
    }
  } catch {
    return null;
  }

  const text = (value?: string | null) => (value || '').trim().replace(/\s+/g, ' ');
  const name = text(s.recipientName).split(' ')[0];
  const business = text(tenantName);
  const delivery = s.deliveryMethod === 'delivery';
  const carrier = text(s.carrierName);
  const location = text(delivery ? s.district : s.agencyName);
  const date = s.scheduledDate;
  const message = [
    name ? `¡Hola, ${name}! 👋` : '¡Hola! 👋',
    business
      ? `Te contactamos de parte de ${business} para confirmar tu envío.`
      : 'Te contactamos para confirmar tu envío.',
    ...(text(s.reference) ? [`📦 Pedido: ${text(s.reference)}`] : []),
    ...(delivery ? ['🚚 Delivery'] : carrier ? [`🚚 Courier: ${carrier}`] : []),
    ...(location ? [`📍 ${delivery ? 'Distrito' : 'Agencia'}: ${location}`] : []),
    ...(date && validDate(date)
      ? [`📅 ${delivery ? 'Entrega' : 'Despacho'}: ${formatScheduledDate(date)}`]
      : []),
    ...(delivery && s.deliveryPublicHours
      ? [`🕒 Horario: ${deliveryHoursLabel(s.deliveryPublicHours)}`]
      : []),
    '¡Gracias por tu compra!',
  ].join('\n');
  return `https://wa.me/${destination}?text=${encodeURIComponent(message)}`;
}
