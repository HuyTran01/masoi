import { test, expect, type Browser, type Page } from '@playwright/test';
import { GM_CALLS, clipUrl, wakeCall } from '../src/game/narration';

// Game Master table slips found by reading the code and by playing whole tables: each one reproduced here.
const tap = (page: Page, id: string) => page.getByTestId(id).click();
const quiet = { path: 'e2e/quiet-audio.js' };

// One network holds 20 moderator rooms and a running match is never cleared away: each case hands its room back.
test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) {
    await context.setOffline(false);
    for (const page of context.pages()) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.evaluate(async () => {
        const code = JSON.parse(sessionStorage.getItem('werewolf_active_gm_host') || 'null')?.code;
        const secret = code && sessionStorage.getItem(`gm_host_secret_${code}`);
        if (!secret) return;
        const headers = { 'Content-Type': 'application/json', 'x-gm-host-secret': secret };
        const { room } = await (await fetch(`/api/gm-rooms/${code}/host`, { headers })).json();
        await fetch(`/api/gm-rooms/${code}/sync`, { method: 'POST', headers, body: JSON.stringify({ hostId: room.hostId, status: 'setup', resetMatch: true }) });
      }).catch(() => {});
    }
    await context.close();
  }
});

async function openPanel(page: Page) {
  await page.addInitScript(quiet);
  await page.addInitScript({ path: 'e2e/clip-log.js' });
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

const OLD = ['werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'villager', 'villager', 'villager'];
const ROLE_VI: Record<string, string> = { werewolf: 'Ma Sói', wolf_pup: 'Sói Con', traitor: 'Kẻ Phản Bội', seer: 'Tiên Tri', bodyguard: 'Bảo Vệ', witch: 'Phù Thủy', hunter: 'Thợ Săn', cupid: 'Cupid', elder: 'Già Làng', cursed: 'Bán Sói', doppelganger: 'Nhân Bản', tanner: 'Kẻ Chán Đời', villager: 'Dân Làng' };

/** Match one dealt to a phone, then "new match" while the server cannot be reached. */
async function newMatchUnheard(host: Page, browser: Browser, lose: () => Promise<unknown>) {
  await openPanel(host);
  const phone = await phoneAt(browser, await codeOf(host), 'Huy');
  await expect(host.getByTestId('gm-phones-waiting')).toContainText('1/8');
  await deal(host, OLD);
  await start(host);
  await expect(phone.getByTestId('gm-reveal-my-card-btn')).toBeVisible();
  await lose();
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-reset-match-btn');
  await tap(host, 'gm-confirm-reset-btn');
  await expect(host.getByTestId('gm-sync-error')).toBeVisible();
  const dealt: string[] = (await stored(host)).seats.map((x: { roleId: string }) => x.roleId);
  return { phone, dealt };
}

async function expectCard(phone: Page, role: string) {
  await phone.getByTestId('gm-reveal-my-card-btn').click();
  await expect(phone.getByTestId('gm-revealed-role-name')).toContainText(ROLE_VI[role]);
}

test('back online after a lost "new match", the new deal is the one dealt', async ({ page: host, browser }) => {
  const { phone, dealt } = await newMatchUnheard(host, browser, () => host.context().setOffline(true));
  await host.context().setOffline(false);
  // The phone leaves the old card by itself, before anybody taps anything.
  await expect(phone.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
  await start(host);
  expect((await stored(host)).players.map((x: { roleId: string }) => x.roleId)).toEqual(dealt);
  await expectCard(phone, dealt[0]);
});

test('a match started before the lost "new match" arrives still reaches the phones', async ({ page: host, browser }) => {
  const { phone, dealt } = await newMatchUnheard(host, browser, () => host.context().setOffline(true));
  await start(host);
  await host.context().setOffline(false);
  await expect(phone.getByText('Thẻ bài của bạn đã được làm mới')).toBeVisible(); // by itself: nobody taps anything
  await expectCard(phone, dealt[0]);
  expect((await stored(host)).players.map((x: { roleId: string }) => x.roleId)).toEqual(dealt);
});

test('a lost "new match" then a reload: the phone leaves the old card', async ({ page: host, browser }) => {
  const { phone, dealt } = await newMatchUnheard(host, browser, () => host.route('**/api/gm-rooms/*/sync', (route) => route.abort()));
  await host.unroute('**/api/gm-rooms/*/sync');
  await host.reload();
  await expect(phone.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
  await expect(host.getByTestId('gm-sync-error')).toHaveCount(0);
  await start(host);
  await expectCard(phone, dealt[0]);
});

test('real cards: back online after a lost "new match", nobody keeps last match\'s role', async ({ page: host }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-mode-physical-cards-btn');
  await openSeats(host);
  for (const [i, role] of OLD.entries()) await host.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await closeMenu(host);
  await start(host);
  await host.context().setOffline(true);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-reset-match-btn');
  await tap(host, 'gm-confirm-reset-btn');
  await expect(host.getByTestId('gm-sync-error')).toBeVisible();
  await host.context().setOffline(false);
  await expect(host.getByTestId('gm-sync-error')).toHaveCount(0);
  await start(host);
  // Night 1 asks who opened their eyes, because no seat came back with a card.
  await expect(move(host)).toHaveText(/Chạm (thêm )?\d+ ghế/);
});

test('a seat removed while the lost "new match" is still unsent does not come back with its old card', async ({ page: host, browser }) => {
  await newMatchUnheard(host, browser, () => host.context().setOffline(true));
  await openSeats(host);
  await host.getByRole('button', { name: 'Xóa Huy' }).click();
  await closeMenu(host);
  await host.context().setOffline(false);
  await expect(host.getByTestId('gm-sync-error')).toHaveCount(0);
  await host.waitForTimeout(1500);
  const seats: { name: string }[] = (await stored(host)).seats;
  expect(seats.map((x) => x.name)).not.toContain('Huy');
  expect(seats).toHaveLength(7);
});

test('the Doppelganger\'s news comes back after the hanging is undone and made again', async ({ page: host }) => {
  await hangTheModel(host, ['doppelganger', 'seer', 'werewolf', 'villager', 'villager', 'villager', 'villager']);
  await tap(host, 'gm-heir-done');
  // Back from dawn into a night already told: the village has its eyes open, so the news stays away.
  await finishNight(host);
  await host.getByRole('button', { name: /^Hoàn tác/ }).click();
  await expect(move(host)).toBeVisible();
  await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
  await tap(host, 'gm-menu-btn');
  await host.getByRole('button', { name: /^Hoàn tác/ }).click(); // and back before the hanging
  await seat(host, 2).click();
  await tap(host, 'gm-execute-lynch-btn');
  await expect(host.getByTestId('gm-heir-note')).toBeVisible();
});

test('what the moderator typed during a lost sync is not overwritten when a phone joins', async ({ page: host, browser }) => {
  await openPanel(host);
  const code = await codeOf(host);
  await host.waitForTimeout(800);
  await host.route('**/api/gm-rooms/*/sync', (route) => route.abort());
  await openSeats(host);
  const card = host.getByTestId('gm-seat-card-2');
  await card.locator('input').fill('Mai Anh');
  await card.locator('select').selectOption('seer');
  await closeMenu(host);
  await expect(host.getByTestId('gm-sync-error')).toBeVisible();
  await host.unroute('**/api/gm-rooms/*/sync');
  await phoneAt(browser, code, 'Huy');
  await expect(host.locator('[data-seat="1"]')).toContainText('Huy');
  await openSeats(host);
  await expect(card.locator('input')).toHaveValue('Mai Anh');
  await expect(card.locator('select')).toHaveValue('seer');
});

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
  // Seven seats with two wolves in front, so the seat thrown away is never one of them.
  await deal(host, ['werewolf', 'werewolf', 'cupid', 'hunter', 'villager', 'villager', 'villager']);
  await openSeats(host);
  await host.getByTestId('gm-seat-card-7').getByRole('button', { name: /^Xóa/ }).click();
  await expect(host.getByTestId('gm-seat-card-7')).toHaveCount(0);
  const roles = await host.locator('[data-testid^="gm-seat-card-"] select').evaluateAll((l) => l.map((e) => (e as HTMLSelectElement).value));
  expect(roles.filter((r) => r === 'werewolf' || r === 'wolf_pup')).toHaveLength(1);
  expect(roles).not.toContain('cupid');
  expect(roles).not.toContain('hunter');
});

async function toTalk(host: Page) {
  await openPanel(host);
  await deal(host, ['werewolf', 'seer', 'villager', 'villager', 'villager', 'villager', 'villager']);
  await start(host);
  await finishNight(host);
  await tap(host, 'gm-to-talk-btn');
}

test('the discussion clock stops when the night falls', async ({ page: host }) => {
  await toTalk(host);
  await tap(host, 'gm-timer-btn');
  await tap(host, 'gm-to-vote-btn');
  await tap(host, 'gm-skip-lynch-btn');
  await expect(move(host)).toBeVisible();
  expect((await stored(host)).timerRunning).toBe(false);
});

test('+15 on a running clock stays today', async ({ page: host }) => {
  await toTalk(host);
  const usual = (await stored(host)).discussSec;
  await tap(host, 'gm-timer-btn');
  await host.getByRole('button', { name: '+15' }).click();
  expect((await stored(host)).discussSec).toBe(usual);
});

test('+15 on a paused clock stays today, also after the screen was covered', async ({ page: host }) => {
  await toTalk(host);
  const usual = (await stored(host)).discussSec;
  await tap(host, 'gm-timer-btn');
  await expect.poll(async () => (await stored(host)).timerSeconds).toBeLessThan(usual);
  await tap(host, 'gm-timer-btn');
  await tap(host, 'gm-privacy-shield-btn');
  await tap(host, 'gm-cover');
  await host.getByRole('button', { name: '+15' }).click();
  expect((await stored(host)).discussSec).toBe(usual);
});

/** Night 1: the Doppelganger copies seat 2, the Seer, who is then hanged. */
async function hangTheModel(host: Page, roles: string[], cupid?: [number, number]) {
  await openPanel(host);
  await deal(host, roles);
  await start(host);
  await callTo(host, /Nhân Bản/);
  await seat(host, 2).click();
  if (cupid) {
    await callTo(host, /Cupid/);
    for (const n of cupid) await seat(host, n).click();
  }
  await finishNight(host);
  await hang(host, 2);
}

test('a Doppelganger who inherits is told before anybody is called, and nobody else can read it', async ({ page: host }) => {
  await hangTheModel(host, ['doppelganger', 'seer', 'werewolf', 'villager', 'villager', 'villager', 'villager']);
  const name: string = (await stored(host)).players[0].name;
  await expect(host.getByTestId('gm-heir-note')).toContainText(new RegExp(`ghế 1.*${name}.*Tiên Tri`));
  await expect(host.locator('[data-called]')).toHaveCount(0);
  await expect(host.getByTestId('gm-play-callout-btn')).toHaveCount(0);
  await tap(host, 'gm-privacy-shield-btn');
  await expect(host.getByTestId('gm-cover')).toContainText('Cả làng nhắm mắt');
  await expect(host.getByTestId('gm-cover')).not.toContainText(name);
  expect(await title(host), 'the header over the cover').toBe('Đêm 2');
  await tap(host, 'gm-cover');
  await tap(host, 'gm-heir-done');
  // Every call of the night: no trace of it, on screen or out loud.
  for (let i = 0; i < 4; i++) {
    await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
    await tap(host, 'gm-play-callout-btn');
    if ((await move(host).getAttribute('data-testid')) === 'gm-resolve-night-btn') break;
    await move(host).click();
  }
  const said = await host.evaluate(() => JSON.stringify((window as unknown as { __audio: { speech: unknown } }).__audio.speech));
  expect(said).not.toContain(name);
  await host.reload();
  await expect(move(host)).toBeVisible();
  await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
});

test('a Doppelganger who inherited and died of grief is not to be told', async ({ page: host }) => {
  await hangTheModel(host, ['doppelganger', 'seer', 'cupid', 'werewolf', 'villager', 'villager', 'villager', 'villager'], [1, 2]);
  await tap(host, 'gm-dismiss-lynch-banner-btn');
  await expect(move(host)).toBeVisible();
  await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
});

test('real cards: a second tap on the healed seat takes the heal back, never poisons', async ({ page: host }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-mode-physical-cards-btn');
  for (const [id, want] of Object.entries({ werewolf: 1, wolf_pup: 0, traitor: 0, seer: 0, bodyguard: 0, witch: 1, hunter: 0, cupid: 0, elder: 1, cursed: 0, doppelganger: 0, tanner: 0, villager: 5 })) {
    const count = host.getByTestId(`gm-deck-count-${id}`);
    for (let i = 0; i < 12 && Number(await count.innerText()) !== want; i++)
      await tap(host, Number(await count.innerText()) > want ? `gm-deck-dec-${id}` : `gm-deck-inc-${id}`);
  }
  await closeMenu(host);
  await start(host);
  await callTo(host, /Già Làng/);
  await seat(host, 2).click();
  await callTo(host, /Ma Sói/);
  await seat(host, 1).click(); // the Wolf
  await seat(host, 4).click(); // bitten
  await callTo(host, /Phù Thủy/);
  await seat(host, 3).click(); // the Witch
  await seat(host, 4).click(); // healed
  await tap(host, 'gm-back-step-btn');
  await tap(host, 'gm-back-step-btn');
  await tap(host, 'gm-redo-find-btn');
  await seat(host, 4).click(); // the Elder was seat 4 all along: the bite no longer kills
  await callTo(host, /Phù Thủy/);
  await seat(host, 4).click();
  const acts = (await stored(host)).nightActions;
  expect(acts.witchPoisonTargetId).toBeNull();
  expect(acts.witchHealTargetId).toBeNull();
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

test('a reload keeps the role pool the moderator chose', async ({ page: host }) => {
  await openPanel(host);
  await tap(host, 'gm-menu-btn');
  await host.waitForTimeout(600);
  await tap(host, 'gm-deck-toggle');
  const seer = host.getByTestId('role-pool-picker').locator('button[aria-pressed]').filter({ hasText: 'Tiên Tri' });
  await seer.click();
  await expect(seer).toHaveAttribute('aria-pressed', 'false');
  await closeMenu(host);
  await host.reload();
  await tap(host, 'gm-menu-btn');
  await tap(host, 'gm-deck-toggle');
  await expect(seer).toHaveAttribute('aria-pressed', 'false');
});

test('a reload keeps the screen covered', async ({ page: host }) => {
  await openPanel(host);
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
  const read = () => host.evaluate(() => (window as unknown as { __clips: { src: string }[] }).__clips.map((c) => c.src));
  await expect.poll(read).toContain(clipUrl(GM_CALLS.witchNoPoison));
  expect(await read()).not.toContain(clipUrl(GM_CALLS.witch));
  expect(await host.evaluate(() => JSON.stringify((window as unknown as { __audio: unknown }).__audio))).not.toMatch(/giết ai|taste poison|nếm độc|thuốc độc|cauldron/i);
});

test('with no Vietnamese voice the Witch is still called out loud', async ({ page: host }) => {
  await host.addInitScript(quiet);
  await host.addInitScript(() => { window.speechSynthesis.getVoices = () => []; });
  await openPanel(host);
  await deal(host, ['werewolf', 'witch', 'seer', 'villager', 'villager', 'villager']);
  await start(host);
  await callTo(host, /Phù Thủy/);
  const loud = () => host.evaluate(() => (window as unknown as { __audio: { peak: () => number } }).__audio.peak());
  await expect.poll(loud, { intervals: [200] }).toBeLessThan(0.01);
  await tap(host, 'gm-play-callout-btn');
  await expect.poll(loud, { intervals: [50, 50, 100], timeout: 5000 }).toBeGreaterThan(0.01);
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

test('a seat with a phone removed while offline stays removed, and a phone that joined meanwhile stays in', async ({ page: host, browser }) => {
  await openPanel(host);
  const code = await codeOf(host);
  const gone = await phoneAt(browser, code, 'Huy');
  await expect(host.locator('[data-seat="1"]')).toContainText('Huy');
  const goneId: string = (await stored(host)).seats[0].id;

  await host.context().setOffline(true);
  await openSeats(host);
  await host.getByTestId('gm-seat-card-1').getByRole('button', { name: /^Xóa/ }).click();
  await expect(host.getByTestId('gm-seat-card-8')).toHaveCount(0);
  await expect(host.getByTestId('gm-sync-error')).toBeVisible();
  const late = await phoneAt(browser, code, 'Lan');
  await expect(late.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
  await host.context().setOffline(false);

  await expect(gone.getByText('Quản trò đã gỡ máy này khỏi ghế 1')).toBeVisible();
  await expect(host.getByTestId('gm-sync-error')).toHaveCount(0);
  const table = () =>
    host.evaluate(async (code) => {
      const res = await fetch(`/api/gm-rooms/${code}/host`, { headers: { 'x-gm-host-secret': sessionStorage.getItem(`gm_host_secret_${code}`)! } });
      return (await res.json()).room.seats.map((s: { id: string; name: string; roleId: string | null }) => [s.id, s.name, s.roleId]);
    }, code);
  const here = async () => (await stored(host)).seats.map((s: { id: string; name: string; roleId: string | null }) => [s.id, s.name, s.roleId]);
  await host.waitForTimeout(6000); // past a poll: nothing brings the seat back
  const seats = await here();
  expect(seats).toHaveLength(7);
  expect(seats.map((s: string[]) => s[0])).not.toContain(goneId);
  expect(seats.filter((s: string[]) => s[2])).toHaveLength(7); // as many cards as seats
  expect(seats.map((s: string[]) => s[1])).toContain('Lan');
  expect(await table()).toEqual(seats);
  await expect(late.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
});

const shots = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const back = page.viewportSize()!;
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}x${height}.png` });
  }
  await page.setViewportSize(back);
};
const nameSeat = async (host: Page, n: number, name: string) => {
  await openSeats(host);
  await host.getByTestId(`gm-seat-card-${n}`).locator('input').fill(name);
  await closeMenu(host);
};

test('a bitten Cursed is told at the end of that night, on a private screen, before the morning news', async ({ page: host }) => {
  const name = 'Nguyễn Thị Phương Thảo';
  await openPanel(host);
  await deal(host, ['cursed', 'werewolf', 'villager', 'villager', 'villager', 'villager', 'villager']);
  await nameSeat(host, 1, name);
  await start(host);
  await callTo(host, /Ma Sói/);
  await seat(host, 1).click();
  await finishNight(host);
  await expect(host.getByTestId('gm-heir-note')).toContainText(new RegExp(`ghế 1.*Bán Sói ${name}.*Ma Sói`));
  await expect(host.getByTestId('gm-to-talk-btn')).toHaveCount(0);
  expect(await title(host)).toBe('Đêm 1 · Báo riêng');
  await shots(host, 'gm-told');
  await tap(host, 'gm-privacy-shield-btn');
  await expect(host.getByTestId('gm-cover')).toContainText('cả làng vẫn nhắm mắt');
  await expect(host.getByTestId('gm-cover')).not.toContainText(name);
  await tap(host, 'gm-cover');
  await host.reload();
  await expect(host.getByTestId('gm-heir-note')).toBeVisible();
  await tap(host, 'gm-heir-done');
  const said = await host.evaluate(() => JSON.stringify((window as unknown as { __audio: { speech: unknown } }).__audio.speech));
  expect(said).not.toContain('Bán Sói');
  expect(await host.evaluate(() => (window as unknown as { __clips: { src: string }[] }).__clips.map((c) => c.src))).not.toContain(clipUrl(wakeCall('Bán Sói')));
  await tap(host, 'gm-to-talk-btn');
  await host.reload();
  await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
  // the next night opens on the first call, not on the news again
  await tap(host, 'gm-to-vote-btn');
  await tap(host, 'gm-skip-lynch-btn');
  await expect(move(host)).toBeVisible();
  await expect(host.getByTestId('gm-heir-note')).toHaveCount(0);
  // the live build told a night's change as the next night started: a table it saved right there still owes the word
  await host.evaluate(() => {
    const code = JSON.parse(sessionStorage.getItem('werewolf_active_gm_host')!).code;
    const table = JSON.parse(sessionStorage.getItem(`gm_host_game_${code}`)!);
    sessionStorage.setItem(`gm_host_game_${code}`, JSON.stringify({ ...table, heirTold: '' }));
  });
  await host.reload();
  await expect(host.getByTestId('gm-heir-note')).toContainText(name);
  await tap(host, 'gm-heir-done');
  await expect(move(host)).toBeVisible();
});

test('a couple that keeps a lost match going: a line in the private log then, and one on the result', async ({ page: host }) => {
  await openPanel(host);
  await deal(host, ['cursed', 'werewolf', 'villager', 'cupid', 'villager', 'villager', 'villager']);
  await nameSeat(host, 2, 'Nguyễn Thị Phương Thảo');
  await nameSeat(host, 3, 'Trần Hoàng Bảo Khánh');
  await start(host);
  await callTo(host, /Cupid/);
  for (const n of [2, 3]) await seat(host, n).click();
  await callTo(host, /Ma Sói/);
  await seat(host, 1).click();
  await finishNight(host);
  await tap(host, 'gm-heir-done');
  const bite = async (n: number) => {
    await callTo(host, /Ma Sói/);
    await seat(host, n).click();
    await finishNight(host);
  };
  await hang(host, 4);
  await bite(5);
  await hang(host, 6);
  await bite(7); // two Wolves and one Villager are left
  await tap(host, 'gm-toggle-secret-log-btn');
  await expect(host.getByText(/Sói đã chiếm nửa làng, nhưng Nguyễn Thị Phương Thảo/)).toBeVisible();
  await hang(host, 1);
  await expect(host.getByTestId('gameover-couple-held')).toContainText('Nguyễn Thị Phương Thảo và Trần Hoàng Bảo Khánh là Tình Nhân khác phe');
  await shots(host, 'gm-result');
});

/** Every Web Audio source started from now on. */
const countSounds = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    w.__started = 0;
    for (const C of [w.OscillatorNode, w.AudioBufferSourceNode]) {
      const start = C.prototype.start;
      C.prototype.start = function (...a: unknown[]) {
        w.__started++;
        return start.apply(this, a);
      };
    }
  });
const started = (page: Page) => page.evaluate(() => (window as any).__started as number);
const roomPhase = (host: Page) =>
  host.evaluate(async () => {
    const code = JSON.parse(sessionStorage.getItem('werewolf_active_gm_host')!).code;
    const res = await fetch(`/api/gm-rooms/${code}/host`, { headers: { 'x-gm-host-secret': sessionStorage.getItem(`gm_host_secret_${code}`)! } });
    return (await res.json()).room.phase as string;
  });

test('the gong and the phones wait for the quiet word to the bitten Cursed', async ({ page: host, browser }) => {
  await openPanel(host);
  const code = await codeOf(host);
  await deal(host, ['cursed', 'werewolf', 'villager', 'villager', 'villager', 'villager', 'villager']);
  const phone = await phoneAt(browser, code, 'Huy');
  await expect(host.locator('[data-seat="1"]')).toContainText('Huy');
  await start(host);
  await expect.poll(() => roomPhase(host)).toBe('night');
  await callTo(host, /Ma Sói/);
  await seat(host, 1).click();
  await countSounds(host);
  const sent: string[] = [];
  host.on('request', (r) => r.url().endsWith('/sync') && sent.push(r.postDataJSON().phase));
  await finishNight(host);
  await expect(host.getByTestId('gm-heir-note')).toBeVisible();
  await expect(host.getByText('Đừng đọc to: cả làng vẫn nhắm mắt.')).toBeVisible();
  await host.waitForTimeout(1500);
  expect(await started(host), 'no gong, no tap while eyes are shut').toBe(0);
  expect(sent, 'nothing sent to the phones').toEqual([]);
  expect(await roomPhase(host)).toBe('night');
  await host.reload();
  await expect(host.getByTestId('gm-heir-note')).toBeVisible();
  await host.waitForTimeout(1500);
  expect(sent).toEqual([]);
  await countSounds(host);
  // taken back and made again: still nothing until told
  await host.getByRole('button', { name: /^Hoàn tác/ }).click();
  await finishNight(host);
  await expect(host.getByTestId('gm-heir-note')).toBeVisible();
  expect(await roomPhase(host)).toBe('night');
  await tap(host, 'gm-heir-done');
  await expect.poll(() => started(host), { message: 'the gong' }).toBeGreaterThan(0);
  await expect.poll(() => roomPhase(host)).toBe('day');
  await phone.close();
});
