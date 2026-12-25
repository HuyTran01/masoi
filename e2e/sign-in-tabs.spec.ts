import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { newAccount } from './account';

// Two tabs of one browser share the sign-in: what one does with it must not be undone by the other.
const PASSWORD = 'mat-khau-tab-77';

async function browserWithTwoTabs(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript({ path: 'e2e/quiet-audio.js' });
  const open = async () => {
    const page = await context.newPage();
    await page.goto('/');
    return page;
  };
  return { context, a: await open(), b: await open() };
}

async function signIn(context: BrowserContext, tab: Awaited<ReturnType<BrowserContext['newPage']>>) {
  const username = `tab${Date.now().toString(36)}`;
  await newAccount(context.request, { username, password: PASSWORD, displayName: 'Hai Tab' });
  await tab.getByTestId('title-login-account-btn').click();
  await tab.getByTestId('login-username-input').fill(username);
  await tab.getByTestId('login-password-input').fill(PASSWORD);
  await expect(async () => {
    await tab.getByTestId('login-submit-btn').click({ timeout: 1_000 }).catch(() => {}); // refused while over the limit: again
    await expect(tab.getByTestId('title-profile-btn')).toContainText('Hai Tab', { timeout: 3_000 });
  }).toPass({ timeout: 75_000 });
}

const token = (tab: { evaluate: (f: () => string | null) => Promise<string | null> }) => tab.evaluate(() => localStorage.getItem('werewolf_auth_token'));

test('a guest tab saving its profile keeps the sign-in made in another tab', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    // Tab A sits in a waiting room, folded: it stays the guest it sat down as.
    await a.getByTestId('title-play-online-btn').click();
    await expect(a.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await a.keyboard.press('Escape');
    await signIn(context, b);
    await a.getByTestId('title-profile-btn').click();
    await a.getByTestId('profile-save-btn').click();
    await expect(a.getByTestId('account-auth-modal')).toHaveCount(0);
    expect(await token(a)).toBeTruthy();
    // Its chair given back, the tab goes with the account.
    await expect(a.getByTestId('title-profile-btn')).not.toContainText('Hai Tab');
    await a.getByTestId('title-play-online-btn').click();
    await a.getByTestId('lobby-leave-room-btn').click();
    await a.keyboard.press('Escape'); // leaving shows the join form; close it
    await expect(a.getByTestId('title-profile-btn')).toContainText('Hai Tab');
  } finally {
    await context.close();
  }
});

test('signing out in one tab signs the other one out too, and it does not come back', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await signIn(context, b);
    // The other tab follows the sign-in…
    await expect(a.getByTestId('title-profile-btn')).toContainText('Hai Tab');
    await b.getByTestId('title-profile-btn').click();
    await b.getByRole('button', { name: 'Đăng Xuất', exact: true }).click();
    await expect(b.getByTestId('title-login-account-btn')).toBeVisible();
    // …and the sign-out.
    await expect(a.getByTestId('title-login-account-btn')).toBeVisible();
    await expect(a.getByTestId('title-profile-btn')).not.toContainText('Hai Tab');
    await a.getByTestId('title-profile-btn').click();
    await a.getByTestId('profile-save-btn').click();
    expect(await token(a)).toBeNull();
  } finally {
    await context.close();
  }
});

test('signed out from another device, both tabs of this browser say why', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await signIn(context, b);
    await expect(a.getByTestId('title-profile-btn')).toContainText('Hai Tab');
    const res = await context.request.post('/api/accounts/logout-all', { headers: { authorization: `Bearer ${await token(a)}` } });
    expect(res.ok()).toBe(true);
    for (const tab of [a, b]) await expect(tab.getByTestId('room-status-notice')).toContainText('đăng xuất mọi thiết bị');
  } finally {
    await context.close();
  }
});

test('another account signed in over this one is followed, not signed out', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await signIn(context, b);
    await expect(a.getByTestId('title-profile-btn')).toContainText('Hai Tab');
    const next = await newAccount(context.request, { username: `two${Date.now().toString(36)}`, password: PASSWORD, displayName: 'Nguoi Khac' });
    // As a sign-in in tab B writes it: straight over the old token.
    await b.evaluate((t) => localStorage.setItem('werewolf_auth_token', t), next.token as string);
    await expect(a.getByTestId('title-profile-btn')).toContainText('Nguoi Khac');
    await a.getByTestId('title-menu-btn').click();
    await a.getByTestId('title-friends-btn').click();
    await expect(a.getByTestId('friends-modal')).toBeVisible();
    expect(await token(a)).toBe(next.token);
  } finally {
    await context.close();
  }
});

test('two accounts in one browser: the older tab keeps its chair and asks as itself', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await signIn(context, a);
    await a.getByTestId('title-play-online-btn').click();
    await expect(a.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await a.keyboard.press('Escape'); // folded: the chair is kept
    const next = await newAccount(context.request, { username: `two${Date.now().toString(36)}`, password: PASSWORD, displayName: 'Nguoi Khac' });
    await b.evaluate((t) => localStorage.setItem('werewolf_auth_token', t), next.token as string);
    const history = a.waitForResponse((res) => res.url().includes('/api/matches/history'));
    await a.getByTestId('title-menu-btn').click();
    await a.getByTestId('menu-history-btn').click();
    expect((await history).status()).toBe(200);
    await expect(a.getByTestId('title-profile-btn')).toContainText('Hai Tab');
    expect(await token(a)).toBe(next.token);
  } finally {
    await context.close();
  }
});

test('signing out leaves another account signed in over this tab where it is', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await signIn(context, a);
    await a.getByTestId('title-play-online-btn').click();
    await expect(a.getByTestId('lobby-leave-room-btn')).toBeVisible();
    await a.keyboard.press('Escape'); // folded: the tab keeps its own sign-in while it holds the chair
    const next = await newAccount(context.request, { username: `two${Date.now().toString(36)}`, password: PASSWORD, displayName: 'Nguoi Khac' });
    await b.evaluate((t) => localStorage.setItem('werewolf_auth_token', t), next.token as string);
    await a.getByTestId('title-profile-btn').click();
    await a.getByRole('button', { name: 'Đăng Xuất', exact: true }).click();
    await expect(a.getByTestId('title-login-account-btn')).toBeVisible();
    expect(await token(a)).toBe(next.token);
  } finally {
    await context.close();
  }
});

test('a reload that finds another account\'s token under this profile signs nobody out', async ({ browser }) => {
  const { context, a, b } = await browserWithTwoTabs(browser);
  try {
    await b.close();
    await signIn(context, a);
    const next = await newAccount(context.request, { username: `two${Date.now().toString(36)}`, password: PASSWORD, displayName: 'Nguoi Khac' });
    await a.evaluate((t) => localStorage.setItem('werewolf_auth_token', t), next.token as string);
    await a.reload();
    await expect(a.getByTestId('title-profile-btn')).toContainText('Nguoi Khac');
    await a.getByTestId('title-menu-btn').click();
    await a.getByTestId('title-friends-btn').click();
    await expect(a.getByTestId('friends-modal')).toBeVisible();
    await expect(a.getByTestId('room-status-notice')).toHaveCount(0);
    expect(await token(a)).toBe(next.token);
  } finally {
    await context.close();
  }
});
