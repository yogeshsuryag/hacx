import { test, expect } from '@playwright/test';

async function openApp(page: import('@playwright/test').Page) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await account;
}

// Stepped programmatic scroll reliably fires the scroll events the chrome
// tracker listens to (mouse.wheel is unreliable here).
async function stepScroll(page: import('@playwright/test').Page, delta: number, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(d => window.scrollBy(0, d), delta);
    await page.waitForTimeout(30);
  }
}

const MOVEMENT_PROPERTIES = ['transform', 'translate', 'scale', 'clip-path', 'all'];
const noMovement = (properties: string) =>
  !properties.split(',').some(value => MOVEMENT_PROPERTIES.includes(value.trim().toLowerCase()));
const seconds = (duration: string) => {
  const value = parseFloat(duration);
  return /ms\s*$/.test(duration) ? value / 1000 : value;
};
const fadesWithin120ms = (durations: string) =>
  durations.split(',').every(value => seconds(value) <= 0.12);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
});

test('FAB is visible on Home only and returns after Back', async ({ page }) => {
  await openApp(page);
  const fab = page.locator('.mobile-compose');
  await expect(fab).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Mobile navigation' });
  await nav.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(fab).toBeHidden();
  await nav.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(fab).toBeHidden();
  await nav.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(fab).toBeVisible();

  const active = page.locator('.screen-motion[data-active="true"]');
  const story = active.getByRole('button', { name: /^Fixture story \d+$/ }).first();
  await expect(story).toBeVisible({ timeout: 15000 });
  await story.click();
  await expect(page).toHaveURL(/post=\d+/);
  await expect(fab).toBeHidden();
  await active.getByRole('button', { name: 'Go back' }).click();
  await expect(fab).toBeVisible();
});

test('bottom nav is a fixed pill that never hides on scroll', async ({ page }) => {
  await openApp(page);
  const nav = page.locator('.mobile-nav');
  const geometry = await nav.evaluate(el => {
    const style = getComputedStyle(el);
    return { position: style.position, radius: parseFloat(style.borderTopLeftRadius) };
  });
  expect(geometry.position).toBe('fixed');
  expect(geometry.radius).toBeGreaterThanOrEqual(24);

  await stepScroll(page, 200);
  await expect(page.locator('.app-shell')).toHaveClass(/chrome-hidden/);
  await expect(nav).not.toHaveClass(/chrome-hidden/);
  const transform = await nav.evaluate(el => getComputedStyle(el).transform);
  expect(transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)').toBe(true);
});

test('header hides on scroll down and returns on scroll up', async ({ page }) => {
  await openApp(page);
  const topbar = page.locator('.mobile-topbar');
  await expect(topbar).toBeVisible();
  await stepScroll(page, 200);
  await expect(page.locator('.app-shell')).toHaveClass(/chrome-hidden/);
  await expect(topbar).toHaveClass(/chrome-hidden/);
  await stepScroll(page, -200);
  await expect(page.locator('.app-shell')).not.toHaveClass(/chrome-hidden/);
  await expect(topbar).not.toHaveClass(/chrome-hidden/);
});

test('active Home tab is underlined (X style)', async ({ page }) => {
  await openApp(page);
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last();
  await expect(strip).toBeVisible();
  // The "Customize your tabs" button is chrome, not a tab: it stays a 44px
  // square instead of inheriting the tab rule's flex/padding.
  const customizeBox = await strip.getByRole('button', { name: 'Customize your tabs' }).boundingBox();
  expect(Math.abs(customizeBox!.width - 44)).toBeLessThanOrEqual(1);
  const indicator = strip.locator('.tab-indicator');
  await expect(indicator).toHaveCount(1);
  const active = strip.locator('[role="tab"][aria-selected="true"]');
  const box = await indicator.boundingBox();
  const labelWidth = await active.locator('.tab-label').evaluate(el => el.getBoundingClientRect().width);
  expect(box!.height).toBe(2);
  await expect(indicator).toHaveCSS('border-radius', '0px');
  expect(Math.abs(box!.width - labelWidth)).toBeLessThanOrEqual(2);
  const style = await active.evaluate(el => {
    const computed = getComputedStyle(el);
    return { background: computed.backgroundColor, weight: computed.fontWeight };
  });
  expect(style.background).toBe('rgba(0, 0, 0, 0)');
  expect(style.weight).toBe('700');

  const latest = strip.locator('[role="tab"][data-feed="new"]');
  await latest.click();
  await expect(latest).toHaveAttribute('aria-selected', 'true');
  const latestX = await strip.evaluate((node) => {
    const label = node.querySelector('[data-feed="new"] .tab-label')!;
    return label.getBoundingClientRect().left - node.getBoundingClientRect().left + node.scrollLeft;
  });
  await expect.poll(async () => {
    const x = await indicator.evaluate((el) => {
      const transform = getComputedStyle(el).transform;
      return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
    });
    return Math.abs(x - latestX);
  }, { timeout: 600, intervals: [50] }).toBeLessThanOrEqual(2);
});

test('Home tab underline uses the Hacx orange accent in light and dark', async ({ page }) => {
  const underlineMatchesOrange = async () => {
    const indicator = page.locator('.screen-motion[data-active="true"] .home-feed-tabs .tab-indicator').last();
    await expect(indicator).toHaveCount(1);
    const colors = await indicator.evaluate(el => {
      // Read the resolved accent from the root token; a probe converts it to
      // the same rgb() form getComputedStyle reports for background-color.
      const orange = getComputedStyle(document.documentElement).getPropertyValue('--orange').trim();
      const probe = document.createElement('span');
      probe.style.color = orange;
      document.body.appendChild(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return { orange, expected, actual: getComputedStyle(el).backgroundColor };
    });
    expect(colors.orange).not.toBe('');
    expect(colors.actual).toBe(colors.expected);
  };
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last()).toBeVisible();
  await underlineMatchesOrange();

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await underlineMatchesOrange();
});

test('Explore topic tabs are content-sized and underlined', async ({ page }) => {
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const strip = page.locator('.explore-tabs').first();
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute('data-fit', 'false');
  const indicator = strip.locator('.tab-indicator');
  await expect(indicator).toHaveCount(1);
  const box = await indicator.boundingBox();
  const labelWidth = await strip.locator('[role="tab"][aria-selected="true"] .tab-label').evaluate(el => el.getBoundingClientRect().width);
  expect(box!.height).toBe(2);
  await expect(indicator).toHaveCSS('border-radius', '0px');
  expect(Math.abs(box!.width - labelWidth)).toBeLessThanOrEqual(2);
});

test('Explore arrow keys keep the selected topic inside the scrollable strip', async ({ page }) => {
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const strip = page.locator('.explore-tabs').first();
  await expect(strip).toBeVisible();
  await expect(strip).toHaveAttribute('data-fit', 'false');
  const selected = strip.locator('[role="tab"][aria-selected="true"]');
  await selected.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  const label = strip.locator('[role="tab"][aria-selected="true"] .tab-label');
  await expect(label).toBeVisible();
  await expect.poll(async () => label.evaluate(el => {
    const stripRect = el.closest('.feed-tabs')!.getBoundingClientRect();
    const labelRect = el.getBoundingClientRect();
    return labelRect.left >= stripRect.left - 1 && labelRect.right <= stripRect.right + 1;
  }), { timeout: 800, intervals: [50] }).toBe(true);
});

test('dark chrome nav is opaque and the active item has a white circle', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const nav = page.locator('.mobile-nav');
  expect(await nav.evaluate(el => getComputedStyle(el, '::before').backgroundColor)).toBe('rgba(10, 10, 10, 0.85)');
  const active = nav.locator('button.active');
  await expect(active).toBeVisible();
  const circle = await active.evaluate(el => {
    const style = getComputedStyle(el, '::before');
    return { background: style.backgroundColor, width: parseFloat(style.width) };
  });
  expect(circle.background).toBe('rgb(31, 31, 31)');
  expect(circle.width).toBeGreaterThanOrEqual(36);
});

test('reduced motion removes FAB and nav movement but keeps fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  for (const selector of ['.mobile-compose', '.mobile-nav button']) {
    const style = await page.locator(selector).first().evaluate(el => {
      const computed = getComputedStyle(el);
      return { property: computed.transitionProperty, duration: computed.transitionDuration };
    });
    expect(noMovement(style.property), `${selector} transitionProperty: ${style.property}`).toBe(true);
    expect(fadesWithin120ms(style.duration), `${selector} transitionDuration: ${style.duration}`).toBe(true);
  }
});
