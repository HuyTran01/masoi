// Two Online matches in a row: each player comes back to the room when they like, and a newcomer joins in between.
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

test.use({ actionTimeout: 40_000, launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

const tap = (page: Page, id: string) => page.getByTestId(id).click();
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(600); // let a sheet finish sliding
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function person(browser: Browser, contexts: BrowserContext[], width: number, height: number, before?: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 1000, permissions: ['microphone'] });
  contexts.push(context);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_3d_tour_done', '1');
    localStorage.setItem('werewolf_pref_village_size', '5'); // a short match
  });
  await before?.(page);
  await page.goto('/');
  return Object.assign(page, { errors });
}

async function join(page: Page, code: string) {
  await tap(page, 'title-play-online-btn');
  await tap(page, 'lobby-subtab-join');
  await page.getByTestId('lobby-join-code-input').fill(code);
  await tap(page, 'lobby-join-submit-btn');
  await expect(page.getByTestId('lobby-guest-readonly-badge')).toBeAttached();
}

/** Deals, then presses whatever moves the table on until every page shows the result. */
async function playOut(pages: Page[]) {
  for (const p of pages) {
    await p.getByTestId('role-card').click({ timeout: 30_000 });
    await tap(p, 'role-card-enter-match-btn');
  }
  await expect
    .poll(async () => {
      for (const p of pages) {
        // Choose a seat first: "confirm" with nothing chosen is a blank vote and no bite, and the match drags on.
        if (!(await p.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count()))
          await p.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
        for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'day-ready-vote-btn', 'day-console-go-vote-btn', 'voting-console-confirm-btn', 'role-console-confirm-btn']) {
          const b = p.getByTestId(id).first();
          if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
        }
      }
      const done = await Promise.all(pages.map((p) => p.getByTestId('game-over-modal').isVisible()));
      return done.every(Boolean);
    }, { timeout: 420_000, intervals: [700] })
    .toBe(true);
}

test('back to the room one by one, a newcomer between two matches, reloads on both sides', async ({ browser }) => {
  test.setTimeout(1_200_000);
  const contexts: BrowserContext[] = [];
  try {
    const host = await person(browser, contexts, 1280, 800);
    // A real voice link says goodbye after the seat has gone. The test server has no SFU to say it to, so this puts
    // that late packet on the reader's own socket right behind "leave".
    let sayLateGoodbye = false;
    const reader = await person(browser, contexts, 390, 844, (page) =>
      page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((raw) => {
          server.send(raw);
          const msg = JSON.parse(String(raw));
          // a moment later, as the real one does: at once it would still find the seat
          if (sayLateGoodbye && msg.type === 'room:leave') setTimeout(() => server.send(JSON.stringify({ type: 'room:sfu', op: 'close', code: msg.code, reqId: 'late' })), 300);
        });
      })
    );
    const leaver = await person(browser, contexts, 844, 390);

    await tap(host, 'title-play-online-btn');
    const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
    await join(reader, code);
    await join(leaver, code);
    await host.getByTestId('lobby-room-rules').locator('summary').click();
    await tap(host, 'lobby-timer-preset-fast');
    await tap(host, 'lobby-fill-bots-btn');
    await tap(host, 'lobby-start-online-btn');
    await playOut([host, reader, leaver]);
    // Everybody has the button, host or not.
    for (const p of [host, reader, leaver]) await expect(p.getByTestId('gameover-online-rematch-btn')).toBeVisible();
    await shot(reader, '1-result-390x844');
    await shot(leaver, '1-result-844x390');
    await shot(host, '1-result-1280x800');

    // The reader opens the story; the host turns the mic on, then goes back alone.
    await tap(reader, 'gameover-story-btn');
    await expect(reader.getByTestId('story-scroll')).toBeVisible();
    await host.getByTestId('gameover-open-chat-btn').click();
    await host.getByTestId('drawer-voice-mic-btn').or(host.getByTestId('chat-compact-mic-btn')).first().click();
    await host.keyboard.press('Escape');
    await tap(host, 'gameover-online-rematch-btn');
    await expect(host.getByTestId('lobby-room-code')).toHaveText(code);
    await expect(host.getByTestId('lobby-mic-btn')).toHaveAttribute('aria-pressed', 'true');
    await expect(host.getByTestId('lobby-seat-reviewing')).toHaveCount(2);
    await expect(host.getByTestId('lobby-start-online-btn')).toContainText('đã về 1/3');
    await expect(reader.getByTestId('story-scroll')).toBeVisible(); // nobody else moved
    await shot(host, '2-host-back-1280x800');

    // One leaves for good.
    await leaver.getByRole('button', { name: 'Trang chủ' }).click();
    await expect(host.getByTestId('lobby-seat-reviewing')).toHaveCount(1);
    await expect(host.getByTestId('lobby-start-online-btn')).toContainText('đã về 1/2');

    // The host reloads in the lobby and lands in the lobby again.
    await host.reload();
    await expect(host.getByTestId('lobby-room-code')).toHaveText(code, { timeout: 30_000 });
    await expect(host.getByTestId('game-over-modal')).toHaveCount(0);
    await expect(host.getByTestId('lobby-seat-reviewing')).toHaveCount(1);

    // A newcomer joins by code: a lobby, nothing of the match.
    const fresh = await person(browser, contexts, 390, 844);
    await join(fresh, code);
    await expect(fresh.getByTestId('game-over-modal')).toHaveCount(0);
    await expect(fresh.getByTestId('lobby-seat-reviewing')).toHaveCount(1);
    await tap(fresh, 'lobby-chat-btn');
    await expect(fresh.getByTestId('lobby-chat-sheet')).toBeVisible();
    await expect(fresh.getByTestId('lobby-chat-sheet').locator('li')).toHaveCount(0);
    await fresh.getByTestId('lobby-chat-input').fill('chào cả làng');
    await tap(fresh, 'lobby-chat-send-btn');
    await expect(fresh.getByTestId('lobby-chat-sheet')).toContainText('chào cả làng');
    await shot(fresh, '3-newcomer-chat-390x844');
    await fresh.getByTestId('lobby-chat-input').press('Escape'); // from inside the sheet
    await expect(fresh.getByTestId('lobby-chat-sheet')).toHaveCount(0);
    await shot(fresh, '3-newcomer-lobby-390x844');
    await fresh.setViewportSize({ width: 844, height: 390 });
    await shot(fresh, '3-newcomer-lobby-844x390');
    await fresh.setViewportSize({ width: 390, height: 844 });

    // The reader, still on the result, reads it and answers; a reload keeps them on the result.
    await reader.getByTestId('story-close-btn').click();
    await reader.getByTestId('gameover-open-chat-btn').click();
    await expect(reader.getByText('chào cả làng')).toBeVisible();
    await reader.getByTestId('chat-message-input').fill('đọc tranh đã');
    await reader.getByTestId('chat-message-input').press('Enter');
    await tap(host, 'lobby-chat-btn');
    await expect(host.getByTestId('lobby-chat-sheet')).toContainText('đọc tranh đã');
    await shot(host, '4-host-lobby-chat-1280x800');
    await host.getByTestId('lobby-chat-input').press('Escape');
    await expect(host.getByTestId('lobby-room-code')).toBeVisible(); // only the chat closed
    await reader.reload();
    await expect(reader.getByTestId('game-over-modal')).toBeVisible({ timeout: 40_000 });
    await tap(reader, 'gameover-story-btn');
    await expect(reader.getByTestId('story-scroll')).toBeVisible();

    // The host changes the table and deals while the reader is still in the scroll: everybody seated gets a card.
    await host.getByTestId('lobby-room-rules').locator('summary').click(); // folded again after the reload
    await tap(host, 'lobby-custom-size-inc');
    await tap(host, 'lobby-fill-bots-btn');
    await expect(reader.getByTestId('story-scroll')).toBeVisible();
    await tap(host, 'lobby-start-online-btn');
    await expect(reader.getByTestId('role-card')).toBeVisible({ timeout: 30_000 });
    await expect(reader.getByTestId('story-scroll')).toHaveCount(0);
    await playOut([host, reader, fresh]);
    for (const p of [host, reader, fresh]) {
      await expect(p.getByTestId('gameover-online-rematch-btn')).toBeVisible();
      await tap(p, 'gameover-online-rematch-btn');
      await expect(p.getByTestId('lobby-room-code')).toHaveText(code);
    }
    await expect(host.getByTestId('lobby-seat-reviewing')).toHaveCount(0);
    await expect(host.getByTestId('lobby-start-online-btn')).toContainText('đã về 3/3');
    await shot(fresh, '5-all-back-390x844');
    await shot(host, '5-all-back-1280x800');

    // The holder leaves, then the heir: the join screen says nothing about the room given up.
    await tap(host, 'lobby-leave-room-btn');
    await expect(reader.getByText(/Bạn vừa trở thành Chủ Phòng mới/).first()).toBeVisible();
    sayLateGoodbye = true;
    await tap(reader, 'lobby-leave-room-btn');
    await expect(reader.getByTestId('lobby-join-code-input')).toBeVisible();
    await reader.waitForTimeout(1500); // long enough for an answer to the late packet to have arrived
    await expect(reader.getByText(/Chủ Phòng mới|chưa tham gia phòng/)).toHaveCount(0, { timeout: 1000 });
    expect([host, reader, leaver, fresh].flatMap((p) => p.errors)).toEqual([]);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
