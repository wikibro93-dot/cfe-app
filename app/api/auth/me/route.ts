import { NextRequest } from "next/server";
import { getAuthUser, unauthorized, success, serverError, badRequest } from "@/lib/middleware";
import { prisma } from "@/lib/db";

const LANGUAGES = ["en", "ur", "de", "es"];

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();
    // Get unread notification count
    const unreadCount = await prisma.notification.count({
      where: { userId: user.id, read: false },
    });
    return success({
      id: user.id,
      name: user.name,
      phone: user.phone,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
      credits: user.credits,
      avatar: user.avatar,
      bio: user.bio,
      latitude: user.latitude,
      longitude: user.longitude,
      city: user.city,
      country: user.country,
      currency: user.currency,
      language: user.language,
      isVerified: user.isVerified,
      isVerifiedCook: user.isVerifiedCook,
      badges: user.badges,
      totalSwaps: user.totalSwaps,
      totalDishes: user.totalDishes,
      createdAt: user.createdAt,
      unreadCount,
    });
  } catch (error) {
    console.error("GET /api/auth/me error:", error);
    return serverError("Failed to fetch user");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
      if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 100) {
        return badRequest("Name is required and must be 100 characters or less");
      }
      data.name = body.name.trim();
    }
    // An email added (or changed) here is stored as unverified: the app
    // has no email-verification flow, and an unverified address must
    // never be used to link accounts (see the social sign-in route).
    // Only apply it when it actually differs, so saving the profile
    // never clears a verified email.
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100) {
        return badRequest("Enter a valid email address");
      }
      if (email !== user.email) {
        const taken = await prisma.user.findUnique({ where: { email } });
        if (taken && taken.id !== user.id) {
          return badRequest("That email is already used by another account");
        }
        data.email = email;
        data.emailVerified = false;
      }
    }
    if (body.bio !== undefined) {
      if (typeof body.bio !== "string" || body.bio.length > 500) {
        return badRequest("Bio must be 500 characters or less");
      }
      data.bio = body.bio.trim() || null;
    }
    if (body.phone !== undefined) {
      if (body.phone === null || body.phone === "") {
        data.phone = null;
      } else if (typeof body.phone !== "string" || body.phone.length > 20) {
        return badRequest("Phone number must be 20 characters or less");
      } else {
        const existing = await prisma.user.findUnique({
          where: { phone: body.phone },
        });
        if (existing && existing.id !== user.id) {
          return badRequest("Phone number is already in use");
        }
        data.phone = body.phone;
      }
    }
    if (body.latitude !== undefined) {
      if (typeof body.latitude !== "number" || body.latitude < -90 || body.latitude > 90) {
        return badRequest("Latitude must be between -90 and 90");
      }
      data.latitude = body.latitude;
    }
    if (body.longitude !== undefined) {
      if (typeof body.longitude !== "number" || body.longitude < -180 || body.longitude > 180) {
        return badRequest("Longitude must be between -180 and 180");
      }
      data.longitude = body.longitude;
    }
    if (body.city !== undefined) {
      if (typeof body.city !== "string" || body.city.length > 100) {
        return badRequest("City must be 100 characters or less");
      }
      data.city = body.city.trim() || null;
    }
    if (body.country !== undefined) {
      if (typeof body.country !== "string" || body.country.length > 100) {
        return badRequest("Country must be 100 characters or less");
      }
      data.country = body.country.trim() || null;
    }
    if (body.language !== undefined) {
      if (typeof body.language !== "string" || !LANGUAGES.includes(body.language)) {
        return badRequest("Invalid language");
      }
      data.language = body.language;
    }
    if (body.currency !== undefined) {
      if (typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency)) {
        return badRequest("Currency must be a 3-letter code");
      }
      data.currency = body.currency;
    }
    if (body.avatar !== undefined) {
      if (body.avatar !== null && (typeof body.avatar !== "string" || body.avatar.length > 500)) {
        return badRequest("Avatar URL must be 500 characters or less");
      }
      data.avatar = body.avatar || null;
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data,
    });
    return success({ message: "Profile updated successfully", user: updated });
  } catch (error) {
    console.error("PUT /api/auth/me error:", error);
    return serverError("Failed to update profile");
  }
}
