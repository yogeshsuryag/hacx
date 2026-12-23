import { test, expect, type Page } from '@playwright/test';

async function openApp(page: Page) {
  const account = page.waitForResponse(response => new URL(response.url()).pathname === '/api/account');
  await page.goto('/feed');
  await account;
}

test('toast stays through its exit after dismissal', async ({ page }) => {
  await openApp(page);
  // Saving a bookmark no longer toasts; removing one keeps its Undo toast.
  await page.getByRole('button', { name: 'Bookmark post' }).first().click();
  await expect(page.getByRole('button', { name: 'Remove bookmark' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Remove bookmark' }).first().click();
  const toast = page.locator('.toast');
  await expect(toast).toBeVisible();

  await toast.getByRole('button', { name: 'Dismiss message' }).click();
  await expect(toast).toHaveClass(/is-leaving/);
  await expect(toast).toHaveCount(0, { timeout: 500 });
});
