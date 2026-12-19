import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, success, serverError, badRequest } from "@/lib/middleware";
import { getBoundingBox } from "@/lib/geo";
import { rateLimit } from "@/lib/ratelimit";
import { toPublicDish } from "@/lib/public-feed";

const CATEGORIES = [
  "Breakfast",
  "Lunch",
  "Dinner",
  "Snacks",
  "Desserts",
  "Drinks",
  "Baked Goods",
  "Soups & Stews",
  "Salads",
  "Vegan",
  "Vegetarian",
  "Gluten-Free",
  "Halal",
  "Other",
];

function isCloudinaryUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.hostname === "res.cloudinary.com";
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "api-search");
    if (!rl.success) return rl.response!;

    const searchParams = req.nextUrl.searchParams;
    const lat = parseFloat(searchParams.get("lat") ?? "");
    const lng = parseFloat(searchParams.get("lng") ?? "");
    const radius = Math.max(0.5, Math.min(50, parseFloat(searchParams.get("radius") ?? "5")));
    const category = searchParams.get("category") ?? "ALL";
    const search = searchParams.get("search") ?? "";
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10)));
    const skip = (page - 1) * limit;
    const isFree = searchParams.get("isFree") === "true";
    const isSwappable = searchParams.get("isSwappable") === "true";
    const minCredits = searchParams.get("minCredits");
    const maxCredits = searchParams.get("maxCredits");
    const sortBy = searchParams.get("sortBy") || "recent";
    const cookIdParam = searchParams.get("cookId");

    if ((searchParams.get("lat") || searchParams.get("lng")) && (!Number.isFinite(lat) || !Number.isFinite(lng))) {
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
    if (cookIdParam) {
      const requester = await getAuthUser(req);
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

    // Public feed preview (B3): never serve precise coordinates or an exact
    // pickup address for someone else's dish. The cook sees their own dish
    // exactly; everyone else gets approximate coordinates for the map and
    // no address (see lib/public-feed.ts).
    const viewer = await getAuthUser(req);
    const publicDishes = dishes.map((dish) =>
      toPublicDish(dish, { revealExactAddress: viewer?.id === dish.cookId }),
    );

    return success({
      dishes: publicDishes,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Error fetching dishes:", error);
    return serverError("Failed to fetch dishes");
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();
    const body = await req.json();
    const { title, description, category, priceCredits, priceMoney, currency, servings, quantity, unit, pickupFrom, pickupTo, latitude, longitude, address, city, country, isSwappable, isFree, tags, ingredients, image } = body;

    if (!title || !description || !category || !servings || !quantity || !unit || !pickupFrom || !pickupTo || !latitude || !longitude || !address || !city) {
      return badRequest("Missing required fields");
    }

    if (!CATEGORIES.includes(category)) {
      return badRequest("Invalid category");
    }

    const parsedCredits = parseFloat(priceCredits);
    if (Number.isNaN(parsedCredits) || parsedCredits < 0) {
      return badRequest("Invalid priceCredits");
    }

    if (priceMoney !== undefined && priceMoney !== null && priceMoney !== "") {
      const parsedMoney = parseFloat(priceMoney);
      if (Number.isNaN(parsedMoney) || parsedMoney < 0) {
        return badRequest("Invalid priceMoney");
      }
    }

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return badRequest("Invalid coordinates");
    }

    if (!image || !isCloudinaryUrl(image)) {
      return badRequest("A Cloudinary image is required for new dishes");
    }

    const dish = await prisma.dish.create({
      data: {
        title,
        description,
        category,
        priceCredits: parsedCredits,
        priceMoney: priceMoney !== undefined && priceMoney !== null && priceMoney !== "" ? parseFloat(priceMoney) : null,
        currency: currency || "PKR",
        servings: parseInt(servings, 10),
        quantity: parseInt(quantity, 10),
        unit,
        pickupFrom: new Date(pickupFrom),
        pickupTo: new Date(pickupTo),
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        address,
        city,
        country: country || "Pakistan",
        isSwappable: isSwappable ?? true,
        isFree: isFree ?? false,
        tags: tags || [],
        ingredients: ingredients || [],
        image,
        status: "AVAILABLE",
        cookId: user.id,
      },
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
    });

    return success(dish, 201);
  } catch (error) {
    console.error("Error creating dish:", error);
    return serverError("Failed to create dish");
  }
}
