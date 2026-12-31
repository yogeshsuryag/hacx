import { test, expect, type Page } from '@playwright/test';

// Round 22 (t156u): post open slide, "Because you follow" columns, the
// replies grid and thread line, the orange "New stories" pill, and a nav
// highlight concentric with the island.
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(500);
}
const rect = (page: Page, selector: string) => page.locator(selector).first().evaluate(el => {
  const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});

// r23 replaced the post slide with X's rise-and-fade (tests/e2e/r23-post-open.spec.ts).
test('opening a post keeps the feed exactly where the reader left it', async ({ page }) => {
  await openHome(page);
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(400);
  await page.evaluate(() => {
    const w = window as unknown as { __tops: number[] };
    w.__tops = [];
    const t0 = performance.now();
    const tick = () => {
      const out = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"]');
      if (out) w.__tops.push(Math.round(out.getBoundingClientRect().top));
      if (performance.now() - t0 < 700) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // Open the post without Playwright's actionability scroll: after the wheel
  // the 6th title sits under the stuck tab strip (or just above the viewport
  // in compact mode), so a real click would first scroll it into view.
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').nth(5).evaluate(el => (el as HTMLElement).click());
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await page.waitForTimeout(700);
  const tops = await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops);
  expect(tops.length).toBeGreaterThan(2);
  expect(new Set(tops).size, 'the feed underneath never jumps').toBe(1);
  expect(tops[0]).toBe(-Math.round(before));
  await expect.poll(() => page.locator('.screen-motion[data-active="true"]').evaluate(el => getComputedStyle(el).transform)).toBe('none');
});

test('posts carry no "Because you follow …" suggestion tags (t163u)', async ({ page }) => {
  await openHome(page);
  const chip = page.getByRole('button', { name: 'AI & ML' });
  if (await chip.count()) { await chip.first().click(); await page.getByRole('button', { name: 'Done' }).click().catch(() => {}); }
  await page.reload();
  await expect(page.locator('.home-feed-pane[data-pane="current"] .story-title').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.story-reason')).toHaveCount(0);
});

test('the "New stories" pill is Hacx orange with white text', async ({ page }) => {
  let fresh = false;
  await page.clock.install();
  await page.route(url => url.pathname === '/api/hn' && url.searchParams.has('feed'), async route => {
    const response = await route.fetch();
    const body = await response.json();
    if (fresh && Array.isArray(body.items) && body.items.length) for (const k of [0, 1]) body.items.unshift({ ...body.items[0], id: 880000 + k, by: `new${k}` });
    await route.fulfill({ response, json: body });
  });
  await page.goto('/feed');
  await expect(page.locator('.story-title').first()).toBeVisible({ timeout: 15000 });
  await page.clock.runFor(1500);
  fresh = true;
  await page.clock.runFor(121000);
  const pill = page.locator('.home-new-posts');
  await expect(pill).toBeVisible();
  await expect(pill).toHaveCSS('background-color', 'rgb(239, 98, 45)');
  await expect(pill).toHaveCSS('color', 'rgb(255, 255, 255)');
});

test('nav highlight is a capsule concentric with the island, and a circle when collapsed', async ({ page }) => {
  await openHome(page);
  const nav = await rect(page, '.mobile-nav');
  const fill = await rect(page, '.nav-indicator-fill');
  const inset = { left: fill.left - nav.left, top: fill.top - nav.top, bottom: nav.bottom - fill.bottom };
  expect(Math.round(inset.top)).toBe(5);
  expect(Math.round(inset.bottom)).toBe(5);
  expect(Math.round(inset.left)).toBe(5);
  expect(fill.width).toBeGreaterThan(fill.height);
  await expect(page.locator('.nav-indicator-fill')).toHaveCSS('border-radius', '999px');
  await page.mouse.wheel(0, 900);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  await expect(page.locator('.nav-indicator-fill')).toHaveCSS('clip-path', /inset\(0px .* round 24px\)/);
});

test('replies: feed columns, actions on the text edge, and a thread line from avatar to avatar', async ({ page }) => {
  await page.goto('/feed?post=1000');
  const parent = page.locator('.x-detail .comment.depth-0').first();
  await expect(parent.locator('.comment-children .comment').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
  const m = await parent.evaluate(c => {
    const r = (e: Element | null) => e!.getBoundingClientRect();
    const sub = c.querySelector(':scope > .comment-subtree')!;
    const line = getComputedStyle(sub, '::before');
    const subR = r(sub);
    return {
      avatar: r(c.querySelector(':scope > .comment-head > .avatar')),
      author: r(c.querySelector(':scope > .comment-head > .author')),
      body: r(c.querySelector(':scope > .comment-subtree > .comment-subtree-content > .rich')),
      icon: r(c.querySelector(':scope > .comment-subtree > .comment-subtree-content > .comment-actions svg')),
      child: r(c.querySelector('.comment-children > .comment:last-child > .comment-head > .avatar')),
      lineTop: subR.top + parseFloat(line.top), lineBottom: subR.top + parseFloat(line.top) + parseFloat(line.height),
    };
  });
  expect(Math.round(m.author.left - m.avatar.right)).toBe(12);
  expect(Math.round(m.body.left)).toBe(Math.round(m.author.left));
  expect(Math.round(m.icon.left)).toBe(Math.round(m.body.left));
  expect(Math.round(m.author.top)).toBe(Math.round(m.avatar.top));
  expect(Math.round(m.lineTop - m.avatar.bottom)).toBe(4);
  expect(Math.round(m.child.top - m.lineBottom)).toBe(4);
});
