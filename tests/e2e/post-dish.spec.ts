import { test, expect } from "@playwright/test";
import {
  api,
  authedContext,
  createDishAs,
  expectDistanceWithin,
  expectToast,
  expectedPlaceForPin,
  futureWindow,
  GULBERG_PIN,
  haversineKm,
  inputByLabel,
  tinyPngPath,
  toDatetimeLocal,
  type DishApi,
} from "./helpers";

test("post a dish with a photo appears in the feed with times, address and distance", async ({
  browser,
}) => {
  // 180s, not the 60s default: the browser's Cloudinary upload alone
  // takes 9-28s through the VM's proxy (measured 29 Dec), and the post
  // then waits on the server's reverse-geocode too. CI uploads take ~2s,
  // so this only buys headroom on slow networks.
  test.setTimeout(180_000);
  const { from, to } = futureWindow(26, 2);
  const title = `E2E Biryani ${Date.now()}`;
  const context = await authedContext(browser, "cook", {
    geolocation: { latitude: GULBERG_PIN.lat, longitude: GULBERG_PIN.lng },
  });
  const page = await context.newPage();
  await page.goto("/post");

  await inputByLabel(page, "Dish Name *").fill(title);
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(from));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(to));
  await page
    .getByPlaceholder("House / street / area (optional — extra info only)")
    .fill("House 12, Street 1, Gulberg III, Lahore");

  // No Mapbox token in CI: the address lookup must degrade gracefully to a
  // "tap the map" hint instead of blocking the post.
  if (!process.env.NEXT_PUBLIC_MAPBOX_TOKEN) {
    await expect(
      page.getByText(/Couldn't find .* on the map/),
    ).toBeVisible({ timeout: 15_000 });
  }

  // Place the pin with the live-location button (geolocation is overridden
  // to Gulberg III in this context).
  await page.getByRole("button", { name: "Use my live location" }).click();
  // /^📍 \d/ selects the pin readout only: the page also has a
  // "📍 Pickup Location" heading, so /^📍 / matches two elements.
  await expect(page.getByText(/^📍 \d/)).toHaveText(
    `📍 ${GULBERG_PIN.lat.toFixed(5)}, ${GULBERG_PIN.lng.toFixed(5)}`,
  );

  // Photo: a real upload to Cloudinary (public cloud name in CI env).
  await page.locator('input[type="file"]').first().setInputFiles(tinyPngPath());
  await page.getByRole("button", { name: "🍽️ Post Dish" }).click();
  // 60s, not the 10s default: the browser's Cloudinary upload alone
  // takes 9-28s through the VM's proxy (measured 29 Dec), and the post
  // then waits on the server's reverse-geocode too.
  await expectToast(page, "Dish posted! 🎉", 60_000);
  await expect(page).toHaveURL(/\/feed/);

  // Feed card shows the new dish with its photo and a real distance.
  // The cook's device location is the pin itself (geolocation is
  // overridden to Gulberg III in this context), so enable location on
  // the feed first — with no location enabled the card shows no distance
  // at all — then the distance is 0 m: viewer and pin are the same point.
  const card = page.locator('a[href^="/dish/"]', { hasText: title }).first();
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: "Enable", exact: true }).click();
  await expectToast(page, "Location updated!");
  await expect(card.locator(`img[alt="${title}"]`)).toHaveAttribute(
    "src",
    /res\.cloudinary\.com/,
  );
  await expectDistanceWithin(
    card,
    haversineKm(GULBERG_PIN, GULBERG_PIN),
  );

  // Detail page: title, times, address, distance.
  const href = await card.getAttribute("href");
  await page.goto(href!);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(
    page.getByText("House 12, Street 1, Gulberg III, Lahore"),
  ).toBeVisible();
  await expectDistanceWithin(
    page,
    haversineKm(GULBERG_PIN, GULBERG_PIN),
  );

  // The pin's place was stored: city/country come from the pin, not the
  // profile (the seeded cook has no saved city/country). Checked against
  // an independent Nominatim lookup for the pin, not a hardcoded name.
  const { body } = await api<{ dishes: DishApi[] }>(
    "cook",
    "/api/dishes?cookId=me",
  );
  const dish = body.dishes.find((d) => d.title === title);
  expect(dish).toBeDefined();
  const expectedPlace = await expectedPlaceForPin(
    GULBERG_PIN.lat,
    GULBERG_PIN.lng,
  );
  expect(expectedPlace.city).not.toBe("Unknown");
  expect(dish!.city).toBe(expectedPlace.city);
  expect(dish!.country).toBe(expectedPlace.country);
  expect(Math.abs(dish!.latitude - GULBERG_PIN.lat)).toBeLessThan(0.001);
  expect(Math.abs(dish!.longitude - GULBERG_PIN.lng)).toBeLessThan(0.001);

  await context.close();
});

test("edit dish on a fresh load opens pre-filled (no warmed cache)", async ({
  browser,
}) => {
  // Regression test for the 25 Dec live bug: GET /api/dishes/:id returns
  // the BARE dish object, but the edit page used to read `data.dish` and
  // render "Dish not found". Opening the detail page first used to warm
  // the shared React Query cache and hide it — so this test opens the edit
  // page in a brand-new context that has never seen the dish.
  const title = `E2E Edit Dish ${Date.now()}`;
  const dish = await createDishAs("cook", { title });

  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto(`/dish/${dish.id}/edit`);
  await expect(page.getByRole("heading", { name: "Edit Dish" })).toBeVisible();
  await expect(inputByLabel(page, "Dish Name *")).toHaveValue(title);
  await expect(page.getByText(/^📍 \d/)).toHaveText(
    `📍 ${dish.latitude.toFixed(5)}, ${dish.longitude.toFixed(5)}`,
  );

  // Move the pin by tapping the map, save, and confirm the new pin stuck.
  const map = page.locator(".leaflet-container").first();
  await expect(map).toBeVisible();
  // Scroll first: mouse.click() does not scroll, and the map sits below
  // the fold — without this the tap lands outside the viewport.
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  if (!box) throw new Error("Edit map has no bounding box");
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.7);
  const pinAfterTap = await page.getByText(/^📍 \d/).textContent();
  expect(pinAfterTap).not.toBe(
    `📍 ${dish.latitude.toFixed(5)}, ${dish.longitude.toFixed(5)}`,
  );
  // The tap moves the pin into a new neighbourhood; the reverse-geocode
  // fills City/Country from the new pin. Wait for that lookup to land
  // (the pin readout changes immediately, the place fields lag behind
  // it), then capture what the form shows — Nominatim's wording for this
  // spot ("لاہور کینٹ") is its own, so the test asserts the round-trip,
  // not a hardcoded place name. The server re-derives the place from the
  // same Nominatim lookup on save. (The dish's stored city is already
  // "لاہور کینٹ" before the tap — both pins sit in Lahore Cantt — so
  // waiting for the value to *change* would wait forever.)
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});
  const cityInput = inputByLabel(page, "City");
  const countryInput = inputByLabel(page, "Country");
  const cityAfterTap = await cityInput.inputValue();
  const countryAfterTap = await countryInput.inputValue();
  // dispatchEvent, not click(): after scroll-into-view the Save button
  // sits under the fixed bottom nav, which intercepts pointer events
  // (the click then waits forever). dispatchEvent fires the button's own
  // handler — the same handler a real tap reaches once the user scrolls
  // the button clear of the nav.
  await page
    .getByRole("button", { name: "💾 Save Changes" })
    .dispatchEvent("click");
  await expectToast(page, "Dish updated! 🎉");
  // 30s, not the 10s default: the navigation commits after the detail
  // page's RSC payload loads, and that can lag when the server/proxy is
  // slow (the save itself already succeeded — the toast proves it).
  await expect(page).toHaveURL(new RegExp(`/dish/${dish.id}$`), {
    timeout: 30_000,
  });

  const { body: updated } = await api<DishApi>("cook", `/api/dishes/${dish.id}`);
  expect(Math.abs(updated.latitude - dish.latitude)).toBeGreaterThan(0.001);
  expect(updated.city).toBe(cityAfterTap);
  expect(updated.country).toBe(countryAfterTap);

  await context.close();
});
