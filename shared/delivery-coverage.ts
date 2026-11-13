import type { DeliveryZone } from './fulfillment';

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
  value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
export function coverageKey(zone: Pick<DeliveryZone, 'department' | 'province' | 'district'>) {
  return [zone.department, zone.province, zone.district].map(foldCoverage).join('|');
}
export function limaCoverage(
  existing: DeliveryZone[],
  districts: readonly string[] = LIMA_DISTRICTS,
): DeliveryZone[] {
  const retained = [...existing];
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
