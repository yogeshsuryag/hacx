import { expect, test } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const hydrationWarnings = (page: import('@playwright/test').Page) => {
  const seen: string[] = [];
  page.on('console', message => { if (/hydrat|didn't match|did not match/i.test(message.text())) seen.push(message.text().slice(0, 300)); });
  return seen;
};

test('the start screen is in the initial HTML and hydrates without warnings', async ({ page, request, baseURL }) => {
  const html = await (await request.get(`${baseURL}/`)).text();
  expect(html).toContain('class="start-screen"');
  expect(html).toContain('A Better Tech Twitter');
  expect(html).toContain('Public Beta · v0.1.0');
  const warnings = hydrationWarnings(page);
  await page.goto('/');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(warnings).toEqual([]);
});

test('Continue pressed before hydration still dismisses the start screen', async ({ page }) => {
  const warnings = hydrationWarnings(page);
  await page.route(/\.(?:tsx?|jsx?|mjs)(?:\?.*)?$/, async route => { await new Promise(done => setTimeout(done, 1500)); await route.continue(); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html[data-hydrated="1"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Continue without account' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 30000 });
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
  await page.reload();
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 30000 });
  await expect(page.locator('.start-screen')).toHaveCount(0);
  expect(warnings).toEqual([]);
});

test('Sign in pressed before hydration opens the login once hydrated', async ({ page }) => {
  await page.route(/\.(?:tsx?|jsx?|mjs)(?:\?.*)?$/, async route => { await new Promise(done => setTimeout(done, 1500)); await route.continue(); });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('dialog', { name: 'Welcome to Hacx' })).toHaveCount(0);
  await expect(page.locator('dialog[open] input[type="password"]')).toBeVisible({ timeout: 30000 });
});

test('returning visitors never paint the start screen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('hacx-start-seen', 'true'));
  const warnings = hydrationWarnings(page);
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => document.documentElement.dataset.start === 'seen');
  const display = await page.evaluate(() => { const el = document.querySelector('.start-screen'); return el ? getComputedStyle(el).display : 'none'; });
  expect(display).toBe('none');
  await expect(page.locator('html[data-hydrated="1"]')).toBeAttached({ timeout: 20000 });
  await expect(page.locator('.start-screen')).toHaveCount(0);
  expect(warnings).toEqual([]);
});
