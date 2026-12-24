import {
  addressGeocodeCandidates,
  geocodeAddress,
  reverseGeocodeAddress,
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
  const originalToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN = "test-token";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalToken === undefined) {
      delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    } else {
      process.env.NEXT_PUBLIC_MAPBOX_TOKEN = originalToken;
    }
    jest.restoreAllMocks();
  });

  function mapboxFetchMock() {
    return jest.fn(async (url: string) => {
      // The Mapbox query is the last path segment (before ".json"), not a
      // query param: match it exactly so a substring match does not also
      // match the longer candidates that contain "Gulberg III, Lahore".
      const pathname = new URL(url).pathname;
      const encoded = pathname.split("/").pop()?.replace(/\.json$/, "") ?? "";
      const q = decodeURIComponent(encoded);
      if (q === "Gulberg III, Lahore") {
        return {
          ok: true,
          json: async () => ({
            features: [
              { center: [74.3491, 31.5167], place_name: "Gulberg III, Lahore" },
            ],
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({ features: [] }) } as Response;
    });
  }

  it("retries with a shorter suffix when the full address does not resolve", async () => {
    const fetchMock = mapboxFetchMock();
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await geocodeAddress("TEST - Street 1, Gulberg III, Lahore");
    expect(result).toEqual({
      latitude: 31.5167,
      longitude: 74.3491,
      displayName: "Gulberg III, Lahore",
      matchedQuery: "Gulberg III, Lahore",
    });
    expect(fetchMock.mock.calls.length).toBe(3);
  });

  it("returns null when no candidate resolves", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    })) as unknown as typeof fetch;
    await expect(geocodeAddress("Nowhere Street, Imaginary Town")).resolves.toBeNull();
  });

  it("returns null without calling Mapbox when the token is not set", async () => {
    delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(geocodeAddress("Gulberg III, Lahore")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("reverseGeocodeAddress", () => {
  const originalFetch = global.fetch;
  const originalToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN = "test-token";
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalToken === undefined) {
      delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    } else {
      process.env.NEXT_PUBLIC_MAPBOX_TOKEN = originalToken;
    }
    jest.restoreAllMocks();
  });

  it("returns the Mapbox place name for a position", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        features: [{ place_name: "Main Boulevard Gulberg, Gulberg III, Lahore" }],
      }),
    })) as unknown as typeof fetch;
    await expect(reverseGeocodeAddress(31.51676, 74.3491)).resolves.toBe(
      "Main Boulevard Gulberg, Gulberg III, Lahore"
    );
  });

  it("returns null without calling Mapbox when the token is not set", async () => {
    delete process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    const fetchMock = jest.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    }));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(reverseGeocodeAddress(31.51676, 74.3491)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null when Mapbox returns no features", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    })) as unknown as typeof fetch;
    await expect(reverseGeocodeAddress(0, 0)).resolves.toBeNull();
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
