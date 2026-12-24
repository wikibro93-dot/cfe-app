import { resolveDishPlace } from "@/lib/geo";

describe("resolveDishPlace", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("keeps a real client-sent city/country and never calls the geocoder", async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      resolveDishPlace({ latitude: 31.50963, longitude: 74.34405, city: "Lahore", country: "Pakistan" })
    ).resolves.toEqual({ city: "Lahore", country: "Pakistan" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reverse-geocodes the pin when the client sent Unknown", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      json: async () => ({ address: { city: "Lahore", country: "Pakistan" } }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      resolveDishPlace({ latitude: 31.50963, longitude: 74.34405, city: "Unknown", country: "Unknown" })
    ).resolves.toEqual({ city: "Lahore", country: "Pakistan" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("addressdetails=1");
  });

  it("fills only the missing half of the place", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      json: async () => ({ address: { city: "Lahore", country: "Pakistan" } }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      resolveDishPlace({ latitude: 31.50963, longitude: 74.34405, city: "Lahore", country: "Unknown" })
    ).resolves.toEqual({ city: "Lahore", country: "Pakistan" });
  });

  it("falls back to Unknown when the lookup fails", async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error("network down"));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      resolveDishPlace({ latitude: 31.50963, longitude: 74.34405, city: "Unknown", country: "Unknown" })
    ).resolves.toEqual({ city: "Unknown", country: "Unknown" });
  });
});
