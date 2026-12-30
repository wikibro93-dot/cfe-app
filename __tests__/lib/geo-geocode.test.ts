import {
  addressGeocodeCandidates,
  geocodeAddress,
  reverseGeocodeAddress,
  requestLiveLocation,
  LIVE_LOCATION_DENIED_MESSAGE,
  LIVE_LOCATION_UNAVAILABLE_MESSAGE,
  LIVE_LOCATION_TIMEOUT_MESSAGE,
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

describe("global geocoding (no country restriction)", () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });
  it("sends a global Mapbox request and takes the first feature, wherever it is", async () => {
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN = "test-token";
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ({ features: [
        { center: [8.1266, 35.4005], place_name: "Tebessa, Algeria", context: [{ short_code: "dz" }] },
        { center: [74.34405, 31.50963], place_name: "Gulberg III, Lahore, Pakistan", context: [{ short_code: "pk" }] },
      ] }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const result = await geocodeAddress("House 12, Street 1, Gulberg III, Lahore");
    expect(result?.latitude).toBeCloseTo(35.4005, 4);
    expect(result?.longitude).toBeCloseTo(8.1266, 4);
    expect(calls[0]).not.toContain("country=pk");
    expect(calls[0]).not.toContain("bbox=");
    expect(calls[0]).not.toContain("proximity=");
    expect(calls[0]).toContain("limit=5");
  });
  it("returns null when Mapbox returns no features", async () => {
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN = "test-token";
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ features: [] }) } as unknown as Response)) as unknown as typeof fetch;
    expect(await geocodeAddress("Gulberg III, Lahore")).toBeNull();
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
        features: [{ center: [74.3491, 31.51676], place_name: "Main Boulevard Gulberg, Gulberg III, Lahore", context: [{ short_code: "pk" }] }],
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

  function mockGeolocation(
    impl: (
      success: PositionCallback,
      error: PositionErrorCallback,
      options?: PositionOptions
    ) => void
  ) {
    const fn = jest.fn(impl);
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: fn },
      configurable: true,
    });
    return fn;
  }

  function positionError(code: number) {
    return { code, message: "mock error" } as GeolocationPositionError;
  }

  it("resolves with the device position once, exact (not approximate)", async () => {
    mockGeolocation((success) =>
      success({
        coords: { latitude: 31.51676, longitude: 74.3491 } as GeolocationCoordinates,
      } as GeolocationPosition)
    );
    await expect(requestLiveLocation()).resolves.toEqual({
      latitude: 31.51676,
      longitude: 74.3491,
      approximate: false,
    });
  });

  it("asks for a high-accuracy fix with a 30 s timeout", async () => {
    const fn = mockGeolocation((success) =>
      success({
        coords: { latitude: 31.51676, longitude: 74.3491 } as GeolocationCoordinates,
      } as GeolocationPosition)
    );
    await requestLiveLocation();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][2]).toEqual({
      enableHighAccuracy: true,
      timeout: 30000,
      maximumAge: 0,
    });
  });

  it("rejects with a distinct message when the position is denied, without retrying", async () => {
    const fn = mockGeolocation((_success, error) => error(positionError(1)));
    await expect(requestLiveLocation()).rejects.toThrow(LIVE_LOCATION_DENIED_MESSAGE);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("rejects with a distinct message when no GPS fix is available, without retrying", async () => {
    const fn = mockGeolocation((_success, error) => error(positionError(2)));
    await expect(requestLiveLocation()).rejects.toThrow(LIVE_LOCATION_UNAVAILABLE_MESSAGE);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries once at low accuracy on timeout and resolves approximate", async () => {
    const fn = mockGeolocation((_success, error, options) => {
      if (options?.enableHighAccuracy) {
        error(positionError(3));
        return;
      }
      _success({
        coords: { latitude: 31.52, longitude: 74.35 } as GeolocationCoordinates,
      } as GeolocationPosition);
    });
    await expect(requestLiveLocation()).resolves.toEqual({
      latitude: 31.52,
      longitude: 74.35,
      approximate: true,
    });
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn.mock.calls[1][2]).toEqual({
      enableHighAccuracy: false,
      timeout: 15000,
      maximumAge: 0,
    });
  });

  it("rejects with the timeout message when the retry also times out", async () => {
    const fn = mockGeolocation((_success, error) => error(positionError(3)));
    await expect(requestLiveLocation()).rejects.toThrow(LIVE_LOCATION_TIMEOUT_MESSAGE);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
