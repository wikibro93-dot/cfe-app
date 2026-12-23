export function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getBoundingBox(
  lat: number,
  lon: number,
  radiusKm: number
): { minLat: number; maxLat: number; minLon: number; maxLon: number } {
  const latDelta = radiusKm / 111;
  const lonDelta = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
  return {
    minLat: lat - latDelta,
    maxLat: lat + latDelta,
    minLon: lon - lonDelta,
    maxLon: lon + lonDelta,
  };
}

export async function reverseGeocode(lat: number, lon: number): Promise<{ city: string; country: string }> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`,
      { headers: { "User-Agent": "CommunityFoodExchange/1.0" } }
    );
    const data = await res.json();
    return {
      city: data.address?.city || data.address?.town || data.address?.village || "Unknown",
      country: data.address?.country || "Unknown",
    };
  } catch {
    return { city: "Unknown", country: "Unknown" };
  }
}

/**
 * Distance display (P4).
 *
 * Dish cards and the dish detail page show how far a dish is from the
 * viewer as "X km away". The distance is computed from the viewer's
 * location when granted (geolocation) and falls back to the viewer's saved
 * area; when neither is available the distance is hidden, never an error.
 * Only the distance is shown — never the exact address or exact pin.
 */

/** A geographic point (latitude / longitude in decimal degrees). */
export type GeoPoint = { lat: number; lng: number };

/** A viewer profile location, as stored on the user record. */
export type SavedArea = { latitude?: number | null; longitude?: number | null };

/**
 * Format a distance in kilometres for display: whole metres under 1 km,
 * one decimal place in kilometres above ("500 m away" / "2.3 km away").
 */
export function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m away`;
  }
  return `${distanceKm.toFixed(1)} km away`;
}

/**
 * Resolve the viewer's location: the granted geolocation first, then the
 * saved area on their profile. Returns null when neither is available, so
 * callers hide the distance instead of showing an error.
 */
export function resolveViewerLocation(
  userLocation: GeoPoint | null | undefined,
  user?: SavedArea | null
): GeoPoint | null {
  if (userLocation) return userLocation;
  if (typeof user?.latitude === "number" && typeof user?.longitude === "number") {
    return { lat: user.latitude, lng: user.longitude };
  }
  return null;
}

/**
 * Haversine distance in kilometres from the viewer to a dish, or null when
 * the viewer's location or the dish coordinates are not available.
 */
export function distanceFromViewer(
  viewerLocation: GeoPoint | null | undefined,
  dishLatitude: number | null | undefined,
  dishLongitude: number | null | undefined
): number | null {
  if (!viewerLocation) return null;
  if (dishLatitude === undefined || dishLatitude === null) return null;
  if (dishLongitude === undefined || dishLongitude === null) return null;
  return haversineDistance(
    viewerLocation.lat,
    viewerLocation.lng,
    dishLatitude,
    dishLongitude
  );
}
