import {
  describeViewerLocationSource,
  distanceFromViewer,
  formatDistance,
  getBoundingBox,
  haversineDistance,
  resolveViewerLocation,
} from "@/lib/geo";

describe("haversineDistance", () => {
  it("returns 0 for same coordinates", () => {
    expect(haversineDistance(40.7128, -74.006, 40.7128, -74.006)).toBe(0);
  });

  it("calculates NYC to LA correctly (~3,940 km)", () => {
    const dist = haversineDistance(40.7128, -74.006, 34.0522, -118.2437);
    expect(dist).toBeGreaterThan(3900);
    expect(dist).toBeLessThan(4000);
  });

  it("calculates short distances accurately (<1 km)", () => {
    // ~111 meters apart
    const dist = haversineDistance(51.5, 0.0, 51.501, 0.0);
    expect(dist).toBeGreaterThan(0.09);
    expect(dist).toBeLessThan(0.15);
  });

  it("is symmetric", () => {
    const d1 = haversineDistance(10, 20, 30, 40);
    const d2 = haversineDistance(30, 40, 10, 20);
    expect(Math.abs(d1 - d2)).toBeLessThan(0.001);
  });
});

describe("getBoundingBox", () => {
  it("returns a box with correct structure", () => {
    const box = getBoundingBox(40.7128, -74.006, 5);
    expect(box).toHaveProperty("minLat");
    expect(box).toHaveProperty("maxLat");
    expect(box).toHaveProperty("minLon");
    expect(box).toHaveProperty("maxLon");
  });

  it("minLat < lat < maxLat", () => {
    const box = getBoundingBox(40.7128, -74.006, 5);
    expect(box.minLat).toBeLessThan(40.7128);
    expect(box.maxLat).toBeGreaterThan(40.7128);
  });

  it("larger radius produces larger box", () => {
    const small = getBoundingBox(40, -74, 1);
    const large = getBoundingBox(40, -74, 10);
    expect(large.maxLat - large.minLat).toBeGreaterThan(small.maxLat - small.minLat);
  });
});

describe("formatDistance", () => {
  it("shows whole metres under 1 km", () => {
    expect(formatDistance(0.5)).toBe("500 m away");
    expect(formatDistance(0.05)).toBe("50 m away");
    expect(formatDistance(0.999)).toBe("999 m away");
  });

  it("shows one decimal place in kilometres at 1 km and above", () => {
    expect(formatDistance(1)).toBe("1.0 km away");
    expect(formatDistance(2.34)).toBe("2.3 km away");
    expect(formatDistance(12)).toBe("12.0 km away");
  });

  it("shows 0 m away for a zero distance", () => {
    expect(formatDistance(0)).toBe("0 m away");
  });
});

describe("resolveViewerLocation", () => {
  it("prefers the granted geolocation over the saved area, labelled device", () => {
    expect(
      resolveViewerLocation({ lat: 31.5, lng: 74.3 }, { latitude: 33.7, longitude: 73.1 })
    ).toEqual({ point: { lat: 31.5, lng: 74.3 }, source: "device" });
  });

  it("falls back to the saved area when geolocation is unavailable, labelled profile", () => {
    expect(resolveViewerLocation(null, { latitude: 33.7, longitude: 73.1 })).toEqual({
      point: { lat: 33.7, lng: 73.1 },
      source: "profile",
    });
  });

  it("returns null when neither location is available — no city fallback", () => {
    expect(resolveViewerLocation(null, null)).toBeNull();
    expect(resolveViewerLocation(null, {})).toBeNull();
    expect(resolveViewerLocation(undefined, undefined)).toBeNull();
  });

  it("returns null for a saved city name alone — a city is not a point", () => {
    expect(
      resolveViewerLocation(null, { city: "Lahore" } as never)
    ).toBeNull();
    expect(
      resolveViewerLocation(null, { city: "Unknown City" } as never)
    ).toBeNull();
  });

  it("labels a low-accuracy retry fix as device-approximate, never exact", () => {
    expect(
      resolveViewerLocation({ lat: 31.5, lng: 74.3 }, { latitude: 33.7, longitude: 73.1 }, true)
    ).toEqual({ point: { lat: 31.5, lng: 74.3 }, source: "device-approximate" });
    expect(describeViewerLocationSource("device-approximate")).toBe(
      "from your approximate device location (network fix, not exact GPS)"
    );
  });

  it("returns null when the saved area is incomplete", () => {
    expect(resolveViewerLocation(null, { latitude: 33.7 })).toBeNull();
    expect(resolveViewerLocation(null, { longitude: 73.1 })).toBeNull();
  });
});

describe("distanceFromViewer", () => {
  it("returns the haversine distance when both locations are known", () => {
    expect(distanceFromViewer({ lat: 0, lng: 0 }, 0, 1)).toBeCloseTo(111.195, 1);
  });

  it("returns 0 when the viewer is at the dish", () => {
    expect(distanceFromViewer({ lat: 31.5, lng: 74.3 }, 31.5, 74.3)).toBe(0);
  });

  it("returns null when the viewer location is missing", () => {
    expect(distanceFromViewer(null, 31.5, 74.3)).toBeNull();
  });

  it("returns null when the dish coordinates are missing", () => {
    expect(distanceFromViewer({ lat: 31.5, lng: 74.3 }, null, 74.3)).toBeNull();
    expect(distanceFromViewer({ lat: 31.5, lng: 74.3 }, 31.5, null)).toBeNull();
  });
});
