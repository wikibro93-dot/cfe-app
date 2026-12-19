import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthUser, unauthorized, notFound, success, serverError, badRequest } from "@/lib/middleware";
import { rateLimit } from "@/lib/ratelimit";
import { toPublicDish } from "@/lib/public-feed";
import { getBoundingBox } from "@/lib/geo";
import { DishStatus } from "@prisma/client";

// Validate categories against Prisma enum (must match schema.prisma)
const CATEGORIES = ["MAIN_COURSE", "APPETIZER", "DESSERT", "BREAKFAST", "SNACK", "BEVERAGE", "BAKED_GOODS", "SOUP", "SALAD", "OTHER"];

// Validate image URLs are Cloudinary-hosted (security: prevent XSS via malicious URLs)
function isCloudinaryUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://res.cloudinary.com/");
}

export async function GET(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "api-search");
    if (!rl.success) return rl.response!;

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") || "";
    const category = searchParams.get("category") || "";
    const lat = parseFloat(searchParams.get("lat") || "0");
    const lng = parseFloat(searchParams.get("lng") || "0");
    const radius = Math.min(50, Math.max(1, parseFloat(searchParams.get("radius") || "5") || 5));
    const minCredits = searchParams.get("minCredits");
    const maxCredits = searchParams.get("maxCredits");
    const isFree = searchParams.get("isFree") === "true";
    const isSwappable = searchParams.get("isSwappable") === "true";
    const cookId = searchParams.get("cookId");
    const sortBy = searchParams.get("sortBy") || "recent";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20));

    let viewer = null;
    if (cookId === "me") {
      viewer = await getAuthUser(req);
      if (!viewer) return unauthorized();
    }

    const where: any = {
      status: "AVAILABLE",
      pickupTo: { gte: new Date() },
    };

    if (cookId && cookId !== "me") where.cookId = cookId;
    if (cookId === "me") where.cookId = viewer!.id;
    if (category && CATEGORIES.includes(category)) where.category = category;
    if (minCredits) where.priceCredits = { gte: parseFloat(minCredits) };
    if (maxCredits) where.priceCredits = { ...(where.priceCredits || {}), lte: parseFloat(maxCredits) };
    if (isFree) where.isFree = true;
    if (isSwappable) where.isSwappable = true;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { tags: { hasSome: [search] } },
      ];
    }

    // Location filter: if lat/lng provided, filter by bounding box
    if (lat && lng) {
      const box = getBoundingBox(lat, lng, radius);
      where.latitude = { gte: box.minLat, lte: box.maxLat };
      where.longitude = { gte: box.minLng, lte: box.maxLng };
    }

    let orderBy: any = { createdAt: "desc" };
    if (sortBy === "credits-low") orderBy = { priceCredits: "asc" };
    if (sortBy === "credits-high") orderBy = { priceCredits: "desc" };
    if (sortBy === "popular") orderBy = { viewCount: "desc" };

    const [dishes, total] = await Promise.all([
      prisma.dish.findMany({
        where,
        include: {
          cook: { select: { id: true, name: true, avatar: true, isVerifiedCook: true, badges: true, totalSwaps: true } },
          _count: { select: { swaps: true } },
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.dish.count({ where }),
    ]);

    // Public feed preview (B3): never serve precise coordinates or the exact
    // pickup address for someone else's dish. The cook sees the exact address
    // of their own dish; everyone else gets approximate coordinates for the
    // map and no address (see lib/public-feed.ts).
    const authViewer = viewer ?? (await getAuthUser(req));
    const publicDishes = dishes.map((dish) =>
      toPublicDish(dish, { revealExactAddress: authViewer?.id === dish.cookId }),
    );

    return success({
      dishes: publicDishes,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
    });
  } catch (error) {
    console.error("Error fetching dishes:", error);
    return serverError("Failed to fetch dishes");
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "api-write");
    if (!rl.success) return rl.response!;

    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    // Non-admin users cannot create dishes for other cooks
    const body = await req.json();
    if (body.cookId && body.cookId !== user.id && user.role !== "ADMIN") {
      return badRequest("Cannot create dishes for other users");
    }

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
    } = body;

    // Validation
    if (!title || typeof title !== "string" || title.trim().length < 3) {
      return badRequest("Title must be at least 3 characters");
    }
    if (typeof servings !== "number" || servings < 1 || servings > 100) {
      return badRequest("Servings must be between 1 and 100");
    }
    if (!pickupFrom || !pickupTo) {
      return badRequest("Pickup window is required");
    }
    const from = new Date(pickupFrom);
    const to = new Date(pickupTo);
    if (isNaN(from.getTime()) || isNaN(to.getTime())) {
      return badRequest("Invalid pickup window");
    }
    if (from >= to) {
      return badRequest("Pickup start must be before pickup end");
    }
    if (to < new Date()) {
      return badRequest("Pickup window must be in the future");
    }
    if (latitude !== undefined && latitude !== null && (typeof latitude !== "number" || latitude < -90 || latitude > 90)) {
      return badRequest("Invalid latitude");
    }
    if (longitude !== undefined && longitude !== null && (typeof longitude !== "number" || longitude < -180 || longitude > 180)) {
      return badRequest("Invalid longitude");
    }
    if (image && !isCloudinaryUrl(image)) {
      return badRequest("Image must be a Cloudinary URL");
    }
    if (ingredients !== undefined && (!Array.isArray(ingredients) || ingredients.length > 50)) {
      return badRequest("Ingredients must be an array of at most 50 items");
    }
    if (tags !== undefined && (!Array.isArray(tags) || tags.length > 20)) {
      return badRequest("Tags must be an array of at most 20 items");
    }
    if (description && description.length > 2000) {
      return badRequest("Description must be at most 2000 characters");
    }
    if (!category || !CATEGORIES.includes(category)) {
      return badRequest("Invalid category");
    }
    if (priceCredits !== undefined && priceCredits !== null && (typeof priceCredits !== "number" || priceCredits < 0)) {
      return badRequest("Invalid priceCredits");
    }
    if (priceMoney !== undefined && priceMoney !== null && (typeof priceMoney !== "number" || priceMoney < 0)) {
      return badRequest("Invalid priceMoney");
    }

    const dish = await prisma.dish.create({
      data: {
        title: title.trim(),
        description: description?.trim() || "",
        ingredients: ingredients || [],
        category,
        image: image || null,
        servings,
        quantity: parseInt(quantity, 10) || servings,
        unit: unit || "servings",
        priceCredits: priceCredits ?? 0,
        priceMoney: priceMoney ?? null,
        currency: currency || "PKR",
        status: DishStatus.AVAILABLE,
        pickupFrom: from,
        pickupTo: to,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        address: address || "",
        city: city || "",
        country: country || "Pakistan",
        isSwappable: isSwappable ?? true,
        isFree: isFree ?? false,
        tags: tags || [],
        cookId: user.id,
      },
      include: {
        cook: { select: { id: true, name: true, avatar: true, isVerifiedCook: true } },
      },
    });

    // Update cook's total dishes count
    await prisma.user.update({
      where: { id: user.id },
      data: { totalDishes: { increment: 1 } },
    });

    return success(dish, 201);
  } catch (error) {
    console.error("Error creating dish:", error);
    return serverError("Failed to create dish");
  }
}
