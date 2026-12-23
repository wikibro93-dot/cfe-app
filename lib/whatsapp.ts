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
 * Format a stored phone number for display on the profile page.
 * A normalised Pakistani number (92300...) is shown as +92 300 1234567;
 * anything else is shown as stored.
 */
export function formatPhone(phone: string): string {
  const digits = normalizeWhatsAppNumber(phone);
  if (!digits) return phone;
  if (digits.startsWith("92") && digits.length === 12) {
    return `+92 ${digits.slice(2, 5)} ${digits.slice(5)}`;
  }
  return `+${digits}`;
}
