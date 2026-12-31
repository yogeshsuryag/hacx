import { test, expect, type Locator, type Page } from '@playwright/test';

// After expand-to-post from the in-app browser or the article reader, the
// thread scroller (not the window) must collapse the nav island and drop the
// reply bar, same as a normal post view.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(300);
}

async function expandOpen(page: Page, root: Locator) {
  const sheet = root.locator('.post-sheet');
  await expect(sheet.getByRole('button', { name: 'Open post' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Open post' }).click();
  await expect(sheet).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
  const thread = sheet.locator('.post-sheet-thread');
  await expect(thread).toBeVisible();
  await thread.evaluate(el => {
    if (!el.querySelector('[data-test-scroll-pad]')) {
      const pad = document.createElement('div');
      pad.setAttribute('data-test-scroll-pad', '1');
      pad.style.height = '1400px';
      el.appendChild(pad);
    }
  });
  return { sheet, thread };
}

async function scrollThread(thread: Locator, page: Page, dy: number, n: number) {
  for (let i = 0; i < n; i++) {
    await thread.evaluate((el, d) => { el.scrollBy(0, d); }, dy);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(450);
}

async function expectCollapsed(page: Page, thread: Locator) {
  const pill0 = (await thread.locator('.reply-prompt').boundingBox())!;
  await scrollThread(thread, page, 120, 6);
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'hidden');
  const home = (await page.locator('.mobile-nav button:first-of-type').boundingBox())!;
  expect(home.width).toBeLessThan(80);
  const pill = (await thread.locator('.reply-prompt').boundingBox())!;
  expect(pill.y).toBeGreaterThan(pill0.y + 40);
  expect(Math.abs((pill.y + pill.height / 2) - (home.y + home.height / 2))).toBeLessThan(8);
}

test('expand-to-post from the in-app browser collapses the nav and drops the reply bar', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const { thread } = await expandOpen(page, sheet);
  await expect(thread.locator('.reply-prompt')).toBeVisible({ timeout: 15000 });
  await expectCollapsed(page, thread);
});

test('expand-to-post from the article reader collapses the nav and drops the reply bar', async ({ page }) => {
  await openHome(page);
  await page.getByRole('tab', { name: 'Top' }).click();
  const card = page.locator('.home-feed-pane[data-pane="current"] .story[data-item-id="1987"] .x-card[data-kind="article"]');
  await expect(card).toBeVisible({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const article = page.locator('.screen-motion[data-active="true"] .x-article');
  await expect(article.locator('.reader-article h1')).toBeVisible({ timeout: 15000 });
  const { thread } = await expandOpen(page, article);
  await expect(thread.locator('.reply-prompt')).toBeVisible({ timeout: 15000 });
  await expectCollapsed(page, thread);
});
