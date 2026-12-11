import { test, expect } from '@playwright/test';

test('SEO routes and homepage head tags are in the first HTML', async ({ page, request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBeTruthy();
  const robotsText = await robots.text();
  expect(robotsText).toContain('Allow: /');
  expect(robotsText).toContain('Sitemap: https://hacx.tech/sitemap.xml');
  expect(robotsText).not.toContain('Disallow: /');
  for (const bot of ['User-agent: *', 'User-agent: Googlebot', 'User-agent: Bingbot', 'User-agent: OAI-SearchBot', 'User-agent: ChatGPT-User', 'User-agent: PerplexityBot']) {
    expect(robotsText).toContain(bot);
  }

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBeTruthy();
  expect(await sitemap.text()).toContain('<loc>https://hacx.tech/about</loc>');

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
  expect(head).not.toMatch(/unofficial client|affiliated with/i);
  expect(html).toContain('hacx is a better tech Twitter: Hacker News stories and discussions in a fast X-style feed.');
  expect(html).toContain('application/ld+json');

  for (const path of ['/about', '/faq', '/install', '/privacy', '/guidelines']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const body = await response.text();
    expect(body).toContain(`https://hacx.tech${path}`);
  }
  const about = await request.get('/about').then(r => r.text());
  expect(about).toContain('Not affiliated with Y Combinator or X.');
  expect(about.toLowerCase()).not.toContain('unofficial');
  const faq = await request.get('/faq').then(r => r.text());
  expect(faq.toLowerCase()).not.toContain('unofficial');
  expect(faq).not.toMatch(/affiliated with/i);

});

test('the prerendered landing copy is hidden from app users and does not replace the feed', async ({ page }) => {
  await page.goto('/');
  const landing = page.locator('.seo-landing');
  await expect(page.locator('html')).toHaveAttribute('data-seo', 'app');
  const box = await landing.evaluate(el => {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return { display: s.display, width: b.width, height: b.height };
  });
  expect(box.display).not.toBe('none');
  expect(box.width).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThanOrEqual(1);
  await expect(page.locator('.home-feed-pane[data-pane="current"] article.story, [role="dialog"][aria-label="Welcome to Hacx"]').first()).toBeVisible({ timeout: 15000 });
});
