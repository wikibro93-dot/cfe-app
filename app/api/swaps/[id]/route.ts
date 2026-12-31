import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, notFound, success, serverError, badRequest, forbidden } from "@/lib/middleware";
import { rateLimit } from "@/lib/ratelimit";
import { canConfirmDirectSwap, validateDirectSwapOfferAtConfirm } from "@/lib/direct-swap";
import { toPublicDish } from "@/lib/public-feed";

// NOTE: live Socket.IO push was removed (see lib/socket.ts) — Vercel
// serverless cannot run a long-lived Socket.IO server, and the emit calls
// below were no-ops. State changes are delivered via in-app notifications
// and REST polling instead.

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { id } = await params;
    const swap = await prisma.swap.findUnique({
      where: { id },
      include: {
        dish: true,
        offeredDish: true,
        // Phone numbers are never served on swap payloads: the app promises
        // "The app shares no phone numbers", so no participant — at any
        // status — gets the other party's number from this API. Contact
        // routes are in-app chat and the user-chosen WhatsApp share. (The
        // direct wa.me chat button on the swap details page degrades to
        // hidden without a number; in-app chat stays.)
        buyer: { select: { id: true, name: true, avatar: true } },
        cook: { select: { id: true, name: true, avatar: true } },
        rating: true,
      },
    });

    if (!swap) return notFound("Swap not found");
    if (swap.buyerId !== user.id && swap.cookId !== user.id && user.role !== "ADMIN") {
      return forbidden();
    }

    // The offered dish is served in its PUBLIC shape only (rounded
    // coordinates, no exact address): the other party must not learn the
    // offered dish's exact pickup pin before the swap is confirmed. (The
    // main dish is still served raw — known follow-up from the PR #46
    // UI-level gate, unchanged here.)
    return success({
      ...swap,
      offeredDish: swap.offeredDish ? toPublicDish(swap.offeredDish) : null,
    });
  } catch (error) {
    return serverError();
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { id } = await params;
    const { action, cancelReason, score, comment } = await req.json();

    const swap = await prisma.swap.findUnique({
      where: { id },
      include: { dish: true, offeredDish: true, buyer: true, cook: true, rating: true },
    });

    if (!swap) return notFound("Swap not found");

    switch (action) {
      case "confirm": {
        // Only cook can confirm
        if (swap.cookId !== user.id) return forbidden();
        if (swap.status !== "PENDING") return badRequest("Swap is not pending");
      // A direct swap with no dish offered in return can never be confirmed.
      if (!canConfirmDirectSwap(swap.type, swap.offeredDishId)) return badRequest("Direct swap has no dish offered in return — it cannot be confirmed");

      // Re-validate the offered dish at confirm: the offer may have gone
      // stale between request and confirm (live case, 30 Dec 2026 — the
      // Gallery direct swap confirmed against an already-EXPIRED "Pulao").
      // The offered dish must still exist and belong to the requester, and
      // be AVAILABLE (legacy pending swaps, requested before the
      // reservation fix) or RESERVED (held by this swap since request).
      // Same validator family as POST /api/swaps, confirm-time variant.
      if (swap.type === "DIRECT" && swap.offeredDishId) {
        const offerError = validateDirectSwapOfferAtConfirm({
          offeredDishId: swap.offeredDishId,
          offeredDish: swap.offeredDish ?? null,
          requestedDishId: swap.dishId,
          requesterId: swap.buyerId,
        });
        if (offerError) return badRequest(offerError);
      }

        await prisma.swap.update({
          where: { id },
          data: { status: "CONFIRMED", confirmedAt: new Date() },
        });

        await prisma.notification.create({
          data: {
            userId: swap.buyerId,
            type: "SWAP_CONFIRMED",
            title: "Swap Confirmed! ✅",
            body: `Your swap for "${swap.dish.title}" has been confirmed. Ready for pickup!`,
            swapId: swap.id,
          },
        });

        return success({ message: "Swap confirmed" });
      }

      case "pickup": {
        // Either party can confirm pickup
        if (swap.buyerId !== user.id && swap.cookId !== user.id) return forbidden();
        if (swap.status !== "CONFIRMED") return badRequest("Swap must be confirmed first");

              const pickedUpAt = new Date();
              const autoCompleteAt = new Date(pickedUpAt.getTime() + 48 * 60 * 60 * 1000);
        const pickupClaimed = await prisma.$transaction(async (tx: any) => {
          // Update swap
          const claimed = await tx.swap.updateMany({
            where: { id, status: "CONFIRMED" },
            data: { status: "PICKED_UP", pickedUpAt, autoCompleteAt },
          });
          // The conditional update above is the authoritative guard: only the winner claims the swap.
          if (claimed.count !== 1) return false;

          // Update dish status
          await tx.dish.update({
            where: { id: swap.dishId },
            data: { status: "PICKED_UP" },
          });

          // A DIRECT swap hands over the offered dish too: it was reserved
          // by this swap at request time, so it follows the requested dish
          // through the lifecycle — PICKED_UP here, COMPLETED on rate or
          // auto-complete. Without this the offered dish would strand
          // RESERVED forever (the expire cron never touches RESERVED
          // dishes, and auto-complete only completes PICKED_UP dishes).
          if (swap.offeredDishId) {
            await tx.dish.update({
              where: { id: swap.offeredDishId },
              data: { status: "PICKED_UP" },
            });
          }

          // Award credits to cook — balanceBefore/After are read fresh
          // inside the transaction (the old code used a stale snapshot).
          if (swap.creditAmount > 0) {
            const cook = await tx.user.findUnique({
              where: { id: swap.cookId },
              select: { credits: true },
            });
            const balanceBefore = cook?.credits ?? 0;
            await tx.user.update({
              where: { id: swap.cookId },
              data: { credits: { increment: swap.creditAmount } },
            });

            await tx.creditTransaction.create({
              data: {
                userId: swap.cookId,
                amount: swap.creditAmount,
                type: "EARNED",
                description: `Earned from swap: ${swap.dish.title}`,
                balanceBefore,
                balanceAfter: balanceBefore + swap.creditAmount,
              },
            });
          }

          // Update swap counts
          await tx.user.updateMany({
            where: { id: { in: [swap.buyerId, swap.cookId] } },
            data: { totalSwaps: { increment: 1 } },
          });
          return true;
        });
        if (!pickupClaimed) return badRequest("Swap must be confirmed first");

        // Notify the other party (either party can confirm pickup).
        const otherPartyId = swap.cookId === user.id ? swap.buyerId : swap.cookId;

        // P3(a): only mention credits when the swap actually moved any.
        // DIRECT (and MONEY) swaps move 0 credits, so the old
        // "Credits transferred!" copy was wrong for them.
        const pickupBody =
          swap.creditAmount > 0
            ? `"${swap.dish.title}" has been picked up. ${swap.creditAmount} credits transferred to the cook!`
            : `"${swap.dish.title}" has been picked up. Enjoy your meal!`;

        await prisma.notification.create({
          data: {
            userId: otherPartyId,
            type: "PICKUP_CONFIRMED",
            title: "Pickup Confirmed! 🎉",
            body: pickupBody,
            swapId: swap.id,
          },
        });

        return success({ message: "Pickup confirmed" });
      }

      case "cancel": {
        if (swap.buyerId !== user.id && swap.cookId !== user.id && user.role !== "ADMIN") {
          return forbidden();
        }
        // PICKED_UP can no longer be cancelled: the cook has already been
        // paid, and the old code reset the dish to AVAILABLE while skipping
        // the refund — a state that loses the cook the dish and the credits.
        if (["COMPLETED", "CANCELLED", "PICKED_UP"].includes(swap.status)) {
          return badRequest("Cannot cancel a completed, picked-up or already cancelled swap");
        }

        const otherPartyId = user.id === swap.buyerId ? swap.cookId : swap.buyerId;

        await prisma.$transaction(async (tx: any) => {
          await tx.swap.update({
            where: { id },
            data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason },
          });

          // Refund credits if deducted (balance read fresh in-transaction).
          if (swap.creditAmount > 0 && swap.status !== "PICKED_UP") {
            const buyer = await tx.user.findUnique({
              where: { id: swap.buyerId },
              select: { credits: true },
            });
            const balanceBefore = buyer?.credits ?? 0;
            await tx.user.update({
              where: { id: swap.buyerId },
              data: { credits: { increment: swap.creditAmount } },
            });

            await tx.creditTransaction.create({
              data: {
                userId: swap.buyerId,
                amount: swap.creditAmount,
                type: "REFUND",
                description: `Refund for cancelled swap: ${swap.dish.title}`,
                balanceBefore,
                balanceAfter: balanceBefore + swap.creditAmount,
              },
            });
          }

          // Make dish available again
          await tx.dish.update({
            where: { id: swap.dishId },
            data: { status: "AVAILABLE" },
          });

          // Release the offered dish too: it was reserved by this swap at
          // request time, so cancelling frees it exactly like the
          // requested dish — unconditionally, mirroring the requested dish
          // above. The feed filters pickupTo >= now and the expire cron
          // flips past-window AVAILABLE dishes to EXPIRED, so a released
          // dish whose window already closed still never shows as
          // available. Legacy swaps (requested before the reservation fix)
          // never reserved their offered dish; setting it AVAILABLE here
          // is a no-op for them.
          if (swap.offeredDishId) {
            await tx.dish.update({
              where: { id: swap.offeredDishId },
              data: { status: "AVAILABLE" },
            });
          }
        });

        // Notify the other party about cancellation
        await prisma.notification.create({
          data: {
            userId: otherPartyId,
            type: "SWAP_CANCELLED",
            title: "Swap Cancelled ❌",
            body: `Swap for "${swap.dish.title}" has been cancelled${cancelReason ? `. Reason: ${cancelReason}` : ""}`,
            swapId: swap.id,
          },
        });

        return success({ message: "Swap cancelled and credits refunded" });
      }

      case "rate": {
        if (swap.buyerId !== user.id) return forbidden();
        if (swap.status !== "PICKED_UP" && swap.status !== "COMPLETED") return badRequest("Can only rate after pickup");
        if (!score || score < 1 || score > 5) return badRequest("Score must be 1-5");
        if (typeof comment === "string" && comment.length > 1000) return badRequest("Comment must be at most 1000 characters");
        if (swap.rating) return badRequest("Already rated");
              if (swap.status === "COMPLETED" && Date.now() - new Date(swap.updatedAt).getTime() > 7 * 24 * 60 * 60 * 1000)
                        return badRequest("Rating window expired");

        await prisma.$transaction(async (tx: any) => {
          await tx.rating.create({
            data: {
              raterId: user.id,
              ratedId: swap.cookId,
              dishId: swap.dishId,
              swapId: swap.id,
              score,
              comment,
            },
          });

          await tx.swap.update({
            where: { id },
            data: { status: "COMPLETED" },
          });

          await tx.dish.update({
            where: { id: swap.dishId },
            data: { status: "COMPLETED" },
          });

          // The offered dish completes with the swap, same as the
          // requested dish — it was handed over at pickup.
          if (swap.offeredDishId) {
            await tx.dish.update({
              where: { id: swap.offeredDishId },
              data: { status: "COMPLETED" },
            });
          }
        });

        // Notify the cook about the rating
        await prisma.notification.create({
          data: {
            userId: swap.cookId,
            type: "SWAP_RATED",
            title: `New Rating! ⭐ ${score}`,
            body: `${user.name} rated your "${swap.dish.title}" ${score}/5${comment ? `. "${comment}"` : ""}`,
            swapId: swap.id,
          },
        });

        return success({ message: "Rating submitted" });
      }

      default:
        return badRequest("Invalid action");
    }
  } catch (error) {
    console.error("Swap action error:", error);
    return serverError();
  }
}
