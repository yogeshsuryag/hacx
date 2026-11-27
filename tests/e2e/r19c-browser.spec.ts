import { test, expect, type Page } from '@playwright/test';

// Round 24: the in-app browser uses the same Article chrome (round back
// button + X-style bottom bar) and no longer has a reading-mode toggle.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openSheet(page: Page, id: number) {
  await page.goto(`/?post=${id}`);
  const card = page.locator('.story-detail .x-card');
  await expect(card.locator('.x-card-title')).toContainText('fixture page', { timeout: 15000 });
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  return sheet;
}

test('Article chrome: round back button, X-style bottom bar, no reader toggle or old pill', async ({ page }) => {
  const sheet = await openSheet(page, 1988);
  await expect(sheet.locator('.web-topbar, .web-pill, .web-post')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Reader view' })).toHaveCount(0);
  await expect.poll(async () => Math.round((await sheet.locator('.web-content').boundingBox())!.y)).toBe(0);
  await expect(sheet.locator('.article-toprow')).toHaveCount(0);
  const close = sheet.getByRole('button', { name: 'Close browser' });
  await expect(close).toBeVisible();
  const closeBox = (await close.boundingBox())!;
  expect(Math.round(closeBox.width)).toBe(42);
  expect(Math.round(closeBox.height)).toBe(42);
  await expect(sheet.locator('.browser-island')).toBeVisible();
  const bar = sheet.getByRole('navigation', { name: 'Article actions' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Open post' })).toBeVisible();
  await expect(bar.getByRole('button', { name: /^Follow / })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Replies' })).toContainText('3');
  await expect(bar.getByRole('link', { name: 'Open original' })).toBeVisible();
  const barBox = (await bar.boundingBox())!;
  expect(Math.round(barBox.y + barBox.height)).toBe(915);
  await expect(sheet.locator('iframe')).toHaveAttribute('src', /frame-ok/);
  await page.screenshot({ path: '/workspace/hacx-r24/shots/browser-chrome.png', animations: 'disabled' });
  await bar.getByRole('button', { name: 'Open post' }).click();
  await expect(page).toHaveURL(/post=1988/, { timeout: 8000 });
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
});

test('an unframeable page renders the article in the sheet, with Open in browser and no reader toggle', async ({ page }) => {
  const sheet = await openSheet(page, 1989);
  await expect(sheet.locator('iframe')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Reader view' })).toHaveCount(0);
  await expect(sheet.locator('.article-view .reader-article h1')).toBeVisible({ timeout: 15000 });
  await sheet.locator('.browser-island-pill').click();
  await expect(sheet.getByRole('menuitem', { name: /Open in browser/i })).toBeVisible();
  await expect(sheet.getByRole('navigation', { name: 'Article actions' })).toBeVisible();
});

test('drag down dismisses: the sheet scales down with rounded corners, the backdrop fades, release slides it off', async ({ page }) => {
  const sheet = await openSheet(page, 1989);
  await expect(sheet.locator('.browser-island')).toBeVisible();
  await page.waitForTimeout(350);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 8 }] });
    for (const y of [40, 80, 140, 220, 320]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y }] });
    const mid = await sheet.evaluate(el => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { scale: m.a, y: m.f, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), drag: Number(getComputedStyle(el.parentElement!).getPropertyValue('--web-drag')) };
    });
    expect(mid.y).toBeGreaterThan(150);
    expect(mid.scale).toBeLessThan(1);
    expect(mid.scale).toBeGreaterThan(0.9);
    expect(mid.radius).toBe(16);
    expect(mid.drag).toBeGreaterThan(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
  await expect(sheet).toHaveCount(0);
});

test('while loading: a black screen with a spinner', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/frame', async route => { await gate; await route.continue(); });
  const sheet = await openSheet(page, 1988);
  const loading = sheet.locator('.web-loading');
  await expect(loading.locator('.hacx-feed-spinner')).toBeVisible();
  expect(await loading.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 0, 0)');
  release();
  await expect(sheet.locator('iframe.is-loaded')).toBeVisible();
  await expect(loading).toHaveCount(0);
});
