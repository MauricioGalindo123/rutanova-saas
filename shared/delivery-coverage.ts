import type { DeliveryZone } from './fulfillment';
import { findUbigeo, findUbigeoByNames, PERU_UBIGEO_DISTRICT_COUNT } from './peru-ubigeo.ts';

// The complete official snapshot plus room for the previous maximum of 100 legacy zones.
// This bound grows only when the reviewed, versioned official catalog is updated.
export const MAX_DELIVERY_ZONES = PERU_UBIGEO_DISTRICT_COUNT + 100;

// Existing configurations have no flag and remain enabled. Inactive zones retain their history.
export const deliveryZoneEnabled = (zone: { id: string; enabled?: boolean }) =>
  zone.enabled !== false;
export const enabledDeliveryZones = <T extends { id: string; enabled?: boolean }>(
  zones: readonly T[],
): T[] => zones.filter(deliveryZoneEnabled);

function reactivateZone(zone: DeliveryZone): DeliveryZone {
  if (deliveryZoneEnabled(zone)) return zone;
  const { enabled: _enabled, ...retained } = zone;
  return retained;
}

// Province of Lima only. Callao is a separate province and is never added by this preset.
// INEI, Compendio Estadístico Provincia de Lima 2018, Territorio (ubigeo 150101–150143).
// https://www.inei.gob.pe/media/MenuRecursivo/publicaciones_digitales/Est/Lib1655/libro.pdf
// Names cross-checked with PCM's territorial information and Congreso's 2025 district list.
export const LIMA_DISTRICTS = [
  'Lima',
  'Ancón',
  'Ate',
  'Barranco',
  'Breña',
  'Carabayllo',
  'Chaclacayo',
  'Chorrillos',
  'Cieneguilla',
  'Comas',
  'El Agustino',
  'Independencia',
  'Jesús María',
  'La Molina',
  'La Victoria',
  'Lince',
  'Los Olivos',
  'Lurigancho',
  'Lurín',
  'Magdalena del Mar',
  'Miraflores',
  'Pachacámac',
  'Pucusana',
  'Pueblo Libre',
  'Puente Piedra',
  'Punta Hermosa',
  'Punta Negra',
  'Rímac',
  'San Bartolo',
  'San Borja',
  'San Isidro',
  'San Juan de Lurigancho',
  'San Juan de Miraflores',
  'San Luis',
  'San Martín de Porres',
  'San Miguel',
  'Santa Anita',
  'Santa María del Mar',
  'Santa Rosa',
  'Santiago de Surco',
  'Surquillo',
  'Villa El Salvador',
  'Villa María del Triunfo',
] as const;
export const foldCoverage = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
export function coverageKey(zone: Pick<DeliveryZone, 'department' | 'province' | 'district'>) {
  return [zone.department, zone.province, zone.district].map(foldCoverage).join('|');
}
export function limaCoverage(
  existing: DeliveryZone[],
  districts: readonly string[] = LIMA_DISTRICTS,
): DeliveryZone[] {
  const selectedKeys = new Set(
    districts.map((district) => {
      if (!(LIMA_DISTRICTS as readonly string[]).includes(district))
        throw Error('Distrito de Lima no válido.');
      return coverageKey({ department: 'Lima', province: 'Lima', district });
    }),
  );
  const retained = existing.map((zone) =>
    selectedKeys.has(coverageKey(zone)) ? reactivateZone(zone) : zone,
  );
  const keys = new Set(existing.map(coverageKey));
  for (const district of districts) {
    if (!(LIMA_DISTRICTS as readonly string[]).includes(district))
      throw Error('Distrito de Lima no válido.');
    const zone = {
      id:
        'lima-' +
        String(LIMA_DISTRICTS.indexOf(district as (typeof LIMA_DISTRICTS)[number]) + 1).padStart(
          2,
          '0',
        ),
      department: 'Lima',
      province: 'Lima',
      district,
      feeCents: null,
    };
    if (!keys.has(coverageKey(zone))) {
      // Keep historical zone IDs; deterministic preset IDs never replace another region's ID.
      while (retained.some((item) => item.id === zone.id)) zone.id += '-lima';
      retained.push(zone);
      keys.add(coverageKey(zone));
    }
  }
  return retained;
}

export function coverageUbigeo(
  zone: Pick<DeliveryZone, 'department' | 'province' | 'district'> & { ubigeo?: string },
) {
  const official = findUbigeoByNames(zone);
  return official && (!zone.ubigeo || zone.ubigeo === official.code) ? official.code : undefined;
}

/** Adds/reactivates coverage; previous identifiers, labels, fees and other regions survive. */
export function addUbigeoCoverage(
  existing: DeliveryZone[],
  codes: readonly string[],
): DeliveryZone[] {
  const requested = new Set(codes);
  for (const code of requested)
    if (!findUbigeo(code)) throw Error('Selecciona un distrito válido del catálogo INEI.');
  const retained = existing.map((zone) =>
    requested.has(coverageUbigeo(zone) || '') ? reactivateZone(zone) : zone,
  );
  const known = new Set(existing.map(coverageUbigeo).filter(Boolean));
  const ids = new Set(existing.map((zone) => zone.id));
  for (const code of requested) {
    const district = findUbigeo(code);
    if (!district) throw Error('Selecciona un distrito válido del catálogo INEI.');
    if (known.has(code)) continue;
    if (retained.length >= MAX_DELIVERY_ZONES)
      throw Error('La cobertura supera el límite permitido.');
    let id = 'pe-' + code;
    // A legacy ID is never reassigned to a different place.
    while (ids.has(id)) id += '-pe';
    if (id.length > 100) throw Error('No se puede asignar un identificador a esta cobertura.');
    retained.push({
      id,
      ubigeo: code,
      department: district.department,
      province: district.province,
      district: district.district,
      feeCents: null,
    });
    known.add(code);
    ids.add(id);
  }
  return retained;
}

export function removeUbigeoCoverage(
  existing: DeliveryZone[],
  codes: readonly string[],
): DeliveryZone[] {
  const removed = new Set(codes);
  for (const code of removed)
    if (!findUbigeo(code)) throw Error('Selecciona un distrito válido del catálogo INEI.');
  return existing.map((zone) =>
    removed.has(coverageUbigeo(zone) || '') && deliveryZoneEnabled(zone)
      ? { ...zone, enabled: false }
      : zone,
  );
}
