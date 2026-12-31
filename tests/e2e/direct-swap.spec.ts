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
  // dispatchEvent, not click(): a real user CAN tap an aria-disabled button
  // (that is the whole point of the fix — the tap shows the alert), but
  // Playwright's actionability gate treats aria-disabled as disabled, and
  // a force-click lands on whatever sits under the button after
  // scroll-into-view — here the fixed bottom nav, whose Credits link the
  // click then follows. dispatchEvent fires the button's own handler.
  await swapDishButton.dispatchEvent("click");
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

  // The offered dish is reserved by this swap at request time, so it must
  // leave the feed: another user must not be able to request or buy it
  // while it is committed (live gap, 31 Dec 2026 — "Uii" offered for
  // "Jjjj" still listed as AVAILABLE/Swappable on the feed).
  const { body: feedBody } = await api<{ dishes: { id: string }[] }>(
    "buyer",
    `/api/dishes?search=${encodeURIComponent(offered.title)}`,
  );
  expect(feedBody.dishes.filter((d) => d.id === offered.id)).toHaveLength(0);
  await context.close();

  // The cook opens the swap detail page before confirming: the offered
  // dish must be visible (title, credits, servings, pickup window) so
  // the cook can see what they receive. Until the stale-offer round the
  // swap UI never showed the offer at all.
  const cookContext = await authedContext(browser, "cook");
  const cookPage = await cookContext.newPage();
  await cookPage.goto(`/swaps/${swaps[0].id}`);
  await expect(
    cookPage.getByRole("heading", { name: "Offered in return" }),
  ).toBeVisible();
  await expect(cookPage.getByText(offered.title, { exact: true })).toBeVisible();
  await expect(cookPage.getByText("You receive this dish in exchange.")).toBeVisible();

  // And the cook can confirm: the offered dish is RESERVED at confirm
  // time (held by this swap), which the confirm re-validation accepts —
  // refusing it here would make every new direct swap unconfirmable.
  await cookPage.getByRole("button", { name: "Confirm Swap" }).click();
  await expectToast(cookPage, "Swap confirmed");
  const { body: cookSwaps } = await api<{ swaps: SwapApi[] }>(
    "cook",
    "/api/swaps?role=cook",
  );
  expect(
    cookSwaps.swaps.find((s) => s.dishId === target.id)?.status,
  ).toBe("CONFIRMED");
  await cookContext.close();
});
