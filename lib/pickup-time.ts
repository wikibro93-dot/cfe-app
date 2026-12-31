// Pickup times are entered and shown as Pakistan wall-clock time.
// Stored instants are UTC; every conversion between a wall-clock
// value (datetime-local inputs, feed/dish display) and a stored
// instant goes through Asia/Karachi here, in exactly one place.
// Previously the client sent a naive datetime-local string and the
// API (running in UTC) parsed it as UTC, so a 12:00 PM PKT pickup
// was stored as 12:00Z and displayed as 5:00 PM PKT (+5h).

export const PICKUP_TIME_ZONE = "Asia/Karachi";

type DateParts = { year: number; month: number; day: number; hour: number; minute: number };

function partsInTimeZone(date: Date, timeZone: string): DateParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute") };
}

/** Offset of `timeZone` ahead of UTC, in ms, at the given instant. */
function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const p = partsInTimeZone(date, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - date.getTime();
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-23T12:00" (PKT wall clock) -> Date for 07:00Z. Naive strings only; ISO strings with Z/offset pass through unchanged. */
export function parsePickupLocalInput(value: string): Date {
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(value.trim())) return new Date(value);
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return new Date(value);
  const [, y, mo, d, h, mi, s] = m;
  const asUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  // PKT is UTC+5 all year (no DST), but compute it from the zone so the
  // helper stays correct if the zone ever changes.
  const offset = timeZoneOffsetMs(new Date(asUtc), PICKUP_TIME_ZONE);
  return new Date(asUtc - offset);
}

/** Any stored instant, or a naive datetime-local string, -> Date. Use on the API boundary. */
export function parsePickupInstant(value: string | Date): Date {
  if (value instanceof Date) return value;
  return parsePickupLocalInput(value);
}

/** Stored instant -> "2026-12-23T12:00" in PKT, for datetime-local inputs. */
export function toPickupLocalInput(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsInTimeZone(date, PICKUP_TIME_ZONE);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Stored instant -> "12:00 PM" in PKT. */
export function formatPickupTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: PICKUP_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatPickupRange(from: string | Date, to: string | Date): string {
  // Same PKT calendar day: times only ("12:00 PM–2:00 PM").
  // A window spanning days must show the end date, or a Dec 30 9:06 PM –
  // Jan 2 9:06 PM window reads as "Today 9:06 PM–9:06 PM" and hides
  // that the dish is available for three more days.
  const fromDate = from instanceof Date ? from : new Date(from);
  const toDate = to instanceof Date ? to : new Date(to);
  if (!Number.isNaN(fromDate.getTime()) && !Number.isNaN(toDate.getTime())) {
    const fp = partsInTimeZone(fromDate, PICKUP_TIME_ZONE);
    const tp = partsInTimeZone(toDate, PICKUP_TIME_ZONE);
    if (fp.year !== tp.year || fp.month !== tp.month || fp.day !== tp.day) {
      const endDay = new Intl.DateTimeFormat("en-US", {
        timeZone: PICKUP_TIME_ZONE,
        month: "short",
        day: "numeric",
      }).format(toDate);
      return `${formatPickupTime(from)} \u2013 ${endDay}, ${formatPickupTime(to)}`;
    }
  }
  return `${formatPickupTime(from)}\u2013${formatPickupTime(to)}`;
}

/** "Today" / "Tomorrow" / "Wed, Dec 24", evaluated in PKT. */
export function formatPickupDayLabel(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsInTimeZone(date, PICKUP_TIME_ZONE);
  const now = partsInTimeZone(new Date(), PICKUP_TIME_ZONE);
  const dayMs = Date.UTC(p.year, p.month - 1, p.day) - Date.UTC(now.year, now.month - 1, now.day);
  if (dayMs === 0) return "Today";
  if (dayMs === 86400000) return "Tomorrow";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: PICKUP_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}
