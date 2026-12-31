/**
 * Pure validation for a DIRECT swap's offered dish (launch fix, 24 Dec 2026).
 * A direct swap must offer one of the requester's own AVAILABLE, swappable
 * dishes in return — a direct swap with no offered dish is not a swap.
 * The same checks run in POST /api/swaps; keeping them here makes them
 * testable without a database.
 */
export type OfferedDishForSwap = {
  id: string;
  cookId: string;
  status: string;
  isSwappable: boolean;
} | null;

/**
 * Returns an error message when the offered dish is invalid, or null when
 * the offer is valid. The messages match the ones POST /api/swaps returns.
 */
export function validateDirectSwapOffer(args: {
  offeredDishId: string | null | undefined;
  offeredDish: OfferedDishForSwap | undefined;
  requestedDishId: string;
  requesterId: string;
}): string | null {
  const { offeredDishId, offeredDish, requestedDishId, requesterId } = args;
  if (!offeredDishId) {
    return "Choose one of your dishes to offer in return for a direct swap";
  }
  if (!offeredDish) {
    return "The dish you offered could not be found";
  }
  if (offeredDish.cookId !== requesterId) {
    return "You can only offer one of your own dishes in a direct swap";
  }
  if (offeredDish.id === requestedDishId) {
    return "You cannot offer the same dish you are requesting";
  }
  if (offeredDish.status !== "AVAILABLE") {
    return "The dish you offered is no longer available";
  }
  if (!offeredDish.isSwappable) {
    return "The dish you offered is not available for direct swap";
  }
  return null;
}

/**
 * Whether a swap of the given type may be confirmed. A DIRECT swap can only
 * be confirmed when it carries an offered dish; other swap types are
 * unaffected.
 */
export function canConfirmDirectSwap(
  type: string,
  offeredDishId: string | null | undefined,
): boolean {
  if (type !== "DIRECT") return true;
  return Boolean(offeredDishId);
}

/**
 * Confirm-time re-validation of a DIRECT swap's offered dish (offered-dish
 * reservation round, 31 Dec 2026). Same checks as validateDirectSwapOffer,
 * except the dish's status may be AVAILABLE *or* RESERVED:
 *
 * - RESERVED is the normal case for a swap requested after the reservation
 *   fix — POST /api/swaps reserves the offered dish when the swap is
 *   requested, so by confirm time it is RESERVED, held by this swap.
 *   That reservation is exclusive: every path that claims a dish
 *   (requested dish or offered dish) requires it to be AVAILABLE first,
 *   so no other swap can hold the same dish while this one is pending.
 * - AVAILABLE covers legacy pending swaps requested before the
 *   reservation fix, whose offered dish was never reserved (e.g. the live
 *   Jjjj/Uii swap from 31 Dec 2026).
 *
 * Any other status (EXPIRED, COMPLETED, CANCELLED, PICKED_UP) still
 * refuses the confirm — the offer has gone stale.
 */
export function validateDirectSwapOfferAtConfirm(args: {
  offeredDishId: string | null | undefined;
  offeredDish: OfferedDishForSwap | undefined;
  requestedDishId: string;
  requesterId: string;
}): string | null {
  const { offeredDishId, offeredDish, requestedDishId, requesterId } = args;
  if (!offeredDishId) {
    return "Choose one of your dishes to offer in return for a direct swap";
  }
  if (!offeredDish) {
    return "The dish you offered could not be found";
  }
  if (offeredDish.cookId !== requesterId) {
    return "You can only offer one of your own dishes in a direct swap";
  }
  if (offeredDish.id === requestedDishId) {
    return "You cannot offer the same dish you are requesting";
  }
  if (offeredDish.status !== "AVAILABLE" && offeredDish.status !== "RESERVED") {
    return "The dish you offered is no longer available";
  }
  if (!offeredDish.isSwappable) {
    return "The dish you offered is not available for direct swap";
  }
  return null;
}
