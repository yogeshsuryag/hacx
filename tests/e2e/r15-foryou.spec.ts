import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const cssStory = 'A new CSS typography engine';

// Neighbouring Home tabs stay in the DOM, so every feed assertion is scoped to
// the visible For you pane.
const activeStories = (page: Page) => page.locator('.home-feed-pane[data-pane="current"] article.story');

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
  await accountResponse;
  await expect(activeStories(page).first()).toBeVisible({ timeout: 15000 });
}

async function storyTitles(page: Page): Promise<string[]> {
  return activeStories(page).locator('.story-title').allTextContents();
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

test('followed topic re-ranks For you and shows the reason label', async ({ page }) => {
  await openApp(page);
  const card = page.locator('.topic-picker-card');
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Choose what you want to see' })).toBeVisible();

  const before = await storyTitles(page);
  const beforeIndex = before.findIndex(title => title.includes(cssStory));
  expect(beforeIndex, 'the CSS story must be in the initial feed').toBeGreaterThanOrEqual(0);

  const design = card.getByRole('button', { name: 'Design' });
  await design.click();
  await expect(design).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(activeStories(page).first()).toBeVisible({ timeout: 15000 });
  await expect(card).toHaveCount(0);

  const cssArticle = activeStories(page).filter({ hasText: cssStory }).first();
  await expect(cssArticle.locator('.story-reason')).toHaveText('Because you follow Design');
  await expect.poll(async () => {
    const titles = await storyTitles(page);
    return titles.findIndex(title => title.includes(cssStory));
  }, 'the followed topic lifts the CSS story in the feed').toBeLessThan(beforeIndex);
});

test('not interested hides a post until Reset For You', async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  await openApp(page);
  const first = activeStories(page).first();
  const title = (await first.locator('.story-title').textContent() || '').trim();
  expect(title).not.toBe('');

  await first.getByRole('button', { name: 'Post options' }).click();
  await page.getByRole('menuitem', { name: 'Not interested in this post' }).click();
  await expect(activeStories(page).filter({ hasText: title })).toHaveCount(0);
  await expect(page.getByText('You’ll see fewer posts like this')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();

  await page.reload();
  await expect(activeStories(page).first()).toBeVisible({ timeout: 15000 });
  await expect(activeStories(page).filter({ hasText: title })).toHaveCount(0);

  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Your topics' })).toBeVisible();
  await page.getByRole('button', { name: 'Reset For You' }).click();
  await expect(page.getByText('For you was reset')).toBeVisible();

  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Home' }).click();
  await expect(activeStories(page).filter({ hasText: title }).first()).toBeVisible({ timeout: 15000 });
});

test('show more like this confirms with a toast', async ({ page }) => {
  await openApp(page);
  await activeStories(page).first().getByRole('button', { name: 'Post options' }).click();
  await page.getByRole('menuitem', { name: 'Show more like this' }).click();
  await expect(page.getByText('Got it — more like this in For you')).toBeVisible();
});

test('not interested collapses the post in place and Undo restores it to the same slot', async ({ page }) => {
  await openApp(page);
  const second = activeStories(page).nth(1);
  const title = (await second.locator('.story-title').textContent() || '').trim();
  const before = await storyTitles(page);
  // Record the collapse (it can finish before a poll would see it).
  await page.evaluate(() => {
    const original = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      if (Array.isArray(frames) && frames.some(frame => 'height' in frame)) (window as unknown as { __collapsed?: string }).__collapsed = this.getAttribute('data-item-id') || '';
      return original.call(this, frames, options);
    } as typeof original;
  });
  const id = await second.getAttribute('data-item-id');
  await second.getByRole('button', { name: 'Post options' }).click();
  await page.getByRole('menuitem', { name: 'Not interested in this post' }).click();
  // The row animates its height away before it leaves the DOM.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __collapsed?: string }).__collapsed)).toBe(id);
  await expect(activeStories(page).filter({ hasText: title })).toHaveCount(0);
  // The rest of the feed is not reshuffled.
  expect(await storyTitles(page)).toEqual(before.filter(t => t !== before[1]));
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => storyTitles(page)).toEqual(before);
});

test('picking topics in the card does not reshuffle the posts on screen', async ({ page }) => {
  await openApp(page);
  const before = await storyTitles(page);
  const card = page.locator('.topic-picker-card');
  await card.getByRole('button', { name: 'Design' }).click();
  await expect(card.getByRole('button', { name: 'Design' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(800);
  expect(await storyTitles(page)).toEqual(before);
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card).toHaveCount(0);
});
