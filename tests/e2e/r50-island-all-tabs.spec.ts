import { test, expect, type Page } from '@playwright/test';

// The nav island must squeeze to the left 48px circle on every tab, like Home.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openApp(page: Page, url: string) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto(url);
  await account;
}

async function makeScrollable(page: Page) {
  await page.evaluate(() => {
    const root = document.querySelector('.screen-motion[data-active="true"]') || document.body;
    if (root.querySelector('[data-test-scroll-pad]')) return;
    const pad = document.createElement('div');
    pad.setAttribute('data-test-scroll-pad', '1');
    pad.style.height = '1400px';
    root.appendChild(pad);
  });
}

async function stepScroll(page: Page, dy: number, n = 6) {
  for (let i = 0; i < n; i++) {
    await page.evaluate(d => window.scrollBy(0, d), dy);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
}

async function expectCollapsedLeft(page: Page, activeLabel: string) {
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  const state = await page.evaluate((label) => {
    const nav = document.querySelector('.mobile-nav')!;
    const buttons = [...nav.querySelectorAll('button')];
    const active = buttons.find(b => b.getAttribute('aria-label') === label)!;
    const r = active.getBoundingClientRect();
    return {
      clip: getComputedStyle(nav, '::before').clipPath,
      active: {
        label: active.getAttribute('aria-label'),
        opacity: Number(getComputedStyle(active).opacity),
        x: r.x,
        width: r.width,
      },
      others: buttons.filter(b => b !== active).map(b => Number(getComputedStyle(b).opacity)),
    };
  }, activeLabel);
  expect(state.clip).toContain('inset(5px');
  expect(state.active.opacity).toBe(1);
  expect(state.active.x).toBeLessThan(80);
  expect(state.active.width).toBeLessThan(80);
  for (const opacity of state.others) expect(opacity).toBe(0);
}

test('Search: the nav island collapses to the left on scroll', async ({ page }) => {
  await openApp(page, '/feed?view=explore');
  await expect(page.locator('.mobile-nav button[aria-label="Search"]')).toHaveClass(/active/);
  await makeScrollable(page);
  await stepScroll(page, 120);
  await expectCollapsedLeft(page, 'Search');
});

test('Notifications: the nav island collapses to the left on scroll', async ({ page }) => {
  await openApp(page, '/feed?view=notifications');
  await expect(page.locator('.mobile-nav button[aria-label="Notifications"]')).toHaveClass(/active/);
  await makeScrollable(page);
  await stepScroll(page, 120);
  await expectCollapsedLeft(page, 'Notifications');
});
