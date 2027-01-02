import { test, expect } from '@playwright/test';

const externalHnRequests: string[] = [];
const nestedParagraphErrors: string[] = [];
const blockedHnHosts = new Set(['news.ycombinator.com', 'hacker-news.firebaseio.com', 'hn.algolia.com']);

async function authenticateFixture(page: import('@playwright/test').Page) {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
}

async function readFixtureState(page: import('@playwright/test').Page) {
  const port = process.env.HACX_E2E_FIXTURE_PORT || '4179';
  return page.request.get(`http://127.0.0.1:${port}/e2e/state`).then(response => response.json());
}

async function openApp(page: import('@playwright/test').Page) {
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('cannot contain a nested <p>')) {
      nestedParagraphErrors.push(message.text());
    }
  });
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
}

// Playwright's mouse.wheel is unreliable in WebKit here: the synthetic wheel
// events land over the fixed header and don't scroll the document. Drive the
// scroll programmatically (which still fires the scroll events the chrome
// logic listens to), stepping with a short pause so each step is observed.
async function stepScroll(page: import('@playwright/test').Page, delta: number, steps = 8) {
  for (let i = 0; i < steps; i++) {
    await page.evaluate(d => window.scrollBy(0, d), delta);
    await page.waitForTimeout(30);
  }
}

test.beforeEach(async ({ page }) => {
  externalHnRequests.length = 0;
  nestedParagraphErrors.length = 0;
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
  expect(nestedParagraphErrors, 'Unexpected nested paragraph hydration errors').toEqual([]);
});

test('install and social metadata are in the document head', async ({ page }) => {
  const html = await page.request.get('/feed').then(response => response.text());
  const headEnd = html.indexOf('</head>');
  expect(headEnd, 'response must contain </head>').toBeGreaterThan(-1);
  const head = html.slice(0, headEnd);
  expect(head).toContain('<link rel="manifest"');
  expect(head).toContain('<title>hacx: A Better Tech Twitter (Hacker News in an X-style feed)</title>');
  expect(head).toContain('name="description"');
  expect(html.match(/<link rel="manifest"/g) ?? []).toHaveLength(1);

  await page.goto('/feed');
  expect(await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.parentElement?.tagName)).toBe('HEAD');
});

test('post share tags are in the head', async ({ page }) => {
  // Raw SSR HTML: assert where React actually serialized the tags, not the
  // post-hydration DOM. The fixture supplies item 1000, so no live HN request.
  const html = await page.request.get('/feed?post=1000').then(response => response.text());
  const headEnd = html.indexOf('</head>');
  expect(headEnd, 'response must contain </head>').toBeGreaterThan(-1);
  const head = html.slice(0, headEnd);
  const body = html.slice(headEnd + '</head>'.length);

  // React may emit <meta property="..." content="..."/> in either attribute
  // order, so match the tag then read its content attribute.
  const metaContent = (scope: string, attr: 'property' | 'name', key: string) => {
    const tag = scope.match(new RegExp(`<meta\\b[^>]*\\b${attr}="${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`, 'i'))?.[0];
    return tag?.match(/\bcontent="([^"]*)"/)?.[1] ?? null;
  };

  expect(head).toMatch(/<title>Fixture story 1000 — Hacx<\/title>/);
  expect(metaContent(head, 'property', 'og:title')).toBe('Fixture story 1000 — Hacx');
  expect(metaContent(head, 'property', 'og:description')).toBe('2 replies · 42 points. Join the conversation on Hacx.');
  expect(metaContent(head, 'name', 'twitter:title')).toBe('Fixture story 1000 — Hacx');

  expect(body, 'share tags must not be serialized into the body').not.toMatch(/<meta\b/i);
  expect(body, '<title> must not be serialized into the body').not.toMatch(/<title\b/i);
  expect((html.match(/<title\b/gi) ?? []).length, 'exactly one <title>').toBe(1);
  expect((html.match(/property="og:title"/g) ?? []).length, 'exactly one og:title').toBe(1);
  const s0 = body.match(/<div[^>]*id="S:0"[^>]*>([\s\S]*?)<\/div>/i);
  if (s0) expect(s0[1], 'S:0 must not contain share tags').not.toMatch(/<meta\b|<title\b/i);

  const homeHtml = await page.request.get('/feed').then(response => response.text());
  const homeHead = homeHtml.slice(0, homeHtml.indexOf('</head>'));
  expect((homeHead.match(/property="og:title"/g) ?? []).length, 'home has exactly one og:title').toBe(1);
  expect(metaContent(homeHead, 'property', 'og:title')).toBe('hacx: A Better Tech Twitter (Hacker News in an X-style feed)');
});

test('tab navigation, deep links, search URL, responsive and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation' });
  for (const tab of ['Home', 'Search', 'Notifications', 'Home', 'Search', 'Notifications']) {
    await navigation.getByRole('button', { name: tab, exact: true }).click();
  }
  await navigation.getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await search.fill('fixture query');
  await search.press('Enter');
  await expect(page).toHaveURL(/q=fixture%20query|q=fixture\+query/);
  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search Hacker News' })).toHaveValue('fixture query');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.screen-motion').first()).toHaveCSS('animation-name', 'none');
  // Reduced motion keeps short opacity/colour cross-fades but never moves
  // surfaces: the transition-property list must have no transform/translate/all.
  const transitionProperties = await page.locator('.screen-motion').first()
    .evaluate(el => getComputedStyle(el).transitionProperty);
  expect(transitionProperties).not.toMatch(/\b(transform|translate|all)\b/);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('body')).toBeVisible();
    expect(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBeTruthy();
  }
});

test('Home feed tabs start with three defaults, keep keyboard order and allow deep links', async ({ page }) => {
  await openApp(page);
  const tabs = page.getByRole('tablist', { name: 'Home feed' });
  await expect(tabs.getByRole('tab')).toHaveText(['For you', 'Latest', 'Top']);
  await expect(page.getByRole('combobox', { name: 'Hacker News feed' })).toHaveCount(0);
  const forYou = tabs.getByRole('tab', { name: 'For you' });
  // "Latest" keeps the legacy "New" role/name so existing callers still work.
  const latest = tabs.getByRole('tab', { name: 'New' });
  const top = tabs.getByRole('tab', { name: 'Top' });
  await forYou.focus();
  await page.keyboard.press('ArrowRight');
  await expect(latest).toHaveAttribute('aria-selected', 'true');
  await expect(latest).toBeFocused();
  await page.keyboard.press('Home');
  await expect(forYou).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(top).toBeFocused();
  await expect(top).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/feed=top/);
  await page.keyboard.press('ArrowLeft');
  await expect(latest).toBeFocused();
  await expect(latest).toHaveAttribute('aria-selected', 'true');
  await expect(forYou).not.toHaveAttribute('aria-selected', 'true');
  await expect(forYou).toHaveAttribute('tabindex', '-1');
  await page.goBack();
  await expect(page).toHaveURL(/feed=top/);
  await expect(top).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(page).toHaveURL(/feed=new/);
  await expect(latest).toHaveAttribute('aria-selected', 'true');
  await forYou.click();
  await expect(forYou).toHaveAttribute('aria-selected', 'true');

  // A hidden feed stays reachable by deep link as a temporary tab, without
  // being written into the persisted three-tab list.
  await page.goto('/feed?feed=ask');
  const ask = page.getByRole('tab', { name: 'Ask' });
  await expect(ask).toHaveAttribute('aria-selected', 'true');
  await expect(forYou).not.toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.screen-motion[data-active="true"] .home-feed-tabs .tab-indicator')).toHaveCount(1);
  expect(await ask.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => localStorage.getItem('hacx-home-tabs'))).toBe(null);
  await forYou.click();
  await expect(forYou).toHaveAttribute('aria-selected', 'true');
  await expect(ask).toHaveCount(0);
});

test('mobile drawer reaches Settings and Escape restores focus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openApp(page);
  const avatar = page.getByRole('button', { name: 'Open navigation menu' });
  await avatar.focus();
  await page.keyboard.press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Account menu' });
  await expect(drawer).toBeVisible();
  await expect(drawer).not.toContainText('—');
  await expect(drawer.getByText('Sign in', { exact: true }).first()).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Profile' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(avatar).toBeFocused();
  await avatar.click();
  await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/view=settings/);
  expect(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('timeline post cells use X-sized avatars and metadata', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await openApp(page);
  const story = page.locator('.story:not(.story-detail)').first();
  await expect(story).toBeVisible({ timeout: 15000 });
  const avatar = story.locator('.story-side > .avatar');
  const box = await avatar.boundingBox();
  expect(box?.width).toBe(40);
  expect(box?.height).toBe(40);
  await expect(story.locator('.story-meta .author')).toHaveCSS('font-size', '15px');
  await expect(story.locator('.story-meta time')).toBeVisible();
  // Round 4: repost/quote moved into the "…" sheet, so four actions remain.
  await expect(story.locator('.story-actions button')).toHaveCount(4);
});

test('story row actions meet 44px touch targets at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openApp(page);
  const action = page.locator('.story-actions').first();
  await expect(action).toBeVisible({ timeout: 15000 });
  const buttons = action.locator('button');
  // Round 4 moved repost/quote into the overflow sheet: four 44px targets.
  expect(await buttons.count()).toBe(4);
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    expect(box?.width, 'action button width').toBeGreaterThanOrEqual(44);
    expect(box?.height, 'action button height').toBeGreaterThanOrEqual(44);
  }
});

test('fixture profile fits a 360px viewport and exposes accessible tabs', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openApp(page);
  await page.getByRole('button', { name: 'fixture', exact: true }).first().click();
  await expect(page.getByRole('tablist', { name: "fixture's activity" })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.x-profile-banner')).toBeVisible();
  expect(await page.locator('.x-profile-banner').getAttribute('style') ?? '').not.toContain('--profile-hue');
  await expect(page.getByRole('button', { name: 'More profile options' })).toBeVisible();
  await page.getByRole('button', { name: 'More profile options' }).click();
  await expect(page.getByRole('link', { name: /View on Hacker News/ })).toBeVisible();
  await page.getByRole('button', { name: 'More profile options' }).click();
  await expect(page.getByText(/Joined/)).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Posts', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Posts', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Replies', exact: true })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Replies', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'profile-tab-replies');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Reposts & quotes' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('tab', { name: 'Posts', exact: true })).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 220));
  const collapse = page.locator('.x-profile-collapse');
  await expect(collapse).toHaveClass(/is-visible/);
  await expect(page.getByText(/submissions$/)).toBeVisible();
  await expect.poll(async () => {
    const header = await collapse.boundingBox();
    const back = await collapse.getByRole('button', { name: 'Go back' }).boundingBox();
    const name = await collapse.locator('strong').boundingBox();
    const count = await collapse.locator('span').boundingBox();
    const tabs = await page.locator('.profile-tabs').boundingBox();
    if (!header || !back || !name || !count || !tabs) return false;
    const headerCenterY = header.y + header.height / 2;
    const backCenterY = back.y + back.height / 2;
    return Math.abs(header.y) <= 1
      && Math.abs(backCenterY - headerCenterY) <= 2
      && back.x + back.width <= name.x + 1
      && name.y < count.y
      && tabs.y >= header.y + header.height - 1;
  }, 'collapsing profile header aligns back button inline, stacks title/count, and clears profile tabs').toBe(true);
  expect(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('desktop shell keeps a readable timeline without horizontal scrolling at 1280px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  const main = page.locator('.main-column');
  await expect(main).toBeVisible();
  expect(await main.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(560);
  expect(await page.locator('html').evaluate(element => element.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('Explore keeps previous results visible while a new search is loading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await search.fill('fixture');
  await search.press('Enter');
  const oldResult = page.locator('.explore-results .story-title:visible').filter({ hasText: 'Fixture story 1000' });
  await expect(oldResult).toBeVisible({ timeout: 15000 });

  await page.route('**/api/hn**', async route => {
    if (new URL(route.request().url()).searchParams.get('q') === 'slow-fixture') {
      await new Promise(resolve => setTimeout(resolve, 900));
    }
    await route.continue();
  });
  await search.fill('slow-fixture');
  await search.press('Enter');
  await expect(page.locator('.explore-results')).toHaveAttribute('aria-busy', 'true');
  await expect(oldResult).toBeVisible();
  await expect(page.getByText(/Showing previous results while searching/)).toBeVisible();
  await expect(oldResult).toBeVisible();
});

test('Explore uses topic tabs, a filter sheet and Top/Latest search tabs', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search Hacker News' })).toHaveAttribute('placeholder', 'Search hacx');
  await expect(page.getByRole('button', { name: 'Search filters' })).toBeVisible();
  await expect(page.locator('.explore-screen')).not.toContainText('Filters');
  await expect(page.locator('.explore-section-title').first()).toHaveText('Trending on Hacker News');
  await expect(page.locator('.explore-trend-meta').first()).toContainText('points ·');
  const topics = page.getByRole('tablist', { name: 'Explore topics' });
  await expect(topics.getByRole('tab').first()).toHaveText('For you');
  await expect(topics.getByRole('tab', { name: 'AI & ML' })).toBeVisible();
  await topics.getByRole('tab', { name: 'Ask' }).click();
  await expect(topics.getByRole('tab', { name: 'Ask' })).toHaveAttribute('aria-selected', 'true');
  await topics.getByRole('tab', { name: 'For you' }).click();
  await expect(page.getByRole('button', { name: 'Search filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Search filters' }).click();
  const filters = page.getByRole('dialog', { name: 'Search filters' });
  await expect(filters.getByLabel('Search ordering')).toBeVisible();
  await filters.getByLabel('Search ordering').selectOption('new');
  await page.keyboard.press('Escape');
  await expect(filters).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Search filters' })).toBeFocused();
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await search.fill('fixture');
  await search.press('Enter');
  const results = page.getByRole('tablist', { name: 'Search result order' });
  await expect(results.getByRole('tab', { name: 'Latest' })).toHaveAttribute('aria-selected', 'true');
  await results.getByRole('tab', { name: 'Top' }).click();
  await expect(page).toHaveURL(/q=fixture/);
  await expect(results.getByRole('tab', { name: 'Top' })).toHaveAttribute('aria-selected', 'true');
  await search.focus();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(search).not.toBeFocused();
});

test('Explore fits a phone and query survives opening a result then Back', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await search.fill('fixture');
  await search.press('Enter');
  await expect(page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).resolves.toBeTruthy();
  const firstResult = page.locator('.explore-results .story-title:visible').first();
  await expect(firstResult).toBeVisible({ timeout: 15000 });
  await firstResult.click();
  await page.goBack();
  await expect(page.getByRole('searchbox', { name: 'Search Hacker News' })).toHaveValue('fixture');
  await expect(page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).resolves.toBeTruthy();
});

test('Explore trend rows are X-style, tabs differ, and the tab survives open-post then Back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Search', exact: true }).click();
  const topics = page.getByRole('tablist', { name: 'Explore topics' });
  await expect(topics.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
  const rows = page.locator('.explore-results .explore-trend-row');
  await expect(rows.first()).toBeVisible({ timeout: 15000 });
  await expect(rows.first().locator('.story')).toHaveCount(0);
  await expect(page.locator('.explore-section-title').first()).toHaveText('Trending on Hacker News');
  await expect(rows.first().locator('.explore-trend-context')).toHaveCount(0);
  await expect(rows.first().locator('.explore-trend-title')).toBeVisible();
  await expect(rows.first().locator('.explore-trend-meta')).toContainText('points ·');
  await expect(rows.first().getByRole('button', { name: 'Trend options' })).toBeVisible();
  const forYouTitle = await rows.first().locator('.explore-trend-title').innerText();

  await topics.getByRole('tab', { name: 'Trending' }).click();
  await expect(topics.getByRole('tab', { name: 'Trending' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/tab=trending/);
  await expect(rows.first()).toBeVisible({ timeout: 15000 });
  await expect(rows.first().locator('.story')).toHaveCount(0);
  const trendingTitle = await rows.first().locator('.explore-trend-title').innerText();
  expect(trendingTitle).not.toEqual(forYouTitle);
  expect(trendingTitle).toContain('Fixture story 900');

  await rows.first().locator('.explore-trend-hit').click();
  await expect(page).toHaveURL(/post=900/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=trending/);
  await expect(topics.getByRole('tab', { name: 'Trending' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tablist', { name: 'Search result order' })).toHaveCount(0);
  await expect(rows.first().locator('.explore-trend-title')).toHaveText(trendingTitle);
});

test('nested reply opens its own post without bubbling to its parent', async ({ page }) => {
  await openApp(page);
  await page.getByText(/^Fixture story 1000$/).first().click();
  const nested = page.locator('.screen-motion[data-active="true"] .comment[data-item-id="103"]');
  await expect(nested).toBeVisible({ timeout: 15000 });
  await nested.getByText('Nested fixture reply', { exact: true }).click();
  await expect(page).toHaveURL(/post=103/);
  await expect(page.locator('.screen-motion[data-active="true"] .comment[data-item-id="103"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'View parent' })).toBeVisible();
});

test('share reply falls back to clipboard with confirmation', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
  });
  await openApp(page);
  await page.getByText(/^Fixture story 1000$/).first().click();
  await page.locator('.screen-motion[data-active="true"] .comment[data-item-id="101"] > .comment-subtree > .comment-subtree-content > .comment-actions').getByRole('button', { name: 'Share reply' }).click();
  await expect(page.getByRole('status').getByText('Copied to clipboard')).toBeVisible();
});

test('open a post and browser back restores Home', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
  await page.getByText(/^Fixture story \d+$/).first().click();
  await page.goBack();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Home', exact: true })).toBeVisible();
});

test.describe('touch navigation', () => {
  test.use({ ...({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }) });

  test('edge swipe on a post returns to Home, including over button controls', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Edge swipe uses Chromium CDP touch events.');
    await openApp(page);
    const story = page.getByRole('button', { name: /^Fixture story \d+$/ }).first();
    await expect(story).toBeVisible({ timeout: 15000 });
    await story.click();
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const y = 320;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 80, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 236, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0);
    await expect(page.getByRole('tablist', { name: 'Home feed' })).toBeVisible();
    await cdp.detach();
  });

  test('edge swipe dragged back to the start leaves no swiping state', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Edge swipe uses Chromium CDP touch events.');
    await openApp(page);
    const story = page.getByRole('button', { name: /^Fixture story \d+$/ }).first();
    await expect(story).toBeVisible({ timeout: 15000 });
    await story.click();
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const column = page.locator('.main-column');
    const y = 320;

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y }] });
    await expect(column).toHaveClass(/edge-swiping/);
    // Drag back past the start, then release below the navigation threshold.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 2, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await expect(column).not.toHaveClass(/edge-swiping/);
    await expect(column).not.toHaveClass(/home-swiping/);
    expect(await column.evaluate(el => el.style.getPropertyValue('--edge-swipe'))).toBe('');
    expect(await column.evaluate(el => el.style.getPropertyValue('--home-swipe'))).toBe('');
    const inlineTransforms = await page.locator('.screen-motion').evaluateAll(els => els.map(el => el.style.transform));
    expect(inlineTransforms.every(value => value === '')).toBe(true);
    await expect.poll(() => page.locator('.screen-motion').evaluateAll(els => els.every(el => {
      const transform = getComputedStyle(el).transform;
      return transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
    }))).toBe(true);
    // Springing back must not navigate away from the post.
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();

    // A normal full edge swipe still pops back to Home.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 80, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByRole('button', { name: 'Go back' })).toHaveCount(0);
    await expect(page.getByRole('tablist', { name: 'Home feed' })).toBeVisible();
    await cdp.detach();
  });

  test('touch cancel mid edge swipe clears the swiping state', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Edge swipe uses Chromium CDP touch events.');
    await openApp(page);
    const story = page.getByRole('button', { name: /^Fixture story \d+$/ }).first();
    await expect(story).toBeVisible({ timeout: 15000 });
    await story.click();
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    const column = page.locator('.main-column');
    const y = 320;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y }] });
    await expect(column).toHaveClass(/edge-swiping/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(column).not.toHaveClass(/edge-swiping/);
    expect(await column.evaluate(el => el.style.getPropertyValue('--edge-swipe'))).toBe('');
    await expect(page.getByRole('button', { name: 'Go back' })).toBeVisible();
    await cdp.detach();
  });

  test('horizontal Home swipes switch between For you and Latest', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Home swipe uses Chromium CDP touch events.');
    await openApp(page);
    await expect(page.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    const cdp = await page.context().newCDPSession(page);
    const drag = async (fromX: number, toX: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y: 180 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: toX, y: 180 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await drag(300, 80);
    await expect(page.getByRole('tab', { name: 'New' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.home-feed-pane[data-pane="prev"][data-feed="foryou"]')).toHaveCount(1);
    await drag(80, 300);
    await expect(page.getByRole('tab', { name: 'For you' })).toHaveAttribute('aria-selected', 'true');
    await cdp.detach();
  });

  test('the side drawer closes with a left swipe', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Drawer swipe uses Chromium CDP touch events.');
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page);
    await page.getByRole('button', { name: 'Open navigation menu' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Account menu' });
    await expect(drawer).toBeVisible();
    await expect.poll(() => drawer.evaluate(element => element.getBoundingClientRect().left)).toBe(0);
    const box = await drawer.boundingBox();
    expect(box).not.toBeNull();
    const x = Math.min(250, box!.x + box!.width - 20);
    const y = box!.y + Math.min(400, box!.height / 2);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 100, y }] });
    await expect(drawer).toHaveClass(/is-swiping/);
    await expect.poll(() => drawer.evaluate(element => element.getBoundingClientRect().left)).toBeLessThan(-20);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(drawer).toHaveCount(0);
    await cdp.detach();
  });

  test('re-tapping Home returns the feed to the top', async ({ page }) => {
    await openApp(page);
    await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
    await page.locator("article").last().scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
    await expect.poll(() => page.locator('.page-header').evaluate(el => el.getBoundingClientRect().top)).toBe(0);
    const homeButton = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Home' });
    // A collapsed pill's first tap only expands it (ROUND4 item 2).
    await homeButton.tap();
    await expect(page.locator('.app-shell')).not.toHaveClass(/chrome-hidden/);
    await homeButton.tap();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('downward touch pull at the top refreshes the feed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Pull-to-refresh currently uses Chromium CDP touch events.');
    await openApp(page);
    await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
    const cdp = await page.context().newCDPSession(page);
    let feedRequests = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/hn') feedRequests++;
    });
    const before = feedRequests;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 120 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 225 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 245 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => feedRequests).toBeGreaterThan(before);
    await cdp.detach();
  });

  test('feed content has no transform at rest', async ({ page }) => {
    await openApp(page);
    await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
    const active = page.locator('.screen-motion[data-active="true"]');
    const untransformed = () => active.evaluate(element => {
      const value = getComputedStyle(element).transform;
      return value === 'none' || new DOMMatrixReadOnly(value).isIdentity;
    });
    await expect.poll(untransformed).toBe(true);
    await expect(page.locator('.main-column')).not.toHaveClass(/pulling|pull-refreshing/);
  });

  test('pull-to-refresh translates the feed with the finger and springs back below threshold', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Pull-to-refresh gesture uses Chromium CDP touch events.');
    await openApp(page);
    await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
    const main = page.locator('.main-column');
    const active = page.locator('.screen-motion[data-active="true"]');
    const contentY = () => active.evaluate(element => {
      const transform = getComputedStyle(element).transform;
      return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
    });
    await expect.poll(() => contentY()).toBe(0);

    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 120 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 160 }] });
      await expect(main).toHaveClass(/pulling/);
      const firstOffset = await contentY();
      expect(firstOffset).toBeGreaterThan(10);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 185 }] });
      await expect.poll(() => contentY()).toBeGreaterThan(firstOffset);
      expect(await main.evaluate(element => getComputedStyle(element).getPropertyValue('--pull-opacity').trim())).not.toBe('0');

      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(main).not.toHaveClass(/pulling|pull-refreshing/);
      await expect.poll(() => contentY()).toBe(0);
      await expect.poll(() => active.evaluate(element => getComputedStyle(element).transform)).toBe('none');
    } finally {
      await cdp.detach();
    }
  });
});

test('reader renders fixture article content and Back restores the post screen', async ({ page }) => {
  await page.route('**/api/reader?id=*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ title: 'Fixture article', author: 'Fixture author', url: 'https://example.test/story', site: 'example.test', content: '<p>Readable fixture article content.</p>' }),
  }));
  // Round 19: a long read's large card opens the Article view (no Read button).
  await page.route('**/api/preview?id=*', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ kind: 'article', url: 'https://example.test/story', site: 'example.test', title: 'Fixture article', image: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }),
  }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  await page.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  const card = page.locator('.screen-motion[data-active="true"] .story-detail .x-card-large');
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveCount(0);
  await card.click();
  await expect(page.getByRole('region', { name: 'Article' })).toBeVisible();
  await expect(page.getByText('Readable fixture article content.')).toBeVisible();
  await expect(page.locator('.reader-content')).not.toContainText('fixtureXss');
  await page.getByRole('button', { name: 'Back to post' }).click();
  await expect(card).toBeVisible();
  await expect(page.getByRole('button', { name: /^Fixture story \d+$/ }).first()).toBeVisible();
});

test('bookmarks can be removed and restored with Undo', async ({ page }) => {
  await openApp(page);
  const story = page.getByRole('article').filter({ has: page.getByRole('button', { name: 'Fixture story 1000', exact: true }) });
  await story.getByRole('button', { name: 'Bookmark post' }).click();
  await expect(story.getByRole('button', { name: 'Remove bookmark' })).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Bookmarks' }).click();
  await expect(page.locator('main').getByRole('button', { name: 'Fixture story 1000', exact: true }).last()).toBeVisible();
  await page.locator('main').getByRole('button', { name: 'Remove bookmark' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('main').getByRole('button', { name: 'Fixture story 1000', exact: true }).last()).toBeVisible();
});

test('composer sheet opens, draft discard confirms, and authenticated post reaches only the fixture', async ({ page }) => {
  const titleText = `Fixture-only submission ${crypto.randomUUID()}`;
  await authenticateFixture(page);
  await openApp(page);
  await page.getByRole('button', { name: 'Create post' }).first().focus();
  await page.keyboard.press('n');
  const title = page.getByRole('textbox', { name: 'Post title' });
  await expect(title).toBeVisible();
  await expect(title).toHaveAttribute('placeholder', "What's happening?");
  // The sheet uses an X close button instead of the old text Cancel button.
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create post' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Post', exact: true })).toBeDisabled();
  await expect(page.getByText('Posting to Hacker News')).toBeVisible();
  await title.fill('Local draft only');
  await page.getByRole('textbox', { name: 'Article URL' }).fill('https://example.test/draft');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Discard draft confirmation' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('button', { name: 'Create post' }).first().click();
  await expect(page.getByRole('textbox', { name: 'Post title' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Post title' }).fill('Another local draft');
  await page.getByRole('textbox', { name: 'Article URL' }).fill('https://example.test/another-draft');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Create a post' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Create post' }).first().click();
  await expect(page.getByRole('textbox', { name: 'Post title' })).toHaveValue('Another local draft');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();

  await page.getByRole('button', { name: 'Create post' }).first().click();
  await page.getByRole('textbox', { name: 'Post title' }).fill(titleText);
  await page.getByRole('textbox', { name: 'Article URL' }).fill('https://example.test/fixture-only');
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByRole('status').getByText('Post confirmed on Hacker News')).toBeVisible();
  const fixtureState = await readFixtureState(page);
  const ownPublication = fixtureState.publications.filter((publication: { input: { title?: string } }) => publication.input.title === titleText);
  expect(ownPublication).toHaveLength(1);
  expect(ownPublication[0].input).toMatchObject({ action: 'submit', title: titleText, url: 'https://example.test/fixture-only' });
});

test('new post composer supports only Link and Text, normalizes bare links, and posts text stories', async ({ page }) => {
  const textTitle = `Text post ${crypto.randomUUID()}`;
  const linkTitle = `Bare link ${crypto.randomUUID()}`;
  await authenticateFixture(page);
  await openApp(page);

  await page.getByRole('button', { name: 'Create post' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Create a post' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.composer-tools > button')).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Link', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'false');

  // Invalid link reports inline error without locking the composer behind "Check status".
  await dialog.getByRole('textbox', { name: 'Post title' }).fill(linkTitle);
  await dialog.getByRole('textbox', { name: 'Article URL' }).fill('not a valid link');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('valid link');
  await expect(dialog.getByRole('button', { name: 'Post', exact: true })).toBeVisible();

  // Bare domain normalizes to https:// and submits cleanly.
  await dialog.getByRole('textbox', { name: 'Article URL' }).fill('example.test/bare-link');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByRole('status').getByText('Post confirmed on Hacker News')).toBeVisible();

  // Switch to Text mode and submit a text post.
  await page.getByRole('button', { name: 'Create post' }).first().click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('textbox', { name: 'Article URL' })).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Post title' }).fill(textTitle);
  await dialog.getByRole('textbox', { name: 'Post text' }).fill('Hello from text mode');
  await dialog.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByRole('status').getByText('Post confirmed on Hacker News')).toBeVisible();

  const fixtureState = await readFixtureState(page);
  expect(fixtureState.publications.find((p: { input: { title?: string } }) => p.input.title === linkTitle)?.input)
    .toMatchObject({ action: 'submit', title: linkTitle, url: 'https://example.test/bare-link', text: '' });
  expect(fixtureState.publications.find((p: { input: { title?: string } }) => p.input.title === textTitle)?.input)
    .toMatchObject({ action: 'submit', title: textTitle, url: '', text: 'Hello from text mode' });
});

test('authenticated reply submits to the fixture and notifications show fixture replies', async ({ page }) => {
  const replyText = `A private fixture reply ${crypto.randomUUID()}`;
  await authenticateFixture(page);
  await openApp(page);
  await page.getByText(/^Fixture story \d+$/).first().click();
  await page.getByRole('button', { name: /Post your reply/ }).click();
  const replyComposer = page.locator('.inline-composer');
  await replyComposer.getByRole('textbox', { name: 'Your reply' }).fill(replyText);
  await replyComposer.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.getByRole('status').getByText('Reply confirmed on Hacker News')).toBeVisible();
  const fixtureState = await readFixtureState(page);
  const ownPublication = fixtureState.publications.filter((publication: { input: { text?: string } }) => publication.input.text === replyText);
  expect(ownPublication).toHaveLength(1);
  expect(ownPublication[0].input).toMatchObject({ action: 'reply', text: replyText });
  const notificationsResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/notifications');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();
  expect(await (await notificationsResponse).json()).toMatchObject({ items: [{ id: 202, text: 'A fixture reply to your HN conversation' }] });
  await expect(page.getByText('A fixture reply to your HN conversation')).toBeVisible();
  await expect(page.getByText('Replying to @fixture')).toBeVisible();
  await expect(page.locator('.notification-context')).toContainText('In reply to');
  await expect(page.getByRole('tablist', { name: 'Notification filters' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Upvote' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Share reply' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh notifications' })).toHaveCount(0);
  // Desktop: the settings gear sits in the in-flow Notifications header.
  await expect(page.getByRole('button', { name: 'Notification settings' })).toBeVisible();

  // Phone: the same screen uses the mobile topbar gear and bottom navigation.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.notification-header')).toBeHidden();
  await expect(page.locator('.mobile-topbar').getByRole('button', { name: 'Notification settings' })).toBeVisible();
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/notifications');
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Notifications' }).click();
  expect((await refreshed).ok()).toBe(true);
});

test('notification settings gear stays in the header without overlapping the rail', async ({ page }) => {
  await openApp(page);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Notifications', exact: true }).click();
  for (const width of [1280, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const gear = page.getByRole('button', { name: 'Notification settings' });
    await expect(gear).toBeVisible();
    const box = await gear.boundingBox();
    const main = await page.locator('#main').boundingBox();
    expect(box).not.toBeNull();
    expect(main).not.toBeNull();
    // In-flow gear must stay inside the main column, not float over the right rail.
    expect(box!.x).toBeGreaterThanOrEqual(main!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(main!.x + main!.width + 1);
  }
});

test('guest notifications use the X-style sign-in empty state', async ({ page }) => {
  await openApp(page);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nothing to see here — yet' })).toBeVisible();
  await expect(page.locator('.x-notifications-empty').getByRole('button', { name: 'Sign in with Hacker News' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Notification settings' })).toBeVisible();
});

test('keyboard shortcuts navigate and stay inactive inside inputs', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0);
  await page.keyboard.press('/');
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  await expect(search).toBeFocused();
  await search.press('g');
  await search.press('h');
  await expect(page.getByRole('searchbox', { name: 'Search Hacker News' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Home' }).focus();
  await page.keyboard.press('g');
  await page.keyboard.press('b');
  await expect(page.locator('main').getByRole('heading', { name: 'Your library' })).toBeVisible();
});

test('toast timeout pauses while hovered', async ({ page }) => {
  await openApp(page);
  // Saving a bookmark no longer toasts; removing one keeps its Undo toast.
  await page.getByRole('button', { name: 'Bookmark post' }).first().click();
  await expect(page.getByRole('button', { name: 'Remove bookmark' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Remove bookmark' }).first().click();
  const toast = page.getByRole('status');
  await expect(toast).toBeVisible();
  await toast.hover();
  const hoverStarted = Date.now();
  await expect.poll(() => Date.now() - hoverStarted, { timeout: 5000 }).toBeGreaterThan(4000);
  await expect(toast).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(toast).toBeHidden({ timeout: 6000 });
});

test('sign-in fits a narrow phone viewport and focuses username', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);
  await page.getByRole('button', { name: 'Create post' }).first().click();
  await expect(page.getByRole('heading', { name: 'Sign in with Hacker News' })).toBeVisible();
  const username = page.getByLabel('Username');
  await expect(username).toBeFocused();
  const dialog = page.locator('dialog[open]');
  const metrics = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(metrics.width).toBeLessThanOrEqual(metrics.viewport);
  await expect(dialog).toBeVisible();
});

test('guest composer action opens Hacker News sign-in', async ({ page }) => {
  await openApp(page);
  const compose = page.getByRole('button', { name: 'Create post' }).first();
  await expect(compose).toBeVisible();
  await compose.click();
  await expect(page.getByRole('heading', { name: 'Sign in with Hacker News' })).toBeVisible();
});

test('post detail shows an attached reply entry that prompts guests to sign in', async ({ page }) => {
  await openApp(page);
  await page.getByText(/^Fixture story \d+$/).first().click();
  await expect(page.locator('.story-detail')).toBeVisible();
  const reply = page.getByRole('button', { name: /Post your reply/ });
  await expect(reply).toBeVisible();
  await expect(page.locator('.mobile-compose')).toBeHidden();
  await page.getByRole('button', { name: 'Sort replies' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Newest' })).toBeVisible();
  await page.getByRole('menuitemradio', { name: 'HN ranking' }).click();
  await reply.click();
  await expect(page.getByRole('heading', { name: 'Sign in with Hacker News' })).toBeVisible();
});

test('saved searches survive reload, reopen, and remove', async ({ page }) => {
  await authenticateFixture(page);
  await openApp(page);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Explore', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search Hacker News' });
  const query = `fixture-${crypto.randomUUID().slice(0, 8)}`;
  await search.fill(query);
  await search.press('Enter');
  await expect(page.getByRole('button', { name: 'Save search' })).toBeVisible();
  await page.getByRole('button', { name: 'Save search' }).click();
  await expect(page.getByRole('status').getByText('Search saved')).toBeVisible();

  await page.goto('/feed?view=explore');
  await page.reload();
  const section = page.locator('.saved-searches');
  await expect(section.getByRole('heading', { name: 'Saved searches' })).toBeVisible();
  const row = section.locator('.saved-search-row').filter({ hasText: query });
  await expect(row).toBeVisible();
  await expect(row.locator('.saved-search-hit')).toBeVisible();

  await row.locator('.saved-search-hit').click();
  await expect(search).toHaveValue(query);
  await page.getByRole('button', { name: 'Clear search' }).click();
  const reopened = section.locator('.saved-search-row').filter({ hasText: query });
  await expect(reopened.getByRole('button', { name: 'Search options' })).toBeVisible();
  await reopened.getByRole('button', { name: 'Search options' }).click();
  await expect(reopened.getByRole('menuitem', { name: 'Remove search' })).toBeVisible();
  await reopened.getByRole('menuitem', { name: 'Remove search' }).click();
  await expect(section.getByText(query)).toHaveCount(0);

  await page.reload();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Explore', exact: true }).click();
  await expect(page.locator('.saved-searches').getByText(query)).toHaveCount(0);
});

test('quotes and reposts render on profiles and in Following', async ({ page }) => {
  await authenticateFixture(page);
  await openApp(page);
  const text = `Fixture quote ${crypto.randomUUID()}`;
  const created = await page.evaluate(async (body) => {
    const response = await fetch('/api/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.ok;
  }, { action: 'quote', id: 1000, text, owner: 'fixture' });
  expect(created).toBe(true);

  await page.goto('/feed?user=fixture');
  await expect(page.getByRole('tablist', { name: "fixture's activity" })).toBeVisible({ timeout: 15000 });
  await page.getByRole('tab', { name: 'Reposts & quotes' }).click();
  const profilePost = page.locator('.social-post').filter({ hasText: text });
  await expect(profilePost).toBeVisible();
  await expect(profilePost).toContainText('quoted');

  await page.goto('/feed?feed=following');
  await expect(page.getByRole('tab', { name: 'Following' })).toHaveAttribute('aria-selected', 'true');
  const followingPost = page.locator('.social-post').filter({ hasText: text });
  await expect(followingPost).toBeVisible();
});

test('post detail Go back is visible and works at 390px with Home retained', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  const homeTabs = page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' });
  await expect(homeTabs).toBeVisible();
  await page.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  const goBack = page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' });
  await expect(goBack).toBeVisible();
  await goBack.click();
  await expect(homeTabs).toBeVisible();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
});

test('Home chrome stays in sync after Go back and browser back from a scrolled post', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);

  const shell = page.locator('.app-shell');
  const topbar = page.locator('.mobile-topbar');
  const active = page.locator('.screen-motion[data-active="true"]');

  const scrollDown = async (total: number) => {
    for (let remaining = total; remaining > 0; remaining -= 200) {
      await page.evaluate(delta => window.scrollBy(0, delta), Math.min(200, remaining));
      await page.waitForTimeout(40);
    }
  };
  // nav() schedules a requestAnimationFrame that restores scroll for the new
  // view and then rebases its previous-Y baseline. A real user cannot scroll
  // within that first frame, so wait for it to settle before scrolling in the
  // test or the restore can mask the downward delta moveChrome listens for.
  const settleNavigation = async () => {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
  };
  const openPost = async () => {
    // Click a story already in view without letting Playwright scroll it into
    // view first: Home's retained scroll position is what Back must restore.
    const clicked = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.screen-motion[data-active="true"] button'));
      const button = buttons.find(b => /^Fixture story \d+$/.test((b.textContent || '').trim())
        && b.getBoundingClientRect().top > 60 && b.getBoundingClientRect().bottom < 800);
      button?.click();
      return !!button;
    });
    expect(clicked, 'a fixture story should be visible in the active screen').toBe(true);
    await expect(page).toHaveURL(/post=\d+/);
    await expect(active.locator('.story-detail')).toBeVisible({ timeout: 15000 });
  };
  const collapsePost = async () => {
    await settleNavigation();
    await scrollDown(1200);
    await expect(shell).toHaveClass(/chrome-hidden/);
  };
  const expectHomeChromeRestored = async () => {
    await expect(active.locator('.story-detail')).toHaveCount(0);
    await expect(shell).not.toHaveClass(/chrome-hidden/);
    await expect(topbar).not.toHaveClass(/chrome-hidden/);
    // Measure at the retained scrolled position, not after scrolling Home to
    // the top: the top bar and tab strip are one header, so the strip sticks
    // directly under the 44px bar (safe-area inset is 0 at this viewport).
    // It also slides back via a 180ms CSS transition, hence the poll.
    await expect.poll(async () => {
      const box = await active.locator('.home-feed-tabs').boundingBox();
      return !!box && box.y >= 51 && box.y <= 54;
    }, 'tab strip sits directly under the top bar at the retained scroll position').toBe(true);
    await expect(active.getByRole('tablist', { name: 'Home feed' })).toBeVisible();
    await expect(active.locator('.home-feed-tabs [role="tab"][aria-selected="true"]')).toBeVisible();
  };
  const expectChromeCollapsesTogether = async () => {
    await scrollDown(600);
    await expect(shell).toHaveClass(/chrome-hidden/);
    await expect(topbar).toHaveClass(/chrome-hidden/);
    // X (round 18b): the top bar slides off and the strip sticks to the top.
    await expect.poll(async () => {
      const box = await active.locator('.home-feed-tabs').boundingBox();
      return !!box && Math.abs(box.y) <= 1;
    }, 'tab strip sticks to the top edge when chrome is hidden').toBe(true);
    // Scrolling back up a little restores the whole header under the top bar.
    await page.evaluate(() => window.scrollBy(0, -200));
    await expect(shell).not.toHaveClass(/chrome-hidden/);
    await expect.poll(async () => {
      const box = await active.locator('.home-feed-tabs').boundingBox();
      return !!box && box.y >= 51 && box.y <= 54;
    }, 'tab strip returns directly under the top bar on scroll up').toBe(true);
  };

  // In-app Go back. Scroll Home further than the post thread can reach so the
  // restore jump cannot mask the bug by looking like a scroll back to the top.
  await settleNavigation();
  await scrollDown(2000);
  await expect(shell).toHaveClass(/chrome-hidden/);
  await expect(topbar).toHaveClass(/chrome-hidden/);
  await openPost();
  await collapsePost();
  await active.getByRole('button', { name: 'Go back' }).click();
  await expectHomeChromeRestored();
  await expectChromeCollapsesTogether();

  // Browser back.
  await openPost();
  await collapsePost();
  await page.goBack();
  await expectHomeChromeRestored();
  await expectChromeCollapsesTogether();
});

test('mobile compose FAB hides on a post and returns after Go back, twice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  const fab = page.locator('.mobile-compose');
  await expect(fab).toBeVisible();

  for (let pass = 0; pass < 2; pass++) {
    // Scope to the active screen: after Go back the retained post still holds a
    // hidden "Fixture story" button that a bare getByText().first() would match.
    const active = page.locator('.screen-motion[data-active="true"]');
    await active.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
    await expect(page).toHaveURL(/post=1000/);
    await expect(active.locator('.story-detail')).toBeVisible({ timeout: 15000 });
    await expect(fab).toBeHidden();
    await active.getByRole('button', { name: 'Go back' }).click();
    await expect(fab).toBeVisible();
    await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
  }
});

test('non-back double click does not swallow a later keyboard Go back', async ({ page }) => {
  await openApp(page);
  await openFixturePost(page);
  const lengthAtPost = await page.evaluate(() => history.length);

  // A real double click on plain text records MouseEvent.detail 2 in the
  // capture-phase listener but never calls goBack. Its marker must expire with
  // that click's task so the next non-pointer back is not swallowed.
  const heading = page.locator('.screen-motion[data-active="true"] .page-header h1');
  await expect(heading).toHaveText('Post');
  await heading.dblclick();
  await expect(page).toHaveURL(/post=1000/);

  // Keyboard activation of the Go back control is a back without a mouse
  // click: it must still pop exactly one screen.
  const back = page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(lengthAtPost);

  await page.goForward();
  await expect(page).toHaveURL(/post=1000/);
});

async function openFixturePost(page: import('@playwright/test').Page) {
  await expect(page.getByText(/^Fixture story \d+$/).first()).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
}

async function openAuthorProfile(page: import('@playwright/test').Page) {
  await page.locator('.screen-motion[data-active="true"] .story-detail .author').first().click();
  await expect(page).toHaveURL(/user=fixture/);
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' })).toBeVisible();
}

test('Go back after reload uses browser history and keeps Forward to the post', async ({ page }) => {
  await openApp(page);
  await openFixturePost(page);
  const lengthAtPost = await page.evaluate(() => history.length);

  // A reload clears the in-memory back-target map but keeps the stamped entry
  // (index > 0) in history.state. Go back must use history.back(), not replace.
  // Wait for the client lifecycle (not just the server-rendered HTML) before
  // clicking, so a late hydration cannot re-apply the post after the pop.
  const accountAfterReload = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.reload();
  await accountAfterReload;
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => history.length)).toBe(lengthAtPost);

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(lengthAtPost);

  // Replacing the post with Home would leave no forward entry to return to.
  await page.goForward();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
});

test('two Go backs from a profile return Home and Forward reaches the post', async ({ page }) => {
  let loads = 0;
  page.on('load', () => { loads++; });
  await openApp(page);
  const loadsAfterOpen = loads;
  await openFixturePost(page);
  await openAuthorProfile(page);
  const lengthAtProfile = await page.evaluate(() => history.length);

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });

  await page.locator('.screen-motion[data-active="true"]').getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"]').getByRole('tablist', { name: 'Home feed' })).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(lengthAtProfile);

  await page.goForward();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });

  // Two backs and Forward are client-side history traversals, not navigations.
  expect(loads, 'Go back / Forward must not reload the document').toBe(loadsAfterOpen);
});

test('double click on Go back pops exactly one screen', async ({ page }) => {
  await openApp(page);
  await openFixturePost(page);
  await openAuthorProfile(page);
  const lengthAtProfile = await page.evaluate(() => history.length);

  // Double click the sticky header's back control: it is the topmost Go back
  // target on a scrolled profile and is stable for a real pointer double click.
  // Wait for the real interactive state, not just a visible element: the hidden
  // header uses visibility (so it is genuinely not hittable), and WebKit can
  // dispatch scroll late for a programmatic scrollTo. The one-shot rAF re-check
  // after the scroll brings the class and accessible name back before we click.
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect(page.locator('.screen-motion[data-active="true"] .x-profile-collapse')).toHaveClass(/is-visible/);
  const collapseBack = page.locator('.screen-motion[data-active="true"] .x-profile-collapse').getByRole('button', { name: 'Go back' });
  await expect(collapseBack).toBeVisible();
  await collapseBack.dblclick();
  await expect(page).toHaveURL(/post=1000/);
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => history.length)).toBe(lengthAtProfile);

  // A second unintended pop would land on Home and Forward would reach the
  // post instead of the profile we came from.
  await page.goForward();
  await expect(page).toHaveURL(/user=fixture/);
});

test('Home feed tabs are inset and the active underline follows selection at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  // A retained outgoing screen keeps a zero-sized strip briefly after a feed
  // switch; the last one is the live tablist.
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last();
  await expect(strip).toBeVisible();
  const firstTab = await strip.getByRole('tab').first().boundingBox();
  expect(firstTab, 'first tab has a box').toBeTruthy();
  expect(firstTab!.x).toBeGreaterThanOrEqual(12);
  const indicator = strip.locator('.tab-indicator');
  await expect(indicator).toHaveCount(1);
  const underlineMatches = async () => {
    const box = await indicator.boundingBox();
    const label = await strip.locator('[role="tab"][aria-selected="true"] .tab-label').evaluate(el => el.getBoundingClientRect().width);
    const background = await strip.locator('[role="tab"][aria-selected="true"]').evaluate(el => getComputedStyle(el).backgroundColor);
    return !!box && Math.abs(box.width - label) <= 2 && background === 'rgba(0, 0, 0, 0)';
  };
  await expect.poll(underlineMatches).toBe(true);
  // Check the underline again on a different default tab.
  await page.goto('/feed?feed=top');
  await expect(page).toHaveURL(/feed=top/);
  await expect.poll(underlineMatches).toBe(true);
});

test('collapsed Home chrome keeps the tab strip stuck to the top and restores it on scroll up', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  const strip = page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last();
  await expect(strip).toBeVisible();
  await stepScroll(page, 200);
  await expect(page.locator('.app-shell')).toHaveClass(/chrome-hidden/);
  // X: the top bar slides off and the tabs take its place at the top edge.
  await expect.poll(async () => Math.round((await strip.boundingBox())!.y)).toBe(0);
  await expect(strip).toHaveCSS('opacity', '1');
  await expect(strip.locator('.tab-indicator')).toHaveCount(1);
  await stepScroll(page, -200);
  await expect(page.locator('.app-shell')).not.toHaveClass(/chrome-hidden/);
  await expect(strip).toBeVisible();
  // Restored chrome sits directly under the 44px top bar, not behind it.
  await expect.poll(async () => {
    const box = await strip.boundingBox();
    return !!box && box.y >= 51 && box.y <= 54;
  }, 'tab strip returns directly under the top bar on scroll up').toBe(true);
});

test('post detail header slides away on scroll down and returns on scroll up at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await expect(page.getByText(/^Fixture story \d+$/).first()).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: /^Fixture story \d+$/ }).first().click();
  const detail = page.locator('.screen-motion[data-active="true"] .x-detail');
  await expect(detail).toBeVisible({ timeout: 15000 });
  const header = detail.locator('.page-header');
  await expect(header.getByRole('heading', { name: 'Post' })).toBeVisible();
  // The fixture thread is short; give it room to scroll far enough to trigger
  // the hide-on-scroll chrome, as a long real thread would.
  await detail.evaluate(el => { (el as HTMLElement).style.minHeight = '3000px'; });
  await stepScroll(page, 200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(1500);
  // X (round 18b): the translucent header slides off with the chrome.
  await expect.poll(async () => { const b = (await header.boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(1);
  await stepScroll(page, -60, 2);
  await expect.poll(async () => Math.round((await header.boundingBox())!.y)).toBe(0);
  await header.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.screen-motion[data-active="true"] .story-detail')).toHaveCount(0);
  await expect(page.locator('.screen-motion[data-active="true"] .home-feed-tabs').last()).toBeVisible();
});

test('theme-color, CSS color-scheme, and mobile nav use X backgrounds in both schemes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light' });
  await openApp(page);
  const themeColors = () => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(meta => meta.content.toLowerCase()));
  const navBg = () => page.locator('.mobile-nav').evaluate(el => getComputedStyle(el, '::before').backgroundColor);
  const expectEveryMeta = async (color: string) => {
    const colors = await themeColors();
    expect(colors.length).toBeGreaterThan(0);
    expect(colors.every(c => c === color)).toBe(true);
  };
  const forceTheme = async (label: string) => {
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: label }).click();
    await page.keyboard.press('Escape');
  };

  // System theme follows the emulated media; every meta is repainted.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expectEveryMeta('#ffffff');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme)).toBe('light');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  expect(await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  // Light mode uses a near-opaque pill: the nav's drop-shadow filter makes it a
  // backdrop root, so ::before can no longer blur the page behind it.
  expect(await navBg()).toBe('rgba(255, 255, 255, 0.96)');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  // Hacx is dark-first on device: the manifest colours match the system splash
  // (#000) and the runtime meta is repainted to #fff/#000 per resolved theme.
  expect(manifest.theme_color).toBe('#000000');
  expect(manifest.background_color).toBe('#000000');

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectEveryMeta('#000000');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).colorScheme)).toBe('dark');
  expect(await page.locator('html').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(0, 0, 0)');
  expect(await navBg()).toBe('rgba(10, 10, 10, 0.85)');

  // A forced theme wins regardless of the media query on each meta.
  await page.emulateMedia({ colorScheme: 'light' });
  await forceTheme('Switch to dark theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectEveryMeta('#000000');
  expect(await navBg()).toBe('rgba(10, 10, 10, 0.85)');

  await page.emulateMedia({ colorScheme: 'dark' });
  await forceTheme('Switch to light theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expectEveryMeta('#ffffff');
  expect(await navBg()).toBe('rgba(255, 255, 255, 0.96)');
});

test('feedback modal opens from mobile drawer and desktop More menu and submits report', async ({ page }) => {
  const capturedBodies: Array<Record<string, unknown>> = [];
  await page.route('**/api/feedback', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    capturedBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        id: 'fb-test-1',
        issueNumber: 42,
        issueUrl: 'https://github.com/yogeshsuryag/hacx/issues/42',
        saved: true,
      }),
    });
  });

  // Mobile left drawer entry
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Account menu' });
  await expect(drawer.getByRole('button', { name: 'Feedback' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Feedback' }).click();

  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(dialog).toBeVisible();
  const githubFallback = dialog.getByRole('link', { name: /Open on GitHub/ });
  await expect(githubFallback).toHaveAttribute('target', '_blank');
  await expect(githubFallback).toHaveAttribute('rel', 'noopener noreferrer');

  await dialog.getByRole('button', { name: 'Idea', exact: true }).click();
  await dialog.getByRole('textbox', { name: /Details/ }).fill('Mobile drawer feedback test works smoothly.');
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click();
  await expect(page.getByRole('status').getByText('Feedback sent — opened issue #42')).toBeVisible();
  await expect(dialog).toHaveCount(0);

  // Desktop More menu & Right Rail footer entries
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'More', exact: true }).click();
  const moreMenu = page.getByRole('menu');
  await expect(moreMenu.getByRole('menuitem', { name: 'Feedback' })).toBeVisible();
  await moreMenu.getByRole('menuitem', { name: 'Feedback' }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).toHaveCount(0);

  await page.locator('.rail-footer').getByRole('button', { name: 'Feedback', exact: true }).click();
  await expect(dialog).toBeVisible();

  expect(capturedBodies).toHaveLength(1);
  expect(capturedBodies[0]).toMatchObject({
    kind: 'idea',
    message: 'Mobile drawer feedback test works smoothly.',
  });
});
