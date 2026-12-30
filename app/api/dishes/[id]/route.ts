import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getCookRatingStats } from "@/lib/ratings";
import { getAuthUser, unauthorized, notFound, success, serverError, badRequest, forbidden } from "@/lib/middleware";
import { rateLimit } from "@/lib/ratelimit";
import { canRevealExactAddress, toPublicDish } from "@/lib/public-feed"; import { effectivePriceCredits, validateDishInput } from "@/lib/dish-validation";
import { distanceFromViewer, resolveDishPlace, resolveServerViewerPoint } from "@/lib/geo";
import { parsePickupInstant } from "@/lib/pickup-time";
import { normalizeDishImages, validateDishImages } from "@/lib/dish-images";

const CATEGORIES = [
  "MAIN_COURSE", "APPETIZER", "DESSERT", "BREAKFAST", "SNACK",
  "BEVERAGE", "BAKED_GOODS", "SOUP", "SALAD", "OTHER",
];

const DISH_STATUSES = ["AVAILABLE", "RESERVED", "PICKED_UP", "COMPLETED", "CANCELLED", "EXPIRED"];

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const dish = await prisma.dish.findUnique({
      where: { id },
      include: {
        cook: {
          select: {
            id: true, name: true, avatar: true, isVerifiedCook: true,
            badges: true, totalSwaps: true, totalDishes: true, createdAt: true,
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

    // Public feed preview (B3): the exact pickup address is revealed
    // only to the cook or an authenticated swap participant; everyone
    // else gets approximate coordinates and no address. The same
    // entitlement governs the exact coordinates: the cook editing their
    // own dish must see the true pin, or every save would drag it to the
    // rounded point. The distance is always the real one, computed here
    // from the exact pin (see the list route) — the client sends its
    // device point as lat/lng when it has one; with no viewer point at
    // all the distance is null and the client shows it as unavailable.
    const user = await getAuthUser(req);
    const cookRatingStats = await getCookRatingStats(dish.cookId);
    Object.assign(dish, {
      cookRatingAverage: cookRatingStats.ratingAverage,
      cookRatingCount: cookRatingStats.ratingCount,
    });
    const { searchParams } = new URL(req.url);
    const qLat = parseFloat(searchParams.get("lat") ?? "");
    const qLng = parseFloat(searchParams.get("lng") ?? "");
    const viewerPoint = resolveServerViewerPoint(
      Number.isFinite(qLat) ? qLat : null,
      Number.isFinite(qLng) ? qLng : null,
      user,
    );
    const revealExact = canRevealExactAddress({ userId: user?.id ?? null, dish });
    return success(
      toPublicDish(dish, {
        revealExactAddress: revealExact,
        revealExactCoordinates: revealExact,
        distanceKm: distanceFromViewer(viewerPoint, dish.latitude, dish.longitude),
      })
    );
  } catch (error) {
    console.error("Get dish error:", error);
    return serverError();
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const { id } = await params;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const dish = await prisma.dish.findUnique({ where: { id } });
    if (!dish) return notFound("Dish not found");
    if (dish.cookId !== user.id && user.role !== "ADMIN") return forbidden();

    const body = await req.json();

    // Validate every supplied field — the old code wrote them unchecked.
    if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.length > 120)) {
      return badRequest("Title must be 3–120 characters");
    }
    if (body.category !== undefined && !CATEGORIES.includes(body.category)) {
      return badRequest("Invalid category");
    }
    if (body.servings !== undefined) {
      const s = parseInt(body.servings);
      if (!Number.isInteger(s) || s < 1 || s > 100) return badRequest("Servings must be 1–100");
    }
    if (body.status !== undefined && !DISH_STATUSES.includes(body.status)) {
      return badRequest("Invalid status");
    }
    if (body.priceCredits !== undefined) {
      const p = parseFloat(body.priceCredits);
      if (!Number.isFinite(p) || p < 0) return badRequest("Invalid credit price");
    }
    if (body.image !== undefined && body.image !== null && body.image !== "" && !(typeof body.image === "string" && body.image.startsWith("https://res.cloudinary.com/"))) {
      return badRequest("Dish image must be a Cloudinary upload URL");
    }
    if (body.pickupFrom !== undefined && Number.isNaN(new Date(body.pickupFrom).getTime())) {
      return badRequest("Invalid pickupFrom");
    }
    if (body.pickupTo !== undefined && Number.isNaN(new Date(body.pickupTo).getTime())) {
      return badRequest("Invalid pickupTo");
    }
    if (body.ingredients !== undefined && (!Array.isArray(body.ingredients) || body.ingredients.length > 50)) {
      return badRequest("Invalid ingredients");
    }

    const mergedIsFree = body.isFree !== undefined ? body.isFree : dish.isFree; const mergedPrice = body.priceCredits !== undefined ? parseFloat(body.priceCredits) : dish.priceCredits; const mergedFrom = body.pickupFrom !== undefined ? new Date(body.pickupFrom) : dish.pickupFrom; const mergedTo = body.pickupTo !== undefined ? new Date(body.pickupTo) : dish.pickupTo; const dishError = validateDishInput({ pickupFrom: mergedFrom, pickupTo: mergedTo, priceCredits: mergedPrice, isFree: mergedIsFree }); if (dishError) return badRequest(dishError);
    const images = Array.isArray(body.images) ? normalizeDishImages(body.images, body.image ?? dish.image) : body.image !== undefined ? normalizeDishImages([], body.image) : undefined;
    const imagesError = validateDishImages(body.images);
    if (imagesError) return badRequest(imagesError);
    // Same pin rule as dish create: an edit that moves the pin (or opens a
    // legacy "Unknown, Unknown" dish) stores the pin's geocoded place.
    const editLat = body.latitude !== undefined ? parseFloat(body.latitude) : (dish.latitude ?? NaN);
    const editLng = body.longitude !== undefined ? parseFloat(body.longitude) : (dish.longitude ?? NaN);
    const editCity = body.city !== undefined ? body.city : dish.city;
    const editCountry = body.country !== undefined ? body.country : dish.country;
    let placeCity = editCity;
    let placeCountry = editCountry;
    if (Number.isFinite(editLat) && Number.isFinite(editLng)) {
      const place = await resolveDishPlace({ latitude: editLat, longitude: editLng, city: editCity, country: editCountry });
      placeCity = place.city !== "Unknown" ? place.city : editCity || "Unknown";
      placeCountry = place.country !== "Unknown" ? place.country : editCountry || "Unknown";
    }

    const updated = await prisma.dish.update({
      where: { id },
      data: {
        ...(body.title && { title: body.title.trim() }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.category && { category: body.category }),
        ...(body.servings !== undefined && { servings: parseInt(body.servings) }),
        ...(body.status && { status: body.status }),
        ...(body.pickupFrom && { pickupFrom: parsePickupInstant(body.pickupFrom) }),
        ...(body.pickupTo && { pickupTo: parsePickupInstant(body.pickupTo) }),
        ...(body.address !== undefined && { address: body.address }),
        ...((body.priceCredits !== undefined || body.isFree !== undefined) && { priceCredits: effectivePriceCredits(body.priceCredits !== undefined ? parseFloat(body.priceCredits) : dish.priceCredits, mergedIsFree) }),
        ...(body.image !== undefined && { image: body.image }), ...(images !== undefined && { images, image: images[0] ?? null }),
        ...(body.isSwappable !== undefined && { isSwappable: body.isSwappable }),
        ...(body.isFree !== undefined && { isFree: body.isFree }),
        ...(body.ingredients !== undefined && { ingredients: body.ingredients }),
        ...(placeCity !== undefined && { city: placeCity }),
        ...(placeCountry !== undefined && { country: placeCountry }),
        ...(body.latitude !== undefined && body.longitude !== undefined && {
          latitude: parseFloat(body.latitude),
          longitude: parseFloat(body.longitude),
        }),
      },
    });
    return success(updated);
  } catch (error) {
    console.error("Update dish error:", error);
    return serverError();
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const dish = await prisma.dish.findUnique({ where: { id } });
    if (!dish) return notFound("Dish not found");
    if (dish.cookId !== user.id && user.role !== "ADMIN") return forbidden();
    if (dish.status === "RESERVED") return badRequest("Cannot delete a reserved dish");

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
