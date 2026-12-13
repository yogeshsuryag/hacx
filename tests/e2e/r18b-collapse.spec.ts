import { test, expect, type Page } from '@playwright/test';

// Round 18b: X's scroll chrome on phones. Home: top bar off, tabs stuck at the
// top, nav off the bottom, FAB dropped. Post: header off, nav collapses to a
// Home circle with the reply bar beside it in the same row. Up reverses.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const box = (page: Page, sel: string) => page.locator(sel).filter({ visible: true }).first().boundingBox();
// Stepped programmatic scroll (mouse.wheel is unreliable under load here).
async function scroll(page: Page, dy: number, n: number) {
  for (let i = 0; i < n; i++) { await page.evaluate(d => window.scrollBy(0, d), dy); await page.waitForTimeout(40); }
  await page.waitForTimeout(450);
}

test('home: tabs stick at the top, the bar leaves, the nav squeezes to the Home circle on the left (X app); scrolling up restores them', async ({ page }) => {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await account;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).nth(5)).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(300);
  await scroll(page, 120, 6);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  const tabs = (await box(page, '.screen-motion[data-active="true"] .home-feed-tabs'))!;
  expect(Math.round(tabs.y)).toBe(0);
  expect((await box(page, '.mobile-topbar'))!.y).toBeLessThan(-40);
  await page.waitForTimeout(300);
  const home = (await box(page, '.mobile-nav button[aria-label="Home"]'))!;
  expect(home.x).toBeLessThan(80);
  expect(home.y).toBeGreaterThan(800);
  expect(home.y + home.height).toBeLessThanOrEqual(915);
  expect((await box(page, 'button.mobile-compose'))!.y).toBeGreaterThan(820);
  await scroll(page, -60, 1);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
  expect(Math.round((await box(page, '.mobile-nav'))!.y)).toBeLessThan(915 - 58);
  expect(Math.round((await box(page, '.screen-motion[data-active="true"] .home-feed-tabs'))!.y)).toBe(44);
});

test('post: header slides off; the reply bar joins the collapsed Home circle in the nav row', async ({ page }) => {
  await page.goto('/feed?post=1000');
  await expect(page.locator('.reply-prompt')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(800);
  const pill0 = (await box(page, '.reply-prompt'))!;
  await scroll(page, 120, 6);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  const header = (await box(page, '.screen-motion[data-active="true"] .x-detail .page-header'))!;
  expect(header.y + header.height).toBeLessThanOrEqual(1);
  const pill = (await box(page, '.reply-prompt'))!;
  const home = (await box(page, '.mobile-nav button:first-of-type'))!;
  expect(pill.y).toBeGreaterThan(pill0.y + 40);
  expect(Math.abs((pill.y + pill.height / 2) - (home.y + home.height / 2))).toBeLessThan(6);
  expect(pill.x).toBeGreaterThan(home.x + home.width / 2 + 24); // right of the 48px circle
  await expect(page.locator('.mobile-nav button:first-of-type')).toHaveCSS('opacity', '1');
  await scroll(page, -60, 1);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
  expect(Math.round((await box(page, '.reply-prompt'))!.y)).toBe(Math.round(pill0.y));
});
