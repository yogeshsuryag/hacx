import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

test("keyboard users can reach Cancel and return to filters with their search intact", async ({ page }) => {
  await page.goto("/feed?view=explore");
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
  const input = page.getByRole("searchbox", { name: "Search Hacker News" });
  await input.fill("fixture");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Clear search" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Search filters" })).toBeFocused();
  await expect(input).toHaveValue("fixture");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await expect(page.getByRole("dialog", { name: "Account menu" })).toBeVisible();
});

test("failed searches don't label old results with the new query", async ({ page }) => {
  await page.goto("/feed?view=explore&q=fixture");
  const input = page.getByRole("searchbox", { name: "Search Hacker News" });
  const results = page.locator(".explore-results .story-title:visible").first();
  await expect(results).toHaveText("Fixture story 1000", { timeout: 15000 });
  await page.route("**/api/hn?action=search&q=broken&**", route =>
    route.fulfill({ status: 503, json: { error: "Unavailable" } }));
  await input.fill("broken");
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Retry search" })).toBeVisible();
  await expect(page.locator(".explore-screen > .section-label")).not.toContainText("results for");
  await expect(results).toBeHidden();
  await page.unroute("**/api/hn?action=search&q=broken&**");
  await page.getByRole("button", { name: "Retry search" }).click();
  await expect(results).toBeVisible();
});

test("Explore menus support keyboard navigation and dismiss on outside clicks", async ({ page }) => {
  await page.goto("/feed?view=explore");
  const trigger = page.getByRole("button", { name: "Trend options" }).first();
  await trigger.click();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Open post" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.getByRole("searchbox", { name: "Search Hacker News" }).click();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});
