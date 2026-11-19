import { test, expect, type Page } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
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
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 320 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 320 }] });
    await expect(page.locator('.main-column')).toHaveClass(/edge-swiping/);

    // Record every frame where the swiped screen is the outgoing screen.
    await page.evaluate(() => {
      const w = window as unknown as { __r5samples: number[]; __r5sampling: boolean };
      w.__r5samples = [];
      w.__r5sampling = true;
      const tick = () => {
        if (!w.__r5sampling) return;
        const outgoing = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"]');
        if (outgoing) w.__r5samples.push(new DOMMatrixReadOnly(getComputedStyle(outgoing).transform).m41);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0);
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
    await expect.poll(() => active.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0.2s');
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

test('pull-to-refresh follows the finger with direct styles and stops spinning when done', async ({ page, browserName }) => {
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
  const indicator = page.locator('.pull-indicator');
  const active = page.locator('.screen-motion[data-active="true"]');
  const pullSpins = () => indicator.evaluate(element =>
    element.getAnimations().filter(animation => (animation as CSSAnimation).animationName === 'pull-spin').length);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 120 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 225 }] });
    await expect(main).toHaveClass(/pulling/);

    expect(await inlineStyle(page, '.main-column')).not.toContain('--pull-');
    expect(await inlineStyle(page, '.pull-indicator')).toContain('translate(-50%, 56px)');
    expect(await active.evaluate(element => (element as HTMLElement).style.transform)).toMatch(/^translateY\(([\d.]+)px\)$/);
    expect(await pullSpins()).toBeGreaterThan(0);

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(main).toHaveClass(/pull-refreshing/);
    expect(await inlineStyle(page, '.pull-indicator')).toContain('translate(-50%, 12px)');
    expect(await active.evaluate(element => (element as HTMLElement).style.transform)).toBe('translateY(52px)');
    await expect.poll(pullSpins).toBeGreaterThan(0);

    releaseRefresh();
    await expect(main).not.toHaveClass(/pull-refreshing/);
    await expect.poll(pullSpins).toBe(0);
    await expect.poll(() => active.evaluate(element => {
      const transform = getComputedStyle(element).transform;
      return transform === 'none' || new DOMMatrixReadOnly(transform).isIdentity;
    })).toBe(true);
  } finally {
    releaseRefresh();
    await cdp.detach();
  }
});
