export interface Coordinates {
  latitude: number;
  longitude: number;
}
export function validCoordinates(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}
/** Great-circle distance using the mean Earth radius; not a road or travel distance. */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  if (!validCoordinates(a.latitude, a.longitude) || !validCoordinates(b.latitude, b.longitude))
    throw new RangeError('INVALID_COORDINATES');
  const radians = Math.PI / 180;
  const sinLatitude = Math.sin(((b.latitude - a.latitude) * radians) / 2);
  const sinLongitude = Math.sin(((b.longitude - a.longitude) * radians) / 2);
  const central =
    sinLatitude * sinLatitude +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * sinLongitude * sinLongitude;
  return (
    6371.0088 *
    2 *
    Math.atan2(Math.sqrt(Math.max(0, Math.min(1, central))), Math.sqrt(Math.max(0, 1 - central)))
  );
}
export function rankAgenciesByDistance<
  T extends { id: unknown; name: unknown; latitude?: unknown; longitude?: unknown },
>(rows: T[], origin: Coordinates) {
  if (!validCoordinates(origin.latitude, origin.longitude))
    throw new RangeError('INVALID_COORDINATES');
  return rows
    .map((row) => ({
      ...row,
      distanceKm: validCoordinates(row.latitude, row.longitude)
        ? haversineKm(origin, {
            latitude: row.latitude as number,
            longitude: row.longitude as number,
          })
        : null,
    }))
    .sort((a, b) =>
      a.distanceKm === null && b.distanceKm !== null
        ? 1
        : b.distanceKm === null && a.distanceKm !== null
          ? -1
          : (a.distanceKm !== null && b.distanceKm !== null ? a.distanceKm - b.distanceKm : 0) ||
            String(a.name).localeCompare(String(b.name), 'es') ||
            String(a.id).localeCompare(String(b.id), 'es'),
    );
}
