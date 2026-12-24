import { test, expect } from '@playwright/test';

// The owner closes the game while somebody is out of their browser mid-match: the code tab must still let them ask.
test('closed game: the join-by-code tab keeps its button', async ({ page, request }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  const { token } = await (await request.post('/api/admin/login', { data: { password: process.env.ADMIN_PASSWORD } })).json();
  const close = async (closed: boolean) => expect((await request.post('/api/admin/game', { headers: { authorization: `Bearer ${token}` }, data: { closed } })).ok()).toBe(true);
  await close(true);
  try {
    await page.goto('/');
    await page.getByTestId('title-play-online-btn').click();
    await expect(page.getByTestId('lobby-quota-banner')).toBeVisible();
    await expect(page.getByTestId('lobby-quota-back-btn')).toBeVisible();
    await page.getByTestId('lobby-subtab-join').click();
    await page.getByTestId('lobby-join-code-input').fill('ONL-0000');
    await expect(page.getByTestId('lobby-join-submit-btn')).toBeEnabled();
  } finally {
    await close(false);
  }
});
