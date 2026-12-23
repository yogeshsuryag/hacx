import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
});

test('rendered viewport meta keeps the content in view when the keyboard opens', async ({ page }) => {
  const html = await page.request.get('/feed').then(response => response.text());
  const tag = /<meta\b[^>]*name="viewport"[^>]*>/i.exec(html)?.[0];
  expect(tag, 'SSR HTML must render a viewport meta tag').toBeDefined();
  expect(tag).toContain('interactive-widget=resizes-content');
});

test('sign-in form stays above an emulated on-screen keyboard', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Create post' }).first().click();
  await expect(page.getByRole('heading', { name: 'Sign in with Hacker News' })).toBeVisible();
  const username = page.getByLabel('Username');
  const password = page.getByLabel('Password');
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });

  // Shrink the layout viewport the way interactive-widget=resizes-content does
  // when Android's keyboard comes up, then nudge the visualViewport listeners.
  await page.setViewportSize({ width: 412, height: 500 });
  await page.evaluate(() => window.visualViewport?.dispatchEvent(new Event('resize')));
  await username.focus();
  await page.evaluate(() => window.visualViewport?.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(400);

  const dialog = page.locator('dialog[open]:not(.composer-dialog)');
  await expect(dialog).toBeVisible();
  const vvHeight = await dialog.evaluate(element => (element as HTMLElement).style.getPropertyValue('--vv-height'));
  expect(vvHeight, 'the visual-viewport hook must size the sheet').not.toBe('');

  for (const [label, locator] of [['username', username], ['password', password], ['Sign in button', submit]] as const) {
    const box = await locator.boundingBox();
    expect(box, `${label} must have a bounding box`).not.toBeNull();
    expect(box!.y, `${label} must begin inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, `${label} must stay above the keyboard (500px)`).toBeLessThanOrEqual(500);
  }
});
