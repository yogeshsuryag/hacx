import { test, expect } from '@playwright/test';

async function openApp(page: import('@playwright/test').Page) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await account;
}

type Box = { x: number; y: number; width: number; height: number; bottom: number };

function box(page: import('@playwright/test').Page, selector: string) {
  return page.locator(selector).first().evaluate((el): Box => {
    const rect = el.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, bottom: rect.bottom };
  });
}

function backgroundAlpha(color: string) {
  if (!color.startsWith('rgba')) return 1;
  return parseFloat(color.slice(color.lastIndexOf(',') + 1));
}

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`X desktop columns and centring at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page);

    const shell = await box(page, '.app-shell');
    const nav = await box(page, '.sidebar');
    const main = await box(page, '.main-column');
    const rail = await box(page, '.right-rail');

    expect(Math.abs(nav.width - 275)).toBeLessThanOrEqual(2);
    expect(Math.abs(main.width - 600)).toBeLessThanOrEqual(2);
    expect(rail.width).toBeGreaterThanOrEqual(320);

    const leftGap = shell.x;
    const rightGap = width - (shell.x + shell.width);
    expect(Math.abs(leftGap - rightGap)).toBeLessThanOrEqual(2);
  });
}

test('desktop header and Home tabs stay one opaque sticky unit after scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);

  const header = page.locator('.screen-motion[data-active="true"] .page-header').first();
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs').first();
  await expect(strip).toBeVisible();

  // Stepped programmatic scroll fires the same scroll events as a real wheel.
  for (let i = 0; i < 9; i++) {
    await page.evaluate(() => window.scrollBy(0, 100));
    await page.waitForTimeout(30);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(900);

  const headerBox = await box(page, '.screen-motion[data-active="true"] .page-header');
  const stripBox = await box(page, '.screen-motion[data-active="true"] .home-feed-tabs');
  expect(Math.abs(headerBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(stripBox.y - headerBox.bottom)).toBeLessThanOrEqual(1);

  const transform = await header.evaluate(el => getComputedStyle(el).transform);
  expect(transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);

  const stripColor = await strip.evaluate(el => getComputedStyle(el).backgroundColor);
  const headerColor = await header.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(backgroundAlpha(stripColor)).toBeGreaterThanOrEqual(0.6);
  expect(backgroundAlpha(headerColor)).toBeGreaterThanOrEqual(0.6);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`mobile Explore does not hide the Home logo after returning (${scheme})`, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);

    const logo = page.locator('.mobile-topbar .hacx-mark');
    await expect(logo).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
    await nav.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.locator('.screen-motion[data-active="true"] .explore-screen')).toBeVisible();
    await nav.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(logo).toBeVisible();
  });
}
