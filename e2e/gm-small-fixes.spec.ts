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

// A wrong seat, then the reflex tap on the right one, is read as the role's choice (a bite, a poison). "Fix" takes it
// all back, and the table does not move under the finger.
for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
  test(`"Fix" after a wrong seat leaves nobody bitten or poisoned, ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openTable(page);
    await tap(page, 'gm-mode-physical-cards-btn');
    await page.waitForTimeout(1500); // the room settles its table size after opening
    const deck: Record<string, number> = { werewolf: 2, witch: 1, seer: 0, bodyguard: 0, hunter: 0, cupid: 0, elder: 0, cursed: 0, tanner: 0, doppelganger: 0, traitor: 0, wolf_pup: 0, villager: 5 };
    for (const step of ['dec', 'inc']) {
      for (const [role, want] of Object.entries(deck)) {
        const count = page.getByTestId(`gm-deck-count-${role}`);
        for (let n = Number(await count.innerText()); step === 'dec' ? n > want : n < want; n = Number(await count.innerText()))
          await tap(page, `gm-deck-${step}-${role}`);
      }
    }
    await page.getByTestId('gm-menu').locator('header button').click();
    await tap(page, 'gm-start-match-btn');
    await tap(page, 'gm-enter-night-btn');

    const seat = (n: number) => page.locator(`[data-seat="${n}"]`);
    const fix = page.getByTestId('gm-redo-find-btn');
    const next = page.getByTestId('gm-next-step-btn');
    // Where seat 1 sits in its scroller, so scrolling does not count as moving.
    const top = () => seat(1).evaluate((el) => Math.round(el.getBoundingClientRect().top + (el.closest('.overflow-y-auto')?.scrollTop ?? 0)));
    const shot = (name: string) => page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`) });

    // Two Wolves: seat 2 is a slip, seat 5 is the second Wolf, so the reflex tap on it bites it.
    const before = await top();
    await seat(1).click();
    await seat(2).click();
    expect(await top()).toBe(before);
    await expect(fix).toBeVisible();
    const hit = (await fix.boundingBox())!;
    expect(Math.min(hit.width, hit.height)).toBeGreaterThanOrEqual(43.5); // small to look at, not to tap
    await seat(5).click();
    await expect(page.locator('[data-mark="bite"]')).toHaveCount(1);
    await shot('wolf-slip');
    await fix.click();
    await expect(page.locator('[data-mark="bite"]')).toHaveCount(0);
    await expect(page.locator('[data-seat] [data-role]')).toHaveCount(0);
    expect(await top()).toBe(before);
    await seat(1).click();
    await seat(5).click();
    await expect(fix.locator('..')).toContainText('1. ');
    await next.click();

    // Witch: seat 3 is the slip, the reflex tap on seat 6 poisons the Witch-to-be.
    const atWitch = await top();
    await seat(3).click();
    expect(await top()).toBe(atWitch);
    await seat(6).click();
    await expect(page.locator('[data-mark="poison"]')).toHaveCount(1);
    expect(await top()).toBe(atWitch);
    await shot('witch-slip');
    await fix.click();
    await expect(page.locator('[data-mark="poison"]')).toHaveCount(0);
    await seat(6).click();
    await expect(seat(6).locator('[data-role="witch"]')).toHaveCount(1);
    await expect(seat(3).locator('[data-role]')).toHaveCount(0);
    await shot('witch-fixed');

    await page.getByTestId('gm-resolve-night-btn').click();
    await expect(page.getByTestId('gm-to-talk-btn')).toBeVisible();
    await expect(page.locator('[data-mark="fallen"]')).toHaveCount(0);
  });
}

test('the deck of a started real-card match is there again in the next room', async ({ page }) => {
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  await page.waitForTimeout(1500); // the room settles its table size after opening
  const witches = page.getByTestId('gm-deck-count-witch');
  const villagers = page.getByTestId('gm-deck-count-villager');
  await tap(page, 'gm-deck-dec-villager');
  await tap(page, 'gm-deck-inc-witch');
  const kept = [await witches.innerText(), await villagers.innerText()];
  await page.getByTestId('gm-menu').locator('header button').click();
  await tap(page, 'gm-start-match-btn');
  await expect(page.getByTestId('gm-enter-night-btn')).toBeVisible();

  await page.evaluate(() => sessionStorage.clear()); // another evening: a new room on the same device
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  await expect(witches).toHaveText(kept[0]);
  await expect(villagers).toHaveText(kept[1]);
});

test('twelve cards are all above the bar at game over on a sideways phone', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openTable(page);
  await tap(page, 'gm-mode-physical-cards-btn');
  await page.waitForTimeout(1500);
  for (let n = 8; n < 12; n++) await tap(page, 'gm-custom-count-inc');
  await page.getByTestId('gm-menu').locator('header button').click();
  await tap(page, 'gm-start-match-btn');
  await expect(page.getByTestId('gm-enter-night-btn')).toBeVisible();
  await page.waitForTimeout(500); // the match is stored
  // Jump to the end of the match: only the result screen is under test.
  await page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((k) => k.startsWith('gm_host_game_'))!;
    const game = JSON.parse(sessionStorage.getItem(key)!);
    const reason = 'Toàn bộ Ma Sói đã bị tiêu diệt! Bình minh thực sự đã trở lại với Phe Dân Làng!';
    // seat 1 was dealt the Doppelgänger and holds the Seer's role by now
    game.seats[0].roleId = 'doppelganger';
    game.players[0].roleId = 'seer';
    sessionStorage.setItem(key, JSON.stringify({ ...game, rolesView: null, gameResult: { isOver: true, winner: 'villagers', reason } }));
  });
  await page.reload();
  const home = page.getByTestId('title-play-gm-btn');
  if (await home.isVisible()) await home.click();
  const cards = page.getByTestId('role-reveal-roster').locator('li');
  await expect(cards).toHaveCount(12);
  await expect(cards.filter({ hasText: 'từng là Nhân Bản' })).toHaveCount(1);
  // Every name and role readable without scrolling on a sideways phone from 342px high.
  for (const [width, height] of [[844, 390], [750, 342], [667, 375], [932, 430]]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(
        () =>
          page.getByTestId('gm-victory-modal').evaluate((modal) => {
            const box = modal.closest('.overflow-y-auto')!;
            const floor = box.getBoundingClientRect().bottom;
            const cards = [...modal.querySelectorAll('[data-testid="role-reveal-roster"] li')];
            const whole = cards.filter((c) => c.getBoundingClientRect().bottom <= floor + 1).length;
            // Narrower cards must not cost a name its last letters.
            const cut = cards.flatMap((li) => [...li.querySelectorAll('span')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis').map((el) => el.textContent));
            return `${whole}/${cards.length} whole, scrolls ${box.scrollHeight - box.clientHeight > 4}, cut ${cut.join()}`;
          }),
        { message: `${width}x${height}` }
      )
      .toBe('12/12 whole, scrolls false, cut ');
    await page.screenshot({ path: test.info().outputPath(`victory-${width}x${height}.png`) });
  }
  // Too short for two rows, or a phone held upright: the arrow says there is more.
  for (const [width, height] of [[750, 280], [360, 560]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId('scroll-more'), `${width}x${height}`).toBeVisible();
  }
});
