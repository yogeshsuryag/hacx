import { test, expect } from '@playwright/test';

// Text-only stories (Ask HN / Show HN, no url) have no link card, so the body
// text under the title is the natural tap target. Tapping it must open the
// normal post screen.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test('tapping the body of a text-only post opens the post screen', async ({ page }) => {
  await page.route(url => url.pathname === '/api/hn' && url.searchParams.has('feed'), async route => {
    const response = await route.fetch();
    const body = await response.json();
    if (Array.isArray(body.items) && body.items.length) {
      const { url: _url, ...rest } = body.items[0];
      body.items[0] = { ...rest, title: 'Ask HN: Text only fixture', text: '<p>Body of a text-only Ask HN post with no article or browser link.</p>' };
    }
    await route.fulfill({ response, json: body });
  });
  await page.goto('/feed');
  const cell = page.locator('.home-feed-pane[data-pane="current"] article.story').filter({ hasText: 'Ask HN: Text only fixture' }).first();
  await expect(cell).toBeVisible({ timeout: 15000 });
  await expect(cell.locator('.x-card')).toHaveCount(0);
  const excerpt = cell.locator('.story-excerpt');
  await expect(excerpt).toBeVisible();
  await excerpt.click();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'post');
  await expect(page).toHaveURL(/post=/);
});
