import { test, expect, type Page } from '@playwright/test';

// Round 27: browser island, no top gradient, collapse/expand on the post
// sheet, touch-to-reveal, and a preloaded post sliding up with replies.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Round 27 coverage is Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(300);
}

async function openBrowser(page: Page, id: number) {
  const card = page.locator(`.story[data-item-id="${id}"] .x-card`).first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  return sheet;
}

async function drag(page: Page, from: [number, number], to: [number, number], { steps = 8, release = true } = {}) {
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

test('browser view has no top gradient and shows the island bar above the post sheet', async ({ page }) => {
  await openHome(page);
  const sheet = await openBrowser(page, 1988);
  await expect(sheet.locator('.article-toprow, .article-back')).toHaveCount(0);
  await expect.poll(async () => Math.round((await sheet.locator('.web-content').boundingBox())!.y)).toBe(0);
  const island = sheet.locator('.browser-island');
  await expect(island).toBeVisible();
  await expect(island).not.toHaveClass(/is-hidden/);
  const close = sheet.getByRole('button', { name: 'Close browser' });
  const reload = sheet.getByRole('button', { name: 'Reload page' });
  const closeBox = (await close.boundingBox())!;
  const reloadBox = (await reload.boundingBox())!;
  expect(Math.round(closeBox.width)).toBe(42);
  expect(Math.round(closeBox.height)).toBe(42);
  expect(Math.round(reloadBox.width)).toBe(42);
  const peek = sheet.locator('.post-sheet');
  const peekBox = (await peek.boundingBox())!;
  const islandBox = (await island.boundingBox())!;
  expect(islandBox.y + islandBox.height).toBeLessThanOrEqual(peekBox.y + 2);
  expect(peekBox.y).toBeGreaterThan(400);
  expect(peekBox.y).toBeLessThan(915);
});

test('the domain pill opens Open in browser and Copy link', async ({ page }) => {
  await openHome(page);
  const sheet = await openBrowser(page, 1988);
  await sheet.locator('.browser-island-pill').click();
  const menu = sheet.locator('.browser-island-menu');
  await expect(menu.getByRole('menuitem', { name: /Open in browser/i })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Copy link/i })).toBeVisible();
});

test('sliding the post sheet down collapses it on the browser and the article', async ({ page }) => {
  await openHome(page);
  const sheet = await openBrowser(page, 1988);
  await expect(sheet.locator('.post-sheet .story-detail .author, .post-sheet .story-meta').first()).toBeVisible();
  const box = (await sheet.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await drag(page, [206, box.y + 8], [206, box.y + 180]);
  await expect(sheet.locator('.post-sheet')).toHaveAttribute('data-peek', 'collapsed');
  await expect(sheet.locator('.post-sheet .story-detail .author, .post-sheet .story-meta').first()).toBeHidden();
  await expect(sheet.locator('.post-sheet .story-detail .story-actions').first()).toBeVisible();
  await sheet.getByRole('button', { name: 'Close browser' }).click();
  await expect(sheet).toHaveCount(0);

  await page.getByRole('tab', { name: 'Top' }).click();
  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toBeVisible({ timeout: 15000 });
  await expect(article.locator('.article-toprow')).toBeVisible();
  await expect(article.locator('.post-sheet .story-detail .author, .post-sheet .story-meta').first()).toBeVisible();
  const aBox = (await article.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await drag(page, [206, aBox.y + 8], [206, aBox.y + 180]);
  await expect(article.locator('.post-sheet')).toHaveAttribute('data-peek', 'collapsed');
  await expect(article.locator('.post-sheet .story-detail .author, .post-sheet .story-meta').first()).toBeHidden();
});

test('in a fullscreen browser view, touching the page brings the island back', async ({ page }) => {
  await openHome(page);
  const sheet = await openBrowser(page, 1988);
  const box = (await sheet.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await drag(page, [206, box.y + 8], [206, box.y + 180]);
  await expect(sheet.locator('.post-sheet')).toHaveAttribute('data-peek', 'collapsed');
  await expect(sheet.locator('.browser-island')).toBeVisible();
  await page.waitForTimeout(2700);
  await expect(sheet.locator('.browser-island')).toHaveClass(/is-hidden/);
  await sheet.locator('.web-touch-catcher').dispatchEvent('pointerdown', { pointerId: 1, button: 0 });
  await expect(sheet.locator('.browser-island')).not.toHaveClass(/is-hidden/);
  await expect(sheet.getByRole('button', { name: 'Close browser' })).toBeVisible();
});

test('sliding the sheet up reveals already-loaded replies, then commits the Post', async ({ page }) => {
  await openHome(page);
  await page.getByRole('tab', { name: 'Top' }).click();
  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toHaveText('Long read fixture essay', { timeout: 15000 });
  const thread = article.locator('.post-sheet-thread');
  // The full Post body (story + replies heading) is already in the sheet, with
  // no loading flash — even when the fixture thread has no comment kids.
  await expect(thread.locator('.story-detail')).toBeAttached({ timeout: 15000 });
  await expect(thread.getByText(/replies/i).first()).toBeAttached();
  await expect(thread.locator('.reply-skeleton, [aria-label="Loading this discussion"]')).toHaveCount(0);

  const box = (await article.getByRole('button', { name: 'Open post' }).boundingBox())!;
  await drag(page, [206, box.y + 8], [206, Math.max(40, box.y - 280)], { steps: 16 });
  await expect(article.locator('.post-sheet')).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  await expect(article.locator('.reader-article h1')).toBeVisible();
  await expect(article.locator('.post-sheet .story-title').first()).toHaveText('Long read fixture essay', { timeout: 5000 });
  await expect(article.locator('.post-sheet .reply-skeleton, .post-sheet [aria-label="Loading this discussion"]')).toHaveCount(0);
  expect(page.url()).toMatch(/article=1987/);
});
