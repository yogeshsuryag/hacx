import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page, url = '/feed') {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto(url);
  await account;
}

// The live Home strip lives on the active screen. Retained outgoing screens
// briefly render a zero-sized copy during a feed switch, so take the last.
const homeStrip = (page: Page) => page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last();

type Rect = { x: number; right: number; width: number; cx: number };

function stripMetrics(page: Page, strip: ReturnType<typeof homeStrip>) {
  return strip.evaluate((node) => {
    const el = node as HTMLElement;
    const rect = (target: Element): Rect => {
      const r = target.getBoundingClientRect();
      return { x: r.x, right: r.right, width: r.width, cx: r.x + r.width / 2 };
    };
    const tabNodes = [...el.querySelectorAll('[role="tab"]')];
    const label = el.querySelector('[role="tab"][aria-selected="true"] .tab-label');
    const indicator = el.querySelector('.tab-indicator');
    const plus = el.querySelector('.home-tabs-customize');
    return {
      fit: el.dataset.fit,
      tabs: tabNodes.map(rect),
      plus: plus ? rect(plus) : null,
      strip: rect(el),
      indicator: indicator ? rect(indicator) : null,
      label: label ? rect(label) : null,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    };
  });
}

function expectFilledTabs(metrics: Awaited<ReturnType<typeof stripMetrics>>) {
  expect(metrics.fit).toBe('true');
  expect(metrics.tabs.length).toBeGreaterThanOrEqual(2);
  const widths = metrics.tabs.map(tab => tab.width);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
}

test('Home tabs fill the width and the underline tracks the label at 412px', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openApp(page);
  const strip = homeStrip(page);
  await expect(strip).toBeVisible();
  await expect(strip.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top']);
  await expect(strip).toHaveAttribute('data-fit', 'true');

  const m = await stripMetrics(page, strip);
  expectFilledTabs(m);
  // The "+" is a fixed 44px slot; no gap before it and it sits at the right
  // end of the strip (the strip keeps its 16px inline padding).
  expect(m.plus).not.toBeNull();
  expect(Math.abs(m.tabs[m.tabs.length - 1].right - m.plus!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(m.plus!.width - 44)).toBeLessThanOrEqual(1);
  expect(m.strip.right - m.plus!.right).toBeLessThanOrEqual(18);
  expect(m.strip.right - m.plus!.right).toBeGreaterThanOrEqual(-1);
  // The underline measures the label text, so it stays centred on it.
  expect(m.label).not.toBeNull();
  expect(m.indicator).not.toBeNull();
  expect(Math.abs(m.indicator!.cx - m.label!.cx)).toBeLessThanOrEqual(2);
});

test('Home tabs fill the 600px desktop column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  const strip = homeStrip(page);
  await expect(strip).toBeVisible();
  await expect(strip.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top']);
  await expect(strip).toHaveAttribute('data-fit', 'true');
  expect(await strip.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(600);

  const m = await stripMetrics(page, strip);
  expectFilledTabs(m);
  expect(Math.abs(m.tabs[m.tabs.length - 1].right - m.plus!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(m.indicator!.cx - m.label!.cx)).toBeLessThanOrEqual(2);
});

test('Profile tabs fill the 600px desktop column', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, '/feed?user=fixture');
  const strip = page.locator('.screen-motion[data-active="true"] .profile-tabs');
  await expect(strip).toBeVisible({ timeout: 15000 });
  await expect(strip).toHaveAttribute('data-fit', 'true');

  const m = await strip.evaluate((el) => {
    const rect = (target: Element) => {
      const r = target.getBoundingClientRect();
      return { x: r.x, right: r.right, width: r.width, cx: r.x + r.width / 2 };
    };
    return {
      tabs: [...el.querySelectorAll('[role="tab"]')].map(rect),
      label: rect(el.querySelector('[role="tab"][aria-selected="true"] .tab-label')!),
      indicator: rect(el.querySelector('.tab-indicator')!),
      clientWidth: el.clientWidth,
    };
  });
  expect(m.clientWidth).toBeLessThanOrEqual(600);
  expect(m.tabs.length).toBe(4);
  // Equal shares, except a label wider than its share (Reposts & quotes) keeps
  // its own width and the rest split what is left.
  const widths = m.tabs.map(tab => tab.width).sort((a, b) => a - b).slice(0, 3);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
  // The four tabs absorb the whole strip rather than using their natural 410px.
  expect(Math.abs(m.tabs[m.tabs.length - 1].right - m.tabs[0].x - m.clientWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(m.indicator.cx - m.label.cx)).toBeLessThanOrEqual(2);
});

test('six Home tabs keep their natural widths and scroll', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openApp(page);
  await page.evaluate(() => {
    localStorage.setItem('hacx-home-tabs', JSON.stringify(['foryou', 'new', 'top', 'ask', 'show', 'job']));
  });
  await page.reload();
  const strip = homeStrip(page);
  await expect(strip).toBeVisible();
  await expect(strip.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top', 'Ask', 'Show', 'Jobs']);
  await expect(strip).toHaveAttribute('data-fit', 'false');
  await expect.poll(() => strip.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  const widths = (await stripMetrics(page, strip)).tabs.map(tab => tab.width);
  expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(2);
});

test('an old two-tab default migrates once in the browser', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openApp(page);
  await page.evaluate(() => localStorage.setItem('hacx-home-tabs', JSON.stringify(['foryou', 'new'])));
  await page.reload();
  const strip = homeStrip(page);
  await expect(strip.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top']);
  // The server paints the default strip before the client effect runs, so the
  // migration write lands just after hydration; wait for it instead of racing.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hacx-home-tabs') || 'null')))
    .toEqual(['foryou', 'new', 'top']);
});

test('Explore tabs fill when they fit and scroll when they do not', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openApp(page, '/feed?view=explore');
  const topics = page.getByRole('tablist', { name: 'Explore topics' });
  await expect(topics).toBeVisible();
  // Twelve topic labels cannot fit on a phone, so the strip scrolls.
  await expect(topics).toHaveAttribute('data-fit', 'false');
  await expect.poll(() => topics.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);

  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await search.fill('fixture');
  await search.press('Enter');
  const results = page.getByRole('tablist', { name: 'Search result order' });
  await expect(results).toBeVisible();
  await expect(results).toHaveAttribute('data-fit', 'true');
  const widths = await results.evaluate(el => [...el.querySelectorAll('[role="tab"]')].map(tab => tab.getBoundingClientRect().width));
  expect(widths.length).toBe(2);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(2);
});

test('Profile tabs fill 412px without clipping the long Reposts & quotes label', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await openApp(page, '/feed?user=fixture');
  const strip = page.locator('.screen-motion[data-active="true"] .profile-tabs');
  await expect(strip).toBeVisible({ timeout: 15000 });
  const m = await strip.evaluate((el) => ({
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
    tabs: [...el.querySelectorAll<HTMLElement>('[role="tab"]')].map(tab => {
      const r = tab.getBoundingClientRect();
      const label = (tab.querySelector('.tab-label') ?? tab).getBoundingClientRect();
      return { x: r.x, right: r.right, labelX: label.x, labelRight: label.right };
    }),
    left: el.getBoundingClientRect().x,
  }));
  expect(m.tabs.length).toBe(4);
  for (const tab of m.tabs) {
    expect(tab.labelX).toBeGreaterThanOrEqual(tab.x - 0.5);
    expect(tab.labelRight).toBeLessThanOrEqual(tab.right + 0.5);
  }
  // Either the strip fills exactly, or (if it overflows) it scrolls; never a gap.
  expect(m.tabs[m.tabs.length - 1].right - m.left).toBeGreaterThanOrEqual(m.clientWidth - 2);
});
