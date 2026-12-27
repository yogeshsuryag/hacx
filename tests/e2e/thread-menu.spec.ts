import { test, expect, type Locator, type Page } from "@playwright/test";

const activeScreen = '.screen-motion[data-active="true"]';
const sortTrigger = (scope: Page | Locator) =>
  scope.getByRole("button", { name: /^Sort replies/ });
const sortMenu = (scope: Page | Locator) =>
  scope.getByRole("menu", { name: "Sort replies" });

async function openThread(page: Page, id: number) {
  await page.goto(`/feed?post=${id}`);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "1");
  await expect(page.locator(`${activeScreen} .story-detail`)).toBeVisible({ timeout: 15000 });
  await expect(sortTrigger(page)).toBeVisible();
}

test("reply sort is a keyboard radio menu with wrap-around and focus return", async ({ page }) => {
  await openThread(page, 1000);
  const trigger = sortTrigger(page);
  const menu = sortMenu(page);
  const option = (name: string) => page.getByRole("menuitemradio", { name });

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(trigger).toHaveAttribute("aria-controls", /.+/);
  await expect(option("HN ranking")).toHaveAttribute("aria-checked", "true");
  await expect(option("HN ranking")).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(option("Newest")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(option("Oldest")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(option("HN ranking")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(option("Oldest")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(option("HN ranking")).toBeFocused();
  await page.keyboard.press("End");
  await expect(option("Oldest")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toHaveText("Relevant");

  // ArrowUp opens on the last option; Enter commits it and returns focus.
  await page.keyboard.press("ArrowUp");
  await expect(menu).toBeVisible();
  await expect(option("Oldest")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveText("Oldest");
  await expect(trigger).toHaveAttribute("aria-label", "Sort replies: Oldest");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");

  // Reopening focuses the current choice rather than resetting to the first row.
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(option("Oldest")).toHaveAttribute("aria-checked", "true");
  await expect(option("Oldest")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("outside press dismisses the sort menu and Tab continues from the trigger", async ({ page }) => {
  await openThread(page, 1987);
  const trigger = sortTrigger(page);
  const menu = sortMenu(page);
  const compare = page.getByRole("button", { name: "Compare notes" });
  await expect(compare).toBeEnabled();

  await trigger.click();
  await expect(menu).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "HN ranking" })).toBeFocused();

  // A press on neutral content closes the menu without pulling focus back.
  await page.locator(`${activeScreen} .page-header h1`).click();
  await expect(menu).toHaveCount(0);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).not.toBeFocused();

  // Tab leaves the menu and lands on the next control in the same row.
  await trigger.focus();
  await page.keyboard.press("Space");
  await expect(menu).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "HN ranking" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(compare).toBeFocused();
});

test("the sort menu clears its row, fits a 320px phone and offers 48px rows", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openThread(page, 1987);
  const trigger = sortTrigger(page);
  const compare = page.getByRole("button", { name: "Compare notes" });
  const row = page.locator(`${activeScreen} .section-label`);
  await expect(compare).toBeVisible();

  const [triggerBox, compareBox, rowBox] = await Promise.all([
    trigger.boundingBox(), compare.boundingBox(), row.boundingBox(),
  ]);
  expect(triggerBox && compareBox && rowBox).toBeTruthy();
  if (!triggerBox || !compareBox || !rowBox) return;
  expect(triggerBox.height).toBeGreaterThanOrEqual(44);
  expect(triggerBox.width).toBeGreaterThanOrEqual(44);
  expect(compareBox.height).toBeGreaterThanOrEqual(44);
  expect(Math.abs((triggerBox.y + triggerBox.height / 2) - (compareBox.y + compareBox.height / 2))).toBeLessThanOrEqual(1);
  expect(triggerBox.x).toBeGreaterThanOrEqual(8);

  await trigger.click();
  const menu = sortMenu(page);
  await expect(menu).toBeVisible();
  await menu.evaluate(async el => { await Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished)); });
  const menuBox = await menu.boundingBox();
  expect(menuBox).toBeTruthy();
  if (!menuBox) return;
  // The menu opens below the row instead of covering Compare notes, and stays on screen.
  expect(menuBox.y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height);
  expect(menuBox.y).toBeGreaterThanOrEqual(compareBox.y + compareBox.height);
  expect(menuBox.x).toBeGreaterThanOrEqual(8);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(320 - 8 + 0.5);
  expect(Math.abs(menuBox.x - (rowBox.x + 16))).toBeLessThanOrEqual(1);

  for (const name of ["HN ranking", "Newest", "Oldest"]) {
    const item = page.getByRole("menuitemradio", { name });
    const box = await item.boundingBox();
    expect(box).toBeTruthy();
    if (!box) return;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(await item.evaluate(el => getComputedStyle(el).fontSize)).toBe("15px");
  }
  // The checked option carries a visual mark, not just aria-checked.
  await expect(page.getByRole("menuitemradio", { name: "HN ranking" }).locator("svg")).toHaveCount(1);
  await expect(page.getByRole("menuitemradio", { name: "Newest" }).locator("svg")).toHaveCount(0);
});

test("leaving a cached post dismisses the sort menu but keeps the chosen order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/feed");
  const firstStory = page.locator(`${activeScreen} [data-pane="current"] [data-item-id="1000"] .story-title`).first();
  await expect(firstStory).toBeVisible({ timeout: 15000 });
  await firstStory.click();
  await expect(page).toHaveURL(/post=1000/);
  const detail = page.locator(`${activeScreen} .x-detail`);
  await expect(detail).toBeVisible({ timeout: 15000 });

  const trigger = sortTrigger(detail);
  await trigger.click();
  await sortMenu(detail).getByRole("menuitemradio", { name: "Oldest" }).click();
  await expect(trigger).toHaveText("Oldest");
  await expect(trigger).toHaveAttribute("aria-label", "Sort replies: Oldest");
  await expect(sortMenu(detail)).toHaveCount(0);

  // Reopen, then leave for Home. The post screen stays mounted as a cached screen.
  await trigger.click();
  await expect(sortMenu(detail)).toBeVisible();
  await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.locator(`${activeScreen}[data-screen="home"]`)).toBeVisible();
  await expect(page.locator('[data-screen="post:1000"]')).toHaveCount(1);
  await expect(page.locator('[data-screen="post:1000"] .detail-sort .popover:not(.is-exiting)')).toHaveCount(0);

  // Returning to the cached post restores the chosen order, never the open menu.
  const story = page.locator(`${activeScreen} [data-pane="current"] [data-item-id="1000"] .story-title`).first();
  await expect(story).toBeVisible();
  await story.click();
  await expect(page).toHaveURL(/post=1000/);
  const restored = page.locator(`${activeScreen} .x-detail`);
  const restoredTrigger = sortTrigger(restored);
  await expect(restoredTrigger).toHaveText("Oldest");
  await expect(restoredTrigger).toHaveAttribute("aria-label", "Sort replies: Oldest");
  await expect(restoredTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(sortMenu(restored)).toHaveCount(0);
});
