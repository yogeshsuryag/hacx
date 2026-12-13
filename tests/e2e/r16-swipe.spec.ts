import { test, expect, type Page, type CDPSession } from '@playwright/test';

// Round 16: sideways swipes between tabs on Home (For you / Latest / Top, with
// rubber-banded edges), Explore topics and Profile, driven by CDP touches.
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
  await page.addInitScript(() => localStorage.setItem('hacx-home-tabs', JSON.stringify(['foryou', 'new', 'top'])));
});

async function touchSwipe(page: Page, cdp: CDPSession, x0: number, x1: number, y0 = 520, y1 = y0, mid?: () => Promise<void>) {
  const steps = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps }] });
    await page.waitForTimeout(16);
    if (i === steps && mid) await mid();
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const homeTab = (page: Page) => page.locator('.screen-motion[data-active="true"] .home-feed-tabs [role="tab"][aria-selected="true"]');
const currentPaneX = (page: Page) => page.locator('.screen-motion[data-active="true"] .home-feed-pane[data-pane="current"]').evaluate(el => {
  const t = getComputedStyle(el).transform; return t === 'none' ? 0 : new DOMMatrixReadOnly(t).m41;
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.home-feed-pages [data-pane="next"]')).toHaveCount(1);
}

test('Home: swipe left walks For you → Latest → Top, right walks back, both edges rubber-band', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  await expect(homeTab(page)).toHaveText('For you');

  // First tab, swipe right (r21, X app): the pane follows with resistance
  // and, on release, the side drawer opens; the tab stays.
  await touchSwipe(page, cdp, 80, 330, 520, 520, async () => {
    const x = await currentPaneX(page);
    expect(x).toBeGreaterThan(10);
    expect(x).toBeLessThan(64);
  });
  await expect(page.locator('.side-drawer-layer.is-open')).toBeVisible();
  await expect(homeTab(page)).toHaveText('For you');
  await expect.poll(() => currentPaneX(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.side-drawer-layer')).toHaveCount(0);

  for (const [label, feed] of [['Latest', 'new'], ['Top', 'top']]) {
    await touchSwipe(page, cdp, 340, 60);
    await expect(homeTab(page)).toHaveText(label);
    await expect(page).toHaveURL(new RegExp(`feed=${feed}`));
    await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  }

  // Last tab (Top), swipe left: rubber band, stays on Top.
  await touchSwipe(page, cdp, 340, 90, 520, 520, async () => {
    const x = await currentPaneX(page);
    expect(x).toBeLessThan(-10);
    expect(x).toBeGreaterThan(-64);
  });
  await expect(homeTab(page)).toHaveText('Top');
  await expect.poll(() => currentPaneX(page)).toBe(0);

  for (const label of ['Latest', 'For you']) {
    await expect(page.locator('.home-feed-pages [data-pane="prev"]')).toHaveCount(1);
    await touchSwipe(page, cdp, 60, 340);
    await expect(homeTab(page)).toHaveText(label);
  }
  // The underline ends under the selected label.
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs');
  const [tabBox, lineBox] = await Promise.all([homeTab(page).locator('.tab-label').boundingBox(), strip.locator('.tab-indicator').boundingBox()]);
  expect(Math.abs((tabBox!.x + tabBox!.width / 2) - (lineBox!.x + lineBox!.width / 2))).toBeLessThan(3);
});

test('Home: a mostly vertical drag scrolls and never switches tabs', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  await touchSwipe(page, cdp, 200, 250, 760, 360);
  await page.waitForTimeout(400);
  await expect(homeTab(page)).toHaveText('For you');
});

test('Home: a sideways drag inside the in-app browser never pages the feed underneath', async ({ page }) => {
  await openHome(page);
  const link = page.locator('.story[data-item-id="1989"] .x-card').first();
  await link.scrollIntoViewIfNeeded();
  await link.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  await touchSwipe(page, cdp, 340, 60, 600, 600);
  await expect(page.locator('.main-column')).not.toHaveClass(/home-swiping/);
  await sheet.getByRole('button', { name: 'Close browser' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(homeTab(page)).toHaveText('For you');
  await expect.poll(() => currentPaneX(page)).toBe(0);
});

test('Home: a sideways drag on an open post menu sheet never pages the feed', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-feed-pane[data-pane="current"] article.story').first().getByRole('button', { name: 'Post options' }).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await touchSwipe(page, cdp, 340, 60, box.y + box.height / 2, box.y + box.height / 2);
  await page.keyboard.press('Escape');
  await expect(homeTab(page)).toHaveText('For you');
});

test('Home: from a middle tab only the neighbour being paged in is revealed (no double exposure)', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  await touchSwipe(page, cdp, 340, 60);
  await expect(homeTab(page)).toHaveText('Latest');
  await expect(page.locator('.home-feed-pages [data-pane="prev"]')).toHaveCount(1);
  await expect(page.locator('.home-feed-pages [data-pane="next"]')).toHaveCount(1);
  const vis = (pane: string) => page.locator(`.screen-motion[data-active="true"] .home-feed-pane[data-pane="${pane}"]`).evaluate(el => getComputedStyle(el).visibility);
  await touchSwipe(page, cdp, 340, 200, 520, 520, async () => {
    expect(await vis('next')).toBe('visible');
    expect(await vis('prev')).toBe('hidden');
  });
  await expect(homeTab(page)).toHaveText('Top');
  await touchSwipe(page, cdp, 60, 340);
  await expect(homeTab(page)).toHaveText('Latest');
  await expect(page.locator('.home-feed-pages [data-pane="next"]')).toHaveCount(1);
  await touchSwipe(page, cdp, 60, 200, 520, 520, async () => {
    expect(await vis('prev')).toBe('visible');
    expect(await vis('next')).toBe('hidden');
  });
  await expect(homeTab(page)).toHaveText('For you');
});
