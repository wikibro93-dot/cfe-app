/**
 * Shared dish validation used by the dish create/update APIs and by the
 * post/edit forms, so a bad pickup window or price is rejected with the
 * same clear message on the server and in the browser.
 *
 * A dish is a neighbourly meal, not a banquet: paid dishes cost at most
 * MAX_CREDITS_PER_DISH credits. A dish marked free always stores price 0,
 * even if a stale price was supplied with the request.
 */

export const MAX_CREDITS_PER_DISH = 100;

export const PICKUP_WINDOW_IN_PAST_MESSAGE =
  "Pickup window is in the past — choose a future pickup time.";
export const PICKUP_WINDOW_INVERTED_MESSAGE =
  "Pickup must end after it starts — choose an end time after the start time.";
export const PRICE_TOO_HIGH_MESSAGE =
  `Price cannot be more than ${MAX_CREDITS_PER_DISH} credits.`;
export const PRICE_NOT_POSITIVE_MESSAGE =
  "Price must be more than 0 credits for a paid dish (or mark the dish free).";

/** Returns an error message when the pickup window is bad, otherwise null. */
export function validatePickupWindow(
  pickupFrom: Date | string | null | undefined,
  pickupTo: Date | string | null | undefined,
  now: Date = new Date(),
): string | null {
  const from = pickupFrom instanceof Date ? pickupFrom : new Date(pickupFrom as string);
  const to = pickupTo instanceof Date ? pickupTo : new Date(pickupTo as string);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return "Pickup times must be valid dates.";
  }
  if (to <= from) return PICKUP_WINDOW_INVERTED_MESSAGE;
  if (to <= now) return PICKUP_WINDOW_IN_PAST_MESSAGE;
  return null;
}

/** Returns an error message when the credit price is bad, otherwise null. */
export function validatePriceCredits(
  priceCredits: number | null | undefined,
  isFree: boolean,
): string | null {
  if (isFree) return null;
  if (priceCredits === null || priceCredits === undefined) return null;
  if (!Number.isFinite(priceCredits) || priceCredits <= 0) {
    return PRICE_NOT_POSITIVE_MESSAGE;
  }
  if (priceCredits > MAX_CREDITS_PER_DISH) return PRICE_TOO_HIGH_MESSAGE;
  return null;
}

/** The price to store: a free dish always stores 0, never a stale price. */
export function effectivePriceCredits(
  priceCredits: number | null | undefined,
  isFree: boolean,
): number | undefined {
  if (isFree) return 0;
  if (priceCredits === null || priceCredits === undefined) return undefined;
  return priceCredits;
}

/** Window guard (model change, 1 Jan 2027: dishes carry no credit price
 * any more, so there is no price to validate here). validatePriceCredits
 * below is kept for the legacy priced dishes still in the database. */
export function validateDishInput(input: {
  pickupFrom: Date | string | null | undefined;
  pickupTo: Date | string | null | undefined;
  now?: Date;
}): string | null {
  return validatePickupWindow(input.pickupFrom, input.pickupTo, input.now);
}
