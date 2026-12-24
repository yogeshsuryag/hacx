import { test, expect, type Page } from '@playwright/test';
import type { NotePair } from '../../lib/note-exchanges';

const endpoint = '/api/social/notes';
const signedIn = (page: Page) => page.context().addCookies([{ name: 'hacx_e2e_session', value: 'fixture', url: 'http://127.0.0.1' }]);
const pair: NotePair = {
  id: '00000000-0000-4000-8000-000000000042', story: 1987, title: 'Long read fixture essay',
  version: 1, updated: 1, mine: 'My thought', peer: 'other-reader', theirs: 'An independent answer',
  replies: [], lastBy: null,
};

test('notes reject guests, account changes and cross-origin writes before matching', async ({ request, page, baseURL }) => {
  const guest = await request.get(endpoint + '?owner=fixture');
  expect(guest.status()).toBe(401);
  expect(guest.headers()['cache-control']).toContain('no-store');
  await signedIn(page);
  expect((await page.request.get(endpoint + '?owner=not-fixture')).status()).toBe(401);
  const post = (origin: string, owner: string) => page.request.post(endpoint, {
    headers: { origin }, data: { owner, action: 'join', story: 1987, text: '' },
  });
  expect((await post('https://other.example', 'fixture')).status()).toBe(403);
  expect((await post(new URL(baseURL!).origin, 'someone-else')).status()).toBe(401);
  expect((await post(new URL(baseURL!).origin, 'fixture')).status()).toBe(400);
});

test('the end of a long read offers an opt-in exchange without exposing guest data', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/social/notes*', async route => { requests++; await route.abort(); });
  await page.goto('/feed?view=reader&article=1987');
  const open = page.locator('.reader-end').getByRole('button', { name: 'Compare notes' });
  await expect(open).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Compare notes' });
  await expect(dialog.getByRole('button', { name: 'Sign in with Hacker News' })).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(requests).toBe(0);
});

test('a failed note keeps its draft, retries privately and can be withdrawn', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await signedIn(page);
  const writes: string[] = [];
  await page.route('**/api/social/notes*', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { pair: null } });
    const body = route.request().postDataJSON();
    expect(body.owner).toBe('fixture');
    writes.push(body.action);
    if (writes.length === 1) return route.fulfill({ status: 503, json: { error: 'Try again' } });
    if (body.action === 'leave') return route.fulfill({ json: { pair: null } });
    await route.fulfill({ json: { pair: { ...pair, peer: null, theirs: null, version: 0, mine: body.text } } });
  });
  await page.goto('/feed?post=1987');
  const button = page.getByRole('button', { name: 'Compare notes' });
  await expect(button).toHaveCSS('font-size', '14px');
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Compare notes' });
  const input = dialog.getByRole('textbox');
  const submit = dialog.getByRole('button', { name: 'Exchange note' });
  await expect(submit).toBeDisabled();
  await input.fill('My thought');
  await submit.click();
  await expect(dialog.getByRole('alert')).toContainText('Try again');
  await expect(input).toHaveValue('My thought');
  await submit.click();
  await expect(dialog).toContainText('Waiting for another reader');
  await expect(dialog).toContainText('My thought');
  await expect(dialog).not.toContainText('other-reader');
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  const withdraw = dialog.getByRole('button', { name: 'Withdraw note' });
  await withdraw.click();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await withdraw.click();
  await withdraw.click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual(['join', 'join', 'leave']);
});

test('Notifications reopens both notes, supports a private turn and requires confirmation to block', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  let exchange: NotePair | null = pair;
  await page.route('**/api/social/notes*', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      expect(body.id).toBe(pair.id);
      expect(body.version).toBe(exchange?.version);
      if (body.action === 'block') exchange = null;
      else {
        expect(body.action).toBe('reply');
        exchange = { ...pair, replies: [{ by: 'fixture', text: body.text, at: 2 }], version: 2, lastBy: 'fixture' };
      }
    } else if (!new URL(request.url()).searchParams.has('story')) {
      return route.fulfill({ json: { notes: exchange ? [exchange] : [] } });
    }
    await route.fulfill({ json: { pair: exchange } });
  });
  await page.goto('/feed?view=notifications');
  const inbox = page.getByRole('region', { name: 'Compare notes' });
  await expect(inbox).toBeVisible();
  expect((await inbox.locator('h2').boundingBox())!.y).toBeGreaterThanOrEqual(44);
  await inbox.getByRole('button', { name: /Long read fixture essay/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare notes' });
  await expect(dialog).toContainText('My thought');
  await expect(dialog).toContainText('An independent answer');
  await dialog.getByRole('textbox').fill('What would you try next?');
  await dialog.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(dialog).toContainText('What would you try next?');
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Block reader' }).click();
  await expect(dialog).toContainText('You won’t be paired again');
  await dialog.getByRole('button', { name: 'Block reader' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(inbox).toHaveCount(0);
});
