import {
  normalizeWhatsAppNumber,
  isValidWhatsAppNumber,
  buildWhatsAppUrl,
  shouldShowWhatsAppButton,
} from "@/lib/whatsapp";

describe("normalizeWhatsAppNumber", () => {
  it("converts a leading 0 to the Pakistan country code 92", () => {
    expect(normalizeWhatsAppNumber("03001234567")).toBe("923001234567");
  });

  it("keeps an explicit +92 country code", () => {
    expect(normalizeWhatsAppNumber("+923001234567")).toBe("923001234567");
  });

  it("strips spaces and dashes", () => {
    expect(normalizeWhatsAppNumber("0300 123-4567")).toBe("923001234567");
    expect(normalizeWhatsAppNumber("+92 300 123 4567")).toBe("923001234567");
  });

  it("returns null for a missing number", () => {
    expect(normalizeWhatsAppNumber(null)).toBeNull();
    expect(normalizeWhatsAppNumber(undefined)).toBeNull();
    expect(normalizeWhatsAppNumber("")).toBeNull();
    expect(normalizeWhatsAppNumber("   ")).toBeNull();
  });
});

describe("isValidWhatsAppNumber", () => {
  it("accepts a Pakistani mobile number with or without the country code", () => {
    expect(isValidWhatsAppNumber("03001234567")).toBe(true);
    expect(isValidWhatsAppNumber("+923001234567")).toBe(true);
  });

  it("rejects numbers that are too short or empty", () => {
    expect(isValidWhatsAppNumber("123")).toBe(false);
    expect(isValidWhatsAppNumber("")).toBe(false);
  });
});

describe("buildWhatsAppUrl", () => {
  it("builds a wa.me URL with the prefilled pickup message", () => {
    expect(buildWhatsAppUrl("03001234567", "Mum's Biryani")).toBe(
      "https://wa.me/923001234567?text=" +
        encodeURIComponent(
          "Hi! I'm picking up your dish 'Mum's Biryani' from Community Food Exchange."
        )
    );
  });

  it("returns null when the other party has no number", () => {
    expect(buildWhatsAppUrl(null, "Mum's Biryani")).toBeNull();
    expect(buildWhatsAppUrl("", "Mum's Biryani")).toBeNull();
  });
});

describe("shouldShowWhatsAppButton", () => {
  it("is hidden while the swap is merely PENDING", () => {
    expect(
      shouldShowWhatsAppButton({ status: "PENDING", isParticipant: true })
    ).toBe(false);
  });

  it("is hidden from non-participants", () => {
    expect(
      shouldShowWhatsAppButton({ status: "CONFIRMED", isParticipant: false })
    ).toBe(false);
  });

  it("is shown to a participant once the swap is CONFIRMED or PICKED_UP", () => {
    expect(
      shouldShowWhatsAppButton({ status: "CONFIRMED", isParticipant: true })
    ).toBe(true);
    expect(
      shouldShowWhatsAppButton({ status: "PICKED_UP", isParticipant: true })
    ).toBe(true);
  });

  it("is hidden once the swap is COMPLETED or CANCELLED", () => {
    expect(
      shouldShowWhatsAppButton({ status: "COMPLETED", isParticipant: true })
    ).toBe(false);
    expect(
      shouldShowWhatsAppButton({ status: "CANCELLED", isParticipant: true })
    ).toBe(false);
  });
});
