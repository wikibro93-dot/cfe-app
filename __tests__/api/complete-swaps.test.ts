/** @jest-environment node */
import { mockPrisma, mockSwap, resetMockPrisma } from "../helpers/prismaMock";
import { makeReq, readBody } from "../helpers/request";

jest.mock("@/lib/db", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { mockPrisma } = require("../helpers/prismaMock");
  return { prisma: mockPrisma };
});

import { GET } from "@/app/api/cron/complete-swaps/route";

const SECRET = "test-cron-secret";
const HOUR = 60 * 60 * 1000;

function authReq() {
  return makeReq("/api/cron/complete-swaps", {
    headers: { authorization: `Bearer ${SECRET}` },
  });
}

// findMany is called three times per sweep, in order:
// 1. backfill candidates, 2. due swaps, 3. reminder candidates.
function mockSweep(backfill: any[], due: any[], candidates: any[]) {
  mockPrisma.swap.findMany
    .mockResolvedValueOnce(backfill)
    .mockResolvedValueOnce(due)
    .mockResolvedValueOnce(candidates);
}

describe("GET /api/cron/complete-swaps", () => {
  beforeEach(() => {
    resetMockPrisma();
    process.env.CRON_SECRET = SECRET;
  });

  it("returns 401 without a valid cron secret", async () => {
    const noAuth = await GET(makeReq("/api/cron/complete-swaps"));
    expect(noAuth.status).toBe(401);

    const wrongAuth = await GET(
      makeReq("/api/cron/complete-swaps", {
        headers: { authorization: "Bearer wrong-secret" },
      })
    );
    expect(wrongAuth.status).toBe(401);
    expect(mockPrisma.swap.findMany).not.toHaveBeenCalled();
  });

  it("backfills a stuck swap from its last update time and gives it the full 48h window", async () => {
    const pickedUpAt = new Date(Date.now() - HOUR);
    mockSweep([{ id: "swap-stuck", updatedAt: pickedUpAt }], [], []);

    const res = await GET(authReq());
    const body = await readBody(res);
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, backfilled: 1, autoCompleted: 0, remindersSent: 0 });
    expect(mockPrisma.swap.update).toHaveBeenCalledWith({
      where: { id: "swap-stuck" },
      data: {
        pickedUpAt,
        autoCompleteAt: new Date(pickedUpAt.getTime() + 48 * HOUR),
      },
    });
    // The backfilled swap is not completed in the same sweep.
    expect(mockPrisma.swap.updateMany).not.toHaveBeenCalled();
  });

  it("backfills a long-stuck swap from now, so it is not completed instantly", async () => {
    mockSweep([{ id: "swap-old", updatedAt: new Date("2026-01-01T00:00:00.000Z") }], [], []);

    const before = Date.now();
    const res = await GET(authReq());
    const body = await readBody(res);
    expect(body.backfilled).toBe(1);
    expect(body.autoCompleted).toBe(0);
    const data = mockPrisma.swap.update.mock.calls[0][0].data;
    expect(data.pickedUpAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.autoCompleteAt.getTime() - data.pickedUpAt.getTime()).toBe(48 * HOUR);
    expect(mockPrisma.swap.updateMany).not.toHaveBeenCalled();
  });

  it("auto-completes only swaps whose autoCompleteAt is in the past, swap and dish in one transaction", async () => {
    mockSweep(
      [],
      [{ id: "swap-due", dishId: "dish-1", buyerId: "user-1", cookId: "cook-1" }],
      []
    );

    const res = await GET(authReq());
    const body = await readBody(res);
    expect(body).toEqual({ ok: true, backfilled: 0, autoCompleted: 1, remindersSent: 0 });

    expect(mockPrisma.$transaction).toHaveBeenCalled();
    const updateManyCall = mockPrisma.swap.updateMany.mock.calls[0][0];
    expect(updateManyCall).toEqual({
      where: { status: "PICKED_UP", autoCompleteAt: { lt: expect.any(Date) } },
      data: { status: "COMPLETED" },
    });
    expect(updateManyCall.where.autoCompleteAt.lt.getTime()).toBeGreaterThan(Date.now() - 10000);
    expect(mockPrisma.dish.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["dish-1"] }, status: "PICKED_UP" },
      data: { status: "COMPLETED" },
    });
    // Both parties are notified, and no synthetic rating is created.
    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(2);
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user-1", type: "SWAP_COMPLETED", swapId: "swap-due" }),
      })
    );
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "cook-1", type: "SWAP_COMPLETED", swapId: "swap-due" }),
      })
    );
    expect(mockPrisma.rating.create).not.toHaveBeenCalled();
  });

  it("auto-completes the offered dish of a direct swap too", async () => {
    mockSweep(
      [],
      [{ id: "swap-due", dishId: "dish-1", offeredDishId: "dish-2", buyerId: "user-1", cookId: "cook-1" }],
      []
    );

    const res = await GET(authReq());
    const body = await readBody(res);
    expect(body).toEqual({ ok: true, backfilled: 0, autoCompleted: 1, remindersSent: 0 });
    // The offered dish was reserved at request and picked up with the
    // swap, so it completes with the requested dish — otherwise it would
    // strand PICKED_UP forever.
    expect(mockPrisma.dish.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["dish-1", "dish-2"] }, status: "PICKED_UP" },
      data: { status: "COMPLETED" },
    });
  });

  it("reminds only unrated buyers picked up more than 24h ago, and marks the reminder", async () => {
    const now = Date.now();
    const pickedUpAt = new Date(now - 30 * HOUR);
    mockSweep(
      [],
      [],
      [
        {
          ...mockSwap,
          id: "swap-remind",
          status: "PICKED_UP",
          pickedUpAt,
          autoCompleteAt: new Date(now + 18 * HOUR),
          reminderSentAt: null,
          rating: null,
          buyerId: "user-1",
        },
        {
          ...mockSwap,
          id: "swap-rated",
          status: "PICKED_UP",
          pickedUpAt,
          autoCompleteAt: new Date(now + 18 * HOUR),
          reminderSentAt: null,
          rating: { id: "rating-1" },
          buyerId: "user-1",
        },
      ]
    );

    const res = await GET(authReq());
    const body = await readBody(res);
    expect(body).toEqual({ ok: true, backfilled: 0, autoCompleted: 0, remindersSent: 1 });

    const findManyCall = mockPrisma.swap.findMany.mock.calls[2][0];
    expect(findManyCall.where).toEqual({
      status: "PICKED_UP",
      pickedUpAt: { lte: expect.any(Date) },
      reminderSentAt: null,
    });
    expect(findManyCall.where.pickedUpAt.lte.getTime()).toBeGreaterThan(now - 24 * HOUR - 10000);
    expect(findManyCall.where.pickedUpAt.lte.getTime()).toBeLessThan(now - 24 * HOUR + 10000);

    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user-1", type: "RATE_REMINDER", swapId: "swap-remind" }),
      })
    );
    expect(mockPrisma.swap.update).toHaveBeenCalledWith({
      where: { id: "swap-remind" },
      data: { reminderSentAt: expect.any(Date) },
    });
  });

  it("does not remind a swap that is already due for auto-completion", async () => {
    mockSweep(
      [],
      [],
      [
        {
          ...mockSwap,
          id: "swap-due-soon",
          status: "PICKED_UP",
          pickedUpAt: new Date(Date.now() - 30 * HOUR),
          autoCompleteAt: new Date(Date.now() - HOUR),
          reminderSentAt: null,
          rating: null,
          buyerId: "user-1",
        },
      ]
    );

    const res = await GET(authReq());
    const body = await readBody(res);
    expect(body.remindersSent).toBe(0);
    expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    expect(mockPrisma.swap.update).not.toHaveBeenCalled();
  });
});
