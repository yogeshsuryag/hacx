import { test, expect } from '@playwright/test';

// Round 18a: nested replies sit in the parent's avatar column (X threads), so
// no avatar is clipped at any depth, and a thread line joins them.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

test('a reply to a reply shows its whole avatar, aligned with the parent, joined by a thread line', async ({ page }) => {
  await page.goto('/feed?post=1000');
  const nested = page.locator('.x-detail .comment-children .comment-head > .avatar').first();
  await expect(nested).toBeVisible({ timeout: 15000 });
  const parent = page.locator('.x-detail .comment.depth-0 > .comment-head > .avatar').first();
  const [a, b] = [(await nested.boundingBox())!, (await parent.boundingBox())!];
  expect(Math.round(a.x)).toBe(Math.round(b.x));
  expect(a.width).toBe(40);
  // Nothing clips the avatar: its left edge is the topmost element there.
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.avatar') !== null, [a.x + 3, a.y + a.height / 2]);
  expect(hit).toBe(true);
  const line = await page.locator('.x-detail .comment.depth-0 > .comment-subtree').first().evaluate(el => getComputedStyle(el, '::before').width);
  expect(line).toBe('2px');
});
