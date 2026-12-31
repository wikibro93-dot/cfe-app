import {
  expect,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";

/** Liberty Chowk, Gulberg III, Lahore — the pin the geolocation tests use. */
export const LIBERTY_CHOWK = { lat: 31.51, lng: 74.34 };
/** Gulberg III pin used by the post/distance tests. */
export const GULBERG_PIN = { lat: 31.512, lng: 74.343 };
/**
 * A viewer point used by the distance tests as the emulated device
 * location — an explicit point, never a hard-coded city fallback. When
 * the viewer has no device location and no saved area, the app shows no
 * distance at all ("Distance unavailable") and does not radius-filter.
 */

export type UserKey = "cook" | "buyer" | "noDish";

export interface E2EUser {
  id: string;
  name: string;
  email: string | null;
  credits: number;
  token: string;
}

export interface E2EState {
  users: Record<UserKey, E2EUser>;
}

export interface DishApi {
  id: string;
  title: string;
  status: string;
  priceCredits: number;
  latitude: number;
  longitude: number;
  city: string;
  country: string;
  image: string | null;
  images: string[];
  cookId: string;
  isSwappable: boolean;
  isFree: boolean;
  pickupFrom: string;
  pickupTo: string;
}

export interface SwapApi {
  id: string;
  dishId: string;
  offeredDishId: string | null;
  buyerId: string;
  cookId: string;
  type: string;
  status: string;
  creditAmount: number;
}

export interface CreditTxApi {
  amount: number;
  type: string;
  description: string;
}

/**
 * Cloudinary-shaped placeholder image URL. It passes the API's
 * "must be a Cloudinary URL" check, but the image itself does not exist —
 * use it only where the test asserts on attributes, never on loading.
 * Tests that assert a photo actually renders upload a real image instead
 * (see uploadTestImage).
 */
const SEED_IMAGE_PLACEHOLDER_URL =
  "https://res.cloudinary.com/dudupfhia/image/upload/e2e/seed-dish.jpg";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

export function loadState(): E2EState {
  const path = join(__dirname, ".e2e-state.json");
  if (!existsSync(path)) {
    throw new Error("E2E state file not found — global setup did not run.");
  }
  return JSON.parse(readFileSync(path, "utf8")) as E2EState;
}

/**
 * A browser context signed in as the given seeded user by setting the
 * httpOnly `cfe_token` cookie directly — no Google sign-in, ever.
 * Pass `geolocation` to emulate a device position (with the permission
 * granted); omit it and geolocation is denied, which is the denied path.
 */
export async function authedContext(
  browser: Browser,
  userKey: UserKey,
  options: { geolocation?: { latitude: number; longitude: number } } = {},
): Promise<BrowserContext> {
  const { users } = loadState();
  const user = users[userKey];
  const context = await browser.newContext({
    baseURL: BASE_URL,
    ...(options.geolocation
      ? { geolocation: options.geolocation, permissions: ["geolocation"] }
      : {}),
  });
  await context.addCookies([
    {
      name: "cfe_token",
      value: user.token,
      // Playwright rejects a cookie that carries both `url` and `path`
      // ("Cookie should have either url or path") — the `domain` form is
      // the unambiguous one. BASE_URL is always http://localhost:3000
      // in tests, so the hostname is "localhost".
      domain: new URL(BASE_URL).hostname,
      path: "/",
      httpOnly: true,
    },
  ]);
  return context;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

/** Minimal API client using the same Bearer token the app accepts. */
export async function api<T>(
  userKey: UserKey | null,
  path: string,
  init?: RequestInit,
): Promise<{ status: number; body: T }> {
  const { users } = loadState();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (userKey) headers.Authorization = `Bearer ${users[userKey].token}`;
  // The app's write rate limit is 30/min per IP — and in CI the limiter
  // is the in-memory fallback, a FIXED 60s window (lib/ratelimit.ts):
  // the 31st write inside a window gets 429 with retryAfter = seconds
  // until the window resets. The multi-scenario suite does ~45 writes
  // in ~90s, so a burst can cross the window edge — the pickup test died
  // exactly this way. A 429 is safe to retry: rateLimit is the FIRST call
  // in every write handler, so a rejected request changed nothing
  // server-side (no double-create, no double credit move). Honor the
  // server's retryAfter (Retry-After header, else the body's retryAfter)
  // so the retry lands in a fresh window — a fixed short sleep does not:
  // the old 6s sleep retried inside the same window and 429'd again.
  // The sleep is capped at 50s so one retry still fits inside
  // Playwright's 60s test timeout; attempts are bounded (3), and CI's
  // own test retry is the backstop after that. No E2E test asserts a
  // 429 response, so retrying here hides no intended assertion (the
  // limiter itself is covered by Jest tests in __tests__/).
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...((init?.headers as Record<string, string> | undefined) ?? {}),
      },
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    if (res.status !== 429 || attempt === maxAttempts) {
      return { status: res.status, body: body as T };
    }
    const headerAfter = Number(res.headers.get("Retry-After"));
    const bodyAfter =
      typeof body === "object" && body !== null
        ? (body as { retryAfter?: unknown }).retryAfter
        : undefined;
    const retryAfter =
      Number.isFinite(headerAfter) && headerAfter > 0
        ? headerAfter
        : typeof bodyAfter === "number" && bodyAfter > 0
          ? bodyAfter
          : 5;
    // +1s past the reset so the retry lands in the fresh window, plus
    // up to 2s of jitter so a burst of retries does not re-align.
    await sleep(Math.min(retryAfter + 1, 50) * 1000 + Math.floor(Math.random() * 2000));
  }
  // Unreachable — the loop always returns on the last attempt.
  throw new Error("api() retry loop ended without a response");
}

/**
 * The place Nominatim reports for a pin, fetched independently by the
 * test — the same endpoint and the same address-field fallback chain the
 * app's own reverseGeocode() uses (lib/geo.ts). The /post form has no
 * City/Country inputs to read the place from, so the post tests check the
 * stored dish against this instead of a hardcoded place name (Nominatim
 * calls this spot "لاہور کینٹ", not "Lahore"). Callers must assert the
 * returned city is not "Unknown" first, so a Nominatim outage fails the
 * test loudly instead of passing vacuously.
 */
export async function expectedPlaceForPin(
  latitude: number,
  longitude: number,
): Promise<{ city: string; country: string }> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?lat=${latitude}&lon=${longitude}&format=json&addressdetails=1`,
    {
      headers: { "User-Agent": "CommunityFoodExchange/1.0" },
      signal: AbortSignal.timeout(15_000),
    },
  );
  const data = (await res.json()) as {
    address?: Record<string, string | undefined>;
  };
  const a = data.address ?? {};
  return {
    city:
      a.city ||
      a.municipality ||
      a.town ||
      a.village ||
      a.city_district ||
      a.suburb ||
      a.county ||
      a.state_district ||
      a.state ||
      "Unknown",
    country: a.country || "Unknown",
  };
}

/** Pickup window starting `hoursFromNow` hours out, lasting `durationHours`. */
export function futureWindow(
  hoursFromNow = 26,
  durationHours = 2,
): { from: Date; to: Date } {
  const from = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const to = new Date(from.getTime() + durationHours * 60 * 60 * 1000);
  return { from, to };
}

/** A pickup window that already ended (for the past-window rejection). */
export function pastWindow(): { from: Date; to: Date } {
  const to = new Date(Date.now() - 60 * 60 * 1000);
  const from = new Date(to.getTime() - 2 * 60 * 60 * 1000);
  return { from, to };
}

/** Format a Date for a datetime-local input (local time, no seconds). */
export function toDatetimeLocal(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/**
 * The app's Input component renders its <label> as a sibling, not an
 * associated label, so getByLabel() cannot find it. Select the input inside
 * the same field wrapper instead.
 */
export function inputByLabel(page: Page, label: string): Locator {
  return page.locator(`div:has(> label:text-is("${label}")) input`).first();
}

/** Assert a react-hot-toast message is visible. */
export async function expectToast(
  page: Page,
  text: string,
  timeout = 10_000,
): Promise<void> {
  await expect(page.getByText(text, { exact: false }).first()).toBeVisible({
    timeout,
  });
}

/** A 1x1 transparent PNG, written to a temp file for photo-upload tests. */
export function tinyPngPath(): string {
  const path = join(tmpdir(), `cfe-e2e-photo-${process.pid}.png`);
  writeFileSync(path, Buffer.from(TINY_PNG_BASE64, "base64"));
  return path;
}

/**
 * Upload the tiny fixture through Cloudinary's unsigned preset — the same
 * endpoint the browser's uploadImage() uses — and return the real URL.
 * Only for tests that assert a photo actually renders (the feed card uses
 * next/image, which drops a broken URL from the DOM). Needs
 * NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME (the public cloud name, set in CI).
 */
export async function uploadTestImage(): Promise<string> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  if (!cloudName) {
    throw new Error(
      "NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME is not set — cannot upload test images.",
    );
  }
  // The upload itself is test setup, not the thing under test — and the
  // network path to Cloudinary resets intermittently, so retry a few
  // times instead of failing the whole test on one dropped connection.
  // The form is built fresh per attempt: a failed fetch may consume it.
  let res: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const form = new FormData();
    form.append(
      "file",
      new Blob([Buffer.from(TINY_PNG_BASE64, "base64")], {
        type: "image/png",
      }),
      "e2e-photo.png",
    );
    form.append("upload_preset", "cfe_dishes");
    form.append("folder", "cfe/dishes");
    try {
      res = await fetch(
        `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        {
          method: "POST",
          body: form,
          // No timeout, no retry: a hung socket would stall the whole
          // test until the test timeout. 45s per attempt — uploads
          // through the VM's proxy legitimately take 3-28s (measured
          // 29 Dec), so a 10s cap aborts real uploads, and a 30s cap
          // still loses the slowest ones.
          signal: AbortSignal.timeout(45_000),
        },
      );
      break;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  if (!res) {
    throw new Error(
      `Cloudinary test upload failed after 2 attempts: ${lastError}`,
    );
  }
  if (!res.ok) {
    throw new Error(`Cloudinary test upload failed: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { secure_url?: string };
  if (
    !data.secure_url ||
    !data.secure_url.startsWith(`https://res.cloudinary.com/${cloudName}/`)
  ) {
    throw new Error("Cloudinary test upload returned no usable URL.");
  }
  return data.secure_url;
}

export interface DishInput {
  title?: string;
  priceCredits?: number;
  latitude?: number;
  longitude?: number;
  image?: string | null;
  images?: string[];
  isSwappable?: boolean;
  isFree?: boolean;
}

/** Create a dish through the API as the given user (bypasses the UI). */
export async function createDishAs(
  userKey: UserKey,
  input: DishInput = {},
): Promise<DishApi> {
  const { from, to } = futureWindow(26, 2);
  const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const title = input.title ?? `E2E Dish ${unique}`;
  const image =
    input.image !== undefined ? input.image : SEED_IMAGE_PLACEHOLDER_URL;
  const images = input.images ?? (image ? [image] : []);
  const { status, body } = await api<DishApi>(userKey, "/api/dishes", {
    method: "POST",
    body: JSON.stringify({
      title,
      description: "Seeded by the Playwright E2E suite.",
      category: "MAIN_COURSE",
      servings: 2,
      quantity: "2",
      priceCredits: input.priceCredits ?? 5,
      pickupFrom: from.toISOString(),
      pickupTo: to.toISOString(),
      latitude: input.latitude ?? GULBERG_PIN.lat,
      longitude: input.longitude ?? GULBERG_PIN.lng,
      address: "House 12, Street 1, Gulberg III, Lahore",
      city: "Lahore",
      country: "Pakistan",
      image,
      images,
      isSwappable: input.isSwappable ?? true,
      isFree: input.isFree ?? false,
      ingredients: [],
      tags: [],
    }),
  });
  if (status !== 201) {
    throw new Error(
      `createDishAs failed (HTTP ${status}): ${JSON.stringify(body).slice(0, 300)}`,
    );
  }
  return body;
}

export async function getMyCredits(userKey: UserKey): Promise<number> {
  const { status, body } = await api<{ credits: number }>(
    userKey,
    "/api/auth/me",
  );
  if (status !== 200) throw new Error(`GET /api/auth/me failed: ${status}`);
  return body.credits;
}

export async function getCreditTransactions(
  userKey: UserKey,
): Promise<CreditTxApi[]> {
  const { status, body } = await api<{
    balance: number;
    transactions: CreditTxApi[];
  }>(userKey, "/api/credits");
  if (status !== 200) throw new Error(`GET /api/credits failed: ${status}`);
  return body.transactions;
}

export async function myDishCount(userKey: UserKey): Promise<number> {
  const { status, body } = await api<{ dishes: DishApi[] }>(
    userKey,
    "/api/dishes?cookId=me",
  );
  if (status !== 200) {
    throw new Error(`GET /api/dishes?cookId=me failed: ${status}`);
  }
  return body.dishes.length;
}

// ---------------------------------------------------------------------------
// Distance helpers — the expected value is computed here, independently of
// the app's lib/geo.ts. The test never imports the app's implementation:
// the point is to check the app's number against an independent one.
// ---------------------------------------------------------------------------

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Parse "1.8 km away" -> 1.8, "850 m away" -> 0.85. */
export function parseDisplayedDistance(text: string): number {
  const km = text.match(/([\d.]+)\s*km away/);
  if (km) return parseFloat(km[1]);
  const m = text.match(/(\d+)\s*m away/);
  if (m) return parseInt(m[1], 10) / 1000;
  throw new Error(`Could not parse a distance from ${JSON.stringify(text)}`);
}

/**
 * Assert the distance text inside `scope` matches the independently
 * computed expected distance within 0.1 km. Polls until it matches — the
 * feed refetches after the viewer location changes, so the text can lag.
 * The app shows one decimal place, so a correct value can differ from the
 * true haversine by at most 0.05 km through rounding; 0.1 km is the bar
 * the test enforces.
 */
export async function expectDistanceWithin(
  scope: Page | Locator,
  expectedKm: number,
  timeout = 15_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const text = await scope
          .getByText(/km away|m away/)
          .first()
          .textContent()
          .catch(() => null);
        if (text === null) return Number.NaN;
        return Math.abs(parseDisplayedDistance(text) - expectedKm);
      },
      { timeout },
    )
    .toBeLessThanOrEqual(0.1);
}

/**
 * Assert the scope shows NO distance ("Distance unavailable") — the
 * viewer has no device location and no saved area, so the app must not
 * measure from a guessed place. Polls: the feed refetches after the
 * viewer location changes, so the text can lag.
 */
export async function expectDistanceUnavailable(
  scope: Page | Locator,
  timeout = 15_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const unavailable = await scope
          .getByText("Distance unavailable")
          .first()
          .count();
        if (unavailable > 0) return 0;
        const any = await scope
          .getByText(/km away|m away/)
          .first()
          .count();
        return any > 0 ? 1 : -1;
      },
      { timeout },
    )
    .toBe(0);
}
