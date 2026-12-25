// What Safari on an iPhone does differently from the desktop the other specs run on.
import { test, expect, type Browser, type Page } from '@playwright/test';

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };

async function open(browser: Browser, init?: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(PHONE);
  await context.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  return { page, errors };
}

/** Under 16px iOS Safari zooms the whole page in on focus and stays there. */
const smallFields = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>('input,select,textarea')]
      .filter((e) => e.getClientRects().length && !/checkbox|radio|range|file|hidden/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16)
      .map((e) => `${e.tagName} ${e.getAttribute('aria-label') ?? e.dataset.testid} ${getComputedStyle(e).fontSize}`),
  );

test('with all cookies blocked (every storage access throws) signing up does not crash the game', async ({ browser }) => {
  const { page, errors } = await open(
    browser,
    `for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { get() { throw new DOMException('blocked', 'SecurityError'); } });`,
  );
  await page.getByTestId('title-login-account-btn').tap();
  await page.getByTestId('account-tab-register').tap();
  await page.getByTestId('register-username-input').fill(`ios${Date.now().toString(36)}`);
  await page.getByTestId('register-displayname-input').fill('Máy Khoá');
  await page.getByTestId('register-password-input').fill('matkhau-thu-9182');
  await page.getByTestId('register-confirm-input').fill('matkhau-thu-9182');
  const registered = page.waitForResponse((r) => r.url().endsWith('/api/accounts/register'));
  await page.getByTestId('register-submit-btn').tap();
  expect((await registered).ok()).toBe(true);
  await expect(page.getByTestId('account-auth-modal')).toBeHidden();
  await expect(page.getByTestId('title-profile-btn')).toContainText('Máy Khoá');
  await page.getByTestId('title-play-online-btn').tap();
  await expect(page.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  expect(errors).toEqual([]);
  await page.context().close();
});

