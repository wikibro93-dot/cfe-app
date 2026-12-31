import {
  estimateDrivingEtaMinutes,
  fetchDrivingRoute,
  DRIVING_SPEED_KMH,
} from "@/lib/route";

describe("estimateDrivingEtaMinutes", () => {
  it("uses a 50 km/h driving estimate when stationary", () => {
    expect(DRIVING_SPEED_KMH).toBe(50);
    // The old 15 km/h walking fallback turned 521.7 km into 2087 min;
    // the driving estimate is ~626 min.
    expect(estimateDrivingEtaMinutes(521700, 0)).toBeCloseTo(626.04, 1);
    expect(estimateDrivingEtaMinutes(521700)).toBeCloseTo(626.04, 1);
  });

  it("uses live GPS speed when the device is actually moving", () => {
    expect(estimateDrivingEtaMinutes(60000, 60)).toBeCloseTo(60, 5);
  });

  it("ignores a sub-1 km/h GPS speed as stationary", () => {
    expect(estimateDrivingEtaMinutes(50000, 0.5)).toBeCloseTo(60, 5);
  });
});

describe("fetchDrivingRoute (OSRM)", () => {
  const osrmResponse = {
    routes: [
      {
        distance: 521700,
        duration: 37560,
        geometry: {
          type: "LineString",
          coordinates: [
            [73.77, 36.18],
            [74.0, 35.5],
            [74.3436, 31.5497],
          ],
        },
      },
    ],
  };

  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("parses an OSRM route into metres, seconds and [lat, lng] geometry", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => osrmResponse,
    })) as unknown as typeof fetch;
    const route = await fetchDrivingRoute(
      { lat: 36.18, lng: 73.77 },
      { lat: 31.5497, lng: 74.3436 }
    );
    expect(route).toEqual({
      distanceMeters: 521700,
      durationSeconds: 37560,
      geometry: [
        [36.18, 73.77],
        [35.5, 74.0],
        [31.5497, 74.3436],
      ],
    });
    // OSRM takes lng,lat pairs in the URL path.
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("73.77,36.18;74.3436,31.5497"),
      expect.anything()
    );
  });

  it("returns null on a non-OK response", async () => {
    global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch;
    await expect(
      fetchDrivingRoute({ lat: 36.18, lng: 73.77 }, { lat: 31.5, lng: 74.3 })
    ).resolves.toBeNull();
  });

  it("returns null when OSRM returns no routes", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ routes: [] }),
    })) as unknown as typeof fetch;
    await expect(
      fetchDrivingRoute({ lat: 36.18, lng: 73.77 }, { lat: 31.5, lng: 74.3 })
    ).resolves.toBeNull();
  });

  it("returns null when the fetch itself fails", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(
      fetchDrivingRoute({ lat: 36.18, lng: 73.77 }, { lat: 31.5, lng: 74.3 })
    ).resolves.toBeNull();
  });
});
