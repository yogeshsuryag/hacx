import { test, expect, type Page, type CDPSession } from '@playwright/test';

// Round 23 (t165u/t166u): opening a post as the X Android app does. The post
// rises 8vh while fading in over a page that does not move; the parent post
// is there at once and the replies show X's skeleton rows while they load;
// Back reverses it; a finger Back keeps its own settle.
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

let threadDelay = 0;
test.beforeEach(async ({ page }) => {
  threadDelay = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) { await route.abort('blockedbyclient'); return; }
    if (threadDelay && url.pathname === '/api/hn' && url.searchParams.get('action') === 'thread') await new Promise(r => setTimeout(r, threadDelay));
    await route.continue();
  });
});

const title = (page: Page, text: string) => page.locator('.home-feed-pane[data-pane="current"] .story-title').filter({ hasText: new RegExp(`^${text}$`) }).first();
async function openHome(page: Page, scroll = 0) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(500);
  if (scroll) { await page.mouse.wheel(0, scroll); await page.waitForTimeout(600); }
}
type Frame = { t: number; ty: number; op: number; out: number | null; outT: string | null; nav: number; dock: number | null; ghostZ: string | null; outBox: number | null };
async function record(page: Page, ms = 600) {
  await page.evaluate(ms => {
    const w = window as unknown as { __frames: Frame[] };
    w.__frames = [];
    const t0 = performance.now();
    const tick = () => {
      const active = document.querySelector<HTMLElement>('.screen-motion[data-active="true"]');
      const out = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"]');
      const cs = active ? getComputedStyle(active) : null;
      const m = cs && cs.transform !== 'none' ? new DOMMatrixReadOnly(cs.transform) : null;
      const dock = document.querySelector('.screen-motion[data-active="true"] .detail-reply-dock');
      const ghost = document.querySelector<HTMLElement>('.topbar-ghost');
      w.__frames.push({
        t: performance.now() - t0, ty: m ? m.m42 : 0, op: cs ? Number(cs.opacity) : 1,
        out: out ? out.getBoundingClientRect().top : null, outT: out ? getComputedStyle(out).transform : null,
        nav: document.querySelector('.mobile-nav')!.getBoundingClientRect().top,
        dock: dock ? dock.getBoundingClientRect().bottom : null, ghostZ: ghost ? getComputedStyle(ghost).zIndex : null,
        outBox: out ? parseFloat(out.style.top || '0') - scrollY : null,
      });
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
}
const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);

test('a post rises and fades in over a page that stays put; nav fixed, dock rides with the post', async ({ page }) => {
  await openHome(page, 700);
  const before = await page.evaluate(() => scrollY);
  const navTop = await page.locator('.mobile-nav').evaluate(el => el.getBoundingClientRect().top);
  await record(page);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').nth(5).click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(700);
  const f = await frames(page);
  const flight = f.filter(x => x.ty > 0.5);
  expect(flight.length, 'several frames in flight').toBeGreaterThan(3);
  expect(Math.max(...flight.map(x => x.ty)), 'starts ~8vh low').toBeGreaterThan(40);
  expect(Math.max(...flight.map(x => x.ty))).toBeLessThan(80);
  expect(Math.min(...flight.map(x => x.op)), 'fades in').toBeLessThan(0.9);
  for (let i = 1; i < flight.length; i++) expect(flight[i].ty).toBeLessThanOrEqual(flight[i - 1].ty + 0.5);
  const out = f.filter(x => x.out !== null);
  expect(out.length).toBeGreaterThan(2);
  expect(new Set(out.map(x => Math.round(x.out!))).size, 'the page underneath never moves').toBe(1);
  expect(Math.round(out[0].out!)).toBe(-Math.round(before));
  expect(out.every(x => x.outT === 'none'), 'no parallax on the page underneath').toBe(true);
  expect(f.every(x => Math.abs(x.nav - navTop) < 1), 'the nav island never moves').toBe(true);
  for (const x of f.filter(x => x.dock !== null)) expect(x.dock!, 'the reply dock stays on screen while the post opens').toBeLessThanOrEqual(915);
  expect(f.filter(x => x.ghostZ !== null).every(x => x.ghostZ === '0'), 'the held topbar sits beneath the post').toBe(true);
  await expect(page.locator('button.mobile-compose')).toBeHidden();
  await expect.poll(() => page.locator('.screen-motion[data-active="true"]').evaluate(el => [getComputedStyle(el).transform, getComputedStyle(el).overflowY, el.getBoundingClientRect().height > 915].join())).toBe('none,visible,true');
  await expect(page.locator('.topbar-ghost')).toHaveCount(0);
});

test('the tapped post is there at once and its replies show skeleton rows, never a spinner', async ({ page }) => {
  await openHome(page, 60);
  threadDelay = 1500;
  await title(page, 'Fixture story 1000').click();
  const detail = page.locator('.screen-motion[data-active="true"]');
  await expect(detail.locator('.story-title').first()).toHaveText('Fixture story 1000', { timeout: 400 });
  await expect(detail.locator('.reply-skeleton').first()).toBeVisible({ timeout: 400 });
  expect(await detail.locator('.reply-skeleton').count()).toBeGreaterThanOrEqual(4);
  await expect(detail.locator('.loading-inline, .hacx-feed-spinner, .x-skeleton-row')).toHaveCount(0);
  await expect(detail.getByText('No replies yet')).toHaveCount(0);
  const geometry = await detail.locator('.reply-skeleton').first().evaluate(row => {
    const avatar = row.querySelector('.reply-sk-avatar')!.getBoundingClientRect();
    return { w: avatar.width, h: avatar.height, r: getComputedStyle(row.querySelector('.reply-sk-avatar')!).borderRadius, bars: row.querySelectorAll('.reply-sk-line').length };
  });
  expect(geometry).toMatchObject({ w: 40, h: 40, r: '50%' });
  expect(geometry.bars).toBeGreaterThan(0);
  const parentTop = await detail.locator('.story-title').first().evaluate(el => el.getBoundingClientRect().top);
  await expect(detail.locator('.comment').first()).toBeVisible({ timeout: 5000 });
  await expect(detail.locator('.reply-skeleton')).toHaveCount(0);
  expect(await detail.locator('.story-title').first().evaluate(el => el.getBoundingClientRect().top)).toBe(parentTop);
});

test('Back reverses it: the post sinks and fades out over the page at rest', async ({ page }) => {
  await openHome(page, 700);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').nth(5).click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const w = window as unknown as { __names: string[] };
    w.__names = [];
    document.addEventListener('animationstart', e => w.__names.push(`${(e.target as HTMLElement).dataset?.screen?.split(':')[0] ?? ''}:${e.animationName}`), true);
  });
  await record(page, 400);
  await page.locator('.screen-motion[data-active="true"] button[data-back]').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await page.waitForTimeout(500);
  const names = await page.evaluate(() => (window as unknown as { __names: string[] }).__names);
  expect(names).toContain('post:post-close-out');
  expect(names.filter(n => n.endsWith('screen-pop-in') || n.endsWith('screen-back-out-from'))).toEqual([]);
  const f = await frames(page);
  expect(f.every(x => x.ty === 0 && x.op === 1), 'the revealed page never moves or dims').toBe(true);
  const out = f.filter(x => x.out !== null);
  expect(out.length).toBeGreaterThan(0);
  expect(out.every(x => Math.abs(x.outBox!) < 1), 'the closing post is a viewport box at the window top').toBe(true);
  await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0);
  await expect(page.locator('button.mobile-compose')).toBeVisible();
  await expect(page.locator('.mobile-topbar')).toHaveCSS('z-index', '29');
});

async function drag(page: Page, cdp: CDPSession, from: [number, number], to: [number, number], release = true) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * i / 10, y: from[1] + (to[1] - from[1]) * i / 10 }] });
    await page.waitForTimeout(16);
  }
  if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('a finger Back still tracks 1:1 over the rendered page and keeps its horizontal settle', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP touch events.');
  await openHome(page, 700);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').nth(5).click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const w = window as unknown as { __names: string[] };
    w.__names = [];
    document.addEventListener('animationstart', e => w.__names.push(e.animationName), true);
  });
  const cdp = await page.context().newCDPSession(page);
  await drag(page, cdp, [120, 500], [260, 504], false);
  const mid = await page.evaluate(() => {
    const active = document.querySelector<HTMLElement>('.screen-motion[data-active="true"]')!;
    const prev = document.querySelector<HTMLElement>('.screen-motion[data-previous="true"]')!;
    const story = [...prev.querySelectorAll<HTMLElement>('.story-title')].find(el => { const r = el.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; });
    return { x: new DOMMatrixReadOnly(getComputedStyle(active).transform).m41, story: Boolean(story && story.checkVisibility()) };
  });
  expect(mid.x, 'tracks the finger').toBeGreaterThan(100);
  expect(mid.story, 'the page underneath is rendered, not blank').toBe(true);
  await drag(page, cdp, [260, 504], [400, 506]);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await page.waitForTimeout(500);
  const names = await page.evaluate(() => (window as unknown as { __names: string[] }).__names);
  expect(names).toContain('screen-back-out-from');
  expect(names).not.toContain('post-close-out');
  await expect(page.locator('.screen-motion[data-swipe-back]')).toHaveCount(0);
});

test('reduced motion: a gentle crossfade, no stuck states', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  const name = await page.locator('.screen-motion[data-active="true"]').evaluate(el => getComputedStyle(el).animationName);
  expect(name).toBe('rm-fade-in');
  await page.locator('.screen-motion[data-active="true"] button[data-back]').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0);
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible();
});
