import { test, expect } from '@playwright/test';

// Round 19b: the native Article view for long reads (x-vid-a).
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openArticle(page: import('@playwright/test').Page) {
  await page.goto('/?post=1987');
  const card = page.locator('.story-detail .x-card-large');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.click();
  const screen = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(screen.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  return screen;
}

test('no cover banner: back arrow in a plain top row, then a big title, author row twice, sticky engagement bar', async ({ page }) => {
  const screen = await openArticle(page);
  await expect(page.locator('.reader-header, .mobile-topbar')).toHaveCount(0);
  await expect(screen.locator('.article-cover, .article-view img')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY), 'the article opens at the top').toBe(0);
  await expect.poll(async () => Math.round((await screen.locator('.article-toprow').boundingBox())!.y)).toBe(0);
  const back = (await screen.locator('.article-toprow').getByRole('button', { name: 'Back to post' }).boundingBox())!;
  const title = (await screen.locator('h1').boundingBox())!;
  expect(back.x).toBeLessThan(40);
  expect(back.y + back.height).toBeLessThanOrEqual(title.y);
  expect(parseFloat(await screen.locator('h1').evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(28);
  await expect(screen.locator('.article-byline')).toHaveCount(2);
  await expect(screen.locator('.article-byline').first()).toContainText('Ada Fixture');
  await expect(screen.locator('.reader-content h2')).toHaveText('Why the measure matters');
  expect(await screen.locator('.reader-content').evaluate(el => parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(1.5);
  await expect(page.locator('.mobile-nav')).toBeHidden();
  const bar = screen.getByRole('navigation', { name: 'Article actions' });
  await expect(bar.getByRole('button', { name: 'Replies' })).toContainText('4');
  await expect(bar.getByRole('button', { name: 'Upvote' })).toContainText('128');
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(200);
  // The top row scrolls away with the content; the bar stays at the bottom.
  expect((await screen.locator('.article-toprow').boundingBox())!.y).toBeLessThan(-100);
  const barBox = (await bar.boundingBox())!;
  expect(Math.round(barBox.y + barBox.height)).toBe(915);
});

test('a left-edge swipe closes the article back to the post', async ({ page }) => {
  await openArticle(page);
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 500 }] });
    for (const x of [40, 120, 200, 280, 330]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 502 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
  await expect(page.locator('.screen-motion[data-active="true"] .x-article')).toHaveCount(0);
});

test('the back arrow returns to the post; loading shows a black screen with a spinner', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/reader', async route => { await gate; await route.continue(); });
  await page.goto('/?post=1987');
  await page.locator('.story-detail .x-card-large').click({ timeout: 15000 });
  const loading = page.locator('.screen-motion[data-active="true"] .article-loading');
  await expect(loading.locator('.hacx-feed-spinner')).toBeVisible();
  expect(await loading.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 0, 0)');
  release();
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Back to post' }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
  test('the Article view opens in the centre column', async ({ page }) => {
    const screen = await openArticle(page);
    const box = (await screen.boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(700);
    await expect(screen.getByRole('navigation', { name: 'Article actions' })).toBeVisible();
  });
});
