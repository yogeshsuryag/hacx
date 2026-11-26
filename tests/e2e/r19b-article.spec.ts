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

test('x-article2 1:1, no cover: floating round back arrow, 26/30 title, author row, 16/26.5 body, bottom sheet with Follow', async ({ page }) => {
  const screen = await openArticle(page);
  await expect(page.locator('.reader-header, .mobile-topbar')).toHaveCount(0);
  await expect(screen.locator('.article-cover, .article-view img')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY), 'the article opens at the top').toBe(0);
  await expect.poll(async () => Math.round((await screen.locator('.article-toprow').boundingBox())!.y)).toBe(0);
  const back = (await screen.locator('.article-toprow').getByRole('button', { name: 'Back to post' }).boundingBox())!;
  const title = (await screen.locator('h1').boundingBox())!;
  expect(back.x).toBeLessThan(40);
  expect(back.y + back.height).toBeLessThanOrEqual(title.y);
  expect(Math.round(back.width)).toBe(36);
  const h1 = await screen.locator('h1').evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight, getComputedStyle(el).fontWeight]);
  expect(h1).toEqual(['26px', '30px', '800']);
  await expect(screen.locator('.article-byline').first().locator('.avatar')).toHaveCSS('width', '40px');
  await expect(screen.locator('.article-byline').first()).toContainText(/@example\.test · \w{3} \d+/);
  await expect(screen.locator('.article-byline')).toHaveCount(2);
  await expect(screen.locator('.article-byline').first()).toContainText('Ada Fixture');
  await expect(screen.locator('.reader-content h2')).toHaveText('Why the measure matters');
  expect(await screen.locator('.reader-content').evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight])).toEqual(['16px', '26.5px']);
  await expect(page.locator('.mobile-nav')).toBeHidden();
  const bar = screen.getByRole('navigation', { name: 'Article actions' });
  await expect(bar.getByRole('button', { name: 'Replies' })).toContainText('4');
  await expect(bar.getByRole('button', { name: 'Upvote' })).toContainText('128');
  // The bottom sheet: grab handle, the poster with a white Follow pill, then counts.
  await expect(bar.getByRole('button', { name: 'Open post' })).toBeVisible();
  await expect(bar.locator('.article-bar-author .avatar')).toHaveCSS('width', '48px');
  const followPill = bar.getByRole('button', { name: /^Follow / });
  await expect(followPill).toHaveText('Follow');
  await expect(followPill).toHaveCSS('height', '32px');
  await followPill.click();
  await expect(bar.getByRole('button', { name: /^Unfollow / })).toHaveText('Following');
  await expect(screen.locator('.article-visit')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(200);
  // The title scrolls under the top fade; the round back arrow and the bar stay put.
  expect((await screen.locator('h1').boundingBox())!.y).toBeLessThan(-100);
  expect(Math.round((await screen.getByRole('button', { name: 'Back to post' }).boundingBox())!.y)).toBe(10);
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

test('swiping the bottom sheet up opens the post', async ({ page }) => {
  const screen = await openArticle(page);
  await page.waitForTimeout(400);
  const handle = (await screen.getByRole('button', { name: 'Open post' }).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 206, y: handle.y + 10 }] });
    for (const dy of [20, 60, 100, 140]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: handle.y + 10 - dy }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
});

test('post detail: article card has a 3-line white excerpt, no site line; bold count; Relevant row', async ({ page }) => {
  await page.goto('/?post=1987');
  const card = page.locator('.story-detail .x-card-large');
  await expect(card.locator('.x-card-title')).toBeVisible({ timeout: 15000 });
  await expect(card.locator('.x-card-site')).toBeHidden();
  await expect(card.locator('.x-card-excerpt')).toHaveCSS('-webkit-line-clamp', '3');
  await expect(card.locator('.x-card-excerpt')).toHaveCSS('font-size', '16px');
  await expect(page.locator('.detail-timestamp b')).toHaveText('128');
  await expect(page.getByRole('button', { name: 'Sort replies' })).toHaveText('Relevant');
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
  await expect(loading.locator('.hacx-feed-spinner')).toHaveCSS('border-top-color', 'rgb(29, 155, 240)');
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
