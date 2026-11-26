import { test, expect, type Page, type CDPSession } from '@playwright/test';

// Round 21 (t151u/t152u): real touch gestures (CDP touches) and the motion
// polish: back swipe from mid-screen, first-tab swipe opens the drawer, the
// in-app browser drags down to dismiss, the article sheet tracks the finger,
// Home collapses to a left circle, only the logo arrow glimmers.
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function drag(page: Page, cdp: CDPSession, from: [number, number], to: [number, number], { steps = 10, release = true } = {}) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }] });
    await page.waitForTimeout(16);
  }
  if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function openHome(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
}

test('Home tabs follow a touch swipe and settle on the next tab', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  const tab = page.locator('.screen-motion[data-active="true"] .home-feed-tabs [role="tab"][aria-selected="true"]');
  const first = await tab.textContent();
  await drag(page, cdp, [330, 520], [80, 524]);
  await expect(tab).not.toHaveText(first!);
});

test('a back swipe works from the middle of a post, not only the screen edge', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [150, 500], [380, 506]);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
});

test('a vertical drag on a post never turns into a back swipe', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [150, 600], [190, 300]);
  await page.waitForTimeout(400);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
});

test('swiping right on the first Home tab slides the drawer in from the edge', async ({ page }) => {
  await openHome(page);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [80, 520], [330, 524]);
  const drawer = page.locator('.side-drawer-layer.is-open .side-drawer');
  await expect(drawer).toBeVisible();
  await expect.poll(() => drawer.evaluate(el => Math.round(el.getBoundingClientRect().x))).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.side-drawer-layer')).toHaveCount(0);
});

test('the drawer enters with a slide (starting off-screen), not a pop', async ({ page }) => {
  await openHome(page);
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  const x = await page.locator('.side-drawer').evaluate(el => el.getBoundingClientRect().x);
  expect(x).toBeLessThan(0);
  await expect.poll(() => page.locator('.side-drawer').evaluate(el => Math.round(el.getBoundingClientRect().x))).toBe(0);
});

async function openWebSheet(page: Page) {
  await page.goto('/?post=1988');
  const card = page.locator('.story-detail .x-card').first();
  await expect(card.locator('.x-card-title')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(600);
  await card.click();
  await expect(page.locator('.web-sheet')).toBeVisible();
  await page.waitForTimeout(500);
}

test('in-app browser: dragging the top edge down dismisses it', async ({ page }) => {
  await openWebSheet(page);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [206, 8], [206, 300], { release: false });
  const y = await page.locator('.web-sheet').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  expect(y).toBeGreaterThan(200); // follows the finger
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.web-sheet')).toHaveCount(0);
});

test('in-app browser: a short drag on the chrome springs back', async ({ page }) => {
  await openWebSheet(page);
  const cdp = await page.context().newCDPSession(page);
  const pill = (await page.locator('.web-pill').boundingBox())!;
  await drag(page, cdp, [206, pill.y + 24], [206, pill.y + 60], { steps: 12 });
  await page.waitForTimeout(500);
  await expect(page.locator('.web-sheet')).toHaveCount(1);
});

test('article sheet tracks the finger upward and opens the post', async ({ page }) => {
  await page.goto('/?post=1987');
  await page.locator('.story-detail .x-card-large').click({ timeout: 15000 });
  const bar = page.locator('.screen-motion[data-active="true"] .article-bar');
  await expect(bar).toBeVisible();
  await page.waitForTimeout(400);
  const box = (await bar.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [206, box.y + 12], [206, box.y - 18], { steps: 6, release: false });
  const lifted = await bar.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  expect(lifted).toBeLessThan(-8);
  await drag(page, cdp, [206, box.y - 18], [206, box.y - 80], { steps: 4 });
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
});

test('scrolling Home collapses the nav to the Home circle on the left', async ({ page }) => {
  await openHome(page);
  await page.mouse.wheel(0, 900);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  await page.waitForTimeout(400);
  const home = page.locator('.mobile-nav button[aria-label="Home"]');
  await expect(home).toBeVisible();
  const box = (await home.boundingBox())!;
  expect(box.x).toBeLessThan(80);
  expect(box.y).toBeGreaterThan(800);
  expect(await home.evaluate(el => getComputedStyle(el).opacity)).toBe('1');
});

test('only the arrow of the logo glimmers while refreshing', async ({ page }) => {
  await openHome(page);
  const mark = page.locator('.mobile-topbar .hacx-mark');
  await mark.evaluate(el => el.classList.add('is-refreshing'));
  expect(await mark.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await mark.locator('span').evaluate(el => getComputedStyle(el).animationName)).toBe('hacx-arrow-glimmer');
});

test('comment threads collapse with a transition', async ({ page }) => {
  await page.goto('/?post=1000');
  const subtree = page.locator('.x-detail .comment.depth-0 > .comment-subtree').first();
  await expect(subtree).toBeAttached({ timeout: 15000 });
  expect(await subtree.evaluate(el => getComputedStyle(el).transitionProperty)).toContain('grid-template-rows');
  await page.locator('.x-detail .comment.depth-0 .comment-collapse').first().dispatchEvent('click');
  await expect(subtree).toHaveClass(/is-collapsed/);
});

test('popovers and dialogs leave with an exit animation', async ({ page }) => {
  await page.goto('/?post=1000');
  const sort = page.getByRole('button', { name: 'Sort replies' });
  await expect(sort).toBeVisible({ timeout: 15000 });
  const menu = page.locator('.detail-sort .popover:not(.is-exiting)');
  // The thread may re-render once while loading; retry the tap until it sticks.
  await expect(async () => {
    if (!(await menu.count())) await sort.click();
    await expect(menu).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10000 });
  await menu.getByRole('menuitemradio', { name: 'Newest' }).click();
  await expect(page.locator('.popover.is-exiting')).toHaveCount(1);
  await expect(page.locator('.popover.is-exiting')).toHaveCount(0);
});

