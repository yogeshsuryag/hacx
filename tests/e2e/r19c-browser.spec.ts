import { test, expect, type Page } from '@playwright/test';

// Round 19c: X's in-app browser (x-vid-b) for every non-article link.
test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

async function openSheet(page: Page, id: number) {
  await page.goto(`/?post=${id}`);
  const card = page.locator('.story-detail .x-card');
  await expect(card.locator('.x-card-title')).toContainText('fixture page', { timeout: 15000 });
  await card.click();
  const sheet = page.getByRole('dialog', { name: 'In-app browser' });
  await expect(sheet).toBeVisible();
  return sheet;
}
const longArticle = { title: 'A long page', author: '', url: 'https://example.test/story', site: 'example.test', content: Array.from({ length: 40 }, (_, i) => `<p>Reader paragraph ${i} with enough words to scroll the sheet a good way down.</p>`).join('') };

test('no top bar; a floating pill (close, padlock domain, reader, share) with a blue progress line, and the post overlay', async ({ page }) => {
  const sheet = await openSheet(page, 1988);
  await expect(sheet.locator('.web-topbar')).toHaveCount(0);
  await expect.poll(async () => Math.round((await sheet.locator('.web-content').boundingBox())!.y)).toBe(0);
  const pill = sheet.locator('.web-pill');
  await expect(pill.getByRole('button', { name: 'Close browser' })).toBeVisible();
  await expect(pill.locator('.web-address')).toContainText('example.test');
  await expect(pill.getByRole('button', { name: 'Reader view' })).toHaveAttribute('aria-pressed', 'false');
  await expect(pill.getByRole('button', { name: 'Share or open in browser' })).toBeVisible();
  expect(await pill.locator('.web-progress > span').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(29, 155, 240)');
  const pillBox = (await pill.boundingBox())!, post = sheet.locator('.web-post'), postBox = (await post.boundingBox())!;
  expect(pillBox.y + pillBox.height).toBeLessThanOrEqual(postBox.y);
  expect(postBox.y + postBox.height).toBeGreaterThan(880);
  await expect(post).toContainText('fixture');
  await expect(post).toContainText('Frameable fixture article');
  await expect(post.getByRole('button', { name: 'HN discussion' })).toContainText('3');
  await post.getByRole('button', { name: 'Discuss', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible();
});

test('the reader toggle swaps in the Article view and back to the page', async ({ page }) => {
  await page.route(url => url.pathname === '/api/reader', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(longArticle) }));
  const sheet = await openSheet(page, 1988);
  await expect(sheet.locator('iframe')).toHaveAttribute('src', /frame-ok/);
  const toggle = sheet.getByRole('button', { name: 'Reader view' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('iframe')).toHaveCount(0);
  await expect(sheet.locator('.article-view h1')).toHaveText('A long page');
  await toggle.click();
  await expect(sheet.locator('iframe')).toHaveAttribute('src', /frame-ok/);
});

test('scrolling down slides the pill and post overlay off the bottom; scrolling up brings them straight back', async ({ page }) => {
  await page.route(url => url.pathname === '/api/reader', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(longArticle) }));
  const sheet = await openSheet(page, 1989);
  await expect(sheet.locator('.article-view h1')).toHaveText('A long page');
  const chrome = sheet.locator('.web-chrome');
  const scroll = (dy: number) => sheet.locator('.web-content').evaluate((el, d) => el.scrollBy(0, d), dy);
  for (let i = 0; i < 4; i++) { await scroll(120); await page.waitForTimeout(40); }
  await expect(chrome).toHaveClass(/is-hidden/);
  await expect.poll(async () => (await sheet.locator('.web-pill').boundingBox())!.y).toBeGreaterThan(915);
  await scroll(-60);
  await expect(chrome).not.toHaveClass(/is-hidden/);
});

test('drag down dismisses: the sheet scales down with rounded corners, the backdrop fades, release slides it off', async ({ page }) => {
  await page.route(url => url.pathname === '/api/reader', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(longArticle) }));
  const sheet = await openSheet(page, 1989);
  await expect(sheet.locator('.article-view h1')).toHaveText('A long page');
  await page.waitForTimeout(350);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300 }] });
    for (const y of [330, 380, 440, 500]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y }] });
    const mid = await sheet.evaluate(el => {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { scale: m.a, y: m.f, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), drag: Number(getComputedStyle(el.parentElement!).getPropertyValue('--web-drag')) };
    });
    expect(mid.y).toBeGreaterThan(150);
    expect(mid.scale).toBeLessThan(1);
    expect(mid.scale).toBeGreaterThan(0.9);
    expect(mid.radius).toBe(16);
    expect(mid.drag).toBeGreaterThan(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
  await expect(sheet).toHaveCount(0);
});

test('while loading: a black screen with a spinner', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === '/api/frame', async route => { await gate; await route.continue(); });
  const sheet = await openSheet(page, 1988);
  const loading = sheet.locator('.web-loading');
  await expect(loading.locator('.hacx-feed-spinner')).toBeVisible();
  expect(await loading.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 0, 0)');
  release();
  await expect(sheet.locator('iframe.is-loaded')).toBeVisible();
  await expect(loading).toHaveCount(0);
});
