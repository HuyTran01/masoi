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
