import { test, expect, type Page, type CDPSession } from '@playwright/test';

// Round 17: every top tab strip is a sliding pager. Taps slide the old panel
// out and the new one in from the chosen side with the underline; touch drags
// move both panels and the underline 1:1, commit by distance/velocity or spring
// back; per-tab scroll is kept; reduced motion only fades.
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
  await page.addInitScript(() => localStorage.setItem('hacx-home-tabs', JSON.stringify(['foryou', 'new', 'top'])));
});

const active = '.screen-motion[data-active="true"]';
const pager = (page: Page) => page.locator(`${active} .tab-pager`).first();

async function touchDrag(page: Page, cdp: CDPSession, x0: number, x1: number, y: number, mid?: () => Promise<void>, release = true) {
  const steps = 10;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y }] });
    await page.waitForTimeout(16);
  }
  if (mid) await mid();
  if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Visible panels of the active pager as [tab, x] pairs. */
const visiblePanels = (page: Page) => pager(page).evaluate(el => [...el.querySelectorAll<HTMLElement>(':scope > .tab-pager-panel')]
  .filter(p => { const cs = getComputedStyle(p); return cs.display !== 'none' && cs.visibility !== 'hidden'; })
  .map(p => [p.dataset.tab, Math.round(p.getBoundingClientRect().x)] as [string, number]));

/** Visible panels on each animation frame for `ms` after `act` (tap slides). */
async function framesDuring(page: Page, act: () => Promise<unknown>, ms = 400, home = false) {
  const recording = page.evaluate(([ms, home]) => new Promise<[string, number][][]>(resolve => {
    const out: [string, number][][] = [];
    // Exclude Playwright actionability checks and scrolling from the measurement.
    // Keep every painted frame from the click, even on a busy test host.
    let t0 = 0, slideStart = 0;
    document.addEventListener('click', () => { t0 = performance.now(); }, { capture: true, once: true });
    const tick = () => {
      const el = document.querySelector(`.screen-motion[data-active="true"] ${home ? '.home-feed-pages' : '.tab-pager'}`);
      if (el) out.push([...el.querySelectorAll<HTMLElement>(home ? ':scope > .home-feed-pane' : ':scope > .tab-pager-panel')]
        .filter(p => { const cs = getComputedStyle(p); return cs.display !== 'none' && cs.visibility !== 'hidden'; })
        .map(p => [(p.dataset.tab ?? p.dataset.feed)!, Math.round(p.getBoundingClientRect().x)]));
      // Painting the first pair can wait on a long hydration task. Measure
      // the transition from that frame and still bound the entire interaction.
      const now = performance.now();
      if (t0 && !slideStart && out.at(-1)?.length === 2) slideStart = now;
      const moving = slideStart && now - slideStart < 600 && out.at(-1)?.length === 2;
      if (!t0 || (now - t0 < 3200 && (now - t0 < ms || moving))) requestAnimationFrame(tick);
      else resolve(out);
    };
    requestAnimationFrame(tick);
  }), [ms, home] as const);
  await act();
  return recording;
}

function expectCleanSlide(frames: [string, number][][], from: string, to: string, width: number, left = 0) {
  const both = frames.filter(f => f.length === 2);
  expect(both.length, 'some frames show both panels sliding').toBeGreaterThan(0);
  for (const f of frames) {
    expect(f.length, `never more than two panels: ${JSON.stringify(f)}`).toBeLessThanOrEqual(2);
    expect(f.length, 'never blank').toBeGreaterThanOrEqual(1);
    if (f.length === 2) {
      const a = f.find(p => p[0] === from), b = f.find(p => p[0] === to);
      expect(a && b, JSON.stringify(f)).toBeTruthy();
      // Side by side: exactly one panel width apart, never overlapping.
      expect(Math.abs(Math.abs(b![1] - a![1]) - width), JSON.stringify(f)).toBeLessThanOrEqual(2);
    }
  }
  const last = frames[frames.length - 1];
  expect(last).toEqual([[to, left]]);
}

test.describe('mobile 412px touch', () => {
  test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test('Explore tap slides old and new topic panels side by side with the underline', async ({ page }) => {
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(500);
    const indicatorX = () => topics.locator('.tab-indicator').evaluate(el => el.getBoundingClientRect().x);
    const x0 = await indicatorX();
    const frames = await framesDuring(page, () => topics.getByRole('tab', { name: 'Ask' }).click(), 500);
    expectCleanSlide(frames, 'For you', 'Ask', 412);
    // New tab is to the right: the new panel comes in from the right.
    const firstBoth = frames.find(f => f.length === 2)!;
    expect(firstBoth.find(p => p[0] === 'Ask')![1]).toBeGreaterThan(0);
    await expect(topics.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(indicatorX).toBeGreaterThan(x0 + 40);
    // Back to For you: from the left.
    const back = await framesDuring(page, () => topics.getByRole('tab', { name: 'For you' }).click(), 500);
    expectCleanSlide(back, 'Ask', 'For you', 412);
    expect(back.find(f => f.length === 2)!.find(p => p[0] === 'For you')![1]).toBeLessThan(0);
  });

  test('Explore drag moves both panels and the underline 1:1, commits, springs back and rubber-bands', async ({ page }) => {
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    await expect(pager(page).locator('[data-pane="next"]')).toHaveCount(1);
    const cdp = await page.context().newCDPSession(page);
    const ind = () => topics.locator('.tab-indicator').evaluate(el => Math.round(el.getBoundingClientRect().x));
    const i0 = await ind();
    // Small slow drag: both panels follow, then spring back.
    await touchDrag(page, cdp, 300, 240, 600, async () => {
      const v = await visiblePanels(page);
      expect(v).toEqual([['For you', -50], ['Trending', 362]]);
      expect(await ind()).toBeGreaterThan(i0);
    }, false);
    await page.waitForTimeout(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => visiblePanels(page)).toEqual([['For you', 0]]);
    await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(ind).toBe(i0);
    // Long drag left commits to Trending.
    await touchDrag(page, cdp, 360, 80, 600, async () => {
      const v = await visiblePanels(page);
      expect(v.length).toBe(2);
      expect(v[1][1] - v[0][1]).toBe(412);
    });
    await expect(topics.getByRole('tab', { name: 'Trending' })).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/tab=trending/);
    await expect.poll(() => visiblePanels(page)).toEqual([['Trending', 0]]);
    // Right drag returns to For you; another right drag rubber-bands at the first tab.
    await touchDrag(page, cdp, 60, 340, 600);
    await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => visiblePanels(page)).toEqual([['For you', 0]]);
    await touchDrag(page, cdp, 60, 340, 600, async () => {
      const v = await visiblePanels(page);
      expect(v.length).toBe(1);
      expect(v[0][1]).toBeGreaterThan(10);
      expect(v[0][1]).toBeLessThan(64);
    });
    await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => visiblePanels(page)).toEqual([['For you', 0]]);
  });

  test('a tab selection interrupts a settling swipe', async ({ page }) => {
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    await expect(pager(page).locator('[data-pane="next"]')).toHaveCount(1);
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(page, cdp, 360, 80, 600);
    // Keyboard activation produces a detail-zero click. It must work even
    // while the drag's pointer-click suppression and settle are pending.
    await topics.getByRole('tab', { name: 'Ask' }).evaluate((tab: HTMLElement) => tab.click());
    await expect(topics.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(700);
    await expect(topics.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => visiblePanels(page)).toEqual([['Ask', 0]]);
  });

  test('a vertical drag on Explore scrolls and never pages', async ({ page }) => {
    await page.goto('/feed?view=explore');
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 750 }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + i * 4, y: 750 - i * 40 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(page.getByRole('tablist', { name: 'Explore topics' }).getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => visiblePanels(page)).toEqual([['For you', 0]]);
  });

  test('Explore keeps each tab\'s scroll position', async ({ page }) => {
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').nth(10)).toBeVisible({ timeout: 15000 });
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.waitForTimeout(200);
    const y0 = await page.evaluate(() => Math.round(window.scrollY));
    expect(y0).toBeGreaterThan(300);
    const tap = (name: string) => page.evaluate((name) => [...document.querySelectorAll<HTMLElement>('[aria-label="Explore topics"] [role="tab"]')].find(t => t.textContent?.trim() === name)!.click(), name);
    const frames = await framesDuring(page, () => tap('Trending'), 450);
    // The old panel slides straight out: it keeps its on-screen position.
    const out = frames.filter(f => f.some(p => p[0] === 'For you'));
    expect(out.length).toBeGreaterThan(1);
    await expect(topics.getByRole('tab', { name: 'Trending' })).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(400);
    await tap('For you');
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y0);
  });

  test('Profile tap and drag slide Posts and Replies side by side', async ({ page }) => {
    await page.goto('/feed?user=fixture');
    const tabs = page.locator(`${active} .profile-tabs`);
    await expect(tabs.getByRole('tab', { name: 'Posts', exact: true })).toHaveAttribute('aria-selected', 'true', { timeout: 15000 });
    await page.waitForTimeout(500);
    const frames = await framesDuring(page, () => tabs.getByRole('tab', { name: 'Replies', exact: true }).click(), 500);
    expectCleanSlide(frames, 'posts', 'replies', 412);
    await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'profile-tab-replies');
    const box = (await pager(page).boundingBox())!;
    const y = Math.min(860, Math.max(box.y + 60, 300));
    const cdp = await page.context().newCDPSession(page);
    await touchDrag(page, cdp, 60, 340, y, async () => {
      const v = await visiblePanels(page);
      expect(v.map(p => p[0]).sort()).toEqual(['posts', 'replies']);
      expect(Math.abs(v[0][1] - v[1][1])).toBe(412);
    });
    await expect(tabs.getByRole('tab', { name: 'Posts', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => visiblePanels(page)).toEqual([['posts', 0]]);
  });

  test('Home tap slides both feeds side by side, in the tab direction, with no end flash', async ({ page }) => {
    await page.goto('/feed');
    await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.home-feed-pages [data-pane="next"]')).toHaveCount(1);
    const strip = page.locator(`${active} .home-feed-tabs`);
    const frames = await framesDuring(page, () => strip.locator('[role="tab"]', { hasText: 'Latest' }).click(), 1200, true);
    expectCleanSlide(frames, 'foryou', 'new', 412);
    expect(frames.find(f => f.length === 2)!.find(p => p[0] === 'new')![1]).toBeGreaterThan(0);
    const back = await framesDuring(page, () => strip.locator('[role="tab"]', { hasText: 'For you' }).click(), 1200, true);
    expectCleanSlide(back, 'new', 'foryou', 412);
    expect(back.find(f => f.length === 2)!.find(p => p[0] === 'foryou')![1]).toBeLessThan(0);
  });

  test('reduced motion switches tabs without sliding', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(500);
    const frames = await framesDuring(page, () => topics.getByRole('tab', { name: 'Trending' }).click(), 300);
    for (const f of frames) expect(f.length).toBe(1);
    expect(frames[frames.length - 1]).toEqual([['Trending', 0]]);
  });
});

test.describe('desktop 1280px click', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('Explore and Home clicks slide inside the timeline column only', async ({ page }) => {
    await page.goto('/feed?view=explore');
    const topics = page.getByRole('tablist', { name: 'Explore topics' });
    await expect(page.locator('.explore-results .explore-trend-row').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(500);
    const col = (await pager(page).boundingBox())!;
    const frames = await framesDuring(page, () => topics.getByRole('tab', { name: 'Show' }).click(), 500);
    expectCleanSlide(frames, 'For you', 'Show', Math.round(col.width), Math.round(col.x));
    expect(await pager(page).evaluate(el => getComputedStyle(el).overflowX)).toBe('clip');
    await page.goto('/feed');
    await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
    expect(await page.locator('.home-feed-pages').evaluate(el => getComputedStyle(el).overflowX)).toBe('clip');
    await page.locator('.home-feed-tabs [role="tab"]', { hasText: 'Latest' }).click();
    await expect(page).toHaveURL(/feed=new/);
  });
});
