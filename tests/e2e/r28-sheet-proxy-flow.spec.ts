import { test, expect, type Page } from '@playwright/test';

// Round 28: in-place sheet motion (scrim, top bar, corner lock), /api/proxy
// for unframeable sites, and Home -> Post -> Browser/Article back to Post.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Round 28 coverage is Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(250);
}

async function drag(page: Page, from: [number, number], to: [number, number], { steps = 10, release = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }] });
      await page.waitForTimeout(16);
    }
    if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

test('dragging the post sheet up and down dims the live page with no route swap', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('iframe')).toBeVisible();
  const url = page.url();
  const bar = sheet.getByRole('navigation', { name: 'Article actions' });
  const box = (await bar.boundingBox())!;
  const postSheet = sheet.locator('.post-sheet');
  const scrim = sheet.locator('.post-sheet-scrim');
  const topbar = sheet.locator('.post-sheet-topbar');
  await expect(scrim).toHaveCSS('opacity', '0');

  await drag(page, [206, box.y + 10], [206, Math.max(40, box.y - 280)], { steps: 16 });
  await expect(postSheet).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  expect(page.url()).toBe(url);
  await expect(sheet.locator('iframe')).toBeVisible();
  await expect.poll(async () => Number(await scrim.evaluate(el => getComputedStyle(el).opacity))).toBeGreaterThan(0.5);
  await expect.poll(async () => Number(await topbar.evaluate(el => getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
  const radius = await postSheet.locator('.article-bar').evaluate(el => getComputedStyle(el).borderTopLeftRadius);
  expect(parseFloat(radius)).toBe(20);
  await expect(sheet.getByRole('button', { name: 'Post your reply' })).toBeVisible();

  const thread = sheet.locator('.post-sheet-thread');
  await thread.evaluate(el => { el.scrollTop = 80; el.dispatchEvent(new Event('scroll')); });
  await expect(postSheet).toHaveAttribute('data-locked', 'true');
  await expect.poll(async () => parseFloat(await postSheet.locator('.article-bar').evaluate(el => getComputedStyle(el).borderTopLeftRadius))).toBe(0);

  await thread.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  const handle = (await bar.boundingBox())!;
  await drag(page, [206, handle.y + 10], [206, Math.min(900, handle.y + 420)], { steps: 16 });
  await expect(postSheet).toHaveAttribute('data-peek', /expanded|collapsed/);
  await expect.poll(async () => Number(await scrim.evaluate(el => getComputedStyle(el).opacity))).toBeLessThan(0.15);
  expect(page.url()).toBe(url);
  await expect(sheet.locator('iframe')).toBeVisible();
});

test('an X-Frame-Options: DENY site renders live through /api/proxy', async ({ page }) => {
  const proxy = page.waitForResponse(res => res.url().includes('/api/proxy?url=') && res.status() === 200, { timeout: 20000 });
  await openHome(page);
  const card = page.locator('.story[data-item-id="1989"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const iframe = sheet.locator('iframe');
  await expect(iframe).toHaveAttribute('src', /\/api\/proxy\?url=/, { timeout: 15000 });
  const response = await proxy;
  expect(response.headers()['x-frame-options']?.toLowerCase()).toBe('sameorigin');
  expect(response.headers()['content-security-policy']).toMatch(/frame-ancestors 'self'/);
  const frame = page.frameLocator('iframe[src*="/api/proxy"]');
  await expect(frame.getByRole('heading', { name: 'Unframeable fixture page' })).toBeVisible({ timeout: 15000 });
  await expect(sheet.locator('.article-view .reader-article')).toHaveCount(0);
});

test('Home -> Post -> Browser/Article, back returns to Post, then Home', async ({ page }) => {
  await openHome(page);
  const story = page.locator('.story[data-item-id="1988"]');
  await story.scrollIntoViewIfNeeded();
  await story.getByRole('button', { name: 'Frameable fixture article' }).click();
  const post = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(post.locator('.story-title').first()).toHaveText('Frameable fixture article', { timeout: 15000 });
  expect(page.url()).toMatch(/post=1988/);

  await post.locator('.x-card').first().click();
  const browser = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(browser).toBeVisible();
  await browser.getByRole('button', { name: 'Close browser' }).click();
  await expect(browser).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"] .x-detail .story-title').first()).toHaveText('Frameable fixture article');
  expect(page.url()).toMatch(/post=1988/);

  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 5000 });
  await expect(page.locator('.screen-motion[data-active="true"][data-screen="home"] article.story').first()).toBeVisible();

  await page.getByRole('tab', { name: 'Top' }).click();
  const articleCard = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"]');
  await articleCard.scrollIntoViewIfNeeded();
  await articleCard.getByRole('button', { name: 'Long read fixture essay' }).click();
  const articlePost = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(articlePost.locator('.story-title').first()).toHaveText('Long read fixture essay', { timeout: 15000 });
  await articlePost.locator('.x-card-large').click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  await article.getByRole('button', { name: 'Back to post' }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .x-detail .story-title').first()).toHaveText('Long read fixture essay', { timeout: 5000 });
  expect(page.url()).toMatch(/post=1987/);
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 5000 });
});
