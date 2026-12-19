import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, notFound, success, serverError, badRequest, forbidden } from "@/lib/middleware";
import { rateLimit } from "@/lib/ratelimit";
import { canRevealExactAddress, toPublicDish } from "@/lib/public-feed";

const CATEGORIES = [
  "MAIN_COURSE", "APPETIZER", "DESSERT", "BREAKFAST", "SNACK",
  "BEVERAGE", "BAKED_GOODS", "SOUP", "SALAD", "OTHER",
];

const DISH_STATUSES = ["AVAILABLE", "RESERVED", "COMPLETED", "CANCELLED"];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const dish = await prisma.dish.findUnique({
      where: { id },
      include: {
        cook: {
          select: {
            id: true,
            name: true,
            avatar: true,
            isVerifiedCook: true,
            badges: true,
            totalSwaps: true,
            totalDishes: true,
            createdAt: true,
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

    // Track views, silently.
    try {
      await prisma.dish.update({
        where: { id },
        data: { viewCount: { increment: 1 } },
      });
    } catch {
      // Ignore view-count errors.
    }

    // Public feed preview (B3): the exact pickup address is revealed
    // only to the cook or an authenticated swap participant; everyone
    // else gets approximate coordinates and no address.
    const user = await getAuthUser(req);
    return success(
      toPublicDish(dish, {
        revealExactAddress: canRevealExactAddress({ userId: user?.id ?? null, dish }),
      })
    );
  } catch (error) {
    console.error("Get dish error:", error);
    return serverError();
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { id } = await params;

    const existing = await prisma.dish.findUnique({ where: { id } });
    if (!existing) return notFound("Dish not found");
    if (existing.cookId !== user.id && user.role !== "ADMIN") {
      return forbidden();
    }

    const body = await req.json();
    const {
      title, description, ingredients, category, image, servings,
      priceCredits, priceMoney, pickupFrom, pickupTo, status,
    } = body;

    const updateData: Record<string, unknown> = {};

    if (title !== undefined) {
      if (typeof title !== "string" || title.trim().length < 3 || title.length > 120) {
        return badRequest("Title must be 3-120 characters");
      }
      updateData.title = title.trim();
    }
    if (description !== undefined) {
      if (typeof description !== "string" || description.length > 2000) {
        return badRequest("Description too long");
      }
      updateData.description = description;
    }
    if (category !== undefined) {
      if (!CATEGORIES.includes(category)) return badRequest("Invalid category");
      updateData.category = category;
    }
    if (servings !== undefined) {
      const servingsNum = parseInt(servings, 10) || 0;
      if (!servingsNum || servingsNum < 1 || servingsNum > 100) {
        return badRequest("Servings must be between 1 and 100");
      }
      updateData.servings = servingsNum;
    }
    if (status !== undefined) {
      if (!DISH_STATUSES.includes(status)) return badRequest("Invalid status");
      updateData.status = status;
    }
    if (priceCredits !== undefined) {
      if (typeof priceCredits !== "number" || priceCredits < 0 || !Number.isFinite(priceCredits)) {
        return badRequest("Invalid priceCredits");
      }
      updateData.priceCredits = priceCredits;
    }
    if (priceMoney !== undefined) {
      if (typeof priceMoney !== "number" || priceMoney < 0 || !Number.isFinite(priceMoney)) {
        return badRequest("Invalid priceMoney");
      }
      updateData.priceMoney = priceMoney;
    }
    if (image !== undefined) {
      if (!isCloudinaryUrl(image)) {
        return badRequest("Image must be a Cloudinary URL");
      }
      updateData.image = image;
    }
    if (pickupFrom !== undefined) {
      if (typeof pickupFrom !== "string" || isNaN(new Date(pickupFrom).getTime())) {
        return badRequest("Invalid pickupFrom");
      }
      updateData.pickupFrom = new Date(pickupFrom);
    }
    if (pickupTo !== undefined) {
      if (typeof pickupTo !== "string" || isNaN(new Date(pickupTo).getTime())) {
        return badRequest("Invalid pickupTo");
      }
      updateData.pickupTo = new Date(pickupTo);
    }
    if (ingredients !== undefined) {
      if (!Array.isArray(ingredients) || ingredients.length > 50) {
        return badRequest("Invalid ingredients");
      }
      updateData.ingredients = ingredients;
    }

    const updated = await prisma.dish.update({
      where: { id },
      data: updateData,
    });
    return success(updated);
  } catch (error) {
    console.error("Update dish error:", error);
    return serverError();
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { id } = await params;

    const existing = await prisma.dish.findUnique({ where: { id } });
    if (!existing) return notFound("Dish not found");
    if (existing.cookId !== user.id && user.role !== "ADMIN") {
      return forbidden();
    }
    if (existing.status === "RESERVED") {
      return badRequest("Cannot delete a reserved dish");
    }

    // Keep the row for history and mark it cancelled.
    await prisma.dish.update({
      where: { id },
      data: { status: "CANCELLED" },
    });
    return success({ message: "Dish cancelled" });
  } catch (error) {
    console.error("Delete dish error:", error);
    return serverError();
  }
}

function isCloudinaryUrl(value: unknown): boolean {
  return (
    typeof value === "string" && value.startsWith("https://res.cloudinary.com/")
  );
}
