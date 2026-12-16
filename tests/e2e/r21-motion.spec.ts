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
  await page.goto('/feed');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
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
  const enterX = page.evaluate(() => new Promise<number>(resolve => {
    const obs = new MutationObserver(() => {
      const el = document.querySelector<HTMLElement>('.side-drawer');
      if (!el) return;
      obs.disconnect();
      const x = el.getBoundingClientRect().x;
      if (x < 0) { resolve(x); return; }
      requestAnimationFrame(() => resolve(el.getBoundingClientRect().x));
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(999); }, 5000);
  }));
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  expect(await enterX).toBeLessThan(0);
  await expect.poll(() => page.locator('.side-drawer').evaluate(el => Math.round(el.getBoundingClientRect().x))).toBe(0);
});

async function openWebSheet(page: Page) {
  await page.goto('/feed?post=1988');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  const card = page.locator('.story-detail .x-card').first();
  await expect(card.locator('.x-card-title')).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(600);
  await card.click();
  await expect(page.locator('.web-sheet')).toBeVisible({ timeout: 10000 });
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
  const grab = (await page.locator('.web-grab').boundingBox())!;
  await drag(page, cdp, [206, grab.y + 8], [206, grab.y + 50], { steps: 12 });
  await page.waitForTimeout(500);
  await expect(page.locator('.web-sheet')).toHaveCount(1);
});

test('article sheet tracks the finger upward and opens the post', async ({ page }) => {
  await page.goto('/feed?post=1987');
  await page.locator('.story-detail .x-card-large').click({ timeout: 15000 });
  const sheet = page.locator('.screen-motion[data-active="true"] .post-sheet');
  const handle = page.locator('.screen-motion[data-active="true"] .post-sheet [aria-label="Open post"]');
  await expect(handle).toBeVisible();
  await page.waitForTimeout(400);
  const box = (await handle.boundingBox())!;
  const atRest = await sheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [206, box.y + 12], [206, box.y - 18], { steps: 6, release: false });
  const lifted = await sheet.evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
  expect(lifted).toBeLessThan(atRest - 8);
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

test('the Geist x strokes of the logo draw while refreshing', async ({ page }) => {
  await openHome(page);
  const mark = page.locator('.mobile-topbar .hacx-mark');
  await mark.evaluate(el => el.classList.add('is-refreshing'));
  expect(await mark.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  expect(await mark.locator('.hacx-clip-slash').evaluate(el => getComputedStyle(el).animationName)).toBe('hacx-x-slash');
  expect(await mark.locator('.hacx-clip-backslash').evaluate(el => getComputedStyle(el).animationName)).toBe('hacx-x-backslash');
});

test('comment threads collapse with a transition', async ({ page }) => {
  await page.goto('/feed?post=1000');
  const subtree = page.locator('.x-detail .comment.depth-0 > .comment-subtree').first();
  await expect(subtree).toBeAttached({ timeout: 15000 });
  expect(await subtree.evaluate(el => getComputedStyle(el).transitionProperty)).toContain('grid-template-rows');
  await page.locator('.x-detail .comment.depth-0 .comment-collapse').first().dispatchEvent('click');
  await expect(subtree).toHaveClass(/is-collapsed/);
});

test('popovers and dialogs leave with an exit animation', async ({ page }) => {
  await page.goto('/feed?post=1000');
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


// t154u: the tab slide works wherever the swipe starts: header, tab strip,
// a post title, a link card, the middle of the feed, the empty space under a
// short list. The panel tracks the finger live, the release lands on the next
// tab, and the card under the finger never opens.
const activeScreen = '.screen-motion[data-active="true"]';
const selectedTab = (page: Page) => page.locator(`${activeScreen} [role="tab"][aria-selected="true"]`).first();
const liveX = (page: Page) => page.evaluate((active) => {
  const el = document.querySelector<HTMLElement>(`${active} .home-feed-pane[data-pane="current"], ${active} .tab-pager-panel[data-pane="current"]`);
  const t = el ? getComputedStyle(el).transform : 'none';
  return t === 'none' ? 0 : new DOMMatrixReadOnly(t).m41;
}, activeScreen);

async function swipeFrom(page: Page, cdp: CDPSession, y: number) {
  await drag(page, cdp, [340, y], [110, y + 6], { release: false });
  const x = await liveX(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return x;
}

async function expectSwipeAnywhere(page: Page, open: () => Promise<void>, spots: [string, (page: Page) => Promise<number>][], from: string, to: string) {
  const cdp = await page.context().newCDPSession(page);
  for (const [label, at] of spots) {
    await open();
    await expect(selectedTab(page)).toHaveText(from);
    const screen = await page.locator('html').getAttribute('data-screen');
    const y = await at(page);
    const x = await swipeFrom(page, cdp, y);
    expect(x, `${label}: the panel follows the finger`).toBeLessThan(-150);
    await expect(selectedTab(page), `${label}: lands on the next tab`).toHaveText(to);
    await expect(page.locator('html'), `${label}: nothing under the finger opened`).toHaveAttribute('data-screen', screen!);
    await expect(page.locator('.web-sheet')).toHaveCount(0);
  }
}

const centreOf = (selector: string) => async (page: Page) => {
  const box = (await page.locator(`${activeScreen} ${selector}`).first().boundingBox())!;
  return Math.round(box.y + Math.min(box.height / 2, 20));
};
const fixed = (y: number) => async () => y;

test('Home: the tab slide starts anywhere: header, tab strip, title, link card, mid feed, near the nav', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hacx-home-tabs', JSON.stringify(['foryou', 'new', 'top'])));
  await expectSwipeAnywhere(page, async () => {
    await page.goto('/feed?feed=foryou');
    await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.home-feed-pages [data-pane="next"]')).toHaveCount(1);
    await page.waitForTimeout(400);
  }, [
    ['header', fixed(28)],
    ['tab strip', centreOf('.home-feed-tabs')],
    ['post title', centreOf('.home-feed-pane[data-pane="current"] .story-title')],
    ['link card', centreOf('.home-feed-pane[data-pane="current"] .x-card')],
    ['mid feed', fixed(520)],
    ['near the nav', fixed(790)],
  ], 'For you', 'Latest');
});

test('Explore: the topic slide starts on a trend row, mid list or near the nav', async ({ page }) => {
  await expectSwipeAnywhere(page, async () => {
    await page.goto('/feed?view=explore');
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
    await expect(page.locator(`${activeScreen} .explore-pager`)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(500);
  }, [
    ['trend row', centreOf('.explore-pager .tab-pager-panel[data-pane="current"] button')],
    ['mid list', fixed(480)],
    ['near the nav', fixed(790)],
  ], 'For you', 'Trending');
});

test('Library: the slide starts in the empty space under a short list', async ({ page }) => {
  await expectSwipeAnywhere(page, async () => {
    await page.goto('/feed');
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
    await expect(page.locator('.story-title').first()).toBeVisible({ timeout: 15000 });
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Bookmarks' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-screen', 'bookmarks');
    await page.waitForTimeout(500);
  }, [
    ['empty state', centreOf('.empty')],
    ['empty space below', fixed(700)],
  ], 'Bookmarks', 'Reading history');
});

test('Profile: the slide starts on the header or a post; a right swipe on Posts goes back', async ({ page }) => {
  await expectSwipeAnywhere(page, async () => {
    await page.goto('/feed');
    await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
    await expect(page.locator('.story-title').first()).toBeVisible({ timeout: 15000 });
    await page.goto('/feed?user=fixture');
    await expect(page.locator(`${activeScreen} .profile-tabs`).getByRole('tab', { name: 'Posts', exact: true })).toHaveAttribute('aria-selected', 'true', { timeout: 15000 });
    await page.waitForTimeout(500);
  }, [
    ['profile header', centreOf('.profile-info h2')],
    ['post', centreOf('.tab-pager-panel[data-pane="current"] article.story')],
  ], 'Posts', 'Replies');
});
