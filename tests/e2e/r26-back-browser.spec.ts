import { test, expect, type Page } from '@playwright/test';

// Round 26: Android/browser back from Post (opened from Article or Browser)
// returns to Home, and the in-app browser shows real content under CSP.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Round 26 coverage is Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  const response = await page.goto('/');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
  return response;
}

async function swipeUp(page: Page, handleY: number) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 206, y: handleY }] });
    for (const dy of [20, 60, 100, 160, 220, 280]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: handleY - dy }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

test('Home -> Article -> Post, then history.back(), returns to Home with the feed and scroll intact', async ({ page }) => {
  await openHome(page);
  await page.getByRole('tab', { name: 'Top' }).click();
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(300);
  const scrollBefore = await page.evaluate(() => scrollY);
  expect(scrollBefore).toBeGreaterThan(100);
  const titles = await page.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents();

  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card-large');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  expect(page.url()).toMatch(/article=1987/);

  await expect.poll(async () => page.evaluate(async () => {
    const res = await fetch('/api/hn?action=thread&id=1987');
    return res.ok;
  })).toBe(true);
  await page.waitForTimeout(200);
  const handle = (await article.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await swipeUp(page, handle.y + 10);
  await expect(page).toHaveURL(/post=1987/, { timeout: 8000 });
  expect(page.url()).not.toMatch(/view=reader/);
  const detail = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(detail.locator('.story-title').first()).toHaveText('Long read fixture essay', { timeout: 5000 });

  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 5000 });
  await expect(page.locator('.screen-motion[data-active="true"][data-screen="home"] article.story').first()).toBeVisible();
  await expect(page.getByText(/this post was not found/i)).toHaveCount(0);
  await expect(page.getByText(/this article could not be found/i)).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"] .x-article')).toHaveCount(0);
  const titlesAfter = await page.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents();
  expect(titlesAfter.slice(0, 3)).toEqual(titles.slice(0, 3));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrollBefore - 80);
});

test('Home -> Browser -> Post, then history.back(), returns to Home', async ({ page }) => {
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
  await expect(page).toHaveURL(/post=1988/, { timeout: 8000 });
  await expect(sheet).toHaveCount(0);
  const detail = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(detail.locator('.story-title').first()).toHaveText('Frameable fixture article', { timeout: 5000 });

  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 5000 });
  await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"][data-screen="home"] article.story').first()).toBeVisible();
  await expect(page.getByText(/this post was not found/i)).toHaveCount(0);
});

test('in-app browser: frameable pages load in an iframe under CSP, unframeable pages show the article', async ({ page }) => {
  const response = await openHome(page);
  const csp = response?.headers()['content-security-policy'] || '';
  expect(csp).toMatch(/frame-src/);
  expect(csp).toMatch(/https:/);
  expect(csp).toMatch(/frame-ancestors 'none'/);
  // The parent page still refuses to be framed; that must not block the iframe.
  expect(response?.headers()['x-frame-options']?.toLowerCase()).toBe('deny');

  const frameable = page.locator('.story[data-item-id="1988"] .x-card').first();
  await frameable.scrollIntoViewIfNeeded();
  await frameable.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const iframe = sheet.locator('iframe');
  await expect(iframe).toBeVisible({ timeout: 15000 });
  await expect(iframe).toHaveAttribute('src', /frame-ok/);
  await expect(iframe).toHaveClass(/is-loaded/, { timeout: 15000 });
  await expect(sheet.getByText(/this page can.t be shown here/i)).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close browser' }).click();
  await expect(sheet).toHaveCount(0);

  const blocked = page.locator('.story[data-item-id="1989"] .x-card').first();
  await blocked.scrollIntoViewIfNeeded();
  await blocked.click();
  const denied = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(denied).toBeVisible();
  await expect(denied.locator('iframe')).toHaveCount(0);
  await expect(denied.locator('.article-view .reader-article h1')).toBeVisible({ timeout: 15000 });
  await expect(denied.getByText(/this page can.t be shown here/i)).toHaveCount(0);
  await denied.locator('.browser-island-pill').click();
  await expect(denied.getByRole('menuitem', { name: /Open in browser/i })).toBeVisible();
  await expect(denied.getByRole('button', { name: 'Reader view' })).toHaveCount(0);
});
