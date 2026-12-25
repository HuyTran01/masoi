import { test, expect, type Browser, type Page } from '@playwright/test';

// Game Master table slips found by reading the code and by playing whole tables: each one reproduced here.
const tap = (page: Page, id: string) => page.getByTestId(id).click();
const quiet = { path: 'e2e/quiet-audio.js' };

test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

async function openPanel(page: Page) {
  await page.addInitScript(quiet);
  await page.goto('/');
  await tap(page, 'title-play-gm-btn');
  await tap(page, 'lobby-open-gm-panel-btn');
}
const codeOf = async (host: Page) => (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];

async function phoneAt(browser: Browser, code: string, name: string) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.addInitScript(quiet);
  await page.goto(`/?gm=${code}`);
  await page.getByTestId('gm-player-name-input').fill(name);
  await page.getByTestId('gm-player-join-btn').click();
  return page;
}

async function openSeats(host: Page) {
  if (!(await host.getByTestId('gm-menu').isVisible())) await tap(host, 'gm-menu-btn');
  if (!(await host.getByTestId('gm-seat-card-1').isVisible())) await tap(host, 'gm-player-list-toggle');
}
const closeMenu = (host: Page) => host.getByTestId('gm-menu').locator('header button').click();

/** Seats the table with exactly these roles (the app deals, the moderator types them). */
async function deal(host: Page, roles: string[]) {
  await tap(host, 'gm-menu-btn');
  const count = host.getByTestId('gm-custom-count-input');
  await host.waitForTimeout(600); // the room settles its table size after opening
  await count.fill(String(roles.length));
  await count.press('Enter');
  await openSeats(host);
  for (const [i, role] of roles.entries()) await host.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await closeMenu(host);
}

async function start(host: Page) {
  await tap(host, 'gm-start-match-btn');
  await tap(host, 'gm-enter-night-btn');
}

const move = (host: Page) => host.locator('[data-testid="gm-next-step-btn"], [data-testid="gm-resolve-night-btn"]');
const seat = (host: Page, n: number) => host.locator(`button[data-seat="${n}"]`);
const title = (host: Page) => host.getByRole('heading', { level: 1 }).innerText();

/** Moves on until the header names this role. */
async function callTo(host: Page, role: RegExp) {
  for (let i = 0; i < 8 && !role.test(await title(host)); i++) await move(host).click();
  await expect(host.getByRole('heading', { level: 1 })).toHaveText(role);
}

async function finishNight(host: Page) {
  for (let i = 0; i < 10; i++) {
    const last = (await move(host).getAttribute('data-testid')) === 'gm-resolve-night-btn';
    await move(host).click();
    if (last) return;
  }
}

async function toVote(host: Page) {
  await tap(host, 'gm-to-talk-btn');
  await tap(host, 'gm-to-vote-btn');
}

async function hang(host: Page, n: number) {
  await toVote(host);
  await seat(host, n).click();
  await tap(host, 'gm-execute-lynch-btn');
}

const stored = (host: Page) =>
  host.evaluate(() => {
    const code = JSON.parse(sessionStorage.getItem('werewolf_active_gm_host') || 'null').code;
    return JSON.parse(sessionStorage.getItem(`gm_host_game_${code}`)!);
  });

for (const reload of [false, true]) {
  test(`a "new match" the server never heard${reload ? ', then a reload,' : ''} still gives the phones their cards`, async ({ page: host, browser }) => {
    await openPanel(host);
    const phone = await phoneAt(browser, await codeOf(host), 'Huy');
    await expect(host.getByTestId('gm-phones-waiting')).toContainText('1/8');
    await deal(host, ['werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'villager', 'villager', 'villager']);
    await start(host);
    await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();

    await host.route('**/api/gm-rooms/*/sync', (route) => route.abort());
    await tap(host, 'gm-menu-btn');
    await tap(host, 'gm-reset-match-btn');
    await tap(host, 'gm-confirm-reset-btn');
    await expect(host.getByTestId('gm-sync-error')).toBeVisible();
    await host.unroute('**/api/gm-rooms/*/sync');
    if (reload) {
      await host.reload();
      // The reset reaches the server as soon as the host is back: the phone leaves the old card.
      await expect(phone.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
      await expect(host.getByTestId('gm-sync-error')).toHaveCount(0);
    }
    await start(host);
    await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();
    await expect(phone.getByTestId('gm-player-roles-btn')).toBeVisible();
  });
}

test('two bites after the Wolf Pup: taking the first back leaves the second one on the button', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['wolf_pup', 'werewolf', 'villager', 'villager', 'villager', 'villager', 'villager']);
  await start(host);
  await finishNight(host);
  await hang(host, 1);
  await callTo(host, /Ma Sói/);
  await seat(host, 3).click();
  await seat(host, 4).click();
  await seat(host, 3).click();
  await expect(seat(host, 4)).toHaveAttribute('aria-pressed', 'true');
  await expect(move(host)).toHaveText(/Mới cắn 1 người/);
});

test('removing a seat deals the smaller table again', async ({ page: host }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  const count = host.getByTestId('gm-custom-count-input');
  await host.waitForTimeout(600);
  await count.fill('7'); // seven seats deal two wolves; six deal one
  await count.press('Enter');
  await openSeats(host);
  await host.getByTestId('gm-seat-card-7').getByRole('button', { name: /^Xóa/ }).click();
  await expect(host.getByTestId('gm-seat-card-7')).toHaveCount(0);
  const roles = await host.locator('[data-testid^="gm-seat-card-"] select').evaluateAll((l) => l.map((e) => (e as HTMLSelectElement).value));
  expect(roles.filter((r) => r === 'werewolf' || r === 'wolf_pup')).toHaveLength(1);
  expect(roles).not.toContain('cupid');
  expect(roles).not.toContain('hunter');
});

test('the discussion clock stops when the night falls, and +15 on a running clock stays today', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['werewolf', 'seer', 'villager', 'villager', 'villager', 'villager', 'villager']);
  await start(host);
  await finishNight(host);
  await tap(host, 'gm-to-talk-btn');
  const usual = (await stored(host)).discussSec;
  await tap(host, 'gm-timer-btn');
  await host.getByRole('button', { name: '+15' }).click();
  expect((await stored(host)).discussSec).toBe(usual);
  await tap(host, 'gm-to-vote-btn');
  await tap(host, 'gm-skip-lynch-btn');
  await expect(move(host)).toBeVisible();
  expect((await stored(host)).timerRunning).toBe(false);
});

test('a Doppelganger who inherits from a hanging is told to the moderator', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['doppelganger', 'seer', 'werewolf', 'villager', 'villager', 'villager', 'villager']);
  await start(host);
  await callTo(host, /Nhân Bản/);
  await seat(host, 2).click();
  await finishNight(host);
  await hang(host, 2);
  await expect(host.getByTestId('gm-heir-note')).toContainText(/Nhân Bản.*Tiên Tri/);
  // Nothing of it is in what the moderator reads out.
  await expect(host.getByTestId('gm-lynch-cascade-banner')).toHaveCount(0);
});

test('a heal chosen before the Bodyguard changed their mind is dropped', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['werewolf', 'bodyguard', 'witch', 'villager', 'villager', 'villager', 'villager']);
  await start(host);
  await finishNight(host);
  await toVote(host);
  await tap(host, 'gm-skip-lynch-btn');
  await callTo(host, /Ma Sói/);
  await seat(host, 4).click();
  await callTo(host, /Phù Thủy/);
  await seat(host, 4).click();
  await expect(host.getByRole('status').filter({ hasText: 'Đã chọn cứu' })).toBeVisible();
  await tap(host, 'gm-back-step-btn');
  await tap(host, 'gm-back-step-btn');
  await seat(host, 4).click(); // now guarded
  await callTo(host, /Phù Thủy/);
  await expect(host.getByRole('status').filter({ hasText: 'Đã chọn cứu' })).toHaveCount(0);
  expect((await stored(host)).nightActions.witchHealTargetId).toBeNull();
});

test('a reload keeps the role pool the moderator chose, and the covered screen', async ({ page: host }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await host.waitForTimeout(600);
  await tap(host, 'gm-deck-toggle');
  const pool = host.getByTestId('role-pool-picker');
  const seer = pool.locator('button[aria-pressed]').filter({ hasText: 'Tiên Tri' });
  await seer.click();
  await expect(seer).toHaveAttribute('aria-pressed', 'false');
  await closeMenu(host);
  await host.reload();
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-deck-toggle');
  await expect(seer).toHaveAttribute('aria-pressed', 'false');
  await closeMenu(host);
  await start(host);
  await tap(host, 'gm-privacy-shield-btn');
  await host.reload();
  await expect(host.getByTestId('gm-cover')).toBeVisible();
});

test('a small table\'s first night never voices the Witch\'s offer to poison', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['werewolf', 'witch', 'seer', 'villager', 'villager', 'villager']);
  await start(host);
  await callTo(host, /Phù Thủy/);
  await tap(host, 'gm-play-callout-btn');
  await expect.poll(() => host.evaluate(() => (window as unknown as { __audio: { speech: { text: string }[] } }).__audio.speech.map((s) => s.text).join('|'))).toContain('Cứu người này không?');
  expect(await host.evaluate(() => JSON.stringify((window as unknown as { __audio: unknown }).__audio))).not.toMatch(/taste poison|nếm độc|thuốc độc|cauldron/i);
});

test('a moderator can clear a card a phone picked by mistake', async ({ page: host, browser }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-mode-physical-cards-btn');
  await closeMenu(host);
  await tap(host, 'gm-add-phones-btn');
  const phone = await phoneAt(browser, await codeOf(host), 'Huy');
  await phone.getByTestId('self-role-option-seer').click();
  await phone.getByTestId('gm-submit-self-role-btn').click();
  await openSeats(host);
  const select = host.getByTestId('gm-seat-card-1').locator('select');
  await expect(select).toHaveValue('seer');
  await select.selectOption('');
  await expect(phone.getByTestId('gm-self-role-input-panel')).toBeVisible();
  await expect(select).toHaveValue('');
});

test('a ninth phone on another network asks the moderator instead of stopping dead', async ({ page: host, browser }) => {
  await openPanel(host);
  const code = await codeOf(host);
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await page.addInitScript(quiet);
  // The network cap needs a second network, which a local run has not: answer the join as the server does.
  await page.route('**/api/gm-rooms/*/join', async (route) => {
    const { rooms } = await (await page.request.get('/api/gm-rooms')).json();
    await route.fulfill({ status: 400, json: { ok: false, code: 'NETWORK_SEATS', error: 'Mạng này đã giữ 8 ghế trong phòng.', ask: rooms[0] } });
  });
  await page.goto(`/?gm=${code}`);
  await page.getByTestId('gm-player-name-input').fill('Chín');
  await page.getByTestId('gm-player-join-btn').click();
  await expect(page.getByTestId('gm-ask-waiting')).toBeVisible();
});

test('a match the night ends still tells the moderator who to announce', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['werewolf', 'werewolf', 'villager', 'villager', 'villager']);
  await start(host);
  await seat(host, 3).click();
  await finishNight(host);
  const name = (await stored(host)).players[2].name;
  await expect(host.getByTestId('gm-victory-modal')).toContainText(`Đêm qua ${name} đã chết`);
});
