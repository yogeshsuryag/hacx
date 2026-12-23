import { test, expect, type Page, type Locator } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
}

test.beforeEach(async ({ page }) => {
  externalHnRequests.length = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) {
      externalHnRequests.push(url.href);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await page.setViewportSize({ width: 412, height: 915 });
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

async function dragSheetDown(page: Page, sheet: Locator) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const box = await sheet.boundingBox();
    expect(box).toBeTruthy();
    const x = box!.x + box!.width / 2;
    const y = box!.y + 16;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + Math.round(box!.height * 0.6) }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(sheet).toHaveCount(0, { timeout: 600 });
  } finally {
    await cdp.detach();
  }
}

test('the customize-tabs sheet plays an exit, then drag-dismisses', async ({ page }) => {
  await openApp(page);
  const trigger = page.getByRole('button', { name: 'Customize your tabs' });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Customize your tabs' });
  await expect(sheet).toBeVisible();

  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveClass(/is-closing/);
  await expect(sheet).toHaveCount(0, { timeout: 600 });
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(sheet).toBeVisible();
  await dragSheetDown(page, sheet);
});

test('the search-filters sheet fades its dim, plays an exit, then drag-dismisses', async ({ page }) => {
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const trigger = page.getByRole('button', { name: 'Search filters' });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Search filters' });
  await expect(sheet).toBeVisible();
  await expect(page.locator('.menu-sheet-backdrop')).toHaveCSS('animation-name', 'sheet-backdrop-in');

  await sheet.getByRole('button', { name: 'Close filters' }).click();
  await expect(sheet).toHaveClass(/is-closing/);
  await expect(sheet).toHaveCount(0, { timeout: 600 });
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(sheet).toBeVisible();
  await dragSheetDown(page, sheet);
});
