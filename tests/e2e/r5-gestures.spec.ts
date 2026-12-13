import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible({ timeout: 15000 });
}

async function openPost(page: Page) {
  await page.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
}

function inlineValue(page: Page, selector: string, property: string) {
  return page.locator(selector).evaluate((element, name) => (element as HTMLElement).style.getPropertyValue(name), property);
}

function inlineStyle(page: Page, selector: string) {
  return page.locator(selector).evaluate(element => element.getAttribute('style') ?? '');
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

test('edge swipe writes the screen transforms directly, not inherited custom properties', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await openPost(page);
  const cdp = await page.context().newCDPSession(page);
  const main = page.locator('.main-column');
  const active = page.locator('.screen-motion[data-active="true"]');
  const previous = page.locator('.screen-motion[data-previous="true"]');
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 320 }] });
    await expect(main).toHaveClass(/edge-swiping/);

    // The moved screens own the inline transform; the column must stay free of
    // inherited custom properties that would restyle the retained feed.
    const mainStyle = await inlineStyle(page, '.main-column');
    expect(mainStyle).not.toContain('--edge-swipe');
    expect(mainStyle).not.toContain('--home-swipe');
    expect(mainStyle).not.toContain('--pull-');
    expect(await inlineValue(page, '.main-column', '--edge-swipe')).toBe('');

    const transform = await active.evaluate(element => (element as HTMLElement).style.transform);
    const match = /^translateX\((-?[\d.]+)px\)$/.exec(transform);
    expect(match, `unexpected active transform: ${transform}`).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(100);
    expect(await previous.evaluate(element => Number((element as HTMLElement).style.opacity))).toBeGreaterThan(0.7);
    expect(await inlineValue(page, '.screen-motion[data-previous="true"]', 'transform')).toContain('calc(-30% +');
  } finally {
    await cdp.detach();
  }
});

test('edge swipe released past the threshold continues from the finger', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await openPost(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    // The push's 220ms outgoing underlay must be gone before sampling; it was
    // still being measured in roughly one run in five.
    await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0);

    // Install the sampler before the gesture: a page.evaluate between touchMove
    // and touchEnd can delay the release long enough for the touch to be lost.
    await page.evaluate(() => {
      const w = window as unknown as { __r5samples: number[]; __r5sampling: boolean };
      w.__r5samples = [];
      w.__r5sampling = true;
      const tick = () => {
        if (!w.__r5sampling) return;
        // Only the outgoing post counts; the push underlay may still be around.
        const outgoing = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"][data-screen^="post:"]');
        if (outgoing) w.__r5samples.push(new DOMMatrixReadOnly(getComputedStyle(outgoing).transform).m41);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 320 }] });
    await expect(page.locator('.main-column')).toHaveClass(/edge-swiping/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    // A parallel dev run can delay React's render well past the usual frame.
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole('tablist', { name: 'Home feed' })).toBeVisible();

    const samples = await page.evaluate(() => {
      const w = window as unknown as { __r5samples: number[]; __r5sampling: boolean };
      w.__r5sampling = false;
      return w.__r5samples;
    });
    expect(samples.length).toBeGreaterThan(0);
    // 150px of drag: a restarted animation would begin near 0, not at 100+.
    expect(samples[0]).toBeGreaterThanOrEqual(100);
  } finally {
    await cdp.detach();
  }
});

test('edge swipe release glides the revealed page to rest instead of jumping', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await openPost(page);
  const cdp = await page.context().newCDPSession(page);
  try {
    // Let the push's outgoing underlay clear before starting the back gesture.
    await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0);

    // Sample the home underlay every frame and record the moment React makes it
    // active: that is the signal hacx.tsx polls for before starting the glide.
    // Install before the gesture so no page round trip delays the release.
    await page.evaluate(() => {
      const w = window as unknown as { __r6samples: { at: number; x: number; dur: string }[]; __r6sampling: boolean; __r6activeAt: number };
      w.__r6samples = [];
      w.__r6sampling = true;
      w.__r6activeAt = 0;
      const home = document.querySelector<HTMLElement>('.screen-motion[data-screen="home"]');
      if (home) {
        new MutationObserver(() => {
          if (home.dataset.active === 'true' && !w.__r6activeAt) w.__r6activeAt = performance.now();
        }).observe(home, { attributes: true, attributeFilter: ['data-active'] });
      }
      const tick = () => {
        if (!w.__r6sampling) return;
        const target = document.querySelector<HTMLElement>('.screen-motion[data-screen="home"]');
        if (target) {
          const style = getComputedStyle(target);
          const transform = style.transform;
          const x = transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41;
          w.__r6samples.push({ at: performance.now(), x, dur: target.dataset.active === 'true' ? style.transitionDuration : '' });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 320 }] });
    await expect(page.locator('.main-column')).toHaveClass(/edge-swiping/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole('tablist', { name: 'Home feed' })).toBeVisible();
    await page.waitForTimeout(600);

    const result = await page.evaluate(() => {
      const w = window as unknown as { __r6samples: { at: number; x: number; dur: string }[]; __r6sampling: boolean; __r6activeAt: number };
      w.__r6sampling = false;
      return { samples: w.__r6samples, activeAt: w.__r6activeAt };
    });
    const dragStart = result.samples.findIndex(sample => sample.x <= -40);
    expect(dragStart, 'home underlay never showed the drag offset').toBeGreaterThanOrEqual(0);
    const samples = result.samples.slice(dragStart);
    // The first dragged frame must still show the shifted underlay; stripping
    // its inline transform in one task would start it at identity instead.
    expect(samples[0].x).toBeLessThanOrEqual(-40);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].x, `home underlay jumped backwards at frame ${i}: ${samples[i - 1].x} -> ${samples[i].x}`).toBeGreaterThanOrEqual(samples[i - 1].x - 2);
    }
    // The glide must use the outgoing post's remaining-distance duration.
    // 150px of drag on a 412px viewport gives Math.round(200 * (1 - 150/412)) + 80.
    const duration = parseFloat(samples.find(sample => sample.dur)?.dur ?? '0') * 1000;
    expect(duration, 'home underlay did not get the back-swipe transition').toBeGreaterThanOrEqual(190);
    expect(duration).toBeLessThanOrEqual(220);
    // Time the glide from its first moving frame, not from Playwright's release
    // round trip: a parallel run can delay React's own render by hundreds of ms.
    expect(result.activeAt).toBeGreaterThan(0);
    const moving = samples.find(sample => sample.at > result.activeAt && sample.x > -79);
    expect(moving, 'home underlay never started moving').toBeDefined();
    const identity = samples.find(sample => sample.at > moving!.at && Math.abs(sample.x) < 1);
    expect(identity, 'home underlay never reached identity').toBeDefined();
    expect(identity!.at - moving!.at).toBeLessThanOrEqual(600);
  } finally {
    await cdp.detach();
  }
});

test('edge swipe released below the threshold springs back with the 200ms transition', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Gestures use Chromium CDP touch events.');
  await openApp(page);
  await openPost(page);
  const cdp = await page.context().newCDPSession(page);
  const main = page.locator('.main-column');
  const active = page.locator('.screen-motion[data-active="true"]');
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 80, y: 320 }] });
    await expect(main).toHaveClass(/edge-swiping/);
    expect(await active.evaluate(element => (element as HTMLElement).style.transform)).toContain('translateX(');
    // Let the release be slow enough that the fling threshold does not apply.
    await page.waitForTimeout(400);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect(main).not.toHaveClass(/edge-swiping/);
    expect(await active.evaluate(element => (element as HTMLElement).style.transform)).toBe('');
    // Both transform and opacity spring back over 200ms.
    await expect.poll(() => active.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0.2s, 0.2s');
    await expect.poll(() => active.evaluate(element => {
      const transform = getComputedStyle(element).transform;
      return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
    })).toBe(true);
    // Springing back must keep the post on screen.
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
  } finally {
    await cdp.detach();
  }
});

test('pull-to-refresh grows the header logo with the finger, glimmers only its arrow while loading (r21), and snaps the feed back', async ({ page, browserName }) => {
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
  const mark = page.locator('.mobile-topbar .hacx-mark');
  const active = page.locator('.screen-motion[data-active="true"]');
  const pulses = () => mark.evaluate(element =>
    element.getAnimations({ subtree: true }).filter(animation => ['hacx-x-slash', 'hacx-x-backslash'].includes((animation as CSSAnimation).animationName) && (animation.effect as KeyframeEffect | null)?.target !== element).length);
  try {
    const topbar0 = (await page.locator('.mobile-topbar').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 120 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 225 }] });
    await expect(main).toHaveClass(/pulling/);
    expect(await inlineStyle(page, '.main-column')).not.toContain('--pull-');
    // Past the threshold: the Geist x stays fully grey; the mark drops
    // slightly; the top bar itself does not move; the feed is pulled ~64px.
    const markStyle = await inlineStyle(page, '.mobile-topbar .hacx-mark');
    expect(markStyle).toMatch(/translateY\(8(\.0+)?px\)/);
    expect(markStyle).not.toContain('scale(');
    const clipScaleY = (name: string) => mark.locator(name).evaluate(el => new DOMMatrix(getComputedStyle(el).transform).d);
    expect(await clipScaleY('.hacx-clip-slash')).toBe(0);
    expect(await clipScaleY('.hacx-clip-backslash')).toBe(0);
    expect((await page.locator('.mobile-topbar').boundingBox())!.y).toBe(topbar0.y);
    const pulled = /^translateY\(([\d.]+)px\)$/.exec(await active.evaluate(element => (element as HTMLElement).style.transform));
    expect(pulled).not.toBeNull();
    expect(Number(pulled![1])).toBeGreaterThan(55);
    expect(Number(pulled![1])).toBeLessThan(75);
    expect(await pulses()).toBe(0);
    expect(await page.locator('.pull-indicator, .pull-indicator-arc').count(), 'no spinner: the logo is the indicator').toBe(0);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(main).toHaveClass(/pull-refreshing/);
    await expect(mark).toHaveClass(/is-refreshing/);
    expect(await inlineStyle(page, '.mobile-topbar .hacx-mark')).not.toContain('scale(');
    expect(await active.evaluate(element => (element as HTMLElement).style.transform)).toBe('');
    await expect.poll(pulses).toBeGreaterThan(0);

    releaseRefresh();
    await expect(main).not.toHaveClass(/pull-refreshing/);
    await expect(mark).not.toHaveClass(/is-refreshing/);
    await expect.poll(pulses).toBe(0);
    await expect.poll(() => active.evaluate(element => {
      const transform = getComputedStyle(element).transform;
      return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
    })).toBe(true);
  } finally {
    releaseRefresh();
    await cdp.detach();
  }
});
