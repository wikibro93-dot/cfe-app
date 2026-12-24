/**
 * Public feed preview (B3).
 *
 * The feed ("/" redirects to "/feed") is public and read-only: anonymous
 * visitors can browse dishes, but posting, swapping, messaging and the
 * other sections stay behind AuthGuard. Because the feed is public, the
 * dish APIs must never leak a cook's precise location to anonymous
 * visitors: list and map responses return only approximate coordinates and
 * no exact pickup address. The exact address is revealed only to the
 * dish's cook or to an authenticated participant in a swap for that dish.
 */

import { getDishImages } from "./dish-images"; export const PUBLIC_FEED_ROUTES = ["/", "/feed"] as const;

export const GATED_ROUTES = [
  "/post",
  "/swaps",
  "/notifications",
  "/profile",
] as const;

export function isPublicFeedRoute(pathname: string): boolean {
  return (PUBLIC_FEED_ROUTES as readonly string[]).includes(pathname);
}

export function isGatedRoute(pathname: string): boolean {
  return (GATED_ROUTES as readonly string[]).includes(pathname);
}

/**
 * Approximate a coordinate for map display, rounded to 2 decimal places
 * (about 1.1 km). Precise coordinates must never be served to anonymous
 * visitors.
 */
export function approximateCoordinate(
  value: number | null | undefined,
): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export type DishWithLocation = {
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  cookId?: string | null;
  [key: string]: unknown;
};

export type PublicDish<T extends DishWithLocation> = Omit<
  T,
  "latitude" | "longitude" | "address"
> & {
  latitude: number | null;
  longitude: number | null;
  address: string | null;
};

/**
 * Shape a dish record for a public (anonymous) response: approximate
 * coordinates for map display and no exact pickup address, unless the
 * caller explicitly opts in after checking the viewer is entitled to it.
 * All other fields pass through unchanged.
 */
export function toPublicDish<T extends DishWithLocation>(
  dish: T,
  options?: { revealExactAddress?: boolean },
): PublicDish<T> {
  const revealExactAddress = options?.revealExactAddress ?? false;
  return {
    ...dish, images: getDishImages(dish as { image?: string | null; images?: string[] | null }),
    latitude: approximateCoordinate(dish.latitude ?? null),
    longitude: approximateCoordinate(dish.longitude ?? null),
    address: revealExactAddress ? (dish.address ?? null) : null,
  };
}

export type SwapParticipant = {
  buyerId?: string | null;
  buyer?: { id?: string | null } | null;
};

/**
 * The exact pickup address is revealed only to the dish's cook or to an
 * authenticated participant in a swap for that dish. Anonymous visitors
 * and other signed-in users never see it.
 */
export function canRevealExactAddress(args: {
  userId?: string | null;
  dish: {
    cookId?: string | null;
    swaps?: SwapParticipant[] | null;
  };
}): boolean {
  const { userId, dish } = args;
  if (!userId) return false;
  if (dish.cookId && dish.cookId === userId) return true;
  return (dish.swaps ?? []).some(
    (swap) => swap.buyerId === userId || swap.buyer?.id === userId,
  );
}

/**
 * A dish is listable in the public feed only while it is AVAILABLE and its
 * pickup window has not ended. The feed must not depend on the expiry
 * cron to hide ended dishes.
 */
export function isAvailableDish(
  dish: { status?: string | null; pickupTo?: string | Date | null },
  now: Date = new Date(),
): boolean {
  if (dish.status !== "AVAILABLE") return false;
  if (!dish.pickupTo) return false;
  return new Date(dish.pickupTo).getTime() > now.getTime();
}

export type FeedEmptyState = "has-dishes" | "no-results" | "empty";

/**
 * Distinguish the feed's two empty states: "no-results" when filters hide
 * every dish, and "empty" when there are no available dishes at all.
 */
export function getFeedEmptyState(args: {
  totalAvailable: number;
  hasActiveFilters: boolean;
}): FeedEmptyState {
  if (args.totalAvailable > 0) return "has-dishes";
  return args.hasActiveFilters ? "no-results" : "empty";
}
