import { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, success, serverError, badRequest } from "@/lib/middleware";
import { getBoundingBox, distanceFromViewer, resolveDishPlace, resolveServerViewerPoint } from "@/lib/geo";
import { rateLimit } from "@/lib/ratelimit";
import { toPublicDish } from "@/lib/public-feed"; import { validatePickupWindow, validatePriceCredits } from "@/lib/dish-validation";
import { parsePickupInstant } from "@/lib/pickup-time";import { normalizeDishImages, validateDishImages } from "@/lib/dish-images";

type DishWithCook = Prisma.DishGetPayload<{
  include: {
    cook: {
      select: {
        id: true;
        name: true;
        avatar: true;
        isVerifiedCook: true;
        badges: true;
        totalSwaps: true;
      };
    };
    _count: { select: { swaps: true } };
  };
}>;

const CATEGORIES = [
  "MAIN_COURSE", "APPETIZER", "DESSERT", "BREAKFAST", "SNACK",
  "BEVERAGE", "BAKED_GOODS", "SOUP", "SALAD", "OTHER",
];

function isCloudinaryUrl(value: unknown): boolean {
  return (
    typeof value === "string" && value.startsWith("https://res.cloudinary.com/")
  );
}

export async function GET(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "api-search");
    if (!rl.success) return rl.response!;

    const { searchParams } = new URL(req.url);
    const lat = parseFloat(searchParams.get("lat") || "0");
    const lng = parseFloat(searchParams.get("lng") || "0");
    const radius = Math.min(50, Math.max(1, parseFloat(searchParams.get("radius") || "5") || 5));
    const category = searchParams.get("category");
    const search = searchParams.get("search");
    const page = Math.max(1, parseInt(searchParams.get("page") || "1") || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20") || 20));
    const skip = (page - 1) * limit;
    const isFree = searchParams.get("isFree") === "true";
    const isSwappable = searchParams.get("isSwappable") === "true";
    const minCredits = searchParams.get("minCredits");
    const maxCredits = searchParams.get("maxCredits");
    const sortBy = searchParams.get("sortBy") || "recent";
    const cookIdParam = searchParams.get("cookId");

    if ((searchParams.get("lat") || searchParams.get("lng")) && (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
      return badRequest("Invalid coordinates");
    }
    if (category && category !== "ALL" && !CATEGORIES.includes(category)) {
      return badRequest("Invalid category");
    }
    if (!["recent", "credits_asc", "credits_desc"].includes(sortBy)) {
      return badRequest("Invalid sortBy");
    }

    let whereClause: Record<string, unknown> = {
      status: "AVAILABLE",
      pickupTo: { gte: new Date() },
    };

    // cookId filter (fixes profile "My dishes": ?cookId=me was ignored).
    // "me" resolves to the signed-in user; other ids are public cook pages.
    // A cook viewing their own dishes sees every status, not just AVAILABLE.
    let requester: Awaited<ReturnType<typeof getAuthUser>> | null = null;
    if (cookIdParam) {
      requester = await getAuthUser(req);
      const targetCookId = cookIdParam === "me" ? requester?.id : cookIdParam;
      if (!targetCookId) return unauthorized();
      whereClause.cookId = targetCookId;
      if (requester && requester.id === targetCookId) {
        delete whereClause.status;
        delete whereClause.pickupTo;
      }
    }

    // Geo filter: the radius slider must work even without device
    // location. Previously the bounding box was only applied when lat+lng
    // were sent, so a viewer without a granted location (the normal case:
    // guests, and signed-in users who never tapped "Enable location")
    // never got radius filtering at all — the slider did nothing — even
    // though distances were displayed from the fallback point. Resolve
    // the viewer point first (device -> profile -> city -> Lahore centre,
    // the same chain the distance display uses) and apply the box around
    // it whenever the request asks for radius filtering: lat+lng sent (as
    // before) or a radius explicitly requested. Cook-scoped lists
    // (?cookId=...) never request a radius, so a cook's own dishes and
    // cook pages are unaffected.
    const authViewer = requester ?? (await getAuthUser(req));
    const viewerPoint = resolveServerViewerPoint(
      searchParams.has("lat") ? lat : null,
      searchParams.has("lng") ? lng : null,
      authViewer,
    );
    if ((lat && lng) || searchParams.has("radius")) {
      const box = getBoundingBox(viewerPoint.lat, viewerPoint.lng, radius);
      whereClause = {
        ...whereClause,
        latitude: { gte: box.minLat, lte: box.maxLat },
        longitude: { gte: box.minLon, lte: box.maxLon },
      };
    }

    if (category && category !== "ALL") {
      whereClause.category = category;
    }

    if (search) {
      whereClause.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { tags: { has: search } },
      ];
    }

    if (isFree) whereClause.isFree = true;
    if (isSwappable) whereClause.isSwappable = true;
    if (minCredits) whereClause.priceCredits = { ...(typeof whereClause.priceCredits === "object" ? whereClause.priceCredits as object : {}), gte: parseFloat(minCredits) };
    if (maxCredits) whereClause.priceCredits = { ...(typeof whereClause.priceCredits === "object" ? whereClause.priceCredits as object : {}), lte: parseFloat(maxCredits) };

    const [dishes, total] = await Promise.all([
      prisma.dish.findMany({
        where: whereClause,
        include: {
          cook: {
            select: {
              id: true,
              name: true,
              avatar: true,
              isVerifiedCook: true,
              badges: true,
              totalSwaps: true,
            },
          },
          _count: { select: { swaps: true } },
        },
        orderBy: sortBy === "credits_asc" ? { priceCredits: "asc" } : sortBy === "credits_desc" ? { priceCredits: "desc" } : { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.dish.count({ where: whereClause }),
    ]);

    // Public feed preview (B3): the feed is public, so never serve precise
    // coordinates or the exact pickup address for someone else's dish.
    // The cook still sees the exact address of their own dish.
    // The displayed distance is the REAL one: it is computed here, on the
    // server, from the dish's exact pin and the viewer's point (resolved
    // above for the geo filter: the device location when the client sent
    // lat/lng, otherwise the same profile/city/Lahore fallback the client
    // uses). The coordinates served to the client stay approximate — the
    // distance never leaks the exact pin, it only says how far away the
    // dish is. (The client used to compute the distance from the rounded
    // coordinates, so a dish 1 km away showed as 2.1 km and a dish on the
    // fallback point showed as 131 m away.)
    const publicDishes = dishes.map((dish: DishWithCook) =>
      toPublicDish(dish, {
        revealExactAddress: authViewer?.id === dish.cookId,
        revealExactCoordinates: authViewer?.id === dish.cookId,
        distanceKm: distanceFromViewer(viewerPoint, dish.latitude, dish.longitude),
      })
    );

    return success({
      dishes: publicDishes,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Get dishes error:", error);
    return serverError();
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const body = await req.json();
    const {
      title, description, ingredients, category, image,
      servings, quantity, unit, priceCredits, priceMoney,
      currency, pickupFrom, pickupTo, latitude, longitude,
      address, city, country, isSwappable, isFree, tags,
    } = body;

    // Server-side validation — the old code wrote most fields unchecked.
    if (!title || typeof title !== "string" || title.trim().length < 3 || title.length > 120) {
      return badRequest("Title must be 3–120 characters");
    }
    if (!category || !CATEGORIES.includes(category)) {
      return badRequest("Invalid category");
    }
    const servingsNum = parseInt(servings);
    if (!Number.isInteger(servingsNum) || servingsNum < 1 || servingsNum > 100) {
      return badRequest("Servings must be 1–100");
    }
    if (!pickupFrom || !pickupTo) return badRequest("Missing required fields");
    const from = parsePickupInstant(pickupFrom);
    const to = parsePickupInstant(pickupTo);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return badRequest("Pickup times must be valid dates.");
    }
    const windowError = validatePickupWindow(from, to); if (windowError) return badRequest(windowError);
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return badRequest("A valid pickup location is required");
    }
    const credits = priceCredits === undefined || priceCredits === "" ? 0 : parseFloat(priceCredits);
    const priceProvided = priceCredits !== undefined && priceCredits !== null && priceCredits !== ""; const priceError = validatePriceCredits(priceProvided ? credits : undefined, isFree === true); if (priceError) return badRequest(priceError);
    const money = priceMoney === undefined || priceMoney === null || priceMoney === "" ? null : parseFloat(priceMoney);
    if (money !== null && (!Number.isFinite(money) || money < 0)) return badRequest("Invalid money price");
    const imagesError = validateDishImages(body.images);   if (imagesError) return badRequest(imagesError);   if (Array.isArray(body.images) && body.images.some((u: unknown) => typeof u !== "string" || !isCloudinaryUrl(u))) return badRequest("Dish images must be Cloudinary upload URLs");   const images = normalizeDishImages(body.images, image);   if (image !== undefined && image !== null && image !== "" && !isCloudinaryUrl(image)) {
      return badRequest("Dish image must be a Cloudinary upload URL");
    }
    if (ingredients !== undefined && (!Array.isArray(ingredients) || ingredients.length > 50 || ingredients.some((i: unknown) => typeof i !== "string" || i.length > 100))) {
      return badRequest("Invalid ingredients");
    }
    if (tags !== undefined && (!Array.isArray(tags) || tags.length > 20 || tags.some((t: unknown) => typeof t !== "string" || t.length > 50))) {
      return badRequest("Invalid tags");
    }
    if (description !== undefined && description !== null && (typeof description !== "string" || description.length > 2000)) {
      return badRequest("Description must be at most 2000 characters");
    }

    // City/country come from the pin, not the cook's profile: the client
    // sends "Unknown" when the profile has none. Reverse-geocode the pin
    // on every create; profile values are only a fallback when the lookup fails.
    const place = await resolveDishPlace({ latitude: lat, longitude: lng, city, country });
    const dishCity = place.city !== "Unknown" ? place.city : user.city || "Unknown";
    const dishCountry = place.country !== "Unknown" ? place.country : user.country || "Unknown";

    const dish = await prisma.dish.create({
      data: {
        title: title.trim(),
        description,
        ingredients: ingredients || [],
        category,
        image: images[0] || null, images,
        servings: servingsNum,
        quantity: quantity || servings.toString(),
        unit: unit || "servings",
        priceCredits: isFree === true ? 0 : credits,
        priceMoney: money,
        currency,
        pickupFrom: from,
        pickupTo: to,
        latitude: lat,
        longitude: lng,
        address,
        city: dishCity,
        country: dishCountry,
        isSwappable: isSwappable !== false,
        isFree: isFree === true,
        tags: tags || [],
        cookId: user.id,
      },
      include: {
        cook: {
          select: { id: true, name: true, avatar: true, isVerifiedCook: true },
        },
      },
    });

    // Update user dish count
    await prisma.user.update({
      where: { id: user.id },
      data: { totalDishes: { increment: 1 } },
    });

    return success(dish, 201);
  } catch (error) {
    console.error("Create dish error:", error);
    return serverError();
  }
}
