import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
  await accountResponse;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

function storyLink(page: Page, id: number) {
  return page.locator(`.story[data-item-id="${id}"] .x-card`).first();
}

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

test.describe('mobile in-app browser', () => {
  test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

  test('a story link opens a framing sheet and closing preserves feed scroll', async ({ page }) => {
    await openApp(page);
    const link = storyLink(page, 1988);
    await expect(link).toBeAttached();
    // Feed links are lazy-loaded: scroll down, then let Playwright bring the
    // frameable story into view so the sheet has a real offset to preserve.
    await page.evaluate(() => window.scrollTo(0, 600));
    await link.scrollIntoViewIfNeeded();
    await link.click();

    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    // Playwright may scroll the anchor while clicking; capture the feed's
    // position once the sheet is open, then require an exact restore.
    const before = await page.evaluate(() => window.scrollY);
    expect(before, 'the feed must be scrolled before opening').toBeGreaterThan(0);
    await expect(sheet.locator('.web-domain')).toContainText('example.test');
    await expect(sheet.locator('iframe')).toHaveAttribute('src', /frame-ok/);

    await sheet.getByRole('button', { name: 'Close browser' }).click();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test('an X-Frame-Options: DENY page falls back to reader with Open in browser', async ({ page }) => {
    await openApp(page);
    await storyLink(page, 1989).click();
    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('iframe')).toHaveCount(0);
    await expect(sheet.getByRole('link', { name: /Open in browser/i })).toBeVisible();
  });

  test('Back closes the sheet and stays on Home', async ({ page }) => {
    await openApp(page);
    await storyLink(page, 1988).click();
    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    const location = new URL(page.url());
    expect(location.pathname).toBe('/');
    expect(location.searchParams.has('post')).toBe(false);
    await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible();
  });

  test('the pill share button offers Open in browser, Copy link and Share when available', async ({ page }) => {
    await openApp(page);
    await storyLink(page, 1988).click();
    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Share or open in browser' }).click();
    await expect(sheet.getByRole('menuitem', { name: 'Open in browser' })).toBeVisible();
    await expect(sheet.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
    if (await page.evaluate(() => typeof navigator.share === 'function'))
      await expect(sheet.getByRole('menuitem', { name: 'Share' })).toBeVisible();
  });

  test('a drag dismiss continues from the finger instead of snapping back', async ({ page }) => {
    await openApp(page);
    await storyLink(page, 1988).click();
    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(350);
    const bar = await sheet.locator('.web-post-text').boundingBox();
    const x = bar!.x + bar!.width / 2, y = bar!.y + bar!.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 8; step++) await page.mouse.move(x, y + step * 25);
    await page.mouse.up();
    const after = await sheet.evaluate(element => ({
      flung: element.classList.contains('is-flung'),
      y: new DOMMatrix(getComputedStyle(element).transform).m42,
    }));
    expect(after.flung).toBe(true);
    expect(after.y, 'the exit starts where the finger let go').toBeGreaterThan(150);
    await expect(sheet).toHaveCount(0);
    await expect(page).not.toHaveURL(/post=/);
  });

  test('reduced motion removes the sheet slide animation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    await storyLink(page, 1988).click();
    const sheet = page.getByRole('dialog', { name: 'In-app browser' });
    await expect(sheet).toBeVisible();
    // Gentler, not zero: a short opacity fade and no slide.
    expect(await sheet.evaluate(element => getComputedStyle(element).animationName)).toBe('rm-fade-in');
    expect(await sheet.evaluate(element => getComputedStyle(element).transform)).toBe('none');
  });
});

test.describe('desktop in-app browser', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('a plain click opens a new tab and no sheet', async ({ page, context }) => {
    await openApp(page);
    const popupPromise = context.waitForEvent('page');
    await storyLink(page, 1988).click();
    const popup = await popupPromise;
    await expect(page.getByRole('dialog', { name: 'In-app browser' })).toHaveCount(0);
    expect(popup, 'a separate browser tab must open').not.toBe(page);
    await popup.close();
  });
});
