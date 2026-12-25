import { test, expect, type Browser, type Page } from '@playwright/test';
import { newAccount } from './account';

// The moderator's id changes (sign-in) while the table is held: the table still answers to them.
const PASSWORD = 'mat-khau-gm-88';

async function heldTable(browser: Browser) {
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await context.addInitScript({ path: 'e2e/quiet-audio.js' });
    const page = await context.newPage();
    return { context, page };
  };
  const gm = await open();
  await gm.page.goto('/');
  await gm.page.getByTestId('title-play-gm-btn').click();
  await gm.page.getByTestId('lobby-gm-virtual-deck-btn').click();
  await gm.page.getByTestId('lobby-open-gm-panel-btn').click();
  const code = (await gm.page.getByTestId('gm-host-room-code').innerText()).trim();
  const phone = await open();
  await phone.page.goto(`/?gm=${code}`);
  await phone.page.getByTestId('gm-player-name-input').fill('Lan');
  await phone.page.getByTestId('gm-player-join-btn').click();
  await expect(phone.page.getByTestId('gm-player-seat-name')).toBeVisible();
  await gm.page.getByTestId('gm-start-match-btn').click();
  await expect(phone.page.getByTestId('gm-reveal-my-card-btn')).toBeVisible();
  await gm.page.getByTestId('gm-menu-btn').click();
  await gm.page.getByTestId('gm-exit-to-title-btn').click();
  await expect(gm.page.getByTestId('title-gm-held')).toBeVisible();
  return { gm, phone };
}

/** Back to the table, and what the moderator does there still reaches the phone. */
async function backAndDeal(gm: Page, phone: Page) {
  await gm.getByTestId('title-play-gm-btn').click();
  await gm.getByTestId('gm-menu-btn').click();
  await gm.getByTestId('gm-reset-match-btn').click();
  await gm.getByTestId('gm-confirm-reset-btn').click();
  await expect(phone.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
  await expect(gm.getByTestId('gm-sync-error')).toHaveCount(0);
}

const account = () => ({ username: `gm${Date.now().toString(36)}`, password: PASSWORD, displayName: 'Chu Ban' });

test('another tab signs in: the moderator of the held table is still its moderator', async ({ browser }) => {
  const { gm, phone } = await heldTable(browser);
  try {
    const other = await gm.context.newPage();
    await other.goto('/');
    const { token } = await newAccount(gm.context.request, account());
    await other.evaluate((t) => localStorage.setItem('werewolf_auth_token', t), token);
    await expect(gm.page.getByTestId('title-profile-btn')).toContainText('Chu Ban');
    await backAndDeal(gm.page, phone.page);
  } finally {
    await gm.context.close();
    await phone.context.close();
  }
});

test('the moderator signs in on the title screen and goes back to the table', async ({ browser }) => {
  const { gm, phone } = await heldTable(browser);
  try {
    const data = account();
    await newAccount(gm.context.request, data);
    await gm.page.getByTestId('title-login-account-btn').click();
    await gm.page.getByTestId('login-username-input').fill(data.username);
    await gm.page.getByTestId('login-password-input').fill(PASSWORD);
    await expect(async () => {
      await gm.page.getByTestId('login-submit-btn').click({ timeout: 1_000 }).catch(() => {}); // refused while over the limit: again
      await expect(gm.page.getByTestId('title-profile-btn')).toContainText('Chu Ban', { timeout: 3_000 });
    }).toPass({ timeout: 75_000 });
    await backAndDeal(gm.page, phone.page);
  } finally {
    await gm.context.close();
    await phone.context.close();
  }
});
