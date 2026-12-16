import { test, expect } from '@playwright/test';

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function appReady(page: import('@playwright/test').Page) {
  // SSR already paints articles, so wait for a client-only effect: the Install
  // effect writes this sessionStorage key once React has hydrated and the
  // module-level beforeinstallprompt listener is active.
  await expect.poll(
    () => page.evaluate(() => sessionStorage.getItem('hacx-visit-counted')),
    { timeout: 15000 },
  ).toBe('1');
}

async function dispatchPrompt(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const state = window as unknown as { __installPromptCalls?: number };
    state.__installPromptCalls = 0;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.defineProperty(event, 'prompt', {
      value: () => { state.__installPromptCalls = (state.__installPromptCalls ?? 0) + 1; return Promise.resolve(); },
    });
    Object.defineProperty(event, 'userChoice', { value: Promise.resolve({ outcome: 'dismissed' }) });
    window.dispatchEvent(event);
  });
}

function seedVisit() {
  try { localStorage.setItem('hacx-visit-count', '2'); } catch {}
}

// Registers a synthetic standalone display mode (Playwright cannot emulate the
// CSS media feature), first-load detection, and recorders for the splash exit
// timing and cumulative layout shift.
function standaloneInit() {
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query: string) => {
    if (/display-mode/.test(query)) {
      return {
        matches: true, media: query, onchange: null,
        addListener() {}, removeListener() {},
        addEventListener() {}, removeEventListener() {},
        dispatchEvent: () => false,
      } as MediaQueryList;
    }
    return original(query);
  };
  type State = {
    __splashSeen?: boolean;
    __splashExit?: { animationName: string; animationDuration: string; animationTimingFunction: string; transitionDuration: string; transform: string; animations: unknown[]; opacitySamples: number[] };
    __cls?: number;
  };
  const state = window as unknown as State;
  state.__cls = 0;
  try {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value: number };
        if (!shift.hadRecentInput) state.__cls = (state.__cls ?? 0) + shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
  document.addEventListener('DOMContentLoaded', () => {
    const splash = document.getElementById('hacx-splash');
    if (!splash) return;
    state.__splashSeen = getComputedStyle(splash).display !== 'none';
    const observer = new MutationObserver(() => {
      if (state.__splashExit || !splash.classList.contains('hacx-splash-hide')) return;
      const style = getComputedStyle(splash);
      state.__splashExit = {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationTimingFunction: style.animationTimingFunction,
        transitionDuration: style.transitionDuration,
        transform: style.transform,
        animations: splash.getAnimations().map(animation => ({
          duration: animation.effect?.getTiming().duration,
          easing: animation.effect?.getTiming().easing,
        })),
        opacitySamples: [],
      };
      const sample = () => {
        if (!splash.isConnected) return;
        state.__splashExit!.opacitySamples.push(Number(getComputedStyle(splash).opacity));
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      observer.disconnect();
    });
    observer.observe(splash, { attributes: true, attributeFilter: ['class'] });
  });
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
  // Make the hydration signal per-load so it also works after page.reload().
  await page.addInitScript(() => {
    try { sessionStorage.removeItem('hacx-visit-counted'); } catch {}
  });
});

test.afterEach(() => {
  expect(externalHnRequests, `Unexpected external Hacker News requests: ${externalHnRequests.join(', ')}`).toEqual([]);
});

test('manifest advertises ROUND4 display, colours and separate icon purposes', async ({ page }) => {
  await page.goto('/feed');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.display_override).toEqual(['window-controls-overlay', 'standalone']);
  expect(manifest.theme_color).toBe('#000000');
  expect(manifest.background_color).toBe('#000000');
  const anySizes = manifest.icons.filter((i: { purpose: string }) => i.purpose === 'any').map((i: { sizes: string }) => i.sizes).sort();
  const maskableSizes = manifest.icons.filter((i: { purpose: string }) => i.purpose === 'maskable').map((i: { sizes: string }) => i.sizes).sort();
  expect(anySizes).toEqual(['192x192', '512x512']);
  expect(maskableSizes).toEqual(['192x192', '512x512']);
  for (const icon of manifest.icons) {
    const response = await page.request.get(icon.src);
    expect(response.ok()).toBeTruthy();
    const bytes = await response.body();
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    const size = Number(icon.sizes.split('x')[0]);
    expect(bytes.readUInt32BE(16)).toBe(size);
    expect(bytes.readUInt32BE(20)).toBe(size);
  }
});

test('synthetic install prompt shows the calm card and Install calls prompt()', async ({ page }) => {
  await page.addInitScript(seedVisit);
  await page.goto('/feed');
  await appReady(page);
  await dispatchPrompt(page);
  const card = page.getByRole('region', { name: 'Install hacx' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Install hacx');
  await expect(card).toContainText('Faster, full screen, works offline');
  const motion = await card.evaluate(el => {
    const style = getComputedStyle(el);
    return { name: style.animationName, duration: style.animationDuration, easing: style.animationTimingFunction };
  });
  expect(motion.name).toContain('install-card-in');
  expect(motion.duration).toBe('0.21s');
  expect(motion.easing).toBe('cubic-bezier(0.05, 0.7, 0.1, 1)');
  await card.getByRole('button', { name: 'Install', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __installPromptCalls?: number }).__installPromptCalls)).toBe(1);
  await expect(card).toHaveCount(0, { timeout: 3000 });
});

test('dismissing the install card persists across a reload', async ({ page }) => {
  await page.addInitScript(seedVisit);
  await page.goto('/feed');
  await appReady(page);
  await dispatchPrompt(page);
  const card = page.getByRole('region', { name: 'Install hacx' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Dismiss install prompt' }).click();
  await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('hacx-install-dismissed-at')))).toBe(true);
  await expect(card).toHaveCount(0, { timeout: 5000 });
  await page.reload();
  await appReady(page);
  await dispatchPrompt(page);
  await expect(page.getByRole('region', { name: 'Install hacx' })).toHaveCount(0);
});

test('standalone mode hides the install card even with a live prompt event', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      /display-mode/.test(query)
        ? ({ matches: true, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false } as MediaQueryList)
        : original(query);
  });
  await page.addInitScript(seedVisit);
  await page.goto('/feed');
  await appReady(page);
  await dispatchPrompt(page);
  await expect(page.getByRole('region', { name: 'Install hacx' })).toHaveCount(0);
});

test('meta theme-color follows the resolved theme, manifest stays dark-first', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/feed');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const colors = () => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(meta => meta.content.toLowerCase()));
  await expect.poll(colors).toEqual(['#ffffff', '#ffffff']);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(colors).toEqual(['#000000', '#000000']);
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.theme_color).toBe('#000000');
  expect(manifest.background_color).toBe('#000000');
});

test('standalone splash hands off with an eased opacity fade and no layout shift', async ({ page }) => {
  await page.addInitScript(standaloneInit);
  await page.goto('/feed', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __splashSeen?: boolean }).__splashSeen)).toBe(true);
  const exit = await page.evaluate(async () => {
    const state = window as unknown as { __splashExit?: { animationName: string; animationDuration: string; animationTimingFunction: string; transitionDuration: string; transform: string; animations: unknown[]; opacitySamples: number[] } };
    for (let i = 0; i < 200; i++) {
      if (state.__splashExit && !document.getElementById('hacx-splash')) return state.__splashExit;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    return state.__splashExit;
  });
  expect(exit, 'splash exit was not observed').toBeTruthy();
  expect(exit!.animationName).toBe('none');
  expect(exit!.transitionDuration).toContain('0.24s');
  expect(exit!.opacitySamples.some(value => value > 0 && value < 1)).toBe(true);
  expect(exit!.animations.filter(animation => (animation as { duration?: unknown }).duration === 400)).toEqual([]);
  await expect(page.locator('#hacx-splash')).toHaveCount(0, { timeout: 3000 });
  expect(await page.evaluate(() => (window as unknown as { __cls?: number }).__cls ?? 1)).toBeLessThan(0.1);
});

test('reduced-motion splash uses a 150ms opacity-only fade', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(standaloneInit);
  await page.goto('/feed', { waitUntil: 'domcontentloaded' });
  const exit = await page.evaluate(async () => {
    const state = window as unknown as { __splashExit?: { animationName: string; animationDuration: string; animationTimingFunction: string; transitionDuration: string; transform: string; animations: unknown[]; opacitySamples: number[] } };
    for (let i = 0; i < 200; i++) {
      if (state.__splashExit && !document.getElementById('hacx-splash')) return state.__splashExit;
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    return state.__splashExit;
  });
  expect(exit, 'splash exit was not observed').toBeTruthy();
  expect(exit!.animationName).toBe('none');
  expect(exit!.transitionDuration).toBe('0.15s');
  expect(exit!.transform).toBe('none');
  // The only animation is the opacity transition itself; no zoom/transform.
  expect(exit!.animations.filter(animation => (animation as { duration?: unknown }).duration === 400)).toEqual([]);
  await expect(page.locator('#hacx-splash')).toHaveCount(0, { timeout: 3000 });
});

test('settings shows the Install app row only while a prompt event is available', async ({ page }) => {
  await page.goto('/feed');
  await appReady(page);
  const openSettings = async () => {
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/view=settings/);
  };
  await openSettings();
  await expect(page.getByRole('button', { name: 'Install app' })).toHaveCount(0);
  await dispatchPrompt(page);
  // The Settings screen has no header menu button; leave and re-enter through
  // client navigation so the screen re-renders against the captured event.
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Home' }).click();
  await openSettings();
  await expect(page.getByRole('button', { name: 'Install app' })).toBeVisible();
});
