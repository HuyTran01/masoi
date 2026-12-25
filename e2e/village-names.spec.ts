import { test, expect, type Browser, type Page } from '@playwright/test';
import { VILLAGE_NAMES, isVillageName, readsAlike } from '../src/game/villageNames';

async function open(browser: Browser, url = '/', store: Record<string, string> = {}, size = { width: 390, height: 844 }): Promise<Page> {
  const context = await browser.newContext({ viewport: size });
  await context.addInitScript({ path: 'e2e/quiet-audio.js' });
  await context.addInitScript((entries) => {
    if (sessionStorage.getItem('seeded')) return; // a reload must keep what the app wrote since
    sessionStorage.setItem('seeded', '1');
    for (const [k, v] of entries) localStorage.setItem(k, v);
  }, Object.entries(store));
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

const shownName = (page: Page) => page.getByTestId('title-profile-btn').locator('span.truncate').first().innerText();
/** Closing a sheet steps history back: a reload sent before that lands is aborted. */
const settled = async (page: Page) => {
  await expect(page.getByTestId('account-auth-modal')).toHaveCount(0);
  await page.waitForTimeout(500);
};

test('two new guests meet in a room under two village names; an old numbered guest is renamed', async ({ browser }) => {
  const a = await open(browser);
  // Saved by an earlier version: the app made this name up, so it is replaced.
  const b = await open(browser, '/', { werewolf_user: JSON.stringify({ name: 'Khách 846', provider: 'guest', handle: '' }) });
  const [first, second] = [await shownName(a), await shownName(b)];
  expect(isVillageName(first), first).toBe(true);
  expect(isVillageName(second), second).toBe(true);

  await a.getByTestId('title-play-online-btn').click();
  await expect(a.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  const code = (await a.getByTestId('lobby-room-code').innerText()).trim();
  // The second guest drew the very same name before walking in.
  const c = await open(browser, '/', {});
  await c.evaluate((name) => sessionStorage.setItem('werewolf_guest_name', name), first);
  await c.goto(`/?join=${code}`);
  await expect(c.getByTestId('lobby-leave-room-btn')).toBeVisible();
  await b.goto(`/?join=${code}`);
  await expect(b.getByTestId('lobby-leave-room-btn')).toBeVisible();
  await expect(a.getByTestId('lobby-seat-filled-3').first()).toBeVisible();
  // My own seat reads "Bạn", so the host's list names the two others.
  const others = async () => {
    const text = await a.locator('[data-testid^="lobby-seat-filled-"]').allInnerTexts();
    return VILLAGE_NAMES.filter((n) => text.some((t) => t.split('\n').some((line) => line.trim() === n)));
  };
  await expect.poll(async () => (await others()).length).toBe(2);
  const names = [first, ...(await others())];
  expect(names.every((x, i) => names.every((y, j) => i === j || !readsAlike(x, y))), names.join(', ')).toBe(true);
  await a.screenshot({ path: 'test-results/village-names-room.png' });
  for (const p of [a, b, c]) await p.context().close();
});

test('a name drawn while waiting reaches every machine, and a reload keeps it', async ({ browser }) => {
  const host = await open(browser, '/', {}, { width: 1280, height: 800 });
  await host.getByTestId('title-play-online-btn').click();
  await expect(host.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
  const guest = await open(browser, `/?join=${code}`);
  await expect(guest.getByTestId('lobby-leave-room-btn')).toBeVisible();
  const seen = host.getByTestId('lobby-seat-filled-2').first();
  await expect(seen).toBeVisible();

  // Fold the waiting room (the chair is kept), draw another name from Home.
  await guest.keyboard.press('Escape');
  await expect(guest.getByTestId('room-lobby-modal')).toBeHidden();
  const before = await shownName(guest);
  await expect(seen).toContainText(before);
  await guest.getByTestId('title-profile-btn').click();
  await guest.getByTestId('roll-name-btn').click();
  const drawn = await guest.getByTestId('profile-name-input').inputValue();
  await guest.getByTestId('profile-save-btn').click();
  await expect(seen).toContainText(drawn);
  await settled(guest);
  await guest.reload();
  // The reload walks back into the waiting room, which hides Home's name on a phone: read it anyway.
  await expect(guest.getByTestId('title-profile-btn')).toContainText(drawn);
  await expect(seen).toContainText(drawn);
  for (const p of [host, guest]) await p.context().close();
});

for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`the die in the name box draws another name that stays after a reload (${size.width})`, async ({ browser }) => {
    const page = await open(browser, '/', {}, size);
    const before = await shownName(page);
    await page.screenshot({ path: `test-results/village-names-title-${size.width}.png` });
    await page.getByTestId('title-profile-btn').click();
    const box = page.getByTestId('profile-name-input');
    await expect(box).toHaveValue(before);
    await page.getByTestId('roll-name-btn').click();
    await expect(box).not.toHaveValue(before);
    const drawn = await box.inputValue();
    expect(isVillageName(drawn), drawn).toBe(true);
    await page.screenshot({ path: `test-results/village-names-die-${size.width}.png` });
    await page.getByTestId('profile-save-btn').click();
    await expect.poll(() => shownName(page)).toBe(drawn);
    await settled(page);
    await page.reload();
    await expect.poll(() => shownName(page)).toBe(drawn);

    // A typed name is the player's: it stays.
    await page.getByTestId('title-profile-btn').click();
    await box.fill('Huy Thật');
    await page.getByTestId('profile-save-btn').click();
    await settled(page);
    await page.reload();
    await expect.poll(() => shownName(page)).toBe('Huy Thật');
    await page.getByTestId('title-login-account-btn').click();
    await expect(page.getByTestId('login-username-input')).toBeVisible();
    await page.context().close();
  });
}

test('a phone at the Game Master table comes with a village name and can draw another', async ({ browser }) => {
  const host = await open(browser, '/', {}, { width: 1280, height: 800 });
  await host.getByTestId('title-play-gm-btn').click();
  await host.getByTestId('lobby-open-gm-panel-btn').click();
  await expect(host.getByTestId('gm-host-room-code')).toBeVisible();
  const code = (await host.getByTestId('gm-host-room-code').innerText()).match(/GM-\d+/)![0];
  await host.screenshot({ path: 'test-results/village-names-gm-table.png' });

  const phone = await open(browser, `/?gm=${code}`);
  const box = phone.getByTestId('gm-player-name-input');
  const before = await box.inputValue();
  expect(isVillageName(before), before).toBe(true);
  await phone.getByTestId('roll-name-btn').click();
  await expect(box).not.toHaveValue(before);
  const drawn = await box.inputValue();
  await phone.screenshot({ path: 'test-results/village-names-gm-phone.png' });
  await phone.getByTestId('gm-player-join-btn').click();
  await expect(phone.getByTestId('gm-player-seat-name')).toContainText(drawn);
  for (const p of [host, phone]) await p.context().close();
});

test('a long name is read whole on a sideways phone, where the top row has room for it', async ({ browser }) => {
  const name = 'Trưởng Thôn Nguyễn Thị Phương Quỳnh Anh'; // 39 of the 40 a name may have
  const page = await open(browser, '/', { werewolf_user: JSON.stringify({ name, provider: 'guest', handle: '' }) }, { width: 844, height: 390 });
  const label = page.getByTestId('title-profile-btn').locator('span.truncate').first();
  await expect(label).toHaveText(name);
  expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.context().close();
});

test('a ten-letter name without a space is never broken in two in the waiting room on a narrow phone', async ({ browser }) => {
  const host = await open(browser, '/', {}, { width: 360, height: 740 });
  await host.evaluate(() => sessionStorage.setItem('werewolf_guest_name', 'Nguyễnhoàn'));
  await host.reload();
  await host.getByTestId('title-play-online-btn').click();
  const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
  const guest = await open(browser, `/?join=${code}`, { werewolf_lang: 'en' }, { width: 360, height: 740 });
  await expect(guest.getByTestId('lobby-seat-filled-2').first()).toBeVisible();
  for (const page of [host, guest]) {
    // every word of the room's title and of the seat names stays on one line
    const broken = () =>
      page.getByTestId('room-lobby-modal').locator('h3 > span, h3, [data-testid^="lobby-seat-filled-"] span[title]').evaluateAll((els) =>
        els.flatMap((el) => {
          const found: string[] = [];
          for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            for (const m of (node as Text).data.matchAll(/\S+/g)) {
              const r = document.createRange();
              r.setStart(node, m.index);
              r.setEnd(node, m.index + m[0].length);
              if (r.getClientRects().length > 1) found.push(`${m[0]} ${getComputedStyle(el).fontSize} in ${el.clientWidth}px`);
            }
          }
          return found;
        })
      );
    await expect.poll(broken).toEqual([]);
  }
  for (const p of [host, guest]) await p.context().close();
});
