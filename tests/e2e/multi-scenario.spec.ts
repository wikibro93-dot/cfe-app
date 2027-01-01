import { test, expect, type Browser } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import {
  api,
  authedContext,
  createDishAs as createDish,
  expectToast,
  haversineKm,
  loadState,
  type DishApi,
  type SwapApi,
} from "./helpers";

/**
 * Multi-scenario launch test — the real flows that caught live gaps on
 * 30 Dec 2026 (phone screenshots + the live swap-record check), each
 * asserting the CORRECT behavior.
 *
 * EXPECTED RESULTS ON CURRENT MAIN (1332392, before the fix round):
 *   PASS (regression tests — the guard already exists):
 *     - direct swap with no dish is refused at request (API)
 *     - legacy no-offer direct swap is refused at confirm
 *     - pickup moves the offered dish exactly once
 *     - share button hidden while pending, shown once confirmed
 *   FAIL (the gaps found on 30 Dec — these need the fix round):
 *     - long-distance swap refused (25 km gate) — API + UI
 *     - navigate ETA is driving, not walking (521 km must not read ~2087 min)
 *     - a real road route is fetched (OSRM), not a straight dashed line
 *     - multi-day pickup window shows the end date
 *     - track page shows a real apostrophe, never "&apos;"
 *     - swap API never exposes either party's phone number
 *   FAIL (needs the FOLLOW-UP direct-swap round, not the fix round):
 *     - direct swap whose offered dish expired before confirm is refused
 *
 * Merge order: the fix PR first, then this test PR. The stale-offer test
 * stays red until the follow-up direct-swap round lands (show the offered
 * dish in the swap UI + re-validate it at confirm); do not weaken it.
 *
 * Conventions (see tests/e2e/README.md): no Google, no production data,
 * no mocks of app logic. Distances are checked against an independent
 * haversine computed here. The one exception is the legacy no-offer swap
 * seed: a DIRECT swap with no offered dish cannot be created through the
 * API any more (the request guard refuses it), so the pre-fix row is
 * seeded straight into the throwaway test database with Prisma — the
 * confirm itself still goes through the real API.
 */

/** Punial, Gilgit-Baltistan — the user's real location on 30 Dec 2026. */
const PUNIAL = { lat: 36.18, lng: 73.77 };
/** Gulberg III, Lahore — where the test dishes sit. */
const LAHORE_PIN = { lat: 31.512, lng: 74.343 };

const COOK_PHONE = "+923001111111";
const BUYER_PHONE = "+923002222222";

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

// The API rate limit is 30 writes/minute per IP (see playwright.config.ts
// and tests/e2e/README.md) — and in CI the limiter is the in-memory
// fallback, a FIXED 60s window (lib/ratelimit.ts). This file does ~45
// writes in ~90s, including the navigate page's location broadcast (POST
// /api/swaps/[id]/location every 4s while it is open), so a burst can
// cross the window edge. Two layers keep it green: a short sleep after
// every test spreads the writes, and api() itself retries a 429 honoring
// the server's retryAfter (tests/e2e/helpers.ts) — that retry is what
// saves a test whose setup write lands past the 30th in a window. The
// old local createDish wrapper slept a fixed 6s and retried once, which
// landed inside the same window and 429'd again; it is gone, do not
// bring back a fixed-sleep retry.
test.afterEach(async () => {
  await sleep(4000);
});

/** Retry once after a 429, honoring the server's retryAfter. */
async function with429Retry<T>(fn: () => Promise<{
  status: number;
  body: T;
}>): Promise<{ status: number; body: T }> {
  const first = await fn();
  if (first.status !== 429) return first;
  const retryAfter =
    (first.body as { retryAfter?: number } | null)?.retryAfter ?? 5;
  await sleep((retryAfter + 1) * 1000);
  return fn();
}

async function requestSwapAs(
  userKey: "cook" | "buyer" | "noDish",
  body: Record<string, unknown>,
): Promise<{ status: number; body: { message?: string; [k: string]: unknown } }> {
  return with429Retry(() =>
    api(userKey, "/api/swaps", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
}

async function patchSwapAs(
  userKey: "cook" | "buyer" | "noDish",
  swapId: string,
  action: string,
): Promise<{ status: number; body: { message?: string; [k: string]: unknown } }> {
  return with429Retry(() =>
    api(userKey, `/api/swaps/${swapId}`, {
      method: "PATCH",
      body: JSON.stringify({ action }),
    }),
  );
}

async function getSwapAs(
  userKey: "cook" | "buyer" | "noDish",
  swapId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  return api(userKey, `/api/swaps/${swapId}`);
}

/** Create a dish with an explicit pickup window (createDishAs is 26h + 2h). */
async function createDishWithWindow(
  userKey: "cook" | "buyer" | "noDish",
  from: Date,
  to: Date,
  input: { title?: string; latitude?: number; longitude?: number } = {},
): Promise<DishApi> {
  const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const { status, body } = await with429Retry(() =>
    api<DishApi>(userKey, "/api/dishes", {
      method: "POST",
      body: JSON.stringify({
      title: input.title ?? `E2E Dish ${unique}`,
      description: "Seeded by the multi-scenario E2E suite.",
      category: "MAIN_COURSE",
      servings: 2,
      quantity: "2",
      pickupFrom: from.toISOString(),
      pickupTo: to.toISOString(),
      latitude: input.latitude ?? LAHORE_PIN.lat,
      longitude: input.longitude ?? LAHORE_PIN.lng,
      address: "House 12, Street 1, Gulberg III, Lahore",
      city: "Lahore",
      country: "Pakistan",
      image:
        "https://res.cloudinary.com/dudupfhia/image/upload/e2e/seed-dish.jpg",
      images: [
        "https://res.cloudinary.com/dudupfhia/image/upload/e2e/seed-dish.jpg",
      ],
      isSwappable: true,
      isFree: false,
      ingredients: [],
      tags: [],
    }),
    }),
  );
  if (status !== 201) {
    throw new Error(
      `createDishWithWindow failed (HTTP ${status}): ${JSON.stringify(body).slice(0, 300)}`,
    );
  }
  return body;
}

/**
 * Request a DIRECT swap from NEAR the dish (inside the 25 km gate) and
 * have the cook confirm it — the shared setup for the navigate/track
 * scenarios. The buyer "travels" afterwards by opening the page with an
 * emulated far-away position; the request itself must pass the gate, so
 * it is made from near the pin.
 */
async function confirmedDirectSwapNearDish(
  browser: Browser,
  title: string,
): Promise<SwapApi> {
  const dish = await createDish("cook", { title });
  const offered = await createDish("buyer", {
    title: `E2E Offer ${Date.now()}`,
  });
  const req = await requestSwapAs("buyer", {
    dishId: dish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    message: "multi-scenario setup",
    requesterLat: LAHORE_PIN.lat,
    requesterLng: LAHORE_PIN.lng,
  });
  if (req.status !== 201) {
    throw new Error(
      `setup swap request failed (HTTP ${req.status}): ${JSON.stringify(req.body).slice(0, 300)}`,
    );
  }
  const { body } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swap = body.swaps.find((s) => s.dishId === dish.id);
  if (!swap) throw new Error("setup swap not found after request");
  const confirmed = await patchSwapAs("cook", swap.id, "confirm");
  if (confirmed.status !== 200) {
    throw new Error(
      `setup swap confirm failed (HTTP ${confirmed.status}): ${JSON.stringify(confirmed.body).slice(0, 300)}`,
    );
  }
  return swap;
}

// Sanity: the fixture really is a long-distance pair (~521 km), or the
// distance tests below would pass vacuously.
test("fixture check: Punial to the Lahore dish is 500+ km apart", async () => {
  const km = haversineKm(PUNIAL, LAHORE_PIN);
  expect(km).toBeGreaterThan(500);
  expect(km).toBeLessThan(550);
});

test("long-distance swap is refused: a buyer 500+ km away cannot request the dish (API)", async () => {
  const dish = await createDish("cook", {
    title: `E2E Far Dish ${Date.now()}`,
    latitude: LAHORE_PIN.lat,
    longitude: LAHORE_PIN.lng,
  });
  const offered = await createDish("buyer", {
    title: `E2E Far Offer ${Date.now()}`,
  });

  // The request carries the buyer's real point — Punial, ~521 km away.
  const far = await requestSwapAs("buyer", {
    dishId: dish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    message: "too far",
    requesterLat: PUNIAL.lat,
    requesterLng: PUNIAL.lng,
  });
  expect(far.status).toBe(400);
  expect(JSON.stringify(far.body)).toContain("within 25 km");

  // No swap was created.
  const { body } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  expect(body.swaps.filter((s) => s.dishId === dish.id)).toHaveLength(0);

  // Control: the same dish requested from next door goes through — the
  // gate is about distance, not a blanket refusal.
  const nearDish = await createDish("cook", {
    title: `E2E Near Dish ${Date.now()}`,
    latitude: LAHORE_PIN.lat,
    longitude: LAHORE_PIN.lng,
  });
  const near = await requestSwapAs("buyer", {
    dishId: nearDish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    message: "nearby",
    requesterLat: LAHORE_PIN.lat,
    requesterLng: LAHORE_PIN.lng,
  });
  expect(near.status).toBe(201);
});

test("long-distance swap is refused in the UI: the dish page stops the request up front", async ({
  browser,
}) => {
  const dish = await createDish("cook", {
    title: `E2E Far Dish UI ${Date.now()}`,
    latitude: LAHORE_PIN.lat,
    longitude: LAHORE_PIN.lng,
  });
  const offered = await createDish("buyer", {
    title: `E2E Far Offer UI ${Date.now()}`,
  });

  // The buyer enables the emulated device position (Punial) on the feed,
  // exactly as the distance tests do — the dish page then knows the
  // viewer is ~521 km from this dish.
  const context = await authedContext(browser, "buyer", {
    geolocation: { latitude: PUNIAL.lat, longitude: PUNIAL.lng },
  });
  const page = await context.newPage();
  await page.goto("/feed");
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await expectToast(page, "Location updated!");
  await page.goto(`/dish/${dish.id}`);
  await page.getByRole("button", { name: "🔄 Request Swap" }).click();
  await expect(
    page.getByRole("heading", { name: "Request Swap" }),
  ).toBeVisible();
  // See swap-flow.spec.ts: getByLabel cannot match this select (the
  // app's <label> is an unassociated sibling). Same proven pattern as
  // direct-swap.spec.ts: the modal has exactly one select.
  await expect(
    page.getByText("Your dish to offer in return"),
  ).toBeVisible();
  await page.locator("select").selectOption(offered.id);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expectToast(page, "within 25 km");

  // Still on the dish page — no swap was requested, no redirect to /swaps.
  await expect(page).toHaveURL(new RegExp(`/dish/${dish.id}`));
  const { body } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  expect(body.swaps.filter((s) => s.dishId === dish.id)).toHaveLength(0);
  await context.close();
});

test("direct swap with no dish offered is refused at request (API)", async () => {
  const target = await createDish("cook", {
    title: `E2E Direct Target ${Date.now()}`,
    isSwappable: true,
  });

  // No offeredDishId at all.
  const noOffer = await requestSwapAs("buyer", {
    dishId: target.id,
    type: "DIRECT",
    message: "no offer",
  });
  expect(noOffer.status).toBe(400);
  expect(JSON.stringify(noOffer.body)).toContain(
    "Choose one of your dishes to offer in return",
  );

  // Someone else's dish as the offer.
  const othersDish = await createDish("cook", {
    title: `E2E Not Mine ${Date.now()}`,
    isSwappable: true,
  });
  const notMine = await requestSwapAs("buyer", {
    dishId: target.id,
    type: "DIRECT",
    offeredDishId: othersDish.id,
  });
  expect(notMine.status).toBe(400);
  expect(JSON.stringify(notMine.body)).toContain("your own dishes");

  // The requester's own dish, but not marked swappable. It must be
  // FREE: since the credit-removal model change a dish that is neither
  // free nor swappable cannot be created at all (POST /api/dishes
  // refuses it with "Offer the dish for free or allow swaps"), so the
  // non-swappable offer is only expressible as a free dish — and the
  // offer validation still refuses it below, because it checks
  // isSwappable, not isFree.
  const notSwappable = await createDish("buyer", {
    title: `E2E Not Swappable ${Date.now()}`,
    isSwappable: false,
    isFree: true,
  });
  const notSwappableOffer = await requestSwapAs("buyer", {
    dishId: target.id,
    type: "DIRECT",
    offeredDishId: notSwappable.id,
  });
  expect(notSwappableOffer.status).toBe(400);
  expect(JSON.stringify(notSwappableOffer.body)).toContain(
    "not available for direct swap",
  );

  const { body } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  expect(body.swaps.filter((s) => s.dishId === target.id)).toHaveLength(0);
});

test("legacy direct swap with no dish offered is refused at confirm (P2 regression)", async () => {
  // A DIRECT swap with no offered dish cannot be created through the API
  // any more, so the pre-fix row is seeded straight into the throwaway
  // test database — the confirm itself goes through the real API.
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set — cannot seed a legacy swap row.");
  }
  const target = await createDish("cook", {
    title: `E2E Legacy Direct Target ${Date.now()}`,
    isSwappable: true,
  });
  const { users } = loadState();
  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  let swapId: string;
  try {
    const swap = await prisma.swap.create({
      data: {
        type: "DIRECT",
        status: "PENDING",
        creditAmount: 0,
        dishId: target.id,
        offeredDishId: null,
        buyerId: users.buyer.id,
        cookId: users.cook.id,
      },
    });
    swapId = swap.id;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }

  const confirmed = await patchSwapAs("cook", swapId, "confirm");
  expect(confirmed.status).toBe(400);
  expect(JSON.stringify(confirmed.body)).toContain("cannot be confirmed");

  const { body } = await getSwapAs("cook", swapId);
  expect(body.status).toBe("PENDING");
});

test("direct swap whose offered dish expired before confirm is refused at confirm (stale-offer gap)", async () => {
  // Live case, 30 Dec 2026: the Gallery direct swap carried offered dish
  // "Pulao", which was EXPIRED by the time the cook confirmed — the
  // confirm check only tested that an offeredDishId existed, never
  // re-validated the dish.
  const target = await createDish("cook", {
    title: `E2E Stale Offer Target ${Date.now()}`,
    isSwappable: true,
  });
  const offered = await createDish("buyer", {
    title: `E2E Stale Offer ${Date.now()}`,
    isSwappable: true,
  });
  const req = await requestSwapAs("buyer", {
    dishId: target.id,
    type: "DIRECT",
    offeredDishId: offered.id,
  });
  expect(req.status).toBe(201);
  const { body: swapsBody } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swap = swapsBody.swaps.find((s) => s.dishId === target.id);
  expect(swap).toBeDefined();
  expect(swap!.offeredDishId).toBe(offered.id);

  // The offered dish expires before the cook confirms (the buyer is its
  // cook, so the buyer can set the status through the dish API — the dish
  // route updates with PUT, not PATCH).
  const expired = await api("buyer", `/api/dishes/${offered.id}`, {
    method: "PUT",
    body: JSON.stringify({ status: "EXPIRED" }),
  });
  expect(expired.status).toBe(200);

  const confirmed = await patchSwapAs("cook", swap!.id, "confirm");
  expect(confirmed.status).toBe(400);
  expect(JSON.stringify(confirmed.body)).toMatch(/no longer available|expired/i);

  const { body } = await getSwapAs("cook", swap!.id);
  expect(body.status).toBe("PENDING");
});

test("navigate ETA is driving, not walking: 521 km must not read ~2087 min", async ({
  browser,
}) => {
  const swap = await confirmedDirectSwapNearDish(
    browser,
    `E2E Navigate ETA ${Date.now()}`,
  );

  // The buyer opens the navigate page from Punial — ~521 km from the
  // Lahore dish — standing still (GPS speed 0, as a real phone does).
  const context = await authedContext(browser, "buyer", {
    geolocation: { latitude: PUNIAL.lat, longitude: PUNIAL.lng },
  });
  const page = await context.newPage();
  await page.goto(`/swaps/${swap.id}/navigate`);

  // The ETA value sits next to its "ETA" label in the bottom panel.
  const etaValue = page.locator("div:has(> div:text-is('ETA')) > div").first();
  await expect(etaValue).toBeVisible({ timeout: 20_000 });
  const etaText = (await etaValue.textContent()) ?? "";
  const minutes = parseInt(etaText.replace(/[^0-9]/g, ""), 10);
  expect(etaText).toMatch(/min/);
  // Driving, never walking: 521 km at a 50 km/h driving estimate is
  // ~626 min, and the OSRM road duration is in the same band. The old
  // 15 km/h walking fallback read 2087 min.
  expect(minutes).toBeGreaterThan(60);
  expect(minutes).toBeLessThan(1000);

  // The Navigate button opens Google Maps in driving mode, not walking.
  const navigateButton = page.getByRole("button", { name: "Navigate" });
  await expect(navigateButton).toBeEnabled();
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: 15_000 }),
    navigateButton.click(),
  ]);
  expect(popup.url()).toContain("travelmode=driving");
  await popup.close();
  await context.close();
});

test("navigate route is a real road route: the app fetches it from OSRM", async ({
  browser,
}) => {
  const swap = await confirmedDirectSwapNearDish(
    browser,
    `E2E Navigate Route ${Date.now()}`,
  );
  const context = await authedContext(browser, "buyer", {
    geolocation: { latitude: PUNIAL.lat, longitude: PUNIAL.lng },
  });
  const page = await context.newPage();

  // The app must at least attempt the road route — the straight dashed
  // line is only the fallback when OSRM is unreachable. The request
  // itself is the assertion: it fires whether or not OSRM answers.
  const osrmRequest = page.waitForRequest(
    (req) => req.url().includes("router.project-osrm.org"),
    { timeout: 25_000 },
  );
  await page.goto(`/swaps/${swap.id}/navigate`);
  const req = await osrmRequest;
  expect(req.url()).toContain("/route/v1/driving/");
  await context.close();
});

test("pickup moves the offered dish exactly once: a second pickup attempt changes nothing", async () => {
  const title = `E2E Pickup Once ${Date.now()}`;
  const dish = await createDish("cook", { title });
  const offered = await createDish("buyer", {
    title: `E2E Pickup Offer ${Date.now()}`,
  });

  const req = await requestSwapAs("buyer", {
    dishId: dish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    requesterLat: LAHORE_PIN.lat,
    requesterLng: LAHORE_PIN.lng,
  });
  expect(req.status).toBe(201);
  const { body: swapsBody } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swap = swapsBody.swaps.find((s) => s.dishId === dish.id);
  expect(swap).toBeDefined();
  expect(await patchSwapAs("cook", swap!.id, "confirm")).toMatchObject({
    status: 200,
  });

  const firstPickup = await patchSwapAs("cook", swap!.id, "pickup");
  expect(firstPickup.status).toBe(200);
  const { body: offeredAfterFirst } = await api<{ status: string }>(
    "cook",
    `/api/dishes/${offered.id}`,
  );
  expect(offeredAfterFirst.status).toBe("PICKED_UP");

  // Second pickup attempt: refused, offered dish untouched.
  const secondPickup = await patchSwapAs("cook", swap!.id, "pickup");
  expect(secondPickup.status).toBe(400);
  const { body: offeredAfterSecond } = await api<{ status: string }>(
    "cook",
    `/api/dishes/${offered.id}`,
  );
  expect(offeredAfterSecond.status).toBe("PICKED_UP");
});

test("share-location button is hidden while the swap is pending, shown once confirmed (PR #46 gate)", async ({
  browser,
}) => {
  const dish = await createDish("cook", {
    title: `E2E Share Gate ${Date.now()}`,
  });
  const offered = await createDish("buyer", {
    title: `E2E Share Offer ${Date.now()}`,
  });
  const req = await requestSwapAs("buyer", {
    dishId: dish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    requesterLat: LAHORE_PIN.lat,
    requesterLng: LAHORE_PIN.lng,
  });
  expect(req.status).toBe(201);
  const { body: swapsBody } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swap = swapsBody.swaps.find((s) => s.dishId === dish.id);
  expect(swap).toBeDefined();

  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto(`/swaps/${swap!.id}`);
  await expect(page.getByText("Share location on WhatsApp")).toHaveCount(0);

  await patchSwapAs("cook", swap!.id, "confirm");
  await page.reload();
  await expect(page.getByText("Share location on WhatsApp")).toBeVisible();
  await context.close();
});

test("multi-day pickup window shows the end date on the feed card", async ({
  browser,
}) => {
  // Window starts ~26h out and runs 48h, so it always spans PKT
  // calendar days (the live case: Dec 30 9:06 PM – Jan 2 9:06 PM).
  const from = new Date(Date.now() + 26 * 60 * 60 * 1000);
  const to = new Date(from.getTime() + 48 * 60 * 60 * 1000);
  const dish = await createDishWithWindow("cook", from, to, {
    title: `E2E Multi Day ${Date.now()}`,
  });
  const endDay = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    month: "short",
    day: "numeric",
  }).format(to);

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/feed");
  const card = page
    .locator('a[href^="/dish/"]', { hasText: dish.title })
    .first();
  await expect(card).toBeVisible();
  await expect(card).toContainText(endDay);
  await context.close();
});

test("track page shows a real apostrophe, never the literal &apos; entity", async ({
  browser,
}) => {
  const swap = await confirmedDirectSwapNearDish(
    browser,
    `E2E Track Apostrophe ${Date.now()}`,
  );

  // The cook opens the track page; the buyer has not shared a location,
  // so the page waits for it — with a real apostrophe in the message.
  const context = await authedContext(browser, "cook", {
    geolocation: { latitude: LAHORE_PIN.lat, longitude: LAHORE_PIN.lng },
  });
  const page = await context.newPage();
  await page.goto(`/swaps/${swap.id}/track`);
  await expect(
    page.getByText("Waiting for buyer's location..."),
  ).toBeVisible({ timeout: 20_000 });
  const bodyText = (await page.locator("body").innerText()) ?? "";
  expect(bodyText).not.toContain("&apos;");
  await context.close();
});

test("swap API never exposes either party's phone number", async () => {
  const dish = await createDish("cook", {
    title: `E2E Phone Privacy ${Date.now()}`,
  });
  const offered = await createDish("buyer", {
    title: `E2E Phone Offer ${Date.now()}`,
  });
  const req = await requestSwapAs("buyer", {
    dishId: dish.id,
    type: "DIRECT",
    offeredDishId: offered.id,
    requesterLat: LAHORE_PIN.lat,
    requesterLng: LAHORE_PIN.lng,
  });
  expect(req.status).toBe(201);
  const { body: swapsBody } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swap = swapsBody.swaps.find((s) => s.dishId === dish.id);
  expect(swap).toBeDefined();

  for (const userKey of ["buyer", "cook"] as const) {
    const { status, body } = await getSwapAs(userKey, swap!.id);
    expect(status).toBe(200);
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(COOK_PHONE);
    expect(raw).not.toContain(BUYER_PHONE);
    const typed = body as { buyer?: { phone?: unknown }; cook?: { phone?: unknown } };
    expect(typed.buyer?.phone).toBeUndefined();
    expect(typed.cook?.phone).toBeUndefined();
  }
});
