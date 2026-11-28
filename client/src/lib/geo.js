/** Great-circle distance helpers used by the location features. */

const R = 6371; // Earth radius in km
const toRad = (deg) => (deg * Math.PI) / 180;

/** Haversine distance between two { lat, lng } points, in kilometres. */
export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Closest known city (from the /meta list) to a { lat, lng } point. */
export function nearestCity(cities = [], point) {
  let best = null;
  for (const c of cities) {
    if (c.lat == null || c.lng == null) continue;
    const distanceKm = haversineKm(point, { lat: c.lat, lng: c.lng });
    if (!best || distanceKm < best.distanceKm) best = { city: c.city, distanceKm };
  }
  return best;
}
