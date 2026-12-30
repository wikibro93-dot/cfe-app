import { test, expect } from "@playwright/test";
import {
  api,
  authedContext,
  expectToast,
  expectedPlaceForPin,
  futureWindow,
  inputByLabel,
  LIBERTY_CHOWK,
  tinyPngPath,
  toDatetimeLocal,
  type DishApi,
} from "./helpers";

/**
 * Real-time location, emulated — no real device GPS is used in CI.
 * The live real-GPS check stays a manual phone step.
 */

test("GRANTED: live location drops the pin at the emulated position and the city/country come from the pin", async ({
  browser,
}) => {
  // 180s, not the 60s default: the browser's Cloudinary upload alone
  // takes 9-28s through the VM's proxy (measured 29 Dec), and the post
  // then waits on the server's reverse-geocode too. CI uploads take ~2s,
  // so this only buys headroom on slow networks.
  test.setTimeout(180_000);
  const title = `E2E Live Location ${Date.now()}`;
  const { from, to } = futureWindow(26, 2);
  const context = await authedContext(browser, "cook", {
    geolocation: { latitude: LIBERTY_CHOWK.lat, longitude: LIBERTY_CHOWK.lng },
  });
  const page = await context.newPage();
  await page.goto("/post");

  await inputByLabel(page, "Dish Name *").fill(title);
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(from));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(to));
  await page
    .getByPlaceholder("House / street / area (optional — extra info only)")
    .fill("Liberty Chowk, Gulberg III, Lahore");

  await page.getByRole("button", { name: "Use my live location" }).click();
  // The pin readout starts with "📍 " followed by coordinates — match the
  // digit, not just the emoji: the page also has a "📍 Pickup Location"
  // section heading (and, while no pin is set, a "📍 Map centred on the
  // typed address" hint), so /^📍 / matches two elements and the
  // assertion fails strict mode.
  await expect(page.getByText(/^📍 \d/)).toHaveText(
    `📍 ${LIBERTY_CHOWK.lat.toFixed(5)}, ${LIBERTY_CHOWK.lng.toFixed(5)}`,
  );

  // City/country come from the pin (the seeded cook has no saved
  // city/country, so the profile cannot supply them). The /post form has
  // no City/Country inputs to read the place from, so the stored dish is
  // checked against an independent Nominatim lookup for the pin, not a
  // hardcoded name (Nominatim calls this spot "لاہور کینٹ", not "Lahore").
  const expectedPlace = await expectedPlaceForPin(
    LIBERTY_CHOWK.lat,
    LIBERTY_CHOWK.lng,
  );
  expect(expectedPlace.city).not.toBe("Unknown");

  await page.locator('input[type="file"]').first().setInputFiles(tinyPngPath());
  await page.getByRole("button", { name: "🍽️ Post Dish" }).click();
  // 60s, not the 10s default: the browser's Cloudinary upload alone
  // takes 9-28s through the VM's proxy (measured 29 Dec), and the post
  // then waits on the server's reverse-geocode too.
  await expectToast(page, "Dish posted! 🎉", 60_000);

  const { body } = await api<{ dishes: DishApi[] }>(
    "cook",
    "/api/dishes?cookId=me",
  );
  const dish = body.dishes.find((d) => d.title === title);
  expect(dish).toBeDefined();
  expect(dish!.city).toBe(expectedPlace.city);
  expect(dish!.country).toBe(expectedPlace.country);
  expect(Math.abs(dish!.latitude - LIBERTY_CHOWK.lat)).toBeLessThan(0.001);
  expect(Math.abs(dish!.longitude - LIBERTY_CHOWK.lng)).toBeLessThan(0.001);
  await context.close();
});

test("DENIED: live location shows the exact error and the form stays intact", async ({
  browser,
}) => {
  // No geolocation override and no permission granted: the browser denies
  // the request, exactly as a phone with location off would.
  const title = `E2E Denied Location ${Date.now()}`;
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/post");
  await inputByLabel(page, "Dish Name *").fill(title);

  await page.getByRole("button", { name: "Use my live location" }).click();
  // The live-location error is shown inline as <p role="alert"> AND the
  // page also carries Next.js's own route announcer, which has
  // role="alert" too — so a bare getByRole("alert") matches two elements
  // and fails strict mode. Scope to the <p>: the announcer is a <div>.
  // This asserts the persistent inline error, not the transient toast.
  // A denied permission gets its own message: how to re-enable location
  // for this site in browser settings — not the generic "couldn't get it".
  await expect(page.locator('p[role="alert"]')).toHaveText(
    "Location is blocked for this site — allow location in your browser's site settings, then try again",
    { timeout: 15_000 },
  );

  // The form is intact: the typed title is still there and posting is
  // still possible (via a map tap).
  await expect(inputByLabel(page, "Dish Name *")).toHaveValue(title);
  await expect(
    page.getByRole("button", { name: "🍽️ Post Dish" }),
  ).toBeVisible();
  await context.close();
});

test("map tap places the pin at the tapped point", async ({ browser }) => {
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/post");
  await expect(page.getByText("Tap on map to set pickup location")).toBeVisible();

  const map = page.locator(".leaflet-container").first();
  await expect(map).toBeVisible();
  // mouse.click() does not scroll: the map sits far below the fold, so
  // its centre is outside the viewport and the tap would land on nothing.
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  if (!box) throw new Error("Post map has no bounding box");
  // Tap the centre of the map. With no value and no device location the
  // map starts on a world view centred on (20, 0) — no city default. The
  // tap lands within a pixel of the centre, so assert nearness (±1°),
  // not exact equality: at zoom 2 one pixel is ~0.7°.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const pinText = await page.getByText(/^📍 \d/).textContent();
  const pinMatch = pinText?.match(/📍 (-?[\d.]+), (-?[\d.]+)/);
  expect(pinMatch).not.toBeNull();
  expect(Math.abs(parseFloat(pinMatch![1]) - 20)).toBeLessThan(1);
  expect(Math.abs(parseFloat(pinMatch![2]) - 0)).toBeLessThan(1);
  await context.close();
});

test("zooming never moves the pin (Scenario 10)", async ({ browser }) => {
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/post");

  const map = page.locator(".leaflet-container").first();
  await expect(map).toBeVisible();
  // Scroll first: mouse.click() does not scroll, and the map sits below
  // the fold — without this the tap lands outside the viewport.
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  if (!box) throw new Error("Post map has no bounding box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // /^📍 \d/ selects the pin readout only (see the GRANTED test): the
  // "📍 Pickup Location" heading would otherwise be the first match and
  // this test would compare the heading with itself.
  const pinBefore = await page.getByText(/^📍 \d/).textContent();
  expect(pinBefore).toMatch(/^📍 \d/);

  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(page.getByText(/^📍 \d/)).toHaveText(pinBefore!);
  await context.close();
});
