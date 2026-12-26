import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRealtimeAppServer } from '../src/server/realtimeServer.ts';

// Where the player is x what happens to them. The spec runs its own server for a short lobby grace.

const PORT = Number(process.env.E2E_PORT || 3000) + 58;
let server: Awaited<ReturnType<typeof createRealtimeAppServer>>;

test.beforeAll(async () => {
  process.env.npm_lifecycle_event = 'dev'; // serve the source, never a leftover dist/
  process.env.PORT = String(PORT); // Vite's socket port follows it
  const data = mkdtempSync(join(tmpdir(), 'masoi-e2e-'));
  server = await createRealtimeAppServer({
    port: PORT, host: '127.0.0.1', attachVite: true, quiet: true, disableRateLimits: true, tickIntervalMs: 200,
    participantDisconnectGraceMs: 4000,
    accountsDbPath: join(data, 'accounts.json'), snapshotPath: join(data, 'rooms.json'),
  });
});
test.afterAll(async () => server.close());
// A page left open keeps drawing its 3D table and starves every later test in the same run.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

type Account = { token: string; account: { id: string; username: string; displayName: string } };

async function open(browser: Browser, account?: Account) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: server.baseUrl });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' });
  await ctx.addInitScript((a) => {
    localStorage.setItem('werewolf_graphics_quality', 'low');
    localStorage.setItem('werewolf_3d_tour_done', '1');
    // Cuts this page off the game server only (Vite's own socket stays, or it would reload the page).
    const Real = window.WebSocket;
    const links: WebSocket[] = [];
    Object.assign(window, { __cut: () => { (window as any).__dead = true; links.forEach((w) => w.close()); } });
    window.WebSocket = class extends Real {
      constructor(url: string | URL, protocols?: string | string[]) {
        const game = /\/ws(\?|$)/.test(String(url));
        super(game && (window as any).__dead ? 'ws://127.0.0.1:1/' : url, protocols);
        if (game) links.push(this);
      }
    };
    if (!a || sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('werewolf_auth_token', a.token);
    localStorage.setItem('werewolf_user', JSON.stringify({ id: a.account.id, name: a.account.displayName, avatar: '🐺', provider: 'email', handle: a.account.username, region: 'VN', elo: 1620, matchesPlayed: 0, wins: 0 }));
  }, account ?? null);
  const page = await ctx.newPage();
  await page.goto('/');
  return page;
}

const post = async (url: string, body: unknown, token?: string) =>
  (await fetch(server.baseUrl + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();

const register = (name: string, n: string): Promise<Account> => post('/api/accounts/register', { username: n + Date.now() % 1e8, password: 'Matkhau!2026x', displayName: name });

async function friendPair(browser: Browser) {
  const make = register;
  const [a, b] = [await make('Chu Phong', 'chu'), await make('Ban Khach', 'khach')];
  const ask = await post('/api/social/friends/request', { sender: { userId: a.account.id }, targetUserId: b.account.id }, a.token);
  await post('/api/social/friends/respond', { userId: b.account.id, requestId: ask.request.id, decision: 'accept' }, b.token);
  return { host: await open(browser, a), guest: await open(browser, b) };
}

const roomCode = async (page: Page) => (await page.getByTestId('lobby-room-code').first().innerText()).trim();

async function hostRoom(page: Page) {
  await page.getByTestId('title-play-online-btn').click();
  const code = await roomCode(page);
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  // Seat 1 is drawn before the server answers, so this is no proof the page has heard of its room.
  await expect(page.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  return code;
}

async function joinByCode(page: Page, code: string) {
  await page.getByTestId('title-play-online-btn').click();
  await expect(page.getByTestId('lobby-room-code').first()).toBeVisible();
  await page.getByTestId('lobby-leave-room-btn').first().click();
  await page.getByTestId('lobby-join-code-input').fill(code);
  await page.getByTestId('lobby-join-submit-btn').click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(2);
}

const invite = (host: Page) => host.getByRole('button', { name: /Ban Khach/ }).first().click();

test('an invite to the room just left seats the guest again', async ({ browser }) => {
  test.setTimeout(120_000);
  const { host, guest } = await friendPair(browser);
  const code = await hostRoom(host);
  await invite(host);
  await guest.getByTestId('accept-room-invite-btn').click();
  await guest.getByTestId('lobby-leave-room-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);

  await host.waitForTimeout(31_000); // the host's "invited" mark lasts 30 s
  await invite(host);
  await guest.getByTestId('accept-room-invite-btn').click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(2);
});

test('an invite taken with the friends sheet up leaves the joined room in view', async ({ browser }) => {
  const { host, guest } = await friendPair(browser);
  const code = await hostRoom(host);
  await guest.getByTestId('title-menu-btn').click();
  await guest.getByTestId('title-friends-btn').click();
  await invite(host);
  await guest.getByTestId('accept-room-invite-btn').click();
  // A real tap: a sheet left on top of the lobby would take it.
  await guest.getByTestId('lobby-leave-room-btn').first().click({ timeout: 10_000 });
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
});

test('a reload long ago does not turn a mistyped code into "could not rejoin"', async ({ browser }) => {
  const page = await open(browser);
  const code = await hostRoom(page);
  await page.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(3);
  await page.getByTestId('lobby-start-online-btn').click();
  await expect(page.getByTestId('role-card')).toBeVisible();
  await page.reload();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await page.keyboard.press('KeyP');
  await page.getByTestId('pause-leave-btn').click();
  await page.getByRole('dialog').getByRole('button', { name: /Rời|Thoát/ }).last().click();

  await page.getByTestId('title-play-online-btn').click();
  await page.getByTestId('lobby-leave-room-btn').first().click();
  await page.getByTestId('lobby-join-code-input').fill('ONL-0000');
  await page.getByTestId('lobby-join-submit-btn').click();
  await expect(page.getByText('ONL-0000').first()).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('lobby-join-code-input')).toBeVisible();
  await expect(page.getByTestId('room-status-notice')).toHaveCount(0);
});

test('a seat another tab took is not reported when this tab goes on to play the machine', async ({ browser }) => {
  // Two contexts, one account: a page behind another in one context stops drawing and cannot be pressed.
  const account = await register('Hai Tab', 'haitab');
  const one = await open(browser, account);
  const code = await hostRoom(one);
  await one.keyboard.press('Escape');
  const two = await open(browser, account);
  await two.getByTestId('title-play-online-btn').click();
  await expect(two.getByTestId('lobby-room-code').first()).toBeVisible();
  await two.getByTestId('lobby-leave-room-btn').first().click();
  await two.getByTestId('lobby-join-code-input').fill(code);
  await two.getByTestId('lobby-join-submit-btn').click();
  await expect(one.getByTestId('room-superseded-notice')).toBeVisible();
  await one.getByTestId('title-quick-play-ai-btn').click();
  await expect(one.getByTestId('role-card')).toBeVisible();
  await expect(one.getByTestId('room-superseded-notice')).toHaveCount(0);
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
});

// The server's room news to this page stays on the wire: the lobby is folded before it ever heard about its chair.
async function deaf(page: Page) {
  const held: Array<() => void> = [];
  let holding = true;
  await page.routeWebSocket(/\/ws\?room=/, (ws) => {
    const up = ws.connectToServer();
    up.onMessage((m) => (holding && String(m).includes('"room:state"') ? held.push(() => ws.send(m)) : ws.send(m)));
  });
  await page.reload();
  return () => { holding = false; held.splice(0).forEach((send) => send()); };
}

async function hostAndFoldUnheard(page: Page) {
  await page.getByTestId('title-play-online-btn').click();
  const code = await roomCode(page);
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  return code;
}

test('a lobby folded before the server answered still learns of its chair', async ({ browser }) => {
  const page = await open(browser);
  const answer = await deaf(page);
  await hostAndFoldUnheard(page);
  answer();
  await expect(page.getByTestId('title-room-seat')).toBeVisible();
});

test('a chair this page never heard about is still given up to play the machine', async ({ browser }) => {
  const page = await open(browser);
  await deaf(page);
  const code = await hostAndFoldUnheard(page);
  await page.getByTestId('title-quick-play-ai-btn').click();
  await expect(page.getByTestId('role-card')).toBeVisible();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length ?? 0).toBe(0);
});

test('another tab taking a chair this tab never heard about leaves no notice over the machine match', async ({ browser }) => {
  const account = await register('Chưa Nghe', 'chuanghe');
  const one = await open(browser, account);
  await deaf(one); // never answered
  const code = await hostAndFoldUnheard(one);
  const two = await open(browser, account);
  await two.getByTestId('title-play-online-btn').click();
  await expect(two.getByTestId('lobby-room-code').first()).toBeVisible();
  await two.getByTestId('lobby-leave-room-btn').first().click();
  await two.getByTestId('lobby-join-code-input').fill(code);
  await two.getByTestId('lobby-join-submit-btn').click();
  await expect(one.getByTestId('room-superseded-notice')).toBeVisible();
  await one.getByTestId('title-quick-play-ai-btn').click();
  await expect(one.getByTestId('role-card')).toBeVisible();
  await expect(one.getByTestId('room-superseded-notice')).toHaveCount(0);
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
});

test('a chair taken back from another tab is given up like any other', async ({ browser }) => {
  const account = await register('Lấy Lại', 'laylai');
  const one = await open(browser, account);
  const code = await hostRoom(one);
  await one.keyboard.press('Escape');
  const two = await open(browser, account);
  await two.getByTestId('title-play-online-btn').click();
  await expect(two.getByTestId('lobby-room-code').first()).toBeVisible();
  await two.getByTestId('lobby-leave-room-btn').first().click();
  await two.getByTestId('lobby-join-code-input').fill(code);
  await two.getByTestId('lobby-join-submit-btn').click();
  await expect(one.getByTestId('room-superseded-notice')).toBeVisible();
  // Back into the room from Home, not through the notice's own button.
  await one.getByTestId('title-play-online-btn').click();
  await expect(two.getByTestId('room-superseded-notice')).toBeVisible();
  await expect(one.getByTestId('room-superseded-notice')).toHaveCount(0);
  await one.keyboard.press('Escape');
  await one.getByTestId('title-quick-play-ai-btn').click();
  await expect(one.getByTestId('role-card')).toBeVisible();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length ?? 0).toBe(0);
});

test('a phone that slept through the lobby grace on the result screen is sent home with the reason', async ({ browser }) => {
  test.setTimeout(120_000);
  const host = await open(browser);
  const guest = await open(browser);
  const code = await hostRoom(host);
  await joinByCode(guest, code);
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(3);
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) {
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  }

  // No Wolf left: the night's one tick ends the match.
  const match = server.roomManager.getMatchState(code)!;
  for (const p of match.players) if (p.roleId.includes('wolf')) p.isAlive = false;
  await expect.poll(() => {
    if (match.phase !== 'game_over') Object.assign(match, { nightSchedule: [], phaseEndsAt: Date.now() });
    return match.phase;
  }).toBe('game_over');
  // The last night's news first, when there is one.
  await expect(async () => {
    // The night may have taken the guest: the "you are dead" sheet has its own button.
    for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) await guest.getByTestId(id).click({ timeout: 500 }).catch(() => {});
    await expect(guest.getByTestId('game-over-modal')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });

  // Offline too: with only the socket cut the page polls over HTTP and keeps its chair.
  await guest.context().setOffline(true);
  await guest.evaluate(() => (window as any).__cut());
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.filter((p) => !p.isBot).length, { timeout: 20_000 }).toBe(1);
  await guest.context().setOffline(false);
  await guest.evaluate(() => { (window as any).__dead = false; window.dispatchEvent(new Event('online')); });
  await expect(guest.getByTestId('room-status-notice')).toContainText(code, { timeout: 30_000 });
  await expect(guest.getByTestId('game-over-modal')).toHaveCount(0);
  await expect(guest.getByTestId('title-play-online-btn')).toBeVisible();
});

test('a match and the rematch after it each ring the first night bell once', async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await open(browser);
  const guest = await open(browser);
  const code = await hostRoom(host);
  await joinByCode(guest, code);
  await guest.evaluate(async () => {
    const path = '/src/utils/sound.ts'; // the app's own instance, served by the dev server
    const { sound } = await import(/* @vite-ignore */ path);
    const w = window as unknown as { __bells: number };
    w.__bells = 0;
    const ring = sound.playNightBell.bind(sound);
    sound.playNightBell = () => { w.__bells++; ring(); };
  });
  const bells = () => guest.evaluate(() => (window as unknown as { __bells: number }).__bells);
  const enter = async (page: Page) => {
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  };
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(3);
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) await enter(page);
  await guest.waitForTimeout(3000);
  expect(await bells(), 'first match').toBe(1);

  const match = server.roomManager.getMatchState(code)!;
  for (const p of match.players) if (p.roleId.includes('wolf')) p.isAlive = false;
  await expect.poll(() => {
    if (match.phase !== 'game_over') Object.assign(match, { nightSchedule: [], phaseEndsAt: Date.now() });
    return match.phase;
  }).toBe('game_over');
  // The guest stays on the result screen while the host starts the next match.
  await expect(async () => {
    for (const page of [host, guest]) for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) await page.getByTestId(id).click({ timeout: 500 }).catch(() => {});
    await expect(host.getByTestId('game-over-modal')).toBeVisible({ timeout: 500 });
    await expect(guest.getByTestId('game-over-modal')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
  await guest.evaluate(() => ((window as unknown as { __bells: number }).__bells = 0));
  // A phone that missed "match started" (a dropped link) learns of the rematch from the next state instead. (A phone
  // that hears it starts the match afresh, and never rang twice.)
  await guest.evaluate(async () => {
    const path = '/src/utils/realtimeClient.ts';
    const client = (await import(/* @vite-ignore */ path)).realtimeClient;
    const emit = client.emit.bind(client);
    client.emit = (e: { type: string }) => emit(e.type === 'room:match_started' ? { ...e, type: 'room:state' } : e);
  });
  await host.getByTestId('gameover-online-rematch-btn').click();
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) await enter(page); // the night waits at its gate for both cards
  await guest.waitForTimeout(3000);
  expect(await bells(), 'rematch').toBe(1);
});
