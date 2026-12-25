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

test('nothing that is typed into makes the page zoom, and Send keeps the keyboard up', async ({ browser }) => {
  const { page } = await open(browser);
  // The waiting room has its chat only after a match, while somebody is still on the result screen: say there is one.
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((raw) => {
      const data = JSON.parse(String(raw));
      if (data.room?.participants) data.room.reviewing = ['usr_still_reading'];
      ws.send(JSON.stringify(data));
    });
  });
  await page.reload();
  await page.getByTestId('title-play-online-btn').tap();
  await expect(page.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  await page.getByTestId('lobby-chat-btn').tap();
  const field = page.getByTestId('lobby-chat-input');
  await field.tap();
  expect.soft(await smallFields(page), 'waiting room').toEqual([]);
  await field.fill('chào làng');
  await page.getByTestId('lobby-chat-send-btn').tap();
  await expect(field).toHaveValue('');
  await expect.soft(field, 'a button that takes the focus closes the phone keyboard').toBeFocused();
  await page.context().close();
});

test('nothing at the moderator table makes the page zoom either', async ({ browser }) => {
  const { page } = await open(browser);
  await page.getByTestId('title-play-gm-btn').tap();
  await page.getByTestId('lobby-open-gm-panel-btn').tap();
  await expect(page.getByTestId('gm-host-room-code')).toBeVisible();
  expect.soft(await smallFields(page), 'moderator table').toEqual([]);
  await page.getByTestId('gm-menu-btn').tap();
  await page.getByTestId('gm-mode-physical-cards-btn').tap();
  if (!(await page.getByTestId('gm-seat-card-1').isVisible())) await page.getByTestId('gm-player-list-toggle').tap();
  await expect(page.getByTestId('gm-seat-card-1')).toBeVisible();
  expect.soft(await smallFields(page), 'moderator seats').toEqual([]);
  await page.context().close();
});

test('the notch covers nothing at the moderator table held sideways', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be given safe-area insets');
  const { page } = await open(browser);
  await page.setViewportSize({ width: 844, height: 342 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21 } });
  await page.reload();
  await page.getByTestId('title-play-gm-btn').tap();
  await page.getByTestId('lobby-open-gm-panel-btn').tap();
  await expect(page.getByTestId('gm-host-room-code')).toBeVisible();
  const outside = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid=gm-host-standalone-shell] :is(button,input,select)')]
        .map((e) => [e, e.getBoundingClientRect()] as const)
        .filter(([, r]) => r.width && (r.left < 46 || r.right > innerWidth - 46))
        .map(([e, r]) => `${e.getAttribute('aria-label') ?? e.textContent?.trim()} ${Math.round(r.left)}..${Math.round(r.right)}`),
    );
  await expect.poll(outside).toEqual([]);
  await page.context().close();
});

test('the 3D village comes back after Safari takes the graphics context a second time', async ({ browser }) => {
  const { page } = await open(browser);
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();
  const village = page.getByTestId('village-3d-canvas').locator('canvas');
  await expect(village).toBeVisible();
  for (const round of [1, 2]) {
    await page.waitForTimeout(11_000); // apart in time, as two app switches are: not a context that dies at once
    await village.evaluate((c: HTMLCanvasElement) => {
      (window as unknown as { __old: HTMLCanvasElement }).__old = c;
      (c.getContext('webgl2') ?? c.getContext('webgl'))!.getExtension('WEBGL_lose_context')!.loseContext();
    });
    await expect.poll(() => village.evaluate((c) => c !== (window as unknown as { __old: Element }).__old), { message: `loss ${round}`, timeout: 10_000 }).toBe(true);
    await expect(page.getByTestId('village-2d-fallback'), `loss ${round}`).toHaveCount(0);
  }
  await page.context().close();
});
