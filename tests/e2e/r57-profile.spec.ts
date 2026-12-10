import { test, expect, type Page } from '@playwright/test';

const full = {
  is_hacx: true, avatar_v: 0, banner_v: 0, display_name: 'Ada Builder', building: 'A tiny editor for hn threads',
  x: 'ada_b', github: 'ada-b', linkedin: 'ada-builder', website: 'https://ada.dev',
  email: 'ada@ada.dev', phone: '+919876543210',
};

async function mockProfile(page: Page, profile: unknown, saved?: { body?: unknown }, avatars = false) {
  await page.route(url => url.pathname === '/api/profile', async route => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'POST') {
      if (saved) saved.body = req.postDataJSON();
      return route.fulfill({ json: { profile: { is_hacx: true, ...(req.postDataJSON().profile) } } });
    }
    if (u.searchParams.has('users')) return route.fulfill({ json: { hacx: ['fixture'], avatars: avatars ? { fixture: 7 } : {} } });
    return route.fulfill({ json: { profile } });
  });
}

test('profile shows name, handle line, building, links and no mark for plain users', async ({ page }) => {
  await mockProfile(page, full);
  await page.goto('/?user=fixture');
  await expect(page.getByRole('heading', { name: 'Ada Builder', level: 2 })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.profile-handle')).toContainText('@fixture');
  await expect(page.locator('.profile-handle .hacx-tick')).toHaveAttribute('aria-label', 'hacx user');
  await expect(page.getByText('A tiny editor for hn threads')).toBeVisible();
  const x = page.getByRole('link', { name: 'X: @ada_b' });
  await expect(x).toHaveAttribute('href', 'https://x.com/ada_b');
  await expect(x).toHaveAttribute('rel', /nofollow/);
  await expect(x.locator('svg')).toBeVisible();
  await expect(page.getByRole('link', { name: 'GitHub: @ada-b' })).toHaveAttribute('href', 'https://github.com/ada-b');
  await expect(page.getByRole('link', { name: 'LinkedIn: ada-builder' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Website: ada.dev' })).toHaveAttribute('href', 'https://ada.dev');
  await expect(page.getByRole('button', { name: 'Email' })).toContainText('ada@ada.dev');
  await expect(page.getByRole('button', { name: 'Phone' })).toContainText('+919876543210');
  await expect(page.locator('.profile-links .profile-link')).toHaveCount(6);
  await expect(page.locator('.x-profile-banner-img, .avatar-photo')).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toContain('mailto:');
});

test('a profile without customisation falls back to the HN name and about, with no badges', async ({ page }) => {
  await mockProfile(page, { is_hacx: false, display_name: '', building: '', x: '', github: '', linkedin: '', website: '', email: '', phone: '', avatar_v: 0, banner_v: 0 });
  await page.goto('/?user=fixture');
  await expect(page.getByRole('heading', { name: 'fixture', level: 2 })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.profile-links')).toHaveCount(0);
});

test('Edit profile opens the editor, validates, and saves', async ({ page }) => {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
  const saved: { body?: any } = {};
  await mockProfile(page, { ...full, display_name: '' }, saved);
  await page.goto('/?user=fixture');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit profile' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Visible to anyone who views your profile.')).toHaveCount(2);
  await dialog.getByLabel('Name').fill('New Name');
  await dialog.getByLabel('Website').fill('http://insecure.example');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('https://');
  await dialog.getByLabel('Website').fill('https://new.example.com');
  await dialog.getByLabel('X', { exact: true }).fill('https://x.com/newx');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved.body.profile.x).toBe('newx');
  expect(saved.body.profile.website).toBe('https://new.example.com');
  await expect(page.getByRole('heading', { name: 'New Name', level: 2 })).toBeVisible();
});

test('hacx users get the tick next to their name in the feed', async ({ page }) => {
  await mockProfile(page, full);
  await page.goto('/');
  const author = page.locator('article.story .author', { hasText: 'fixture' }).first();
  await expect(author.locator('.hacx-tick')).toBeVisible({ timeout: 15000 });
});

test('the editor uploads a photo and banner as WebP and the profile shows them', async ({ page }) => {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
  await mockProfile(page, { ...full, avatar_v: 0, banner_v: 0 });
  const uploads: { kind: string; type: string; size: number }[] = [];
  await page.route(url => url.pathname === '/api/profile/media', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      uploads.push({ kind: new URL(req.url()).searchParams.get('kind')!, type: req.headers()['content-type'], size: req.postDataBuffer()!.length });
      return route.fulfill({ json: { v: 111 } });
    }
    return route.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.from('RIFF\0\0\0\0WEBPVP8 ') });
  });
  await page.goto('/?user=fixture');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit profile' });
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 300;
    const g = c.getContext('2d')!; g.fillStyle = '#336'; g.fillRect(0, 0, 900, 300);
    const b = await new Promise<Blob>(r => c.toBlob(b => r(b!), 'image/png'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const file = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png) };
  await dialog.getByLabel('Profile photo').setInputFiles(file);
  await dialog.getByLabel('Banner image').setInputFiles(file);
  await expect(dialog.getByAltText('Photo preview')).toBeVisible();
  await expect(dialog.getByAltText('Banner preview')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(uploads.map(u => u.kind).sort()).toEqual(['avatar', 'banner']);
  for (const u of uploads) { expect(u.type).toBe('image/webp'); expect(u.size).toBeLessThanOrEqual(150 * 1024); }
  await expect(page.locator('.avatar-photo').first()).toHaveAttribute('src', /kind=avatar&v=111/);
  await expect(page.locator('.x-profile-banner-img')).toHaveAttribute('src', /kind=banner&v=111/);
});

async function mockAbout(page: Page, state: { saved?: string; fail?: boolean }, current = 'Hello from HN') {
  await page.route(url => url.pathname === '/api/profile/about', async route => {
    const req = route.request();
    if (req.method() === 'POST') {
      if (state.fail) return route.fulfill({ status: 502, json: { error: 'Hacker News did not accept the change. Your bio was not saved.' } });
      state.saved = req.postDataJSON().about;
      return route.fulfill({ json: { ok: true, about: state.saved } });
    }
    return route.fulfill({ json: { about: current } });
  });
}

test('the bio field is the HN about: prefilled from HN and written back on save', async ({ page }) => {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
  const hn: { saved?: string } = {}, profileSave: { body?: any } = {};
  await mockProfile(page, full, profileSave);
  await mockAbout(page, hn);
  await page.goto('/?user=fixture');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit profile' });
  const bio = dialog.getByLabel(/Bio/);
  await expect(bio).toHaveValue('Hello from HN');
  await bio.fill('Building tiny tools.\n\nhttps://ada.dev');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  expect(hn.saved).toBe('Building tiny tools.\n\nhttps://ada.dev');
  expect(profileSave.body.profile.bio).toBeUndefined();
  expect(profileSave.body.profile.tags).toBeUndefined();
  await expect(page.locator('.x-profile-bio')).toContainText('Building tiny tools.');
});

test('if Hacker News refuses the bio, an error shows and nothing is saved locally', async ({ page }) => {
  await page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
  const hn = { fail: true }, profileSave: { body?: any } = {};
  await mockProfile(page, full, profileSave);
  await mockAbout(page, hn);
  await page.goto('/?user=fixture');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit profile' });
  await expect(dialog.getByLabel(/Bio/)).toHaveValue('Hello from HN');
  await dialog.getByLabel(/Bio/).fill('changed');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('did not accept');
  expect(profileSave.body).toBeUndefined();
});

test('a hacx user\'s uploaded photo replaces the generated avatar in the feed', async ({ page }) => {
  await mockProfile(page, full, undefined, true);
  await page.route(url => url.pathname === '/api/profile/media', route => route.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.from('RIFF\0\0\0\0WEBPVP8 ') }));
  await page.goto('/');
  const photo = page.locator('article.story .avatar-photo').first();
  await expect(photo).toHaveAttribute('src', /kind=avatar&v=7/, { timeout: 15000 });
  await expect(photo).toHaveAttribute('loading', 'lazy');
  await expect(photo).toHaveAttribute('width', '40');
});
