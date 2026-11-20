import { test, expect } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: import('@playwright/test').Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
  await accountResponse;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

test.use({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });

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
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

test('refresh arc spins in place instead of orbiting the translated wrapper', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>(resolve => { releaseRefresh = resolve; });
  await page.route('**/api/hn**', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('refresh') === '1') await refreshGate;
    await route.continue();
  });
  await openApp(page);

  const cdp = await page.context().newCDPSession(page);
  const main = page.locator('.main-column');
  const arc = page.locator('.pull-indicator-arc');
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 120 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 225 }] });
    await expect(main).toHaveClass(/pulling/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(main).toHaveClass(/pull-refreshing/);
    await expect.poll(() => arc.evaluate(element =>
      element.getAnimations().some(animation => (animation as CSSAnimation).animationName === 'pull-spin'))).toBe(true);

    const centers = await page.evaluate(() => new Promise<{ x: number; y: number }[]>(resolve => {
      const ring = document.querySelector<HTMLElement>('.pull-indicator-arc')!;
      const samples: { x: number; y: number }[] = [];
      const tick = () => {
        const rect = ring.getBoundingClientRect();
        samples.push({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
        if (samples.length < 6) requestAnimationFrame(tick);
        else resolve(samples);
      };
      requestAnimationFrame(tick);
    }));
    expect(centers.length).toBe(6);
    for (const center of centers) {
      expect(Math.abs(center.x - centers[0].x), 'arc centre drifts horizontally while it spins').toBeLessThanOrEqual(1);
      expect(Math.abs(center.y - centers[0].y), 'arc centre drifts vertically while it spins').toBeLessThanOrEqual(1);
    }

    const wrapper = await page.locator('.pull-indicator').boundingBox();
    expect(wrapper, 'wrapper must have a bounding box').not.toBeNull();
    expect(Math.abs(wrapper!.x + wrapper!.width / 2 - 412 / 2), 'wrapper must be horizontally centred').toBeLessThanOrEqual(1);
  } finally {
    releaseRefresh();
    await cdp.detach();
  }
});
