import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { cardMarks } from './marks';

// Solo: what a reload, the pause sheet and leaving do to a running match (QA 1 #1, #2, #5, #6).
const CLICK_THROUGH = [
  'gm-announcement-continue-btn',
  'night-death-continue-btn',
  'skip-skill-cutscene-btn',
  'blindfold-skip-step-btn',
  'blindfold-skip-night-btn',
  'role-console-confirm-btn',
  'auto-gm-next-step-btn',
];
const seen = (page: Page, id: string) => page.getByTestId(id).first().isVisible();
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') || 'null') as {
    phase: string;
    round: number;
    votes: { voterId: string; targetId: string }[];
    players: { id: string; isAlive: boolean }[];
    pendingNight?: unknown;
    dawnKilledNames?: string[];
    roleCardUnread?: boolean;
    finished?: unknown;
  } | null);
const dead = async (page: Page) => (await saved(page))!.players.filter((p) => !p.isAlive).map((p) => p.id).sort();

async function startSolo(page: Page, role = 'werewolf', size = 8) {
  // A wolf survives night 1 (the pack does not bite itself), so the human can always vote on day 1.
  await page.addInitScript(([role, size]) => {
    localStorage.setItem('werewolf_pref_role', role);
    localStorage.setItem('werewolf_pref_village_size', size);
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 }));
  }, [role, String(size)]);
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.addInitScript({ path: 'e2e/clip-log.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
}

/** Press whatever moves the night along until `done` says so. */
async function clickThrough(page: Page, done: () => Promise<boolean>) {
  await expect
    .poll(async () => {
      if (await done()) return true;
      for (const id of CLICK_THROUGH) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return done();
    }, { timeout: 60_000, intervals: [400] })
    .toBe(true);
}

async function toVote(page: Page) {
  await clickThrough(page, () => seen(page, 'day-discussion-console'));
  // The Hunter or the witch can take me on night 1, and the dead have no vote: write the saved match with me alive.
  if (!(await saved(page))!.players.find((p) => !p.id.startsWith('bot_'))!.isAlive) {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('e2e_revive')) return;
      sessionStorage.removeItem('e2e_revive');
      const key = 'werewolf_active_match_v1';
      const s = JSON.parse(sessionStorage.getItem(key)!);
      s.players.find((p: { id: string }) => !p.id.startsWith('bot_')).isAlive = true;
      sessionStorage.setItem(key, JSON.stringify(s));
    });
    await page.evaluate(() => sessionStorage.setItem('e2e_revive', '1'));
    await resume(page);
    await clickThrough(page, () => seen(page, 'day-discussion-console'));
  }
  await page.getByTestId('day-console-go-vote-btn').click();
  await expect(page.getByTestId('active-day-voting-console')).toBeVisible();
}

/** To the day-1 vote as a living wolf: the Hunter can take me on night 1, and then there is nothing to press. */
async function toVoteAlive(page: Page, size: number) {
  await startSolo(page, 'werewolf', size);
  for (let deal = 1; ; deal++) {
    await clickThrough(page, async () => (await seen(page, 'day-discussion-console')) || (await seen(page, 'game-over-modal')));
    const alive = !(await seen(page, 'game-over-modal')) && (await saved(page))?.players.find((p) => !p.id.startsWith('bot_'))?.isAlive;
    if (alive) return toVote(page);
    expect(deal, 'dead before the vote in every deal').toBeLessThan(5);
    await page.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('werewolf_active_match_v1'); });
    await page.goto('/');
    await page.getByTestId('title-quick-play-ai-btn').click();
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  }
}

const resume = async (page: Page) => {
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
};
const print = (page: Page) => page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').first();
test.describe.configure({ timeout: 180_000 }); // a whole Solo day, bots voting in their own time

test('reload on the dawn board and during the death film keeps the night resolved', async ({ page }) => {
  await startSolo(page);
  const dawn = async () => (await seen(page, 'night-death-continue-btn')) || (await seen(page, 'gm-announcement-continue-btn'));
  for (let i = 0; i < 60 && !(await dawn()); i++) {
    const skip = page.getByTestId('blindfold-skip-night-btn').first();
    if (await skip.isVisible()) await skip.click().catch(() => {});
    else if (await seen(page, 'role-console-confirm-btn')) await page.getByTestId('role-console-confirm-btn').first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await saved(page))?.phase).toBe('day_discussion');
  const before = await dead(page);
  await resume(page);
  // the morning was not read yet: its board comes back, and the discussion is behind it
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible();
  const news = (await saved(page))!.dawnKilledNames;
  expect(news).toBeDefined();
  await page.waitForTimeout(500); // the board's Back entry settles: a reload during it is aborted
  await resume(page);
  if (await seen(page, 'night-death-continue-btn')) await page.getByTestId('night-death-continue-btn').click(); // the night took me
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect(page.getByTestId('day-discussion-console')).toBeVisible();
  expect(await dead(page)).toEqual(before);
  await page.waitForTimeout(500);
  // what the bots are told about last night survives the second reload too
  expect((await saved(page))!.dawnKilledNames).toEqual(news);
  await resume(page);
  await expect(page.getByTestId('day-discussion-console')).toBeVisible();
  await expect(page.getByTestId('gm-announcement-overlay')).toBeHidden();
});

test('reload during the vote keeps my vote selected', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  const target = await print(page).getAttribute('data-testid');
  await page.getByTestId(target!).click();
  await expect(page.getByTestId(target!)).toHaveAttribute('aria-pressed', 'true');

  await resume(page); // right away: the vote must already be stored
  await expect(page.getByTestId(target!)).toHaveAttribute('aria-pressed', 'true');
});

// A phone drops or reloads a tab with no warning: both used to lose whatever the 3 s save debounce still held.
test('a line typed a second before a reload is still there, and a bot still answers', async ({ page }) => {
  await startSolo(page);
  await clickThrough(page, () => seen(page, 'day-discussion-console'));
  await page.waitForTimeout(4000); // the morning is saved; only the line below is new
  await page.getByTestId('hud-chat-btn').click();
  await page.getByTestId('chat-message-input').fill('ai đáng nghi nhất vậy mọi người?');
  await page.getByTestId('chat-send-btn').click();
  await page.waitForTimeout(1000);
  await resume(page);
  const lines = () => page.evaluate(() => (JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!).messages as { senderId: string; text: string; isSystem?: boolean }[]).filter((m) => !m.isSystem));
  const mine = async () => (await lines()).findIndex((m) => m.text === 'ai đáng nghi nhất vậy mọi người?');
  expect(await mine()).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => (await lines()).slice((await mine()) + 1).some((m) => m.senderId.startsWith('bot_')), { timeout: 45_000 }).toBe(true);
});

test('a locked ballot is still locked after a reload', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  await print(page).click();
  const lock = page.getByTestId('voting-console-confirm-btn');
  await lock.click();
  await expect(lock).toBeDisabled();
  await resume(page); // while the bots are still voting
  await expect(lock).toBeDisabled();
  await expect(lock).toContainText('Đã chốt');
  // and the day still ends by itself
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 45_000 });
});

test('reload on the dusk board never holds the decided vote again', async ({ page: first }) => {
  test.setTimeout(600_000);
  // About one Solo day in ten ends the match (a lynched Tanner): deal again until a night 2 is left to go to.
  let page = first;
  for (let game = 1; ; game++) {
    await startSolo(page);
    await toVote(page);
    await print(page).click();
    await page.getByTestId('voting-console-confirm-btn').click();
    await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 45_000 });
    // The verdict is saved either as a night to come or as a finished match.
    await expect.poll(async () => Boolean((await saved(page))?.pendingNight || (await saved(page))?.finished)).toBe(true);
    if (!(await saved(page))!.finished) break;
    expect(game, 'five matches in a row ended on day 1: no night 2 to check').toBeLessThan(5);
    const next = await page.context().newPage(); // a new tab has no saved match
    await page.close();
    page = next;
  }
  expect((await saved(page))!.phase).toBe('day_voting');
  const before = await dead(page);
  await resume(page);
  // The verdict stands: same dusk board, and continuing goes to night 2 without another vote.
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible();
  await expect(page.getByTestId('voting-console-confirm-btn')).toHaveCount(0);
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect.poll(async () => (await saved(page))?.phase).toBe('night');
  expect((await saved(page))!.round).toBe(2);
  expect(await dead(page)).toEqual(expect.arrayContaining(before)); // the hanged stay hanged
});

test('pause stops the bots voting, resume lets them finish, leaving drops the match', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  // The tally printed on the portraits (the snapshot is not written while paused).
  const tally = () => page.locator('[data-testid^="vote-count-"]').allTextContents().then((t) => t.reduce((n, x) => n + Number(x), 0));
  await page.getByTestId('hud-pause-btn').click();
  await page.waitForTimeout(500);
  const atPause = await tally();
  await page.waitForTimeout(12_000);
  expect(await tally()).toBe(atPause);

  // the sheet covers the clock: it says what is left, and +15s shows there
  const left = () => page.getByTestId('pause-seconds-left').textContent().then((t) => Number(t?.replace('s', '')));
  const before = await left();
  await page.getByTestId('hud-timer-plus-15').click();
  expect(await left()).toBe(before + 15);

  await page.getByTestId('pause-resume-btn').click();
  await expect.poll(tally, { timeout: 30_000 }).toBeGreaterThan(atPause);

  await page.getByTestId('hud-pause-btn').click();
  await page.getByTestId('pause-leave-btn').click();
  // leaving a Solo match throws it away: the question says so
  await expect(page.getByRole('alert')).toContainText('sẽ bị bỏ');
  // the question has the whole width, its buttons go under it
  const ask = (await page.getByRole('alert').locator('span').first().boundingBox())!;
  const stay = (await page.getByRole('alert').getByRole('button').first().boundingBox())!;
  expect(ask.y + ask.height).toBeLessThanOrEqual(stay.y + 1);
  await page.getByRole('alert').getByRole('button').first().click();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  // The Back guard entry is dropped with a history.back(): a reload in those few ms would be aborted by it.
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await page.reload();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await expect(page.getByTestId('resume-match-btn')).toHaveCount(0);
});

const spoken = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __audio: { speech: unknown[] }; __clips: unknown[] };
    return w.__audio.speech.length + w.__clips.length;
  });

test('leaving while the vote is being locked: nothing of that match reaches the title or the next one', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  await print(page).click();
  await page.getByTestId('voting-console-confirm-btn').click();
  await page.getByTestId('hud-pause-btn').click();
  await page.getByTestId('pause-leave-btn').click();
  await page.getByRole('alert').getByRole('button').first().click();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  const atLeave = await spoken(page);
  await page.waitForTimeout(20_000); // the bots' last ballots and the verdict used to land here
  expect(await spoken(page)).toBe(atLeave);

  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect.poll(async () => (await saved(page))?.phase).toBe('night');
  await page.waitForTimeout(3000);
  await expect(page.getByTestId('game-over-modal')).toHaveCount(0);
  await expect(page.getByTestId('gm-announcement-continue-btn')).toHaveCount(0);
});

test('pause while the vote is being locked holds the verdict, and P closes the menu', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  await print(page).click();
  await page.getByTestId('voting-console-confirm-btn').click();
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  const atPause = await spoken(page);
  await page.waitForTimeout(20_000);
  expect(await spoken(page)).toBe(atPause);
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('pause-modal')).toBeHidden();
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 45_000 });
});

test('a night action confirmed right before pausing still moves the night on', async ({ page }) => {
  await startSolo(page);
  await expect(page.getByTestId('role-console-confirm-btn')).toBeVisible({ timeout: 40_000 });
  await print(page).click();
  await page.getByTestId('role-console-confirm-btn').click();
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(6000); // the skill scene ends under the menu
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('role-console-confirm-btn')).toBeHidden({ timeout: 15_000 });
});

test('leaving while the skipped night waits for the bots: the dawn never reaches the title', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true } }));
  await page.route('**/api/ai/solo', async (r) => {
    await new Promise((done) => setTimeout(done, 6000));
    await r.fulfill({ json: { ok: false } }).catch(() => {});
  });
  await startSolo(page, 'villager');
  await page.getByTestId('blindfold-skip-night-btn').click();
  await page.getByTestId('hud-pause-btn').click();
  await page.getByTestId('pause-leave-btn').click();
  await page.getByRole('alert').getByRole('button').first().click();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  const atLeave = await spoken(page);
  await page.waitForTimeout(12_000);
  expect(await spoken(page)).toBe(atLeave);
});

test('reload right after locking the vote keeps the ballots open', async ({ page }) => {
  await startSolo(page);
  await toVote(page);
  const target = await print(page).getAttribute('data-testid');
  await page.getByTestId(target!).click();
  await page.getByTestId('voting-console-confirm-btn').click();
  await resume(page);
  await expect(page.getByTestId(target!)).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('voting-console-confirm-btn').click();
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 45_000 });
});

test('pausing while the camera flies into the ring keeps the role card reachable', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.keyboard.press('KeyP'); // the flight lasts about a second
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('role-card-modal')).toBeVisible(); // never seen: it comes back by itself
  await page.keyboard.press('KeyP'); // and again with the card face down on screen
  await expect(page.getByTestId('pause-modal')).toBeVisible();
  await expect(page.getByTestId('role-card-modal')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await page.getByTestId('hud-my-role-btn').click();
  await expect(page.getByTestId('role-card-modal')).toBeVisible();
});

test('closing "roles in play" and "my role" from the keyboard returns focus to the button', async ({ page }) => {
  await startSolo(page);
  for (const [button, panel] of [['hud-role-list-btn', 'role-list-modal'], ['hud-my-role-btn', 'role-card-modal']]) {
    const opener = page.getByTestId(button);
    await opener.focus();
    await page.keyboard.press('Enter');
    if (button === 'hud-role-list-btn') {
      await expect(page.getByTestId('agrou-notebook-drawer')).toBeVisible(); // the log comes first
      await page.getByTestId('drawer-tab-roles').focus();
      await page.keyboard.press('Enter');
    }
    await expect(page.getByTestId(panel)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId(panel)).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test('the pack chat box carries its own mark, there is no "send to" line', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startSolo(page); // a wolf has the pack's chat box from night 1
  await page.getByRole('button', { name: /^Chat Làng/ }).first().click();
  await expect(page.getByTestId('chat-channel-mark')).toBeVisible();
  await expect(page.getByTestId('chat-message-input')).toHaveAttribute('aria-label', /Bầy Sói/);
  expect((await page.getByTestId('chat-send-to').boundingBox())!.height).toBeLessThanOrEqual(1);
});

test('a player who never opens the Game Master screens does not download them', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await startSolo(page);
  await expect(page.getByTestId('active-night-role-console')).toBeVisible({ timeout: 40_000 });
  expect(asked.filter((u) => /\/components\/(gm\/|GMAssistantView|VirtualCardPlayerView|menu\/GmShell)/.test(u))).toEqual([]);
});

/** Vote, continue and confirm until the poster that leads to the result is up. */
async function toFinalBoard(page: Page) {
  const over = async () =>
    !(await seen(page, 'night-death-continue-btn')) && (await seen(page, 'gm-announcement-continue-btn')) && ((await page.getByTestId('gm-announcement-continue-btn').textContent())?.includes('Xem kết quả') ?? false);
  await expect
    .poll(async () => {
      for (const id of [...CLICK_THROUGH, 'gm-announcement-continue-btn', 'day-console-go-vote-btn', 'voting-console-confirm-btn']) {
        if (await over()) return true;
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      if ((await seen(page, 'active-day-voting-console')) && (await print(page).isVisible()) && (await print(page).getAttribute('aria-pressed')) !== 'true') {
        await print(page).click({ timeout: 800 }).catch(() => {});
      }
      return over();
    }, { timeout: 150_000, intervals: [500] })
    .toBe(true);
}

test('an invite on the result screen leaves its buttons free and offers to "join", not to leave', async ({ page }) => {
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    ws.connectToServer();
    socket = ws;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await startSolo(page, 'villager', 4);
  await toFinalBoard(page);
  await page.getByTestId('gm-announcement-continue-btn').click();
  await expect(page.getByTestId('game-over-modal')).toBeVisible();
  socket!.send(JSON.stringify({ type: 'friend:invite', fromUserId: 'u', fromName: 'An', fromAvatar: '🙂', roomCode: 'ONL-1234', sentAt: Date.now() }));
  await expect(page.getByTestId('accept-room-invite-btn')).toHaveText('Vào phòng');
  await page.waitForTimeout(600); // the result sheet has finished sliding up
  const covered = await page.getByTestId('game-over-modal').locator('button:visible').evaluateAll((buttons) => {
    const toast = document.querySelector('[data-testid="incoming-room-invite-toast"]')!.getBoundingClientRect();
    return buttons
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.bottom > innerHeight / 2 && r.left < toast.right && r.right > toast.left && r.top < toast.bottom && r.bottom > toast.top;
      })
      .map((b) => b.getAttribute('data-testid') ?? b.textContent);
  });
  expect(covered).toEqual([]);
});

test('reload on the final board opens the result and records the match exactly once', async ({ page }) => {
  await startSolo(page, 'villager', 4); // four players: the match is decided by the second morning
  await toFinalBoard(page);

  const record = () => page.evaluate(() => ({
    // Ids of played matches are timestamps.
    matches: (JSON.parse(localStorage.getItem('werewolf_history') || '[]') as { id: string }[]).filter((r) => /^match_\d{10,}$/.test(r.id)).length,
    played: (JSON.parse(localStorage.getItem('werewolf_user') || '{}') as { matchesPlayed?: number }).matchesPlayed ?? 0,
  }));
  const before = await record();
  await page.reload();
  await expect(page.getByTestId('gameover-personal-result')).toBeVisible({ timeout: 15_000 });
  const after = { matches: before.matches + 1, played: before.played }; // Solo does not count towards the profile
  expect(await record()).toEqual(after);
  // The result screen and its story survive F5 as often as the player likes, without recording again...
  await page.reload();
  await expect(page.getByTestId('gameover-story-btn')).toBeVisible({ timeout: 15_000 });
  expect(await record()).toEqual(after);
  // ...and once left, the finished match is gone.
  await page.getByTestId('game-over-modal').getByRole('button', { name: 'Trang chủ' }).click();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull(); // the Back guard is being dropped
  await page.reload();
  await expect(page.getByTestId('title-quick-play-ai-btn')).toBeVisible();
  await expect(page.getByTestId('resume-match-btn')).toHaveCount(0);
  expect(await record()).toEqual(after);
});

test('the scholar gives my word on the result screen: open, send, close, and it is the same after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startSolo(page, 'villager', 4);
  await toFinalBoard(page);
  await expect(page.getByTestId('gift-word-btn')).toHaveCount(0); // not before the result
  await page.getByTestId('gm-announcement-continue-btn').click();
  const button = page.getByTestId('gift-word-btn');
  await expect(button).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('gift-sheet')).toHaveCount(0); // never opens by itself
  const key = await button.getAttribute('data-word');
  // One shake says it can be tapped; none for someone who asked for less motion.
  const shake = () => button.evaluate((b) => [getComputedStyle(b).animationName, getComputedStyle(b).animationIterationCount]);
  expect(await shake()).toEqual(['gift-nudge', '1']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await shake())[0]).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  // The title line holds both buttons on one row, down to a 360 px phone, upright or sideways.
  for (const [width, height] of [[360, 640], [390, 844], [640, 360]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(600);
    const line = await button.evaluate((b) => {
      const header = b.closest('[data-testid="role-reveal-roster"]')!.firstElementChild as HTMLElement;
      return { height: header.getBoundingClientRect().height, over: header.scrollWidth - header.clientWidth };
    });
    expect(line.height, `${width}: one line`).toBeLessThanOrEqual(36);
    expect(line.over, `${width}: nothing past the edge`).toBeLessThanOrEqual(0);
    // The widest count a table can have still fits beside both buttons, whatever the word is.
    const count = page.getByTestId('role-reveal-roster').locator('> div:first-child > span:last-child');
    const real = await count.innerText();
    await count.evaluate((el) => (el.textContent = '12/16 sống sót'));
    expect(await button.evaluate((b) => { const h = b.closest('[data-testid="role-reveal-roster"]')!.firstElementChild as HTMLElement; return h.scrollWidth - h.clientWidth; }), `${width}: a 16-seat count`).toBeLessThanOrEqual(0);
    await count.evaluate((el, text) => (el.textContent = text), real);
    // offsetWidth: the laid-out size, whatever the one shake is doing at this moment.
    expect(await button.evaluate((b) => (b as HTMLElement).offsetWidth), 'the paper is the same size for every word').toBeLessThanOrEqual(52);
    await page.screenshot({ path: test.info().outputPath(`result-${width}.png`) });
  }
  await button.click();
  const art = page.locator('[data-testid="gift-sheet"] [data-word-art]');
  await expect(art).toBeVisible();
  const told = await art.getAttribute('aria-label');
  for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    for (const id of ['gift-send-btn', 'gift-close-btn']) {
      const box = (await page.getByTestId(id).boundingBox())!;
      expect(Math.min(box.width, box.height), `${id} ${width}x${height}`).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width <= width && box.y + box.height <= height, `${id} inside ${width}x${height}`).toBe(true);
    }
    const sheet = (await art.boundingBox())!;
    expect(sheet.x >= 0 && sheet.y >= 0 && sheet.x + sheet.width <= width + 1 && sheet.y + sheet.height <= height + 1, `sheet inside ${width}x${height}`).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`sheet-${width}x${height}.png`) });
  }
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('gift-send-btn').click()]);
  await file.saveAs(test.info().outputPath('sent.png'));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gift-sheet')).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(page.getByTestId('game-over-modal')).toBeVisible();
  await page.reload();
  await expect(button).toHaveAttribute('data-word', key!, { timeout: 15_000 });
  await button.click();
  await expect(art).toHaveAttribute('aria-label', told!);
});

// Every point of a print (and of a bottom button) must press that very button: a vote-count disc once sat on
// half the face and opened the tally instead, and the mic button covered "blank vote".
const stolenTaps = (page: Page) =>
  page.evaluate(() => {
    const name = (e: Element | null | undefined) => e?.getAttribute('data-testid') || e?.getAttribute('aria-label') || e?.tagName || 'nothing';
    const bad = new Set<string>();
    for (const t of document.querySelectorAll('[data-testid^="dock-player-"]:not([disabled]), [data-tour-id="bottom-dock"] button')) {
      const r = t.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++) {
          const hit = document.elementFromPoint(r.left + r.width * (0.1 + 0.2 * i), r.top + r.height * (0.1 + 0.2 * j))?.closest('button');
          if (hit !== t) bad.add(`${name(t)} <- ${name(hit)}`);
        }
    }
    return [...bad];
  });

for (const [size, lang] of [[4, 'vi'], [8, 'en'], [12, 'vi']] as const) {
  test(`every print and bottom button takes its own tap (${size} players, ${lang})`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('werewolf_lang', l), lang);
    await toVoteAlive(page, size);
    await expect(page.locator('[data-testid^="vote-count-"]').first()).toBeVisible({ timeout: 30_000 });
    await print(page).click();
    for (const [width, height] of [[390, 844], [360, 640], [844, 390], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(900); // the layout and the seal settle
      expect(await stolenTaps(page), `${width}x${height}`).toEqual([]);
      // A tap can land while the prints are still coming in: hold every animation there and measure again.
      await page.evaluate(() => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 200; }));
      expect(await stolenTaps(page), `${width}x${height}, prints still coming in`).toEqual([]);
      await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
    }
    // the tally has its own button, outside the prints
    await page.getByTestId('vote-tally-btn').click();
    await expect(page.getByTestId('live-vote-breakdown')).toBeVisible();
  });
}

// A picked seat lifts; in a table of two rows that lift must not reach over the seat above.
test('a picked seat in the lower row leaves the one above whole (16 players, 900x700)', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await startSolo(page, 'werewolf', 16);
  // The last seat the pack may bite, always in the lower row: seat 16 is itself a packmate in about one deal in eight.
  const lower = page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').last();
  await expect
    .poll(async () => {
      for (const id of CLICK_THROUGH.filter((i) => i !== 'role-console-confirm-btn')) {
        const b = page.getByTestId(id).first();
        if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
      }
      return (await lower.count()) > 0;
    }, { timeout: 60_000, intervals: [400] })
    .toBe(true);
  await lower.click();
  await expect(lower).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(600); // the lift and the seal settle
  const covered = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="dock-player-"]')].flatMap((t) => {
      const r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 1)?.closest('button');
      return hit && hit !== t && hit.getAttribute('data-testid')?.startsWith('dock-player-') ? [`${t.getAttribute('data-testid')} <- ${hit.getAttribute('data-testid')}`] : [];
    }));
  expect(covered).toEqual([]);
});

// A sideways phone: one row of buttons under the result and both rows of 8 role cards whole, at every size people hold.
// 320 high has no room for both rows: there the arrow must say there is more.
async function sweepSidewaysResult(page: Page, who: string) {
  await expect(page.getByTestId('role-reveal-roster').locator('li')).toHaveCount(8);
  for (const height of [320, 342, 375, 390, 430])
    for (const width of [640, 667, 700, 750, 800, 844, 932]) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(
          () =>
            page.getByTestId('game-over-modal').evaluate((modal, short) => {
              const cards = [...modal.querySelectorAll('[data-testid="role-reveal-roster"] li')];
              const box = cards[0].closest('.overflow-y-auto')!;
              const foot = box.parentElement!.parentElement!.lastElementChild!;
              const middles = [...foot.querySelectorAll('button, p')].map((e) => e.getBoundingClientRect()).map((r) => r.top + r.height / 2);
              if (Math.max(...middles) - Math.min(...middles) > 20) return 'two rows of buttons';
              // read the layout itself: the fade and arrow follow a frame later
              const more = box.scrollHeight - box.clientHeight - box.scrollTop > 4;
              if (short) return !more || modal.querySelector('[data-testid="scroll-more"]') ? 'ok' : 'more below and no arrow';
              const whole = cards.filter((c) => c.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1).length;
              return whole === 8 && !more ? 'ok' : `${whole}/8 cards whole, or faded`;
            }, height === 320),
          { message: `${who} ${width}x${height}` }
        )
        .toBe('ok');
    }
}

/** Card names that show an ellipsis, a lost second line, or a word broken over two lines. */
const cutNames = (page: Page) =>
  page.getByTestId('role-reveal-roster').locator('[data-card-name]').evaluateAll((names) =>
    names.flatMap((el) => {
      const text = el.firstChild as Text;
      const broken = [...text.data.matchAll(/\S+/g)].some((m) => {
        const r = document.createRange();
        r.setStart(text, m.index);
        r.setEnd(text, m.index + m[0].length);
        return r.getClientRects().length > 1;
      });
      return broken || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1 ? [text.data] : [];
    })
  );

/** Role names that take a second line, or are cut, on a sideways phone's card. */
const tallRoles = (page: Page) =>
  page.getByTestId('role-reveal-roster').locator('[data-card-role]').evaluateAll((roles) =>
    roles.flatMap((el) => (el.getClientRects()[0].height > parseFloat(getComputedStyle(el).lineHeight) * 1.5 || el.scrollWidth > el.clientWidth ? [el.textContent] : []))
  );

const NAMES = ['Khách 807', 'Đức Huy', 'Thảo My', 'Minh Hoàng', 'Tuấn Kiệt', 'Bảo Châu', 'Quỳnh Anh', 'Phương Linh'];
for (const [lang, winner] of [['vi', 'tanner'], ['en', 'werewolves']]) {
  // the longest verdict line of each language
  test(`result on a sideways phone shows all 8 role cards at every size (Solo, ${lang})`, async ({ page }) => {
    const players = NAMES.map((name, i) => ({ id: i ? `bot_${i}` : 'me', name, avatar: '🦊', roleId: i === 7 ? 'tanner' : i === 6 ? 'doppelganger' : i === 5 ? 'werewolf' : i ? 'villager' : 'werewolf', isAlive: i < 4, isBot: i > 0, isHost: !i }));
    // The vi one carries the ELO line of an Online result (the longer of the two) and four alive: a taller header shows.
    const gameResult = { winner, reason: 'x', rounds: 3, eloDelta: null, eloNote: lang === 'vi' ? 'online' : 'solo', won: false, survivors: 4 };
    await page.addInitScript(
      ([l, done]) => {
        localStorage.setItem('werewolf_lang', l);
        sessionStorage.setItem('werewolf_finished_solo', done);
      },
      // seat 2 took a dead player's role: the card says it was the Doppelgänger
      [lang, JSON.stringify({ players, gameResult, story: { v: 1, ch: [{ k: 'day', r: 1, roles: players.map((p) => p.roleId), ev: [{ t: 'heir', by: 1, role: 'villager' }] }] }, timeline: [{ id: 't', phaseLabel: 'Ngày 3', tone: 'death', text: 'Bảo Châu (#6) bị treo cổ với 3 phiếu!' }] })]
    );
    await page.goto('/');
    await expect(page.getByTestId('role-reveal-roster').locator('li').filter({ hasText: lang === 'vi' ? 'từng là Nhân Bản' : 'was Doppelgänger' })).toHaveCount(1);
    await sweepSidewaysResult(page, `Solo ${lang}`);
    // the longest role names on one line, on the narrowest sideways phone
    await page.setViewportSize({ width: 640, height: 342 });
    await expect.poll(() => tallRoles(page)).toEqual([]);
    // every sideways height, the thin pictures and the 45px ones: a dead winner's cup leaves the stele to be seen
    // (the friend disc needs a second real player: result-over-chat.spec.ts)
    for (const [width, height] of [[640, 342], [667, 331], [667, 375], [844, 390], [932, 430]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await cardMarks(page)).bad, { message: `${width}x${height}` }).toEqual([]);
      // the Tanner's card gets no cup from a saved match; the wolves' dead packmate does
      expect((await cardMarks(page)).cupAndStele).toBe(winner === 'werewolves' ? 1 : 0);
    }
    // held upright on a short phone: the lower row's roles read without scrolling, clear of the fade
    for (const [width, height] of [[390, 664], [375, 667]]) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(
          () =>
            page.getByTestId('game-over-modal').evaluate((modal) => {
              const cards = [...modal.querySelectorAll('[data-testid="role-reveal-roster"] li')];
              const box = cards[0].closest('.overflow-y-auto')!;
              const fade = box.scrollHeight - box.clientHeight - box.scrollTop > 4 ? 24 : 0;
              return Math.max(0, Math.round(cards[cards.length - 1].getBoundingClientRect().bottom - (box.getBoundingClientRect().bottom - fade)));
            }),
          { message: `px of the last card under the fold at ${width}x${height}` }
        )
        .toBe(0);
    }
  });
}

test('result on a sideways phone shows all 8 role cards at every size (Online host and guest, vi + en)', async ({ browser }) => {
  test.setTimeout(900_000); // a whole Online match of 8 seats in real time
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [host, guest] = await Promise.all(
      contexts.map(async (c, i) => {
        await c.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
        // ten letters each, one without a space
        await c.addInitScript((name) => sessionStorage.setItem('werewolf_guest_name', name), ['Nguyễnhoàn', 'Ngọc Quyên'][i]);
        const page = await c.newPage();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/');
        return page;
      })
    );
    await host.getByTestId('title-play-online-btn').click();
    const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
    await guest.getByTestId('title-play-online-btn').click();
    await guest.getByTestId('lobby-subtab-join').click();
    await guest.getByTestId('lobby-join-code-input').fill(code);
    await guest.getByTestId('lobby-join-submit-btn').click();
    await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
    await host.getByTestId('lobby-room-rules').locator('summary').click();
    await host.getByTestId('lobby-timer-preset-fast').click();
    await host.getByTestId('lobby-fill-bots-btn').click();
    await host.getByTestId('lobby-start-online-btn').click();
    for (const page of [host, guest]) {
      await page.getByTestId('role-card').click({ timeout: 20_000 });
      await page.getByTestId('role-card-enter-match-btn').click();
    }
    await expect
      .poll(
        async () => {
          for (const page of [host, guest]) {
            // A human who picks nobody can keep a match from ever ending: choose a seat once. Before the buttons,
            // because a wolf's confirm button with nothing picked is "Skip": no bite, and tied days go on for ever.
            if (!(await page.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count()))
              await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
            for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-jump-my-turn-btn', 'role-console-seer-confirm-btn', 'role-console-confirm-btn', 'day-ready-vote-btn', 'day-console-go-vote-btn', 'voting-console-confirm-btn']) {
              const b = page.getByTestId(id).first();
              if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
            }
          }
          return (await seen(host, 'game-over-modal')) && (await seen(guest, 'game-over-modal'));
        },
        { timeout: 600_000, intervals: [700] }
      )
      .toBe(true);
    for (const page of [host, guest]) await expect(page.getByTestId('gift-word-btn')).toBeVisible({ timeout: 15_000 });
    for (const lang of ['vi', 'en']) {
      for (const [who, page] of [['host', host], ['guest', guest]] as const) {
        if (lang === 'en') {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.evaluate(() => localStorage.setItem('werewolf_lang', 'en'));
          await page.reload();
          await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 20_000 });
        }
        await sweepSidewaysResult(page, `${who} ${lang}`);
        for (const [width, height] of [[844, 390], [640, 375], [360, 740], [390, 844]]) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => cutNames(page), { message: `${who} ${lang} ${width}x${height}: names cut or broken` }).toEqual([]);
        }
        // the lowest sideways screen: the add-friend disc leaves the seat number bare
        await page.setViewportSize({ width: 844, height: 340 });
        await expect.poll(() => page.getByTestId('role-reveal-roster').evaluate((roster) =>
          [...roster.querySelectorAll('li')].filter((li) => {
            const disc = li.querySelector('[data-testid^="quick-friend-"] > span')?.getBoundingClientRect();
            const seal = li.querySelector('[role="img"][aria-label^="#"]')!.getBoundingClientRect();
            return disc && disc.left < seal.right - 1 && disc.right > seal.left + 1 && disc.top < seal.bottom - 1 && disc.bottom > seal.top + 1;
          }).length), { message: `${who} ${lang}: a disc over a seat number` }).toBe(0);
      }
    }

    // Sideways, the "was …" line lies over the add-friend disc: a tap there still reaches the disc.
    // The line is put on the other person's card, whoever holds the room by now (the host's chair can pass on).
    const friendId = (await guest.locator('[data-testid^="quick-friend-"]').first().getAttribute('data-testid'))!.slice('quick-friend-'.length);
    let note: 'doppel' | 'cursed' = 'doppel';
    await guest.routeWebSocket(/./, (ws) => {
      const server = ws.connectToServer();
      server.onMessage((message) =>
        ws.send(
          JSON.stringify(JSON.parse(String(message)), (_key, v) => {
            const at = v?.gameResult && Array.isArray(v.players) ? v.players.findIndex((p: { id?: string }) => p.id === friendId) : -1;
            if (at < 0) return v;
            return note === 'doppel'
              ? { ...v, story: { v: 1, ch: [{ k: 'day', r: 1, roles: [], ev: [{ t: 'heir', by: at, role: 'villager' }] }] } }
              : { ...v, story: null, gameResult: { ...v.gameResult, turnedCursedIds: [v.players[at].id] } };
          })
        )
      );
    });
    // refused, so the disc stays an offer and can be tapped again
    await guest.route('**/api/social/friends/request', (route) => route.fulfill({ json: { ok: false } }));
    for (const [kind, text] of [['doppel', 'was Doppelgänger'], ['cursed', 'was the Cursed']] as const) {
      note = kind;
      await guest.reload();
      await guest.setViewportSize({ width: 667, height: 375 });
      const card = guest.getByTestId('role-reveal-roster').locator('li', { has: guest.locator('[data-testid^="quick-friend-"]') });
      await expect(card).toContainText(text, { timeout: 20_000 });
      // the middle of what the line and the disc's square share
      const point = () =>
        card.evaluate((li, words) => {
          const line = [...li.querySelectorAll('span')].find((s) => s.textContent === words)!.getBoundingClientRect();
          const disc = li.querySelector('[data-testid^="quick-friend-"] > span')!.getBoundingClientRect();
          const [left, right] = [Math.max(line.left, disc.left), Math.min(line.right, disc.right)];
          const [top, bottom] = [Math.max(line.top, disc.top), Math.min(line.bottom, disc.bottom)];
          return right > left && bottom > top ? { x: (left + right) / 2, y: (top + bottom) / 2 } : null;
        }, text);
      await expect.poll(point, { message: `${kind}: the line lies on the disc` }).not.toBeNull();
      await guest.waitForTimeout(800); // the sheet has slid in
      const { x, y } = (await point())!;
      const [request] = await Promise.all([guest.waitForRequest('**/api/social/friends/request', { timeout: 3000 }).catch(() => null), guest.mouse.click(x, y)]);
      expect(request, `${kind}: a tap on the covered part adds the friend`).not.toBeNull();
    }
  } finally {
    for (const c of contexts) await c.close();
  }
});

test('sending a chat line keeps the cursor in the box, so a phone keyboard stays open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startSolo(page); // a wolf has the pack's chat box from night 1
  await page.getByRole('button', { name: /^Chat Làng/ }).first().click();
  const box = page.getByTestId('chat-message-input');
  await box.fill('cắn ai đây');
  await page.getByTestId('chat-send-btn').click();
  await expect(box).toHaveValue('');
  await expect(box).toBeFocused();
});

test('a tutorial match keeps its guidance after a reload and "resume"', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.addInitScript(() => localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 })));
  await page.goto('/');
  await page.getByTestId('title-menu-btn').click();
  await page.getByTestId('guide-option-tutorial-btn').click();
  await page.getByTestId('tour-skip-btn').click();
  await expect(page.getByTestId('hud-tip')).toBeVisible();
  const text = await page.getByTestId('hud-tip').innerText();
  await expect.poll(() => saved(page).then(Boolean)).toBe(true);
  await resume(page);
  await expect(page.getByTestId('hud-tip')).toHaveText(text, { useInnerText: true });
});

// The Mayor's blank counts twice only when he casts it himself. Table of 4, rigged through the saved match: me the
// Mayor, two bot votes into one bot, that bot voting elsewhere.
// ("Lock" stays disabled until something is chosen, so the clock is the only way to end a vote without one.)
for (const how of ['letting the clock run out', 'choosing the blank myself'] as const) {
  test(`Mayor ${how}`, async ({ page }) => {
    await startSolo(page, 'villager', 4);
    await toVote(page);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e_rig') !== 'on') return;
      sessionStorage.removeItem('e2e_rig');
      const key = 'werewolf_active_match_v1';
      const s = JSON.parse(sessionStorage.getItem(key)!);
      const me = s.players.find((p: { isBot?: boolean }) => !p.isBot);
      const [a, b, c] = s.players.filter((p: { isBot?: boolean }) => p.isBot);
      for (const p of s.players) Object.assign(p, { isAlive: true, lynched: false, isMayor: p === me, roleId: p === c ? 'werewolf' : 'villager', loverId: undefined });
      s.mayorId = me.id;
      // nothing said before the rig may move these ballots (a claim heard earlier is followed at the close of a vote)
      delete s.botMinds;
      s.messages = s.messages.filter((m: { isSystem?: boolean }) => m.isSystem);
      s.votes = [{ voterId: a.id, targetId: b.id }, { voterId: c.id, targetId: b.id }, { voterId: b.id, targetId: a.id }];
      sessionStorage.setItem(key, JSON.stringify(s));
      sessionStorage.setItem('e2e_target', b.id);
    });
    await page.evaluate(() => sessionStorage.setItem('e2e_rig', 'on'));
    await resume(page);
    await expect(page.getByTestId('active-day-voting-console')).toBeVisible();
    const target = (await page.evaluate(() => sessionStorage.getItem('e2e_target')))!;
    const own = how === 'choosing the blank myself';
    if (own) await page.getByTestId('vote-campfire-abstain-btn').click();
    if (own) await page.getByTestId('voting-console-confirm-btn').click();
    await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 60_000 });
    await expect.poll(async () => (await saved(page))!.players.find((p) => p.id === target)!.isAlive).toBe(own);
    const blank = page.getByTestId('gm-vote-tally-row-__CAMPFIRE_ABSTAIN__');
    await expect(blank.getByText('x2')).toHaveCount(own ? 1 : 0);
  });
}

test('sixteen seats sideways: the pack picks and my seal on the chosen card leave its face clear', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await startSolo(page, 'werewolf', 16);
  await clickThrough(page, () => seen(page, 'active-night-role-console'));
  const target = page.locator('[data-testid^="dock-player-"]:not([disabled])').last();
  await target.click();
  await expect(target.locator('[data-pack-pick]').first()).toBeVisible();
  const covered = () =>
    target.evaluate((button) => {
      const face = button.querySelector('[data-seat-face]')!.getBoundingClientRect();
      const marks = [...button.querySelectorAll('[data-pack-pick], [data-pick-seal]')].map((e) => e.getBoundingClientRect());
      // share of the face's pixels under any mark
      let hit = 0;
      for (let x = face.left + 0.5; x < face.right; x++)
        for (let y = face.top + 0.5; y < face.bottom; y++) if (marks.some((m) => x > m.left && x < m.right && y > m.top && y < m.bottom)) hit++;
      return hit / (face.width * face.height);
    });
  await expect.poll(covered).toBeLessThan(0.15);
  await page.screenshot({ path: test.info().outputPath('night16-667x375.png') });
});

test('the flat board on a narrow phone: ten-letter names read whole and no seat covers another', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await startSolo(page, 'werewolf', 4);
  // 4 and 8 sit round the fire; 12 and 16 are a two-column list on a phone
  for (const size of [4, 8, 12, 16]) {
    if (size > 4) {
      await page.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('werewolf_active_match_v1'); });
      await page.addInitScript((n) => localStorage.setItem('werewolf_pref_village_size', n), String(size));
      await page.goto('/');
      await page.getByTestId('title-quick-play-ai-btn').click();
      await page.getByTestId('role-card').click();
      await page.getByTestId('role-card-enter-match-btn').click();
    }
    await clickThrough(page, () => seen(page, 'day-discussion-console'));
    await page.evaluate((names) => {
      const match = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
      match.players.forEach((p: { name: string }, i: number) => (p.name = names[i % names.length]));
      sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(match));
    }, ['Nguyễnhoàn', 'Ngọc Quyên', 'Thùy Dương', 'Phươngmỹ W']);
    await resume(page);
    const seats = page.getByTestId('village-2d-fallback').locator(size < 9 ? '[data-testid="campfire-2d-btn"] ~ button' : '[data-testid="village-2d-mobile-grid"] .grid > button');
    await expect(seats).toHaveCount(size);
    await expect(seats.first()).toContainText('Nguyễnhoàn');
    await page.waitForTimeout(600); // the cards scale into place
    expect(
      await seats.evaluateAll((cards) => {
        const fire = document.querySelector('[data-testid="campfire-2d-btn"]')!;
        const rects = [...cards, ...(fire.getBoundingClientRect().width ? [fire] : [])].map((c) => c.getBoundingClientRect());
        const bad: string[] = [];
        rects.forEach((a, i) =>
          rects.slice(i + 1).forEach((b, j) => {
            if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) bad.push(`${i + 1} covers ${i + j + 2}`);
          })
        );
        cards.forEach((c, i) => {
          if (rects[i].left < 0 || rects[i].right > innerWidth) bad.push(`${i + 1} off screen`);
          if ([...c.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 0.5 && getComputedStyle(s).textOverflow === 'ellipsis')) bad.push(`${i + 1} name cut`);
        });
        return bad;
      }),
      `${size} seats`
    ).toEqual([]);
    // held sideways, the same names read whole in the short list
    await page.setViewportSize({ width: 844, height: 390 });
    const listed = page.getByTestId('village-2d-short-list').locator('> button > div:nth-child(2) > span:last-child');
    await expect(listed).toHaveCount(size);
    await expect.poll(() => listed.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent)), { message: `${size} seats sideways` }).toEqual([]);
    await page.setViewportSize({ width: 360, height: 740 });
  }
});

test('reload before the role card is put away deals it again', async ({ page }) => {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await expect(page.getByTestId('role-card')).toBeVisible();
  const roles = async () => (await page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!).players.map((p: { roleId: string }) => p.roleId))) as string[];
  const dealt = await roles();
  await resume(page);
  await expect(page.getByTestId('role-card')).toBeVisible();
  expect(await roles()).toEqual(dealt);
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await resume(page);
  await expect(page.getByTestId('moon-dial')).toBeVisible();
  await expect(page.getByTestId('role-card')).toBeHidden();
});

test('the notebook says what the Seer learned about a villager: not a wolf, and no role', async ({ page }) => {
  await startSolo(page, 'seer');
  await expect(print(page)).toBeVisible();
  const match = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!))) as { players: { id: string; name: string; roleId: string }[] };
  const target = match.players.find((p) => p.id.startsWith('bot_') && !['werewolf', 'wolf_pup'].includes(p.roleId))!;
  // I had guessed this one was a wolf
  await page.evaluate((id) => {
    const match = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    match.notebook.playerNotes[id] = { guessedRole: 'werewolf', trust: 'unknown', memo: '' };
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(match));
  }, target.id);
  await resume(page);
  await page.getByTestId(`dock-player-${target.id}`).click();
  await page.getByTestId('role-console-seer-confirm-btn').click();
  const notes = () =>
    page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!).notebook as { timeline: { text: string }[]; playerNotes?: unknown });
  await expect.poll(async () => (await notes()).timeline.map((e) => e.text)).toContain(`🔮 ${target.name} không phải Sói`);
  expect(JSON.stringify(await notes())).not.toContain('"guessedRole":"villager"');
  expect(JSON.stringify(await notes())).not.toContain('"guessedRole":"werewolf"');
});

for (const key of ['Escape', 'c']) {
  test(`a role card put away with ${key} stays away after a reload`, async ({ page }) => {
    await page.addInitScript({ path: 'e2e/quiet-audio.js' });
    await page.goto('/');
    await page.getByTestId('title-quick-play-ai-btn').click();
    await expect(page.getByTestId('role-card')).toBeVisible();
    await page.keyboard.press(key);
    await expect(page.getByTestId('role-card')).toBeHidden();
    // a key lowers the flag one render after the card goes: reload once that is on disk
    await expect.poll(async () => (await saved(page))?.roleCardUnread ?? false).toBe(false);
    await resume(page);
    await expect(page.getByTestId('moon-dial')).toBeVisible();
    await expect(page.getByTestId('role-card')).toBeHidden();
  });
}

test('my turn arriving while a jump waits for the bots frees the buttons and drops the jump', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { solo: true } }));
  await page.route('**/api/ai/solo', () => {}); // the model never answers
  await startSolo(page, 'werewolf', 8);
  // short nights: every step lasts nightActionSec, a bot's as well (added after startSolo's, so it wins on reload)
  await page.addInitScript(() => localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 8, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 })));
  await expect.poll(async () => (await saved(page))?.phase).toBe('night');
  // round 2 opens two steps before mine: the Hunter's, the Bodyguard's, then the wolves'
  await page.evaluate(() => {
    const match = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    const keep = ['werewolf', 'bodyguard', 'hunter'];
    for (const p of match.players) {
      if (p.isBot) p.roleId = keep.pop() ?? 'villager';
      p.isAlive = true;
      delete p.loverId;
    }
    Object.assign(match, {
      roleDeck: match.players.map((p: { roleId: string }) => p.roleId), phase: 'night', round: 2, nightStepIndex: 0, timerSeconds: 2,
      cupidLovers: null, tonightWolfVictimId: null, dawnBoard: undefined, roleCardUnread: undefined, nightConfirmed: undefined,
    });
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(match));
  });
  await resume(page);
  const jump = page.getByTestId('blindfold-jump-my-turn-btn');
  await expect.poll(async () => (await saved(page) as { nightStepIndex?: number } | null)?.nightStepIndex, { intervals: [100] }).toBe(1);
  // press with 2 s left on the Bodyguard's step, which ends by itself (the model call is still open)
  const left = async () => Number((await page.getByTestId('moon-dial').first().textContent())?.match(/^(?:ĐÊM 2)?(\d+)(?:còn|$)/)?.[1] ?? NaN);
  await expect.poll(left).toBeGreaterThan(3); // the dial has moved on to this step
  await expect.poll(left, { timeout: 40_000, intervals: [150] }).toBeLessThanOrEqual(3);
  await jump.click();
  await expect(jump).toHaveAttribute('aria-busy', 'true');
  const mine = page.getByTestId('role-console-confirm-btn');
  await expect(mine).toBeVisible({ timeout: 4000 });
  await expect(mine).toBeEnabled({ timeout: 1000 });
  // the jump was dropped: it does not fire seven seconds later and clear what I picked
  await page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').last().click();
  await expect(mine).toContainText('Cắn');
  await page.waitForTimeout(8000); // past the moment the dropped jump would have run, still inside my turn
  await expect(mine).toContainText('Cắn');
});

/** Changes the saved match as the next load reads it, once. */
async function rigNextLoad(page: Page, flag: string, change: string) {
  await page.addInitScript(
    ([flag, change]) => {
      if (!sessionStorage.getItem(flag)) return;
      sessionStorage.removeItem(flag);
      const key = 'werewolf_active_match_v1';
      const match = JSON.parse(sessionStorage.getItem(key)!);
      new Function('match', change)(match);
      sessionStorage.setItem(key, JSON.stringify(match));
    },
    [flag, change]
  );
  await page.evaluate((f) => sessionStorage.setItem(f, '1'), flag);
}
type Saved = { phase: string; players: { id: string; roleId: string; isAlive: boolean }[]; messages: { id: string; senderId: string }[]; botMinds?: { table?: Record<string, Record<string, unknown> | undefined> } };
const whole = async (page: Page) => (await saved(page)) as unknown as Saved;

test("reload right after daybreak: the Seer's claim is still said", async ({ page }) => {
  await startSolo(page, 'villager');
  await expect.poll(async () => (await saved(page))?.phase).toBe('night');
  // night 2, a bot Seer that has found a Wolf: it claims that morning (the pack may take it first: deal that night again)
  const night = await page.evaluate(() => sessionStorage.getItem('werewolf_active_match_v1')!);
  let seer = '';
  for (let deal = 1; !seer; deal++) {
    expect(deal, 'the pack took the Seer five nights in a row').toBeLessThan(6);
    await rigNextLoad(
      page,
      'e2e_seer',
      `Object.assign(match, JSON.parse(${JSON.stringify(night)}));
       const bots = match.players.filter((p) => p.isBot);
       bots.forEach((p, i) => Object.assign(p, { roleId: ['seer', 'werewolf', 'werewolf'][i] ?? 'villager', isAlive: true, loverId: undefined }));
       Object.assign(match.players.find((p) => !p.isBot), { roleId: 'villager', isAlive: true, loverId: undefined });
       match.aiBrain.seerChecksByBot = { [bots[0].id]: { [bots[1].id]: 'wolf' } };
       Object.assign(match, { roleDeck: match.players.map((p) => p.roleId), phase: 'night', round: 2, nightStepIndex: 0, cupidLovers: null, tonightWolfVictimId: null, dawnBoard: undefined, roleCardUnread: undefined, nightConfirmed: undefined });`
    );
    await resume(page);
    await clickThrough(page, () => seen(page, 'day-discussion-console'));
    await expect.poll(async () => (await whole(page)).phase).toBe('day_discussion');
    const found = (await whole(page)).players.find((p) => p.roleId === 'seer')!;
    if (found.isAlive) seer = found.id;
  }
  const claimed = async () => (await whole(page)).messages.some((m) => m.senderId === seer && m.id.startsWith('bot_claim'));
  expect(await claimed()).toBe(false);
  await resume(page);
  await expect.poll(claimed, { timeout: 75_000, intervals: [1000] }).toBe(true);
});

test('a resumed match has no bot left marked as writing', async ({ page }) => {
  await startSolo(page, 'villager');
  await clickThrough(page, () => seen(page, 'day-discussion-console'));
  await expect.poll(async () => Boolean((await whole(page)).botMinds?.table), { timeout: 30_000 }).toBe(true);
  // what a reload leaves behind when it lands while a bot is writing: no call runs for these seats any more
  await rigNextLoad(page, 'e2e_busy', `const t = match.botMinds.table; t.busy.gone = Date.now(); t.owed.gone = 'talk'; t.musing = { ...t.musing, gone: Date.now() };`);
  await resume(page);
  await expect
    .poll(async () => {
      const table = (await whole(page)).botMinds?.table;
      return ['busy', 'owed', 'musing'].filter((k) => table?.[k]?.gone);
    }, { timeout: 45_000 })
    .toEqual([]);
});
