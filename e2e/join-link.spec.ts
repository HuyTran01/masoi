import { test, expect, type Browser, type Page } from '@playwright/test';

const PHONE = { width: 390, height: 844 };
const ZALO = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo iOS/501';

async function open(browser: Browser, url = '/', opts: Parameters<Browser['newContext']>[0] = {}): Promise<Page> {
  const context = await browser.newContext({ viewport: PHONE, ...opts });
  await context.addInitScript({ path: 'e2e/quiet-audio.js' });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

/** A room of the host's own, and the message its "send code" button hands to the phone. */
async function hostAndSend(browser: Browser): Promise<{ host: Page; code: string; link: string }> {
  const host = await open(browser, '/', { viewport: { width: 1280, height: 800 } });
  await host.evaluate(() => {
    (navigator as any).share = async (data: { text: string }) => void ((window as any).__sent = data.text);
  });
  await host.getByTestId('title-play-online-btn').click();
  await expect(host.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
  await host.getByTestId('lobby-share-code-btn').click();
  const text = await host.evaluate(() => (window as any).__sent as string);
  expect(text).toContain(` ${code} `);
  const link = text.match(/https?:\/\/\S+/)![0];
  return { host, code, link };
}

const seatedIn = async (page: Page, code: string) => {
  await expect(page.getByTestId('lobby-room-code')).toHaveText(code);
  await expect(page.getByTestId('lobby-leave-room-btn')).toBeVisible();
  // the tab remembers its seat a moment after showing it, and a link followed before that walks straight past the question
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('werewolf_active_online_room'))).toBe(code);
};

test('a brand new player opens the sent message and sits down in that room', async ({ browser }) => {
  const { host, code, link } = await hostAndSend(browser);
  const guest = await open(browser, link, { userAgent: ZALO, isMobile: true, hasTouch: true });

  await seatedIn(guest, code);
  await expect(host.getByTestId('lobby-seat-filled-2').first()).toBeVisible();
  expect(new URL(guest.url()).search, 'the link is gone from the address bar').toBe('');

  // Back folds the room and keeps the chair; it does not walk the link again.
  await guest.goBack();
  await expect(guest.getByTestId('title-room-seat')).toBeVisible();
  expect(new URL(guest.url()).search).toBe('');

  // A reload takes the chair back; after leaving, a reload stays out.
  await guest.reload();
  await seatedIn(guest, code);
  await guest.getByTestId('lobby-leave-room-btn').click();
  await expect(guest.getByTestId('lobby-join-code-input')).toBeVisible();
  await expect.poll(() => guest.evaluate(() => sessionStorage.getItem('werewolf_active_online_room'))).toBeNull();
  await guest.reload();
  await expect(guest.getByTestId('title-play-online-btn')).toBeVisible();
  await expect(guest.getByTestId('lobby-room-code')).toHaveCount(0);

  await host.context().close();
  await guest.context().close();
});

test('a link that cannot be honoured says why, and a second tab does not take a second chair', async ({ browser }) => {
  const { host, code, link } = await hostAndSend(browser);

  const lost = await open(browser, '/?join=ONL-0001');
  await expect(lost.getByText('Không tìm thấy phòng ONL-0001')).toBeVisible();
  await expect(lost.getByTestId('lobby-join-code-input')).toHaveValue('ONL-0001');

  const second = await host.context().newPage();
  await second.goto(link);
  await expect(second.getByTestId('room-status-notice')).toContainText(`Phòng ${code} đang mở ở một tab khác`);
  await expect(second.getByTestId('lobby-room-code')).toHaveCount(0);

  await lost.context().close();
  await host.context().close();
});

test('somebody already seated is asked before the link moves them', async ({ browser }) => {
  const first = await hostAndSend(browser);
  const next = await hostAndSend(browser);
  const guest = await open(browser, first.link);
  await seatedIn(guest, first.code);

  // The same tab follows another invite: the chair it holds is kept until the player says otherwise.
  await guest.goto(next.link);
  const notice = guest.getByTestId('room-status-notice');
  await expect(notice).toContainText(first.code);
  await seatedIn(guest, first.code);
  await notice.getByTestId('room-status-action').click();
  await seatedIn(guest, next.code);
  await expect(next.host.getByTestId('lobby-seat-filled-2').first()).toBeVisible();
  await expect(first.host.getByTestId('lobby-seat-filled-2')).toHaveCount(0);

  // The old room is gone by the time the link arrives: no question, straight into the new one.
  await next.host.getByTestId('lobby-leave-room-btn').click();
  await guest.getByTestId('lobby-leave-room-btn').click();
  await guest.goto(first.link);
  await seatedIn(guest, first.code);

  await first.host.context().close();
  await next.host.context().close();
  await guest.context().close();
});
