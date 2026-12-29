import {
  resolveViewerLocationWithFallback,
  resolveServerViewerPoint,
  LAHORE_FALLBACK,
} from "@/lib/geo";

describe("resolveViewerLocationWithFallback", () => {
  it("prefers the granted device location", () => {
    expect(
      resolveViewerLocationWithFallback({ lat: 31.5, lng: 74.3 }, { city: "Lahore" })
    ).toEqual({ point: { lat: 31.5, lng: 74.3 }, source: "device" });
  });

  it("falls back to saved profile coordinates", () => {
    expect(
      resolveViewerLocationWithFallback(null, {
        latitude: 33.7,
        longitude: 73.06,
        city: "Islamabad",
      })
    ).toEqual({ point: { lat: 33.7, lng: 73.06 }, source: "profile" });
  });

  it("falls back to the centre of the viewer's saved city", () => {
    const result = resolveViewerLocationWithFallback(null, { city: "Lahore" });
    expect(result.source).toBe("city");
    expect(result.point).toEqual({ lat: 31.5204, lng: 74.3587 });
  });

  it("falls back to Lahore city centre when nothing else is available", () => {
    expect(resolveViewerLocationWithFallback(null, null)).toEqual({
      point: LAHORE_FALLBACK,
      source: "fallback",
    });
    expect(resolveViewerLocationWithFallback(undefined, { city: "Unknown City" })).toEqual({
      point: LAHORE_FALLBACK,
      source: "fallback",
    });
  });
});

describe("resolveServerViewerPoint", () => {
  it("prefers the lat/lng the client sent (device location)", () => {
    expect(
      resolveServerViewerPoint(31.5, 74.3, { city: "Lahore" }),
    ).toEqual({ lat: 31.5, lng: 74.3 });
  });

  it("mirrors the client fallback chain when no lat/lng was sent", () => {
    expect(
      resolveServerViewerPoint(null, null, {
        latitude: 33.7,
        longitude: 73.06,
        city: "Islamabad",
      }),
    ).toEqual({ lat: 33.7, lng: 73.06 });
    expect(resolveServerViewerPoint(null, null, { city: "Lahore" })).toEqual({
      lat: 31.5204,
      lng: 74.3587,
    });
    expect(resolveServerViewerPoint(undefined, undefined, null)).toEqual(
      LAHORE_FALLBACK,
    );
  });

  it("ignores a half-sent point and falls back instead", () => {
    expect(resolveServerViewerPoint(31.5, null, { city: "Lahore" })).toEqual({
      lat: 31.5204,
      lng: 74.3587,
    });
    expect(resolveServerViewerPoint(NaN, 74.3, { city: "Lahore" })).toEqual({
      lat: 31.5204,
      lng: 74.3587,
    });
  });
});
