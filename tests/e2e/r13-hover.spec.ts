import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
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
  await page.setViewportSize({ width: 1280, height: 800 });
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

test('hovering a feed reply button tints only the icon, not the whole hit box', async ({ page }) => {
  await openApp(page);
  const reply = page.locator('.story:not(.story-detail) .story-actions > button').first();
  await expect(reply).toBeVisible();
  const icon = reply.locator('svg').first();

  const before = await icon.evaluate(el => getComputedStyle(el).color);
  await reply.hover();
  // Let the 150ms background/colour transition settle before reading values.
  await page.waitForTimeout(220);

  const state = await page.evaluate(() => {
    const button = document.querySelector('.story:not(.story-detail) .story-actions > button') as HTMLElement;
    const svg = button.querySelector('svg') as SVGElement;
    const box = svg.getBoundingClientRect();
    return {
      buttonBg: getComputedStyle(button).backgroundColor,
      iconBg: getComputedStyle(svg).backgroundColor,
      radius: getComputedStyle(svg).borderRadius,
      painted: box.width + 16,
      iconColor: getComputedStyle(svg).color,
    };
  });

  expect(state.buttonBg, 'button hit box stays transparent').toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
  expect(state.iconBg, 'icon gets a tinted circle').not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
  expect(state.radius).toBe('50%');
  expect(state.painted, '18/19px icon plus an 8px ring reads as a ~34px circle').toBeGreaterThanOrEqual(30);
  expect(state.painted).toBeLessThanOrEqual(38);
  expect(state.iconColor, 'icon takes the orange accent').not.toBe(before);
  expect(state.iconColor).toBe('rgb(239, 98, 45)');
});

test('a pointer-dismissed customize sheet returns focus without a focus ring', async ({ page }) => {
  await openApp(page);
  const trigger = page.getByRole('button', { name: 'Customize your tabs' });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Customize your tabs' });
  await expect(sheet).toBeVisible();

  // Clicking the trigger again is a mouse click outside the sheet body.
  await trigger.click();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await trigger.evaluate(el => el.matches(':focus-visible'))).toBe(false);
});

test('keyboard focus on a nav item still shows the focus ring', async ({ page }) => {
  await openApp(page);
  let navLabel = '';
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    navLabel = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return active?.classList.contains('nav-item') ? active.getAttribute('aria-label') || '' : '';
    });
    if (navLabel) break;
  }
  expect(navLabel, 'Tab reaches a main nav item').toBeTruthy();

  const nav = page.locator('nav[aria-label="Main navigation"] .nav-item').filter({ hasText: navLabel }).first();
  const state = await nav.evaluate(el => ({
    focusVisible: el.matches(':focus-visible'),
    outlineStyle: getComputedStyle(el).outlineStyle,
    outlineColor: getComputedStyle(el).outlineColor,
  }));
  expect(state.focusVisible).toBe(true);
  expect(state.outlineStyle).not.toBe('none');
  expect(state.outlineColor).toBe('rgb(239, 98, 45)');
});
