import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page, url = '/feed') {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto(url);
  await account;
}

// Stepped programmatic scroll fires the passive listener reliably (mouse.wheel
// does not in this harness). Small waits let each rAF-batched chrome update land.
async function stepScroll(page: Page, delta: number, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(d => window.scrollBy(0, d), delta);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(280);
}

const homeTabs = (page: Page) => page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' });

// Read animation timing in the same task that triggers the state change, so a
// 100-200ms transition cannot finish before Playwright round-trips.
// Under reduced motion the chrome keeps opacity/colour cross-fades but no
// movement. Allow only those fades; any transform or movement keyframe fails.
const FADE_PROPERTIES = ['opacity', 'color', 'background-color', 'border-color'];
const FADE_ANIMATIONS = ['rm-fade-in', 'rm-fade-out'];
const movementOnly = (animations: Array<{ property: string; name: string }>) =>
  animations.filter(animation =>
    (animation.property && !FADE_PROPERTIES.includes(animation.property)) ||
    (animation.name && !FADE_ANIMATIONS.includes(animation.name)),
  );

async function clickNavAndReadAnimations(page: Page, label: string) {
  return page.evaluate(async (name) => {
    const nav = document.querySelector('.mobile-nav')!;
    const button = [...nav.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === name)!;
    button.click();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const timing = (animation: Animation) => {
      const t = animation.effect?.getTiming();
      const css = animation as CSSTransition;
      return {
        kind: animation.constructor.name,
        property: css.transitionProperty,
        name: (animation as CSSAnimation).animationName,
        duration: Number(t?.duration || 0),
        easing: t?.easing,
        delay: Number(t?.delay || 0),
      };
    };
    const indicator = nav.querySelector('.nav-indicator')!;
    const fill = nav.querySelector('.nav-indicator-fill')!;
    const activeFill = nav.querySelector('button.active .nav-ico-fill')!;
    const popStyle = getComputedStyle(activeFill);
    return {
      indicator: indicator.getAnimations().map(timing),
      fill: fill.getAnimations().map(timing),
      pop: activeFill.getAnimations().map(timing),
      popDuration: popStyle.animationDuration,
      popEasing: popStyle.animationTimingFunction,
    };
  }, label);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
});

// Round 18b: Home's nav slides off (tests/e2e/r18b-collapse.spec.ts); the
// squeeze-to-the-active-circle collapse stays on the other tab screens.
test('nav collapses to the active icon on scroll down and header state matches (Explore)', async ({ page }) => {
  await openApp(page, '/feed?view=explore');
  const shell = page.locator('.app-shell');
  const nav = page.locator('.mobile-nav');
  await expect(shell).toHaveAttribute('data-chrome', 'expanded');
  const chromeBox = await nav.boundingBox();

  await stepScroll(page, 100);
  await expect(shell).toHaveAttribute('data-chrome', 'hidden');
  await expect(shell).toHaveClass(/chrome-hidden/);
  await expect(page.locator('.mobile-topbar')).toHaveClass(/chrome-hidden/);

  const state = await page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav')!;
    return {
      root: document.documentElement.dataset.chrome,
      shell: (document.querySelector('.app-shell') as HTMLElement | null)?.dataset.chrome,
      expanded: getComputedStyle(nav, '::before').clipPath,
      box: (() => { const r = nav.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })(),
      icons: [...nav.querySelectorAll('button')].map(button => ({
        label: button.getAttribute('aria-label'),
        active: button.classList.contains('active'),
        opacity: Number(getComputedStyle(button).opacity),
      })),
    };
  });
  expect(state.root).toBe('hidden');
  expect(state.shell).toBe('hidden');
  expect(state.expanded).toContain('inset');
  expect(state.box).toEqual(chromeBox);
  expect(state.icons.filter(icon => icon.active)).toHaveLength(1);
  for (const icon of state.icons) {
    if (icon.active) expect(icon.opacity).toBe(1);
    else expect(icon.opacity).toBe(0);
  }
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.mobile-nav')!, '::before').clipPath)).toContain('5px');

  // A tap on the collapsed circle expands it without navigating.
  await nav.locator('button.active').click();
  await expect(shell).toHaveAttribute('data-chrome', 'expanded');
  await expect(page).toHaveURL(/view=explore/);

  await stepScroll(page, 100);
  await expect(shell).toHaveAttribute('data-chrome', 'hidden');
  await stepScroll(page, -100);
  await expect(shell).toHaveAttribute('data-chrome', 'expanded');
  const expandedClip = await nav.evaluate(el => getComputedStyle(el, '::before').clipPath);
  expect(expandedClip).not.toBe(state.expanded);
  await expect(page.locator('.mobile-topbar')).not.toHaveClass(/chrome-hidden/);
});

test('collapsed nav passes taps through outside the active circle', async ({ page }) => {
  await openApp(page);
  await stepScroll(page, 100);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-chrome', 'hidden');
  await page.waitForTimeout(250);
  const hit = await page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav')!;
    const r = nav.getBoundingClientRect();
    const el = document.elementFromPoint(r.right - 20, r.top + r.height / 2);
    return el ? !!el.closest('.mobile-nav') : false;
  });
  expect(hit).toBe(false);
});

test('collapse, expand and FAB use the measured ROUND4 durations and easing (Explore)', async ({ page }) => {
  await openApp(page, '/feed?view=explore');
  const sample = async (delta: number) => page.evaluate(async (d) => {
    const nav = document.querySelector('.mobile-nav')!;
    const fab = document.querySelector('.mobile-compose');
    window.scrollBy(0, d);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const timings = (element: Element) => element.getAnimations({ subtree: true }).map(animation => {
      const t = animation.effect?.getTiming();
      return {
        property: (animation as CSSTransition).transitionProperty,
        duration: Number(t?.duration || 0),
        easing: t?.easing,
        delay: Number(t?.delay || 0),
      };
    });
    return { nav: timings(nav), fab: fab ? timings(fab) : [] };
  }, delta);

  // Nav squeeze on Explore (Home's nav slides off instead, round 18b).
  const down = await sample(300);
  const navCollapse = down.nav.find(a => a.property === 'clip-path');
  expect(navCollapse).toMatchObject({ duration: 120, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' });
  await page.waitForTimeout(280);
  const up = await sample(-300);
  const navExpand = up.nav.find(a => a.property === 'clip-path');
  expect(navExpand).toMatchObject({ duration: 100, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' });

  // The FAB lives on Home.
  await openApp(page);
  const fabDown = (await sample(300)).fab.find(a => a.property === 'translate');
  expect(fabDown).toMatchObject({ duration: 150, delay: 40 });
  await page.waitForTimeout(280);
  const fabUp = (await sample(-300)).fab.find(a => a.property === 'translate');
  expect(fabUp).toMatchObject({ duration: 150, delay: 40 });
});

test('active nav icon uses both variants, aria-current, a 150ms sliding indicator and a 200ms pop', async ({ page }) => {
  await openApp(page);
  const home = page.locator('.mobile-nav').getByRole('button', { name: 'Home', exact: true });
  await expect(home).toHaveAttribute('aria-current', 'page');
  const atRest = await page.evaluate(() => {
    const active = document.querySelector('.mobile-nav button.active')!;
    return {
      fill: Number(getComputedStyle(active.querySelector('.nav-ico-fill')!).opacity),
      outline: Number(getComputedStyle(active.querySelector('.nav-ico-outline')!).opacity),
    };
  });
  expect(atRest.fill).toBe(1);
  expect(atRest.outline).toBe(0);

  const animations = await clickNavAndReadAnimations(page, 'Notifications');
  const slide = animations.indicator.find(a => a.property === 'transform');
  expect(slide).toMatchObject({ duration: 150, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' });
  expect(animations.fill.some(a => a.name === 'nav-indicator-stretch' && a.duration === 150)).toBe(true);
  expect(animations.pop).toContainEqual(expect.objectContaining({ name: 'nav-icon-pop', duration: 200 }));
  // CSSAnimation.getTiming().easing is always "linear"; the curve lives on the
  // keyframes, so read the authored timing function from computed style.
  expect(animations.popDuration).toBe('0.2s');
  expect(animations.popEasing).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');

  await page.waitForTimeout(250);
  const settled = await page.evaluate(() => {
    const nav = document.querySelector('.mobile-nav')!;
    const indicator = nav.querySelector('.nav-indicator')!;
    const buttons = [...nav.querySelectorAll('button')];
    const active = buttons.findIndex(b => b.classList.contains('active'));
    const slot = buttons[1].getBoundingClientRect().x - buttons[0].getBoundingClientRect().x;
    const x = new DOMMatrix(getComputedStyle(indicator).transform).m41;
    const activeButton = buttons[active];
    return {
      active,
      slot,
      x,
      ariaCurrent: activeButton.getAttribute('aria-current'),
      fill: Number(getComputedStyle(activeButton.querySelector('.nav-ico-fill')!).opacity),
      outline: Number(getComputedStyle(activeButton.querySelector('.nav-ico-outline')!).opacity),
    };
  });
  expect(settled.ariaCurrent).toBe('page');
  expect(settled.fill).toBe(1);
  expect(settled.outline).toBe(0);
  expect(Math.abs(settled.x - settled.active * settled.slot)).toBeLessThan(1.5);
});

test('reduced motion has no transform animations on the chrome', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  const chrome = await page.evaluate(async () => {
    const nav = document.querySelector('.mobile-nav')!;
    window.scrollBy(0, 300);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return {
      state: document.documentElement.dataset.chrome,
      animations: nav.getAnimations({ subtree: true }).map(animation => ({
        property: (animation as CSSTransition).transitionProperty,
        name: (animation as CSSAnimation).animationName,
        duration: Number(animation.effect?.getTiming().duration || 0),
      })),
    };
  });
  expect(movementOnly(chrome.animations)).toEqual([]);
  expect(chrome.state).toBe('hidden');
  await page.evaluate(async () => {
    window.scrollBy(0, -300);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  });
  const switched = await clickNavAndReadAnimations(page, 'Notifications');
  expect(movementOnly(switched.indicator)).toEqual([]);
  expect(movementOnly(switched.fill)).toEqual([]);
  expect(movementOnly(switched.pop)).toEqual([]);
});

test('fresh storage shows three tabs; the customize sheet persists and deep links stay temporary', async ({ page }) => {
  await openApp(page);
  const tabs = homeTabs(page);
  await expect(tabs.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top']);
  const customize = page.getByRole('button', { name: 'Customize your tabs' });
  await expect(customize).toBeVisible();

  await customize.click();
  const sheet = page.getByRole('dialog', { name: 'Customize your tabs' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('checkbox', { name: 'For you' })).toBeDisabled();
  await sheet.getByRole('checkbox', { name: 'Ask' }).check();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Ask' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('hacx-home-tabs') || 'null'))).toEqual(['foryou', 'new', 'top', 'ask']);

  await page.reload();
  await expect(tabs.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top', 'Ask']);

  // The app's canonical id for Jobs is "job" (lib/navigation.ts homeFeeds).
  const deepLinkAccount = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed?feed=job');
  await deepLinkAccount;
  await expect(tabs.getByRole('tab', { name: 'Jobs' })).toHaveAttribute('aria-selected', 'true');
  await tabs.getByRole('tab', { name: 'For you' }).click();
  await expect(tabs.getByRole('tab', { name: 'Jobs' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('hacx-home-tabs'))).toBe(JSON.stringify(['foryou', 'new', 'top', 'ask']));
});

test('the shared indicator is a raised dark pill in dark mode and subtle in light', async ({ page }) => {
  await openApp(page);
  const light = await page.locator('.nav-indicator-fill').evaluate(el => getComputedStyle(el).backgroundColor);
  expect(light).toBe('rgba(15, 20, 25, 0.08)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const dark = await page.locator('.nav-indicator-fill').evaluate(el => getComputedStyle(el).backgroundColor);
  expect(dark).toBe('rgb(31, 31, 31)');
});
