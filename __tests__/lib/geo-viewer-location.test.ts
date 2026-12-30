import {
  describeViewerLocationSource,
  isViewerLocationStale,
  resolveServerViewerPoint,
  VIEWER_LOCATION_STALE_MS,
} from "@/lib/geo";

/**
 * Global viewer-point rule: the chain is device location, then the
 * signed-in user's saved profile coordinates, then nothing. There is no
 * city-centre fallback and no hard-coded default city — a viewer with no
 * location gets null, so the API does not radius-filter and the client
 * shows the distance as unavailable.
 */
describe("resolveServerViewerPoint", () => {
  it("prefers the lat/lng the client sent (device location)", () => {
    expect(resolveServerViewerPoint(31.5, 74.3, { city: "Lahore" })).toEqual({
      lat: 31.5,
      lng: 74.3,
    });
  });

  it("falls back to the signed-in user's saved coordinates", () => {
    expect(
      resolveServerViewerPoint(null, null, {
        latitude: 33.7,
        longitude: 73.06,
        city: "Islamabad",
      }),
    ).toEqual({ lat: 33.7, lng: 73.06 });
  });

  it("returns null when nothing is available — no city fallback", () => {
    expect(resolveServerViewerPoint(null, null, { city: "Lahore" })).toBeNull();
    expect(resolveServerViewerPoint(undefined, undefined, null)).toBeNull();
    expect(
      resolveServerViewerPoint(undefined, undefined, { city: "Unknown City" }),
    ).toBeNull();
  });

  it("returns null for a half-sent or non-finite point", () => {
    expect(resolveServerViewerPoint(31.5, null, { city: "Lahore" })).toBeNull();
    expect(resolveServerViewerPoint(NaN, 74.3, { city: "Lahore" })).toBeNull();
    expect(resolveServerViewerPoint(31.5, Infinity, null)).toBeNull();
  });
});

describe("isViewerLocationStale", () => {
  it("a fresh fix is not stale", () => {
    expect(isViewerLocationStale(Date.now())).toBe(false);
    expect(isViewerLocationStale(Date.now() - 60_000)).toBe(false);
  });

  it("a fix older than 5 minutes is stale and must be re-fetched", () => {
    expect(
      isViewerLocationStale(Date.now() - VIEWER_LOCATION_STALE_MS - 1000),
    ).toBe(true);
  });

  it("no stored fix counts as stale", () => {
    expect(isViewerLocationStale(null)).toBe(true);
    expect(isViewerLocationStale(undefined)).toBe(true);
  });
});

describe("describeViewerLocationSource", () => {
  it("labels each source in plain words", () => {
    expect(describeViewerLocationSource("device")).toBe(
      "from your device location",
    );
    expect(describeViewerLocationSource("profile")).toBe(
      "from your saved profile area",
    );
  });
});
