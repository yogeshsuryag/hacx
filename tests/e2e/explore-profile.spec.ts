import { expect, test, type Page } from "@playwright/test";

const activeScreen = (page: Page) => page.locator('.screen-motion[data-active="true"]');

const userRequests = (page: Page) => {
  const names: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/hn" && url.searchParams.get("action") === "user") names.push(url.searchParams.get("name") || "");
  });
  return names;
};

test.describe("Explore profile lookup on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a typed @handle opens that exact profile, and Enter still searches", async ({ page }) => {
    const names = userRequests(page);
    const searches: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/hn" && url.searchParams.get("action") === "search") searches.push(url.searchParams.get("q") || "");
    });
    await page.goto("/feed?view=explore");
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
    const input = page.getByRole("searchbox", { name: "Search Hacker News" });
    const lookup = page.getByRole("button", { name: "Go to @Dang on Hacker News", exact: true });

    await input.fill("@Dang");
    await expect(page.locator(".explore-profile-lookup > button")).toHaveCount(1);
    await expect(lookup).toBeVisible();
    await expect(input).toBeFocused();

    // The row sits below the search bar, inside the phone viewport, with a touch target.
    const row = await lookup.boundingBox();
    const header = await page.locator(".explore-screen > .explore-search").boundingBox();
    expect(row).not.toBeNull();
    expect(header).not.toBeNull();
    expect(row!.height).toBeGreaterThanOrEqual(44);
    expect(row!.x).toBeGreaterThanOrEqual(0);
    expect(row!.x + row!.width).toBeLessThanOrEqual(390);
    expect(row!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 0.5);

    // Clear, Cancel, then the lookup row; Enter opens the profile with the typed case.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Clear search" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(lookup).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/[?&]user=Dang\b/);
    await expect(activeScreen(page).locator(".x-profile")).toHaveAccessibleName("Dang's profile");
    await expect(activeScreen(page).locator(".profile-tabs")).toBeVisible({ timeout: 15000 });
    expect(names).toEqual(["Dang"]);

    // Back keeps the Explore query and its row; Enter there still runs a normal search.
    await page.goBack();
    await expect(input).toHaveValue("@Dang");
    await expect(lookup).toBeVisible();
    await input.focus();
    await input.press("Enter");
    await expect(page).toHaveURL(/[?&]q=(%40|@)Dang(&|$)/);
    await expect(page.locator(".explore-screen > .section-label")).toContainText("results for “@Dang”", { timeout: 15000 });
    await expect(page.locator(".explore-results .story-title:visible").first()).toHaveText("Fixture story 1000", { timeout: 15000 });
    await expect(lookup).toBeVisible();
    expect(searches).toContain("@Dang");
  });

  test("typing a handle keeps focus in the field while the row appears, updates and clears", async ({ page }) => {
    await page.goto("/feed?view=explore");
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
    const input = page.getByRole("searchbox", { name: "Search Hacker News" });
    await input.click();
    await input.pressSequentially("@Da");
    await expect(page.getByRole("button", { name: "Go to @Da on Hacker News", exact: true })).toBeVisible();
    await expect(input).toBeFocused();
    await input.pressSequentially("ng");
    await expect(page.getByRole("button", { name: "Go to @Dang on Hacker News", exact: true })).toBeVisible();
    await expect(input).toBeFocused();

    // Ordinary searches, bare @ signs, extra words and 33-character names get no lookup row.
    for (const ordinary of ["Dang", "@Dang news", "@", "@Dang!", `@${"a".repeat(33)}`]) {
      await input.fill(ordinary);
      await expect(page.locator(".explore-profile-lookup")).toHaveCount(0);
      await expect(input).toBeFocused();
    }

    await input.fill("@dang_2-x");
    await expect(page.getByRole("button", { name: "Go to @dang_2-x on Hacker News", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();
    await expect(page.locator(".explore-profile-lookup")).toHaveCount(0);
  });
});

test.describe("Explore profile lookup on desktop", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("a linked @handle shows Hacker News's not-found result instead of an invented profile", async ({ page }) => {
    const names = userRequests(page);
    await page.route(
      url => url.pathname === "/api/hn" && url.searchParams.get("action") === "user" && url.searchParams.get("name") === "Missing_Handle",
      route => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "This user was not found." }) }),
    );
    await page.goto("/feed?view=explore&q=%40Missing_Handle");
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
    const input = page.getByRole("searchbox", { name: "Search Hacker News" });
    await expect(input).toHaveValue("@Missing_Handle");
    const lookup = page.getByRole("button", { name: "Go to @Missing_Handle on Hacker News", exact: true });
    await expect(lookup).toBeVisible();
    // The linked search still runs underneath the quiet lookup row.
    await expect(page.locator(".explore-screen > .section-label")).toContainText("results for “@Missing_Handle”", { timeout: 15000 });

    await lookup.click();
    await expect(page).toHaveURL(/[?&]user=Missing_Handle\b/);
    const screen = activeScreen(page);
    await expect(screen.locator(".x-profile")).toHaveAccessibleName("Missing_Handle's profile");
    await expect(screen.getByText("This user was not found.")).toBeVisible();
    await expect(screen.locator(".profile-tabs")).toHaveCount(0);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every(name => name === "Missing_Handle")).toBe(true);
  });
});
