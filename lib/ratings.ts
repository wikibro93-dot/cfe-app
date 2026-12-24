import { prisma } from "@/lib/db";

export type CookRatingStats = {
  ratingAverage: number | null;
  ratingCount: number;
};

/**
 * A cook's average stars and rating count, from the ratings they received
 * (Rating.ratedId is the cook). Average is null and count is 0 when the
 * cook has no ratings yet. Server-only: imports prisma.
 */
export async function getCookRatingStats(cookId: string): Promise<CookRatingStats> {
  try {
    const stats = await prisma.rating.aggregate({
      where: { ratedId: cookId },
      _avg: { score: true },
      _count: { _all: true },
    });
    return { ratingAverage: stats._avg.score, ratingCount: stats._count._all };
  } catch {
    // Ratings are ancillary: a failed lookup must not fail the dish or
    // profile request that asked for them.
    return { ratingAverage: null, ratingCount: 0 };
  }
}
