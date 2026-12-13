import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

type PaneSample = { at: number; feed: string; role: string; x: number; y: number; visible: boolean };

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

async function installSampler(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __pager: PaneSample[]; __pagerOn: boolean };
    w.__pager = [];
    w.__pagerOn = true;
    const tick = () => {
      if (!w.__pagerOn) return;
      const pages = document.querySelector<HTMLElement>('.screen-motion[data-active="true"] .home-feed-pages');
      if (pages) {
        for (const pane of pages.querySelectorAll<HTMLElement>('.home-feed-pane[data-pane]')) {
          const style = getComputedStyle(pane);
          w.__pager.push({
            at: performance.now(),
            feed: pane.dataset.feed || '',
            role: pane.dataset.pane || '',
            x: style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m41,
            y: style.transform === 'none' ? 0 : new DOMMatrixReadOnly(style.transform).m42,
            visible: style.visibility !== 'hidden' && style.display !== 'none',
          });
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function readSamples(page: Page): Promise<PaneSample[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __pager: PaneSample[]; __pagerOn: boolean };
    w.__pagerOn = false;
    return w.__pager;
  });
}

function paneX(page: Page, role: string, feed?: string) {
  const selector = `.screen-motion[data-active="true"] .home-feed-pane[data-pane="${role}"]${feed ? `[data-feed="${feed}"]` : ''}`;
  return page.locator(selector).evaluate((element) => {
    const transform = getComputedStyle(element).transform;
    return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
  });
}

async function drag(page: Page, cdp: import('playwright-core').CDPSession, fromX: number, toX: number, y = 320) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: toX, y }] });
}

async function release(cdp: import('playwright-core').CDPSession) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function waitForNeighbours(page: Page) {
  await expect(page.locator('.home-feed-pages [data-pane="next"], .home-feed-pages [data-pane="prev"]').first()).toHaveCount(1);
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

test('drag holds the current pane beside its neighbour and the strip stays put', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await waitForNeighbours(page);
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs');
  const pages = page.locator('.home-feed-pages');
  const width = (await pages.boundingBox())!.width;
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, 320, 170);
    await expect(page.locator('.main-column')).toHaveClass(/home-swiping/);

    const current = await paneX(page, 'current', 'foryou');
    const next = await paneX(page, 'next', 'new');
    expect(Math.abs(current + 150), `current pane at ${current}`).toBeLessThanOrEqual(25);
    expect(Math.abs(next - (width - 150)), `next pane at ${next}, w=${width}`).toBeLessThanOrEqual(25);
    expect(await page.locator('.home-feed-pane[data-pane="next"]').evaluate(el => getComputedStyle(el).visibility)).toBe('visible');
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
  } finally {
    await release(cdp);
    await cdp.detach();
  }
});

test('released swipe commits without reversing the outgoing pane', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await waitForNeighbours(page);
  await installSampler(page);
  const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, 320, 170);
    await release(cdp);
    await expect(latest).toHaveAttribute('aria-selected', 'true', { timeout: 700 });
    await expect(page.locator('.home-feed-pane[data-pane="current"][data-feed="new"]')).toHaveCount(1);
    await expect.poll(() => paneX(page, 'current', 'new')).toBeLessThanOrEqual(1);

    const samples = await readSamples(page);
    const moved = samples.findIndex(sample => sample.feed === 'foryou' && sample.role === 'current' && sample.x <= -100);
    expect(moved, 'the outgoing pane never followed the finger').toBeGreaterThanOrEqual(0);
    const outgoing = samples.slice(moved).filter(sample => sample.feed === 'foryou' && sample.role === 'current' && sample.visible);
    expect(outgoing.length, 'no outgoing pane frames sampled').toBeGreaterThan(0);
    expect(outgoing[0].x).toBeLessThan(-100);
    for (let i = 1; i < outgoing.length; i++) {
      expect(outgoing[i].x, `outgoing pane reversed at frame ${i}: ${outgoing[i - 1].x} -> ${outgoing[i].x}`).toBeLessThanOrEqual(outgoing[i - 1].x + 2);
    }
  } finally {
    await cdp.detach();
  }
});

test('a short slow drag springs both panes back', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await waitForNeighbours(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, 320, 280);
    await page.waitForTimeout(400);
    await release(cdp);
    await expect(page.locator('.home-feed-tabs [role="tab"][data-feed="foryou"]')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => paneX(page, 'current', 'foryou')).toBeLessThanOrEqual(1);
    await expect(page.locator('.home-feed-pages')).not.toHaveAttribute('data-paging', /.*/);
    const next = page.locator('.home-feed-pane[data-pane="next"][data-feed="new"]');
    expect(await next.evaluate(el => getComputedStyle(el).visibility)).toBe('hidden');
  } finally {
    await cdp.detach();
  }
});

test('right drag at the first tab resists and never reveals a previous pane', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await waitForNeighbours(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, 120, 320);
    const current = await paneX(page, 'current', 'foryou');
    expect(current).toBeGreaterThan(0);
    expect(current).toBeLessThanOrEqual(64);
    expect(await page.locator('.home-feed-pane[data-pane="prev"]').count()).toBe(0);
    await release(cdp);
    await expect(page.locator('.home-feed-tabs [role="tab"][data-feed="foryou"]')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => paneX(page, 'current', 'foryou')).toBeLessThanOrEqual(1);
  } finally {
    await cdp.detach();
  }
});

test('tapping a tab slides the outgoing and incoming panes in opposite directions', async ({ page }) => {
  await openApp(page);
  await waitForNeighbours(page);
  await installSampler(page);
  // A loaded CI worker can stall the main thread for longer than the 260ms
  // animation. Slow only the browser's animation clock so the per-frame m41
  // sampler observes both panes mid-slide.
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.2 });
    const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
    await latest.click();
    await expect(latest).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(1400);

    const samples = await readSamples(page);
    const outgoingFrame = samples.find(sample => sample.role === 'outgoing' && sample.feed === 'foryou' && sample.x < -1);
    expect(outgoingFrame, 'no outgoing pane sliding left').toBeDefined();
    const incomingFrame = samples.find(sample => sample.role === 'current' && sample.feed === 'new' && sample.x > 1 && sample.at <= outgoingFrame!.at + 150);
    expect(incomingFrame, 'no incoming pane sliding in from the right in the first 150ms').toBeDefined();

    await expect.poll(() => paneX(page, 'current', 'new')).toBeLessThanOrEqual(1);
    await expect(page.locator('.home-feed-pane[data-pane="outgoing"]')).toHaveCount(0);
  } finally {
    await cdp.detach();
  }
});

test('tapping a tab holds the outgoing pane at a constant vertical offset', async ({ page }) => {
  await openApp(page);
  await waitForNeighbours(page);
  await page.evaluate(() => window.scrollTo(0, 800));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(700);
  await installSampler(page);
  // Slow only the browser's animation clock so the per-frame m42 sampler
  // observes the outgoing pane throughout the whole slide.
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.2 });
    const latest = page.locator('.home-feed-tabs [role="tab"][data-feed="new"]');
    await latest.click();
    await expect(latest).toHaveAttribute('aria-selected', 'true');
    await page.waitForTimeout(1400);

    const samples = await readSamples(page);
    // Only frames where the pane is actually sliding: once the animation ends
    // its transform falls back to none (m42 = 0) for a frame before React drops
    // the outgoing pane, which is not part of the outgoing slide.
    const outgoing = samples.filter(sample => sample.role === 'outgoing' && sample.feed === 'foryou' && sample.x < -1 && sample.visible);
    expect(outgoing.length, 'no outgoing pane frames sampled').toBeGreaterThan(0);
    const firstY = outgoing[0].y;
    for (let i = 1; i < outgoing.length; i++) {
      expect(Math.abs(outgoing[i].y - firstY), `outgoing pane drifted vertically at frame ${i}: ${firstY} -> ${outgoing[i].y}`).toBeLessThanOrEqual(2);
    }
  } finally {
    await cdp.detach();
  }
});

test('each tab restores its own scroll position across swipes', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await waitForNeighbours(page);
  await page.evaluate(() => window.scrollTo(0, 800));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(700);
  const cdp = await page.context().newCDPSession(page);
  try {
    await drag(page, cdp, 320, 170);
    await release(cdp);
    await expect(page.locator('.home-feed-tabs [role="tab"][data-feed="new"]')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(40);

    await waitForNeighbours(page);
    await expect(page.locator('.home-feed-pane[data-pane="prev"][data-feed="foryou"]')).toHaveCount(1);
    await drag(page, cdp, 120, 320);
    await release(cdp);
    await expect(page.locator('.home-feed-tabs [role="tab"][data-feed="foryou"]')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(760);
  } finally {
    await cdp.detach();
  }
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the drag moves no panes but still switches tabs on release', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
    await openApp(page);
    await installSampler(page);
    const cdp = await page.context().newCDPSession(page);
    try {
      await drag(page, cdp, 320, 170);
      await expect(page.locator('.main-column')).toHaveClass(/home-swiping/);
      await release(cdp);
      const during = (await readSamples(page)).filter(sample => Math.abs(sample.x) > 1);
      expect(during, 'panes moved during a reduced-motion drag').toEqual([]);
      await expect(page.locator('.home-feed-tabs [role="tab"][data-feed="new"]')).toHaveAttribute('aria-selected', 'true', { timeout: 700 });
    } finally {
      await cdp.detach();
    }
  });
});
