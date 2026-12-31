import {
  checkSwapDistance,
  resolveRequesterPoint,
  MAX_SWAP_DISTANCE_KM,
} from "@/lib/swap-distance";

describe("swap distance gate (25 km)", () => {
  it("exposes the 25 km limit", () => {
    expect(MAX_SWAP_DISTANCE_KM).toBe(25);
  });

  it("refuses the 521 km Punial-to-Lahore swap from the screenshot audit", () => {
    const check = checkSwapDistance(
      { lat: 36.18, lng: 73.77 },
      31.5497,
      74.3436
    );
    expect(check.allowed).toBe(false);
    if (!check.allowed) {
      // Haversine is 517.6 km; the 521.7 km in the screenshot was the
      // OSRM road distance. Either way it is far beyond the gate.
      expect(check.distanceKm).toBeGreaterThan(500);
      expect(check.message).toMatch(/517\.\d km away/);
      expect(check.message).toMatch(/within 25 km/);
    }
  });

  it("allows a dish just inside 25 km and refuses one just outside", () => {
    // 1 degree of latitude is ~111.19 km, so 0.22 deg is ~24.5 km and
    // 0.23 deg is ~25.6 km from the same point.
    const inside = checkSwapDistance({ lat: 36, lng: 73 }, 36.22, 73);
    expect(inside.allowed).toBe(true);
    if (inside.allowed) {
      expect(inside.distanceKm).toBeGreaterThan(24);
      expect(inside.distanceKm).toBeLessThanOrEqual(25);
    }
    const outside = checkSwapDistance({ lat: 36, lng: 73 }, 36.23, 73);
    expect(outside.allowed).toBe(false);
    if (!outside.allowed) {
      expect(outside.distanceKm).toBeGreaterThan(25);
    }
  });

  it("allows the request when the requester location is unknown", () => {
    const check = checkSwapDistance(null, 31.5497, 74.3436);
    expect(check).toEqual({ allowed: true, distanceKm: null, unknownLocation: true });
  });

  it("allows the request when the dish has no coordinates", () => {
    const check = checkSwapDistance({ lat: 36.18, lng: 73.77 }, null, null);
    expect(check.allowed).toBe(true);
  });
});

describe("resolveRequesterPoint", () => {
  it("prefers the device point sent with the request", () => {
    expect(
      resolveRequesterPoint({
        bodyLat: 36.18,
        bodyLng: 73.77,
        profileLatitude: 31.5,
        profileLongitude: 74.3,
      })
    ).toEqual({ lat: 36.18, lng: 73.77 });
  });

  it("falls back to the saved profile coordinates", () => {
    expect(
      resolveRequesterPoint({
        bodyLat: undefined,
        bodyLng: undefined,
        profileLatitude: 31.5,
        profileLongitude: 74.3,
      })
    ).toEqual({ lat: 31.5, lng: 74.3 });
  });

  it("returns null when neither exists", () => {
    expect(
      resolveRequesterPoint({
        bodyLat: undefined,
        bodyLng: undefined,
        profileLatitude: null,
        profileLongitude: null,
      })
    ).toBeNull();
  });

  it("ignores non-finite body coordinates", () => {
    expect(
      resolveRequesterPoint({
        bodyLat: NaN,
        bodyLng: 73.77,
        profileLatitude: 31.5,
        profileLongitude: 74.3,
      })
    ).toEqual({ lat: 31.5, lng: 74.3 });
  });
});
