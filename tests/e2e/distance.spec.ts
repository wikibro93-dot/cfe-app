import { test, expect } from "@playwright/test";
import {
  authedContext,
  createDishAs,
  expectDistanceUnavailable,
  expectDistanceWithin,
  expectToast,
  haversineKm,
} from "./helpers";

/**
 * Distance truthfulness — the app's displayed "X km away" is checked
 * against an INDEPENDENT haversine computed here from the seeded dish pin
 * and the emulated viewer location. The test never imports the app's own
 * distance code; the app's real computation runs end to end.
 *
 * How the viewer location is sourced (read from lib/geo.ts + the feed):
 * device geolocation first — but only after the viewer taps "Enable
 * location" on the feed, never on page load — then the viewer's saved
 * profile coordinates, then nothing. There is no city fallback: with no
 * viewer location at all, no distance is shown ("Distance unavailable")
 * and the radius filter does not run, so the dish stays visible at the
 * default radius.
 */

test("~1 km apart: feed and detail show the real distance from the enabled viewer location", async ({
  browser,
}) => {
  const dishPin = { lat: 31.512, lng: 74.343 };
  const viewer = { lat: 31.521, lng: 74.343 }; // ~1.0 km north of the pin
  const dish = await createDishAs("cook", {
    title: `E2E Distance 1km ${Date.now()}`,
    latitude: dishPin.lat,
    longitude: dishPin.lng,
  });
  const expected = haversineKm(viewer, dishPin);
  expect(expected).toBeGreaterThan(0.9);
  expect(expected).toBeLessThan(1.1);

  // Carol has no saved coordinates or city, so the only location source
  // after enabling is the emulated device position.
  const context = await authedContext(browser, "noDish", {
    geolocation: { latitude: viewer.lat, longitude: viewer.lng },
  });
  const page = await context.newPage();
  await page.goto("/feed");
  const card = page.locator('a[href^="/dish/"]', { hasText: dish.title }).first();
  await expect(card).toBeVisible();

  // Before enabling location, no distance is shown at all — the app must
  // not measure from a guessed place.
  await expectDistanceUnavailable(card);

  // Enable the emulated device location; the distance must become the real one.
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await expectToast(page, "Location updated!");
  await expectDistanceWithin(card, expected);

  // Same on the dish detail page (no geo filter there).
  await page.goto(`/dish/${dish.id}`);
  await expectDistanceWithin(page, expected);
  await context.close();
});

test("~8 km apart: feed (radius widened) and detail show the real distance", async ({
  browser,
}) => {
  const dishPin = { lat: 31.5204, lng: 74.3587 };
  const viewer = { lat: 31.45, lng: 74.3587 }; // ~7.8 km south of the pin
  const dish = await createDishAs("cook", {
    title: `E2E Distance 8km ${Date.now()}`,
    latitude: dishPin.lat,
    longitude: dishPin.lng,
  });
  const expected = haversineKm(viewer, dishPin);
  expect(expected).toBeGreaterThan(7);
  expect(expected).toBeLessThan(9);

  const context = await authedContext(browser, "noDish", {
    geolocation: { latitude: viewer.lat, longitude: viewer.lng },
  });
  const page = await context.newPage();
  await page.goto("/feed");
  const card = page.locator('a[href^="/dish/"]', { hasText: dish.title }).first();
  await expect(card).toBeVisible();

  // Before enabling location, no distance is shown — not even "0 m".
  await expectDistanceUnavailable(card);

  // Enable the emulated device location. The dish is 7.8 km away — outside
  // the default 5 km feed radius — so widen the radius to 10 km first.
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await expectToast(page, "Location updated!");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.locator('input[type="range"]').fill("10");
  await expect(page.locator('input[type="range"]')).toHaveValue("10");
  await expectDistanceWithin(card, expected);

  // Detail page: no radius filter, same real distance.
  await page.goto(`/dish/${dish.id}`);
  await expectDistanceWithin(page, expected);
  await context.close();
});

test("no viewer location: no distance is shown and the dish is NOT radius-filtered out", async ({
  browser,
}) => {
  const dishPin = { lat: 31.45, lng: 74.3 };
  const dish = await createDishAs("cook", {
    title: `E2E Distance NoLocation ${Date.now()}`,
    latitude: dishPin.lat,
    longitude: dishPin.lng,
  });

  // Fresh context, no geolocation at all, user with no saved area.
  const context = await authedContext(browser, "noDish");
  const page = await context.newPage();
  await page.goto("/feed");
  // The "Enable location" banner is still showing: no viewer location
  // was used.
  await expect(page.getByText("Enable location").first()).toBeVisible();
  // With no viewer location the radius filter does not run, so the dish
  // is visible at the default 5 km radius even though it is far from any
  // city centre — and the radius slider says so.
  const card = page.locator('a[href^="/dish/"]', { hasText: dish.title }).first();
  await expect(card).toBeVisible();
  await expectDistanceUnavailable(card);
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(
    page.getByText("Enable location to filter by distance."),
  ).toBeVisible();
  await expect(page.locator('input[type="range"]')).toBeDisabled();

  await page.goto(`/dish/${dish.id}`);
  await expect(page.getByRole("heading", { name: dish.title })).toBeVisible();
  await expectDistanceUnavailable(page);
  await context.close();
});
