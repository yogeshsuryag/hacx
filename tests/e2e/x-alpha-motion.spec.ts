import { test, expect } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: import('@playwright/test').Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
}

async function authenticateFixture(page: import('@playwright/test').Page) {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
}

test.beforeEach(async ({ page }) => {
  externalHnRequests.length = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (blockedHnHosts.has(url.hostname)) {
      externalHnRequests.push(url.href);
      await route.abort('blockedbyclient');
      return;
    }
    await route.continue();
  });
  await page.setViewportSize({ width: 412, height: 915 });
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

test('opening a post pushes, marks the previous screen outgoing, and Back pops', async ({ page }) => {
  await openApp(page);
  // The outgoing state only lives for the length of the transition; record it
  // synchronously so a slow machine cannot make the assertion miss the window.
  await page.evaluate(() => {
    const state = window as unknown as { __sawOutgoing?: boolean; __stopOutgoingWatch?: () => void };
    state.__sawOutgoing = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('.screen-motion[data-outgoing="true"]')) state.__sawOutgoing = true;
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-outgoing'] });
    state.__stopOutgoingWatch = () => observer.disconnect();
  });
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);

  const active = page.locator('.screen-motion[data-active="true"]');
  await expect(active).toHaveAttribute('data-direction', 'push');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sawOutgoing?: boolean }).__sawOutgoing)).toBe(true);
  await page.evaluate(() => (window as unknown as { __stopOutgoingWatch?: () => void }).__stopOutgoingWatch?.());
  // ROUND4 replaced the 300ms right-slide with the 200ms fade-through-zoom.
  expect(await active.evaluate(el => getComputedStyle(el).animationDuration)).toBe('0.26s');
  await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0, { timeout: 3000 });

  await active.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"]')).toHaveAttribute('data-direction', 'pop');
});

test('composer is a bottom sheet with FAB handoff, validation and delayed close', async ({ page }) => {
  await authenticateFixture(page);
  await openApp(page);
  const fab = page.locator('.mobile-compose');
  await expect(fab).toBeVisible();
  await fab.click();

  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-composer', 'open');
  await expect.poll(() => fab.evaluate(el => getComputedStyle(el).scale)).toBe('0.5');
  await expect.poll(async () => {
    const sheet = await dialog.boundingBox();
    return sheet ? Math.abs(sheet.y + sheet.height - 915) : Number.POSITIVE_INFINITY;
  }).toBeLessThan(2);

  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  const post = page.getByRole('button', { name: 'Post', exact: true });
  await expect(post).toBeDisabled();
  await page.getByRole('textbox', { name: 'Post title' }).fill('Motion sheet post');
  await page.getByRole('textbox', { name: 'Article URL' }).fill('https://example.test/motion');
  await expect(post).toBeEnabled();

  // A draft is present, so closing first asks for confirmation.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Discard draft confirmation' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-composer');
  await expect(fab).toBeVisible();
});

test('overflow menu is a bottom sheet pinned to the viewport bottom on mobile', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Post options' }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(page.locator('.menu-sheet-backdrop')).toBeVisible();
  await expect.poll(async () => {
    const box = await menu.boundingBox();
    return box ? Math.abs(box.y + box.height - 915) : Number.POSITIVE_INFINITY;
  }).toBeLessThan(2);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

test('reply pill hides on scroll down and returns on scroll up', async ({ page }) => {
  await openApp(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  const pill = page.getByRole('button', { name: 'Post your reply' });
  await expect(pill).toBeVisible();

  // Patch scrollY so direction detection is deterministic even when the short
  // fixture discussion is not itself tall enough to scroll.
  await page.evaluate(() => {
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => 400 });
    window.dispatchEvent(new Event('scroll'));
  });
  await expect(pill).toHaveClass(/is-hidden/);
  await page.evaluate(() => {
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => 100 });
    window.dispatchEvent(new Event('scroll'));
  });
  await expect(pill).not.toHaveClass(/is-hidden/);
});

test('reduced motion disables screen and composer animation', async ({ page }) => {
  await authenticateFixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await expect(page.locator('.screen-motion').first()).toHaveCSS('animation-name', 'none');

  const fab = page.locator('.mobile-compose');
  await fab.click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');

  // No draft was typed, so close is immediate rather than waiting for an animationend.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-composer');
});

test('cold load renders the active screen with no direction and no animation', async ({ page }) => {
  await openApp(page);
  const active = page.locator('.screen-motion[data-active="true"]');
  await expect(active).toHaveAttribute('data-direction', 'none');
  expect(await active.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});

test('signed-in remount never slides the active screen in', async ({ page }) => {
  await authenticateFixture(page);
  await openApp(page);
  // The header avatar only appears once the fixture identity has arrived,
  // which is exactly when ScreenCache remounts (it is keyed by user id).
  await expect(page.locator('.mobile-avatar-trigger .avatar')).toBeVisible();

  const samples = await page.evaluate(async () => {
    const out: Array<{ transform: string; x: number; direction?: string; animation: string }> = [];
    for (let i = 0; i < 13; i++) {
      const active = document.querySelector<HTMLElement>('.screen-motion[data-active="true"]');
      if (!active) return [{ transform: 'missing', x: Number.NaN, animation: 'missing' }];
      const style = getComputedStyle(active);
      out.push({
        transform: style.transform,
        x: active.getBoundingClientRect().x,
        direction: active.dataset.direction,
        animation: style.animationName,
      });
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return out;
  });

  expect(samples).toHaveLength(13);
  samples.forEach((sample, i) => {
    expect(sample.transform, `transform at sample ${i}`).toBe('none');
    expect(Math.abs(sample.x), `x at sample ${i}`).toBeLessThan(1);
    expect(sample.direction, `direction at sample ${i}`).toBe('none');
    expect(sample.animation, `animation at sample ${i}`).toBe('none');
  });
});

test('reply pill avatar stays circular', async ({ page }) => {
  await openApp(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  const avatar = page.getByRole('button', { name: 'Post your reply' }).locator('.avatar');
  await expect(avatar).toBeVisible();
  const box = await avatar.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.width - box!.height)).toBeLessThanOrEqual(1);
});

test('composer sheet is a single raised surface in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await authenticateFixture(page);
  await openApp(page);
  await page.locator('.mobile-compose').click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();

  const surface = await dialog.evaluate(el => getComputedStyle(el).backgroundColor);
  const heading = await dialog.locator('.composer-heading').evaluate(el => getComputedStyle(el).backgroundColor);
  const toolbar = await dialog.locator('.composer-toolbar').evaluate(el => getComputedStyle(el).backgroundColor);
  expect(surface).toBe('rgb(22, 24, 28)');
  expect(heading).toBe(surface);
  expect(toolbar).toBe(surface);
  await expect(dialog.locator('.composer-tools > button').first()).toHaveCSS('color', 'rgb(231, 233, 234)');
  await expect(dialog.getByRole('button', { name: 'Link', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Text', exact: true })).toBeVisible();
  await expect(dialog.locator('.composer-tools > span')).toHaveCount(0);
});

test('overflow sheet is a raised surface in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await page.getByRole('button', { name: 'Post options' }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(22, 24, 28)');
});
