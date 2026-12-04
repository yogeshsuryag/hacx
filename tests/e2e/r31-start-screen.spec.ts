import { test, expect } from '@playwright/test';

// Round 32: Hacx-themed start screen for signed-out visitors on first launch.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, storageState: { cookies: [], origins: [] } });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

test('start screen shows the Hacx welcome and continues as a guest', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('dialog', { name: 'Welcome to Hacx' });
  await expect(start).toBeVisible();
  await expect(start.getByText('Hacx', { exact: true })).toBeVisible();
  await expect(start.getByRole('heading', { name: 'The stories hackers are talking about' })).toBeVisible();
  const getApp = start.getByRole('button', { name: 'Get the app' });
  await expect(getApp).toBeVisible();
  await expect(getApp).toHaveCSS('background-color', 'rgb(239, 98, 45)');
  await expect(start.getByText('Already have an account?')).toBeVisible();
  await expect(start.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(start).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await page.screenshot({ path: test.info().outputPath('start.png') });
  await start.getByRole('button', { name: 'Continue without account' }).click();
  await expect(start).toHaveCount(0);
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.reload();
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
});

test('Sign in on the start screen opens the HN login', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('dialog', { name: 'Welcome to Hacx' }).getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
  await expect(page.locator('dialog[open]')).toBeVisible();
  await expect(page.locator('dialog[open] input[type="password"]')).toBeVisible();
});

test('shared post links skip the start screen', async ({ page }) => {
  await page.goto('/?post=1000');
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
});

test('Get the app lazy-loads the Hacx-themed PWA install dialog', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('pwa-install')).toHaveCount(0);
  await page.getByRole('dialog', { name: 'Welcome to Hacx' }).getByRole('button', { name: 'Get the app' }).click();
  const install = page.locator('pwa-install');
  await expect(install).toBeAttached({ timeout: 10000 });
  await expect.poll(async () => install.evaluate(el => el.getAttribute('manifest-url'))).toBe('/manifest.webmanifest');
  await expect.poll(async () => install.evaluate(el => getComputedStyle(el).getPropertyValue('--tint-color').trim())).toBe('#ef622d');
});

test('start screen motion is off when the user prefers reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const start = page.getByRole('dialog', { name: 'Welcome to Hacx' });
  await expect(start).toBeVisible();
  await expect(start.locator('.start-mark-wrap')).toHaveCSS('animation-name', 'none');
  await expect(start.getByRole('heading', { name: 'The stories hackers are talking about' })).toHaveCSS('animation-name', 'none');
  await expect(start.getByRole('button', { name: 'Get the app' })).toHaveCSS('animation-name', 'none');
});
