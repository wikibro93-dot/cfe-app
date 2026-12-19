import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, notFound, success, serverError, badRequest, forbidden } from "@/lib/middleware";
import { toPublicDish, canRevealExactAddress } from "@/lib/public-feed";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getAuthUser(req);

    const dish = await prisma.dish.findUnique({
      where: { id },
      include: {
        cook: {
          select: {
            id: true,
            name: true,
            avatar: true,
            isVerifiedCook: true,
          },
        },
        swaps: {
          include: {
            buyer: { select: { id: true, name: true, avatar: true } },
          },
        },
        ratings: {
          include: {
            rater: { select: { id: true, name: true, avatar: true } },
          },
        },
      },
    });

    if (!dish) return notFound("Dish not found");

    // Increment view count
    await prisma.dish.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    // Public feed preview (B3): the exact pickup address is revealed only
    // to the dish's cook or to an authenticated participant in a swap for
    // this dish. Everyone else gets approximate coordinates for the map and
    // no exact address (see lib/public-feed.ts).
    return success(
      toPublicDish(dish, {
        revealExactAddress: canRevealExactAddress({ userId: user?.id ?? null, dish }),
      }),
    );
  } catch (error) {
    console.error("Get dish error:", error);
    return serverError();
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const dish = await prisma.dish.findUnique({ where: { id } });
    if (!dish) return notFound("Dish not found");

    // Only the cook or admin can update
    if (dish.cookId !== user.id && user.role !== "ADMIN") {
      return forbidden();
    }

    const body = await req.json();
    const {
      title,
      description,
      ingredients,
      category,
      image,
      servings,
      quantity,
      unit,
      priceCredits,
      priceMoney,
      currency,
      pickupFrom,
      pickupTo,
      latitude,
      longitude,
      address,
      city,
      country,
      isSwappable,
      isFree,
      tags,
      status,
    } = body;

    // Validation
    if (title !== undefined && (typeof title !== "string" || title.trim().length < 3)) {
      return badRequest("Title must be at least 3 characters");
    }
    if (servings !== undefined && (typeof servings !== "number" || servings < 1 || servings > 100)) {
      return badRequest("Servings must be between 1 and 100");
    }
    if (pickupFrom && pickupTo) {
      const from = new Date(pickupFrom);
      const to = new Date(pickupTo);
      if (isNaN(from.getTime()) || isNaN(to.getTime())) {
        return badRequest("Invalid pickup window");
      }
      if (from >= to) {
        return badRequest("Pickup start must be before pickup end");
      }
    }
    if (latitude !== undefined && latitude !== null && (typeof latitude !== "number" || latitude < -90 || latitude > 90)) {
      return badRequest("Invalid latitude");
    }
    if (longitude !== undefined && longitude !== null && (typeof longitude !== "number" || longitude < -180 || longitude > 180)) {
      return badRequest("Invalid longitude");
    }
    if (ingredients !== undefined && (!Array.isArray(ingredients) || ingredients.length > 50)) {
      return badRequest("Ingredients must be an array of at most 50 items");
    }
    if (tags !== undefined && (!Array.isArray(tags) || tags.length > 20)) {
      return badRequest("Tags must be an array of at most 20 items");
    }
    if (description !== undefined && description.length > 2000) {
      return badRequest("Description must be at most 2000 characters");
    }
    if (category !== undefined && !["MAIN_COURSE", "APPETIZER", "DESSERT", "BREAKFAST", "SNACK", "BEVERAGE", "BAKED_GOODS", "SOUP", "SALAD", "OTHER"].includes(category)) {
      return badRequest("Invalid category");
    }
    if (status !== undefined && !["AVAILABLE", "RESERVED", "PICKED_UP", "COMPLETED", "CANCELLED", "EXPIRED"].includes(status)) {
      return badRequest("Invalid status");
    }

    const updated = await prisma.dish.update({
      where: { id },
      data: {
        ...(title !== undefined && { title: title.trim() }),
        ...(description !== undefined && { description: description.trim() }),
        ...(ingredients !== undefined && { ingredients }),
        ...(category !== undefined && { category }),
        ...(image !== undefined && { image }),
        ...(servings !== undefined && { servings }),
        ...(quantity !== undefined && { quantity }),
        ...(unit !== undefined && { unit }),
        ...(priceCredits !== undefined && { priceCredits }),
        ...(priceMoney !== undefined && { priceMoney }),
        ...(currency !== undefined && { currency }),
        ...(pickupFrom !== undefined && { pickupFrom: new Date(pickupFrom) }),
        ...(pickupTo !== undefined && { pickupTo: new Date(pickupTo) }),
        ...(latitude !== undefined && { latitude }),
        ...(longitude !== undefined && { longitude }),
        ...(address !== undefined && { address }),
        ...(city !== undefined && { city }),
        ...(country !== undefined && { country }),
        ...(isSwappable !== undefined && { isSwappable }),
        ...(isFree !== undefined && { isFree }),
        ...(tags !== undefined && { tags }),
        ...(status !== undefined && { status }),
      },
      include: {
        cook: { select: { id: true, name: true, avatar: true, isVerifiedCook: true } },
      },
    });

    return success(updated);
  } catch (error) {
    console.error("Update dish error:", error);
    return serverError("Failed to update dish");
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const dish = await prisma.dish.findUnique({ where: { id } });
    if (!dish) return notFound("Dish not found");

    // Only the cook or admin can delete
    if (dish.cookId !== user.id && user.role !== "ADMIN") {
      return forbidden();
    }

    // Cannot delete a dish that is reserved (has active swaps)
    if (dish.status === "RESERVED") {
      return badRequest("Cannot delete a reserved dish");
    }

    // Soft delete: mark as cancelled instead of hard delete
    await prisma.dish.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    return success({ message: "Dish cancelled" });
  } catch (error) {
    console.error("Delete dish error:", error);
    return serverError("Failed to delete dish");
  }
}
