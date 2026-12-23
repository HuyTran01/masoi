import { test, expect, type Page } from '@playwright/test';

// Moderator with physical cards: a reload keeps the discussion clock, and hanging the Elder is said out loud (QA1 #11, #12).
const ROLES = ['elder', 'witch', 'werewolf', 'villager', 'villager']; // the default table of five
const tap = (page: Page, id: string) => page.getByTestId(id).click();

test('the clock survives a reload and the sealed village is announced and stays readable', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await tap(page, 'title-play-gm-btn');
  await tap(page, 'lobby-open-gm-panel-btn');
  await tap(page, 'gm-menu-btn'); // the settings drawer
  await tap(page, 'gm-mode-physical-cards-btn');
  await expect(page.getByTestId('gm-player-list-toggle')).toBeVisible();
  if (!(await page.getByTestId('gm-seat-card-1').isVisible())) await tap(page, 'gm-player-list-toggle');
  // The room syncs its table size after opening: settle it before and after choosing roles.
  const count = page.getByTestId('gm-custom-count-input');
  await page.waitForTimeout(1500);
  for (let i = 0; i < 20 && Number(await count.inputValue()) !== ROLES.length; i++) {
    await tap(page, Number(await count.inputValue()) > ROLES.length ? 'gm-custom-count-dec' : 'gm-custom-count-inc');
    await page.waitForTimeout(250);
  }
  for (const [i, role] of ROLES.entries()) await page.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await page.waitForTimeout(1500);
  await page.getByTestId('gm-menu').locator('header button').click(); // close the drawer
  await tap(page, 'gm-start-match-btn');
  await expect(page.getByTestId('gm-start-match-btn')).toHaveCount(0);

  await expect(async () => {
    const next = page.getByTestId('gm-next-step-btn');
    if (await next.isVisible()) await next.click();
    else await page.getByTestId('gm-resolve-night-btn').click({ timeout: 1000 });
    await expect(page.getByTestId('gm-to-talk-btn')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 40_000 });

  await tap(page, 'gm-to-talk-btn');
  const clock = async () => Number(await page.locator('input[type="number"]').last().inputValue());
  const full = await clock();
  await tap(page, 'gm-timer-btn');
  await expect.poll(clock).toBeLessThanOrEqual(full - 3);
  await tap(page, 'gm-timer-btn');
  const left = await clock();
  await page.reload();
  await expect(page.getByTestId('gm-timer-btn')).toBeVisible();
  expect(await clock()).toBe(left);

  await tap(page, 'gm-to-vote-btn');
  await page.locator('ul button[aria-pressed]').first().click(); // seat 1: the Elder
  await tap(page, 'gm-execute-lynch-btn');
  await expect(page.getByTestId('gm-lynch-cascade-banner')).toContainText('phe Dân mất hết quyền năng');
  await tap(page, 'gm-dismiss-lynch-banner-btn');
  await expect(page.getByTestId('gm-village-sealed')).toBeVisible();
});

test('a room lost to a reload gets a new code that the next reload keeps', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  // The server creates the room but the page reloads before the host secret arrives.
  await page.route('**/api/gm-rooms/*/sync', async (route) => { await route.fetch(); }, { times: 1 });
  const created = page.waitForRequest('**/api/gm-rooms/*/sync');
  await tap(page, 'title-play-gm-btn');
  await tap(page, 'lobby-open-gm-panel-btn');
  const lost = (await created).url().match(/GM-\d+/)![0];
  await page.waitForTimeout(500);

  const code = page.getByTestId('gm-host-room-code');
  await page.reload();
  await expect(code).not.toContainText(lost);
  const fresh = (await code.innerText()).match(/GM-\d+/)![0];
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('werewolf_active_gm_host'))).toContain(fresh);
  await page.reload();
  await expect(code).toContainText(fresh);
});
