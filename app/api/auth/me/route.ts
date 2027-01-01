import { NextRequest } from "next/server";
import { getAuthUser, unauthorized, success, serverError, badRequest, conflict } from "@/lib/middleware";
import { prisma } from "@/lib/db";
import { getCookRatingStats } from "@/lib/ratings";

const LANGUAGES = ["en", "ur", "de", "es"];

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    // Get unread notification count
    // Cook rating stats (average stars + count of ratings received)
    const ratingStats = await getCookRatingStats(user.id);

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
      ratingAverage: ratingStats.ratingAverage,
      ratingCount: ratingStats.ratingCount,
    });
  } catch (error) {
    console.error("Get me error:", error);
    return serverError();
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getAuthUser(req);
    if (!user) return unauthorized();

    const { name, email, bio, avatar, latitude, longitude, city, country, language, currency, phone } =
      await req.json();

    if (name !== undefined && (typeof name !== "string" || name.trim().length < 1 || name.length > 100)) {
      return badRequest("Name must be 1–100 characters");
    }
    if (email !== undefined && email !== null && email !== "" && (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.trim().length > 100)) {
      return badRequest("Enter a valid email address");
    }
    if (bio !== undefined && bio !== null && (typeof bio !== "string" || bio.length > 500)) {
      return badRequest("Bio must be at most 500 characters");
    }
    if (avatar !== undefined && avatar !== null && avatar !== "" && !(typeof avatar === "string" && avatar.startsWith("https://res.cloudinary.com/"))) {
      return badRequest("Avatar must be a Cloudinary upload URL");
    }
    if (latitude !== undefined && latitude !== null && (!Number.isFinite(Number(latitude)) || Number(latitude) < -90 || Number(latitude) > 90)) {
      return badRequest("Invalid latitude");
    }
    if (longitude !== undefined && longitude !== null && (!Number.isFinite(Number(longitude)) || Number(longitude) < -180 || Number(longitude) > 180)) {
      return badRequest("Invalid longitude");
    }
    if (city !== undefined && city !== null && (typeof city !== "string" || city.length > 100)) {
      return badRequest("City must be at most 100 characters");
    }
    if (country !== undefined && country !== null && (typeof country !== "string" || country.length > 100)) {
      return badRequest("Country must be at most 100 characters");
    }
    if (language !== undefined && language !== null && !LANGUAGES.includes(language)) {
      return badRequest("Invalid language");
    }
    if (currency !== undefined && currency !== null && !/^[A-Z]{3}$/.test(currency)) {
      return badRequest("Invalid currency");
    }
    if (phone !== undefined && phone !== null && phone !== "" && (typeof phone !== "string" || !/^\+?[0-9\s\-()]+$/.test(phone))) {
      return badRequest("Invalid phone number");
    }

    // A new or changed email is stored unverified: the app has no
    // email-verification flow, and an unverified address is never used to
    // link accounts. It is only applied when it actually differs from the
    // stored one, so saving the profile never clears a verified email —
    // and never when another account already owns the address.
    let nextEmail: string | null | undefined;
    if (email !== undefined && email !== null && email !== "") {
      const candidate = email.trim().toLowerCase();
      if (candidate !== user.email?.toLowerCase()) {
        const owner = await prisma.user.findUnique({ where: { email: candidate } });
        if (owner) {
          return badRequest("That email is already used by another account");
        }
        nextEmail = candidate;
      }
    } else if (email === "" && user.email !== null) {
      nextEmail = null;
    }

    // Same rule as email above: a WhatsApp number already on another
    // account is refused with a specific message, so the profile form can
    // tell the user what happened instead of a generic server error.
    // (phone is @unique in the schema, so without this check the update
    // throws P2002 and the catch below returns a 500.)
    if (phone !== undefined && phone !== null && phone !== "") {
      const candidate = phone.trim();
      if (candidate !== user.phone) {
        const owner = await prisma.user.findUnique({ where: { phone: candidate } });
        if (owner && owner.id !== user.id) {
          return conflict("This WhatsApp number is already added on another account");
        }
      }
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...(name && { name: name.trim() }),
        ...(nextEmail !== undefined && { email: nextEmail, emailVerified: false }),
        ...(bio !== undefined && { bio }),
        ...(avatar && { avatar }),
        ...(latitude !== undefined && { latitude: Number(latitude) }),
        ...(longitude !== undefined && { longitude: Number(longitude) }),
        ...(city && { city }),
        ...(country && { country }),
        ...(language && { language }),
        ...(currency && { currency }),
        ...(phone !== undefined && { phone: phone ? phone.trim() : null }),
      },
    });

    return success({ message: "Profile updated", user: updated });
  } catch (error) {
    console.error("Update profile error:", error);
    // Race safety: the number was taken between the check above and the
    // update (or a legacy duplicate exists). Same message as the check.
    const target =
      (error as { code?: string; meta?: { target?: string[] } })?.meta?.target ?? [];
    if (
      (error as { code?: string })?.code === "P2002" &&
      target.includes("phone")
    ) {
      return conflict("This WhatsApp number is already added on another account");
    }
    return serverError();
  }
}
