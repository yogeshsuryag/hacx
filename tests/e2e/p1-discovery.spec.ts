import { test, expect, type Locator, type Page } from "@playwright/test";

const prefsKey = "hacx-preferences";
const catchUpKey = "hacx-catch-up-v1:guest";
const minAwaySec = 30 * 60;
// Strictly before fixture items (1987 at 1709999997, 1989 at 1709999998, 1988 at 1709999999, others at 1710000000).
const fixtureBeforeSec = 1709999996;
const fixtureLatestSec = 1710000000;

const activeStories = (page: Page, feed?: string) =>
  page.locator(`.screen-motion[data-active="true"] .home-feed-pane[data-pane="current"]${feed ? `[data-feed="${feed}"]` : ""} article.story`);

async function waitForHydrated(page: Page) {
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached();
}

async function openPath(page: Page, path: string, waitForStories = false) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.goto(path);
  await account;
  await waitForHydrated(page);
  if (waitForStories) await expect(activeStories(page, "foryou").first()).toBeVisible({ timeout: 15000 });
}

async function reloadPage(page: Page, waitForStories = false) {
  const account = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
  await page.reload();
  await account;
  await waitForHydrated(page);
  if (waitForStories) await expect(activeStories(page, "foryou").first()).toBeVisible({ timeout: 15000 });
}

async function expectTargetSize(locator: Locator, min = 44) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThanOrEqual(min);
  expect(box!.height).toBeGreaterThanOrEqual(min);
}

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function readPrefsInterests(page: Page): Promise<string[]> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) as { interests?: unknown } : null;
    return Array.isArray(parsed?.interests) ? parsed.interests.filter((x): x is string => typeof x === "string") : [];
  }, prefsKey);
}

async function readCatchUp(page: Page): Promise<{ v: number; lastVisit: number; dismissedUntil: number } | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as { v: number; lastVisit: number; dismissedUntil: number } : null;
  }, catchUpKey);
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/)|localhost(?::|\/))/i, (route) => route.abort("blockedbyclient"));
});

test("Explore Topics picker follows and unfollows via keyboard on small screen with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openPath(page, "/feed?view=explore");

  const trigger = page.getByRole("button", { name: "Topics", exact: true });
  await expect(trigger).toBeVisible();
  await expectTargetSize(trigger);
  await expectNoOverflow(page);

  await trigger.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Topics" });
  await expect(dialog).toBeVisible();
  const closeBtn = dialog.getByRole("button", { name: "Close topics", exact: true });
  await expect(closeBtn).toBeFocused();
  const dialogBox = await dialog.boundingBox();
  expect(dialogBox).toBeTruthy();
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(390.5);
  await expectNoOverflow(page);

  const designBrowse = dialog.getByRole("button", { name: "Design", exact: true });
  const followDesign = dialog.getByRole("button", { name: "Follow Design", exact: true });
  await expectTargetSize(closeBtn);
  await expectTargetSize(designBrowse);
  await expectTargetSize(followDesign);

  // Arrow/Home/End keyboard navigation across browse and follow rows.
  await dialog.getByRole("button", { name: "AI & ML", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("button", { name: "Programming", exact: true })).toBeFocused();
  await page.keyboard.press("End");
  await expect(dialog.getByRole("button", { name: "Hardware", exact: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(dialog.getByRole("button", { name: "AI & ML", exact: true })).toBeFocused();

  await followDesign.focus();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("button", { name: "Follow Open source", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(followDesign).toBeFocused();

  // Follow Design via keyboard and confirm live state + persisted prefs.
  await page.keyboard.press("Enter");
  const followingDesign = dialog.getByRole("button", { name: "Following Design", exact: true });
  await expect(followingDesign).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".topic-discovery-count")).toHaveText("1 following");
  await expect(dialog.locator(".topic-discovery-sr")).toHaveText("Following Design");
  await expect.poll(() => readPrefsInterests(page)).toEqual(["Design"]);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const triggerOne = page.getByRole("button", { name: "Topics, 1 following", exact: true });
  await expect(triggerOne).toBeFocused();
  await expect(triggerOne).toHaveAttribute("aria-expanded", "false");

  // Reload to verify persisted topic follows, browse to Design, and check inline toggle.
  await reloadPage(page);
  await expect(triggerOne).toBeVisible();
  await triggerOne.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Following Design", exact: true })).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("button", { name: "Design", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const inlineToggle = page.locator(".topic-discovery-inline").getByRole("button", { name: /(?:Follow|Following) Design/ });
  await expect(inlineToggle).toHaveAccessibleName("Following Design");
  await expect(inlineToggle).toHaveAttribute("aria-pressed", "true");
  await expectTargetSize(inlineToggle);
  await expectNoOverflow(page);

  // Unfollow Design from the Explore picker via keyboard and confirm sync with inline toggle.
  await triggerOne.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  const pickerFollowing = dialog.getByRole("button", { name: "Following Design", exact: true });
  await pickerFollowing.focus();
  await page.keyboard.press("Space");
  await expect(dialog.getByRole("button", { name: "Follow Design", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.locator(".topic-discovery-sr")).toHaveText("Unfollowed Design");
  await expect.poll(() => readPrefsInterests(page)).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(inlineToggle).toHaveAccessibleName("Follow Design");
  await expect(inlineToggle).toHaveAttribute("aria-pressed", "false");
});

test("Returning after >30m shows dismissible Catch up preserving original discussions", async ({ page }) => {
  await openPath(page, "/feed", true);

  const catchUp = page.getByRole("region", { name: "Catch up since last visit" });
  await expect(catchUp).toHaveCount(0);
  await expect.poll(async () => {
    const rec = await readCatchUp(page);
    return rec?.v === 1 && rec.lastVisit > fixtureLatestSec;
  }).toBe(true);

  // Seed a prior visit strictly before fixture times and well past the 30m away threshold.
  await page.addInitScript(({ key, lastVisit, away }) => {
    if (sessionStorage.getItem("visit-seeded")) return;
    sessionStorage.setItem("visit-seeded", "1");
    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - lastVisit < away) throw new Error("Fixture visit is not older than 30m");
    localStorage.setItem(key, JSON.stringify({ v: 1, lastVisit, dismissedUntil: 0 }));
  }, { key: catchUpKey, lastVisit: fixtureBeforeSec, away: minAwaySec });

  await reloadPage(page, true);
  await expect(catchUp).toBeVisible({ timeout: 15000 });
  await expectNoOverflow(page);

  const toggle = catchUp.locator("button.catch-up-toggle");
  const dismiss = catchUp.getByRole("button", { name: "Dismiss catch up" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toContainText(/Catch up.*new/i);
  await expect(toggle).toContainText(/grouped/i);
  await expectTargetSize(toggle);
  await expectTargetSize(dismiss);

  // Expand Catch up and grouped discussions via keyboard; confirm original discussions are preserved.
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(catchUp.getByRole("link", { name: "Long read fixture essay" })).toHaveAttribute("href", "/feed?post=1987");

  const dupToggle = catchUp.locator("button.catch-up-dup-toggle").first();
  await expect(dupToggle).toContainText(/\d+ discussions/);
  await expectTargetSize(dupToggle);
  await dupToggle.focus();
  await page.keyboard.press("Enter");
  await expect(dupToggle).toHaveAttribute("aria-expanded", "true");

  const dups = catchUp.locator("ul.catch-up-dups");
  await expect(dups).toBeVisible();
  for (const [id, title] of [
    [1000, "Fixture story 1000"],
    [1988, "Frameable fixture article"],
    [1989, "Unframeable fixture article"],
  ] as const) {
    await expect(dups.locator(`a.catch-up-dup-title[href="/feed?post=${id}"]`)).toContainText(title);
  }
  await expect(activeStories(page, "foryou").first()).toBeVisible();
  await expectNoOverflow(page);

  // Dismiss via keyboard and confirm persistence across reload.
  await dismiss.focus();
  await page.keyboard.press("Enter");
  await expect(catchUp).toHaveCount(0);
  await expect.poll(async () => {
    const rec = await readCatchUp(page);
    return rec?.v === 1 && rec.dismissedUntil >= fixtureLatestSec && rec.lastVisit >= fixtureLatestSec;
  }).toBe(true);

  await reloadPage(page, true);
  await expect(catchUp).toHaveCount(0);
  await expect(activeStories(page, "foryou").first()).toBeVisible();
});
