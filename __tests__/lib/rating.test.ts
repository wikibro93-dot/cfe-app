import { isRatingDue, RATING_REMINDER_AFTER_MS } from "@/lib/rating";

describe("isRatingDue", () => {
  const pickup = new Date("2026-12-20T12:00:00.000Z");
  const hour = 60 * 60 * 1000;

  it("waits 24 hours after pickup", () => {
    expect(RATING_REMINDER_AFTER_MS).toBe(24 * hour);
  });

  it("is not due at pickup time", () => {
    expect(isRatingDue(pickup, pickup)).toBe(false);
  });

  it("is not due before 24 hours have passed", () => {
    expect(isRatingDue(pickup, new Date(pickup.getTime() + 23 * hour))).toBe(false);
  });

  it("is due exactly 24 hours after pickup", () => {
    expect(isRatingDue(pickup, new Date(pickup.getTime() + RATING_REMINDER_AFTER_MS))).toBe(true);
  });

  it("is due after the reminder window (30 hours)", () => {
    expect(isRatingDue(pickup, new Date(pickup.getTime() + 30 * hour))).toBe(true);
  });

  it("is not due without a pickup time", () => {
    expect(isRatingDue(null, pickup)).toBe(false);
    expect(isRatingDue(undefined, pickup)).toBe(false);
  });

  it("is not due for an invalid pickup time", () => {
    expect(isRatingDue("not-a-date", pickup)).toBe(false);
  });

  it("accepts an ISO string pickup time", () => {
    expect(isRatingDue("2026-12-20T12:00:00.000Z", new Date("2026-12-21T12:00:00.000Z"))).toBe(true);
  });
});
