import { test, expect } from '@playwright/test';

async function openApp(page: import('@playwright/test').Page) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
  await account;
}

// Stepped programmatic scroll reliably fires the scroll events the chrome
// tracker listens to (mouse.wheel is unreliable here).
async function stepScroll(page: import('@playwright/test').Page, delta: number, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(d => window.scrollBy(0, d), delta);
    await page.waitForTimeout(30);
  }
}

const instant = (durations: string) => durations.split(',').every(value => /^\s*0(?:s|ms)\s*$/.test(value));

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
});

test('FAB is visible on Home only and returns after Back', async ({ page }) => {
  await openApp(page);
  const fab = page.locator('.mobile-compose');
  await expect(fab).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await nav.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(fab).toBeHidden();
  await nav.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(fab).toBeHidden();
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(fab).toBeVisible();

  const active = page.locator('.screen-motion[data-active="true"]');
  const story = active.getByRole('button', { name: /^Fixture story \d+$/ }).first();
  await expect(story).toBeVisible({ timeout: 15000 });
  await story.click();
  await expect(page).toHaveURL(/post=\d+/);
  await expect(fab).toBeHidden();
  await active.getByRole('button', { name: 'Go back' }).click();
  await expect(fab).toBeVisible();
});

test('bottom nav is a fixed pill that never hides on scroll', async ({ page }) => {
  await openApp(page);
  const nav = page.locator('.mobile-nav');
  const geometry = await nav.evaluate(el => {
    const style = getComputedStyle(el);
    return { position: style.position, radius: parseFloat(style.borderTopLeftRadius) };
  });
  expect(geometry.position).toBe('fixed');
  expect(geometry.radius).toBeGreaterThanOrEqual(24);

  await stepScroll(page, 200);
  await expect(page.locator('.app-shell')).toHaveClass(/chrome-hidden/);
  await expect(nav).not.toHaveClass(/chrome-hidden/);
  const transform = await nav.evaluate(el => getComputedStyle(el).transform);
  expect(transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);
});

test('header hides on scroll down and returns on scroll up', async ({ page }) => {
  await openApp(page);
  const topbar = page.locator('.mobile-topbar');
  await expect(topbar).toBeVisible();
  await stepScroll(page, 200);
  await expect(page.locator('.app-shell')).toHaveClass(/chrome-hidden/);
  await expect(topbar).toHaveClass(/chrome-hidden/);
  await stepScroll(page, -200);
  await expect(page.locator('.app-shell')).not.toHaveClass(/chrome-hidden/);
  await expect(topbar).not.toHaveClass(/chrome-hidden/);
});

test('active Home tab is a solid pill with no sliding indicator', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.home-tab-indicator')).toHaveCount(0);
  const active = page.locator('.screen-motion[data-active="true"] .home-feed-tabs [role="tab"][aria-selected="true"]');
  await expect(active).toBeVisible();
  const style = await active.evaluate(el => {
    const computed = getComputedStyle(el);
    return { background: computed.backgroundColor, radius: parseFloat(computed.borderTopLeftRadius) };
  });
  expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(style.radius).toBeGreaterThanOrEqual(18);
});

test('dark chrome nav is opaque and the active item has a white circle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const nav = page.locator('.mobile-nav');
  expect(await nav.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe('rgb(11, 11, 11)');
  const active = nav.locator('button.active');
  await expect(active).toBeVisible();
  const circle = await active.evaluate(el => {
    const style = getComputedStyle(el, '::before');
    return { background: style.backgroundColor, width: parseFloat(style.width) };
  });
  expect(circle.background).toBe('rgb(255, 255, 255)');
  expect(circle.width).toBeGreaterThanOrEqual(36);
});

test('reduced motion makes FAB and nav transitions instant', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const fabDuration = await page.locator('.mobile-compose').evaluate(el => getComputedStyle(el).transitionDuration);
  const navDuration = await page.locator('.mobile-nav').evaluate(el => getComputedStyle(el).transitionDuration);
  expect(instant(fabDuration)).toBe(true);
  expect(instant(navDuration)).toBe(true);
});
