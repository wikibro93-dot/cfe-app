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
  const stats = await prisma.rating.aggregate({
    where: { ratedId: cookId },
    _avg: { score: true },
    _count: { _all: true },
  });
  return { ratingAverage: stats._avg.score, ratingCount: stats._count._all };
}
