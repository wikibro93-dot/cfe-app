import { validateDirectSwapOffer, canConfirmDirectSwap } from "@/lib/direct-swap";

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
