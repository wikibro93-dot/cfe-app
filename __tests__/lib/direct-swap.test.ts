import { validateDirectSwapOffer, validateDirectSwapOfferAtConfirm, canConfirmDirectSwap } from "@/lib/direct-swap";

const requesterId = "user-requester";
const requestedDishId = "dish-requested";
const validOfferedDish = {
  id: "dish-offered",
  cookId: requesterId,
  status: "AVAILABLE",
  isSwappable: true,
};
function validArgs() {
  return {
    offeredDishId: "dish-offered",
    offeredDish: validOfferedDish,
    requestedDishId,
    requesterId,
  };
}
describe("validateDirectSwapOffer", () => {
  it("accepts a valid offer: the requester's own AVAILABLE, swappable dish", () => {
    expect(validateDirectSwapOffer(validArgs())).toBeNull();
  });
  it("rejects a direct swap with no dish offered", () => {
    expect(
      validateDirectSwapOffer({ ...validArgs(), offeredDishId: undefined }),
    ).toBe("Choose one of your dishes to offer in return for a direct swap");
    expect(validateDirectSwapOffer({ ...validArgs(), offeredDishId: "" })).toBe(
      "Choose one of your dishes to offer in return for a direct swap",
    );
  });
  it("rejects an offered dish that cannot be found", () => {
    expect(
      validateDirectSwapOffer({ ...validArgs(), offeredDish: null }),
    ).toBe("The dish you offered could not be found");
  });
  it("rejects an offered dish that belongs to someone else", () => {
    expect(
      validateDirectSwapOffer({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, cookId: "user-someone-else" },
      }),
    ).toBe("You can only offer one of your own dishes in a direct swap");
  });
  it("rejects offering the same dish being requested", () => {
    expect(
      validateDirectSwapOffer({
        ...validArgs(),
        offeredDishId: requestedDishId,
        offeredDish: { ...validOfferedDish, id: requestedDishId },
      }),
    ).toBe("You cannot offer the same dish you are requesting");
  });
  it("rejects an offered dish that is no longer available", () => {
    expect(
      validateDirectSwapOffer({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, status: "RESERVED" },
      }),
    ).toBe("The dish you offered is no longer available");
  });
  it("rejects an offered dish that is not swappable", () => {
    expect(
      validateDirectSwapOffer({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, isSwappable: false },
      }),
    ).toBe("The dish you offered is not available for direct swap");
  });
});
describe("validateDirectSwapOfferAtConfirm", () => {
  // Confirm-time variant (offered-dish reservation round, 31 Dec 2026):
  // same checks as the request-time validator, except RESERVED is valid —
  // a swap requested after the reservation fix holds its offered dish
  // RESERVED from request time, so AVAILABLE-only would refuse every
  // confirm. AVAILABLE stays valid for legacy pending swaps requested
  // before the fix, whose offered dish was never reserved.
  it("accepts a RESERVED offered dish — the normal case, held by this swap", () => {
    expect(
      validateDirectSwapOfferAtConfirm({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, status: "RESERVED" },
      }),
    ).toBeNull();
  });
  it("accepts an AVAILABLE offered dish — legacy pending swaps", () => {
    expect(validateDirectSwapOfferAtConfirm(validArgs())).toBeNull();
  });
  it("refuses an offered dish that expired after request", () => {
    expect(
      validateDirectSwapOfferAtConfirm({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, status: "EXPIRED" },
      }),
    ).toBe("The dish you offered is no longer available");
  });
  it("refuses an offered dish that was picked up or completed elsewhere", () => {
    expect(
      validateDirectSwapOfferAtConfirm({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, status: "PICKED_UP" },
      }),
    ).toBe("The dish you offered is no longer available");
    expect(
      validateDirectSwapOfferAtConfirm({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, status: "COMPLETED" },
      }),
    ).toBe("The dish you offered is no longer available");
  });
  it("refuses an offered dish that belongs to someone else", () => {
    expect(
      validateDirectSwapOfferAtConfirm({
        ...validArgs(),
        offeredDish: { ...validOfferedDish, cookId: "user-someone-else" },
      }),
    ).toBe("You can only offer one of your own dishes in a direct swap");
  });
  it("refuses an offered dish that no longer exists", () => {
    expect(
      validateDirectSwapOfferAtConfirm({ ...validArgs(), offeredDish: null }),
    ).toBe("The dish you offered could not be found");
  });
});
describe("canConfirmDirectSwap", () => {
  it("refuses to confirm a DIRECT swap with no offered dish", () => {
    expect(canConfirmDirectSwap("DIRECT", null)).toBe(false);
    expect(canConfirmDirectSwap("DIRECT", undefined)).toBe(false);
    expect(canConfirmDirectSwap("DIRECT", "")).toBe(false);
  });
  it("allows confirming a DIRECT swap that carries an offered dish", () => {
    expect(canConfirmDirectSwap("DIRECT", "dish-offered")).toBe(true);
  });
  it("does not require an offered dish for CREDITS or FREE swaps", () => {
    expect(canConfirmDirectSwap("CREDITS", null)).toBe(true);
    expect(canConfirmDirectSwap("FREE", null)).toBe(true);
  });
});
