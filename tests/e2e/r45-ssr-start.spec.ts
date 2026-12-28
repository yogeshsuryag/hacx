import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const hydrationWarnings = (page: import('@playwright/test').Page) => {
  const seen: string[] = [];
  page.on('console', message => { if (/hydrat|didn't match|did not match/i.test(message.text())) seen.push(message.text().slice(0, 300)); });
  return seen;
};

test('the landing page is server-rendered at / and hydrates without warnings', async ({ page, request, baseURL }) => {
  const response = await request.get(`${baseURL}/`);
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('class="landing-page"');
  expect(html).toContain('A Better Tech Twitter');
  expect(html).toContain('Public Beta · v0.1.0');
  expect(html).not.toContain('class="landing-details"');
  expect(html).toContain('class="start-footer"');
  for (const href of ['/about', '/faq', '/blog', '/connect']) {
    expect(html).toContain(`href="${href}"`);
  }
  const head = html.slice(0, html.indexOf('</head>'));
  expect(head).not.toContain('noindex');
  expect(response.headers()['x-robots-tag'] ?? '').not.toContain('noindex');

  const warnings = hydrationWarnings(page);
  await page.goto('/');
  await expect(page.locator('.landing-page')).toBeVisible();
  await page.waitForTimeout(500);
  expect(warnings).toEqual([]);
});

test('returning visitors with localStorage or cookie auto-redirect to /feed cleanly', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hacx-start-seen', 'true'));
  const warnings = hydrationWarnings(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/feed/);
  await expect(page.locator('.landing-page')).toHaveCount(0);
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  expect(warnings).toEqual([]);

  // Cookie synced during first redirect enables server-side 307 redirect on subsequent visits.
  const serverRedirect = await page.request.get('/', { maxRedirects: 0 });
  expect(serverRedirect.status()).toBe(307);
  expect(serverRedirect.headers()['location']).toMatch(/\/feed$/);
});

test('Sign in clicked before JS finishes loading still opens HN login on /feed', async ({ page }) => {
  await page.route(/\.(?:tsx?|jsx?|mjs)(?:\?.*)?$/, async route => { await new Promise(done => setTimeout(done, 1200)); await route.continue(); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/feed/);
  await expect(page.locator('dialog[open] input[type="password"]')).toBeVisible({ timeout: 30000 });
});
