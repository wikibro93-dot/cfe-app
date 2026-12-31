import { test, expect } from "@playwright/test";
import {
  api,
  authedContext,
  createDishAs,
  expectToast,
  getCreditTransactions,
  getMyCredits,
  type SwapApi,
} from "./helpers";

test("full credits swap loop moves credits exactly once; double submit creates no duplicate", async ({
  browser,
}) => {
  const title = `E2E Swap Biryani ${Date.now()}`;
  const dish = await createDishAs("cook", { title, priceCredits: 5 });
  const buyerBefore = await getMyCredits("buyer");
  const cookBefore = await getMyCredits("cook");

  // Buyer requests the swap as CREDITS.
  const buyerCtx = await authedContext(browser, "buyer");
  const buyerPage = await buyerCtx.newPage();
  await buyerPage.goto(`/dish/${dish.id}`);
  await buyerPage.getByRole("button", { name: "🔄 Request Swap" }).click();
  await expect(
    buyerPage.getByRole("heading", { name: "Request Swap" }),
  ).toBeVisible();
  await expect(buyerPage.getByText("Your balance:")).toContainText(
    `${buyerBefore} credits`,
  );
  await buyerPage.getByRole("button", { name: "Confirm", exact: true }).click();
  await expectToast(buyerPage, "Swap requested! 🎉");
  await expect(buyerPage).toHaveURL(/\/swaps/);

  // Credits are reserved at request time; the dish is reserved; exactly one swap exists.
  expect(await getMyCredits("buyer")).toBe(buyerBefore - 5);
  const { body: swapsBody } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  const swaps = swapsBody.swaps.filter((s) => s.dishId === dish.id);
  expect(swaps).toHaveLength(1);
  const swap = swaps[0];
  expect(swap.status).toBe("PENDING");
  expect(swap.creditAmount).toBe(5);
  const { body: dishAfterRequest } = await api<{ status: string }>(
    "buyer",
    `/api/dishes/${dish.id}`,
  );
  expect(dishAfterRequest.status).toBe("RESERVED");

  // Double submit (same request again) is rejected; still exactly one swap.
  const dup = await api<{ message?: string }>("buyer", "/api/swaps", {
    method: "POST",
    body: JSON.stringify({ dishId: dish.id, type: "CREDITS", message: "again" }),
  });
  expect(dup.status).toBe(400);
  expect(JSON.stringify(dup.body)).toContain("already have a pending swap");
  const { body: swapsBody2 } = await api<{ swaps: SwapApi[] }>(
    "buyer",
    "/api/swaps?role=buyer",
  );
  expect(swapsBody2.swaps.filter((s) => s.dishId === dish.id)).toHaveLength(1);

  // Cook confirms the swap.
  const cookCtx = await authedContext(browser, "cook");
  const cookPage = await cookCtx.newPage();
  await cookPage.goto(`/swaps/${swap.id}`);
  await expect(
    cookPage.getByRole("button", { name: "Confirm Swap" }),
  ).toBeVisible();
  // While PENDING the location share stays hidden (PR #46 gate: the exact
  // pickup pin is private until the swap is confirmed).
  await expect(
    cookPage.getByRole("link", { name: "Share location on WhatsApp" }),
  ).toHaveCount(0);
  await cookPage.getByRole("button", { name: "Confirm Swap" }).click();
  await expectToast(cookPage, "Swap confirmed");
  // No "Chat on WhatsApp" link: PR #49 removed phone numbers from the swap
  // API and the button built its wa.me link from the served number, so it is
  // intentionally gone — the page says the buyer hasn't added a number.
  await expect(
    cookPage.getByRole("link", { name: "Chat on WhatsApp" }),
  ).toHaveCount(0);
  await expect(
    cookPage.getByText("Buyer hasn't added a WhatsApp number yet"),
  ).toBeVisible();
  // The location share appears once the swap is confirmed (PR #46 gate).
  await expect(
    cookPage.getByRole("link", { name: "Share location on WhatsApp" }),
  ).toBeVisible();
  // In-app chat is the contact route now: open it and send a message.
  await cookPage.locator("button.fixed.bottom-24.right-4").click();
  const chatInput = cookPage.getByPlaceholder("Type a message...");
  await expect(chatInput).toBeVisible();
  const chatText = `E2E pickup note ${Date.now()}`;
  await chatInput.fill(chatText);
  await chatInput.press("Enter");
  await expect(cookPage.getByText(chatText)).toBeVisible();
  // Close the chat panel so the pickup button is clickable again.
  await cookPage
    .locator("div.fixed.inset-x-0.bottom-0 button.w-8.h-8")
    .click();

  // Either party confirms pickup; the cook is paid exactly once.
  await cookPage.getByRole("button", { name: "Confirm Pickup" }).click();
  await expectToast(cookPage, "Pickup confirmed");
  expect(await getMyCredits("cook")).toBe(cookBefore + 5);
  expect(await getMyCredits("buyer")).toBe(buyerBefore - 5);
  const txs = await getCreditTransactions("cook");
  const earned = txs.filter(
    (t) => t.type === "EARNED" && t.description.includes(title),
  );
  expect(earned).toHaveLength(1);
  expect(earned[0].amount).toBe(5);
  const { body: swapAfter } = await api<SwapApi>("cook", `/api/swaps/${swap.id}`);
  expect(swapAfter.status).toBe("PICKED_UP");

  await buyerCtx.close();
  await cookCtx.close();
});
