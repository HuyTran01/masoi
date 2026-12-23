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

test('a night that killed nobody gives no rule about reading names', async ({ page }) => {
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  if (!(await page.getByTestId('gm-seat-card-1').isVisible())) await tap(page, 'gm-player-list-toggle');
  const count = page.getByTestId('gm-custom-count-input');
  await page.waitForTimeout(1500); // the room settles its table size after opening
  await count.fill('5');
  await count.press('Enter');
  const roles = ['elder', 'witch', 'werewolf', 'villager', 'villager'];
  for (const [i, role] of roles.entries()) await page.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await page.getByTestId('gm-menu').locator('header button').click();
  await tap(page, 'gm-start-match-btn');
  await tap(page, 'gm-enter-night-btn');
  await expect(async () => {
    const next = page.getByTestId('gm-next-step-btn');
    if (await next.isVisible()) await next.click();
    else await page.getByTestId('gm-resolve-night-btn').click({ timeout: 1000 });
    await expect(page.getByTestId('gm-to-talk-btn')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 40_000 });
  await tap(page, 'gm-toggle-secret-log-btn');
  const details = page.getByTestId('gm-night-logic-explanation');
  await expect(details.locator('li').first()).toBeVisible();
  await expect(details).not.toContainText(/Khi đọc|Read names only/);
});

test('two phones claiming the one Seer card stop the start, and say so', async ({ page, browser }) => {
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  await page.getByTestId('gm-menu').locator('header button').click();
  await tap(page, 'gm-add-phones-btn');
  const code = (await page.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  for (const name of ['Huy', 'Lan']) {
    const phone = await (await browser.newContext()).newPage();
    await phone.addInitScript({ path: 'e2e/quiet-audio.js' });
    await phone.goto(`/?gm=${code}`);
    await phone.getByTestId('gm-player-name-input').fill(name);
    await phone.getByTestId('gm-player-join-btn').click();
    await phone.getByTestId('self-role-option-seer').click();
    await phone.getByTestId('gm-submit-self-role-btn').click();
  }
  const start = page.getByTestId('gm-start-match-btn');
  await expect(start).toHaveText(/2 người cùng nhận Tiên Tri|2 players claim Seer/);
  await expect(start).toBeDisabled();
});

test("Cupid's own call cannot be left before two are linked", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  if (!(await page.getByTestId('gm-seat-card-1').isVisible())) await tap(page, 'gm-player-list-toggle');
  const count = page.getByTestId('gm-custom-count-input');
  await page.waitForTimeout(1500); // the room settles its table size after opening
  await count.fill('5');
  await count.press('Enter');
  const roles = ['cupid', 'werewolf', 'villager', 'villager', 'villager'];
  for (const [i, role] of roles.entries()) await page.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await page.getByTestId('gm-menu').locator('header button').click();
  await tap(page, 'gm-start-match-btn');
  await tap(page, 'gm-enter-night-btn');
  const next = page.getByTestId('gm-next-step-btn');
  await expect(next).toHaveText(/Chạm 2 người|Tap 2 players/);
  await expect(next).toBeDisabled();
  await page.locator('[data-seat="3"]').click();
  await expect(next).toHaveText(/Chạm thêm 1 người|Tap 1 more player/);
  await expect(next).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('cupid.png') });
  await page.locator('[data-seat="4"]').click();
  await next.click();
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('Cupid');
});
