/** @jest-environment node */

import { mockPrisma, mockSwap, mockCook, resetMockPrisma } from "../helpers/prismaMock";
import { makeReq } from "../helpers/request";

jest.mock("@/lib/db", () => {
  const { mockPrisma } = require("../helpers/prismaMock");
  return { prisma: mockPrisma };
});

import { PATCH as onePatch } from "@/app/api/swaps/[id]/route";

describe("swap lifecycle notifications", () => {
  beforeEach(() => {
    resetMockPrisma();
  });

  it("confirm creates exactly one SWAP_CONFIRMED notification for the buyer", async () => {
    mockPrisma.swap.findUnique.mockResolvedValue({ ...mockSwap });
    const req = makeReq("/api/swaps/swap-1", {
      method: "PATCH",
      body: { action: "confirm" },
      user: mockCook,
    });
    const res = await onePatch(req, { params: Promise.resolve({ id: "swap-1" }) });
    expect(res.status).toBe(200);
    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        type: "SWAP_CONFIRMED",
        swapId: "swap-1",
      }),
    });
  });

  it("pickup confirmed by the cook creates exactly one PICKUP_CONFIRMED notification for the buyer", async () => {
    mockPrisma.swap.findUnique.mockResolvedValue({ ...mockSwap, status: "CONFIRMED" });
    const req = makeReq("/api/swaps/swap-1", {
      method: "PATCH",
      body: { action: "pickup" },
      user: mockCook,
    });
    const res = await onePatch(req, { params: Promise.resolve({ id: "swap-1" }) });
    expect(res.status).toBe(200);
    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        type: "PICKUP_CONFIRMED",
        swapId: "swap-1",
      }),
    });
  });
});
