import type { GeoPoint } from "@/lib/geo";

/**
 * Driving routes and ETAs (screenshot audit, 30 Dec 2026).
 *
 * Two related bugs: the navigate/track pages fell back to a 15 km/h
 * walking speed whenever GPS speed was 0 (standing still), so a 521.7 km
 * trip showed a 2087-minute ETA; and the maps drew a straight dashed
 * line between the two pins instead of roads. The fix: fetch the real
 * driving route from the public OSRM demo server (no key needed) and
 * use its distance/duration for the display, falling back to a haversine
 * distance with a 50 km/h driving estimate when OSRM is unreachable.
 * The straight line stays only as the fallback when no route geometry
 * is available.
 */

/** Average driving speed used when the GPS is not moving (or has no fix). */
export const DRIVING_SPEED_KMH = 50;

/** OSRM public demo server — no API key. 8 s timeout, then fall back. */
const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving";

export type DrivingRoute = {
  /** Road distance in metres (OSRM). */
  distanceMeters: number;
  /** Driving time in seconds (OSRM). */
  durationSeconds: number;
  /** Road geometry as [lat, lng] pairs, for the map polyline. */
  geometry: [number, number][];
};

/**
 * ETA in minutes for a distance, from live GPS speed when the device is
 * actually moving, otherwise a driving estimate — never a walking speed.
 * A stationary phone has GPS speed 0, and a 15 km/h fallback turned a
 * 521 km trip into a 2087-minute ETA.
 */
export function estimateDrivingEtaMinutes(
  distanceMeters: number,
  gpsSpeedKmh: number = 0
): number {
  const speedKmh = gpsSpeedKmh >= 1 ? gpsSpeedKmh : DRIVING_SPEED_KMH;
  return (distanceMeters / 1000 / speedKmh) * 60;
}

/**
 * Fetch the driving route between two points from OSRM. Returns null on
 * any failure (network, non-OK, no route) so the caller falls back to
 * the haversine distance + driving estimate.
 */
export async function fetchDrivingRoute(
  from: GeoPoint,
  to: GeoPoint
): Promise<DrivingRoute | null> {
  try {
    const url =
      `${OSRM_BASE}/${from.lng},${from.lat};${to.lng},${to.lat}` +
      `?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json();
    const route = Array.isArray(data?.routes) ? data.routes[0] : null;
    if (!route) return null;
    const distanceMeters = Number(route.distance);
    const durationSeconds = Number(route.duration);
    const coords = route.geometry?.coordinates;
    if (
      !Number.isFinite(distanceMeters) ||
      !Number.isFinite(durationSeconds) ||
      !Array.isArray(coords) ||
      coords.length === 0
    ) {
      return null;
    }
    const geometry: [number, number][] = [];
    for (const pair of coords) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const lng = Number(pair[0]);
      const lat = Number(pair[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      geometry.push([lat, lng]);
    }
    if (geometry.length === 0) return null;
    return { distanceMeters, durationSeconds, geometry };
  } catch (err) {
    // A blocked/failed route fetch must not fail silently — without this
    // the navigate/track pages fall back to the straight line and nobody
    // can tell the road route never loaded (e.g. CSP missing the host).
    console.warn(
      "fetchDrivingRoute failed — falling back to straight-line route:",
      err
    );
    return null;
  }
}
