import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await account;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

async function centre(locator: import('playwright/test').Locator) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function navButton(page: Page, label: string) {
  return page.locator('.mobile-nav').getByRole('button', { name: label });
}

function indicatorX(page: Page) {
  return page.locator('.nav-indicator').evaluate(element => {
    const transform = getComputedStyle(element).transform;
    return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
  });
}

async function touch(cdp: import('playwright-core').CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  });
}

// Small, evenly paced steps keep the measured speed below the 0.5px/ms flick
// threshold so the drag commits to the slot under the finger.
async function moveSlowly(page: Page, cdp: import('playwright-core').CDPSession, from: { x: number; y: number }, toX: number, steps: number) {
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', from.x + (toX - from.x) * i / steps, from.y);
    await page.waitForTimeout(45);
  }
}

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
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

test('drag from Home to Bookmarks previews the lens and commits on release', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    const from = await centre(navButton(page, 'Home'));
    const to = await centre(navButton(page, 'Bookmarks'));
    const slot = (await centre(navButton(page, 'Search'))).x - from.x;
    const targetSlot = Math.round((to.x - from.x) / slot);

    await touch(cdp, 'touchStart', from.x, from.y);
    await moveSlowly(page, cdp, from, from.x + (to.x - from.x) / 2, 8);
    await expect(page.locator('.mobile-nav')).toHaveClass(/nav-dragging/);
    const mid = await indicatorX(page);
    expect(mid, `indicator at ${mid} midway between ${0} and ${targetSlot * slot}`).toBeGreaterThan(4);
    expect(mid).toBeLessThan(targetSlot * slot - 4);

    await moveSlowly(page, cdp, from, to.x, 8);
    await expect(navButton(page, 'Bookmarks')).toHaveAttribute('data-preview', '');
    expect(await indicatorX(page)).toBeGreaterThan((targetSlot - 0.5) * slot);

    await touch(cdp, 'touchEnd', to.x, to.y);
    await expect(navButton(page, 'Bookmarks')).toHaveAttribute('aria-current', 'page', { timeout: 5000 });
    await expect(navButton(page, 'Home')).not.toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.mobile-nav')).not.toHaveClass(/nav-dragging/);
    await expect(page.locator('.mobile-nav button[data-preview]')).toHaveCount(0);
    await expect(page.locator('.mobile-topbar strong')).toHaveText('Bookmarks');
  } finally {
    await cdp.detach();
  }
});

test('a short vertical swipe on the nav leaves the tab alone', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    const from = await centre(navButton(page, 'Home'));
    await touch(cdp, 'touchStart', from.x, from.y);
    for (let i = 1; i <= 6; i++) {
      await touch(cdp, 'touchMove', from.x, from.y - i * 10);
      await page.waitForTimeout(16);
    }
    await expect(page.locator('.mobile-nav')).not.toHaveClass(/nav-dragging/);
    await touch(cdp, 'touchEnd', from.x, from.y - 60);
    await expect(navButton(page, 'Home')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.mobile-nav button[data-preview]')).toHaveCount(0);
  } finally {
    await cdp.detach();
  }
});

test('a tap on Search still navigates', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    const from = await centre(navButton(page, 'Search'));
    await touch(cdp, 'touchStart', from.x, from.y);
    await touch(cdp, 'touchEnd', from.x, from.y);
    await expect(navButton(page, 'Search')).toHaveAttribute('aria-current', 'page', { timeout: 5000 });
    await expect(page.locator('.mobile-topbar strong')).toHaveText('Search');
  } finally {
    await cdp.detach();
  }
});

test('a fast flick right from Home advances one slot to Search', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    const from = await centre(navButton(page, 'Home'));
    await touch(cdp, 'touchStart', from.x, from.y);
    // One short, quick move: no waits, so the release velocity is well over
    // 0.5px/ms and carries the lens one slot past the one under the finger.
    await touch(cdp, 'touchMove', from.x + 30, from.y);
    await touch(cdp, 'touchEnd', from.x + 30, from.y);
    await expect(navButton(page, 'Search')).toHaveAttribute('aria-current', 'page', { timeout: 5000 });
    await expect(navButton(page, 'Home')).not.toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.mobile-nav')).not.toHaveClass(/nav-dragging/);
  } finally {
    await cdp.detach();
  }
});
