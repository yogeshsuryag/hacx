import { test, expect, type Page } from '@playwright/test';

const full = {
  is_hacx: true, display_name: 'Ada Builder', bio: 'Compilers and tiny tools.', building: 'A tiny editor for hn threads',
  tags: ['open_to_collab', 'hiring'], x: 'ada_b', github: 'ada-b', linkedin: 'ada-builder', website: 'https://ada.dev',
  email: 'ada@ada.dev', phone: '+919876543210',
};

async function mockProfile(page: Page, profile: unknown, saved?: { body?: unknown }) {
  await page.route(url => url.pathname === '/api/profile', async route => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'POST') {
      if (saved) saved.body = req.postDataJSON();
      return route.fulfill({ json: { profile: { is_hacx: true, ...(req.postDataJSON().profile) } } });
    }
    if (u.searchParams.has('users')) return route.fulfill({ json: { hacx: ['fixture'] } });
    return route.fulfill({ json: { profile } });
  });
}

test('profile shows name, handle line, chips, bio, badges and no mark for plain users', async ({ page }) => {
  await mockProfile(page, full);
  await page.goto('/?user=fixture');
  await expect(page.getByRole('heading', { name: 'Ada Builder', level: 2 })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.profile-handle')).toContainText('@fixture');
  await expect(page.locator('.profile-handle .hacx-tick')).toHaveAttribute('aria-label', 'hacx user');
  await expect(page.getByText('A tiny editor for hn threads')).toBeVisible();
  await expect(page.locator('.profile-chips .profile-chip')).toHaveText(['Open to collab', 'Hiring']);
  await expect(page.locator('.x-profile-bio')).toHaveText('Compilers and tiny tools.');
  const x = page.locator('.profile-badge', { hasText: '@ada_b' });
  await expect(x).toHaveAttribute('href', 'https://x.com/ada_b');
  await expect(x).toHaveAttribute('rel', /nofollow/);
  await expect(page.locator('.profile-badge', { hasText: 'ada.dev' }).first()).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain('mailto:');
});

test('a profile without customisation falls back to the HN name and about, with no badges', async ({ page }) => {
  await mockProfile(page, { is_hacx: false, display_name: '', bio: '', building: '', tags: [], x: '', github: '', linkedin: '', website: '', email: '', phone: '' });
  await page.goto('/?user=fixture');
  await expect(page.getByRole('heading', { name: 'fixture', level: 2 })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.profile-badges')).toHaveCount(0);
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
