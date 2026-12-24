import {
  addressGeocodeCandidates,
  geocodeAddress,
  requestLiveLocation,
  LIVE_LOCATION_ERROR_MESSAGE,
} from "@/lib/geo";

describe("addressGeocodeCandidates", () => {
  it("tries the full address first, then shorter suffixes", () => {
    expect(addressGeocodeCandidates("TEST - Street 1, Gulberg III, Lahore")).toEqual([
      "TEST - Street 1, Gulberg III, Lahore",
      "Street 1, Gulberg III, Lahore",
      "Gulberg III, Lahore",
      "Lahore",
    ]);
  });

  it("drops leading comma-separated tokens for a clean area address", () => {
    expect(addressGeocodeCandidates("Gulberg III, Lahore")).toEqual([
      "Gulberg III, Lahore",
      "Lahore",
    ]);
  });

  it("drops leading words for a single-part address", () => {
    expect(addressGeocodeCandidates("Main Boulevard Gulberg")).toEqual([
      "Main Boulevard Gulberg",
      "Boulevard Gulberg",
    ]);
  });

  it("returns an empty list for a blank address", () => {
    expect(addressGeocodeCandidates("   ")).toEqual([]);
  });
});

describe("geocodeAddress", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("retries with a shorter suffix when the full address does not resolve", async () => {
    const fetchMock = jest.fn(async (url: string) => {
      if (url.includes(encodeURIComponent("TEST - Street 1, Gulberg III, Lahore"))) {
        return { ok: true, json: async () => [] } as Response;
      }
      if (url.includes(encodeURIComponent("Gulberg III, Lahore"))) {
        return {
          ok: true,
          json: async () => [
            { lat: "31.5167", lon: "74.3491", display_name: "Gulberg III, Lahore" },
          ],
        } as Response;
      }
      return { ok: true, json: async () => [] } as Response;
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await geocodeAddress("TEST - Street 1, Gulberg III, Lahore");
    expect(result).toEqual({
      latitude: 31.5167,
      longitude: 74.3491,
      displayName: "Gulberg III, Lahore",
      matchedQuery: "Gulberg III, Lahore",
    });
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
  });

  it("returns null when no candidate resolves", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => [],
    })) as unknown as typeof fetch;
    await expect(geocodeAddress("Nowhere Street, Imaginary Town")).resolves.toBeNull();
  });
});

describe("requestLiveLocation", () => {
  const originalGeolocation = navigator.geolocation;

  afterEach(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: originalGeolocation,
      configurable: true,
    });
  });

  function mockGeolocation(impl: (success: PositionCallback, error: PositionErrorCallback) => void) {
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: jest.fn(impl) },
      configurable: true,
    });
  }

  it("resolves with the device position once", async () => {
    mockGeolocation((success) =>
      success({
        coords: { latitude: 31.51676, longitude: 74.3491 } as GeolocationCoordinates,
      } as GeolocationPosition)
    );
    await expect(requestLiveLocation()).resolves.toEqual({
      latitude: 31.51676,
      longitude: 74.3491,
    });
  });

  it("rejects with a clear message when the position is denied", async () => {
    mockGeolocation((_success, error) =>
      error({ code: 1, message: "denied" } as GeolocationPositionError)
    );
    await expect(requestLiveLocation()).rejects.toThrow(LIVE_LOCATION_ERROR_MESSAGE);
  });
});
