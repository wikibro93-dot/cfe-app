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
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&addressdetails=1`,
      {
        headers: { "User-Agent": "CommunityFoodExchange/1.0" },
        // A hung lookup must never hang dish creation: 8 s, then the
        // caller falls back to the profile/client-sent place.
        signal: AbortSignal.timeout(8000),
      }
    );
    const data = await res.json();
    return {
      city: data.address?.city || data.address?.municipality || data.address?.town || data.address?.village || data.address?.city_district || data.address?.suburb || data.address?.county || data.address?.state_district || data.address?.state || "Unknown",
      country: data.address?.country || "Unknown",
    };
  } catch {
    return { city: "Unknown", country: "Unknown" };
  }
}

/**
 * Mapbox access token for address geocoding and reverse-geocoding.
 * Read from the NEXT_PUBLIC_MAPBOX_TOKEN env var. When it is not set
 * (or a Mapbox call fails), the address lookup returns null and the map
 * falls back to a manual tap — posting is never blocked.
 */
function getMapboxToken(): string | null {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  return token && token.trim() ? token.trim() : null;
}

const MAPBOX_GEOCODING_BASE =
  "https://api.mapbox.com/geocoding/v5/mapbox.places";

/**
 * Reverse-geocode a point to a human-readable address line, for filling the
 * address field after a live-location or map-tap pick. Uses the Mapbox
 * Geocoding API. Returns null when the Mapbox token is not set or the
 * lookup fails so the caller's typed address is never clobbered.
 */
export async function reverseGeocodeAddress(lat: number, lon: number): Promise<string | null> {
  const token = getMapboxToken();
  if (!token) return null;
  try {
    const res = await fetch(
      `${MAPBOX_GEOCODING_BASE}/${lon},${lat}.json?access_token=${encodeURIComponent(token)}&country=pk&proximity=74.3587,31.5204&bbox=60.9,23.7,77.85,37.1&limit=5`,
      // A hung lookup must never hang the caller: 8 s, then null.
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
      const first = features.find((feature: { context?: Array<{ short_code?: string }>; place_name?: string; center?: number[] }) => isPakistanMapboxFeature(feature) && isInPakistan({ lat: Number(feature?.center?.[1]), lng: Number(feature?.center?.[0]) })) ?? features.find((feature: { context?: Array<{ short_code?: string }>; place_name?: string; center?: number[] }) => isInPakistan({ lat: Number(feature?.center?.[1]), lng: Number(feature?.center?.[0]) }));
    return typeof first?.place_name === "string" ? first.place_name : null;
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

/**
 * Geocode candidates for a typed address, longest first.
 *
 * A normal house/street address such as "TEST - Street 1, Gulberg III,
 * Lahore" does not resolve as a whole in Nominatim, so the lookup retries
 * with progressively shorter suffixes (dropping a leading "LABEL - "
 * prefix, then leading comma-separated tokens) until one resolves. The
 * full address is always tried first.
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
  const token = getMapboxToken();
  if (!token) return null;
  const candidates = addressGeocodeCandidates(address);
  for (const query of candidates) {
    try {
      const res = await fetch(
        `${MAPBOX_GEOCODING_BASE}/${encodeURIComponent(query)}.json?access_token=${encodeURIComponent(token)}&country=pk&proximity=74.3587,31.5204&bbox=60.9,23.7,77.85,37.1&limit=5`,
        // A hung lookup must never hang the caller: 8 s, then the next
        // (shorter) candidate is tried.
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const first = features.find((feature: { context?: Array<{ short_code?: string }>; place_name?: string; center?: number[] }) => isPakistanMapboxFeature(feature) && isInPakistan({ lat: Number(feature?.center?.[1]), lng: Number(feature?.center?.[0]) })) ?? features.find((feature: { context?: Array<{ short_code?: string }>; place_name?: string; center?: number[] }) => isInPakistan({ lat: Number(feature?.center?.[1]), lng: Number(feature?.center?.[0]) }));
      if (!first) continue;
      const center = first.center;
      if (!Array.isArray(center) || center.length < 2) continue;
      const longitude = Number(center[0]);
      const latitude = Number(center[1]);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
      return {
        latitude,
        longitude,
        displayName: typeof first.place_name === "string" ? first.place_name : undefined,
        matchedQuery: query,
      };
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

/**
 * Fallback viewer location (distance fix, issue C).
 *
 * Feed cards and the dish page show "X km away" from the viewer, but
 * resolveViewerLocation() returns null when the viewer has neither a
 * granted device location nor saved profile coordinates — which is the
 * normal case, so the distance almost never rendered (it appeared only on
 * the rare load where a device location was still stored). This resolver
 * always returns a point: the device location first, then the saved
 * profile coordinates, then the centre of the viewer's saved city, and
 * finally Lahore city centre. Distances from a city/fallback point are
 * approximate (from the viewer's area), never the viewer's exact position.
 */

export const LAHORE_FALLBACK: GeoPoint = { lat: 31.5204, lng: 74.3587 };
export const PAKISTAN_BOUNDS = { minLat: 23.7, maxLat: 37.1, minLng: 60.9, maxLng: 77.85 };

// Pakistan-only geocoding (launch fix, 24 Dec 2026): Mapbox previously returned the first global match, so a Lahore address could resolve to Tebessa, Algeria or Girard, Ohio. Address geocoding is now biased to Pakistan and results outside Pakistan are rejected, never silently accepted.
export function isInPakistan(point: GeoPoint): boolean { return point.lat >= PAKISTAN_BOUNDS.minLat && point.lat <= PAKISTAN_BOUNDS.maxLat && point.lng >= PAKISTAN_BOUNDS.minLng && point.lng <= PAKISTAN_BOUNDS.maxLng; }
export function isPakistanMapboxFeature(feature: { context?: Array<{ short_code?: string }>; place_name?: string }): boolean { const contexts = feature.context ?? []; if (contexts.some((c) => c.short_code === "pk")) return true; if (feature.place_name?.includes("Pakistan")) return true; return false; }

export const CITY_CENTERS: Record<string, GeoPoint> = {
  lahore: { lat: 31.5204, lng: 74.3587 },
  islamabad: { lat: 33.6938, lng: 73.0652 },
  karachi: { lat: 24.8607, lng: 67.0011 },
  rawalpindi: { lat: 33.5651, lng: 73.0169 },
  faisalabad: { lat: 31.4504, lng: 73.135 },
  multan: { lat: 30.1575, lng: 71.5249 },
};

export type ViewerLocationResult = {
  point: GeoPoint;
  source: "device" | "profile" | "city" | "fallback";
};

export function resolveViewerLocationWithFallback(
  userLocation: GeoPoint | null | undefined,
  user?: (SavedArea & { city?: string | null }) | null
): ViewerLocationResult {
  if (userLocation) return { point: userLocation, source: "device" };
  const resolved = resolveViewerLocation(userLocation, user);
  if (resolved) return { point: resolved, source: "profile" };
  const cityKey = user?.city?.trim().toLowerCase();
  if (cityKey && CITY_CENTERS[cityKey]) {
    return { point: CITY_CENTERS[cityKey], source: "city" };
  }
return { point: LAHORE_FALLBACK, source: "fallback" };
}

/**
 * Server-side mirror of resolveViewerLocationWithFallback, for API routes
 * that need the viewer's point to compute the exact distance to a dish.
 *
 * The client sends its device point as lat/lng query params when it has
 * one (the feed does after "Enable location", the detail page does when
 * the store holds one); otherwise the server reproduces the same fallback
 * chain from the signed-in user's profile — saved coordinates, then the
 * saved city centre, then Lahore city centre. Anonymous viewers have no
 * profile, so they land on the Lahore fallback, exactly as the client
 * does. The point is used ONLY to compute distanceKm; it is never sent
 * back to the client.
 */
export function resolveServerViewerPoint(
  queryLat: number | null | undefined,
  queryLng: number | null | undefined,
  user?: (SavedArea & { city?: string | null }) | null
): GeoPoint {
  if (
    typeof queryLat === "number" &&
    typeof queryLng === "number" &&
    Number.isFinite(queryLat) &&
    Number.isFinite(queryLng)
  ) {
    return { lat: queryLat, lng: queryLng };
  }
  const resolved = resolveViewerLocation(null, user);
  if (resolved) return resolved;
  const cityKey = user?.city?.trim().toLowerCase();
  if (cityKey && CITY_CENTERS[cityKey]) {
    return CITY_CENTERS[cityKey];
  }
  return LAHORE_FALLBACK;
}

  // Dish place from the pin (launch fix, 24 Dec 2026): the post/edit forms
// send the cook's profile city/country (or "Unknown" when the profile has
// none), so dishes stored "Unknown, Unknown". The pin itself is the truth:
// always reverse-geocode it and store that place. The client-sent values
// are only a fallback for a half the lookup could not resolve, or when
// the lookup fails outright - never a replacement for the pin.
export async function resolveDishPlace(input: {
  latitude: number;
  longitude: number;
  city?: string | null;
  country?: string | null;
}): Promise<{ city: string; country: string }> {
  const place = await reverseGeocode(input.latitude, input.longitude);
  const fallback = (value?: string | null) => {
    const trimmed = value?.trim();
    return trimmed && trimmed !== "Unknown" ? trimmed : "Unknown";
  };
  return {
    city: place.city !== "Unknown" ? place.city : fallback(input.city),
    country: place.country !== "Unknown" ? place.country : fallback(input.country),
  };
}

