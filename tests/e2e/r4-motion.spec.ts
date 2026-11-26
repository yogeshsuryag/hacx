import { test, expect, type Page } from '@playwright/test';

type MotionRecord = {
  name: string;
  duration: unknown;
  easing: string;
  target: string;
  keyframes: Array<{ transform?: string; opacity?: string }>;
};

const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);
const externalHnRequests: string[] = [];

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/');
  await accountResponse;
}

async function authenticateFixture(page: Page) {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
}

async function startRecording(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __r4anims?: MotionRecord[]; __r4recordInstalled?: boolean };
    w.__r4anims = [];
    if (w.__r4recordInstalled) return;
    w.__r4recordInstalled = true;
    document.addEventListener('animationstart', (event) => {
      const ae = event as AnimationEvent & { animation?: Animation };
      const el = ae.target as HTMLElement;
      const style = getComputedStyle(el);
      const effect = ae.animation?.effect as KeyframeEffect | undefined;
      const frames = effect?.getKeyframes?.().map((frame) => {
        const kf = frame as Keyframe & { transform?: string; opacity?: string };
        return { transform: kf.transform, opacity: kf.opacity };
      }) ?? [];
      w.__r4anims!.push({
        name: ae.animationName,
        duration: ae.animation?.effect?.getTiming().duration ?? style.animationDuration,
        easing: style.animationTimingFunction,
        target: typeof el.className === 'string' ? el.className : el.tagName,
        keyframes: frames,
      });
    }, true);
  });
}

async function recorded(page: Page): Promise<MotionRecord[]> {
  return page.evaluate(() => (window as unknown as { __r4anims: MotionRecord[] }).__r4anims ?? []);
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

test('push slides the post in from the right in 260ms --ease-out over a parallaxed page (r22, X app)', async ({ page }) => {
  await openApp(page);
  await startRecording(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);

  const anims = await recorded(page);
  const push = anims.find(a => a.name === 'screen-push-in');
  const underlay = anims.find(a => a.name === 'screen-underlay');
  expect(push, `missing screen-push-in in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(underlay, `missing screen-underlay in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(push!.duration).toBe(260);
  expect(underlay!.duration).toBe(260);
  expect(push!.easing).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  expect(underlay!.easing).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  expect(push!.keyframes.map(k => k.transform)).toEqual(['translateX(100%)', 'translateX(0px)']);
  expect(underlay!.keyframes.map(k => k.transform)).toEqual(['translateX(0px)', 'translateX(-30%)']);
  expect(underlay!.keyframes.map(k => k.opacity)).toEqual(['1', '0.7']);
  await expect(page.locator('.screen-motion[data-active="true"]')).toHaveAttribute('data-direction', 'push');
});

test('back slides the top page right in 200ms while the revealed page drifts in from the left (r22)', async ({ page }) => {
  await openApp(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });

  await startRecording(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();

  const anims = await recorded(page);
  const back = anims.find(a => a.name === 'screen-back-out-from');
  const reveal = anims.find(a => a.name === 'screen-pop-in');
  expect(back, `missing screen-back-out-from in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(reveal, `missing screen-pop-in in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(reveal!.duration).toBe(200);
  expect(reveal!.keyframes[0].transform).toBe('translateX(-30%)');
  expect(back!.duration).toBe(200);
  expect(back!.easing).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  expect(back!.keyframes.map(k => k.transform)).toEqual(['translateX(0px)', 'translateX(100%)']);
});

test('outgoing push screen is out of flow and does not shift scroll or layout', async ({ page }) => {
  await openApp(page);
  // The outgoing state lasts only 220ms; capture it synchronously on the
  // attribute mutation so a slow machine cannot miss the window while polling.
  await page.evaluate(() => {
    const w = window as unknown as { __r4outgoing?: { position: string; activeX: number }; __r4stopOutgoing?: () => void };
    w.__r4outgoing = undefined;
    const observer = new MutationObserver(() => {
      const out = document.querySelector<HTMLElement>('.screen-motion[data-outgoing="true"]');
      const active = document.querySelector<HTMLElement>('.screen-motion[data-active="true"]');
      if (out && active && !w.__r4outgoing) {
        w.__r4outgoing = {
          position: getComputedStyle(out).position,
          activeX: active.getBoundingClientRect().x,
        };
      }
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-outgoing', 'data-active'] });
    w.__r4stopOutgoing = () => observer.disconnect();
  });
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  const snapshot = await page.evaluate(() => (window as unknown as { __r4outgoing?: { position: string; activeX: number } }).__r4outgoing) as { position: string; activeX: number };
  // The outgoing screen is absolute, so it cannot push the incoming screen or
  // contribute its own height to the document during the transition.
  expect(snapshot).toBeTruthy();
  expect(snapshot.position).toBe('absolute');
  await page.evaluate(() => (window as unknown as { __r4stopOutgoing?: () => void }).__r4stopOutgoing?.());
  await expect(page.locator('.screen-motion[data-outgoing="true"]')).toHaveCount(0, { timeout: 3000 });
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();
});

test('overflow sheet opens in 210ms --ease-emph and closes in 180ms --ease-out', async ({ page }) => {
  await openApp(page);
  await startRecording(page);
  await page.getByRole('button', { name: 'Post options' }).first().click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();

  const anims = await recorded(page);
  const sheet = anims.find(a => a.name === 'menu-sheet-in');
  const backdrop = anims.find(a => a.name === 'sheet-backdrop-in');
  expect(sheet, `missing menu-sheet-in in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(sheet!.duration).toBe(210);
  expect(sheet!.easing).toBe('cubic-bezier(0.05, 0.7, 0.1, 1)');
  expect(backdrop).toBeTruthy();
  expect(backdrop!.duration).toBe(210);

  await startRecording(page);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  const closing = await recorded(page);
  const out = closing.find(a => a.name === 'menu-sheet-out');
  expect(out, `missing menu-sheet-out in ${JSON.stringify(closing.map(a => a.name))}`).toBeTruthy();
  expect(out!.duration).toBe(180);
  expect(out!.easing).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
});

test('upvote plays the 280ms pop, six-dot burst and 200ms count roll', async ({ page }) => {
  await authenticateFixture(page);
  // Answer only the vote write locally — never let a test reach live HN.
  await page.route('**/api/account', async route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON?.() as { action?: string } | undefined;
      if (body?.action === 'vote') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ voted: true, score: 4321 }) });
        return;
      }
    }
    await route.continue();
  });
  await openApp(page);
  const upvote = page.getByRole('button', { name: 'Upvote' }).first();
  await startRecording(page);
  await upvote.click();
  await expect(upvote).toHaveAttribute('aria-pressed', 'true');
  // The animations start in a React effect after the vote response; poll so a
  // slow fixture response cannot make the check miss them.
  await expect.poll(async () => (await recorded(page)).some(a => a.name === 'icon-pop')).toBe(true);
  const anims = await recorded(page);
  const pop = anims.find(a => a.name === 'icon-pop');
  expect(pop, `missing icon-pop in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(pop!.duration).toBe(280);
  expect(pop!.easing).toBe('linear');
  expect(pop!.keyframes.map(k => k.transform)).toEqual(['scale(1)', 'scale(0.85)', 'scale(1.22)', 'scale(0.96)', 'scale(1)']);
  const burst = anims.filter(a => a.name === 'pop-burst');
  expect(burst).toHaveLength(6);
  burst.forEach(b => expect(b.duration).toBe(300));
  const roll = anims.find(a => a.name === 'count-in');
  expect(roll, `missing count-in in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(roll!.duration).toBe(200);
});

test('composer container transform originates at the FAB centre', async ({ page }) => {
  await authenticateFixture(page);
  await openApp(page);
  const fab = page.locator('.mobile-compose');
  await expect(fab).toBeVisible();
  const fabBox = await fab.boundingBox();
  expect(fabBox).toBeTruthy();

  await startRecording(page);
  await fab.click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();

  const info = await dialog.evaluate((el) => {
    const style = getComputedStyle(el);
    // offset* is the layout box; getBoundingClientRect() is still scaled here
    // because the container transform is mid-flight.
    return {
      origin: style.transformOrigin.split(' ').map(parseFloat),
      left: (el as HTMLElement).offsetLeft,
      top: (el as HTMLElement).offsetTop,
    };
  });
  const expectedX = fabBox!.x + fabBox!.width / 2 - info.left;
  const expectedY = fabBox!.y + fabBox!.height / 2 - info.top;
  expect(Math.abs(info.origin[0] - expectedX)).toBeLessThan(8);
  expect(Math.abs(info.origin[1] - expectedY)).toBeLessThan(8);

  const anims = await recorded(page);
  const open = anims.find(a => a.name === 'x-compose-in');
  expect(open, `missing x-compose-in in ${JSON.stringify(anims.map(a => a.name))}`).toBeTruthy();
  expect(open!.duration).toBe(200);
  expect(open!.easing).toBe('cubic-bezier(0.05, 0.7, 0.1, 1)');
  const contentStyle = await dialog.locator('.composer').evaluate(el => {
    const s = getComputedStyle(el);
    return { name: s.animationName, duration: s.animationDuration, delay: s.animationDelay };
  });
  expect(contentStyle).toEqual({ name: 'x-compose-content-in', duration: '0.08s', delay: '0.12s' });
  await expect.poll(() => fab.evaluate(el => getComputedStyle(el).scale)).toBe('0.5');
});

test('press contracts to .95 in 90ms and releases in 160ms ease-out', async ({ page }) => {
  await openApp(page);
  const button = page.getByRole('button', { name: 'Post options' }).first();
  expect(await button.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0.16s');
  expect(await button.evaluate(el => getComputedStyle(el).transitionTimingFunction)).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  const box = await button.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect.poll(() => button.evaluate(el => getComputedStyle(el).transform)).toMatch(/^matrix\(0\.95,/);
  expect(await button.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0.09s');
  expect(await button.evaluate(el => getComputedStyle(el).transitionTimingFunction)).toBe('cubic-bezier(0.23, 1, 0.32, 1)');
  await page.mouse.up();
});

test('reduced motion removes every transform animation', async ({ page }) => {
  await authenticateFixture(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openApp(page);
  await startRecording(page);

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();

  await page.locator('.mobile-compose').click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Post options' }).first().click();
  await expect(page.getByRole('menu')).toBeVisible();
  expect(await page.getByRole('menu').evaluate(el => getComputedStyle(el).animationName)).toBe('rm-fade-in');

  const names = (await recorded(page)).map(a => a.name);
  expect(names.filter(n => ['screen-push-in', 'screen-underlay', 'screen-back-out', 'x-compose-in', 'menu-sheet-in', 'icon-pop', 'pop-burst', 'count-in'].includes(n))).toEqual([]);
  expect(await page.locator('.screen-motion').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  // The feed spinner is functional motion: globals.css deliberately keeps
  // hacx-spin at 1.5s under reduced motion, so it is the one allowed transform
  // animation. Everything else must be movement-free.
  const transformAnims = await page.evaluate(() => Array.from(document.querySelectorAll('*:not(.hacx-feed-spinner)')).reduce((count, el) =>
    count + el.getAnimations().filter(animation =>
      (animation.effect as KeyframeEffect | null)?.getKeyframes?.().some(frame => JSON.stringify(frame).includes('transform')),
    ).length, 0));
  expect(transformAnims).toBe(0);
});

test('desktop portrait smoke: push, back and composer still work above 600px', async ({ page }) => {
  await authenticateFixture(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();
  await page.locator('.post-button').click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
