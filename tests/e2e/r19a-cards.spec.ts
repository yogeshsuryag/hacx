import { test, expect } from '@playwright/test';

// Round 19a: X link cards. Long reads (server extraction) get the large 16:9
// card and open the Article view; everything else gets the compact 1:1 card
// and opens the in-app browser on phones, a new tab on desktop.

test.describe('phone', () => {
  test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test('a long read gets the article card (no cover; in post detail: attribution and a 3-line excerpt) and opens the Article view', async ({ page }) => {
    await page.goto('/feed?post=1987');
    const card = page.locator('.story-detail .x-card-large');
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.reader-open')).toHaveCount(0);
    await expect(card.locator('img, .x-card-cover')).toHaveCount(0);
    await expect(page.locator('.story-detail .story-title')).toHaveText('Long read fixture essay');
    await expect(card.locator('.x-card-title')).toHaveCount(0);
    await expect(card.locator('.x-card-duration')).toContainText('4 min read');
    expect(await card.locator('.x-card-excerpt').evaluate(el => getComputedStyle(el).webkitLineClamp)).toBe('3');
    await expect(card.locator('.x-card-site')).toHaveText('example.test');
    await card.click();
    await expect(page.locator('.reader-screen')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);
  });

  test('any other link gets the compact card (1:1 image, title, domain) and opens the in-app browser', async ({ page }) => {
    await page.goto('/feed?post=1988');
    const card = page.locator('.story-detail .x-card-compact');
    await expect(card.locator('img')).toBeVisible({ timeout: 15000 });
    const thumb = (await card.locator('.x-card-thumb').boundingBox())!;
    expect(Math.round(thumb.width)).toBe(Math.round(thumb.height));
    await expect(card.locator('.x-card-title')).toHaveText('Frameable fixture page');
    await expect(card.locator('.x-card-site')).toHaveText('example.test');
    await card.click();
    await expect(page.getByRole('dialog', { name: 'In-app browser' })).toBeVisible();
  });
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the compact card opens a new tab; the article card opens the Article view in place', async ({ page }) => {
    await page.goto('/feed?post=1988');
    const card = page.locator('.story-detail .x-card-compact');
    await expect(card.locator('.x-card-title')).toHaveText('Frameable fixture page', { timeout: 15000 });
    expect(await card.getAttribute('target')).toBe('_blank');
    const popup = page.waitForEvent('popup');
    await card.click();
    await (await popup).close();
    await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);
    await page.goto('/feed?post=1987');
    await page.locator('.story-detail .x-card-large').click({ timeout: 15000 });
    await expect(page.locator('.reader-screen')).toBeVisible();
  });
});

test('metadata is keyed by post id only', async ({ request }) => {
  expect((await request.get('/api/preview?id=abc')).status()).toBe(400);
  const ignored = await (await request.get('/api/preview?id=1000&url=http://127.0.0.1:1/')).json();
  expect(ignored.url).toBe('https://example.test/story');
  expect(ignored.kind).toBe('link');
});
