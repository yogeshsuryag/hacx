import { test, expect, type Page } from '@playwright/test';

// Round 31: the nav island floats over an open Post sheet (Browser and
// Article). A tab tap there must close the sheet and still play the island slide.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Tab slide samples are Chromium-only.');
  await page.route('**/*', async route => {
    if (blockedHnHosts.has(new URL(route.request().url()).hostname)) { await route.abort('blockedbyclient'); return; }
    await route.continue();
  });
});

async function drag(page: Page, from: [number, number], to: [number, number], steps = 16) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0], y: from[1] + (to[1] - from[1]) * i / steps }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

async function tapTabAndSample(page: Page, label: string) {
  return page.evaluate(async label => {
    document.documentElement.dataset.chrome = 'expanded';
    [...document.querySelectorAll<HTMLButtonElement>('.mobile-nav button')].find(el => el.getAttribute('aria-label') === label)?.click();
    await new Promise(r => requestAnimationFrame(r));
    await new Promise(r => requestAnimationFrame(r));
    const incoming = document.querySelector<HTMLElement>('.screen-motion[data-active="true"]');
    const outgoing = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"]');
    return {
      screen: incoming?.dataset.screen,
      incoming: incoming?.getAnimations().map(a => (a as CSSAnimation).animationName).join(','),
      outgoing: outgoing?.getAnimations().map(a => (a as CSSAnimation).animationName).join(','),
      sheetOpen: !!document.querySelector('[aria-label="In-app browser"]'),
    };
  }, label);
}

async function openHome(page: Page) {
  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await page.waitForTimeout(300);
}

test('a tab tap from the Browser Post sheet closes it and slides the tab in', async ({ page }) => {
  await openHome(page);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const handle = sheet.getByRole('button', { name: 'Open post' });
  // The browser sheet is already visible while its entrance transform runs.
  // Start the CDP drag only once the handle can actually receive a pointer.
  await handle.click({ trial: true });
  const box = (await handle.boundingBox())!;
  await drag(page, [206, box.y + 10], [206, Math.max(40, box.y - 280)]);
  await expect(sheet.locator('.post-sheet')).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  const sample = await tapTabAndSample(page, 'Search');
  expect(sample).toEqual({ screen: 'explore', incoming: 'nav-slide-in-next', outgoing: 'nav-slide-out-next', sheetOpen: false });
  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('data-screen', 'home');
  await expect(sheet).toHaveCount(0);
});

test('a tab tap from the Article Post sheet slides like a tab switch', async ({ page }) => {
  await page.goto('/feed?view=reader&article=1988');
  const postSheet = page.locator('.screen-motion[data-active="true"] .post-sheet');
  await expect(postSheet).toBeVisible({ timeout: 15000 });
  await expect(postSheet.locator('.story-detail .story-actions')).toBeInViewport({ ratio: 0.98 });
  await postSheet.getByRole('button', { name: 'Open post' }).click({ trial: true });
  const box = (await postSheet.boundingBox())!;
  await drag(page, [206, box.y + 20], [206, 60]);
  await expect(postSheet).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  const sample = await tapTabAndSample(page, 'Search');
  expect(sample).toEqual({ screen: 'explore', incoming: 'nav-slide-in-next', outgoing: 'nav-slide-out-next', sheetOpen: false });
});

test('the docked Post sheet shows only the author row and the stats row', async ({ page }) => {
  await page.goto('/feed?view=reader&article=1988');
  const postSheet = page.locator('.screen-motion[data-active="true"] .post-sheet');
  await expect(postSheet).toHaveAttribute('data-peek', 'expanded', { timeout: 15000 });
  await page.waitForTimeout(800);
  const vh = page.viewportSize()!.height;
  const actions = postSheet.locator('.story-detail .story-actions');
  await expect(actions).toBeInViewport({ ratio: 0.98 });
  const box = (await actions.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(vh + 1);
  await expect(postSheet.locator('.story-detail .story-meta .author')).toBeInViewport();
  expect(Number(await postSheet.locator('.story-detail .x-card').first().evaluate(el => getComputedStyle(el).opacity))).toBe(0);
  await postSheet.getByRole('button', { name: 'Open post' }).click();
  await expect(postSheet).toHaveAttribute('data-peek', 'open');
  await expect.poll(async () => Number(await postSheet.locator('.story-detail .x-card').first().evaluate(el => getComputedStyle(el).opacity))).toBe(1);
});

test('after swiping the Browser Post sheet up, the reply pill and nav island sit like the Post screen', async ({ page }) => {
  await openHome(page);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(400);
  const card = page.locator('.story[data-item-id="1988"] .x-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  const handle = sheet.getByRole('button', { name: 'Open post' });
  // The browser sheet is already visible while its entrance transform runs.
  // Start the CDP drag only once the handle can actually receive a pointer.
  await handle.click({ trial: true });
  const box = (await handle.boundingBox())!;
  await drag(page, [206, box.y + 10], [206, Math.max(40, box.y - 280)]);
  await expect(sheet.locator('.post-sheet')).toHaveAttribute('data-peek', 'open', { timeout: 8000 });
  await expect(page.locator('html')).toHaveAttribute('data-chrome', 'expanded');
  const vh = page.viewportSize()!.height;
  await sheet.locator('.post-sheet').evaluate(async el => { await Promise.allSettled(el.getAnimations().map(a => a.finished)); });
  const pill = (await sheet.getByRole('button', { name: 'Post your reply' }).boundingBox())!;
  const nav = (await page.locator('.mobile-nav').boundingBox())!;
  expect(pill.y + pill.height).toBeLessThanOrEqual(nav.y + 2);
  expect(pill.y + pill.height).toBeGreaterThan(nav.y - 40);
  expect(nav.y + nav.height).toBeLessThanOrEqual(vh);
  for (const label of ['Home', 'Search', 'Notifications', 'Bookmarks', 'Find']) {
    await expect(page.locator('.mobile-nav').getByRole('button', { name: label, exact: true })).toHaveCSS('opacity', '1');
  }
});


test('the focused post’s body spans the full width under the avatar row', async ({ page }) => {
  await page.goto('/feed?post=1988');
  const detail = page.locator('.screen-motion[data-active="true"] .story-detail');
  await expect(detail.locator('.x-card').first()).toBeVisible({ timeout: 15000 });
  const box = async (sel: string) => (await detail.locator(sel).first().boundingBox())!;
  const avatar = await box('.story-layout > .avatar');
  const author = await box('.story-meta .author');
  expect(author.x).toBeGreaterThan(avatar.x + avatar.width - 2);
  for (const sel of ['.story-title', '.x-card', '.detail-timestamp']) {
    const b = await box(sel);
    expect(Math.abs(b.x - avatar.x), sel).toBeLessThanOrEqual(2);
    expect(b.width, sel).toBeGreaterThan(avatar.width + 200);
  }
  const actions = await box('.story-actions');
  const title = await box('.story-title');
  expect(actions.x).toBeLessThanOrEqual(avatar.x + 1);
  expect(actions.width).toBeGreaterThanOrEqual(title.width);

  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  const feed = page.locator('.home-feed-pane[data-pane="current"] article.story:not(.story-detail)').first();
  const feedAvatar = (await feed.locator('.story-side > .avatar').boundingBox())!;
  const feedTitle = (await feed.locator('.story-title').boundingBox())!;
  expect(feedTitle.x).toBeGreaterThan(feedAvatar.x + feedAvatar.width - 2);
});

test('the article discussion follows the reader’s light theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => document.documentElement.dataset.theme = 'light');
  await page.goto('/feed?view=reader&article=1988');
  const postSheet = page.locator('.screen-motion[data-active="true"] .post-sheet');
  await expect(postSheet).toBeVisible({ timeout: 15000 });
  await expect(postSheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const color = await postSheet.locator('.story-detail .story-meta .author').evaluate(el => getComputedStyle(el).color);
  const rgb = color.match(/\d+/g)!.slice(0, 3).map(Number);
  expect(rgb[0] + rgb[1] + rgb[2]).toBeLessThan(330);
});
