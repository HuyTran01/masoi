import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRealtimeAppServer } from '../src/server/realtimeServer.ts';
import { cardMarks } from './marks';

// A match that ends while the phone has a drawer open: the news and the result must still come up.
// The spec runs its own server, so it can put the match one tick from its end instead of playing for it.

const PORT = Number(process.env.E2E_PORT || 3000) + 57;
let server: Awaited<ReturnType<typeof createRealtimeAppServer>>;

test.beforeAll(async () => {
  process.env.npm_lifecycle_event = 'dev'; // serve the source, never a leftover dist/
  process.env.PORT = String(PORT); // Vite's socket port follows it
  const data = mkdtempSync(join(tmpdir(), 'masoi-e2e-'));
  server = await createRealtimeAppServer({
    port: PORT, host: '127.0.0.1', attachVite: true, quiet: true, disableRateLimits: true, tickIntervalMs: 200,
    accountsDbPath: join(data, 'accounts.json'), snapshotPath: join(data, 'rooms.json'),
  });
});
test.afterAll(async () => server.close());
// A page left open keeps drawing its 3D table and starves every later test in the same run.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 800 } };

/** One player hosting a bot table, on the first day: the player, the Wolf and one villager are alive. */
async function table(browser: Browser, device: typeof PHONE | typeof DESKTOP = PHONE) {
  const ctx = await browser.newContext({ ...device, baseURL: server.baseUrl });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await ctx.addInitScript(() => {
    localStorage.setItem('werewolf_graphics_quality', 'low');
    localStorage.setItem('werewolf_3d_tour_done', '1');
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByTestId('title-play-online-btn').click();
  const code = (await page.getByTestId('lobby-room-code').first().innerText()).trim();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await page.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(3);
  await page.getByTestId('lobby-start-online-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();

  const match = server.roomManager.getMatchState(code)!;
  const me = match.players.find((p) => !p.isBot)!;
  const [wolf, villager] = match.players.filter((p) => p.isBot);
  for (const p of match.players) {
    p.roleId = p === wolf ? 'werewolf' : 'villager';
    p.isAlive = p === wolf || p === villager || p === me;
  }
  match.mayorId = null;
  // The deck goes with the roles forced above: a dealt Doppelganger would hush the night gate for 12 s (p≈0.16).
  match.roleDeck = match.players.map((p) => p.roleId);
  /** Ends the running step at the next tick, with the bots kept out of the vote. */
  const due = () => Object.assign(match, { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() });
  /** Ends the vote: the verdict is out and the table is at the night gate, still day. */
  const verdict = async () => {
    due();
    await expect.poll(() => match.gate?.kind).toBe('night');
  };
  Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {} }); // a quiet first night
  due();
  await expect.poll(() => match.phase).toBe('day_discussion');
  await page.getByTestId('gm-announcement-continue-btn').click();
  match.gate!.hushUntil = Date.now(); // no need to sit out the hush here
  await expect.poll(() => match.gate).toBeFalsy(); // the talk has started
  // The dawn replaced the player objects: hand out the ones the match holds now.
  const now = (id: string) => match.players.find((p) => p.id === id)!;
  return { page, match, me: now(me.id), wolf: now(wolf.id), due, verdict };
}

/** Result on screen with nothing laid over it. */
const resultSeen = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="gameover-personal-result"]');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });

test('a dead winner who is a real player: seat, friend disc, cup and stele all read on a sideways card', async ({ browser }) => {
  const open = async () => {
    const ctx = await browser.newContext({ ...PHONE, baseURL: server.baseUrl });
    await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
    await ctx.addInitScript(() => {
      localStorage.setItem('werewolf_graphics_quality', 'low');
      localStorage.setItem('werewolf_3d_tour_done', '1');
    });
    const page = await ctx.newPage();
    await page.goto('/');
    return page;
  };
  const host = await open();
  const guest = await open();
  await host.getByTestId('title-play-online-btn').click();
  const code = (await host.getByTestId('lobby-room-code').first().innerText()).trim();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await guest.getByTestId('title-play-online-btn').click();
  await guest.getByTestId('lobby-subtab-join').click();
  await guest.getByTestId('lobby-join-code-input').fill(code);
  await guest.getByTestId('lobby-join-submit-btn').click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(2);
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(5);
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) {
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  }
  const match = server.roomManager.getMatchState(code)!;
  const [mine, theirs] = ['', ''].map((_, i) => match.players.filter((p) => !p.isBot)[i]);
  const hostId = server.roomManager.getRoom(code)!.hostId;
  const me = mine.id === hostId ? mine : theirs;
  const friend = me === mine ? theirs : mine;
  const [wolf, villager] = match.players.filter((p) => p.isBot);
  for (const p of match.players) {
    p.roleId = p === wolf || p === friend ? 'werewolf' : 'villager';
    p.isAlive = p === wolf || p === villager || p === me;
  }
  match.mayorId = null;
  match.roleDeck = match.players.map((p) => p.roleId);
  const due = () => Object.assign(match, { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() });
  Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {} }); // a quiet first night
  due();
  await expect.poll(() => match.phase).toBe('day_discussion');
  for (const page of [host, guest]) await page.getByTestId('gm-announcement-continue-btn').click();
  match.gate!.hushUntil = Date.now();
  await expect.poll(() => match.gate).toBeFalsy();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  const out = match.players.find((p) => p.id === villager.id)!;
  match.dayVotes = match.players.filter((p) => p.isAlive && p.id !== out.id).map((p) => ({ voterId: p.id, targetId: out.id }));
  due();
  await expect(host.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
  await expect(host.locator('[data-testid^="quick-friend-"]')).toHaveCount(1);
  for (const lang of ['vi', 'en']) {
    if (lang === 'en') {
      await host.setViewportSize(PHONE.viewport);
      await host.evaluate(() => localStorage.setItem('werewolf_lang', 'en'));
      await host.reload();
      await expect(host.getByTestId('game-over-modal')).toBeVisible({ timeout: 20_000 });
    }
    for (const [width, height] of [[640, 342], [667, 331], [844, 340], [932, 360], [667, 375], [844, 390], [932, 430]]) {
      await host.setViewportSize({ width, height });
      await expect.poll(async () => (await cardMarks(host)).bad, { message: `${lang} ${width}x${height}` }).toEqual([]);
      expect((await cardMarks(host)).allFour).toBe(1);
    }
  }
});

test('bitten on the last night while reading the chat', async ({ browser }) => {
  const { page, match, me, wolf, due, verdict } = await table(browser);
  await page.getByTestId('hud-chat-btn').tap();
  await page.getByTestId('chat-message-input').fill('đang gõ dở');
  due(); // to the vote
  await expect.poll(() => match.phase).toBe('day_voting');
  await verdict(); // nobody voted
  due(); // the gate runs out: night
  await expect.poll(() => match.phase).toBe('night');
  Object.assign(match, { nightActions: { wolfTargetId: me.id }, wolfPackPicks: { [wolf.id]: { primary: me.id } }, phaseEndsAt: Date.now() });

  // Both are pressed where they are: a drawer on top of them would take the tap.
  await page.getByTestId('night-death-continue-btn').tap({ timeout: 10_000 });
  await page.getByTestId('gm-announcement-continue-btn').tap({ timeout: 10_000 });
  await expect.poll(() => resultSeen(page), { timeout: 20_000 }).toBe(true);

  // Nothing typed is lost.
  await page.getByTestId('gameover-open-chat-btn').tap();
  await expect(page.getByTestId('chat-message-input')).toHaveValue('đang gõ dở');
});

test('lynched at the end with the notebook open', async ({ browser }) => {
  const { page, match, me, due } = await table(browser);
  await page.getByTestId('hud-role-list-btn').tap(); // the head count: it opens the notebook
  await expect(page.getByTestId('agrou-notebook-drawer')).toBeVisible();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  match.dayVotes = match.players.filter((p) => p.isAlive && p !== me).map((p) => ({ voterId: p.id, targetId: me.id }));
  due();
  // Nothing is touched: the dusk news closes itself. The test browser's voice really reads it (silently), and a
  // talking narrator holds the sheet: 30 s at most, then 8 s more, then 4 s of farewell film (~42 s in all).
  await expect.poll(() => resultSeen(page), { timeout: 60_000 }).toBe(true);
});

test('Solo: the vote is confirmed, the chat opened, and the match ends under it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, baseURL: server.baseUrl });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await ctx.addInitScript(() => localStorage.setItem('werewolf_3d_tour_done', '1'));
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();

  // Two left in the saved match, on the vote: the player (Mayor, so no tie) and the Wolf.
  const KEY = 'werewolf_active_match_v1';
  await expect.poll(() => page.evaluate((k) => Boolean(sessionStorage.getItem(k)), KEY)).toBe(true);
  const wolfId = await page.evaluate((k) => {
    const snap = JSON.parse(sessionStorage.getItem(k)!);
    const me = snap.players.find((p: { isBot?: boolean }) => !p.isBot);
    const wolf = snap.players.find((p: { isBot?: boolean }) => p.isBot);
    // The deal is random: what it left behind (Cupid's pair above all) is wiped with the roles. A player paired with
    // the Wolf dies with it, that news is private, and private news never closes itself.
    for (const p of snap.players)
      Object.assign(p, { isAlive: p === me || p === wolf, roleId: p === wolf ? 'werewolf' : 'villager', loverId: undefined, elderLives: undefined });
    Object.assign(snap, {
      phase: 'day_voting', mayorId: me.id, votes: [],
      cupidLovers: null, doppelgangerTargetId: null, aiBrain: null, story: null,
      roleDeck: snap.players.map((p: { roleId: string }) => p.roleId),
    });
    // Written again as the page unloads, after the app's own last save.
    addEventListener('pagehide', () => sessionStorage.setItem(k, JSON.stringify(snap)));
    return wolf.id as string;
  }, KEY);
  await page.reload();
  await page.getByTestId('resume-match-btn').tap();
  await page.getByTestId(`dock-player-${wolfId}`).tap();
  const confirm = page.getByTestId('voting-console-confirm-btn');
  if (await confirm.isVisible()) await confirm.tap();
  await page.getByTestId('hud-chat-btn').tap({ timeout: 5000 });
  await expect(page.getByTestId('chat-drawer')).toBeVisible();
  await expect.poll(() => resultSeen(page), { timeout: 60_000 }).toBe(true); // as above
  // what is said now is filed under the end of the match, not under one more night
  await page.getByTestId('gameover-open-chat-btn').tap();
  await page.getByTestId('chat-message-input').fill('ván hay quá');
  await page.getByTestId('chat-send-btn').tap();
  await expect(page.getByTestId('chat-message-list')).toContainText('Tàn ván');
});

// The news goes over the chat, not over what the player keeps above the chat.
test('a role card held open stays above the dusk news', async ({ browser }) => {
  const { page, match, due, verdict } = await table(browser);
  await page.getByTestId('hud-my-role-btn').click();
  await expect(page.getByTestId('role-card-modal')).toBeVisible();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  await verdict();
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible();
  await page.getByTestId('role-card-enter-match-btn').click({ timeout: 3000 });
  await page.getByTestId('gm-announcement-continue-btn').click({ timeout: 3000 });
});

// News that nobody asked for must not take the keyboard: the next space would press its button, unread.
const focusInNews = (page: Page) =>
  page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="gm-announcement-overlay"], [data-testid="night-death-cinematic-overlay"]')));

for (const [name, device] of [['phone', PHONE], ['desktop', DESKTOP]] as const) {
  test(`typing on a ${name} when the verdict comes, then night locks the chat`, async ({ browser }) => {
    const { page, match, due, verdict } = await table(browser, device);
    await page.getByTestId('hud-chat-btn').click();
    await page.getByTestId('chat-message-input').fill('xin');
    due();
    await expect.poll(() => match.phase).toBe('day_voting');
    await expect(page.getByTestId('chat-message-input')).toBeFocused();
    await verdict(); // nobody is hanged: the news comes while the hands are on the keys, and it is still day
    await page.keyboard.type(' chao ca lang minh nghi la soi do ban oi nhe', { delay: 100 });
    await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible();
    expect(await focusInNews(page)).toBe(false);
    await expect(page.getByTestId('chat-message-input')).toHaveValue('xin chao ca lang minh nghi la soi do ban oi nhe');
    // The gate runs out: night takes the news away, and the box with it, while the hands are still on the keys.
    due();
    await page.keyboard.type(' them chut nua', { delay: 100 });
    await expect.poll(() => match.phase).toBe('night'); // tells a stuck server from a slow screen
    await expect(page.getByTestId('gm-announcement-overlay')).toBeHidden({ timeout: 5000 });
    await expect(page.getByTestId('chat-message-input')).toBeHidden();
  });

  test(`a Wolf typing to the pack on a ${name} when the kill film and the dawn come`, async ({ browser }) => {
    const { page, match, me, wolf, due, verdict } = await table(browser, device);
    const [, , prey, other] = match.players.filter((p) => p !== me && p !== wolf);
    me.roleId = 'werewolf';
    wolf.roleId = 'villager';
    prey.isAlive = other.isAlive = true;
    due();
    await expect.poll(() => match.phase).toBe('day_voting');
    await verdict();
    await page.getByTestId('gm-announcement-continue-btn').click(); // the only person: night starts
    await expect.poll(() => match.phase).toBe('night');
    match.phaseEndsAt = Date.now() + 60_000; // the pack takes its time
    await page.getByTestId('hud-chat-btn').click();
    const input = page.getByTestId('chat-message-input');
    await expect(input).toHaveAttribute('data-channel', 'wolf');
    await input.fill('can');
    Object.assign(match, { nightActions: { wolfTargetId: prey.id }, wolfPackPicks: { [me.id]: { primary: prey.id } }, stepConfirmedBy: {}, phaseEndsAt: Date.now() });
    await expect(page.getByTestId('night-death-cinematic-overlay')).toBeVisible();
    await page.waitForTimeout(400);
    await page.keyboard.type(' ai day');
    await expect(input).toHaveValue('can ai day');
    await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(400);
    await page.keyboard.type(' nhe');
    await expect(input).toHaveValue('can ai day nhe');
    await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible();
    // The keyboard can still walk into it.
    await page.keyboard.press('Tab');
    expect(await focusInNews(page)).toBe(true);
  });
}

// A sheet takes 180 ms to slide out. News that arrives in that time must not be closed by the old sheet's button,
// and that press must not count as "done reading" for the gate the new news holds.
test('a press on one news sheet never closes, nor answers for, the one that came while it was sliding out', async ({ browser }) => {
  const { page, match, due, verdict } = await table(browser);
  const sheet = page.getByTestId('gm-announcement-overlay');
  const go = page.getByTestId('gm-announcement-continue-btn');
  await expect(sheet).toBeHidden();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  await verdict();
  await expect(sheet).toHaveAttribute('data-kind', 'dusk');
  // Slow the slide so the server surely moves on during it.
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      return animate.call(this, frames, typeof options === 'object' && options.duration === 180 ? { ...options, duration: 3000 } : options);
    };
  });

  // "Go to sleep" is still sliding out when the night has come and gone and the morning news holds the talk gate.
  await go.click();
  due();
  await expect.poll(() => match.phase).toBe('night');
  Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {}, phaseEndsAt: Date.now() });
  await expect.poll(() => match.gate?.kind).toBe('talk');
  await page.waitForTimeout(4500);
  await expect(sheet).toHaveAttribute('data-kind', 'dawn', { timeout: 1000 });
  expect(match.gate?.ready).toEqual({});
});

// The sheet waits while somebody may still be on it. Neither of these two ends by itself, so both have a ceiling.
// Read by a dead player: no gate waits for them, so the sheet is on its own clock.
for (const what of ['a narrator stuck on "speaking"', 'a mouse pointer left resting on it'] as const) {
  test(`${what} does not hold the news sheet for ever`, async ({ browser }) => {
    const { page, match, me, wolf, due } = await table(browser, DESKTOP);
    const sheet = page.getByTestId('gm-announcement-overlay');
    await expect(sheet).toBeHidden();
    await page.mouse.move(1, 1);
    // Seen on phones: the flag stays true after the voice has ended.
    if (what.startsWith('a narrator')) await page.evaluate(() => Object.defineProperty(window.speechSynthesis, 'speaking', { get: () => true }));
    due();
    await expect.poll(() => match.phase).toBe('day_voting');
    me.isAlive = false;
    match.players.find((p) => p !== me && p !== wolf && !p.isAlive)!.isAlive = true; // no parity win yet
    due();
    await expect.poll(() => match.phase).toBe('night');
    Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {}, phaseEndsAt: Date.now() });
    await expect.poll(() => match.phase).toBe('day_discussion');
    // At once: with a short morning the narrator is done and the sheet would fold before the hush ends.
    await expect(sheet).toHaveAttribute('data-kind', 'dawn');
    if (what.startsWith('a mouse')) await page.getByTestId('gm-announcement-headline').hover();
    await expect.poll(() => match.gate, { timeout: 20_000 }).toBeFalsy(); // nobody to wait for: the hush ends it
    match.phaseEndsAt = Date.now() + 120_000; // the vote must not be what takes the sheet away
    await page.waitForTimeout(12_000);
    await expect(sheet).toBeVisible(); // held past the usual 8 s
    await expect(sheet).toBeHidden({ timeout: 35_000 });
  });
}

test('the news sheet that holds the gate does not fold by itself', async ({ browser }) => {
  const { page, match, due } = await table(browser);
  due(); // to the vote
  await expect.poll(() => match.phase).toBe('day_voting');
  due(); // nobody voted: the table waits for its one person before night
  await expect.poll(() => match.gate?.kind).toBe('night');
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible();
  await page.waitForTimeout(45_000); // past the sheet's own ceiling, short of the gate's deadline
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible();
  expect(match.gate?.kind).toBe('night');
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect.poll(() => match.phase).toBe('night');
});
