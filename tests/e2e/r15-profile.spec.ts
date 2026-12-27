import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page, url = '/feed') {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto(url);
  await account;
}
const signIn = (page: Page) => page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
const userRequests = (page: Page) => {
  const names: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/hn' && url.searchParams.get('action') === 'user') names.push(url.searchParams.get('name') || '');
  });
  return names;
};
const activeScreen = (page: Page) => page.locator('.screen-motion[data-active="true"]');

test.describe('mobile', () => {
  test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test('signed out, the account drawer shows a sign-in prompt and never another user', async ({ page }) => {
    const names = userRequests(page);
    await openApp(page);
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.locator(".side-drawer").getByRole("button", { name: /profile/i }).click();
    const panel = activeScreen(page).locator('.signed-out-profile');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('heading', { name: /not signed in/i })).toBeVisible();
    await expect(page.getByText(/\bdang\b/)).toHaveCount(0);
    expect(names).toEqual([]);
    await panel.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('dialog', { name: 'Sign in to Hacx' })).toBeVisible();
  });

  test('signed in, the account drawer opens your own profile, even from someone else’s', async ({ page }) => {
    await signIn(page);
    const names = userRequests(page);
    await openApp(page);
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.locator(".side-drawer").getByRole("button", { name: /profile/i }).click();
    await expect(page).toHaveURL(/user=fixture/);
    await expect(activeScreen(page).locator('.profile-tabs')).toBeVisible({ timeout: 15000 });
    await openApp(page, '/feed?user=other-user');
    await expect(page).toHaveURL(/user=other-user/);
    await page.locator('.mobile-nav').getByRole("button", { name: "Home" }).click();
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page.locator(".side-drawer").getByRole("button", { name: /profile/i }).click();
    await expect(page).toHaveURL(/user=fixture/);
    expect(names).not.toContain('dang');
  });
});

test('desktop sidebar Profile goes to your own profile, or the signed-out prompt', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  await page.locator('.sidebar nav button[aria-label="Profile"]').click();
  await expect(activeScreen(page).locator('.signed-out-profile')).toBeVisible();
  await signIn(page);
  await openApp(page);
  await page.locator('.sidebar nav button[aria-label="Profile"]').click();
  await expect(page).toHaveURL(/user=fixture/);
});
