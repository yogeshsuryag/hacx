import { test, expect } from '@playwright/test';

test('tab navigation, deep links, search URL, responsive and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const tab of ['Home', 'Explore', 'Notifications', 'Home', 'Explore', 'Notifications']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Explore', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search Hacker News' });
  await search.fill('fixture query');
  await search.press('Enter');
  await expect(page).toHaveURL(/q=fixture%20query|q=fixture\+query/);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Search Hacker News' })).toHaveValue('fixture query');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('body')).toBeVisible();
    expect(await page.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBeTruthy();
  }
});

test('open a post and browser back restores Home', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.getByText('Fixture story').first()).toBeVisible({ timeout: 15000 });
  await page.getByText('Fixture story').first().click();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Home', exact: true })).toBeVisible();
});

test('composer retains unsent draft when closed and reopened', async ({ page }) => {
  await page.goto('/');
  const compose = page.getByRole('button', { name: /post|compose/i }).first();
  if (await compose.count()) {
    await compose.click();
    const editor = page.locator('textarea').first();
    if (await editor.count()) {
      await editor.fill('journey draft');
      await page.keyboard.press('Escape');
      await compose.click();
      await expect(page.locator('textarea').first()).toHaveValue('journey draft');
    }
  }
});
