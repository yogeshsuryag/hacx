import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page, url = '/feed') {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto(url);
  await account;
}

// Stepped programmatic scroll fires the passive listener reliably (mouse.wheel
// does not in this harness). Small waits let each rAF-batched chrome update land.
async function stepScroll(page: Page, delta: number, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(d => window.scrollBy(0, d), delta);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(280);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
});

test('first load does not run the indicator stretch', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.mobile-nav')).toBeVisible();
  const running = await page.evaluate(() =>
    [...document.querySelectorAll('.nav-indicator-fill')].map(el => el.getAnimations().length),
  );
  expect(running).toEqual([0]);
  expect(await page.locator('.mobile-nav').getAttribute('data-nav-dir')).toBeNull();
});

test('dark mode active fill lands with the indicator, not before it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const firstFrame = await page.evaluate(async () => {
    const nav = document.querySelector('.mobile-nav')!;
    const button = [...nav.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === 'Notifications')!;
    button.click();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const active = nav.querySelector('button.active')!;
    return {
      label: active.getAttribute('aria-label'),
      opacity: Number(getComputedStyle(active.querySelector('.nav-ico-fill')!).opacity),
    };
  });
  expect(firstFrame.label).toBe('Notifications');
  expect(firstFrame.opacity).toBeLessThan(0.5);

  await page.waitForTimeout(300);
  const settled = await page.evaluate(() => {
    const active = document.querySelector('.mobile-nav button.active')!;
    return {
      label: active.getAttribute('aria-label'),
      opacity: Number(getComputedStyle(active.querySelector('.nav-ico-fill')!).opacity),
    };
  });
  expect(settled).toEqual({ label: 'Notifications', opacity: 1 });
});

test('the collapsed pill surface clips to the active circle (Explore; Home slides off)', async ({ page }) => {
  await openApp(page, '/feed?view=explore');
  await stepScroll(page, 100);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-chrome', 'hidden');
  const clip = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.mobile-nav')!, '::before').clipPath,
  );
  expect(clip).toContain('inset(5px');
});

test('the collapsed nav box is unblurred and light mode adds a clipped shadow', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await stepScroll(page, 100);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-chrome', 'hidden');
  const state = await page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav')!;
    const fab = document.querySelector('.mobile-compose')!;
    return {
      navBackdrop: getComputedStyle(nav).backdropFilter,
      fabFilter: getComputedStyle(fab).filter,
      navFilter: getComputedStyle(nav).filter,
    };
  });
  expect(state.navBackdrop).toBe('none');
  expect(state.fabFilter).toBe('none');
  expect(state.navFilter).toContain('drop-shadow');
});
