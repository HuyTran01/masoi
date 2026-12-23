import { expect, test, type Page } from '@playwright/test';

// Small moderator-screen fixes found by QA.
const tap = (page: Page, id: string) => page.getByTestId(id).click();

async function openTable(page: Page) {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await tap(page, 'title-play-gm-btn');
  await tap(page, 'lobby-open-gm-panel-btn');
  await tap(page, 'gm-menu-btn'); // the settings drawer
}

test('Escape still closes Setup after the + button locks itself at twenty', async ({ page }) => {
  await openTable(page);
  const more = page.getByTestId('gm-custom-count-inc');
  await expect(async () => {
    if (await more.isEnabled()) await more.click();
    await expect(more).toBeDisabled({ timeout: 100 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gm-menu')).toHaveCount(0);
});
