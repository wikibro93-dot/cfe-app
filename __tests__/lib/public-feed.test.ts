import {
  PUBLIC_FEED_ROUTES,
  GATED_ROUTES,
  isPublicFeedRoute,
  isGatedRoute,
  approximateCoordinate,
  toPublicDish,
  canRevealExactAddress,
  isAvailableDish,
  getFeedEmptyState,
} from "@/lib/public-feed";

describe("public feed routes", () => {
  it("treats / and /feed as public", () => {
    expect(PUBLIC_FEED_ROUTES).toEqual(["/", "/feed"]);
    expect(isPublicFeedRoute("/")).toBe(true);
    expect(isPublicFeedRoute("/feed")).toBe(true);
    expect(isPublicFeedRoute("/post")).toBe(false);
    expect(isPublicFeedRoute("/swaps")).toBe(false);
    expect(isPublicFeedRoute("/login")).toBe(false);
  });

  it("keeps /post, /swaps, /notifications and /profile gated", () => {
    expect(GATED_ROUTES).toEqual(["/post", "/swaps", "/notifications", "/profile"]);
    for (const route of ["/post", "/swaps", "/notifications", "/profile"]) {
      expect(isGatedRoute(route)).toBe(true);
    }
    expect(isGatedRoute("/")).toBe(false);
    expect(isGatedRoute("/feed")).toBe(false);
  });
});

describe("approximateCoordinate", () => {
  it("rounds to 2 decimal places (about 1.1 km)", () => {
    expect(approximateCoordinate(40.7128)).toBe(40.71);
    expect(approximateCoordinate(-74.006)).toBe(-74.01);
    expect(approximateCoordinate(40.71)).toBe(40.71);
    expect(approximateCoordinate(0)).toBe(0);
  });

  it("returns null for missing or invalid coordinates", () => {
    expect(approximateCoordinate(null)).toBeNull();
    expect(approximateCoordinate(undefined)).toBeNull();
    expect(approximateCoordinate(NaN)).toBeNull();
  });
});

describe("toPublicDish", () => {
  const dish = {
    id: "dish-1",
    title: "Mum's Biryani",
    latitude: 40.7128,
    longitude: -74.006,
    address: "123 Main St",
    cookId: "cook-1",
  };

  it("hides the exact address and approximates coordinates by default", () => {
    const result = toPublicDish(dish);
    expect(result.title).toBe("Mum's Biryani");
    expect(result.address).toBeNull();
    expect(result.latitude).toBe(40.71);
    expect(result.longitude).toBe(-74.01);
    // The precise values never leak through.
    expect(result.latitude).not.toBe(40.7128);
    expect(result.longitude).not.toBe(-74.006);
  });

  it("reveals the exact address only when asked, and still approximates coordinates", () => {
    const result = toPublicDish(dish, { revealExactAddress: true });
    expect(result.address).toBe("123 Main St");
    expect(result.latitude).toBe(40.71);
    expect(result.longitude).toBe(-74.01);
  });

  it("reveals the exact coordinates only when asked separately", () => {
    // The address and the pin are separate entitlements: revealing the
    // address must not reveal the pin, and vice versa.
    const exact = toPublicDish(dish, { revealExactCoordinates: true });
    expect(exact.latitude).toBe(40.7128);
    expect(exact.longitude).toBe(-74.006);
    expect(exact.address).toBeNull();
    const both = toPublicDish(dish, {
      revealExactAddress: true,
      revealExactCoordinates: true,
    });
    expect(both.latitude).toBe(40.7128);
    expect(both.longitude).toBe(-74.006);
    expect(both.address).toBe("123 Main St");
  });

  it("passes through a server-computed distance without touching coordinates", () => {
    const result = toPublicDish(dish, { distanceKm: 1.234 });
    expect(result.distanceKm).toBe(1.234);
    // The distance is a radius, not a point: it is served even though the
    // coordinates stay approximate.
    expect(result.latitude).toBe(40.71);
    expect(result.longitude).toBe(-74.01);
    expect(toPublicDish(dish).distanceKm).toBeUndefined();
  });

  it("keeps missing coordinates null", () => {
    const result = toPublicDish({ ...dish, latitude: null, longitude: null });
    expect(result.latitude).toBeNull();
    expect(result.longitude).toBeNull();
    expect(result.address).toBeNull();
  });
});

describe("canRevealExactAddress", () => {
  const dish = {
    cookId: "cook-1",
    swaps: [{ buyerId: "user-1", buyer: { id: "user-1" } }],
  };

  it("never reveals to anonymous visitors", () => {
    expect(canRevealExactAddress({ userId: null, dish })).toBe(false);
    expect(canRevealExactAddress({ userId: undefined, dish })).toBe(false);
  });

  it("reveals to the dish's cook", () => {
    expect(canRevealExactAddress({ userId: "cook-1", dish })).toBe(true);
  });

  it("reveals to a swap participant (buyerId or buyer.id)", () => {
    expect(canRevealExactAddress({ userId: "user-1", dish })).toBe(true);
    expect(
      canRevealExactAddress({
        userId: "user-1",
        dish: { cookId: "cook-1", swaps: [{ buyer: { id: "user-1" } }] },
      }),
    ).toBe(true);
  });

  it("does not reveal to other signed-in users", () => {
    expect(canRevealExactAddress({ userId: "user-2", dish })).toBe(false);
    expect(canRevealExactAddress({ userId: "user-1", dish: { cookId: "cook-1" } })).toBe(false);
  });
});

describe("isAvailableDish", () => {
  const now = new Date("2026-12-19T12:00:00Z");

  it("is available while AVAILABLE and the pickup window is in the future", () => {
    expect(
      isAvailableDish({ status: "AVAILABLE", pickupTo: new Date("2026-12-20T12:00:00Z") }, now),
    ).toBe(true);
  });

  it("is not available once the pickup window has ended", () => {
    expect(
      isAvailableDish({ status: "AVAILABLE", pickupTo: new Date("2026-12-18T12:00:00Z") }, now),
    ).toBe(false);
  });

  it("is not available when not AVAILABLE, even with a future pickup window", () => {
    expect(
      isAvailableDish({ status: "RESERVED", pickupTo: new Date("2026-12-20T12:00:00Z") }, now),
    ).toBe(false);
  });

  it("is not available without a pickup window", () => {
    expect(isAvailableDish({ status: "AVAILABLE", pickupTo: null }, now)).toBe(false);
    expect(isAvailableDish({ status: "AVAILABLE" }, now)).toBe(false);
  });
});

describe("getFeedEmptyState", () => {
  it("reports has-dishes when dishes are available", () => {
    expect(getFeedEmptyState({ totalAvailable: 3, hasActiveFilters: false })).toBe("has-dishes");
    expect(getFeedEmptyState({ totalAvailable: 1, hasActiveFilters: true })).toBe("has-dishes");
  });

  it("reports no-results when filters hide every dish", () => {
    expect(getFeedEmptyState({ totalAvailable: 0, hasActiveFilters: true })).toBe("no-results");
  });

  it("reports empty when there are no dishes at all", () => {
    expect(getFeedEmptyState({ totalAvailable: 0, hasActiveFilters: false })).toBe("empty");
  });
});
