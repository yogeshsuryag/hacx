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
  await page.goto('/feed');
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
  const box = (await sheet.getByRole('button', { name: 'Open post' }).boundingBox())!;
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
  const radius = await postSheet.evaluate(el => getComputedStyle(el).borderTopLeftRadius);
  expect(parseFloat(radius)).toBe(24);
  await expect(sheet.getByRole('button', { name: 'Post your reply' })).toBeVisible();

  const thread = sheet.locator('.post-sheet-thread');
  await thread.evaluate(el => { el.scrollTop = 80; el.dispatchEvent(new Event('scroll')); });
  await expect(postSheet).toHaveAttribute('data-locked', 'true');
  await expect.poll(async () => parseFloat(await postSheet.evaluate(el => getComputedStyle(el).borderTopLeftRadius))).toBe(0);

  await thread.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')); });
  const openBox = (await postSheet.boundingBox())!;
  await drag(page, [206, openBox.y + 24], [206, Math.min(900, openBox.y + 420)], { steps: 16 });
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

test('hidden Home neighbour panes do not eagerly fetch /api/preview until active', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hacx-preferences', JSON.stringify({ compact: false })));
  const lazyPreviews: number[] = [];
  await page.route('**/api/hn?feed=new*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      items: [
        { id: 77001, type: 'story', by: 'fixture', title: 'Hidden neighbour story 1', score: 12, descendants: 0, time: 1710000000, url: 'https://example.test/lazy-new-1' },
        { id: 77002, type: 'story', by: 'fixture', title: 'Hidden neighbour story 2', score: 11, descendants: 0, time: 1709999999, url: 'https://example.test/lazy-new-2' },
      ],
      more: false,
    }),
  }));
  await page.route('**/api/preview?id=*', route => {
    const id = Number(new URL(route.request().url()).searchParams.get('id'));
    if (id === 77001 || id === 77002) {
      lazyPreviews.push(id);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ kind: 'link', url: `https://example.test/lazy-new-${id === 77001 ? 1 : 2}`, site: 'example.test', title: `Lazy resolved ${id}` }),
      });
    }
    return route.continue();
  });

  await openHome(page);
  // Allow HomeFeed's 800ms neighboursReady timer and background Latest pane fetch to complete.
  await expect(page.locator('.home-feed-pane[data-pane="next"] .story[data-item-id="77001"] .x-card')).toBeAttached({ timeout: 5000 });
  await page.waitForTimeout(300);
  expect(lazyPreviews, 'inactive Latest neighbour must not fire /api/preview while For you is active').toEqual([]);

  await page.getByRole('tab', { name: 'New' }).click();
  await expect.poll(() => lazyPreviews.slice().sort()).toEqual([77001, 77002]);
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="77001"] .x-card-title')).toHaveText('Lazy resolved 77001');
});

test('proxied pages keep running storage/history scripts and failed proxies open directly in browser', async ({ page }) => {
  await page.route('**/api/proxy?url=*', async route => {
    const res = await route.fetch();
    let html = await res.text();
    html = html.replace('</body>', '<script>localStorage.setItem("k","1");sessionStorage.setItem("s","2");document.cookie="c=3";history.replaceState({},"","/x");document.body.setAttribute("data-shim-ok",localStorage.getItem("k")||"0");</script></body>');
    await route.fulfill({ response: res, body: html });
  });

  await openHome(page);
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  const card1989 = page.locator('.story[data-item-id="1989"] .x-card').first();
  await card1989.scrollIntoViewIfNeeded();
  await card1989.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const frame = page.frameLocator('iframe[src*="/api/proxy"]');
  await expect(frame.locator('body')).toHaveAttribute('data-shim-ok', '1', { timeout: 15000 });
  expect(errors).toEqual([]);
  await sheet.getByRole('button', { name: 'Close browser' }).click();
  await expect(sheet).toHaveCount(0);

  // When a site fails upstream in /api/frame, WebSheet directly opens the link externally and closes.
  const openCalls: string[] = [];
  await page.evaluate(() => {
    const origOpen = window.open;
    window.open = ((url?: string | URL, target?: string, features?: string) => {
      (window as unknown as { __openedUrls?: string[] }).__openedUrls = [...((window as unknown as { __openedUrls?: string[] }).__openedUrls || []), String(url || '')];
      return origOpen.call(window, url, target, features);
    }) as typeof window.open;
  });
  await page.route('**/api/frame?id=1988', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ url: 'https://example.test/blocked', finalUrl: 'https://example.test/blocked', frameable: false, reason: 'challenge' }),
  }));
  const card1988 = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card1988.scrollIntoViewIfNeeded();
  const popupPromise = page.waitForEvent('popup');
  await card1988.click();
  const popup = await popupPromise;
  await popup.close();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __openedUrls?: string[] }).__openedUrls || [])).toContain('https://example.test/blocked');
  await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);

  // When /api/proxy itself fails (e.g. non-HTML / challenge), its bridge posts hacx-proxy-failed and directly opens externally.
  await page.route('**/api/proxy?url=*', route => route.fulfill({
    status: 502,
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><html><head><script>window.parent.postMessage({type:"hacx-proxy-failed",reason:"unavailable"},"*");</script></head><body></body></html>',
  }));
  const proxyPopupPromise = page.waitForEvent('popup');
  await card1989.click();
  const proxyPopup = await proxyPopupPromise;
  await proxyPopup.close();
  await expect.poll(() => page.evaluate(() => ((window as unknown as { __openedUrls?: string[] }).__openedUrls || []).length)).toBeGreaterThanOrEqual(2);
  await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);
  void openCalls;
});
