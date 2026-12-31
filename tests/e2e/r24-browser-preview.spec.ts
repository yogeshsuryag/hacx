import { test, expect, type Page } from '@playwright/test';

// Round 24: browser chrome matches Article; link cards show real previews;
// swipe-up to Post and back to Home never flash a loading state.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
}

async function swipeUp(page: Page, handleY: number) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 206, y: handleY }] });
    for (const dy of [20, 60, 100, 140]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: handleY - dy }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

test('compact link cards render a real preview image, not just the web icon', async ({ page }) => {
  await page.goto('/feed?post=1988');
  const card = page.locator('.story-detail .x-card-compact');
  await expect(card.locator('img')).toBeVisible({ timeout: 15000 });
  await expect(card.locator('.x-card-glyph')).toHaveCount(0);
  const box = (await card.locator('.x-card-thumb').boundingBox())!;
  expect(Math.round(box.width)).toBe(Math.round(box.height));
  await page.screenshot({ path: '/workspace/hacx-r24/shots/link-preview.png', animations: 'disabled' });
});

test('swipe-up from Article opens the post immediately, with no loading flash', async ({ page }) => {
  await openHome(page);
  await page.getByRole('tab', { name: 'Top' }).click();
  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  // Let the thread prefetch finish before the swipe-up.
  await expect.poll(async () => page.evaluate(async () => {
    const res = await fetch('/api/hn?action=thread&id=1987');
    return res.ok;
  })).toBe(true);
  await page.waitForTimeout(200);
  const handle = (await article.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await swipeUp(page, handle.y + 10);
  const detail = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(detail.locator('.story-title').first()).toHaveText('Long read fixture essay', { timeout: 2000 });
  await expect(detail.locator('.reply-skeleton, .loading, [aria-label="Loading this discussion"]')).toHaveCount(0);
});

test('swipe-up from the in-app browser opens the post immediately, with no loading flash', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  await expect.poll(async () => page.evaluate(async () => {
    const res = await fetch('/api/hn?action=thread&id=1988');
    return res.ok;
  })).toBe(true);
  await page.waitForTimeout(200);
  const handle = (await sheet.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await swipeUp(page, handle.y + 10);
  const detail = sheet.locator('.post-sheet .x-detail');
  await expect(detail.locator('.story-title').first()).toHaveText('Frameable fixture article', { timeout: 5000 });
  await expect(detail.locator('.reply-skeleton, .loading, [aria-label="Loading this discussion"]')).toHaveCount(0);
});

test('back from Post and from Article returns to Home with no loading and the same scroll', async ({ page }) => {
  await openHome(page);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(400);
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(200);
  const titles = await page.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents();
  expect(titles.length).toBeGreaterThan(3);

  await page.locator('.home-feed-pane[data-pane="current"] .story-title').nth(5).click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(400);
  await page.locator('.screen-motion[data-active="true"] button[data-back]').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible();
  await expect(page.locator('.home-feed-pane[data-pane="current"] .loading, .home-feed-pane[data-pane="current"] [aria-label="Loading Hacker News stories"]')).toHaveCount(0);
  expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(40);
  expect(await page.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents()).toEqual(titles);

  await page.getByRole('tab', { name: 'Top' }).click();
  const articleCard = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(articleCard).toBeVisible({ timeout: 15000 });
  await articleCard.scrollIntoViewIfNeeded();
  const mid = await page.evaluate(() => scrollY);
  await articleCard.click();
  await expect(page.locator('.screen-motion[data-active="true"] .x-article')).toBeVisible({ timeout: 15000 });
  await page.locator('.screen-motion[data-active="true"] button[data-back]').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible();
  await expect(page.locator('.home-feed-pane[data-pane="current"] .loading, .home-feed-pane[data-pane="current"] [aria-label="Loading Hacker News stories"]')).toHaveCount(0);
  expect(Math.abs((await page.evaluate(() => scrollY)) - mid)).toBeLessThan(40);
});

test('closing the in-app browser returns to Home with no loading and the same scroll', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  // Link previews that resolve above the fold grow their rows and the browser's
  // scroll anchoring shifts scrollY while the feed stays visually still, so
  // compare where the opened story sits in the viewport.
  const anchorTop = async () => Math.round((await page.locator('.story[data-item-id="1988"]').first().boundingBox())!.y);
  const anchorBefore = await anchorTop();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  await expect(page.locator('.mobile-nav')).toHaveCSS('visibility', 'hidden');
  await sheet.getByRole('button', { name: 'Close browser' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .loading, .home-feed-pane[data-pane="current"] [aria-label="Loading Hacker News stories"]')).toHaveCount(0);
  expect(Math.abs((await anchorTop()) - anchorBefore)).toBeLessThan(40);
});
