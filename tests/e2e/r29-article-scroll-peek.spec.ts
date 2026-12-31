import { test, expect, type Page } from '@playwright/test';

// Round 29: article body scrolls without dragging the sheet; the peek is the
// top of the real Post; Post from Article matches Post from Home (one header,
// avatars, reply bar).
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Round 29 coverage is Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(250);
}

async function drag(page: Page, from: [number, number], to: [number, number], { steps = 10 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

async function openArticle(page: Page) {
  await openHome(page);
  await page.getByRole('tab', { name: 'Top' }).click();
  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  return article;
}

test('a swipe on the article body scrolls the article and leaves the sheet put', async ({ page }) => {
  const article = await openArticle(page);
  const postSheet = article.locator('.post-sheet');
  await expect(postSheet).toBeVisible();
  const before = await postSheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  const scrollBefore = await page.evaluate(() => scrollY);
  await drag(page, [206, 280], [206, 80], { steps: 12 });
  const after = await postSheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  expect(Math.abs(after - before)).toBeLessThan(8);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrollBefore + 40);
  await expect(postSheet).not.toHaveAttribute('data-peek', 'open');
});

test('the peek shows the top of the full post, and Post from Article matches Post from Home', async ({ page }) => {
  const article = await openArticle(page);
  const peek = article.locator('.post-sheet');
  await expect(peek.locator('.story-detail')).toBeVisible();
  await expect(peek.locator('.story-detail .avatar').first()).toBeVisible();
  await expect(peek.locator('.story-detail .avatar .avatar-marble svg, .story-detail .avatar img').first()).toBeAttached();
  await expect(peek.locator('.story-title').first()).toHaveText('Long read fixture essay');
  await expect(peek.locator('.x-card').first()).toBeVisible();
  await expect(peek.locator('.story-detail .story-actions').first()).toBeVisible();
  await expect(peek.locator('.article-bar-author')).toHaveCount(0);
  // Only the top of the same post is visible in the docked peek.
  const peekTop = (await peek.boundingBox())!;
  expect(peekTop.y).toBeGreaterThan(400);
  const titleBox = (await peek.locator('.story-title').first().boundingBox())!;
  expect(titleBox.y).toBeGreaterThan(peekTop.y - 2);
  expect(titleBox.y).toBeLessThan(915);

  const handle = (await article.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await drag(page, [206, handle.y + 8], [206, Math.max(40, handle.y - 280)], { steps: 16 });
  await expect(peek).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  await expect(peek.locator('.story-detail')).toHaveCount(1);
  await expect(peek.locator('.article-bar-author, .article-bar-title')).toHaveCount(0);
  await expect(peek.getByRole('button', { name: 'Open post' })).toBeHidden();
  await expect(article.getByRole('button', { name: 'Post your reply' })).toBeVisible();
  await expect(page.locator('.mobile-nav')).toBeVisible();
  await expect(peek.locator('.story-detail .avatar').first()).toBeVisible();
  await expect(peek.locator('.story-detail .avatar .avatar-marble svg, .story-detail .avatar img').first()).toBeAttached();

  await article.locator('.post-sheet-topbar.is-on .post-sheet-back').click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 5000 });

  await page.goto('/feed?post=1987');
  const post = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(post.locator('.story-title').first()).toHaveText('Long read fixture essay', { timeout: 15000 });
  await expect(post.locator('.story-detail')).toHaveCount(1);
  await expect(post.locator('.page-header')).toHaveCount(1);
  const homeAvatar = post.locator('.story-detail .avatar').first();
  await expect(homeAvatar).toBeVisible();
  await expect(homeAvatar.locator('.avatar-marble svg, img').first()).toBeAttached();
  await expect(page.getByRole('button', { name: 'Post your reply' })).toBeVisible();
});
