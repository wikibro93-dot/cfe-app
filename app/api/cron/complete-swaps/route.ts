import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { unauthorized } from "@/lib/middleware";
import { RATING_REMINDER_AFTER_MS } from "@/lib/rating";

export const dynamic = "force-dynamic";

// Food does not wait a week: a swap picked up and never rated is
// completed automatically 48 hours after pickup. Rating stays open
// for 7 days after completion (see the rate handler).
const AUTO_COMPLETE_AFTER_MS = 48 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return unauthorized();

  const now = new Date();
  const reminderCutoff = new Date(now.getTime() - RATING_REMINDER_AFTER_MS);

  // 1. Backfill swaps picked up before pickedUpAt was tracked.
  //    Use their last update time when it is still inside the 48h
  //    window; otherwise start the window now, so a stuck swap gets
  //    the full window and is never completed instantly.
  const unbackfilled = await prisma.swap.findMany({
    where: { status: "PICKED_UP", pickedUpAt: null },
    select: { id: true, updatedAt: true },
  });
  let backfilled = 0;
  for (const swap of unbackfilled) {
    const pickedUpAt =
      swap.updatedAt && swap.updatedAt.getTime() > now.getTime() - AUTO_COMPLETE_AFTER_MS
        ? swap.updatedAt
        : now;
    await prisma.swap.update({
      where: { id: swap.id },
      data: {
        pickedUpAt,
        autoCompleteAt: new Date(pickedUpAt.getTime() + AUTO_COMPLETE_AFTER_MS),
      },
    });
    backfilled++;
  }

  // 2. Auto-complete swaps whose 48h window has passed. The conditional
  //    updateMany (status still PICKED_UP, autoCompleteAt in the past)
  //    makes the claim race-safe, and the dish is completed in the
  //    same transaction as the swap. No synthetic rating is created.
  const due = await prisma.swap.findMany({
    where: { status: "PICKED_UP", autoCompleteAt: { lt: now } },
    select: { id: true, dishId: true, offeredDishId: true, buyerId: true, cookId: true },
  });
  let autoCompleted = 0;
    // Both dishes complete with the swap: the requested dish and, for a
    // DIRECT swap, the offered dish (reserved at request, PICKED_UP at
    // pickup — it follows the requested dish through the lifecycle).
    const dishIds: string[] = due.flatMap((s: { dishId: string; offeredDishId: string | null }) => [
      s.dishId,
      ...(s.offeredDishId ? [s.offeredDishId] : []),
    ]);
  if (due.length > 0) {
    const result = await prisma.$transaction(async (tx: any) => {
      const completed = await tx.swap.updateMany({
        where: { status: "PICKED_UP", autoCompleteAt: { lt: now } },
        data: { status: "COMPLETED" },
      });
      await tx.dish.updateMany({
        where: { id: { in: dishIds }, status: "PICKED_UP" },
        data: { status: "COMPLETED" },
      });
      return completed;
    });
    autoCompleted = result.count;
    for (const swap of due) {
      await prisma.notification.create({
        data: {
          userId: swap.buyerId,
          type: "SWAP_COMPLETED",
          title: "Swap completed",
          body: "Your swap was automatically completed 48 hours after pickup. You can still rate it for 7 days.",
          swapId: swap.id,
        },
      });
      await prisma.notification.create({
        data: {
          userId: swap.cookId,
          type: "SWAP_COMPLETED",
          title: "Swap completed",
          body: "Your swap was automatically completed 48 hours after pickup.",
          swapId: swap.id,
        },
      });
    }
  }

  // 3. Remind buyers to rate swaps picked up more than 24h ago that
  //    have no rating yet, have not been reminded yet, and are not
  //    already due for auto-completion.
  const candidates = await prisma.swap.findMany({
    where: {
      status: "PICKED_UP",
      pickedUpAt: { lte: reminderCutoff },
      reminderSentAt: null,
    },
    include: { rating: true },
  });
  let remindersSent = 0;
  for (const swap of candidates) {
    if (swap.rating) continue;
    if (swap.autoCompleteAt && swap.autoCompleteAt <= now) continue;
    await prisma.notification.create({
      data: {
        userId: swap.buyerId,
        type: "RATE_REMINDER",
        title: "How was your meal?",
        body: "Your swap was picked up over 24 hours ago. Please rate it — the swap completes automatically 48 hours after pickup.",
        swapId: swap.id,
      },
    });
    await prisma.swap.update({
      where: { id: swap.id },
      data: { reminderSentAt: now },
    });
    remindersSent++;
  }

  return NextResponse.json({ ok: true, backfilled, autoCompleted, remindersSent });
}
