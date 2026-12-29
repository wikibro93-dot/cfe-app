import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  api,
  authedContext,
  expectToast,
  futureWindow,
  getMyCredits,
  inputByLabel,
  myDishCount,
  pastWindow,
  toDatetimeLocal,
} from "./helpers";

/** Open /post signed in as the cook. */
async function openPost(
  browser: Browser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/post");
  return { context, page };
}

/** Fill a valid title + future pickup window, leaving the rest untouched. */
async function fillTitleAndWindow(page: Page, title: string): Promise<void> {
  const { from, to } = futureWindow(26, 2);
  await inputByLabel(page, "Dish Name *").fill(title);
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(from));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(to));
}

async function submitPost(page: Page): Promise<void> {
  await page.getByRole("button", { name: "🍽️ Post Dish" }).click();
}

test("empty title is rejected and nothing is posted", async ({ browser }) => {
  const before = await myDishCount("cook");
  const { context, page } = await openPost(browser);
  const { from, to } = futureWindow(26, 2);
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(from));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(to));
  await submitPost(page);
  await expectToast(page, "Add a dish title");
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("past pickup window is rejected and nothing is posted", async ({
  browser,
}) => {
  const before = await myDishCount("cook");
  const { context, page } = await openPost(browser);
  const { from, to } = pastWindow();
  await inputByLabel(page, "Dish Name *").fill("E2E Past Window");
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(from));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(to));
  await submitPost(page);
  await expectToast(
    page,
    "Pickup window is in the past — choose a future pickup time.",
  );
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("inverted pickup window is rejected and nothing is posted", async ({
  browser,
}) => {
  const before = await myDishCount("cook");
  const { context, page } = await openPost(browser);
  const { from, to } = futureWindow(26, 2);
  await inputByLabel(page, "Dish Name *").fill("E2E Inverted Window");
  // End before start.
  await inputByLabel(page, "Pickup From *").fill(toDatetimeLocal(to));
  await inputByLabel(page, "Pickup Until *").fill(toDatetimeLocal(from));
  await submitPost(page);
  await expectToast(
    page,
    "Pickup must end after it starts — choose an end time after the start time.",
  );
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("price over the 100-credit cap is rejected and nothing is posted", async ({
  browser,
}) => {
  const before = await myDishCount("cook");
  const { context, page } = await openPost(browser);
  await fillTitleAndWindow(page, "E2E Price Too High");
  await inputByLabel(page, "Credits").fill("999999");
  await submitPost(page);
  await expectToast(page, "Price cannot be more than 100 credits.");
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("negative price is rejected and nothing is posted", async ({ browser }) => {
  const before = await myDishCount("cook");
  const { context, page } = await openPost(browser);
  await fillTitleAndWindow(page, "E2E Negative Price");
  await inputByLabel(page, "Credits").fill("-5");
  await submitPost(page);
  await expectToast(
    page,
    "Price must be more than 0 credits for a paid dish (or mark the dish free).",
  );
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("no location is rejected and nothing is posted", async ({ browser }) => {
  const before = await myDishCount("cook");
  // No geolocation override in this context: no device location, no pin.
  const { context, page } = await openPost(browser);
  await fillTitleAndWindow(page, "E2E No Location");
  await submitPost(page);
  await expectToast(page, "Set your location");
  await expect(page).toHaveURL(/\/post/);
  expect(await myDishCount("cook")).toBe(before);
  await context.close();
});

test("donating more credits than the balance is rejected", async ({
  browser,
}) => {
  const balance = await getMyCredits("cook");
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/credits");
  await page.getByRole("button", { name: "Donate", exact: true }).click();
  await page.getByPlaceholder("Enter amount").fill(String(balance + 50));
  await page.getByRole("button", { name: "Donate Credits" }).click();
  await expectToast(page, "Insufficient credits");
  expect(await getMyCredits("cook")).toBe(balance);
  await context.close();
});

test("empty display name is rejected and the name is unchanged", async ({
  browser,
}) => {
  const context = await authedContext(browser, "cook");
  const page = await context.newPage();
  await page.goto("/profile");
  await page.getByRole("button", { name: "Edit Profile" }).click();
  await inputByLabel(page, "Name").fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expectToast(page, "Name must be 1–100 characters");
  const { body } = await api<{ name: string }>("cook", "/api/auth/me");
  expect(body.name).toBe("E2E Cook");
  await context.close();
});
