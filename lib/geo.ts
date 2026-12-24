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

/**
 * Reverse-geocode coordinates into a city + country label.
 * Uses OpenStreetMap Nominatim. Never throws — returns null on failure.
 */
export async function reverseGeocode(
  lat: number,
  lon: number
): Promise<{ city: string; country: string } | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`,
      { headers: { "User-Agent": "CommunityFoodExchange/1.0" } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};
    const city =
      addr.city || addr.town || addr.village || addr.county || addr.state || "";
    const country = addr.country || "";
    return { city, country };
  } catch {
    return null;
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
 * Reverse-geocode coordinates into a human-readable street address.
 * Uses the Mapbox Geocoding API. Returns the place name (e.g.
 * "Main Boulevard Gulberg, Gulberg III, Lahore") or null.
 * Used by the live-location button to fill the address when the cook
 * has not typed one. Returns null when the Mapbox token is not set or
 * the lookup fails. Never throws.
 */
export async function reverseGeocodeAddress(
  lat: number,
  lon: number
): Promise<string | null> {
  const token = getMapboxToken();
  if (!token) return null;
  try {
    const res = await fetch(
      `${MAPBOX_GEOCODING_BASE}/${lon},${lat}.json?access_token=${encodeURIComponent(
        token
      )}&limit=1`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const first = Array.isArray(data?.features) ? data.features[0] : undefined;
    return typeof first?.place_name === "string" ? first.place_name : null;
  } catch {
    return null;
  }
}

export type GeoPoint = {
  lat: number;
  lng: number;
};

export type SavedArea = {
  latitude?: number | null;
  longitude?: number | null;
};

export function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) {
    return `${Math.round(distanceKm * 1000)} m away`;
  }
  return `${distanceKm.toFixed(1)} km away`;
}

export function resolveViewerLocation(
  userLocation: GeoPoint | null,
  user?: SavedArea | null
): GeoPoint | null {
  if (userLocation) return userLocation;
  if (user?.latitude != null && user?.longitude != null) {
    return { lat: user.latitude, lng: user.longitude };
  }
  return null;
}

export function distanceFromViewer(
  viewerLocation: GeoPoint | null,
  dishLatitude: number | null | undefined,
  dishLongitude: number | null | undefined
): number | null {
  if (!viewerLocation || dishLatitude == null || dishLongitude == null) {
    return null;
  }
  return haversineDistance(
    viewerLocation.lat,
    viewerLocation.lng,
    dishLatitude,
    dishLongitude
  );
}

/**
 * Candidate queries for geocoding a typed address, most specific first.
 * The full address is tried first, then a leading single-word "LABEL - "
 * prefix is dropped, then progressively shorter comma-separated suffixes.
 * Single-part addresses drop their leading words one at a time.
 * E.g. "TEST - Street 1, Gulberg III, Lahore" tries
 *   "TEST - Street 1, Gulberg III, Lahore",
 *   "Street 1, Gulberg III, Lahore",
 *   "Gulberg III, Lahore",
 *   "Lahore".
 */
export function addressGeocodeCandidates(address: string): string[] {
  const trimmed = address.trim();
  if (!trimmed) return [];

  const candidates: string[] = [trimmed];

  // Drop a leading "LABEL - " prefix (e.g. "TEST - Street 1, ...").
  const labelMatch = trimmed.match(/^[A-Za-z0-9][A-Za-z0-9 ]* - (.+)$/);
  const withoutLabel = labelMatch ? labelMatch[1].trim() : trimmed;
  if (withoutLabel && withoutLabel !== trimmed) {
    candidates.push(withoutLabel);
  }

  // Progressively shorter comma-separated suffixes.
  const base = withoutLabel;
  const parts = base
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const suffix = parts.slice(i).join(", ");
    if (suffix && !candidates.includes(suffix)) {
      candidates.push(suffix);
    }
  }

  // Single-part addresses: drop leading words one at a time
  // (e.g. "House 12 Street 1 Gulberg" -> "Street 1 Gulberg" -> "Gulberg").
  if (parts.length === 1) {
    const words = parts[0].split(/\s+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) {
      const rest = words.slice(i).join(" ");
      if (rest && !candidates.includes(rest)) {
        candidates.push(rest);
      }
    }
  }

  return candidates;
}

export type GeocodeResult = {
  latitude: number;
  longitude: number;
  displayName?: string;
  matchedQuery?: string;
};

/**
 * Geocode a typed address to coordinates using the Mapbox Geocoding API.
 * Tries the address itself first, then progressively shorter suffixes
 * (see addressGeocodeCandidates), so a house/street prefix does not stop
 * the map from centring on the area. Returns the first hit with its
 * coordinates, place name and the query that matched, or null when the
 * Mapbox token is not set or nothing resolves. Never throws.
 */
export async function geocodeAddress(
  address: string
): Promise<GeocodeResult | null> {
  const token = getMapboxToken();
  if (!token) return null;
  const candidates = addressGeocodeCandidates(address);
  for (const query of candidates) {
    try {
      const res = await fetch(
        `${MAPBOX_GEOCODING_BASE}/${encodeURIComponent(
          query
        )}.json?access_token=${encodeURIComponent(token)}&limit=1`
      );
      if (!res.ok) continue;
      const data = await res.json();
      const first = Array.isArray(data?.features) ? data.features[0] : undefined;
      if (!first) continue;
      const center = first.center;
      if (!Array.isArray(center) || center.length < 2) continue;
      const longitude = Number(center[0]);
      const latitude = Number(center[1]);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
      return {
        latitude,
        longitude,
        displayName:
          typeof first.place_name === "string" ? first.place_name : undefined,
        matchedQuery: query,
      };
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

export const LIVE_LOCATION_ERROR_MESSAGE =
  "Couldn't get your live location \u2014 tap the map to place the pin instead";

export async function requestLiveLocation(
  timeoutMs = 10000
): Promise<GeoPoint> {
  if (!("geolocation" in navigator)) {
    throw new Error(
      "Live location isn't available in this browser \u2014 tap the map to place the pin instead"
    );
  }
  return new Promise<GeoPoint>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () =>
        reject(new Error(LIVE_LOCATION_ERROR_MESSAGE)),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}

/**
 * Lahore city centre — used only as a last-resort viewer location so a
 * distance can still be shown when the viewer has no device location,
 * no saved area and no saved city. Distances from it are approximate
 * (from the viewer's area), never the exact position.
 */
export const LAHORE_FALLBACK: GeoPoint = { lat: 31.5204, lng: 74.3587 };

/**
 * City centres used when a viewer has a saved city but no coordinates.
 * Keep the list small and to the cities the exchange serves.
 */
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

/**
 * Resolve the viewer's location for distance display. Prefers the device
 * location, then the saved area (profile coordinates), then the saved
 * city's centre, and finally the Lahore fallback so a distance is always
 * shown. Never returns null and never throws.
 */
export function resolveViewerLocationWithFallback(
  userLocation: GeoPoint | null,
  user?: (SavedArea & { city?: string | null }) | null
): ViewerLocationResult {
  const fromDeviceOrProfile = resolveViewerLocation(userLocation, user);
  if (fromDeviceOrProfile) {
    return {
      point: fromDeviceOrProfile,
      source: userLocation ? "device" : "profile",
    };
  }
  const cityKey = user?.city?.trim().toLowerCase();
  if (cityKey && CITY_CENTERS[cityKey]) {
    return { point: CITY_CENTERS[cityKey], source: "city" };
  }
  return { point: LAHORE_FALLBACK, source: "fallback" };
}
