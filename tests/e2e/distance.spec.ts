import { test, expect } from "@playwright/test";
import {
  authedContext,
  createDishAs,
  expectDistanceWithin,
  expectToast,
  haversineKm,
  LAHORE_FALLBACK,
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
 * profile coordinates, then their saved city centre, and finally Lahore
 * city centre (31.5204, 74.3587) as a last resort. It never returns null,
 * so a distance is always shown. The fallback test below asserts that
 * exact behaviour: with no viewer location at all, the distance shown is
 * the distance from Lahore city centre.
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

  // Before enabling location, the fallback (Lahore centre) distance is shown.
  await expectDistanceWithin(card, haversineKm(LAHORE_FALLBACK, dishPin));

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
  const dishPin = { lat: 31.5204, lng: 74.3587 }; // Lahore centre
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

  // The dish sits exactly on the fallback point, so the fallback distance is 0 m.
  await expectDistanceWithin(card, 0);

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

test("no viewer location: the distance falls back to Lahore city centre (and the page does not crash)", async ({
  browser,
}) => {
  const dishPin = { lat: 31.45, lng: 74.3 };
  const dish = await createDishAs("cook", {
    title: `E2E Distance Fallback ${Date.now()}`,
    latitude: dishPin.lat,
    longitude: dishPin.lng,
  });
  const expectedFallback = haversineKm(LAHORE_FALLBACK, dishPin);
  expect(expectedFallback).toBeGreaterThan(5);

  // Fresh context, no geolocation at all, user with no saved area.
  const context = await authedContext(browser, "noDish");
  const page = await context.newPage();
  await page.goto("/feed");
  // The "Enable location" banner is still showing: no viewer location
  // was used.
  await expect(page.getByText("Enable location").first()).toBeVisible();
  // The radius filter now applies around the fallback point too, so a
  // dish >5 km from Lahore centre is hidden at the default 5 km radius
  // — widen it to 10 km first. (This also proves the slider works with
  // no device location at all.)
  await page.getByRole("button", { name: "Filters" }).click();
  await page.locator('input[type="range"]').fill("10");
  await expect(page.locator('input[type="range"]')).toHaveValue("10");
  const card = page.locator('a[href^="/dish/"]', { hasText: dish.title }).first();
  await expect(card).toBeVisible();
  await expectDistanceWithin(card, expectedFallback);

  await page.goto(`/dish/${dish.id}`);
  await expect(page.getByRole("heading", { name: dish.title })).toBeVisible();
  await expectDistanceWithin(page, expectedFallback);
  await context.close();
});
