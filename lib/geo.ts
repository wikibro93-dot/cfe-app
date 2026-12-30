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
 * Geocoding API, with no country restriction: this is a global app, so the
 * lookup must work for an address anywhere in the world. Returns null when
 * the Mapbox token is not set or the lookup fails so the caller's typed
 * address is never clobbered.
 */
export async function reverseGeocodeAddress(lat: number, lon: number): Promise<string | null> {
  const token = getMapboxToken();
  if (!token) return null;
  try {
    const res = await fetch(
      `${MAPBOX_GEOCODING_BASE}/${lon},${lat}.json?access_token=${encodeURIComponent(token)}&limit=5`,
      // A hung lookup must never hang the caller: 8 s, then null.
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const features = Array.isArray(data?.features) ? data.features : [];
    const first = features[0];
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
 * area; when neither is available the distance is shown as unavailable,
 * never measured from a guessed place. Only the distance is shown — never
 * the exact address or exact pin.
 *
 * Global rule: NO city is ever hard-coded as a default viewer point.
 * There used to be a Lahore city-centre fallback here (device -> profile
 * -> saved city centre -> Lahore); it made every viewer without a location
 * look as if they were in Lahore, which is wrong for a global app. The
 * chain now ends at the saved profile coordinates, and returns null after
 * that. Callers must render the null case as "Distance unavailable".
 */

/** A geographic point (latitude / longitude in decimal degrees). */
export type GeoPoint = { lat: number; lng: number };

/** A viewer profile location, as stored on the user record. */
export type SavedArea = { latitude?: number | null; longitude?: number | null };

/** Where the viewer point came from — shown in the UI, never silent. A
    low-accuracy retry fix is its own source: distances measured from it
    must be labelled approximate, never presented as exact GPS. */
export type ViewerLocationSource = "device" | "device-approximate" | "profile";

/** A resolved viewer point, with its source attached. */
export type ViewerLocation = { point: GeoPoint; source: ViewerLocationSource };

/** A stored device fix is stale after 5 minutes: re-fetch, don't reuse it. */
export const VIEWER_LOCATION_STALE_MS = 5 * 60 * 1000;

export function isViewerLocationStale(
  updatedAt: number | null | undefined,
  now: number = Date.now()
): boolean {
  if (updatedAt === null || updatedAt === undefined) return true;
  return now - updatedAt > VIEWER_LOCATION_STALE_MS;
}

/** Human-readable source label for the distance display. */
export function describeViewerLocationSource(source: ViewerLocationSource): string {
  if (source === "device-approximate") {
    return "from your approximate device location (network fix, not exact GPS)";
  }
  return source === "device"
    ? "from your device location"
    : "from your saved profile area";
}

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
 * callers show the distance as unavailable instead of measuring from a
 * guessed place. The source is returned with the point so the UI can say
 * which one the distance comes from — a saved-area distance is labelled
 * as such, never presented as the device position.
 */
export function resolveViewerLocation(
  userLocation: GeoPoint | null | undefined,
  user?: SavedArea | null,
  // True when the device point came from the low-accuracy retry (a
  // network/cell fix, not GPS): the source is labelled approximate so a
  // coarse distance is never presented as exact.
  approximate: boolean = false
): ViewerLocation | null {
  if (userLocation) {
    return {
      point: userLocation,
      source: approximate ? "device-approximate" : "device",
    };
  }
  if (typeof user?.latitude === "number" && typeof user?.longitude === "number") {
    return { point: { lat: user.latitude, lng: user.longitude }, source: "profile" };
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
      // No country/bbox restriction: this is a global app, so an address
      // anywhere in the world must resolve. The first (most relevant)
      // feature is the match.
      const res = await fetch(
        `${MAPBOX_GEOCODING_BASE}/${encodeURIComponent(query)}.json?access_token=${encodeURIComponent(token)}&limit=5`,
        // A hung lookup must never hang the caller: 8 s, then the next
        // (shorter) candidate is tried.
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const data = await res.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      const first = features[0];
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

/** Message shown when the device position cannot be obtained at all. */
export const LIVE_LOCATION_ERROR_MESSAGE =
  "Couldn't get your live location \u2014 tap the map to place the pin instead";

/**
 * Distinct messages per geolocation failure, so a blocked permission is
 * never confused with a GPS that simply couldn't get a fix. The denial
 * message tells the user how to re-enable location for this site: the
 * browser will not re-prompt on its own once permission was denied.
 */
export const LIVE_LOCATION_DENIED_MESSAGE =
  "Location is blocked for this site \u2014 allow location in your browser's site settings, then try again";
export const LIVE_LOCATION_UNAVAILABLE_MESSAGE =
  "Your device couldn't get a GPS fix \u2014 try again outdoors with a clear view of the sky";
/**
 * A real phone GPS fix routinely takes longer than 10 seconds — indoors
 * or on weak signal the first high-accuracy attempt times out before the
 * receiver locks on. That is what the user hit on his phone: permission
 * allowed, fetch dead, no position. So the high-accuracy attempt gets
 * 30 seconds, and a timeout retries once at low accuracy (a network/cell
 * fix, ~15 s): a coarse position is better than none, and it is labelled
 * approximate in the UI, never presented as exact GPS.
 */
export const LIVE_LOCATION_HIGH_ACCURACY_TIMEOUT_MS = 30000;
export const LIVE_LOCATION_LOW_ACCURACY_TIMEOUT_MS = 15000;
export const LIVE_LOCATION_TIMEOUT_MESSAGE =
  "GPS couldn't get a fix in 30 seconds \u2014 try again outdoors or near a window";

/** A device position, with whether it came from the low-accuracy retry. */
export type LiveLocationResult = {
  latitude: number;
  longitude: number;
  approximate: boolean;
};

function requestPosition(
  options: PositionOptions
): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function geolocationErrorMessage(error: GeolocationPositionError): string {
  // Numeric codes, not error.PERMISSION_DENIED: the constants are
  // instance properties on a real GeolocationPositionError, but
  // mocks and some browsers don't carry them. 1 = denied,
  // 2 = position unavailable, 3 = timeout.
  if (error.code === 1) return LIVE_LOCATION_DENIED_MESSAGE;
  if (error.code === 2) return LIVE_LOCATION_UNAVAILABLE_MESSAGE;
  if (error.code === 3) return LIVE_LOCATION_TIMEOUT_MESSAGE;
  return LIVE_LOCATION_ERROR_MESSAGE;
}

/**
 * Request the device's current position, at high accuracy first.
 * Never called automatically on page load — only from the cook's explicit
 * "Use my live location" tap (or the feed's "Enable location" tap).
 *
 * On a high-accuracy TIMEOUT only, retry once at low accuracy
 * (enableHighAccuracy: false, 15 s) and resolve with approximate: true.
 * A denied permission or an unavailable position is rejected at once —
 * retrying those cannot help. Rejects with a distinct message per
 * failure: denied, unavailable, or timed out — never one generic
 * message for all three.
 */
export function requestLiveLocation(
  timeoutMs: number = LIVE_LOCATION_HIGH_ACCURACY_TIMEOUT_MS
): Promise<LiveLocationResult> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(
        new Error(
          "Live location isn't available in this browser \u2014 tap the map to place the pin instead"
        )
      );
      return;
    }
    requestPosition({ enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 })
      .then((position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          approximate: false,
        })
      )
      .catch((error: GeolocationPositionError) => {
        // Only a timeout is worth retrying: the GPS receiver just needs
        // more time, or a coarser fix. A denied permission or a missing
        // fix will fail the same way again.
        if (error.code !== 3) {
          reject(new Error(geolocationErrorMessage(error)));
          return;
        }
        requestPosition({
          enableHighAccuracy: false,
          timeout: LIVE_LOCATION_LOW_ACCURACY_TIMEOUT_MS,
          maximumAge: 0,
        })
          .then((position) =>
            resolve({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              approximate: true,
            })
          )
          .catch((retryError: GeolocationPositionError) => {
            reject(new Error(geolocationErrorMessage(retryError)));
          });
      });
  });
}

/**
 * Server-side viewer point, for API routes that need the viewer's point
 * to compute the exact distance to a dish.
 *
 * The client sends its device point as lat/lng query params when it has
 * one (the feed does after "Enable location", the detail page does when
 * the store holds one); otherwise the server uses the signed-in user's
 * saved profile coordinates. When neither exists the result is null —
 * there is no city fallback any more: the route must not radius-filter
 * and must return distanceKm null, so the client shows the distance as
 * unavailable. The point is used ONLY to compute distanceKm; it is never
 * sent back to the client.
 */
export function resolveServerViewerPoint(
  queryLat: number | null | undefined,
  queryLng: number | null | undefined,
  user?: (SavedArea & { city?: string | null }) | null
): GeoPoint | null {
  if (
    typeof queryLat === "number" &&
    typeof queryLng === "number" &&
    Number.isFinite(queryLat) &&
    Number.isFinite(queryLng)
  ) {
    return { lat: queryLat, lng: queryLng };
  }
  const resolved = resolveViewerLocation(null, user);
  return resolved ? resolved.point : null;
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

