import { test, expect } from '@playwright/test';

// Public SSR landing page at / for signed-out first-time visitors, and auto-redirect to /feed for returning visitors.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, storageState: { cookies: [], origins: [] } });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

test('landing page matches the Hacx welcome layout and enters /feed on Continue without account', async ({ page }) => {
  await page.goto('/');
  const landing = page.locator('.landing-page');
  await expect(landing).toBeVisible();
  await expect(landing.getByRole('heading', { name: 'hacx', level: 1 })).toBeVisible();
  await expect(landing.getByText('A Better Tech Twitter', { exact: true })).toBeVisible();
  await expect(landing.getByText('Public Beta · v0.1.0', { exact: true })).toBeVisible();
  const getApp = landing.locator('.start-primary');
  await expect(getApp).toHaveText('Get the app');
  await expect(getApp).toHaveCSS('background-color', 'rgb(239, 98, 45)');
  await expect(landing.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/feed?login=1');
  const guest = landing.getByRole('link', { name: 'Continue without account' });
  await expect(guest).toHaveAttribute('href', '/feed');
  await expect(landing).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(landing.locator('.landing-details')).toHaveCount(0);
  const footer = landing.locator('.start-footer');
  await expect(footer.getByRole('link', { name: 'About' })).toHaveAttribute('href', '/about');
  await expect(footer.getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/faq');
  await expect(footer.getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/blog');
  await expect(footer.getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/connect');
  const endsAtFooter = await landing.evaluate((el) => {
    const stage = el.lastElementChild;
    const dock = stage?.lastElementChild;
    return stage?.classList.contains('landing-hero-stage') === true
      && dock?.classList.contains('start-dock') === true
      && dock.lastElementChild?.classList.contains('start-footer') === true;
  });
  expect(endsAtFooter).toBe(true);

  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  await page.screenshot({ path: test.info().outputPath('landing.png') });
  await guest.click();
  await expect(page).toHaveURL(/\/feed/);
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.landing-page')).toHaveCount(0);

  // Subsequent visit to / auto-redirects to /feed.
  await page.goto('/');
  await expect(page).toHaveURL(/\/feed/);
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
});

test('Sign in on the landing page navigates to /feed and opens HN login', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/feed/);
  await expect(page.locator('dialog[open]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('dialog[open] input[type="password"]')).toBeVisible();
});

test('Get the app lazy-loads the Hacx-themed PWA install dialog and uses beforeinstallprompt', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    const win = window as Window & { __installCalls?: number };
    win.__installCalls = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.defineProperty(event, 'prompt', { value: () => { win.__installCalls = (win.__installCalls || 0) + 1; return Promise.resolve(); } });
    Object.defineProperty(event, 'userChoice', { value: Promise.resolve({ outcome: 'dismissed' }) });
    window.dispatchEvent(event);
  });
  const landing = page.locator('.landing-page');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  await expect(page.locator('pwa-install')).toHaveCount(0);
  await landing.locator('.start-primary').click();
  const install = page.locator('pwa-install');
  await expect(install).toBeAttached({ timeout: 10000 });
  await expect.poll(async () => install.evaluate(el => el.getAttribute('manifest-url'))).toBe('/manifest.webmanifest');
  await expect.poll(async () => install.evaluate(el => getComputedStyle(el).getPropertyValue('--tint-color').trim())).toBe('#ef622d');
});

test('footer Get the app lazy-loads the PWA install dialog even without beforeinstallprompt', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  await expect(page.locator('pwa-install')).toHaveCount(0);
  await page.locator('.start-footer').getByRole('link', { name: 'Get the app' }).click();
  await expect(page.locator('pwa-install')).toBeAttached({ timeout: 10000 });
});

test('legacy shared post links redirect permanently from /?post= to /feed?post=', async ({ page }) => {
  const response = await page.request.get('/?post=1000', { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  expect(response.headers()['location']).toMatch(/\/feed\?post=1000$/);

  await page.goto('/?post=1000');
  await expect(page).toHaveURL(/\/feed\?post=1000/);
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await expect(page.locator('.landing-page')).toHaveCount(0);
});

test('landing motion is off when the user prefers reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const landing = page.locator('.landing-page');
  await expect(landing).toBeVisible();
  await expect(landing.locator('.start-hero')).toHaveCSS('animation-name', 'none');
  await expect(landing.locator('.start-dock')).toHaveCSS('animation-name', 'none');
  await expect(landing.locator('.start-primary')).toHaveCSS('animation-name', 'none');
});
