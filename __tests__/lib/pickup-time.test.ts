import {
  formatPickupDayLabel,
  formatPickupRange,
  formatPickupTime,
  parsePickupInstant,
  parsePickupLocalInput,
  toPickupLocalInput,
} from "@/lib/pickup-time";

// Pickup times are Pakistan wall-clock time (Asia/Karachi, UTC+5).
// A 12:00 PM PKT pickup is stored as 07:00Z and must display as 12:00 PM.
describe("pickup-time (Asia/Karachi)", () => {
  it("parses a naive datetime-local value as PKT wall time", () => {
    expect(parsePickupLocalInput("2026-12-23T12:00").toISOString()).toBe("2026-12-23T07:00:00.000Z");
    expect(parsePickupLocalInput("2026-12-23T14:00").toISOString()).toBe("2026-12-23T09:00:00.000Z");
  });

  it("passes ISO strings with a zone through unchanged", () => {
    expect(parsePickupInstant("2026-12-23T07:00:00.000Z").toISOString()).toBe("2026-12-23T07:00:00.000Z");
  });

  it("formats stored UTC instants as PKT local times", () => {
    expect(formatPickupTime("2026-12-23T07:00:00.000Z")).toBe("12:00 PM");
    expect(formatPickupTime("2026-12-23T09:00:00.000Z")).toBe("2:00 PM");
    expect(formatPickupRange("2026-12-23T07:00:00.000Z", "2026-12-23T09:00:00.000Z")).toBe("12:00 PM\u20132:00 PM");
  });

  it("converts a stored instant back to a PKT datetime-local value", () => {
    expect(toPickupLocalInput("2026-12-23T07:00:00.000Z")).toBe("2026-12-23T12:00");
  });

  it("round-trips through the datetime-local form", () => {
    const stored = "2026-12-23T07:00:00.000Z";
    expect(parsePickupLocalInput(toPickupLocalInput(stored)).toISOString()).toBe(stored);
  });

  it("labels a non-today/tomorrow day in PKT", () => {
    expect(formatPickupDayLabel("2027-01-04T07:00:00.000Z")).toBe("Mon, Jan 4");
  });

  it("shows the end date when the window spans days", () => {
    // Pasta, 30 Dec 21:06 PKT – 2 Jan 21:06 PKT: the old format read
    // "9:06 PM–9:06 PM" and hid the three extra days.
    expect(formatPickupRange("2026-12-30T16:06:00.000Z", "2027-01-02T16:06:00.000Z")).toBe(
      "9:06 PM \u2013 Jan 2, 9:06 PM"
    );
    expect(formatPickupRange("2026-12-30T16:06:00.000Z", "2026-12-31T04:06:00.000Z")).toBe(
      "9:06 PM \u2013 Dec 31, 9:06 AM"
    );
  });

  it("keeps same-day windows as times only", () => {
    expect(formatPickupRange("2026-12-23T07:00:00.000Z", "2026-12-23T09:00:00.000Z")).toBe(
      "12:00 PM\u20132:00 PM"
    );
  });
});
