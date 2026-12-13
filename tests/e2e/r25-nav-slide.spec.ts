import { test, expect, type Page } from '@playwright/test';

// Round 25: bottom-nav island switches slide like TabPager (direction-aware
// translate3d, cached screens, no loading flash on return).
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Nav-slide samples are Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(400);
}

function navButton(page: Page, name: string) {
  return page.locator('.mobile-nav').getByRole('button', { name, exact: true });
}

type SlideSample = {
  direction: string | null;
  incomingX: number;
  outgoingX: number;
  overflow: boolean;
  duration: number;
  easing: string;
};

async function sampleSlide(page: Page, outgoingScreen: string, incomingScreen: string, label: string): Promise<SlideSample> {
  return page.evaluate(async ({ outgoingScreen, incomingScreen, label }) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('.mobile-nav button')]
      .find(el => el.getAttribute('aria-label') === label);
    button?.click();
    // Let React commit the new direction, then sample mid-slide (~80ms).
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const start = performance.now();
    while (performance.now() - start < 80) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    const incoming = document.querySelector<HTMLElement>(`.screen-motion[data-screen="${incomingScreen}"]`);
    const outgoing = document.querySelector<HTMLElement>(`.screen-motion[data-screen="${outgoingScreen}"]`);
    const tx = (el: HTMLElement | null) => el ? new DOMMatrix(getComputedStyle(el).transform).m41 : 0;
    const anim = incoming?.getAnimations().find(a => a instanceof CSSAnimation) as CSSAnimation | undefined;
    const timing = anim?.effect?.getTiming();
    // CSSAnimation.getTiming().easing is always "linear"; the curve is on the
    // computed animation-timing-function (same as r4-chrome).
    return {
      direction: incoming?.getAttribute('data-direction') ?? outgoing?.getAttribute('data-direction') ?? null,
      incomingX: tx(incoming),
      outgoingX: tx(outgoing),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      duration: Number(timing?.duration || 0),
      easing: incoming ? getComputedStyle(incoming).animationTimingFunction : '',
    };
  }, { outgoingScreen, incomingScreen, label });
}

test('Home to Search slides the incoming screen in from the right', async ({ page }) => {
  await openHome(page);
  const sample = await sampleSlide(page, 'home', 'explore', 'Search');
  expect(sample.direction).toBe('nav-next');
  expect(sample.incomingX).toBeGreaterThan(40);
  expect(sample.outgoingX).toBeLessThan(-40);
  expect(sample.duration).toBe(280);
  expect(sample.easing).toMatch(/cubic-bezier\(\s*0\.23,\s*1,\s*0\.32,\s*1\s*\)/);
  expect(sample.overflow).toBe(false);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'explore');
  await expect(page.locator('.screen-motion[data-active="true"][data-screen="explore"]')).toBeVisible();
});

test('Search back to Home slides in from the left and keeps the feed', async ({ page }) => {
  await openHome(page);
  const titles = await page.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents();
  expect(titles.length).toBeGreaterThan(3);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(300);
  const scrollBefore = await page.evaluate(() => scrollY);
  expect(scrollBefore).toBeGreaterThan(150);
  // Scrolling down collapses Home to the left circle; a small scroll-up
  // expands the island so Search can be reached without jumping to the top.
  await page.mouse.wheel(0, -60);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
  const scrollSaved = await page.evaluate(() => scrollY);
  expect(scrollSaved).toBeGreaterThan(100);

  await navButton(page, 'Search').click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'explore');
  await page.waitForTimeout(350);

  const sample = await sampleSlide(page, 'explore', 'home', 'Home');
  expect(sample.direction).toBe('nav-prev');
  expect(sample.incomingX).toBeLessThan(-40);
  expect(sample.outgoingX).toBeGreaterThan(40);
  expect(sample.duration).toBe(280);
  expect(sample.overflow).toBe(false);

  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home', { timeout: 2000 });
  const home = page.locator('.screen-motion[data-active="true"][data-screen="home"]');
  await expect(home.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible();
  await expect(home.locator('.loading, [aria-label="Loading"], .feed-skeleton')).toHaveCount(0);
  const titlesAfter = await home.locator('.home-feed-pane[data-pane="current"] .story-title').allTextContents();
  expect(titlesAfter.slice(0, titles.length)).toEqual(titles);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrollSaved - 40);
  await expect(page.locator('.mobile-compose')).not.toHaveClass(/fab-hidden/);
  await expect(navButton(page, 'Home')).toHaveAttribute('aria-current', 'page');
});

test('Home to Notifications and Notifications to Bookmarks also slide by island order', async ({ page }) => {
  await openHome(page);
  const toNotes = await sampleSlide(page, 'home', 'notifications', 'Notifications');
  expect(toNotes.direction).toBe('nav-next');
  expect(toNotes.incomingX).toBeGreaterThan(40);
  expect(toNotes.outgoingX).toBeLessThan(-40);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'notifications');
  await page.waitForTimeout(350);

  const toMarks = await sampleSlide(page, 'notifications', 'bookmarks', 'Bookmarks');
  expect(toMarks.direction).toBe('nav-next');
  expect(toMarks.incomingX).toBeGreaterThan(40);
  expect(toMarks.outgoingX).toBeLessThan(-40);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'bookmarks');
  await page.waitForTimeout(350);

  const backHome = await sampleSlide(page, 'bookmarks', 'home', 'Home');
  expect(backHome.direction).toBe('nav-prev');
  expect(backHome.incomingX).toBeLessThan(-40);
  expect(backHome.outgoingX).toBeGreaterThan(40);
});

test('opening a post still uses a push, not a nav island slide', async ({ page }) => {
  await openHome(page);
  await page.locator('.home-feed-pane[data-pane="current"] .story-title').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  const direction = await page.locator('.screen-motion[data-active="true"]').getAttribute('data-direction');
  expect(direction).toBe('push');
  expect(direction).not.toMatch(/^nav-/);
});
