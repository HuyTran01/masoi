import net from 'node:net';
import { test, expect, type Browser, type Page, type APIRequestContext } from '@playwright/test';

// Getting into another room: from an invite in the middle of a match, and over a link that drops.

async function open(browser: Browser, account?: { token: string; user: object }): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  if (account) {
    await ctx.addInitScript(({ token, user }) => {
      localStorage.setItem('werewolf_auth_token', token);
      localStorage.setItem('werewolf_user', JSON.stringify(user));
    }, account);
  }
  const page = await ctx.newPage();
  await page.goto('/');
  return page;
}

const roomCode = async (page: Page) => {
  await page.getByTestId('title-play-online-btn').click();
  return (await page.getByTestId('lobby-room-code').innerText()).trim();
};

const typeCode = async (page: Page, code: string) => {
  await page.getByTestId('title-play-online-btn').click();
  await expect(page.getByTestId('lobby-room-code')).toBeVisible();
  await page.getByTestId('lobby-subtab-join').click();
  await page.getByTestId('lobby-join-code-input').fill(code);
};

const startWithBots = async (page: Page) => {
  await page.getByTestId('lobby-fill-bots-btn').click();
  await page.getByTestId('lobby-start-online-btn').click();
  await page.getByTestId('role-card').click({ timeout: 20_000 });
  await page.getByTestId('role-card-enter-match-btn').click();
};

for (const closes of [false, true]) {
  const name = closes ? 'closing the lobby' : 'running out of patience';
  test(`Offline join: a join given up by ${name} is never sent`, async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await open(browser);
    const guest = await open(browser);
    try {
      const code = await roomCode(host);
      await typeCode(guest, code);
      await guest.context().setOffline(true);
      await guest.getByTestId('lobby-join-submit-btn').click();
      if (closes) await guest.keyboard.press('Escape');
      await guest.waitForTimeout(12_000); // past the lobby's 10 s of patience
      await guest.context().setOffline(false);
      await guest.waitForTimeout(12_000);
      await expect(host.getByTestId('lobby-human-count')).toContainText('1');
      await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeHidden();
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  });
}

async function register(request: APIRequestContext, name: string) {
  const username = `${name}${Date.now() % 1e8}`;
  const res = await request.post('/api/accounts/register', { data: { username, password: 'mat-khau-123', displayName: name.toUpperCase() } });
  const { token, account } = await res.json();
  const user = { id: account.id, provider: 'account', handle: account.username, name: account.displayName, avatar: account.avatar, elo: account.elo };
  return { token: token as string, user };
}

test('Invite in mid-match: joining leaves the match cleanly, a room that refuses keeps it', async ({ browser, request }) => {
  test.setTimeout(240_000);
  const a = await register(request, 'moi');
  const b = await register(request, 'duocmoi');
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  const sent = await (await request.post('/api/social/friends/request', { headers: auth(a.token), data: { userId: a.user.id, targetUserId: b.user.id } })).json();
  await request.post('/api/social/friends/respond', { headers: auth(b.token), data: { userId: b.user.id, requestId: sent.request.id, decision: 'accept' } });

  const host = await open(browser, a);
  const guest = await open(browser, b);
  const toast = guest.getByTestId('incoming-room-invite-toast');
  const inMatch = guest.getByTestId('moon-dial');
  const invite = async () => {
    await roomCode(host);
    await host.getByTestId('room-lobby-modal').getByRole('button', { name: new RegExp(b.user.name) }).click();
    await expect(toast).toBeVisible({ timeout: 20_000 });
  };
  try {
    await roomCode(guest);
    await startWithBots(guest);
    await expect(inMatch).toBeVisible();

    // The room has already started by the time we accept: nothing about our match may change.
    await invite();
    await startWithBots(host);
    await expect(toast.getByTestId('accept-room-invite-btn')).toHaveText('Rời ván, vào phòng');
    await toast.getByTestId('accept-room-invite-btn').click();
    await expect(guest.getByText(/đã bắt đầu/)).toBeVisible({ timeout: 10_000 });
    await expect(inMatch).toBeVisible();
    await expect(guest.getByTestId('room-lobby-modal')).toBeHidden();

    // A waiting room: the old match is gone from the screen, and stays gone after leaving the new room.
    await host.evaluate(() => sessionStorage.clear());
    await host.reload();
    await invite();
    await toast.getByTestId('accept-room-invite-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible({ timeout: 20_000 });
    await expect(inMatch).toBeHidden();
    await guest.keyboard.press('Escape');
    await expect(guest.getByTestId('title-play-online-btn')).toBeVisible();
    await guest.waitForTimeout(3000); // a late packet of the old match must not pull us back
    await expect(guest.getByTestId('title-play-online-btn')).toBeVisible();
    await expect(inMatch).toBeHidden();

    // A Solo match is only set aside: Home still offers to resume it, even after the new room's match.
    await guest.getByTestId('title-quick-play-ai-btn').click();
    await guest.getByTestId('role-card').click();
    await guest.getByTestId('role-card-enter-match-btn').click();
    await expect(inMatch).toBeVisible();
    await host.evaluate(() => sessionStorage.clear());
    await host.reload();
    await invite();
    await toast.getByTestId('accept-room-invite-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible({ timeout: 20_000 });
    await expect(inMatch).toBeHidden();
    // The old match says nothing more once left.
    const spoken = () => guest.evaluate(() => (window as unknown as { __audio: { speech: unknown[] } }).__audio.speech.length);
    const atLeaving = await spoken();
    await guest.waitForTimeout(8000);
    expect(await spoken()).toBe(atLeaving);
    await startWithBots(host);
    await guest.getByTestId('role-card').click({ timeout: 20_000 });
    await guest.getByTestId('role-card-enter-match-btn').click();
    await guest.getByTestId('hud-pause-btn').click();
    await guest.getByTestId('pause-leave-btn').click();
    await guest.getByRole('alert').getByRole('button').first().click();
    await guest.getByTestId('resume-match-btn').click();
    await expect(inMatch).toBeVisible();
  } finally {
    await host.context().close();
    await guest.context().close();
  }
});

/** A guest seated in the host's waiting room folds it with the back button and stays on Home. */
async function foldedGuest(browser: Browser) {
  const host = await open(browser);
  const guest = await open(browser);
  const code = await roomCode(host);
  await typeCode(guest, code);
  await guest.getByTestId('lobby-join-submit-btn').click();
  await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
  await guest.keyboard.press('Escape');
  await expect(guest.getByTestId('room-lobby-modal')).toBeHidden();
  return { host, guest, code, close: () => Promise.all([host.context().close(), guest.context().close()]) };
}

for (const wardrobe of [false, true]) {
  test(`Folded waiting room: the match takes the guest in${wardrobe ? ' and closes the wardrobe' : ''}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const { host, guest, code, close } = await foldedGuest(browser);
    try {
      // Home still says which room we are in.
      await expect.soft(guest.getByTestId('title-room-seat')).toHaveText('2/8');
      await expect.soft(guest.getByTestId('title-play-online-btn')).toHaveAccessibleName(new RegExp(code.match(/ONL-\w+/)![0]));
      if (wardrobe) {
        await guest.getByTestId('title-menu-btn').click();
        await guest.getByTestId('open-avatar-locker-btn').click();
        await expect(guest.getByTestId('agrou-avatar-locker-modal')).toBeVisible();
      }
      await startWithBots(host);
      await expect(guest.getByTestId('role-card')).toBeVisible({ timeout: 20_000 });
      await expect(guest.getByTestId('agrou-avatar-locker-modal')).toBeHidden();
    } finally {
      await close();
    }
  });
}

/** Opens the account screen from Home. */
const account = async (page: Page) => {
  await page.getByTestId('title-profile-btn').click();
  await expect(page.getByTestId('account-auth-modal')).toBeVisible();
};

for (const signsIn of [false, true]) {
  test(`Folded waiting room: a guest who ${signsIn ? 'logs in' : 'registers'} keeps the chair and is dealt in`, async ({ browser, request }) => {
    test.setTimeout(150_000);
    const username = `ghe_${signsIn ? 'vao' : 'moi'}_${Date.now().toString(36)}`;
    const password = 'secret-pw-123';
    if (signsIn) expect((await request.post('/api/accounts/register', { data: { username, password, displayName: 'Ghế Cũ' } })).ok()).toBe(true);
    const { host, guest, close } = await foldedGuest(browser);
    try {
      await account(guest);
      if (signsIn) {
        await guest.getByTestId('account-tab-login').click(); // a guest's name tap lands on the profile
        await guest.getByTestId('login-username-input').fill(username);
        await guest.getByTestId('login-password-input').fill(password);
        await guest.getByTestId('login-submit-btn').click();
      } else {
        await guest.getByTestId('account-tab-register').click();
        await guest.getByTestId('register-username-input').fill(username);
        await guest.getByTestId('register-displayname-input').fill('Ghế Mới');
        await guest.getByTestId('register-password-input').fill(password);
        await guest.getByTestId('register-confirm-input').fill(password);
        await guest.getByTestId('register-submit-btn').click();
      }
      await expect(guest.getByTestId('account-auth-modal')).toBeHidden();
      await expect(guest.getByTestId('title-room-seat')).toHaveText('2/8');
      await expect(guest.getByTestId('title-play-online-btn')).toContainText('Về phòng');
      // The chair carries the account's name now, and it is still one chair.
      await expect(host.getByTitle(signsIn ? 'Ghế Cũ' : 'Ghế Mới').first()).toBeAttached(); // crowded nameplates hide the text
      await expect(host.getByTestId('lobby-human-count')).toContainText('2');
      await startWithBots(host);
      await expect(guest.getByTestId('role-card')).toBeVisible({ timeout: 20_000 });
    } finally {
      await close();
    }
  });
}

test('Folded waiting room: signing out gives the chair back', async ({ browser }) => {
  test.setTimeout(120_000);
  const { host, guest, close } = await foldedGuest(browser);
  try {
    await account(guest);
    await guest.getByTestId('account-tab-register').click();
    await guest.getByTestId('register-username-input').fill(`ghe_ra_${Date.now().toString(36)}`);
    await guest.getByTestId('register-displayname-input').fill('Ghế Ra');
    await guest.getByTestId('register-password-input').fill('secret-pw-123');
    await guest.getByTestId('register-confirm-input').fill('secret-pw-123');
    await guest.getByTestId('register-submit-btn').click();
    await expect(guest.getByTestId('account-auth-modal')).toBeHidden();
    await expect(host.getByTitle('Ghế Ra').first()).toBeAttached();
    await account(guest);
    await guest.getByRole('button', { name: 'Đăng Xuất', exact: true }).click();
    await expect(host.getByTestId('lobby-human-count')).toContainText('1');
    await expect(guest.getByTestId('title-room-seat')).toBeHidden();
    await expect(guest.getByTestId('title-play-online-btn')).toContainText('Chơi với bạn');
  } finally {
    await close();
  }
});

test('Folded waiting room: playing the bots gives the chair back first', async ({ browser }) => {
  test.setTimeout(120_000);
  const { host, guest, code, close } = await foldedGuest(browser);
  try {
    await expect(host.getByTestId('lobby-human-count')).toContainText('2');
    await guest.getByTestId('title-quick-play-ai-btn').click();
    await expect(guest.getByTestId('room-status-notice')).toContainText(`Bạn đã rời phòng ${code}.`);
    await guest.getByTestId('role-card').click();
    await guest.getByTestId('role-card-enter-match-btn').click();
    await expect(host.getByTestId('lobby-human-count')).toContainText('1');
    await startWithBots(host);
    await guest.waitForTimeout(5000); // a start packet must not pull us out of our own match
    await expect(guest.getByTestId('role-card')).toBeHidden();
    await expect(guest.getByTestId('moon-dial')).toBeVisible(); // still playing the bots
  } finally {
    await close();
  }
});

test('Folded waiting room: a host opening Game Master hands the room over, a removed guest is told', async ({ browser }) => {
  test.setTimeout(90_000);
  const { host, guest, code, close } = await foldedGuest(browser);
  try {
    await host.keyboard.press('Escape');
    await host.getByTestId('title-play-gm-btn').click();
    await expect(host.getByTestId('room-status-notice')).toContainText(`Bạn đã rời phòng ${code}.`);
    await expect(guest.getByText(/Bạn vừa trở thành Chủ Phòng mới/)).toBeVisible();
    await expect(guest.getByTestId('title-room-seat')).toHaveText('1/8');
    await guest.getByTestId('title-play-online-btn').click();
    await expect(guest.getByTestId('lobby-start-online-btn')).toBeVisible();

    // The old host comes back as a guest, folds, and is removed.
    await host.keyboard.press('Escape');
    await typeCode(host, (await guest.getByTestId('lobby-room-code').innerText()).trim());
    await host.getByTestId('lobby-join-submit-btn').click();
    await expect(host.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await host.keyboard.press('Escape');
    const seat = guest.getByTestId('lobby-seat-filled-2');
    await seat.getByRole('button').first().click();
    await seat.getByRole('button', { name: /Mời .* ra/ }).click();
    await expect(host.getByText(/mời .*ra khỏi phòng|kicked|đã bị/i)).toBeVisible();
    await expect(host.getByTestId('title-room-seat')).toBeHidden();
  } finally {
    await close();
  }
});

for (const dropped of [true, false]) {
  const name = dropped ? 'a link that drops' : 'packets lost, then "Chơi với bạn"';
  test(`Folded waiting room: a start missed through ${name} still takes the guest in`, async ({ browser }) => {
    test.setTimeout(120_000);
    let deaf = false;
    let down = false;
    const sockets: { close: () => Promise<void> }[] = [];
    const host = await open(browser);
    const guest = await open(browser);
    await guest.routeWebSocket(/.*/, (ws) => {
      if (down) return void ws.close();
      const server = ws.connectToServer();
      ws.onMessage((m) => server.send(m));
      server.onMessage((m) => deaf || ws.send(m));
      sockets.push(ws);
    });
    await guest.reload();
    try {
      await typeCode(guest, await roomCode(host));
      await guest.getByTestId('lobby-join-submit-btn').click();
      await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
      await guest.keyboard.press('Escape');
      if (dropped) {
        down = true;
        await Promise.all(sockets.splice(0).map((ws) => ws.close()));
      } else deaf = true;
      await startWithBots(host);
      await guest.waitForTimeout(3000);
      // With the socket down the client polls over HTTP and may be in already; deaf, it has really missed it.
      if (!dropped) await expect(guest.getByTestId('role-card')).toBeHidden();
      down = false;
      deaf = false;
      if (!dropped) await guest.getByTestId('title-play-online-btn').click();
      await expect(guest.getByTestId('role-card')).toBeVisible({ timeout: 40_000 });
      await expect(guest.getByTestId('room-lobby-modal')).toBeHidden();
    } finally {
      await host.context().close();
      await guest.context().close();
    }
  });
}

test('Folded waiting room: going back to a held GM table gives the chair back first', async ({ browser }) => {
  test.setTimeout(90_000);
  const host = await open(browser);
  const guest = await open(browser);
  try {
    // A moderator table worth keeping: one typed name, then Home.
    await guest.getByTestId('title-play-gm-btn').click();
    await guest.getByTestId('lobby-open-gm-panel-btn').click();
    await guest.getByTestId('gm-menu-btn').click();
    const seat = guest.getByTestId('gm-seat-card-2');
    if (!(await seat.isVisible())) await guest.getByTestId('gm-player-list-toggle').click();
    await seat.locator('input').fill('Mai Anh');
    await guest.getByTestId('gm-exit-to-title-btn').click();

    await typeCode(guest, await roomCode(host));
    await guest.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await guest.keyboard.press('Escape');
    await expect(host.getByTestId('lobby-human-count')).toContainText('2');

    // Both Home marks at once, side by side.
    for (const [width, height] of [[390, 844], [844, 390]]) {
      await guest.setViewportSize({ width, height });
      const [a, b] = [(await guest.getByTestId('title-room-seat').boundingBox())!, (await guest.getByTestId('title-gm-held').boundingBox())!];
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    }

    await guest.getByTestId('title-play-gm-btn').click();
    await expect(guest.getByTestId('gm-host-standalone-shell')).toBeVisible();
    await expect(host.getByTestId('lobby-human-count')).toContainText('1');
    await startWithBots(host);
    await guest.waitForTimeout(5000); // a start packet must not pull the moderator off the table
    await expect(guest.getByTestId('gm-host-standalone-shell')).toBeVisible();
    await expect(guest.getByTestId('role-card')).toBeHidden();
  } finally {
    await host.context().close();
    await guest.context().close();
  }
});

test('Folded waiting room: a room turning a guest away leaves their own room one tap away', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const b = await register(request, 'khach');
  const c = await register(request, 'day');
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });
  const sent = await (await request.post('/api/social/friends/request', { headers: auth(b.token), data: { userId: b.user.id, targetUserId: c.user.id } })).json();
  await request.post('/api/social/friends/respond', { headers: auth(c.token), data: { userId: c.user.id, requestId: sent.request.id, decision: 'accept' } });
  const host = await open(browser);
  const guest = await open(browser, b);
  const full = await open(browser, c);
  try {
    const code = await roomCode(host);
    await typeCode(guest, code);
    await guest.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await guest.keyboard.press('Escape');

    await roomCode(full);
    await guest.getByTestId('title-menu-btn').click();
    await guest.getByTestId('title-friends-btn').click();
    const enter = guest.getByRole('button', { name: 'Vào', exact: true });
    await expect(enter).toBeVisible();
    // The friend's room starts while the list is still on screen, so "Vào" is turned away.
    await guest.route('**/api/social/overview**', (route) => route.abort()); // keep the list as it was
    await startWithBots(full);
    await enter.click();
    await expect(guest.getByRole('alert').filter({ hasText: /đã bắt đầu/ })).toBeVisible();
    await guest.keyboard.press('Escape');
    await guest.getByTestId('title-play-online-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await expect(guest.getByTestId('lobby-room-code')).toHaveText(code);
  } finally {
    await Promise.all([host, guest, full].map((page) => page.context().close()));
  }
});

/** A page reached through a TCP proxy, so one player's link can die like a locked phone's: nothing gets in or out. */
async function behindProxy(browser: Browser, baseURL: string) {
  const target = Number(new URL(baseURL).port);
  const open_ = new Set<net.Socket>();
  let dead = false;
  const server = net.createServer((a) => {
    if (dead) return void a.destroy();
    const b = net.connect(target, '127.0.0.1');
    for (const [from, to] of [[a, b], [b, a]]) {
      open_.add(from);
      from.pipe(to);
      from.on('error', () => to.destroy());
      from.on('close', () => { open_.delete(from); to.destroy(); });
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const page = await open(browser);
  await page.goto(`http://127.0.0.1:${(server.address() as net.AddressInfo).port}/`);
  return {
    page,
    lose: async (ms: number) => {
      dead = true;
      open_.forEach((socket) => socket.destroy());
      await page.waitForTimeout(ms);
      dead = false;
    },
    close: async () => { await page.context().close(); server.close(); },
  };
}

test('Lost link: a guest away for 40 s keeps the chair and is dealt into the match', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const host = await open(browser);
  const guest = await behindProxy(browser, baseURL!);
  try {
    await typeCode(guest.page, await roomCode(host));
    await guest.page.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.page.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    const away = guest.lose(40_000);
    await expect.soft(host.getByTestId('lobby-seat-away')).toBeVisible({ timeout: 20_000 });
    // Turning the phone rebuilds the seat grid; the mark is there at once, not after another 10 s.
    await host.setViewportSize({ width: 844, height: 390 });
    await expect.soft(host.getByTestId('lobby-seat-away')).toBeVisible({ timeout: 3000 });
    await host.screenshot({ path: 'test-results/away-844.png' });
    await host.setViewportSize({ width: 1280, height: 800 });
    await host.waitForTimeout(20_000); // past the old 25 s limit
    await host.getByTestId('lobby-fill-bots-btn').click();
    await host.getByTestId('lobby-start-online-btn').click();
    await away;
    await expect(guest.page.getByTestId('role-card')).toBeVisible({ timeout: 40_000 });
  } finally {
    await host.context().close();
    await guest.close();
  }
});

test('Lost link: the waiting room drops its connection error once the room answers again', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  // The host stays connected, so the room survives and nothing else replaces the guest's error line.
  const host = await open(browser);
  const guest = await behindProxy(browser, baseURL!);
  try {
    await typeCode(guest.page, await roomCode(host));
    await guest.page.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.page.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    const error = guest.page.getByText(/Lỗi kết nối máy chủ phòng chơi|Không thể tham gia phòng/);
    const away = guest.lose(20_000);
    await expect(error.first()).toBeVisible({ timeout: 19_000 });
    await away;
    await expect(error).toHaveCount(0, { timeout: 40_000 });
    await expect(guest.page.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
  } finally {
    await host.context().close();
    await guest.close();
  }
});

test('Lost link: a host alone for 40 s still has the room, and a friend joins it by code', async ({ browser, baseURL }) => {
  test.setTimeout(150_000);
  const host = await behindProxy(browser, baseURL!);
  const friend = await open(browser);
  try {
    const code = await roomCode(host.page);
    // The code shows before the server has answered; a player needs seconds to copy it, the test does not.
    await expect.poll(async () => (await friend.request.get('/api/rooms')).text()).toContain(code);
    await host.lose(40_000);
    await typeCode(friend, code);
    await friend.getByTestId('lobby-join-submit-btn').click();
    await expect(friend.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    // The host comes back to the same room, still its host, and sees the friend.
    await expect(host.page.getByTestId('lobby-start-online-btn')).toBeVisible();
    await expect(host.page.getByTestId('lobby-seat-filled-2')).toBeVisible({ timeout: 40_000 });
    await expect(host.page.getByText('Lỗi kết nối máy chủ phòng chơi.')).toBeHidden();
    await expect(host.page.getByTestId('lobby-room-code')).toHaveText(code);
  } finally {
    await friend.context().close();
    await host.close();
  }
});

test('An expired sign-in says so, starts a clean guest and offers to sign in again', async ({ browser }) => {
  const page = await open(browser, {
    token: 'expired-token',
    user: { id: 'acc_old', name: 'Chị Hết Hạn', avatar: '🦊', elo: 1777, provider: 'account', handle: 'het_han', matchesPlayed: 9, wins: 5 },
  });
  try {
    const notice = page.getByTestId('room-status-notice');
    await expect(notice).toContainText('Phiên đăng nhập đã hết hạn.');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('werewolf_user') || '{}'));
    expect([saved.provider, saved.id.startsWith('usr_'), saved.avatar, saved.elo, saved.matchesPlayed, saved.wins]).toEqual(['guest', true, '🐺', 1620, 0, 0]);
    await page.waitForTimeout(7000); // other notices leave by themselves after 6.5 s
    await page.screenshot({ path: 'test-results/session-expired.png' });
    await notice.getByTestId('room-status-action').click();
    await expect(page.getByTestId('account-auth-modal')).toBeVisible();
    await expect(page.getByTestId('login-username-input')).toBeVisible();
    await expect(notice).toBeHidden();
  } finally {
    await page.context().close();
  }
});

test('Expired sign-in: signing in by another button clears the line, and a 401 history ends the session too', async ({ browser, request }) => {
  const { token, user } = await register(request, 'hetphien');
  const page = await open(browser, { token, user });
  try {
    const notice = page.getByTestId('room-status-notice');
    await page.route('**/api/matches/history**', (r) => r.fulfill({ status: 401, json: { ok: false } }));
    await page.getByTestId('title-menu-btn').click();
    await page.getByTestId('menu-history-btn').click();
    await expect(notice).toContainText('đã hết hạn');
    await page.keyboard.press('Escape');

    await account(page);
    await page.getByTestId('account-tab-login').click();
    await page.getByTestId('login-username-input').fill((user as { handle: string }).handle);
    await page.getByTestId('login-password-input').fill('mat-khau-123');
    await page.getByTestId('login-submit-btn').click();
    await expect(page.getByTestId('account-auth-modal')).toBeHidden();
    await expect(notice).toBeHidden();
  } finally {
    await page.context().close();
  }
});

test('A room server that never answers leaves one thing on screen: the error and its retry', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  try {
    await page.addInitScript({ path: 'e2e/quiet-audio.js' });
    let answering = false;
    await page.routeWebSocket(/\/ws(\?|$)/, (ws) => { if (answering) ws.connectToServer(); });
    await page.route('**/api/rooms**', (route) => (answering ? route.continue() : route.abort()));
    await page.goto('/');
    await page.getByTestId('title-play-online-btn').click();
    const lobby = page.getByTestId('room-lobby-modal');
    await expect(lobby.getByTestId('lobby-connect-timeout-banner')).toBeVisible({ timeout: 20_000 });
    await expect(lobby.getByTestId('lobby-room-code')).toHaveCount(0);
    await expect(lobby.locator('[data-testid^="lobby-seat-"]')).toHaveCount(0);
    await expect(lobby.getByText(/Đang đồng bộ|Đang kết nối|Đang nối/)).toHaveCount(0);
    // still dead after a retry: the error and its retry come back ten seconds later
    await lobby.getByRole('button', { name: 'Thử lại' }).click();
    await expect(lobby.getByTestId('lobby-connect-timeout-banner')).toHaveCount(0);
    await expect(lobby.getByTestId('lobby-connect-timeout-banner')).toBeVisible({ timeout: 20_000 });
    await expect(lobby.getByTestId('lobby-room-code')).toHaveCount(0);
    answering = true;
    await lobby.getByRole('button', { name: 'Thử lại' }).click();
    await expect(lobby.getByTestId('lobby-room-code')).toBeVisible({ timeout: 20_000 });
    await expect(lobby.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  } finally {
    await page.context().close();
  }
});

// Hanged with the app in the background: the board is up as soon as they look, without waiting for another update.
test('death news that arrived while the page was hidden is up at once on looking, and only once', async ({ browser }) => {
  const host = await open(browser);
  const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  try {
    await guest.addInitScript({ path: 'e2e/quiet-audio.js' });
    await guest.addInitScript(() => {
      let hidden = false;
      Object.defineProperty(document, 'hidden', { get: () => hidden });
      (window as unknown as { hide: (h: boolean) => void }).hide = (h) => {
        hidden = h;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const hide = (h: boolean) => guest.evaluate((v) => (window as unknown as { hide: (h: boolean) => void }).hide(v), h);
    // the server's next view says the guest was hanged; nothing after it gets through
    let news: 'no' | 'next' | 'sent' = 'no';
    await guest.routeWebSocket(/\/ws(\?|$)/, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((raw) => {
        if (news === 'sent') return;
        if (news === 'no') return ws.send(raw);
        const told = JSON.stringify(JSON.parse(String(raw)), (_key, v) =>
          v && typeof v.matchId === 'string' && Array.isArray(v.players)
            ? { ...v, myDeathNews: { id: 'late-news', kind: 'dusk', round: 1, badge: '', headline: 'Bạn bị treo cổ', gmQuote: '', spokenNarration: '', chatMessageText: '', dayBarSummary: '', victims: [], publicEvents: [], privateNotice: null, aliveCount: 7, totalCount: 8, ctaLabel: 'Tiếp tục', isHumanDead: true } }
            : v
        );
        if (told.includes('late-news')) news = 'sent';
        ws.send(told);
      });
    });
    await guest.goto('/');
    const code = await roomCode(host);
    await typeCode(guest, code);
    await guest.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeAttached();
    await host.getByTestId('lobby-fill-bots-btn').click();
    await host.getByTestId('lobby-start-online-btn').click();
    await guest.getByTestId('role-card').click({ timeout: 30_000 });
    await guest.getByTestId('role-card-enter-match-btn').click();
    await hide(true);
    news = 'next';
    await host.getByTestId('role-card').click({ timeout: 30_000 });
    await host.getByTestId('role-card-enter-match-btn').click(); // the gate opens: a new view reaches the guest
    await expect.poll(() => news).toBe('sent');
    await expect(guest.getByTestId('gm-announcement-overlay')).toHaveCount(0); // not while nobody looks
    await hide(false);
    await expect(guest.getByTestId('gm-announcement-overlay')).toBeVisible({ timeout: 3000 });
    await guest.getByTestId('gm-announcement-continue-btn').click();
    await hide(true);
    await hide(false);
    await guest.waitForTimeout(1500);
    await expect(guest.getByTestId('gm-announcement-overlay')).toHaveCount(0);
  } finally {
    await host.context().close();
    await guest.context().close();
  }
});
