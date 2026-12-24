import { test, expect, type Browser, type Page } from '@playwright/test';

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
  await tap(page, 'gm-enter-night-btn');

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
  await tap(page, 'gm-next-step-btn'); // the Witch is Village: her call is empty now, and says why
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

// Of the default eight seats, `n` still have no phone.
const waitingFor = (host: Page, n: number) => expect(host.getByTestId('gm-phones-waiting')).toContainText(`${8 - n}/8`);

// A GM table (phone cards, the default) with one player phone on seat 1.
async function hostWithPhone(host: Page, browser: Browser) {
  await host.addInitScript({ path: 'e2e/quiet-audio.js' });
  await host.goto('/');
  await tap(host, 'title-play-gm-btn');
  await tap(host, 'lobby-open-gm-panel-btn');
  const code = (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.addInitScript({ path: 'e2e/quiet-audio.js' });
  await phone.goto(`/?gm=${code}`);
  const submit = phone.getByTestId('gm-player-join-btn');
  const join = async (name: string) => {
    await phone.getByTestId('gm-player-name-input').fill(name);
    await submit.click();
    await expect(phone.getByTestId('gm-card-face')).toBeVisible();
  };
  await join('Huy');
  await waitingFor(host, 7);
  return { code, phone, join, context };
}

async function openSeatList(host: Page) {
  await tap(host, 'gm-menu-btn');
  if (!(await host.getByTestId('gm-seat-card-1').isVisible())) await tap(host, 'gm-player-list-toggle');
}

const seatName = (host: Page, n: number) => host.getByTestId(`gm-seat-card-${n}`).locator('input');
const closeMenu = (host: Page) => host.getByTestId('gm-menu').locator('header button').click();

test('a phone taken off its seat is told, also when it was offline, and can join again', async ({ page: host, browser }) => {
  const { phone, join, context } = await hostWithPhone(host, browser);
  const free = async () => {
    await openSeatList(host);
    await host.getByTestId('gm-seat-card-1').getByRole('button', { name: /Gỡ máy|Free seat/ }).click();
    await closeMenu(host);
  };
  const told = phone.getByText(/gỡ máy này khỏi ghế 1|removed this phone from seat 1/);

  await free();
  await expect(told).toBeVisible();
  await expect(phone.getByTestId('gm-player-join-btn')).toBeVisible();
  // The code no longer seats a removed phone: it asks, and the moderator lets it back in.
  await phone.getByTestId('gm-player-name-input').fill('Huy');
  await phone.getByTestId('gm-player-join-btn').click();
  await expect(phone.getByTestId('gm-ask-waiting')).toBeVisible();
  await host.getByTestId('gm-request-accept').click();
  await expect(phone.getByTestId('gm-card-face')).toBeVisible();
  await waitingFor(host, 7);

  await context.setOffline(true);
  await phone.reload().catch(() => {}); // drops the live socket too
  await free();
  await waitingFor(host, 8);
  await context.setOffline(false);
  await phone.reload();
  await expect(told).toBeVisible();
  await expect(phone.getByTestId('gm-player-join-btn')).toBeVisible();
  await context.close();
});

test('Home keeps the game, and the Game Master button goes straight back to it', async ({ page: host, browser }) => {
  const { code, phone, context } = await hostWithPhone(host, browser);
  await tap(host, 'gm-start-match-btn');
  await expect(host.getByTestId('gm-start-match-btn')).toHaveCount(0);
  await tap(host, 'gm-enter-night-btn');
  await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();

  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-exit-to-title-btn');
  await expect(host.getByTestId('title-gm-held')).toBeVisible();
  await host.reload(); // still on Home, still marked
  await expect(host.getByTestId('title-gm-held')).toBeVisible();
  await tap(host, 'title-play-gm-btn');
  await expect(host.getByTestId('gm-host-standalone-shell')).toBeVisible();
  await expect(host.getByTestId('gm-start-match-btn')).toHaveCount(0);
  await expect.poll(() => host.evaluate(() => sessionStorage.getItem('werewolf_active_gm_host'))).toContain(code);
  await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();
  await context.close();
});

test('a reload while seating keeps the typed names and the joined phone', async ({ page: host, browser }) => {
  const { phone, context } = await hostWithPhone(host, browser);
  await openSeatList(host);
  await seatName(host, 2).fill('Mai Anh');
  await closeMenu(host);
  await host.waitForTimeout(500);
  await host.reload();
  await waitingFor(host, 7);
  await openSeatList(host);
  await expect(seatName(host, 1)).toHaveValue('Huy');
  await expect(seatName(host, 2)).toHaveValue('Mai Anh');
  await expect(phone.getByText(/Huy/).first()).toBeVisible();
  await context.close();
});

test('from the deal through Night 1: the deck to announce, roles on the seats by night, hidden by day', async ({ page: host, browser }) => {
  const { phone, context } = await hostWithPhone(host, browser);
  await expect(phone.getByTestId('gm-player-roles-btn')).toHaveCount(0); // nothing before the deal
  // A fixed deal: a dealt Cupid keeps "next" locked until two are linked, and this walk picks nobody.
  await openSeatList(host);
  for (const [i, role] of ['werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'villager', 'villager', 'villager'].entries())
    await host.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await host.getByTestId('gm-menu').locator('header button').click();
  await tap(host, 'gm-start-match-btn');
  await expect(host.getByTestId('gm-roles-screen')).toContainText(/Ván này có|This game has/);
  await expect(host.locator('[data-seat]')).toHaveCount(0); // no table, no names: it can be shown round
  await host.reload();
  await expect(host.getByTestId('gm-roles-screen')).toBeVisible();
  await tap(host, 'gm-enter-night-btn');

  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(8);
  await expect(async () => {
    expect(await host.locator('[data-seat][data-called]').count()).toBeGreaterThan(0);
    const next = host.getByTestId('gm-next-step-btn');
    if (await next.isVisible()) await next.click();
    else await host.getByTestId('gm-resolve-night-btn').click({ timeout: 1000 });
    await expect(host.getByTestId('gm-to-talk-btn')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 40_000 });

  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(0); // day: hidden
  await tap(host, 'gm-peek-roles-btn');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(8);
  await tap(host, 'gm-peek-roles-btn');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(0);
  await tap(host, 'gm-peek-roles-btn'); // peeked at dawn, then the village gathers round to talk
  await tap(host, 'gm-to-talk-btn');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(0);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-roles-btn');
  await expect(host.getByTestId('gm-roles-screen')).toBeVisible();
  await tap(host, 'gm-roles-close-btn');
  await expect(host.getByTestId('gm-to-vote-btn')).toBeVisible();

  await tap(phone, 'gm-player-roles-btn');
  await expect(phone.getByTestId('role-list-modal')).toContainText(/Ma Sói|Werewol/);
  await context.close();
});

// Real cards: the moderator counts nothing by hand and types no role; Night 1 finds the seats, the game ends.
test('a real-card game of eight runs from setup to the end without picking a role per seat', async ({ page: host, browser }) => {
  test.setTimeout(150_000);
  await host.addInitScript({ path: 'e2e/quiet-audio.js' });
  await host.goto('/');
  await tap(host, 'title-play-gm-btn');
  await tap(host, 'lobby-open-gm-panel-btn');
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-mode-physical-cards-btn');
  await expect(host.getByTestId('gm-deck-total')).toHaveText('8/8');
  // One card too few: the start button says so. Escape still closes the drawer from a stepper that locked itself.
  await tap(host, 'gm-deck-dec-werewolf');
  await expect(host.getByTestId('gm-deck-total')).toHaveText('7/8');
  await expect(host.getByTestId('gm-start-match-btn')).toHaveText(/Thiếu 1 lá|1 card short/);
  await expect(host.getByTestId('gm-start-match-btn')).toBeDisabled();
  await tap(host, 'gm-deck-suggest-btn');
  await closeMenu(host);
  // Real cards: no QR and no head count until somebody asks to add a phone.
  await expect(host.getByTestId('gm-room-qr')).toBeHidden();
  await expect(host.getByTestId('gm-setup-panel')).not.toContainText(/máy đã vào|phones joined/);
  await tap(host, 'gm-add-phones-btn');
  const code = (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await phone.addInitScript({ path: 'e2e/quiet-audio.js' });
  await phone.goto(`/?gm=${code}`);
  await phone.getByTestId('gm-player-name-input').fill('Huy');
  await phone.getByTestId('gm-player-join-btn').click();
  await expect(phone.getByTestId('gm-self-role-input-panel')).toBeVisible(); // offered, not needed
  await expect(host.locator('[data-seat="1"]')).toContainText('Huy');

  await tap(host, 'gm-start-match-btn');
  await tap(host, 'gm-enter-night-btn');
  const unknown = host.locator('button[data-seat]:not(:has([data-role])):enabled');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(0); // nobody is known yet

  const move = host.locator('[data-testid="gm-next-step-btn"], [data-testid="gm-resolve-night-btn"]');
  let found = 0;
  for (let step = 0; step < 14; step++) {
    // Point out who opened their eyes, however many cards this call has.
    while (/(Chạm|Tap) (thêm )?\d+ (more )?(ghế|seat)/.test(await move.innerText())) {
      await unknown.first().click();
      found += 1;
      if (found === 1) {
        // Take the seat back (the "Fix" button, or a second tap on a role with nothing to do); then a reload in the
        // middle keeps what was found.
        const fix = host.getByTestId('gm-redo-find-btn');
        const first = host.locator('[data-seat="1"] [data-role]');
        if (await first.count()) {
          if (await fix.isVisible()) await fix.click();
          if (await first.count()) await host.locator('[data-seat="1"]').click();
          await expect(first).toHaveCount(0);
          await host.locator('[data-seat="1"]').click();
          await host.reload();
          await expect(host.locator('[data-seat="1"] [data-role]')).toHaveCount(1);
          // The phone hears nothing while the night is finding seats out.
          await expect(phone.getByTestId('gm-reveal-my-card-btn')).toHaveCount(0);
        }
      }
    }
    // Cupid's call waits for the pair.
    if (/Cupid/.test(await host.getByRole('heading', { level: 1 }).innerText())) {
      const village = host.locator('button[data-seat]:enabled:not(:has([data-role="werewolf"], [data-role="wolf_pup"]))');
      await village.nth(0).click();
      await village.nth(1).click();
    }
    const last = (await move.getAttribute('data-testid')) === 'gm-resolve-night-btn';
    await move.click();
    if (last) break;
  }
  await expect(host.getByTestId('gm-to-talk-btn')).toBeVisible();
  // Undo goes back into Night 1 with exactly the seats that were found.
  await tap(host, 'gm-undo-btn');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(found);
  await tap(host, 'gm-resolve-night-btn');
  // Dawn: every seat has a role, the ones never called are villagers, and the phone gets its card.
  await tap(host, 'gm-peek-roles-btn');
  await expect(host.locator('[data-seat] [data-role]')).toHaveCount(8);
  await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();
  await tap(host, 'gm-peek-roles-btn');

  // Hang the wolves one day at a time until the village has won.
  const over = host.getByTestId('gm-victory-modal');
  for (let day = 0; day < 6 && !(await over.isVisible()); day++) {
    await tap(host, 'gm-peek-roles-btn');
    const wolf = await host.locator('[data-seat]:has([data-role="werewolf"], [data-role="wolf_pup"])').evaluateAll(
      (seats) => seats.map((s) => s.getAttribute('data-seat')),
    );
    await tap(host, 'gm-peek-roles-btn');
    await tap(host, 'gm-to-talk-btn');
    await tap(host, 'gm-to-vote-btn');
    let hanged = false;
    for (const n of wolf) {
      const seat = host.locator(`button[data-seat="${n}"]`);
      if (!(await seat.isEnabled())) continue;
      await seat.click();
      hanged = true;
      break;
    }
    expect(hanged).toBe(true);
    await tap(host, 'gm-execute-lynch-btn');
    const read = host.getByTestId('gm-dismiss-lynch-banner-btn');
    if (await read.isVisible()) await read.click();
    if (await over.isVisible()) break;
    for (let step = 0; step < 14 && !(await host.getByTestId('gm-to-talk-btn').isVisible()); step++) await move.click();
  }
  await expect(over).toBeVisible();
  await context.close();
});
