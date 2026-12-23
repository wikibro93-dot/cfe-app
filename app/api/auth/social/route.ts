import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { signToken } from "@/lib/auth";
import {
  verifyFirebaseIdToken,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import {
  badRequest,
  success,
  serverError,
  setAuthCookie,
} from "@/lib/middleware";
import { rateLimit } from "@/lib/ratelimit";

const LANGUAGES = ["en", "ur", "de", "es"];

/**
 * Sign in with Google or Facebook via Firebase Auth.
 *
 * The browser signs in with Firebase and sends the Firebase ID token.
 * This route verifies that token with the Admin SDK (a token the client
 * merely claims is never trusted), finds or creates the CFE user, and
 * issues the app's own httpOnly session cookie — the same session the
 * rest of the app already uses. No password, no SMS code, no per-login
 * cost: social sign-in is free on Firebase's Spark plan.
 *
 * Identity is the Firebase UID; the email is optional. A Facebook
 * account with no email (Facebook only shares the email when the user
 * grants that permission) signs in just like an account with one, and
 * the user record keeps email null — no placeholder email is ever
 * invented or stored. The email can be added later in the profile.
 *
 * Account linking: a user is found by Firebase UID first; if that misses,
 * by their email — but only when the provider verified that email (the
 * token's email_verified claim is true). An unverified email is never
 * used to link or merge accounts: anyone could claim someone else's
 * address otherwise. When the token carries an unverified email (or
 * none), the user signs in by Firebase UID only and the stored email
 * stays null until a verified email arrives on a later sign-in.
 * The provider's name/photo are only used when the account is created
 * or linked — a name the user later changes in their profile is never
 * overwritten on sign-in.
 */
export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, "auth-social");
    if (!rl.success) return rl.response!;

    if (!isFirebaseAdminConfigured()) {
      return serverError("Social sign-in is not configured yet");
    }

    const { idToken, language, currency } = await req.json();
    if (!idToken || typeof idToken !== "string") {
      return badRequest("Sign-in token is required");
    }

    const decoded = await verifyFirebaseIdToken(idToken);
    if (!decoded) {
      return badRequest("Invalid or expired sign-in token");
    }

    const signInProvider = decoded.firebase?.sign_in_provider;
    if (signInProvider !== "google.com" && signInProvider !== "facebook.com") {
      return badRequest("Unsupported sign-in provider");
    }
    const authProvider =
      signInProvider === "google.com" ? "GOOGLE" : "FACEBOOK";

    const email =
      typeof decoded.email === "string" ? decoded.email.toLowerCase() : null;
    // Only a provider-verified email may identify or link an account.
    // Anything else (no email, or email_verified false) is ignored for
    // linking and never stored — see the doc comment above.
    const verifiedEmail =
      email && decoded.email_verified === true ? email : null;
    const name = typeof decoded.name === "string" ? decoded.name.trim() : "";
    const picture =
      typeof decoded.picture === "string" ? decoded.picture : null;

    const lang = LANGUAGES.includes(language) ? language : "en";
    const curr =
      typeof currency === "string" && /^[A-Z]{3}$/.test(currency)
        ? currency
        : "USD";

    let user = await prisma.user.findUnique({
      where: { firebaseUid: decoded.uid },
    });
    let isNewUser = false;
    if (!user && verifiedEmail) {
      const byEmail = await prisma.user.findUnique({
        where: { email: verifiedEmail },
      });
      if (byEmail) {
        user = await prisma.user.update({
          where: { id: byEmail.id },
          data: {
            firebaseUid: decoded.uid,
            authProvider,
            isVerified: true,
            emailVerified: true,
            ...(byEmail.name ? {} : name ? { name } : {}),
            ...(byEmail.avatar ? {} : picture ? { avatar: picture } : {}),
          },
        });
      }
    }
    // A verified email on the token also heals an existing UID account
    // that still has no (or a different) email stored — e.g. a Facebook
    // user who later grants email permission. Never overwrite an email
    // another account already owns.
    if (user && verifiedEmail && user.email !== verifiedEmail) {
      const taken = await prisma.user.findUnique({
        where: { email: verifiedEmail },
      });
      if (!taken) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { email: verifiedEmail, emailVerified: true },
        });
      }
    }
    if (!user) {
      if (!name || name.length > 100) {
        return badRequest("A name is required to create your account");
      }
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: verifiedEmail,
            emailVerified: verifiedEmail !== null,
            firebaseUid: decoded.uid,
            authProvider,
            name,
            avatar: picture,
            isVerified: true,
            language: lang,
            currency: curr,
            credits: 10,
          },
        });
        await tx.creditTransaction.create({
          data: {
            userId: created.id,
            amount: 10,
            type: "BONUS",
            description: "Welcome bonus!",
            balanceBefore: 0,
            balanceAfter: 10,
          },
        });
        return created;
      });
      isNewUser = true;
    } else if (language || currency) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          ...(language ? { language: lang } : {}),
          ...(currency ? { currency: curr } : {}),
        },
      });
    }
    const unreadCount = await prisma.message.count({
      where: { receiverId: user.id, read: false },
    });
    const token = signToken({
      userId: user.id,
      phone: user.phone,
      role: user.role,
    });
    const res = success({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        bio: user.bio,
        phone: user.phone,
        role: user.role,
        credits: user.credits,
        currency: user.currency,
        language: user.language,
        isVerified: user.isVerified,
        isVerifiedCook: user.isVerifiedCook,
        badges: user.badges,
        totalSwaps: user.totalSwaps,
        totalDishes: user.totalDishes,
        latitude: user.latitude,
        longitude: user.longitude,
        city: user.city,
        country: user.country,
      },
      unreadCount,
      isNewUser,
    });
    return setAuthCookie(res, token);
  } catch (err) {
    console.error("social auth error", err);
    return serverError("Could not sign in with this account. Please try again.");
  }
}
