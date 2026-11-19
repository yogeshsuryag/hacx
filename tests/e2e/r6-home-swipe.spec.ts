import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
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

test('home swipe commits forward: the old feed keeps moving left, then a new feed enters from the right', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const forYou = page.locator('.home-feed-tabs [role="tab"][data-feed="foryou"]');
  const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
  await expect(forYou).toHaveAttribute('aria-selected', 'true');
  await expect(latest).toHaveAttribute('aria-selected', 'false');
  const cdp = await page.context().newCDPSession(page);
  try {
    // Install the per-frame sampler before the gesture: a round trip between
    // touchMove and touchEnd can delay the release long enough to lose it.
    await page.evaluate(() => {
      const w = window as unknown as { __r6home: { at: number; x: number; opacity: number }[]; __r6homeOn: boolean };
      w.__r6home = [];
      w.__r6homeOn = true;
      const tick = () => {
        if (!w.__r6homeOn) return;
        const pages = document.querySelector<HTMLElement>('.screen-motion[data-active="true"] .home-feed-pages');
        if (pages) {
          const style = getComputedStyle(pages);
          const transform = style.transform;
          w.__r6home.push({
            at: performance.now(),
            x: transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41,
            opacity: Number(style.opacity),
          });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 170, y: 320 }] });
    await expect(page.locator('.main-column')).toHaveClass(/home-swiping/);

    // The strip is fixed chrome: only the pages move, and the underline tracks
    // the finger between For you's and Latest's label.
    const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs');
    expect(Math.abs((await strip.boundingBox())!.x)).toBeLessThanOrEqual(1);
    const indicatorX = () => strip.locator('.tab-indicator').evaluate(el => {
      const transform = getComputedStyle(el).transform;
      return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
    });
    const labelXs = await strip.evaluate(node => {
      const base = node.getBoundingClientRect().left - node.scrollLeft;
      return {
        forYou: node.querySelector('[data-feed="foryou"] .tab-label')!.getBoundingClientRect().left - base,
        latest: node.querySelector('[data-feed="new"] .tab-label')!.getBoundingClientRect().left - base,
      };
    });
    const during = await indicatorX();
    expect(during, `underline ${during} not between ${labelXs.forYou} and ${labelXs.latest}`).toBeGreaterThan(labelXs.forYou);
    expect(during).toBeLessThan(labelXs.latest);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    // The underline moves on release, before the feed finishes moving.
    await expect(latest).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
    await expect(forYou).toHaveAttribute('aria-selected', 'false');
    const latestX = await strip.evaluate((node) => {
      const label = node.querySelector('[data-feed="new"] .tab-label')!;
      return label.getBoundingClientRect().left - node.getBoundingClientRect().left + node.scrollLeft;
    });
    await expect.poll(async () => Math.abs((await indicatorX()) - latestX), { timeout: 700, intervals: [50] }).toBeLessThanOrEqual(2);
    await page.waitForTimeout(600);

    const samples = await page.evaluate(() => {
      const w = window as unknown as { __r6home: { at: number; x: number; opacity: number }[]; __r6homeOn: boolean };
      w.__r6homeOn = false;
      return w.__r6home;
    });

    const dragEnd = samples.findIndex(sample => sample.x <= -138);
    expect(dragEnd, 'the feed never followed the finger left').toBeGreaterThanOrEqual(0);
    // Opacity only starts changing at release. Playwright's assertion/CDP round
    // trip can delay touchEnd by hundreds of ms under a parallel run, so the
    // first faded frame — not the last dragged frame — is the timing origin.
    const release = samples.findIndex(sample => sample.opacity < .99);
    expect(release, 'the outgoing feed never faded').toBeGreaterThanOrEqual(0);
    const afterDrag = samples.slice(dragEnd);
    const teleport = afterDrag.findIndex(sample => sample.x > 0);
    const exit = teleport === -1 ? afterDrag : afterDrag.slice(0, teleport);
    expect(exit.length, 'no outgoing frames were sampled').toBeGreaterThan(1);
    // A committed swipe must never slide the old content back toward 0 first.
    for (let i = 1; i < exit.length; i++) {
      expect(exit[i].x, `outgoing feed reversed at frame ${i}: ${exit[i - 1].x} -> ${exit[i].x}`).toBeLessThanOrEqual(exit[i - 1].x + 2);
    }
    if (teleport !== -1) {
      // The new feed starts just off the opposite edge (~8% of the 412px
      // viewport = ~33px): a short fade/slide in, not a full-page pager whoosh.
      expect(afterDrag[teleport].x).toBeGreaterThan(20);
      expect(afterDrag[teleport].x).toBeLessThan(50);
      const settled = afterDrag.slice(teleport).find(sample => Math.abs(sample.x) < 1 && sample.opacity > .99);
      expect(settled, 'the feed never settled at identity and opacity 1').toBeDefined();
      expect(settled!.at - samples[release].at).toBeLessThanOrEqual(700);
    } else {
      const settled = afterDrag.find(sample => Math.abs(sample.x) < 1 && sample.opacity > .99);
      expect(settled, 'the feed never settled at identity and opacity 1').toBeDefined();
    }
  } finally {
    await cdp.detach();
  }
});

test('home swipe right at the first tab resists and springs back without switching tabs', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  const forYou = page.locator('.home-feed-tabs [role="tab"][data-feed="foryou"]');
  const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
  await expect(forYou).toHaveAttribute('aria-selected', 'true');
  const cdp = await page.context().newCDPSession(page);
  const pages = page.locator('.screen-motion[data-active="true"] .home-feed-pages');
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320, y: 320 }] });
    await expect(page.locator('.main-column')).toHaveClass(/home-swiping/);
    const drag = await pages.evaluate(element => (element as HTMLElement).style.transform);
    const match = /^translateX\((-?[\d.]+)px\)$/.exec(drag);
    expect(match, `unexpected drag transform: ${drag}`).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(0);
    expect(Number(match![1])).toBeLessThanOrEqual(64);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.main-column')).not.toHaveClass(/home-swiping/);
    await expect(forYou).toHaveAttribute('aria-selected', 'true');
    await expect(latest).toHaveAttribute('aria-selected', 'false');
    expect(await pages.evaluate(element => (element as HTMLElement).style.transform)).toBe('');
    await expect.poll(() => pages.evaluate(element => {
      const transform = getComputedStyle(element).transform;
      return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
    })).toBe(true);
  } finally {
    await cdp.detach();
  }
});

test('tapping a tab plays a short enter on the feed pages', async ({ page }) => {
  await openApp(page);
  const pages = page.locator('.screen-motion[data-active="true"] .home-feed-pages');
  await expect(pages).toBeVisible();
  // Sample from before the click: the 180ms enter can finish during a slow
  // Playwright round trip, but a frame during it must see the animation.
  await page.evaluate(() => {
    const w = window as unknown as { __tapAnim: number; __tapOn: boolean };
    w.__tapAnim = 0;
    w.__tapOn = true;
    const tick = () => {
      if (!w.__tapOn) return;
      const el = document.querySelector<HTMLElement>('.screen-motion[data-active="true"] .home-feed-pages');
      if (el) w.__tapAnim = Math.max(w.__tapAnim, el.getAnimations().length);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
  await latest.click();
  await expect(latest).toHaveAttribute('aria-selected', 'true');
  await page.waitForTimeout(300);
  // A tap (unlike a swipe commit) starts an enter on the wrapper itself.
  const maxAnim = await page.evaluate(() => {
    const w = window as unknown as { __tapAnim: number; __tapOn: boolean };
    w.__tapOn = false;
    return w.__tapAnim;
  });
  expect(maxAnim, 'tap should animate the pages').toBeGreaterThan(0);
  await expect.poll(() => pages.evaluate(el => {
    const transform = getComputedStyle(el).transform;
    return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
  })).toBe(true);
});
