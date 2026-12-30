import {
  normalizeWhatsAppNumber,
  isValidWhatsAppNumber,
  buildWhatsAppUrl,
  shouldShowWhatsAppButton,
  shouldShowLocationShare,
  getWhatsAppCountryCode,
  splitWhatsAppNumber,
  combineWhatsAppNumber,
  getCallingCodeFromLocale,
} from "@/lib/whatsapp";

describe("normalizeWhatsAppNumber", () => {
  it("replaces a leading 0 with the detected country's code", () => {
    expect(normalizeWhatsAppNumber("03001234567", "92")).toBe("923001234567");
    expect(normalizeWhatsAppNumber("03001234567", "1")).toBe("13001234567");
    expect(normalizeWhatsAppNumber("03001234567")).toBe("3001234567");
  });

  it("keeps an explicit +92 country code", () => {
    expect(normalizeWhatsAppNumber("+923001234567")).toBe("923001234567");
    expect(normalizeWhatsAppNumber("+13001234567")).toBe("13001234567");
  });

  it("strips spaces and dashes", () => {
    expect(normalizeWhatsAppNumber("0300 123-4567")).toBe("3001234567");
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
      "https://wa.me/3001234567?text=" +
        encodeURIComponent(
          "Hi! I'm picking up your dish 'Mum's Biryani' from Community Food Exchange."
        )
    );
  });

  it("builds a wa.me URL for a US number", () => {
    expect(buildWhatsAppUrl("+13001234567", "Mum's Biryani")).toBe("https://wa.me/13001234567?text=" + encodeURIComponent("Hi! I'm picking up your dish 'Mum's Biryani' from Community Food Exchange."));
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

describe("shouldShowLocationShare", () => {
  it("is hidden while the swap is merely PENDING or CANCELLED", () => {
    expect(shouldShowLocationShare("PENDING")).toBe(false);
    expect(shouldShowLocationShare("CANCELLED")).toBe(false);
  });

  it("is shown once the swap is CONFIRMED, PICKED_UP or COMPLETED", () => {
    expect(shouldShowLocationShare("CONFIRMED")).toBe(true);
    expect(shouldShowLocationShare("PICKED_UP")).toBe(true);
    expect(shouldShowLocationShare("COMPLETED")).toBe(true);
  });
});

describe("getWhatsAppCountryCode", () => {
  it("returns 92 for Pakistan", () => {
    expect(getWhatsAppCountryCode("Pakistan")).toBe("92");
    expect(getWhatsAppCountryCode("pakistan")).toBe("92");
  });

  it("returns null when the country is missing or unknown", () => {
    expect(getWhatsAppCountryCode()).toBeNull();
    expect(getWhatsAppCountryCode(null)).toBeNull();
    expect(getWhatsAppCountryCode("")).toBeNull();
    expect(getWhatsAppCountryCode("Atlantis")).toBeNull();
  });

  it("returns the saved country's code for other countries", () => {
    expect(getWhatsAppCountryCode("United States")).toBe("1");
    expect(getWhatsAppCountryCode("United Kingdom")).toBe("44");
    expect(getWhatsAppCountryCode("India")).toBe("91");
  });
});

describe("splitWhatsAppNumber", () => {
  it("returns no code when no country is known", () => {
    expect(splitWhatsAppNumber(null, null)).toEqual({ countryCode: null, nationalNumber: "" });
    expect(splitWhatsAppNumber("03001234567", null)).toEqual({ countryCode: null, nationalNumber: "3001234567" });
  });

  it("splits a stored US number into code 1 and the national number", () => {
    expect(splitWhatsAppNumber("13001234567", "United States")).toEqual({ countryCode: "1", nationalNumber: "3001234567" });
    expect(splitWhatsAppNumber("03001234567", "United States")).toEqual({ countryCode: "1", nationalNumber: "3001234567" });
  });

  it("splits a stored Pakistani number into code 92 and the national number", () => {
    expect(splitWhatsAppNumber("923001234567", "Pakistan")).toEqual({
      countryCode: "92",
      nationalNumber: "3001234567",
    });
    expect(splitWhatsAppNumber("03001234567", "Pakistan")).toEqual({
      countryCode: "92",
      nationalNumber: "3001234567",
    });
  });

  it("keeps an existing foreign code instead of substituting the detected one", () => {
    expect(splitWhatsAppNumber("+13001234567", "Pakistan")).toEqual({
      countryCode: "1",
      nationalNumber: "3001234567",
    });
  });

  it("returns the detected code with an empty national number when nothing is stored", () => {
    expect(splitWhatsAppNumber(null, "Pakistan")).toEqual({
      countryCode: "92",
      nationalNumber: "",
    });
    expect(splitWhatsAppNumber("", "United Kingdom")).toEqual({
      countryCode: "44",
      nationalNumber: "",
    });
  });
});

describe("getCallingCodeFromLocale", () => {
  it("maps a locale region to its calling code", () => {
    expect(getCallingCodeFromLocale("en-US")).toBe("1");
    expect(getCallingCodeFromLocale("ur-PK")).toBe("92");
    expect(getCallingCodeFromLocale("en-GB")).toBe("44");
  });

  it("returns null when the locale carries no known region", () => {
    expect(getCallingCodeFromLocale("en")).toBeNull();
    expect(getCallingCodeFromLocale("")).toBeNull();
    expect(getCallingCodeFromLocale(null)).toBeNull();
    expect(getCallingCodeFromLocale("es-419")).toBeNull();
    expect(getCallingCodeFromLocale("de-DE")).toBeNull();
  });
});

describe("combineWhatsAppNumber", () => {
  it("prefixes the national number with the country code", () => {
    expect(combineWhatsAppNumber("92", "3001234567")).toBe("923001234567");
  });

  it("never doubles the code, and keeps a pasted foreign code as-is", () => {
    expect(combineWhatsAppNumber("92", "923001234567")).toBe("923001234567");
    expect(combineWhatsAppNumber("92", "+923001234567")).toBe("923001234567");
    expect(combineWhatsAppNumber("92", "+447911123456")).toBe("447911123456");
  });

  it("strips a leading 0 from the typed number", () => {
    expect(combineWhatsAppNumber("92", "03001234567")).toBe("923001234567");
  });

  it("returns an empty string when nothing was typed, and round-trips through normalisation", () => {
    expect(combineWhatsAppNumber("92", "")).toBe("");
    expect(normalizeWhatsAppNumber(combineWhatsAppNumber("92", "3001234567"))).toBe("923001234567");
    expect(normalizeWhatsAppNumber(combineWhatsAppNumber("1", "3001234567"), "1")).toBe("13001234567");
  });
});
  
