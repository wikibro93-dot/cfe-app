import {
  MAX_CREDITS_PER_DISH,
  effectivePriceCredits,
  validateDishInput,
  validatePickupWindow,
  validatePriceCredits,
} from "@/lib/dish-validation";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const FUTURE_FROM = new Date("2026-12-24T12:00:00.000Z");
const FUTURE_TO = new Date("2026-12-24T14:00:00.000Z");
const PAST_FROM = new Date("2026-12-22T10:00:00.000Z");
const PAST_TO = new Date("2026-12-22T12:00:00.000Z");

describe("validatePickupWindow", () => {
  it("accepts a future pickup window", () => {
    expect(validatePickupWindow(FUTURE_FROM, FUTURE_TO, NOW)).toBeNull();
  });

  it("rejects a pickup window entirely in the past (N2)", () => {
    expect(validatePickupWindow(PAST_FROM, PAST_TO, NOW)).toMatch(/past/i);
  });

  it("rejects a pickup window that ends before it starts (N3)", () => {
    expect(validatePickupWindow(FUTURE_TO, FUTURE_FROM, NOW)).toMatch(
      /after it starts/i,
    );
  });

  it("rejects invalid pickup dates", () => {
    expect(validatePickupWindow("not-a-date", FUTURE_TO, NOW)).toMatch(
      /valid dates/i,
    );
  });
});

describe("validatePriceCredits", () => {
  it("caps the price at 100 credits (N4)", () => {
    expect(MAX_CREDITS_PER_DISH).toBe(100);
    expect(validatePriceCredits(999999, false)).toMatch(/more than 100/);
    expect(validatePriceCredits(101, false)).not.toBeNull();
    expect(validatePriceCredits(100, false)).toBeNull();
  });

  it("rejects zero and negative prices for a paid dish", () => {
    expect(validatePriceCredits(0, false)).toMatch(/more than 0/);
    expect(validatePriceCredits(-5, false)).toMatch(/more than 0/);
  });

  it("allows an omitted price, and any supplied price for a free dish", () => {
    expect(validatePriceCredits(undefined, false)).toBeNull();
    expect(validatePriceCredits(999999, true)).toBeNull();
  });
});

describe("effectivePriceCredits", () => {
  it("stores 0 for a free dish even when a stale price was supplied", () => {
    expect(effectivePriceCredits(10, true)).toBe(0);
  });

  it("keeps the price for a paid dish", () => {
    expect(effectivePriceCredits(5, false)).toBe(5);
  });
});

describe("validateDishInput", () => {
  it("rejects a past window, an inverted window and an over-cap price", () => {
    expect(
      validateDishInput({
        pickupFrom: PAST_FROM,
        pickupTo: PAST_TO,
        priceCredits: 5,
        isFree: false,
        now: NOW,
      }),
    ).toMatch(/past/i);
    expect(
      validateDishInput({
        pickupFrom: FUTURE_TO,
        pickupTo: FUTURE_FROM,
        priceCredits: 5,
        isFree: false,
        now: NOW,
      }),
    ).toMatch(/after it starts/i);
    expect(
      validateDishInput({
        pickupFrom: FUTURE_FROM,
        pickupTo: FUTURE_TO,
        priceCredits: 999999,
        isFree: false,
        now: NOW,
      }),
    ).toMatch(/more than 100/);
  });

  it("accepts a valid paid dish and a free dish", () => {
    expect(
      validateDishInput({
        pickupFrom: FUTURE_FROM,
        pickupTo: FUTURE_TO,
        priceCredits: 5,
        isFree: false,
        now: NOW,
      }),
    ).toBeNull();
    expect(
      validateDishInput({
        pickupFrom: FUTURE_FROM,
        pickupTo: FUTURE_TO,
        priceCredits: 10,
        isFree: true,
        now: NOW,
      }),
    ).toBeNull();
  });
});
