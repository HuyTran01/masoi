import { test, expect } from '@playwright/test';

// The limit boxes of /admin in a real browser. ADMIN_PASSWORD comes from the Playwright config.
test('a limit box cleared and left keeps its number; the English panel refuses in English', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/admin');
  await page.getByTestId('admin-password').fill('wrong-password-1');
  await page.getByTestId('admin-lang-toggle').click();
  await page.getByTestId('admin-login-btn').click();
  await expect(page.getByRole('alert')).toContainText('Wrong password.');
  await page.getByTestId('admin-password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByTestId('admin-login-btn').click();
  const daily = page.getByTestId('admin-daily');
  await expect(daily).toHaveValue('600');
  await daily.fill('');
  await daily.blur();
  await expect(daily).toHaveValue('600');
  await page.getByTestId('admin-save-btn').click();
  await page.reload();
  await expect(daily).toHaveValue('600');
});
