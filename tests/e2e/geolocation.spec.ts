import { test, expect } from "@playwright/test";
import {
  api,
  authedContext,
  expectToast,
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
  await expect(page.getByText(/^📍 /)).toHaveText(
    `📍 ${LIBERTY_CHOWK.lat.toFixed(5)}, ${LIBERTY_CHOWK.lng.toFixed(5)}`,
  );

  await page.locator('input[type="file"]').first().setInputFiles(tinyPngPath());
  await page.getByRole("button", { name: "🍽️ Post Dish" }).click();
  await expectToast(page, "Dish posted! 🎉");

  // City/country were resolved from the pin (the seeded cook has no saved
  // city/country, so the profile cannot supply them).
  const { body } = await api<{ dishes: DishApi[] }>(
    "cook",
    "/api/dishes?cookId=me",
  );
  const dish = body.dishes.find((d) => d.title === title);
  expect(dish).toBeDefined();
  expect(dish!.city).toBe("Lahore");
  expect(dish!.country).toBe("Pakistan");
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
  await expect(page.getByRole("alert")).toHaveText(
    "Couldn't get your live location — tap the map to place the pin instead",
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
  const box = await map.boundingBox();
  if (!box) throw new Error("Post map has no bounding box");
  // Tap the centre of the map. With no value and no device location the
  // map starts centred on Islamabad (33.6938, 73.0652).
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText(/^📍 /)).toHaveText(/📍 33\.693\d*, 73\.065\d*/);
  await context.close();
});

test("zooming never moves the pin (Scenario 10)", async ({ browser }) => {
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/post");

  const map = page.locator(".leaflet-container").first();
  await expect(map).toBeVisible();
  const box = await map.boundingBox();
  if (!box) throw new Error("Post map has no bounding box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const pinBefore = await page.getByText(/^📍 /).textContent();
  expect(pinBefore).toMatch(/^📍 /);

  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom out" }).click();
  await expect(page.getByText(/^📍 /)).toHaveText(pinBefore!);
  await context.close();
});
