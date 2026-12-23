import { test, expect, type Page } from '@playwright/test';

// One-time hint for the optional Ask / Show / Jobs tabs. E2E runs are
// webdriver, so the hint only appears when a test forces it.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const hint = (page: Page) => page.locator('.home-tabs-hint');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize your tabs' });

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
}

test('the hint stays hidden in e2e unless forced', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('hacx_sessions', '5'); });
  await openHome(page);
  await page.waitForTimeout(400);
  await expect(hint(page)).toHaveCount(0);
});

test('forced hint: Add opens the customize sheet and retires the hint', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('hacx_hint_tabs_force', '1'); });
  await openHome(page);
  await expect(hint(page)).toBeVisible();
  await expect(hint(page)).toContainText('Add Show HN, Ask HN or Jobs tabs here');
  await expect(page.locator('.home-tabs-customize')).toHaveClass(/\bis-hint-glow\b/);
  await hint(page).locator('.home-tabs-hint-add').click();
  await expect(sheet(page)).toBeVisible();
  await expect(hint(page)).toHaveCount(0);
  await expect(page.locator('.home-tabs-customize')).not.toHaveClass(/\bis-hint-glow\b/);
  expect(await page.evaluate(() => localStorage.getItem('hacx_hint_tabs'))).toBe('1');
  await page.reload();
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
  await expect(hint(page)).toHaveCount(0);
});

test('forced hint: dismiss persists across reloads', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('hacx_hint_tabs_force', '1'); });
  await openHome(page);
  await expect(hint(page)).toBeVisible();
  await expect(page.locator('.home-tabs-customize')).toHaveClass(/\bis-hint-glow\b/);
  await page.getByRole('button', { name: 'Dismiss tabs hint' }).click();
  await expect(hint(page)).toHaveCount(0);
  await expect(page.locator('.home-tabs-customize')).not.toHaveClass(/\bis-hint-glow\b/);
  await page.reload();
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
  await expect(hint(page)).toHaveCount(0);
});
