import { test, expect, type Locator, type Page } from "@playwright/test";

const blockedHnHosts = new Set(["news.ycombinator.com", "hacker-news.firebaseio.com", "hn.algolia.com"]);
const mutedHost = "example.test";
const keptHosts = ["smashingmagazine.com", "quantamagazine.org"];
const cssStoryId = "1990";

const activePane = (page: Page, feed?: string) =>
  page.locator(`.screen-motion[data-active="true"] .home-feed-pane[data-pane="current"]${feed ? `[data-feed="${feed}"]` : ""}`);

const activeStories = (page: Page, feed?: string) => activePane(page, feed).locator("article.story");
const homeTabs = (page: Page) => page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last();
const hostStories = (scope: Locator, host: string) =>
  scope.locator("article.story").filter({ has: scope.page().locator(`a.x-card[href^="https://${host}/"]`) });

async function openFeed(page: Page) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.goto("/feed");
  await account;
  await expect(activeStories(page, "foryou").first()).toBeVisible({ timeout: 15000 });
}

async function hostCounts(pane: Locator): Promise<Record<string, number>> {
  return pane.locator("article.story a.x-card[href]").evaluateAll((links) => {
    const counts: Record<string, number> = {};
    for (const link of links) {
      try {
        const host = new URL((link as HTMLAnchorElement).href).hostname.toLowerCase().replace(/^www\./, "");
        counts[host] = (counts[host] || 0) + 1;
      } catch {
        // Ignore invalid URLs.
      }
    }
    return counts;
  });
}

async function expectTargetSize(locator: Locator, min = 44) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThanOrEqual(min);
  expect(box!.height).toBeGreaterThanOrEqual(min);
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) {
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
});

test("Mute <hostname> hides host in For you, persists, leaves native feeds untouched, and unmutes in Settings", async ({ page }) => {
  await openFeed(page);
  const forYou = activePane(page, "foryou");
  const initialCounts = await hostCounts(forYou);
  expect(initialCounts[mutedHost] || 0).toBeGreaterThan(1);
  for (const host of keptHosts) expect(initialCounts[host] || 0).toBeGreaterThanOrEqual(1);

  const target = hostStories(forYou, mutedHost).first();
  await target.scrollIntoViewIfNeeded();
  await target.getByRole("button", { name: "Post options" }).click();

  const muteItem = page.getByRole("menuitem", { name: `Mute ${mutedHost}` });
  await expect(muteItem).toBeVisible();
  await expectTargetSize(muteItem);
  await muteItem.click();

  await expect(page.getByRole("status").getByRole("button", { name: "Undo" })).toBeVisible();
  await expect.poll(async () => (await hostCounts(forYou))[mutedHost] || 0).toBe(0);
  const afterCounts = await hostCounts(forYou);
  for (const host of keptHosts) expect(afterCounts[host] || 0).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const accountAfterReload = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.reload();
  await accountAfterReload;
  await expect(activeStories(page, "foryou").first()).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => (await hostCounts(activePane(page, "foryou")))[mutedHost] || 0).toBe(0);
  for (const host of keptHosts) {
    expect((await hostCounts(activePane(page, "foryou")))[host] || 0).toBeGreaterThanOrEqual(1);
  }

  for (const [label, feed] of [["Top", "top"], ["New", "new"]] as const) {
    await homeTabs(page).getByRole("tab", { name: label }).click();
    const nativePane = activePane(page, feed);
    await expect(activeStories(page, feed).first()).toBeVisible({ timeout: 15000 });
    expect((await hostCounts(nativePane))[mutedHost] || 0).toBeGreaterThan(1);
  }

  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("dialog", { name: "Account menu" }).getByRole("button", {name:"Settings"}).click();
  const unmute = page.getByRole("button", { name: new RegExp(`unmute\\s+${mutedHost.replace(".", "\\.")}`, "i") });
  await expect(unmute).toBeVisible();
  await expectTargetSize(unmute);
  await unmute.click();
  await expect(unmute).toHaveCount(0);

  await page.locator('.screen-motion[data-active="true"]').getByRole("button", { name: "Go back" }).click();
  await expect(homeTabs(page)).toBeVisible();
  await homeTabs(page).getByRole("tab", { name: "For you" }).click();
  await expect.poll(async () => (await hostCounts(activePane(page, "foryou")))[mutedHost] || 0).toBeGreaterThan(1);
});

test("Undo on the Mute notice restores muted host stories under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFeed(page);
  const forYou = activePane(page, "foryou");
  const beforeCount = (await hostCounts(forYou))[mutedHost] || 0;
  expect(beforeCount).toBeGreaterThan(1);

  const target = hostStories(forYou, mutedHost).first();
  const targetId = await target.getAttribute("data-item-id");
  expect(targetId).toBeTruthy();

  await target.getByRole("button", { name: "Post options" }).click();
  await page.getByRole("menuitem", { name: `Mute ${mutedHost}` }).click();

  await expect.poll(async () => (await hostCounts(forYou))[mutedHost] || 0).toBe(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();

  await expect.poll(async () => (await hostCounts(forYou))[mutedHost] || 0).toBeGreaterThanOrEqual(beforeCount);
  await expect(forYou.locator(`article.story[data-item-id="${targetId}"]`)).toBeVisible();

  const accountAfterReload = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.reload();
  await accountAfterReload;
  await expect(activeStories(page, "foryou").first()).toBeVisible({ timeout: 15000 });
  expect((await hostCounts(activePane(page, "foryou")))[mutedHost] || 0).toBeGreaterThan(1);
});

test("Why this post? in More on For you shows an accessible explanation dialog", async ({ page }) => {
  await openFeed(page);
  const picker = page.locator(".topic-picker-card");
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Design" }).click();

  const accountAfterReload = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.reload();
  await accountAfterReload;

  const forYou = activePane(page, "foryou");
  const cssStory = forYou.locator(`article.story[data-item-id="${cssStoryId}"]`);
  await expect(cssStory).toBeVisible({ timeout: 15000 });
  await cssStory.scrollIntoViewIfNeeded();
  await cssStory.getByRole("button", { name: "Post options" }).click();

  const whyItem = page.getByRole("menuitem", { name: "Why this post?" });
  await expect(whyItem).toBeVisible();
  await expectTargetSize(whyItem);
  await whyItem.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/design|smashingmagazine\.com|follow|topic|ranking|score/i);
  const box = await dialog.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
