import { haversineDistance, type GeoPoint } from "@/lib/geo";

/**
 * Swap distance gate (screenshot audit, 30 Dec 2026).
 *
 * Food sharing is neighbourhood-scale: a swap was requested and confirmed
 * across 521 km (Punial to a Lahore dish) — practically wrong, the food
 * would never survive the trip and nobody drives 10 hours for biryani.
 * A swap may only be requested when the requester is within 25 km of the
 * dish (haversine distance from the requester's known point to the dish
 * pin). When the requester's location is not known at all — no device
 * point and no saved profile coordinates — the gate cannot compute and
 * the request is allowed; that limitation is stated in the PR, not
 * silently papered over.
 */
export const MAX_SWAP_DISTANCE_KM = 25;

export type SwapDistanceCheck =
  | { allowed: true; distanceKm: number; unknownLocation: false }
  | { allowed: true; distanceKm: null; unknownLocation: true }
  | { allowed: false; distanceKm: number; unknownLocation: false; message: string };

/** Pure check: requester point + dish pin -> allowed / refused. */
export function checkSwapDistance(
  requester: GeoPoint | null | undefined,
  dishLatitude: number | null | undefined,
  dishLongitude: number | null | undefined
): SwapDistanceCheck {
  if (!requester) {
    return { allowed: true, distanceKm: null, unknownLocation: true };
  }
  if (dishLatitude === undefined || dishLatitude === null) {
    return { allowed: true, distanceKm: null, unknownLocation: true };
  }
  if (dishLongitude === undefined || dishLongitude === null) {
    return { allowed: true, distanceKm: null, unknownLocation: true };
  }
  const distanceKm = haversineDistance(
    requester.lat,
    requester.lng,
    dishLatitude,
    dishLongitude
  );
  if (distanceKm > MAX_SWAP_DISTANCE_KM) {
    return {
      allowed: false,
      distanceKm,
      unknownLocation: false,
      message: `This dish is ${distanceKm.toFixed(1)} km away \u2014 swaps are for nearby pickup (within ${MAX_SWAP_DISTANCE_KM} km)`,
    };
  }
  return { allowed: true, distanceKm, unknownLocation: false };
}

/**
 * Resolve the requester's point for the gate: the device point the client
 * sends with the request first, then the signed-in user's saved profile
 * coordinates. Returns null when neither exists — the gate then allows
 * the request (see above).
 */
export function resolveRequesterPoint(args: {
  bodyLat?: unknown;
  bodyLng?: unknown;
  profileLatitude?: number | null;
  profileLongitude?: number | null;
}): GeoPoint | null {
  const bodyLat = typeof args.bodyLat === "number" && Number.isFinite(args.bodyLat) ? args.bodyLat : null;
  const bodyLng = typeof args.bodyLng === "number" && Number.isFinite(args.bodyLng) ? args.bodyLng : null;
  if (bodyLat !== null && bodyLng !== null) {
    return { lat: bodyLat, lng: bodyLng };
  }
  if (
    typeof args.profileLatitude === "number" &&
    typeof args.profileLongitude === "number"
  ) {
    return { lat: args.profileLatitude, lng: args.profileLongitude };
  }
  return null;
}
