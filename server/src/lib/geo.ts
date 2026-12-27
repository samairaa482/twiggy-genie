export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Simulated urban delivery scooter speed: ~18 km/h (~3.33 min/km) + 3 min pickup buffer.
 * Capped for sane display inside city; honest large value if cross-city.
 */
export function estimateTravelMinutes(distanceKm: number): number {
  const raw = Math.round(3 + distanceKm * 3.0);
  return Math.max(4, raw);
}

/**
 * Required formula: Delivery ETA = prep_minutes + travel time from restaurant lat/lng to user address.
 */
export function calculateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.round(prepMinutes) + estimateTravelMinutes(distanceKm);
}
