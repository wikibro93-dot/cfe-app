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
 * Reverse-geocode a point to a human-readable address line, for filling the
 * address field after a live-location or map-tap pick. Returns null when the
 * lookup fails so the caller's typed address is never clobbered.
 */
export async function reverseGeocodeAddress(lat: number, lon: number): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2`,
      { headers: { "User-Agent": "CommunityFoodExchange/1.0" } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data.display_name === "string" && data.display_name.trim()
      ? data.display_name
      : null;
  } catch {
    return null;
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

export const haversineKm = haversineDistance;

/** Lahore city centre — used only as a last-resort viewer fallback. */
export const LAHORE_FALLBACK = { latitude: 31.5204, longitude: 74.3587 };
export const LAHORE_FALLBACK_LABEL = "Lahore city centre";

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return "";
  if (km < 1) return `${Math.max(0, Math.round(km * 100) / 100)} km away`;
  if (km < 10) return `${Math.round(km * 10) / 10} km away`;
  return `${Math.round(km)} km away`;
}

export function distanceFromViewer(
  dish: { latitude: number | null | undefined; longitude: number | null | undefined },
  viewerLocation: { latitude: number; longitude: number } | null | undefined
): number | null {
  if (!dish.latitude || !dish.longitude) return null;
  if (!viewerLocation) return null;
  return haversineKm(dish.latitude, dish.longitude, viewerLocation.latitude, viewerLocation.longitude);
}

export type ViewerLocationSource = "device" | "profile" | "fallback";

export function resolveViewerLocation(args: {
  userLocation: { latitude: number; longitude: number } | null;
  profileLocation: { latitude?: number | null; longitude?: number | null } | null;
}): { latitude: number; longitude: number; source: ViewerLocationSource } {
  if (args.userLocation) {
    return { latitude: args.userLocation.latitude, longitude: args.userLocation.longitude, source: "device" };
  }
  if (args.profileLocation) {
    return {
      latitude: args.profileLocation.latitude ?? LAHORE_FALLBACK.latitude,
      longitude: args.profileLocation.longitude ?? LAHORE_FALLBACK.longitude,
      source: "profile",
    };
  }
  return { latitude: LAHORE_FALLBACK.latitude, longitude: LAHORE_FALLBACK.longitude, source: "fallback" };
}

// Round to ~1.1 km so the exact pickup point stays private on public pages.
export function approximateCoordinate(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

export function approxLatLng(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): { latitude: number | null; longitude: number | null } {
  return {
    latitude: approximateCoordinate(latitude),
    longitude: approximateCoordinate(longitude),
  };
}

/**
 * Geocode candidates for a typed address, longest first.
 *
 * A normal house/street address such as "TEST - Street 1, Gulberg III,
 * Lahore" does not resolve as a whole in Nominatim, so the lookup retries
 * with progressively shorter suffixes (dropping leading comma-separated
 * tokens, and a leading "LABEL - " prefix such as "TEST - ") until one
 * resolves. The full address is always tried first.
 */
export function addressGeocodeCandidates(address: string): string[] {
  const candidates: string[] = [];
  const push = (value: string) => {
    const trimmed = value.trim();
    if (trimmed && !candidates.includes(trimmed)) candidates.push(trimmed);
  };
  push(address);
  const prefixMatch = address.match(/^([A-Za-z]+)\s*[-\u2013\u2014]\s+(.+)$/);
  const withoutPrefix = prefixMatch ? prefixMatch[2] : address;
  push(withoutPrefix);
  const parts = withoutPrefix
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    push(parts.slice(i).join(", "));
  }
  if (parts.length <= 1) {
    const words = withoutPrefix.split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length - 1; i++) {
      push(words.slice(i).join(" "));
    }
  }
  return candidates;
}

export async function geocodeAddress(
  address: string
): Promise<{ latitude: number; longitude: number; displayName?: string; matchedQuery?: string } | null> {
  const candidates = addressGeocodeCandidates(address);
  for (const query of candidates) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`,
        { headers: { "User-Agent": "CommunityFoodExchange/1.0" } }
      );
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        return {
          latitude: parseFloat(data[0].lat),
          longitude: parseFloat(data[0].lon),
          displayName: typeof data[0].display_name === "string" ? data[0].display_name : undefined,
          matchedQuery: query,
        };
      }
    } catch {
      // Try the next (shorter) candidate.
    }
  }
  return null;
}

/** Message shown when the device position cannot be obtained. */
export const LIVE_LOCATION_ERROR_MESSAGE =
  "Couldn't get your live location \u2014 tap the map to place the pin instead";

/**
 * Request the device's current position exactly once, at high accuracy.
 * Never called automatically on page load — only from the cook's explicit
 * "Use my live location" tap. Rejects with LIVE_LOCATION_ERROR_MESSAGE
 * when permission is denied, the position is unavailable, or it times out.
 */
export function requestLiveLocation(timeoutMs = 10000): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("Live location isn't available in this browser \u2014 tap the map to place the pin instead"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => reject(new Error(LIVE_LOCATION_ERROR_MESSAGE)),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}
