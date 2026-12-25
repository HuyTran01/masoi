import { test, expect, type Browser, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { VILLAGE_NAMES } from '../src/game/villageNames';

const OLD = 'mat-khau-123';
const NEW = 'secret-pw-123';
const CUT = 'Tài khoản này vừa đổi mật khẩu hoặc đăng xuất mọi thiết bị. Đăng nhập lại để chơi tiếp.';

async function register(request: APIRequestContext, name: string) {
  const username = `${name}${Date.now().toString(36)}`;
  const res = await request.post('/api/accounts/register', { data: { username, password: OLD, displayName: name.toUpperCase() } });
  const { token, account } = await res.json();
  return { token: token as string, id: account.id as string, username, name: account.displayName as string, avatar: account.avatar as string };
}
type Account = Awaited<ReturnType<typeof register>>;

/** One real four-human match over WebSocket, so there is ELO and history to keep. */
async function playMatch(base: string, players: Account[]) {
  const code = `PW${Date.now() % 1e6}`;
  const seats = await Promise.all(
    players.map(async (p) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws?room=${code}`);
      const seat = { p, ws, view: null as any, send: (m: object) => ws.send(JSON.stringify(m)) };
      ws.onmessage = (e) => {
        const view = JSON.parse(String(e.data)).view;
        if (view) seat.view = view;
      };
      await new Promise((open, fail) => ((ws.onopen = open), (ws.onerror = fail)));
      return seat;
    })
  );
  for (const s of seats) {
    s.send({ type: 'room:join', code, user: { id: s.p.id, name: s.p.name }, authToken: s.p.token, villageSize: 4 });
    await new Promise((r) => setTimeout(r, 200));
  }
  const host = seats[0];
  host.send({ type: 'room:config', code, config: { timerConfig: { nightActionSec: 10, dayDiscussSec: 15, dayVoteSec: 10 } } });
  await new Promise((r) => setTimeout(r, 300));
  host.send({ type: 'room:start', code });
  await expect.poll(() => seats.every((s) => s.view)).toBe(true);
  const wolf = seats.find((s) => s.view.players.find((x: any) => x.id === s.p.id)?.roleId === 'werewolf')!;
  // Online lets nobody skip a phase: play it. The wolf bites, everybody says they are ready, the village hangs him.
  // The wolf casts no ballot: as mayor his would count twice and could tie the vote for ever.
  const voted = new Set<string>();
  await expect
    .poll(
      async () => {
        const v = host.view;
        const alive: string[] = v.players.filter((x: any) => x.isAlive).map((x: any) => x.id);
        for (const s of seats) {
          // The gates wait for every living person: press them, or they run out their own clocks.
          if (s.view.gate?.mine === false) s.send({ type: 'room:gate_ready', code, gate: s.view.gate.kind, round: s.view.round });
          if (!alive.includes(s.p.id)) continue;
          const other = alive.find((id) => id !== wolf.p.id);
          if (v.phase === 'night' && s === wolf && s.view.isMyNightTurn && !s.view.hasConfirmedNightStep) {
            s.send({ type: 'room:night_action', code, actionType: 'wolf_bite', targetId: other });
            s.send({ type: 'room:night_action', code, actionType: 'confirm_done' });
          }
          if (v.phase === 'day_discussion') s.send({ type: 'room:day_ready', code });
          if (v.phase === 'day_voting' && s !== wolf && !voted.has(`${v.round}:${s.p.id}`)) {
            voted.add(`${v.round}:${s.p.id}`);
            s.send({ type: 'room:vote', code, targetId: wolf.p.id });
          }
        }
        await new Promise((r) => setTimeout(r, 500));
        return host.view.phase;
      },
      { timeout: 150_000 }
    )
    .toBe('game_over');
  for (const s of seats) {
    s.send({ type: 'room:leave', code });
    s.ws.close();
  }
}

async function device(browser: Browser, a: Account, viewport: { width: number; height: number }, httpOnly = false) {
  const context = await browser.newContext({ viewport });
  if (httpOnly) await context.routeWebSocket(/\/ws/, (ws) => ws.close()); // the client falls back to HTTP polling
  await context.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  // Seeded once: a reload must show what the game itself stored.
  await context.addInitScript(({ token, id, name, avatar, username }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('werewolf_auth_token', token);
    localStorage.setItem('werewolf_user', JSON.stringify({ id, name, avatar, elo: 1620, provider: 'account', handle: username }));
  }, a);
  const page = await context.newPage();
  await page.goto('/');
  return page;
}

test('A new password on one device signs the other out; ELO, history and friends stay', async ({ browser, request, baseURL }) => {
  test.setTimeout(240_000);
  const players: Account[] = [];
  for (const n of ['mka', 'mkb', 'mkc', 'mkd']) players.push(await register(request, n));
  const [a, pal] = players;
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const asked = await (await request.post('/api/social/friends/request', { headers: auth(a.token), data: { sender: { userId: a.id, displayName: a.name, avatar: a.avatar }, targetUserId: pal.id } })).json();
  await request.post('/api/social/friends/respond', { headers: auth(pal.token), data: { userId: pal.id, requestId: asked.request.id, decision: 'accept' } });
  await playMatch(baseURL!, players);
  const read = async (token: string) => {
    const me = (await (await request.get('/api/accounts/me', { headers: auth(token) })).json()).account;
    const history = await (await request.get(`/api/matches/history?userId=${a.id}`, { headers: auth(token) })).json();
    const social = await (await request.get(`/api/social/overview?userId=${a.id}`, { headers: auth(token) })).json();
    return { elo: me.elo, matches: me.matchesPlayed, history: history.total, friends: social.friends.map((f: { userId: string }) => f.userId) };
  };
  const before = await read(a.token);
  expect([before.matches, before.history, before.friends]).toEqual([1, 1, [pal.id]]);

  const changing = await device(browser, a, { width: 390, height: 844 });
  const other = await device(browser, a, { width: 390, height: 844 });
  try {
    await expect(other.getByTestId('title-profile-btn')).toContainText(a.name);
    // the other device sits in a waiting room of its own
    await other.getByTestId('title-play-online-btn').click();
    await expect(other.getByTestId('lobby-leave-room-btn')).toBeVisible();
    const held = (await other.getByText(/ONL-\d{4}/).first().innerText()).match(/ONL-\d{4}/)![0];
    await changing.getByTestId('title-profile-btn').click();
    await changing.getByTestId('password-section').locator('summary').click();
    await changing.getByTestId('password-current-input').fill(NEW);
    await changing.getByTestId('password-new-input').fill(NEW);
    await changing.getByTestId('password-change-btn').click();
    await expect(changing.getByTestId('password-note')).toContainText('Mật khẩu hiện tại không đúng');
    await expect.soft(changing.getByTestId('password-current-input')).toHaveAttribute('aria-invalid', 'true');
    // nothing lies over the button, and there is no "Save profile" beside it to press by mistake
    await expect.soft(changing.getByTestId('profile-save-btn')).toHaveCount(0);
    await expect.soft.poll(() => changing.getByTestId('password-change-btn').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
    })).toBe(true);
    await changing.screenshot({ path: 'test-results/password-wrong.png' });
    await changing.getByTestId('password-current-input').fill(OLD);
    await changing.getByTestId('password-new-input').fill(OLD);
    await changing.getByTestId('password-change-btn').click();
    await expect.soft(changing.getByTestId('password-note')).toContainText('Mật khẩu mới phải khác mật khẩu cũ');
    await changing.getByTestId('password-new-input').fill(NEW);
    await changing.getByTestId('password-change-btn').click();
    await expect(changing.getByTestId('password-note')).toContainText('Đã đổi');

    await expect(other.getByTestId('room-status-notice')).toContainText(CUT);
    expect(await other.evaluate(() => localStorage.getItem('werewolf_auth_token'))).toBeNull();
    await expect(other.getByTestId('lobby-room-code'), 'no room panel left behind').toHaveCount(0);
    await expect(other.getByText(held), 'out of the room it held').toHaveCount(0);
    await other.screenshot({ path: 'test-results/password-cut-lobby.png' });
    // and a reload does not turn the owner into a guest without a word
    await other.reload();
    await expect(other.getByTestId('room-status-notice')).toContainText(CUT);
    await expect(other.getByTestId('lobby-room-code')).toHaveCount(0);
    await other.screenshot({ path: 'test-results/password-cut-reload.png' });
    await other.getByTestId('room-status-action').click();
    await expect(other.getByTestId('login-username-input')).toBeVisible();

    // the device that changed it is still signed in, also after a reload
    await changing.reload();
    await expect(changing.getByTestId('title-profile-btn')).toContainText(a.name);
    await changing.waitForTimeout(2000);
    await expect(changing.getByTestId('room-status-notice')).toBeHidden();
    const token = await changing.evaluate(() => localStorage.getItem('werewolf_auth_token'));
    expect(token).not.toBe(a.token);
    expect(await read(token!)).toEqual(before);
    expect((await request.get('/api/accounts/me', { headers: auth(a.token) })).status()).toBe(401);
  } finally {
    await changing.context().close();
    await other.context().close();
  }
});

for (const link of ['live socket', 'HTTP fallback, asleep while it happens'] as const) {
  test(`A device cut off mid-match goes home and says why (${link})`, async ({ browser, request }) => {
    test.setTimeout(120_000);
    const a = await register(request, 'soi');
    const httpOnly = link !== 'live socket';
    const page = await device(browser, a, { width: 390, height: 844 }, httpOnly);
    try {
      await page.getByTestId('title-play-online-btn').click();
      await expect(page.getByTestId('lobby-room-code')).toBeVisible();
      await expect(async () => {
        await page.getByTestId('lobby-fill-bots-btn').click({ timeout: 2000 });
        await expect(page.getByTestId('lobby-start-online-btn')).toBeEnabled({ timeout: 3000 });
      }).toPass();
      await page.getByTestId('lobby-start-online-btn').click();
      await expect(page.getByTestId('role-card')).toBeVisible({ timeout: 30_000 });
      if (httpOnly) await page.context().setOffline(true);
      const res = await request.post('/api/accounts/password', { headers: { authorization: `Bearer ${a.token}` }, data: { currentPassword: OLD, newPassword: NEW } });
      expect(res.ok()).toBe(true);
      if (httpOnly) {
        await page.waitForTimeout(4000);
        await page.context().setOffline(false);
      }
      const notice = page.getByTestId('room-status-notice');
      await expect(notice).toContainText(CUT, { timeout: 40_000 });
      await expect(notice).not.toContainText(a.name);
      await expect(page.getByTestId('title-profile-btn')).toContainText(new RegExp(VILLAGE_NAMES.join('|')));
      await expect(page.getByTestId('role-card')).toHaveCount(0);
      await expect(page.getByTestId('hud-pause-btn')).toHaveCount(0);
      await page.screenshot({ path: `test-results/password-cut-match-${httpOnly ? 'http' : 'ws'}.png` });
    } finally {
      await page.context().close();
    }
  });
}

test('Signing back in offers the seat back to that account only: same seat, same role', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const a = await register(request, 'veban');
  const stranger = await register(request, 'kekhac');
  const signIn = async (page: Page, username: string, password: string) => {
    await page.getByTestId('room-status-action').click();
    await page.getByTestId('login-username-input').fill(username);
    await page.getByTestId('login-password-input').fill(password);
    await page.getByTestId('login-submit-btn').click();
    await expect(page.getByTestId('account-auth-modal')).toBeHidden();
  };
  let password = OLD;
  let token = a.token;
  for (const who of ['owner', 'stranger'] as const) {
    const page = await device(browser, { ...a, token }, { width: 390, height: 844 });
    // Which chair and which role this device was last told it has.
    let mine: [number, string] | null = null;
    page.on('websocket', (ws) =>
      ws.on('framereceived', ({ payload }) => {
        const players: { id: string; roleId?: string }[] | undefined = JSON.parse(String(payload)).view?.players;
        const at = players?.findIndex((p) => p.id === a.id) ?? -1;
        if (at >= 0) mine = [at, players![at].roleId!];
      })
    );
    try {
      await page.reload(); // the listener must see this page's socket
      await page.getByTestId('title-play-online-btn').click();
      await expect(page.getByTestId('lobby-room-code')).toBeVisible();
      await expect(async () => {
        await page.getByTestId('lobby-fill-bots-btn').click({ timeout: 2000 });
        await expect(page.getByTestId('lobby-start-online-btn')).toBeEnabled({ timeout: 3000 });
      }).toPass();
      await page.getByTestId('lobby-start-online-btn').click();
      await expect(page.getByTestId('role-card')).toBeVisible({ timeout: 30_000 });
      await expect.poll(() => mine).not.toBeNull();
      const before = mine!;

      const next = password === OLD ? NEW : OLD;
      const res = await request.post('/api/accounts/password', { headers: { authorization: `Bearer ${token}` }, data: { currentPassword: password, newPassword: next } });
      token = (await res.json()).token;
      password = next;
      await expect(page.getByTestId('room-status-notice')).toContainText(CUT);
      const home = page.getByTestId('title-play-online-btn');
      await expect(home, 'a guest holding the device is offered nothing').toHaveText('Chơi với bạn');
      await page.reload();
      await expect(page.getByTestId('room-status-notice')).toContainText(CUT);
      await expect(home).toHaveText('Chơi với bạn');

      if (who === 'stranger') {
        await signIn(page, stranger.username, OLD);
        await expect(page.getByTestId('title-profile-btn')).toContainText(stranger.name);
        await expect(home).toHaveText('Chơi với bạn');
      } else {
        await signIn(page, a.username, password);
        await expect(home).toHaveText('Về phòng');
        await page.waitForTimeout(1000); // the sheet slides away
        await page.screenshot({ path: 'test-results/password-back-to-room.png' });
        // a second change, made here, keeps the offer
        const third = 'mat-khau-thu-ba-5';
        await page.getByTestId('title-profile-btn').click();
        await page.getByTestId('password-section').locator('summary').click();
        await page.getByTestId('password-current-input').fill(password);
        await page.getByTestId('password-new-input').fill(third);
        await page.getByTestId('password-change-btn').click();
        await expect(page.getByTestId('password-note')).toContainText('Đã đổi');
        await page.keyboard.press('Escape');
        await expect(home).toHaveText('Về phòng');
        password = third;
        token = (await page.evaluate(() => localStorage.getItem('werewolf_auth_token')))!;
        mine = null;
        await home.click();
        // The same road as after a reload: the match comes back with the card face down.
        await expect(page.getByTestId('role-card')).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => mine).toEqual(before);
        await page.screenshot({ path: 'test-results/password-back-in-seat.png' });
      }
    } finally {
      await page.context().close();
    }
  }
});

test('on a sideways phone the account footer keeps each button on one line', async ({ page, request }) => {
  const a = await register(request, 'ngang');
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.addInitScript(({ token, id, name, avatar, username }) => {
    localStorage.setItem('werewolf_auth_token', token);
    localStorage.setItem('werewolf_user', JSON.stringify({ id, name, avatar, elo: 1620, provider: 'account', handle: username }));
  }, a);
  await page.setViewportSize({ width: 750, height: 342 });
  await page.goto('/');
  await page.getByTestId('title-profile-btn').click();
  const save = page.getByTestId('profile-save-btn');
  await expect(save).toBeVisible();
  const lines = await save.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top / 12))).size;
  });
  expect(lines).toBe(1);
  const spill = await save.evaluate((button) => button.parentElement!.scrollWidth - button.parentElement!.clientWidth);
  expect(spill).toBeLessThanOrEqual(1);
});

/** Sends `post` until the password itself is judged: the whole suite shares one address and its 30 calls a minute. */
const judged = (post: () => Promise<APIResponse>, status: number) =>
  expect(async () => expect((await post()).status()).toBe(status)).toPass({ timeout: 90_000, intervals: [5_000] });

test('Too many wrong passwords: sign-in says how long to wait, in both languages', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const a = await register(request, 'saimk');
  // From a context of its own: `request` holds the cookie registering gave it, which would make these a known browser's.
  const stranger = await browser.newContext();
  for (let i = 0; i < 8; i++) await judged(() => stranger.request.post('/api/accounts/login', { data: { username: a.username, password: `sai-${i}` } }), 401);
  await stranger.close();
  for (const [lang, line] of [
    ['vi', 'Có quá nhiều lần nhập sai. Thử lại sau 15 phút, hoặc vào bằng máy đã từng đăng nhập.'],
    ['en', 'Too many wrong tries. Try again in 15 min, or use a device that has signed in before.'],
  ]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript({ path: 'e2e/quiet-audio.js' });
    await context.addInitScript((l) => localStorage.setItem('werewolf_lang', l), lang);
    const page = await context.newPage();
    try {
      await page.goto('/');
      await page.getByTestId('title-profile-btn').click();
      await page.getByTestId('account-tab-login').click();
      await page.getByTestId('login-username-input').fill(a.username);
      await page.getByTestId('login-password-input').fill(OLD);
      await page.getByTestId('login-submit-btn').click();
      await expect(page.getByTestId('account-error-banner')).toHaveText(line);
      await page.screenshot({ path: `test-results/password-wait-${lang}.png` });
    } finally {
      await context.close();
    }
  }
});

test('Eight wrong current passwords sign this device out and say why', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const a = await register(request, 'dopha');
  for (let i = 0; i < 7; i++) await judged(() => request.post('/api/accounts/password', { headers: { authorization: `Bearer ${a.token}` }, data: { currentPassword: `sai-${i}`, newPassword: NEW } }), 403);
  const page = await device(browser, a, { width: 390, height: 844 });
  try {
    await page.getByTestId('title-profile-btn').click();
    await page.getByTestId('password-section').locator('summary').click();
    await page.getByTestId('password-current-input').fill('sai-lan-tam');
    await page.getByTestId('password-new-input').fill(NEW);
    await page.getByTestId('password-change-btn').click();
    const notice = page.getByTestId('room-status-notice');
    const line = 'Nhập sai mật khẩu quá nhiều lần nên đã đăng xuất. Đăng nhập lại để chơi tiếp.';
    await expect(notice).toContainText(line);
    await expect(page.getByTestId('account-auth-modal')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('werewolf_auth_token'))).toBeNull();
    await page.reload();
    await expect(notice).toContainText(line);
    await page.screenshot({ path: 'test-results/password-closed.png' });
  } finally {
    await page.context().close();
  }
});

test('A refused password says why, in both languages', async ({ browser, request }) => {
  const a = await register(request, 'saisai');
  const lines = {
    vi: ['Mật khẩu này quá dễ đoán hoặc có chứa tên đăng nhập, hãy chọn mật khẩu khác.', 'Tài khoản hoặc mật khẩu không chính xác.'],
    en: ['That password is too easy to guess or contains your username. Choose another.', 'Wrong username or password.'],
  };
  for (const [lang, [weak, wrong]] of Object.entries(lines)) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript({ path: 'e2e/quiet-audio.js' });
    await context.addInitScript((l) => localStorage.setItem('werewolf_lang', l), lang);
    const page = await context.newPage();
    try {
      await page.goto('/');
      await page.getByTestId('title-profile-btn').click();
      await page.getByTestId('account-tab-register').click();
      await page.getByTestId('register-username-input').fill(`yeu${lang}${Date.now() % 1e6}`);
      await page.getByTestId('register-displayname-input').fill('Yeu Qua');
      await page.getByTestId('register-password-input').fill('123456');
      await page.getByTestId('register-confirm-input').fill('123456');
      await page.getByTestId('register-submit-btn').click();
      await expect(page.getByTestId('account-error-banner')).toHaveText(weak);
      await page.screenshot({ path: `test-results/password-weak-${lang}.png` });
      await page.getByTestId('account-tab-login').click();
      await page.getByTestId('login-username-input').fill(a.username);
      await page.getByTestId('login-password-input').fill('sai-mat-khau');
      await page.getByTestId('login-submit-btn').click();
      await expect(page.getByTestId('account-error-banner')).toHaveText(wrong);
    } finally {
      await context.close();
    }
  }
});
