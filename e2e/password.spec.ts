import { test, expect, type Browser, type APIRequestContext } from '@playwright/test';

const OLD = 'mat-khau-123';
const NEW = 'secret-pw-123';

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

async function device(browser: Browser, a: Account, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport });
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

  const changing = await device(browser, a, { width: 1280, height: 800 });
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
    await changing.getByTestId('password-current-input').fill(OLD);
    await changing.getByTestId('password-change-btn').click();
    await expect(changing.getByTestId('password-note')).toContainText('Đã đổi');

    await expect(other.getByTestId('room-status-notice')).toContainText('đã hết hạn');
    expect(await other.evaluate(() => localStorage.getItem('werewolf_auth_token'))).toBeNull();
    await expect(other.getByText(held), 'out of the room it held').toHaveCount(0);
    await other.screenshot({ path: 'test-results/password-other-device.png' });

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
