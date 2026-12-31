import { test, expect, devices, type Page } from '@playwright/test';

// Android Back closes what is on top and never throws the player out of a room or a match (L6).
test.use({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });

const open = async (page: Page, url = '/') => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('about:blank'); // the page a Back that is not ours returns to
  await page.goto(url);
};
// A person's pace: the guard entry steps back into place a few milliseconds after a Back.
const back = async (page: Page) => {
  await page.waitForTimeout(250);
  await page.goBack();
  // While something is open the app steps back onto its guard entry, and a Back before that leaves the page. A busy
  // machine needs longer than a person's pause; where the app is not holding on, this just runs out.
  await page.waitForFunction(() => Boolean(window.history.state?.masoiBack), undefined, { timeout: 2000 }).catch(() => {});
};
const tap = (page: Page, id: string) => page.getByTestId(id).click();
const menu = async (page: Page, id: string) => {
  await tap(page, 'title-menu-btn');
  await tap(page, id);
};
const atHome = async (page: Page) => {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
};
const startSolo = async (page: Page, role = 'werewolf') => {
  await page.addInitScript((r) => {
    localStorage.setItem('werewolf_pref_role', r);
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 }));
  }, role);
  await open(page);
  await tap(page, 'title-quick-play-ai-btn');
  await tap(page, 'role-card');
  await tap(page, 'role-card-enter-match-btn');
};

test('each title panel: Back closes it and stays on the game', async ({ page }) => {
  await open(page);
  for (const [item, panel] of [
    ['open-avatar-locker-btn', 'agrou-avatar-locker-modal'],
    ['title-friends-btn', 'friends-modal'],
    ['menu-leaderboard-btn', null],
    ['menu-history-btn', null],
    ['guide-option-rules-btn', null],
  ] as const) {
    await menu(page, item);
    await expect(panel ? page.getByTestId(panel) : page.getByRole('dialog').last()).toBeVisible();
    await back(page);
    await atHome(page);
  }
  // The account sheet opens from the profile button, not from the menu.
  await tap(page, 'title-profile-btn');
  await expect(page.getByRole('dialog').last()).toBeVisible();
  await back(page);
  await atHome(page);
  await tap(page, 'title-menu-btn');
  await back(page);
  await atHome(page);
  await tap(page, 'toggle-match-settings-btn');
  await back(page);
  await expect(page.getByTestId('title-match-settings-panel')).toHaveCount(0);
  await atHome(page);
});

test('nothing open on the title: Back belongs to the browser, also after a panel was closed by its X', async ({ page }) => {
  await open(page);
  await menu(page, 'title-friends-btn');
  await page.getByTestId('friends-modal').locator('header button').click();
  await atHome(page);
  await page.waitForTimeout(300);
  await back(page);
  await expect(page).toHaveURL('about:blank');
});

test('Forward after a Back does nothing harmful and the next Back still leaves', async ({ page }) => {
  await open(page);
  await menu(page, 'title-friends-btn');
  await back(page);
  await atHome(page);
  await page.goForward();
  await atHome(page);
  await page.waitForTimeout(300);
  await back(page);
  await expect(page).toHaveURL('about:blank');
});

test('waiting room: Back folds it like the back button and keeps the seat', async ({ page }) => {
  await open(page);
  await tap(page, 'title-play-online-btn');
  const code = (await page.getByTestId('lobby-room-code').innerText()).trim();
  await back(page);
  await expect(page.getByTestId('room-lobby-modal')).toHaveCount(0);
  await tap(page, 'title-play-online-btn');
  await expect(page.getByTestId('lobby-room-code')).toHaveText(code);
});

test('a ?room= card link: Back keeps the card, also after a reload', async ({ page }) => {
  await open(page, '/?room=GM-0000');
  await expect(page.getByTestId('gm-player-standalone-shell')).toBeVisible();
  await page.locator('main').click({ position: { x: 5, y: 5 } }); // a link opened and never touched is the browser's
  for (let i = 0; i < 2; i++) {
    await back(page);
    await expect(page.getByTestId('gm-player-standalone-shell')).toBeVisible();
    await expect(page).toHaveURL(/room=GM-0000/);
    await page.reload();
    await expect(page.getByTestId('gm-player-standalone-shell')).toBeVisible();
  }
  // Leaving by the Home button cleans the address, and the next Back is the browser's.
  await page.getByTestId('gm-exit-to-title-btn').click();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).not.toHaveURL(/room=/);
  await back(page);
  await expect(page).toHaveURL('about:blank');
});

test('Solo match: Back opens the pause sheet, Back closes it, chat and notebook close first', async ({ page }) => {
  await startSolo(page);
  await expect(page.getByTestId('hud-pause-btn')).toBeAttached();
  for (let i = 0; i < 3; i++) {
    await back(page);
    await expect(page.getByTestId('pause-modal')).toBeVisible();
    await back(page);
    await expect(page.getByTestId('pause-modal')).toHaveCount(0);
  }
  await expect(page.getByTestId('title-quick-play-ai-btn')).toHaveCount(0);
});

test('Solo night: the cover stays up under the pause sheet', async ({ page }) => {
  await startSolo(page, 'villager');
  await expect(page.getByTestId('night-blindfold-overlay')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await expect(page.getByTestId('night-blindfold-overlay')).toBeVisible();
});

const toDay = async (page: Page) => {
  await expect
    .poll(async () => {
      if (await page.getByTestId('day-discussion-console').isVisible()) return true;
      // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
      const wolf = page.locator('[data-testid^="dock-player-"]:not([disabled])').last();
      if (await page.getByTestId('active-night-role-console').isVisible()) await wolf.click({ timeout: 800 }).catch(() => {});
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-night-btn', 'role-console-confirm-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return false;
    }, { timeout: 60_000, intervals: [500] })
    .toBe(true);
};

// a sideways phone has the chat's X right over the menu button: the second tap of a double tap must not reach it
test('Solo day: a double tap on the chat X does not raise the pause sheet', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await startSolo(page);
  await toDay(page);
  await page.getByRole('button', { name: 'Chat Làng & Hồn Ma' }).click();
  await page.waitForTimeout(600); // the drawer has slid in: its X is where it stays
  const x = (await page.getByTestId('chat-drawer').locator('header button').last().boundingBox())!;
  await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
  await page.waitForTimeout(200);
  await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
  await page.waitForTimeout(400);
  await expect(page.getByTestId('chat-drawer')).toHaveCount(0);
  await expect(page.getByTestId('pause-modal')).toHaveCount(0);
  // a tap meant for the menu still opens it
  await page.touchscreen.tap(x.x + x.width / 2, x.y + x.height / 2);
  await expect(page.getByTestId('pause-modal')).toBeVisible();
});

test('Solo day: Back closes chat, then the notebook, never the match', async ({ page }) => {
  await startSolo(page);
  await toDay(page);
  for (const button of [page.getByRole('button', { name: 'Chat Làng & Hồn Ma' }), page.getByTestId('hud-role-list-btn')]) {
    await button.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await back(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('day-discussion-console')).toBeVisible();
  }
});

test('reload in a match: the resume offer is there and one Back leaves', async ({ page }) => {
  await startSolo(page);
  await expect(page.getByTestId('hud-pause-btn')).toBeAttached();
  await back(page);
  await back(page);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('resume-match-btn')).toBeVisible();
  await page.waitForTimeout(500);
  await back(page);
  await expect(page).toHaveURL('about:blank');
});

test('Online match: Back opens and closes the pause sheet', async ({ page }) => {
  await open(page);
  await tap(page, 'title-play-online-btn');
  await tap(page, 'lobby-fill-bots-btn');
  await tap(page, 'lobby-start-online-btn');
  await page.getByTestId('role-card').click({ timeout: 20_000 });
  await tap(page, 'role-card-enter-match-btn');
  await back(page);
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('pause-modal')).toHaveCount(0);
  await expect(page.getByTestId('hud-pause-btn')).toBeAttached();
});

// Chrome can skip an entry pushed without a tap. These two cases open with none, so the existing entry must be reused.
const countPushes = (page: Page) =>
  page.addInitScript(() => {
    const push = history.pushState.bind(history);
    history.pushState = (...args: Parameters<History['pushState']>) => {
      (window as unknown as { __pushes: number }).__pushes++;
      push(...args);
    };
    (window as unknown as { __pushes: number }).__pushes = 0;
  });
const pushes = (page: Page) => page.evaluate(() => (window as unknown as { __pushes: number }).__pushes);

test('a folded waiting room whose match starts reuses the guard entry', async ({ page, browser }) => {
  const guestCtx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });
  try {
    const guest = await guestCtx.newPage();
    await countPushes(guest);
    await open(page);
    await tap(page, 'title-play-online-btn');
    const code = (await page.getByTestId('lobby-room-code').innerText()).trim();
    await open(guest);
    await tap(guest, 'title-play-online-btn');
    await tap(guest, 'lobby-subtab-join');
    await guest.getByTestId('lobby-join-code-input').fill(code);
    await tap(guest, 'lobby-join-submit-btn');
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await guest.getByTestId('room-lobby-modal').getByRole('button', { name: 'Quay lại' }).click();
    await expect(guest.getByTestId('room-lobby-modal')).toHaveCount(0);
    await guest.waitForTimeout(500);
    await tap(page, 'lobby-fill-bots-btn');
    await tap(page, 'lobby-start-online-btn');
    await guest.getByTestId('role-card').click({ timeout: 20_000 });
    await tap(guest, 'role-card-enter-match-btn');
    expect(await pushes(guest)).toBe(1);
    await back(guest);
    await expect(guest.getByTestId('pause-modal')).toBeVisible();
  } finally {
    await guestCtx.close();
  }
});

test('a reload in an Online match reuses the guard entry', async ({ page }) => {
  await countPushes(page);
  await open(page);
  await tap(page, 'title-play-online-btn');
  await tap(page, 'lobby-fill-bots-btn');
  await tap(page, 'lobby-start-online-btn');
  await page.getByTestId('role-card').click({ timeout: 20_000 });
  await tap(page, 'role-card-enter-match-btn');
  await page.waitForTimeout(500);
  await page.reload();
  // The role card opens by itself: nothing was tapped yet.
  await expect(page.getByTestId('role-card')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1000);
  expect(await pushes(page)).toBe(0);
  await tap(page, 'role-card');
  await tap(page, 'role-card-enter-match-btn');
  await back(page);
  await expect(page.getByTestId('pause-modal')).toBeVisible();
});

/** Back with nothing open brings the menu up, the next one puts it away, and the table is still there. */
const menuByBack = async (page: Page, still: string) => {
  await back(page);
  await expect(page.getByTestId('gm-menu')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('gm-menu')).toHaveCount(0);
  await expect(page.getByTestId(still).first()).toBeVisible();
};

test('Game Master table: Back over setup, QR, night, day, the drop question and Home never loses the match', async ({ page }) => {
  test.setTimeout(180_000);
  const ROLES = ['elder', 'witch', 'werewolf', 'villager', 'villager'];
  await open(page);
  await tap(page, 'title-play-gm-btn');
  await tap(page, 'lobby-open-gm-panel-btn');
  await expect(page.getByTestId('gm-menu-btn')).toBeVisible(); // the table is its own chunk
  await menuByBack(page, 'gm-menu-btn');

  await tap(page, 'gm-menu-btn');
  await page.getByTestId('gm-menu').getByText(/Thêm máy người chơi|Add a phone/).click();
  await tap(page, 'gm-zoom-qr-btn');
  await expect(page.getByTestId('gm-qr-modal')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('gm-qr-modal')).toHaveCount(0);
  await expect(page.getByTestId('gm-menu-btn')).toBeVisible();

  await tap(page, 'gm-menu-btn');
  await tap(page, 'gm-mode-physical-cards-btn');
  if (!(await page.getByTestId('gm-seat-card-1').isVisible())) await tap(page, 'gm-player-list-toggle');
  const count = page.getByTestId('gm-custom-count-input');
  await page.waitForTimeout(1500);
  for (let i = 0; i < 20 && Number(await count.inputValue()) !== ROLES.length; i++) {
    await tap(page, Number(await count.inputValue()) > ROLES.length ? 'gm-custom-count-dec' : 'gm-custom-count-inc');
    await page.waitForTimeout(250);
  }
  for (const [i, role] of ROLES.entries()) await page.getByTestId(`gm-seat-card-${i + 1}`).locator('select').selectOption(role);
  await page.waitForTimeout(1500);
  await back(page); // the settings drawer
  await expect(page.getByTestId('gm-menu')).toHaveCount(0);
  await tap(page, 'gm-start-match-btn');
  await expect(page.getByTestId('gm-start-match-btn')).toHaveCount(0);
  await tap(page, 'gm-enter-night-btn');

  await menuByBack(page, 'gm-menu-btn'); // night
  await expect(async () => {
    const next = page.getByTestId('gm-next-step-btn');
    if (await next.isVisible()) await next.click();
    else await page.getByTestId('gm-resolve-night-btn').click({ timeout: 1000 });
    await expect(page.getByTestId('gm-to-talk-btn')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 60_000 });
  await menuByBack(page, 'gm-to-talk-btn'); // dawn
  await tap(page, 'gm-to-talk-btn');
  await menuByBack(page, 'gm-to-vote-btn'); // talk
  await tap(page, 'gm-to-vote-btn');
  await menuByBack(page, 'gm-execute-lynch-btn'); // vote

  await tap(page, 'gm-menu-btn');
  await tap(page, 'gm-reset-match-btn');
  await expect(page.getByTestId('gm-confirm-reset-btn')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('gm-confirm-reset-btn')).toHaveCount(0);
  await expect(page.getByTestId('gm-menu')).toBeVisible();
  await back(page);
  await expect(page.getByTestId('gm-execute-lynch-btn')).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('gm-execute-lynch-btn')).toBeVisible();
  await tap(page, 'gm-menu-btn');
  await tap(page, 'gm-exit-to-title-btn');
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await page.waitForTimeout(500);
  await tap(page, 'title-play-gm-btn');
  await expect(page.getByTestId('gm-execute-lynch-btn')).toBeVisible();
  await menuByBack(page, 'gm-execute-lynch-btn');
  await tap(page, 'gm-menu-btn');
  await tap(page, 'gm-exit-to-title-btn');
  await page.waitForTimeout(500);
  await back(page);
  await expect(page).toHaveURL('about:blank');
});

test('result screen: Back closes the story scroll, then stays on the result', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem('werewolf_pref_village_size', '4')); // decided by the second morning
  await startSolo(page, 'villager');
  await expect
    .poll(async () => {
      if (await page.getByTestId('game-over-modal').isVisible()) return true;
      // Choose a seat once: a confirm with nothing chosen is a blank vote, and tied days drag on.
      if (!(await page.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count()))
        await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-step-btn', 'blindfold-skip-night-btn', 'role-console-confirm-btn', 'day-console-go-vote-btn', 'voting-console-confirm-btn']) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return false;
    }, { timeout: 200_000, intervals: [500] })
    .toBe(true);
  for (let i = 0; i < 2; i++) {
    await tap(page, 'gameover-story-btn');
    await expect(page.getByTestId('story-scroll')).toBeVisible();
    await back(page);
    await expect(page.getByTestId('story-scroll')).toHaveCount(0);
    await expect(page.getByTestId('game-over-modal')).toBeVisible();
  }
  await back(page);
  await expect(page.getByTestId('game-over-modal')).toBeVisible();
});

test('a rematch closes the notebook over the new role card and keeps the unsent chat line', async ({ page, browser }) => {
  test.setTimeout(420_000);
  const guestCtx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });
  try {
    const guest = await guestCtx.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('werewolf_pref_village_size', '4'); // over within two days
    });
    await open(page);
    await tap(page, 'title-play-online-btn');
    const code = (await page.getByTestId('lobby-room-code').innerText()).trim();
    await open(guest);
    await tap(guest, 'title-play-online-btn');
    await tap(guest, 'lobby-subtab-join');
    await guest.getByTestId('lobby-join-code-input').fill(code);
    await tap(guest, 'lobby-join-submit-btn');
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    // the fast pace: with the default clocks a match can outlast the test
    await page.getByTestId('lobby-room-rules').locator('summary').click();
    await tap(page, 'lobby-timer-preset-fast');
    await tap(page, 'lobby-fill-bots-btn');
    await tap(page, 'lobby-start-online-btn');
    for (const p of [page, guest]) {
      await p.getByTestId('role-card').click({ timeout: 20_000 });
      await tap(p, 'role-card-enter-match-btn');
    }
    await expect
      .poll(async () => {
        for (const p of [page, guest]) {
          // A human who picks nobody can keep a match from ever ending: choose a seat once. Before the buttons,
          // because a wolf's confirm button with nothing picked is "Skip": no bite, and the match drags on.
          if (!(await p.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count()))
            await p.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
          for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'day-ready-vote-btn', 'day-console-go-vote-btn', 'voting-console-confirm-btn', 'role-console-confirm-btn']) {
            const b = p.getByTestId(id).first();
            if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
          }
        }
        return (await page.getByTestId('game-over-modal').isVisible()) && (await guest.getByTestId('game-over-modal').isVisible());
      }, { timeout: 240_000, intervals: [700] })
      .toBe(true);
    await tap(guest, 'gameover-open-chat-btn');
    await guest.getByTestId('chat-message-input').fill('đang gõ dở');
    await back(guest);
    await tap(guest, 'gameover-open-notebook-btn');
    await expect(guest.getByTestId('agrou-notebook-drawer')).toBeVisible();

    await tap(page, 'gameover-online-rematch-btn'); // back to the room; the guest stays on the result
    await tap(page, 'lobby-start-online-btn');
    await expect(guest.getByTestId('role-card')).toBeVisible({ timeout: 20_000 });
    await expect(guest.getByTestId('agrou-notebook-drawer')).toHaveCount(0);
    for (const p of [page, guest]) {
      await tap(p, 'role-card');
      await tap(p, 'role-card-enter-match-btn');
    }
    // The village box is locked at night: read the unsent line in the morning (a guest bitten in the night has none).
    await expect
      .poll(async () => {
        for (const p of [page, guest]) {
          for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn']) {
            const b = p.getByTestId(id).first();
            if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
          }
        }
        return guest.getByTestId('day-discussion-console').isVisible();
      }, { timeout: 120_000, intervals: [700] })
      .toBe(true);
    await guest.getByRole('button', { name: 'Chat Làng & Hồn Ma' }).click();
    const box = guest.getByTestId('chat-message-input');
    if (await box.isVisible()) {
      await expect(box).toHaveValue('đang gõ dở');
      test.info().annotations.push({ type: 'draft', description: 'checked' });
      console.log('draft checked in the browser');
    } else console.log('draft not checked: the guest is dead');
  } finally {
    await guestCtx.close();
  }
});
