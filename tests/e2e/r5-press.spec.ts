import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

type DimSample = { opacity: number; released: boolean };
type DimProbe = { samples: DimSample[]; released: boolean };

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
}

async function openPostOptions(page: Page) {
  await page.getByRole('button', { name: 'Post options' }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  // The entry animation uses `backwards`, so the resting transform is identity.
  await expect.poll(() => menu.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  return menu;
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

test('feed actions press the glyph, not the wide button box', async ({ page }) => {
  await openApp(page);
  const upvote = page.getByRole('button', { name: 'Upvote' }).first();
  await expect(upvote).toBeVisible();
  const box = await upvote.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThan(44);

  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect.poll(() => upvote.locator('.pop-icon').evaluate(el => getComputedStyle(el).transform))
    .toMatch(/^matrix\(0\.9,/);
  // The button box itself must not move, or the icon and count slide sideways.
  expect(await upvote.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  await page.mouse.up();
  await expect.poll(() => upvote.locator('.pop-icon').evaluate(el => getComputedStyle(el).transform)).toBe('none');
});

test('bottom sheet follows a downward drag, flings away, and springs back after a short slow drag', async ({ page }) => {
  await openApp(page);

  // A 200px drag in ~100ms passes both distance and velocity thresholds.
  let menu = await openPostOptions(page);
  let box = await menu.boundingBox();
  expect(box).toBeTruthy();
  let x = box!.x + box!.width / 2;
  let y = box!.y + 16;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 200, { steps: 3 });
  await page.mouse.up();
  await expect(menu).toHaveCount(0, { timeout: 500 });

  // 30px over ~600ms is neither far nor fast enough: the sheet stays put.
  menu = await openPostOptions(page);
  box = await menu.boundingBox();
  expect(box).toBeTruthy();
  x = box!.x + box!.width / 2;
  y = box!.y + 16;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) {
    await page.mouse.move(x, y + step * 3);
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  await expect(menu).toBeVisible();
  await expect.poll(() => menu.evaluate(el => getComputedStyle(el).transform)).toBe('none');
  await expect.poll(() => page.locator('.menu-sheet-backdrop').evaluate(el => getComputedStyle(el).opacity)).toBe('1');
});

test('drag-dismiss fades the dim from where the finger left it', async ({ page }) => {
  await openApp(page);
  const menu = await openPostOptions(page);
  const box = await menu.boundingBox();
  expect(box).toBeTruthy();
  const x = box!.x + box!.width / 2;
  const y = box!.y + 16;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + Math.round(box!.height * 0.5), { steps: 6 });

  await page.evaluate(() => {
    const probe: DimProbe = { samples: [], released: false };
    (window as unknown as { __sheetDim?: DimProbe }).__sheetDim = probe;
    const tick = () => {
      const backdrop = document.querySelector<HTMLElement>('.menu-sheet-backdrop');
      if (!backdrop) return;
      probe.samples.push({ opacity: Number(getComputedStyle(backdrop).opacity), released: probe.released });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const atRelease = await page.locator('.menu-sheet-backdrop').evaluate(el => Number(getComputedStyle(el).opacity));
  expect(atRelease).toBeLessThan(1);
  await page.evaluate(() => {
    (window as unknown as { __sheetDim?: DimProbe }).__sheetDim!.released = true;
  });
  await page.mouse.up();
  await expect(menu).toHaveCount(0, { timeout: 500 });

  const after = await page.evaluate(() =>
    (window as unknown as { __sheetDim?: DimProbe }).__sheetDim!.samples
      .filter(sample => sample.released)
      .map(sample => sample.opacity));
  expect(after.length).toBeGreaterThan(0);
  // The dim may only get lighter: no frame may jump back to the full backdrop.
  expect(Math.max(...after)).toBeLessThanOrEqual(atRelease + 0.02);
});

test('reduced motion fades entering surfaces without moving them', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  const push = page.locator('.screen-motion[data-active="true"]');
  expect(await push.evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');
  expect(await push.evaluate(el => getComputedStyle(el).animationDuration)).toBe('0.15s');

  await page.getByRole('button', { name: 'Post options' }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  expect(await menu.evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');
  expect(await page.locator('.menu-sheet-backdrop').evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await push.getByRole('button', { name: 'Go back' }).click();
  const tab = page.locator('.screen-motion[data-active="true"]').getByRole('tab').first();
  await expect(tab).toBeVisible();
  const transition = await tab.evaluate(el => {
    const style = getComputedStyle(el);
    return {
      properties: style.transitionProperty,
      durations: style.transitionDuration,
      timing: style.transitionTimingFunction,
    };
  });
  expect(transition.properties).toContain('background-color');
  expect(transition.properties).toContain('color');
  expect(transition.durations.split(', ').every(value => value === '0.12s')).toBe(true);
  expect(transition.timing.split(', ').every(value => value === 'ease')).toBe(true);
});
