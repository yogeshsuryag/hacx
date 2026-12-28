import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

test('SEO routes and homepage head tags are in the first HTML', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBeTruthy();
  const robotsText = await robots.text();
  expect(robotsText).toContain('User-agent: *');
  expect(robotsText).toContain('Allow: /');
  expect(robotsText).toContain('Sitemap: https://hacx.tech/sitemap.xml');
  expect(robotsText).not.toContain('Disallow: /');

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBeTruthy();
  const sitemapXml = await sitemap.text();
  expect(sitemapXml).toContain('<loc>https://hacx.tech/about</loc>');
  expect(sitemapXml).not.toContain('https://hacx.tech/feed');

  const llms = await request.get('/llms.txt');
  expect(llms.ok()).toBeTruthy();
  expect(await llms.text()).toMatch(/^# hacx/m);

  const html = await request.get('/').then(r => r.text());
  const head = html.slice(0, html.indexOf('</head>'));
  expect(head).toContain('<title>hacx: A Better Tech Twitter (Hacker News in an X-style feed)</title>');
  expect(head).toContain('hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed. Free, no ads, installs as an app.');
  expect(head).toContain('href="https://hacx.tech/"');
  expect(head).toContain('content="https://hacx.tech/"');
  expect(head).toContain('https://hacx.tech/icons/og-1200x630.png');
  expect(head).not.toContain('workers.dev');
  expect(head).not.toContain('noindex');
  expect(head).not.toMatch(/unofficial client|affiliated with/i);
  expect(html).toContain('hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed.');
  expect(html).toContain('application/ld+json');

  const feedHtml = await request.get('/feed').then(r => r.text());
  const feedHead = feedHtml.slice(0, feedHtml.indexOf('</head>'));
  expect(feedHead).toContain('name="robots" content="noindex, follow"');

  for (const path of [
    '/about',
    '/faq',
    '/tech-news',
    '/ai',
    '/startups',
    '/blog',
    '/blog/hacker-news-clients',
    '/blog/tech-twitter-alternative',
    '/blog/finding-old-hn-discussions',
    '/blog/how-hacx-keeps-hn-fast',
    '/connect',
    '/install',
    '/privacy',
    '/guidelines',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const body = await response.text();
    expect(body).toContain(`https://hacx.tech${path}`);
  }
  const missing = await request.get('/blog/does-not-exist-seo-check');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('noindex');
  const about = await request.get('/about').then(r => r.text());
  expect(about).toContain('Not affiliated with Y Combinator or X.');
  expect(about).toContain('href="/feed"');
  expect(about.toLowerCase()).not.toContain('unofficial');
  const faq = await request.get('/faq').then(r => r.text());
  expect(faq.toLowerCase()).not.toContain('unofficial');
  expect(faq).not.toMatch(/affiliated with/i);
});

test('the landing welcome screen ends at its footer with visible links to dedicated pages, and /feed serves the app directly', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.landing-hero-stage')).toBeVisible();
  await expect(page.locator('.landing-details')).toHaveCount(0);
  const footer = page.locator('.start-footer');
  await expect(footer).toBeVisible();
  for (const [name, href] of [
    ['About', '/about'],
    ['FAQ', '/faq'],
    ['Blog', '/blog'],
    ['Connect', '/connect'],
  ] as const) {
    const link = footer.getByRole('link', { name });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', href);
  }
  const box = await footer.evaluate(el => {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return { display: s.display, width: b.width, height: b.height, clipPath: s.clipPath };
  });
  expect(box.display).not.toBe('none');
  expect(box.clipPath).toBe('none');
  expect(box.width).toBeGreaterThan(100);
  expect(box.height).toBeGreaterThan(10);

  await page.goto('/feed');
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.landing-page')).toHaveCount(0);
});
