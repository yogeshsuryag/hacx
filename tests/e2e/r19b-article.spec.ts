import { test, expect } from '@playwright/test';

// Round 19b: the native Article view for long reads (x-vid-a).
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openArticle(page: import('@playwright/test').Page) {
  await page.goto('/feed?post=1987');
  const card = page.locator('.story-detail .x-card-large');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.click();
  const screen = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(screen.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  return screen;
}

test('reader uses a sticky toolbar, one real byline, a readable measure and a docked discussion', async ({ page }) => {
  const screen = await openArticle(page);
  await expect(page.locator('.reader-header, .mobile-topbar')).toHaveCount(0);
  await expect(screen.locator('.article-cover, .article-view img')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY), 'the article opens at the top').toBe(0);
  await expect.poll(async () => Math.round((await screen.locator('.article-toprow').boundingBox())!.y)).toBe(0);
  const back = (await screen.locator('.article-toprow').getByRole('button', { name: 'Back to post' }).boundingBox())!;
  const title = (await screen.locator('h1').boundingBox())!;
  expect(back.x).toBeLessThan(50);
  expect(back.y + back.height).toBeLessThanOrEqual(title.y);
  expect(Math.round(back.width)).toBe(44);
  const h1 = await screen.locator('h1').evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight, getComputedStyle(el).fontWeight]);
  expect([h1[0], h1[2]]).toEqual(['26px', '700']);
  expect(parseFloat(h1[1])).toBeCloseTo(30.68, 2);
  const byline = screen.locator('.reader-byline');
  await expect(byline).toHaveCount(1);
  await expect(byline).toContainText('Ada Fixture');
  await expect(byline).not.toContainText('@example.test');
  await expect(byline.getByRole('link')).toHaveText('example.test');
  await expect(byline).toContainText('4 min read');
  await expect(screen.locator('.reader-content h2')).toHaveText('Why the measure matters');
  await expect(screen.locator('.reader-content')).toHaveCSS('font-size', '17px');
  expect(await screen.locator('.reader-content').evaluate(el => parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(28.56, 2);
  await expect(page.locator('.mobile-nav')).toBeHidden();
  const peek = screen.locator('.post-sheet');
  await expect(peek.getByRole('button', { name: 'Open post' })).toBeVisible();
  await expect(peek.locator('.story-detail .avatar').first()).toHaveCSS('width', '40px');
  await expect(peek.locator('.story-title').first()).toHaveText('Long read fixture essay');
  await expect(peek.locator('.story-detail').getByRole('button', { name: /replies/i })).toContainText('4');
  await expect(peek.locator('.story-detail').getByRole('button', { name: 'Upvote' })).toContainText('128');
  await expect(screen.locator('.article-visit')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(200);
  await expect(screen.locator('.reader-progress')).toHaveCSS('opacity', '1');
  expect((await screen.locator('h1').boundingBox())!.y).toBeLessThan(-100);
  expect(Math.round((await screen.getByRole('button', { name: 'Back to post' }).boundingBox())!.y)).toBe(Math.round(back.y));
  const peekBox = (await peek.boundingBox())!;
  expect(peekBox.y).toBeGreaterThan(400);
  expect(peekBox.y).toBeLessThan(915);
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

test('post detail: article card has a 3-line excerpt and attribution; bold count; Relevant row', async ({ page }) => {
  await page.goto('/feed?post=1987');
  const card = page.locator('.story-detail .x-card-large');
  await expect(card).toBeVisible({ timeout: 15000 });
  await expect(card.locator('.x-card-site')).toHaveText('example.test');
  await expect(card.locator('.x-card-excerpt')).toHaveCSS('-webkit-line-clamp', '3');
  await expect(card.locator('.x-card-excerpt')).toHaveCSS('font-size', '16px');
  await expect(page.locator('.detail-timestamp b')).toHaveText('128');
  await expect(page.getByRole('button', { name: 'Sort replies' })).toHaveText('Relevant');
});

test('the back arrow returns to the post; loading shows a skeleton, not a spinner', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/reader', async route => { await gate; await route.continue(); });
  await page.goto('/feed?post=1987');
  await page.locator('.story-detail .x-card-large').click({ timeout: 15000 });
  const loading = page.locator('.screen-motion[data-active="true"] .article-loading');
  await expect(loading.locator('.article-skeleton')).toBeVisible();
  await expect(loading.locator('.hacx-feed-spinner')).toHaveCount(0);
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
    await expect(screen.locator('.post-sheet .story-detail')).toBeVisible();
  });
});

test('reader settings persist and resizing the text keeps the current paragraph in view', async ({ page }) => {
  const screen = await openArticle(page);
  const body = screen.locator('.reader-content');
  await expect(body).toBeVisible();
  const passage = body.locator('p').nth(4);
  await passage.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY));
  const open = screen.getByRole('button', { name: 'Text settings' });
  await open.click();
  await screen.getByRole('button', { name: 'Increase text size' }).click();
  await screen.getByRole('button', { name: 'Serif' }).click();
  await expect(body).toHaveCSS('font-size', '19px');
  await expect(passage).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await page.reload();
  await expect(body).toHaveCSS('font-size', '19px');
  await expect(body).toHaveCSS('font-family', /Georgia/);
});

test('reader can retry a failed load without leaving the post', async ({ page }) => {
  await page.route('**/api/reader?*', route => route.fulfill({ status: 502, json: { error: 'Article unavailable' } }), { times: 1 });
  await page.goto('/feed?view=reader&article=1987');
  const screen = page.locator('.x-article');
  await expect(screen.getByRole('alert')).toContainText('Article unavailable');
  await expect(screen.getByRole('link', { name: 'Open source' })).toBeVisible();
  await screen.getByRole('button', { name: 'Retry' }).click();
  await expect(screen.locator('.reader-content')).toBeVisible();
});

test('desktop discussion tray stays within the reader column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const screen = await openArticle(page);
  const article = (await screen.boundingBox())!;
  const sheet = (await screen.locator('.post-sheet').boundingBox())!;
  expect(Math.abs(article.x - sheet.x)).toBeLessThan(1);
  expect(Math.abs(article.width - sheet.width)).toBeLessThan(1);
});
