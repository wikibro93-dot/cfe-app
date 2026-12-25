import { test, expect } from "@playwright/test";
import {
  api,
  authedContext,
  createDishAs,
  expectToast,
  type SwapApi,
} from "./helpers";

test("direct swap with no dish to offer shows the alert instead of a dead button", async ({
  browser,
}) => {
  // Carol has no dishes at all (seeded that way).
  const dish = await createDishAs("cook", {
    title: `E2E Direct Swap Target ${Date.now()}`,
    isSwappable: true,
  });
  const context = await authedContext(browser, "noDish");
  const page = await context.newPage();
  await page.goto(`/dish/${dish.id}`);
  await page.getByRole("button", { name: "🔄 Request Swap" }).click();
  await expect(
    page.getByRole("heading", { name: "Request Swap" }),
  ).toBeVisible();

  // The "Swap Dish" option is greyed out — and tapping it must explain
  // itself instead of looking broken (the 25 Dec fix).
  const swapDishButton = page.getByRole("button", { name: "Swap Dish" });
  await expect(swapDishButton).toHaveAttribute("aria-disabled", "true");
  await swapDishButton.click();
  await expectToast(page, "Post a dish first to offer a direct swap.");

  // Nothing was requested.
  const { body } = await api<{ swaps: SwapApi[] }>(
    "noDish",
    "/api/swaps?role=buyer",
  );
  expect(body.swaps.filter((s) => s.dishId === dish.id)).toHaveLength(0);
  await context.close();
});

test("direct swap with a dish to offer requests with the offered dish attached", async ({
  browser,
}) => {
  const target = await createDishAs("cook", {
    title: `E2E Direct Swap Target ${Date.now()}`,
    isSwappable: true,
  });
  const offered = await createDishAs("buyer", {
    title: `E2E Offered Dish ${Date.now()}`,
    isSwappable: true,
  });
  const context = await authedContext(browser, "buyer");
  const page = await context.newPage();
  await page.goto(`/dish/${target.id}`);
  await page.getByRole("button", { name: "🔄 Request Swap" }).click();
  await expect(
    page.getByRole("heading", { name: "Request Swap" }),
  ).toBeVisible();

  const swapDishButton = page.getByRole("button", { name: "Swap Dish" });
  await expect(swapDishButton).toHaveAttribute("aria-disabled", "false");
  await swapDishButton.click();
  await expect(
    page.getByText("Your dish to offer in return"),
  ).toBeVisible();
  await page.locator("select").selectOption(offered.id);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expectToast(page, "Swap requested! 🎉");

  const { body } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swaps = body.swaps.filter((s) => s.dishId === target.id);
  expect(swaps).toHaveLength(1);
  expect(swaps[0].type).toBe("DIRECT");
  expect(swaps[0].offeredDishId).toBe(offered.id);
  expect(swaps[0].creditAmount).toBe(0);
  await context.close();
});
