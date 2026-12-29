// WhatsApp pickup coordination helpers.
// A WhatsApp number is stored on the user's profile (User.phone) and is only
// shared with the other party of a swap once that swap is CONFIRMED.

/**
 * Normalise a phone number for wa.me links: strip spaces, dashes and other
 * separators, and keep an explicit +CC country code as-is. When the number
 * starts with a trunk 0, replace it with the detected country calling code
 * passed by the caller (03XX... becomes <code>...); without a code, the 0
 * is dropped and the national digits are returned as-is.
 * Returns null when there is no usable number.
 */
export function normalizeWhatsAppNumber(
  phone: string | null | undefined,
  countryCode?: string | null,
): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+")) {
    const digits = trimmed.slice(1).replace(/\D/g, "");
    return digits ? digits : null;
  }
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0")) {
    const withoutZero = digits.slice(1);
    const code = (countryCode ?? "").replace(/[^0-9]/g, "");
    if (!withoutZero) return null;
    return code ? code + withoutZero : withoutZero;
  }
  return digits;
}

// Country-code prefix for the profile WhatsApp field (launch fix, 24 Dec
// 2026)

const COUNTRY_CALLING_CODES: Record<string, string> = {
  Pakistan: "92",
  India: "91",
  Bangladesh: "880",
  "Sri Lanka": "94",
  Nepal: "977",
  Afghanistan: "93",
  "United States": "1",
  "United Kingdom": "44",
  Canada: "1",
  "United Arab Emirates": "971",
  "Saudi Arabia": "966",
  Qatar: "974",
  Kuwait: "965",
  Oman: "968",
  Bahrain: "973",
  Australia: "61",
};

/**
 * Country calling code for the profile WhatsApp prefix, derived from the
 * user's saved country. Returns null when the country is missing or not
 * in the table - the caller must not assume a code in that case.
 */
export function getWhatsAppCountryCode(country?: string | null): string | null {
  if (!country) return null;
  const entry = Object.entries(COUNTRY_CALLING_CODES).find(
    ([name]) => name.toLowerCase() === country.trim().toLowerCase(),
  );
  return entry ? entry[1] : null;
}

/**
 * Split a stored phone number into its country code and national part, so
 * the profile field can show the code as a fixed prefix and the user types
 * only the mobile number. A leading 0 is treated as the trunk prefix and
 * dropped; an existing code (any known one) is kept as-is.
 */
export function splitWhatsAppNumber(
  phone: string | null | undefined,
  country?: string | null,
): { countryCode: string | null; nationalNumber: string } {
  const fallbackCode = getWhatsAppCountryCode(country);
  const normalized = normalizeWhatsAppNumber(phone);
  if (!normalized) return { countryCode: fallbackCode, nationalNumber: "" };
  let digits = normalized;
  if (digits.startsWith("0")) digits = digits.slice(1);
  const codes = [...new Set(Object.values(COUNTRY_CALLING_CODES))].sort(
    (a, b) => b.length - a.length,
  );
  for (const code of codes) {
    if (digits.startsWith(code)) {
      return { countryCode: code, nationalNumber: digits.slice(code.length) };
    }
  }
  return { countryCode: fallbackCode, nationalNumber: digits };
}

/**
 * Recombine a country code and the national number typed in the profile
 * field. Drops a leading 0, and never prefixes another code when the
 * pasted number already carries one (a +44 number stays +44 even when
 * the detected code is 92).
 */
export function combineWhatsAppNumber(
  countryCode: string,
  nationalNumber: string,
): string {
  const code = countryCode.replace(/[^0-9]/g, "");
  let national = nationalNumber.replace(/[^0-9]/g, "");
  if (!national) return "";
  while (national.startsWith("0")) national = national.slice(1);
  if (!national) return "";
  // A pasted full international number already carries a code - never
  // prefix another one on top of it.
  const knownCodes = [...new Set(Object.values(COUNTRY_CALLING_CODES))].sort(
    (a, b) => b.length - a.length,
  );
  if (knownCodes.some((known) => national.startsWith(known))) return national;
  return code ? code + national : national;
}

// Same countries as COUNTRY_CALLING_CODES, keyed by ISO region code so a
// device locale (e.g. "en-US" or "ur-PK") can hint the calling code.
const REGION_CALLING_CODES: Record<string, string> = {
  PK: "92",
  IN: "91",
  BD: "880",
  LK: "94",
  NP: "977",
  AF: "93",
  US: "1",
  GB: "44",
  CA: "1",
  AE: "971",
  SA: "966",
  QA: "974",
  KW: "965",
  OM: "968",
  BH: "973",
  AU: "61",
};

/**
 * Calling code hinted by a device locale such as "en-US" or "ur-PK".
 * Returns null when the locale carries no known region.
 */
export function getCallingCodeFromLocale(locale?: string | null): string | null {
  if (!locale) return null;
  const region = locale
    .replace("_", "-")
    .split("-")
    .reverse()
    .find((part) => /^[A-Za-z]{2}$/.test(part));
  if (!region) return null;
  return REGION_CALLING_CODES[region.toUpperCase()] ?? null;
}

/** Loose validation for a WhatsApp number: digits with an optional leading +. */
export function isValidWhatsAppNumber(phone: string): boolean {
  const digits = phone.trim().replace(/^\+/, "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

/** Build the wa.me link for a pickup chat, with the prefilled message. */
export function buildWhatsAppUrl(
  phone: string | null | undefined,
  dishTitle: string,
): string | null {
  const number = normalizeWhatsAppNumber(phone);
  if (!number) return null;
  const message = `Hi! I'm picking up your dish '${dishTitle}' from Community Food Exchange.`;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

/**
 * The WhatsApp button is shown only to the two participants of a swap, and
 * only once the swap is CONFIRMED or PICKED_UP — never while merely
 * REQUESTED, and never to anyone else.
 */
export function shouldShowWhatsAppButton(args: {
  status: string;
  isParticipant: boolean;
}): boolean {
  return (
    args.isParticipant &&
    (args.status === "CONFIRMED" || args.status === "PICKED_UP")
  );
}

/**
 * The pickup-location share button ("Share location on WhatsApp") is shown
 * only once the swap is CONFIRMED, PICKED_UP or COMPLETED — never while
 * merely REQUESTED. The button shares a Google Maps link to the dish's
 * exact pickup pin and address, so showing it on a pending swap would let
 * either party forward the cook's exact home pin to anyone on WhatsApp
 * before the swap is confirmed. Unlike shouldShowWhatsAppButton it also
 * covers COMPLETED: after completion the parties already share the
 * location, so sharing it again is harmless.
 */
export function shouldShowLocationShare(status: string): boolean {
  return (
    status === "CONFIRMED" || status === "PICKED_UP" || status === "COMPLETED"
  );
}
