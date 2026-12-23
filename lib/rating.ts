/**
 * Rating timing (Priority 2). The buyer is not asked to rate at pickup —
 * a rating given before tasting the food is meaningless. Rating opens
 * 24 hours after pickup, the same moment the rating reminder goes out
 * (see app/api/cron/complete-swaps/route.ts). The swap stays PICKED_UP
 * until it is rated or the 48-hour auto-complete runs.
 */
export const RATING_REMINDER_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Whether the buyer may be asked to rate this swap yet: true once at
 * least 24 hours have passed since pickup. A swap with no pickup time
 * (not picked up yet, or an old row the cron has not backfilled) is
 * never due.
 */
export function isRatingDue(
  pickedUpAt: string | Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!pickedUpAt) return false;
  const pickedUpMs = new Date(pickedUpAt).getTime();
  if (!Number.isFinite(pickedUpMs)) return false;
  return now.getTime() - pickedUpMs >= RATING_REMINDER_AFTER_MS;
}
