import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page) {
  const accountResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await accountResponse;
}

test('feedback dialog focuses Details immediately and keeps keyboard input out of the hidden honeypot', async ({ page }) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route('**/api/feedback', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, id: 'fb-polish-1', issueUrl: null, issueNumber: null, saved: true }),
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  const drawer = page.getByRole('dialog', { name: 'Account menu' });
  await drawer.getByRole('button', { name: 'Feedback' }).click();

  const dialog = page.getByRole('dialog', { name: 'Send feedback' });
  await expect(dialog).toBeVisible();
  const details = dialog.getByRole('textbox', { name: /Details/ });
  const honeypot = dialog.locator('input[tabindex="-1"]');
  await expect(details).toBeFocused();

  const report = 'Typing immediately after opening lands in Details.';
  await page.keyboard.type(report);
  await expect(details).toHaveValue(report);
  await expect(honeypot).toHaveValue('');

  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click();
  await expect(page.getByRole('status').getByText('Feedback sent — thank you')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ kind: 'bug', message: report, website: '' });
});
