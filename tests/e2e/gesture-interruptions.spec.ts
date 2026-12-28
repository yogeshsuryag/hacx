import { test, expect, type Page, type CDPSession } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  externalHnRequests.length = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) {
      externalHnRequests.push(url.href);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(300);
}

async function centre(locator: import('playwright/test').Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function navButton(page: Page, label: string) {
  return page.locator('.mobile-nav').getByRole('button', { name: label, exact: true });
}

async function drag(
  page: Page,
  cdp: CDPSession,
  from: [number, number],
  to: [number, number],
  { steps = 10, end = 'touchEnd' as 'touchEnd' | 'touchCancel' | 'none' } = {},
) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }],
    });
    await page.waitForTimeout(16);
  }
  if (end === 'touchEnd') await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else if (end === 'touchCancel') await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
}

test('canceled and off-bar nav drags leave no stuck state and keep dragging/tapping usable', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    const home = await centre(navButton(page, 'Home'));
    const bookmarks = await centre(navButton(page, 'Bookmarks'));
    const nav = page.locator('.mobile-nav');

    // Touch cancel mid-drag clears dragging styles and preview without navigating.
    await drag(page, cdp, [home.x, home.y], [bookmarks.x, home.y], { steps: 8, end: 'touchCancel' });
    await expect(nav).not.toHaveClass(/nav-dragging/);
    await expect(nav.locator('button[data-preview]')).toHaveCount(0);
    await expect.poll(() => nav.evaluate(el => ({
      x: el.style.getPropertyValue('--nav-drag-x'),
      stretch: el.style.getPropertyValue('--nav-drag-stretch'),
    }))).toEqual({ x: '', stretch: '' });
    await expect(navButton(page, 'Home')).toHaveAttribute('aria-current', 'page');

    // Lifting off the nav bar before horizontal capture must not freeze future drags.
    const scrolling = page.evaluate(() => new Promise<void>(resolve =>
      document.addEventListener('scrollend', () => resolve(), { once: true })));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: home.x, y: home.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: home.x, y: home.y - 120 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(nav).not.toHaveClass(/nav-dragging/);

    // A vertical swipe scrolls the document and can collapse the bottom bar.
    // Bring it back before aiming the next gesture at the same coordinates.
    await scrolling;
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
    await expect.poll(async () => Math.abs((await centre(navButton(page, 'Home'))).y - home.y)).toBeLessThan(1);
    // Release at rest on Bookmarks. A quick flick deliberately continues one more tab.
    const start = await centre(navButton(page, 'Home'));
    const target = await centre(navButton(page, 'Bookmarks'));
    await drag(page, cdp, [start.x, start.y], [target.x, target.y], { steps: 10, end: 'none' });
    await expect(navButton(page, 'Bookmarks')).toHaveAttribute('data-preview', '');
    await expect(nav).toHaveClass(/nav-dragging/);
    await page.waitForTimeout(250);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(navButton(page, 'Bookmarks')).toHaveAttribute('aria-current', 'page', { timeout: 5000 });
    await expect(nav).not.toHaveClass(/nav-dragging/);
    await expect(nav.locator('button[data-preview]')).toHaveCount(0);
  } finally {
    await cdp.detach();
  }
});

test('TabPager touchCancel mid-swipe restores panel cleanly and clears paging state', async ({ page }) => {
  await page.goto('/feed?view=explore');
  const topics = page.getByRole('tablist', { name: 'Explore topics' });
  const pager = page.locator('.screen-motion[data-active="true"] .tab-pager').first();
  await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
  await expect(pager.locator('[data-pane="next"]')).toHaveCount(1);
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, [360, 600], [100, 600], { steps: 10, end: 'touchCancel' });
    await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => pager.evaluate(el => ({
      paging: el.getAttribute('data-paging'),
      hasTransform: [...el.querySelectorAll<HTMLElement>(':scope > .tab-pager-panel')].some(p => p.style.transform !== ''),
    }))).toEqual({
      paging: null,
      hasTransform: false,
    });

    // Returning to dx=0 and canceling must not leave any stale transform or wrong side panel.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 600 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: 600 }] });
    await page.waitForTimeout(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 290, y: 600 }] });
    await page.waitForTimeout(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => pager.getAttribute('data-paging')).toBeNull();

    // Tapping right after cancel still works immediately.
    await topics.getByRole('tab', { name: 'Trending' }).click();
    await expect(topics.getByRole('tab', { name: 'Trending' })).toHaveAttribute('aria-selected', 'true');
  } finally {
    await cdp.detach();
  }
});

test('PostSheet touchCancel and short rebound restore the starting peek without committing', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const dialog = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(dialog).toBeVisible();
  const handle = dialog.getByRole('button', { name: 'Open post' });
  await handle.click({ trial: true });
  const postSheet = dialog.locator('.post-sheet');
  const box = (await handle.boundingBox())!;
  const restingY = await postSheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  const cdp = await page.context().newCDPSession(page);
  try {
    // Cancel well past the open threshold: sheet must spring back to expanded, not open.
    await drag(page, cdp, [206, box.y + 10], [206, Math.max(40, box.y - 280)], { steps: 12, end: 'touchCancel' });
    await expect(postSheet).toHaveAttribute('data-peek', 'expanded');
    await expect.poll(async () => Math.abs(
      await postSheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42) - restingY,
    )).toBeLessThanOrEqual(2);

    // Move past slop then return within 10px of origin: must snap back cleanly to exact origin.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 206, y: box.y + 10 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: box.y - 30 }] });
    await page.waitForTimeout(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 206, y: box.y + 16 }] });
    await page.waitForTimeout(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(postSheet).toHaveAttribute('data-peek', 'expanded');
    await expect.poll(async () => Math.abs(
      await postSheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42) - restingY,
    )).toBeLessThanOrEqual(2);

    // Tapping the handle afterwards still opens cleanly.
    await handle.click();
    await expect(postSheet).toHaveAttribute('data-peek', 'open');
  } finally {
    await cdp.detach();
  }
});
