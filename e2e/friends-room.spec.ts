import { test, expect, type APIRequestContext, type Browser } from '@playwright/test';
import { newAccount } from './account';

// Two signed-in friends: what one can see and do while the other holds a waiting-room seat.
const PASSWORD = 'mat-khau-ban-44';

async function register(request: APIRequestContext, name: string) {
  const username = `${name}${Date.now().toString(36)}`;
  const { token, account } = await newAccount(request, { username, password: PASSWORD, displayName: name.toUpperCase() });
  return { token: token as string, id: account.id as string, username, name: account.displayName as string, avatar: account.avatar as string };
}

async function friends(browser: Browser, request: APIRequestContext) {
  const [a, b] = [await register(request, 'bana'), await register(request, 'banb')];
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const asked = await (await request.post('/api/social/friends/request', { headers: auth(a.token), data: { userId: a.id, targetUserId: b.id } })).json();
  await request.post('/api/social/friends/respond', { headers: auth(b.token), data: { userId: b.id, requestId: asked.request.id, decision: 'accept' } });
  const device = async (who: typeof a) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript({ path: 'e2e/quiet-audio.js' });
    await context.addInitScript(({ token, id, name, avatar, username }) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('werewolf_auth_token', token);
      localStorage.setItem('werewolf_user', JSON.stringify({ id, name, avatar, elo: 1620, provider: 'account', handle: username }));
    }, who);
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByTestId('title-profile-btn')).toContainText(who.name);
    return { context, page };
  };
  return { a, b, one: await device(a), two: await device(b) };
}

async function openFriends(page: Awaited<ReturnType<typeof friends>>['one']['page']) {
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('title-friends-btn').click();
  await expect(page.getByTestId('friends-modal')).toBeVisible();
}

test('a folded waiting room still shows to friends, and can still invite them', async ({ browser, request }) => {
  const { a, b, one, two } = await friends(browser, request);
  try {
    await one.page.getByTestId('title-play-online-btn').click();
    await expect(one.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await one.page.keyboard.press('Escape');
    await openFriends(two.page);
    await expect(two.page.getByTestId(`friend-row-${a.id}`).getByRole('button', { name: 'Vào', exact: true })).toBeVisible();
    await openFriends(one.page);
    await one.page.getByTestId(`friend-row-${b.id}`).getByRole('button', { name: 'Mời', exact: true }).click();
    await expect(two.page.getByTestId('incoming-room-invite-toast')).toContainText(a.name);
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

test('an invite goes away once its room has been entered by another way', async ({ browser, request }) => {
  const { a, two, one } = await friends(browser, request);
  try {
    await one.page.getByTestId('title-play-online-btn').click();
    await expect(one.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await openFriends(two.page);
    const join = two.page.getByTestId(`friend-row-${a.id}`).getByRole('button', { name: 'Vào', exact: true });
    await expect(join).toBeVisible();
    await one.page.getByRole('button', { name: /\+ Mời/ }).click();
    await expect(two.page.getByTestId('incoming-room-invite-toast')).toBeVisible();
    await join.click();
    await expect(two.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await expect(two.page.getByTestId('incoming-room-invite-toast')).toHaveCount(0);
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

test('signing out everywhere gives the waiting-room chair back', async ({ browser, request }) => {
  const { one, two } = await friends(browser, request);
  try {
    await two.page.getByTestId('title-play-online-btn').click();
    await expect(two.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
    const code = (await two.page.getByTestId('lobby-room-code').innerText()).trim();
    await one.page.goto(`/?join=${code}`);
    await expect(one.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await expect(two.page.getByTestId('lobby-seat-filled-2').first()).toBeVisible();
    await one.page.keyboard.press('Escape'); // folded: the chair is kept
    await one.page.getByTestId('title-profile-btn').click();
    // A request that never gets through changes nothing: still signed in, still seated.
    await one.page.route('**/api/accounts/logout-all', (route) => route.abort(), { times: 1 });
    await one.page.getByTestId('sign-out-everywhere-btn').click();
    await expect(one.page.getByTestId('account-error-banner')).toBeVisible();
    await expect(two.page.getByTestId('lobby-seat-filled-2').first()).toBeVisible();
    await one.page.getByTestId('sign-out-everywhere-btn').click();
    await expect(one.page.getByTestId('title-login-account-btn')).toBeVisible();
    await expect(two.page.getByTestId('lobby-seat-filled-2')).toHaveCount(0);
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

test('"invited" is about one room: the next room can ask the same friend again', async ({ browser, request }) => {
  const { b, one, two } = await friends(browser, request);
  try {
    const invite = one.page.getByTestId(`friend-row-${b.id}`).getByRole('button', { name: /^(Mời|Đã mời)$/ });
    for (let room = 0; room < 2; room++) {
      await one.page.getByTestId('title-play-online-btn').click();
      await expect(one.page.getByTestId('lobby-leave-room-btn')).toBeVisible();
      await one.page.keyboard.press('Escape');
      await openFriends(one.page);
      await expect(invite).toHaveText('Mời');
      await invite.click();
      await expect(invite).toHaveText('Đã mời');
      await one.page.keyboard.press('Escape');
      await one.page.getByTestId('title-play-online-btn').click();
      await one.page.getByTestId('lobby-leave-room-btn').click();
      await one.page.keyboard.press('Escape'); // leaving shows the join form; close it
      await expect(one.page.getByTestId('title-menu-btn')).toBeVisible();
    }
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

test('a double tap on "accept" accepts one request, and the line about it is put away by tapping it', async ({ browser, request }) => {
  const who = [await register(request, 'bana'), await register(request, 'banb'), await register(request, 'banc')];
  const [me, ...askers] = who;
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  for (const x of askers) await request.post('/api/social/friends/request', { headers: auth(x.token), data: { userId: x.id, targetUserId: me.id } });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await context.addInitScript({ path: 'e2e/quiet-audio.js' });
    await context.addInitScript(({ token, id, name, avatar, username }) => {
      localStorage.setItem('werewolf_auth_token', token);
      localStorage.setItem('werewolf_user', JSON.stringify({ id, name, avatar, elo: 1620, provider: 'account', handle: username }));
    }, me);
    const page = await context.newPage();
    await page.route('**/api/social/friends/respond', async (route) => {
      await new Promise((r) => setTimeout(r, 100));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByTestId('title-profile-btn')).toContainText(me.name);
    await openFriends(page);
    await page.getByTestId('friends-tab-requests').click();
    const accept = page.getByTestId('friends-modal').getByRole('button', { name: 'Nhận', exact: true });
    await expect(accept).toHaveCount(2);
    await page.waitForTimeout(600); // the sheet has finished sliding
    const box = (await accept.first().boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await page.waitForTimeout(1500);
    await expect(accept).toHaveCount(1);
    const line = page.getByRole('status').filter({ hasText: 'Đã chấp nhận kết bạn!' });
    await line.click({ timeout: 2000 });
    await expect(line).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a friend action that never answers unlocks the list after a while, and says so until it is read', async ({ browser, request }) => {
  const { b, one, two } = await friends(browser, request);
  try {
    await one.page.route('**/api/social/friends/remove', () => new Promise(() => {}));
    await openFriends(one.page);
    const row = one.page.getByTestId(`friend-row-${b.id}`);
    const unfriend = row.getByRole('button', { name: /^Xóa bạn:/ });
    await unfriend.click();
    await row.getByRole('button', { name: 'Xóa bạn', exact: true }).click();
    await expect(unfriend).toBeDisabled();
    await expect(one.page.getByRole('alert').filter({ hasText: 'máy chủ' })).toBeVisible();
    await expect(unfriend).toBeEnabled();
    await one.page.waitForTimeout(6000);
    await expect(one.page.getByRole('alert').filter({ hasText: 'máy chủ' })).toBeVisible();
  } finally {
    await one.context.close();
    await two.context.close();
  }
});

test('a friend action that went through keeps its line when the list cannot be reloaded', async ({ browser, request }) => {
  const { b, one, two } = await friends(browser, request);
  try {
    await openFriends(one.page);
    const row = one.page.getByTestId(`friend-row-${b.id}`);
    await row.getByRole('button', { name: /^Xóa bạn:/ }).click();
    await one.page.route('**/api/social/overview**', (route) => route.abort());
    await row.getByRole('button', { name: 'Xóa bạn', exact: true }).click();
    await one.page.waitForTimeout(1500);
    await expect(one.page.getByTestId('friends-modal').getByText('Đã xóa khỏi danh sách bạn bè.')).toBeVisible();
    await expect(one.page.getByRole('alert')).toHaveCount(0);
  } finally {
    await one.context.close();
    await two.context.close();
  }
});
