import { test, expect } from "@playwright/test";
import { api, authedContext, createDishAs, BASE_URL } from "./helpers";

test("sign-out sticks: no silent re-auth after navigating away", async ({
  browser,
}) => {
  // Regression test for the 24 Dec P3 bug: sign-out only stuck if you
  // waited ~10 s on /login; navigating away immediately resurrected the
  // session. The fix awaits the server-side cookie clear before clearing
  // local state — so navigating away at once must stay signed out.
  const dish = await createDishAs("cook", {
    title: `E2E Signout Dish ${Date.now()}`,
  });
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/profile");
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page).toHaveURL(/\/login/);

  // Navigate away immediately (the old bug's trigger) and confirm the
  // session does not revive.
  await page.waitForTimeout(1500);
  await page.goto(`/dish/${dish.id}`);
  // The guest prompt renders twice on the dish page, so scope to the
  // first match (strict mode rejects a 2-element locator).
  await expect(page.getByText("Sign in to request a swap").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "🔄 Request Swap" }),
  ).toHaveCount(0);
  const cookies = await context.cookies();
  expect(cookies.find((c) => c.name === "cfe_token")).toBeUndefined();
  const meRes = await page.request.get("/api/auth/me");
  expect(meRes.status()).toBe(401);
  await context.close();
});

test("anonymous visitor: feed and dish load, no Request Swap button", async ({
  browser,
}) => {
  const dish = await createDishAs("cook", {
    title: `E2E Anonymous Dish ${Date.now()}`,
  });
  // No cookie at all — a brand-new anonymous context.
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();

  await page.goto("/feed");
  await expect(
    page.locator('a[href^="/dish/"]', { hasText: dish.title }).first(),
  ).toBeVisible();

  await page.goto(`/dish/${dish.id}`);
  await expect(page.getByRole("heading", { name: dish.title })).toBeVisible();
  // The guest prompt renders twice on the dish page, so scope to the
  // first match (strict mode rejects a 2-element locator).
  await expect(page.getByText("Sign in to request a swap").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "🔄 Request Swap" }),
  ).toHaveCount(0);

  // The public feed API works without auth.
  const res = await fetch(`${BASE_URL}/api/dishes`);
  expect(res.status).toBe(200);
  await context.close();
});
