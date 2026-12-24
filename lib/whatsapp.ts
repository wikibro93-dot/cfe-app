// WhatsApp pickup coordination helpers.
// A WhatsApp number is stored on the user's profile (User.phone) and is only
// shared with the other party of a swap once that swap is CONFIRMED.

/**
 * Normalise a phone number for wa.me links: strip spaces, dashes and other
 * separators, convert a leading 0 to the Pakistan country code 92
 * (03XX... becomes 92...), and keep an explicit +CC country code as-is.
 * Returns null when there is no usable number.
 */
export function normalizeWhatsAppNumber(
  phone: string | null | undefined,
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
    return withoutZero ? `92${withoutZero}` : null;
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
 * user's saved country. Defaults to 92 (Pakistan) when unknown.
 */
export function getWhatsAppCountryCode(country?: string | null): string {
  if (!country) return "92";
  const entry = Object.entries(COUNTRY_CALLING_CODES).find(
    ([name]) => name.toLowerCase() === country.trim().toLowerCase(),
  );
  return entry ? entry[1] : "92";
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
): { countryCode: string; nationalNumber: string } {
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
 * field. Drops a leading 0 and never doubles the code when the user pastes
 * a full number.
 */
export function combineWhatsAppNumber(
  countryCode: string,
  nationalNumber: string,
): string {
  const code = countryCode.replace(/[^0-9]/g, "");
  let national = nationalNumber.replace(/[^0-9]/g, "");
  if (!national) return "";
  if (code && national.startsWith(code)) national = national.slice(code.length);
  while (national.startsWith("0")) national = national.slice(1);
  return code ? code + national : national;
}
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
