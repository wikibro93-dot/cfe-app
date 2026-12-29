import { test, expect } from "@playwright/test";
import {
  authedContext,
  createDishAs,
  uploadTestImage,
} from "./helpers";

test("dish with 3 photos shows thumbnails that switch the main photo", async ({
  browser,
}) => {
  // 180s, not the 60s default: three Cloudinary uploads at 9-28s each
  // through the VM's proxy (measured 29 Dec). CI uploads take ~2s, so
  // this only buys headroom on slow networks.
  test.setTimeout(180_000);
  // Real uploads: the detail page uses plain <img> tags, but the test
  // asserts real photo URLs so a broken gallery cannot hide behind
  // placeholder attributes.
  const images = [
    await uploadTestImage(),
    await uploadTestImage(),
    await uploadTestImage(),
  ];
  const title = `E2E Gallery ${Date.now()}`;
  const dish = await createDishAs("cook", { title, images, image: images[0] });

  const context = await authedContext(browser, "buyer");
  const page = await context.newPage();
  await page.goto(`/dish/${dish.id}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // Three thumbnails; the first is selected.
  await expect(
    page.getByRole("button", { name: "View photo 1" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "View photo 3" }),
  ).toBeVisible();

  // The main photo starts as photo 1 of 3.
  await expect(
    page.locator(`img[alt="${title} photo 1 of 3"]`),
  ).toHaveAttribute("src", images[0]);

  // Switching thumbnails switches the main photo.
  await page.getByRole("button", { name: "View photo 2" }).click();
  await expect(
    page.locator(`img[alt="${title} photo 2 of 3"]`),
  ).toHaveAttribute("src", images[1]);
  await expect(
    page.getByRole("button", { name: "View photo 2" }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "View photo 3" }).click();
  await expect(
    page.locator(`img[alt="${title} photo 3 of 3"]`),
  ).toHaveAttribute("src", images[2]);

  await context.close();
});

test("one-photo dish shows no thumbnails; feed card shows the first photo", async ({
  browser,
}) => {
  // 180s, not the 60s default: the Cloudinary upload takes 9-28s
  // through the VM's proxy (measured 29 Dec), and the feed card then
  // waits on the image optimizer. CI uploads take ~2s, so this only
  // buys headroom on slow networks.
  test.setTimeout(180_000);
  const image = await uploadTestImage();
  const title = `E2E Single Photo ${Date.now()}`;
  const dish = await createDishAs("cook", { title, images: [image], image });

  const context = await authedContext(browser, "buyer");
  const page = await context.newPage();
  await page.goto(`/dish/${dish.id}`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("button", { name: /View photo/ })).toHaveCount(0);

  // Feed card shows the first photo. The card uses next/image, which drops
  // a broken URL from the DOM — hence the real upload above.
  await page.goto("/feed");
  const card = page.locator('a[href^="/dish/"]', { hasText: title }).first();
  await expect(card).toBeVisible();
  await expect(card.locator(`img[alt="${title}"]`)).toHaveAttribute(
    "src",
    /res\.cloudinary\.com/,
  );

  await context.close();
});
