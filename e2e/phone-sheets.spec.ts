import { test, expect, type Browser, type Page } from '@playwright/test';
import { overlaps } from './overlap';

// Phone screens of the chat, the lookup sheet, the emote strip and the menus: what each may cover, and how it is used.
const account = async (page: Page, name: string) => {
  const username = `${name}${Date.now() % 1e8}`;
  const res = await page.request.post('/api/accounts/register', { data: { username, password: 'mat-khau-123', displayName: name.toUpperCase() } });
  const { token, account } = await res.json();
  return { token: token as string, user: { id: account.id, provider: 'account', handle: account.username, name: account.displayName, avatar: account.avatar, elo: account.elo } };
};

const open = async (browser: Browser, width: number, height: number) => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await context.addInitScript(() => {
    localStorage.setItem('werewolf_3d_tour_done', '1');
    localStorage.setItem('werewolf_pref_role', 'werewolf'); // never bitten, so still alive by day
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 180, dayVoteSec: 30 }));
  });
  return context.newPage();
};

const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

test('Solo day on phones: the chat spares the clock, the lookup sheet and the emote strip stay low', async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await open(browser, 390, 844);
  await page.goto('/');
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click();
  await expect
    .poll(async () => {
      if (await page.getByTestId('day-discussion-console').isVisible()) return true;
      // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
      if (await page.getByTestId('active-night-role-console').isVisible()) {
        await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
      }
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-night-btn', 'role-console-confirm-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return false;
    }, { timeout: 90_000, intervals: [500] })
    .toBe(true);
  // the dawn board may still be up
  for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) await page.getByTestId(id).first().click({ timeout: 2000 }).catch(() => {});

  for (const [width, height] of [[390, 844], [844, 390], [667, 375], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    const size = `${width}x${height}`;

    await page.getByTestId('hud-role-list-btn').click();
    await page.waitForTimeout(600);
    const sheet = await box(page, 'agrou-notebook-drawer');
    if (width < 640) expect(sheet.height, size).toBeLessThanOrEqual(height * 0.6 + 1);
    else {
      expect(sheet.x, size).toBeGreaterThanOrEqual(width / 2);
      const dial = await box(page, 'moon-dial');
      expect(dial.x + dial.width, `${size} lookup sheet over the clock`).toBeLessThanOrEqual(sheet.x);
    }
    await page.getByRole('button', { name: 'Đóng nhật ký' }).click();

    await page.getByTestId('toggle-props-popover-btn').click();
    await page.waitForTimeout(600);
    const strip = await box(page, 'agrou-emote-props-popover');
    expect(strip.height, size).toBeLessThanOrEqual(150);
    const tools = await box(page, 'toggle-props-popover-btn');
    expect(strip.y + strip.height, size).toBeLessThanOrEqual(tools.y + 1);
    const { pairs } = await overlaps(page);
    expect(pairs.filter((p) => p.includes('agrou-emote-props-popover') && /dock-player|toggle-|day-discussion-console/.test(p)), size).toEqual([]);
    await page.getByTestId('toggle-props-popover-btn').click();

    if (width >= 640) {
      await page.getByRole('button', { name: 'Chat Làng & Hồn Ma' }).click();
      await page.waitForTimeout(600);
      const chat = await overlaps(page);
      expect(chat.pairs.filter((p) => p.includes('moon-dial') && p.includes('chat-drawer')), size).toEqual([]);
      await page.getByTestId('chat-drawer').getByRole('button', { name: 'Đóng', exact: true }).click();
    }
  }
  // the desktop strip is its narrowest: every emote still takes a finger
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId('toggle-props-popover-btn').click();
  for (const emote of await page.locator('[data-testid^="emote-btn-"]').all()) expect((await emote.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  // The narrow phone: the chat pushes the village up, and the far seats must still clear the clock. A mayor's name is
  // never dropped for lack of room, so make a far seat the mayor: hidden behind the dial is then the only way to fail.
  await page.setViewportSize({ width: 360, height: 740 });
  const mayor = await page.evaluate(() => {
    const match = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    const far = [match.players[4], match.players[3]].find((p) => p.isAlive);
    addEventListener('pagehide', () => sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify({ ...match, mayorId: far.id }))); // after the app's own save on the way out
    return far.name as string;
  });
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
  await page.getByTestId('gm-announcement-continue-btn').first().click({ timeout: 3000 }).catch(() => {});
  await page.getByRole('button', { name: 'Chat Làng & Hồn Ma' }).click();
  await page.waitForTimeout(3000);
  const under = await page.evaluate((name) => {
    const d = document.querySelector('[data-testid="moon-dial"]')!.getBoundingClientRect();
    const plate = [...document.querySelectorAll<HTMLElement>('[data-testid="player-nameplate"]')].find((p) => p.textContent!.includes(name));
    if (!plate || plate.style.display === 'none') return 'not drawn';
    const r = plate.lastElementChild!.getBoundingClientRect();
    return Math.max(0, Math.round(Math.min(r.bottom, d.bottom) - r.top));
  }, mayor);
  expect(under, `px of ${mayor}'s plate under the clock`).toBe(0);
  await page.context().close();
});

test('nothing is cut or wrapped on the narrowest upright and sideways screens', async ({ browser }) => {
  const page = await open(browser, 844, 390);
  await page.goto('/');

  // Game Master on a sideways phone: which way the cards are dealt reads without scrolling.
  await page.getByTestId('title-play-gm-btn').click();
  const footer = (await page.getByTestId('lobby-open-gm-panel-btn').boundingBox())!;
  for (const card of ['lobby-gm-virtual-deck-btn', 'lobby-gm-physical-cards-btn']) {
    const names = await box(page, card);
    expect(names.y + names.height, card).toBeLessThanOrEqual(footer.y);
  }

  // Donate, short screen: the copy icon does not sit on the button's left edge.
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('menu-donate-btn').click();
  await page.waitForTimeout(800); // the sheet slides in
  const copy = await box(page, 'donate-copy');
  const icon = (await page.getByTestId('donate-copy').locator('svg').boundingBox())!;
  expect(icon.x - copy.x).toBeGreaterThanOrEqual(10);

  // The menu at 360: every label on one line, so all the rows are one height.
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  const tops = [];
  for (const id of ['guide-option-tutorial-btn', 'guide-option-rules-btn', 'menu-leaderboard-btn', 'menu-history-btn', 'menu-feedback-btn']) tops.push((await box(page, id)).height);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  await page.context().close();
});

const toDay = async (page: Page) => {
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click();
  await expect
    .poll(async () => {
      if (await page.getByTestId('day-discussion-console').isVisible()) return true;
      // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
      if (await page.getByTestId('active-night-role-console').isVisible()) await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-night-btn', 'role-console-confirm-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return false;
    }, { timeout: 90_000, intervals: [500] })
    .toBe(true);
  for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) await page.getByTestId(id).first().click({ timeout: 2000 }).catch(() => {});
};

test('side drawers on a small tablet: the tabs clear the close button and the dock moves only as far as needed', async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await open(browser, 673, 841);
  await page.goto('/');
  await toDay(page);
  await page.getByTestId('hud-role-list-btn').click();
  await page.waitForTimeout(600);
  const close = (await page.getByRole('button', { name: 'Đóng nhật ký' }).boundingBox())!;
  const tab = (await page.getByTestId('drawer-tab-roles').boundingBox())!;
  expect(tab.x + tab.width, 'last tab under the close button').toBeLessThanOrEqual(close.x);

  await page.setViewportSize({ width: 768, height: 1024 });
  const gap = async (drawer: string) => {
    await page.waitForTimeout(600);
    const dockRight = await page.locator('[data-tour-id="bottom-dock"]').evaluate((el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
    return (await box(page, drawer)).x - dockRight;
  };
  const clear = async (drawer: string) => {
    const g = await gap(drawer);
    expect(g, drawer).toBeLessThanOrEqual(20);
    expect(g, `${drawer}: the dock runs under it`).toBeGreaterThanOrEqual(0);
  };
  await clear('agrou-notebook-drawer');
  await page.getByRole('button', { name: 'Đóng nhật ký' }).click();
  await page.getByRole('button', { name: 'Chat Làng & Hồn Ma' }).click();
  await clear('chat-drawer');

  // Half a laptop screen: beside the drawer the seats take their own row, not one tall column over the role card.
  await page.setViewportSize({ width: 683, height: 630 });
  await page.waitForTimeout(800);
  const covered = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="hud-my-role-btn"]')!.getBoundingClientRect();
    return [...document.querySelectorAll('[data-testid^="dock-player-"]')].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.top < 0 || (r.left < card.right && r.right > card.left && r.top < card.bottom && r.bottom > card.top);
    }).length;
  });
  expect(covered, 'seats off the top or on the role card').toBe(0);
  await page.context().close();
});

test('English emote labels stay inside their tiles on a 360 phone', async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await open(browser, 360, 740);
  await page.addInitScript(() => localStorage.setItem('werewolf_lang', 'en'));
  await page.goto('/');
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click();
  await expect
    .poll(async () => {
      if (await page.getByTestId('day-discussion-console').isVisible()) return true;
      // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
      if (await page.getByTestId('active-night-role-console').isVisible()) await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'blindfold-skip-night-btn', 'role-console-confirm-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return false;
    }, { timeout: 90_000, intervals: [500] })
    .toBe(true);
  for (const id of ['night-death-continue-btn', 'gm-announcement-continue-btn']) await page.getByTestId(id).first().click({ timeout: 2000 }).catch(() => {});
  await page.getByTestId('toggle-props-popover-btn').click();
  const spilled = () => page.locator('[data-testid^="emote-btn-"] span, [data-testid^="prop-btn-"] span').evaluateAll((spans) =>
    spans.filter((s) => s.getBoundingClientRect().width > s.parentElement!.clientWidth).map((s) => s.textContent));
  expect(await spilled()).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 }); // the desktop tiles are the narrowest
  await page.waitForTimeout(600);
  // ("Dance" grazes the frame by a fraction of a pixel; no label may be wider than its whole tile)
  expect(await page.locator('[data-testid^="emote-btn-"] span').evaluateAll((spans) =>
    spans.filter((s) => s.getBoundingClientRect().width > s.parentElement!.getBoundingClientRect().width).map((s) => s.textContent))).toEqual([]);
  await page.context().close();
});

test('English wardrobe: no hat name spills out of its card on a desktop', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('werewolf_lang', 'en'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('open-avatar-locker-btn').click();
  await expect(page.locator('[data-testid^="locker-hat-"]').first()).toBeVisible();
  const spilled = await page.locator('[data-testid^="locker-hat-"] > span:last-of-type').evaluateAll((spans) =>
    spans.filter((s) => s.scrollHeight > s.clientHeight + 1 || s.getBoundingClientRect().bottom > s.parentElement!.getBoundingClientRect().bottom).map((s) => s.textContent));
  expect(spilled).toEqual([]);
});

test('flat village on a phone: the witch dock covers no seat', async ({ browser }) => {
  test.setTimeout(150_000);
  const page = await open(browser, 390, 844);
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_role', 'witch');
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : (get as any).call(this, type, ...rest);
    } as any;
  });
  await page.goto('/');
  for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click();
  await expect
    .poll(async () => {
      const skip = page.getByTestId('blindfold-jump-my-turn-btn');
      if (await skip.isVisible()) await skip.click({ timeout: 800 }).catch(() => {});
      return page.getByTestId('role-console-witch-heal-btn').isVisible();
    }, { timeout: 60_000, intervals: [500] })
    .toBe(true);
  await page.waitForTimeout(1000);
  const dock = await box(page, 'role-console-witch-heal-btn');
  const seats = await page.locator('[data-testid="village-2d-fallback"] button.absolute').all();
  expect(seats.length).toBe(8);
  for (const seat of seats) {
    const b = (await seat.boundingBox())!;
    expect(b.y + b.height, (await seat.textContent()) ?? '').toBeLessThanOrEqual(dock.y);
  }
  await page.context().close();
});

test('menus on a phone: hold to change the table size, tap the code to copy, friends update by themselves', async ({ browser }) => {
  test.setTimeout(150_000);
  let page = await open(browser, 390, 844);
  await page.goto('/');

  await page.getByTestId('toggle-match-settings-btn').click();
  const size = page.getByTestId('custom-player-count-input');
  await size.fill('6');
  await size.press('Enter');
  await page.getByTestId('custom-player-count-inc').click();
  await expect(size).toHaveValue('7'); // one tap, one seat
  // hover() waits for the sheet to stand still and for the button to be what is under the pointer
  await page.getByTestId('custom-player-count-inc').hover();
  await page.mouse.down();
  // held until it gets there: how many steps fit in a fixed 1.6 s depends on the machine
  await expect.poll(async () => Number(await size.inputValue())).toBeGreaterThanOrEqual(14);
  await page.mouse.up();

  await page.goto('/');
  await page.getByTestId('title-play-online-btn').click();
  const code = (await page.getByTestId('lobby-room-code').innerText()).trim();
  await page.getByTestId('lobby-room-code').click();
  await expect(page.getByTestId('room-lobby-modal').getByRole('status').first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);

  // a fresh browser: a reload would bring the waiting room back
  await page.context().close();
  page = await open(browser, 390, 844);
  const me = await account(page, 'xem');
  await page.addInitScript(({ token, user }) => {
    localStorage.setItem('werewolf_auth_token', token);
    localStorage.setItem('werewolf_user', JSON.stringify(user));
  }, me);
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('title-friends-btn').click();
  const presence = page.getByTestId('friends-presence');
  const count = async () => Number((await presence.innerText()).match(/(\d+) người trên máy chủ/)?.[1]);
  await expect(presence).toBeVisible();
  const before = await count();
  const other = await open(browser, 390, 844);
  await other.goto('/');
  await expect.poll(count, { timeout: 25_000 }).toBeGreaterThan(before);
  await other.context().close();
  await expect.poll(count, { timeout: 25_000 }).toBeLessThanOrEqual(before);
  await page.context().close();
});

// A room notice takes the logo's place on a phone, held either way, rather than lying across it.
test('the title logo steps aside for a room notice on a sideways phone too', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.setViewportSize({ width: 750, height: 342 });
  await page.addInitScript(() => localStorage.setItem('werewolf_session_cut', '1')); // this device was signed out elsewhere
  await page.goto('/');
  await expect(page.getByTestId('room-status-notice')).toBeVisible();
  await expect(page.locator('.title-logo')).toHaveCSS('opacity', '0');
});

// An iPhone draws no scrollbar, so the arrow says there is more, from its own strip: it covers no picture or name.
test('the more-below arrow sits under the box it speaks for, not on it', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.setViewportSize({ width: 750, height: 342 });
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('open-avatar-locker-btn').click();
  const arrow = page.getByTestId('scroll-more');
  await expect(arrow).toBeVisible();
  const boxBottom = () => page.locator('.sheet-body').last().evaluate((el) => el.getBoundingClientRect().bottom);
  await expect.poll(async () => (await arrow.boundingBox())!.y - (await boxBottom())).toBeGreaterThanOrEqual(0);
  // at the end of the list it goes, and the list does not jump
  await page.locator('.sheet-body').last().evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(arrow).toBeHidden();
  expect(await page.locator('.sheet-body').last().evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
});
