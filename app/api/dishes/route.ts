import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, success, serverError, badRequest } from "@/lib/middleware";
import { getBoundingBox } from "@/lib/geo";
import { rateLimit } from "@/lib/ratelimit";
import { toPublicDish } from "@/lib/public-feed";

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

    // Geo filter
    if (lat && lng) {
      const box = getBoundingBox(lat, lng, radius);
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
    const authViewer = requester ?? (await getAuthUser(req));
    const publicDishes = dishes.map((dish) =>
      toPublicDish(dish, { revealExactAddress: authViewer?.id === dish.cookId })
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
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const body = await req.json();
    const {
      title, description, ingredients, category, image, servings, quantity,
      unit, priceCredits, priceMoney, currency, pickupFrom, pickupTo,
      latitude, longitude, address, city, country, isSwappable, isFree, tags,
    } = body;

    if (!title || typeof title !== "string" || title.trim().length < 3 || title.length > 120) {
      return badRequest("Title must be 3-120 characters");
    }
    if (!category || !CATEGORIES.includes(category)) {
      return badRequest("Invalid category");
    }
    const servingsNum = parseInt(servings, 10) || 0;
    if (!servingsNum || servingsNum < 1 || servingsNum > 100) {
      return badRequest("Servings must be between 1 and 100");
    }
    if (!pickupFrom || !pickupTo) return badRequest("Missing required fields");
    const from = new Date(pickupFrom);
    const to = new Date(pickupTo);
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || to <= from || to <= new Date()) {
      return badRequest("Invalid pickup window");
    }
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return badRequest("Invalid coordinates");
    }
    const credits = priceCredits === undefined || priceCredits === null ? 0 : Number(priceCredits);
    const money = priceMoney === undefined || priceMoney === null ? 0 : Number(priceMoney);
    if (!Number.isFinite(credits) || credits < 0 || !Number.isFinite(money) || money < 0) {
      return badRequest("Invalid price");
    }
    if (image && !isCloudinaryUrl(image)) {
      return badRequest("Image must be a Cloudinary URL");
    }
    if (description && description.length > 2000) {
      return badRequest("Description too long");
    }
    if (ingredients && (!Array.isArray(ingredients) || ingredients.length > 50)) {
      return badRequest("Invalid ingredients");
    }
    if (tags && (!Array.isArray(tags) || tags.length > 20)) {
      return badRequest("Invalid tags");
    }

    const dish = await prisma.dish.create({
      data: {
        title: title.trim(),
        description: description || "",
        ingredients: ingredients || [],
        category,
        image: image || null,
        servings: servingsNum,
        quantity: quantity || servings.toString(),
        unit: unit || "servings",
        priceCredits: credits,
        priceMoney: money,
        currency: currency || "PKR",
        pickupFrom: from,
        pickupTo: to,
        latitude: lat,
        longitude: lng,
        address: address || "",
        city: city || user.city || "Unknown",
        country: country || "Pakistan",
        isSwappable: isSwappable !== false,
        isFree: isFree === true,
        tags: tags || [],
        cookId: user.id,
      },
    });

    // Keep the cook's dish count in sync for profile stats.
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
