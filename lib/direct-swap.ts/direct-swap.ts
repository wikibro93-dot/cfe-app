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
