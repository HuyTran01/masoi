import { test, expect, type BrowserContext, type Page } from '@playwright/test';

async function attachErrorTracker(page: Page, label: string, errors: string[]) {
  page.on('pageerror', (err) => {
    errors.push(`[${label} pageerror] ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore benign dev-mode HMR / WebGL fallback warnings in headless CI
      if (text.includes('WebSocket') && text.includes('vite')) return;
      errors.push(`[${label} console.error] ${text}`);
    }
  });
}

async function setLanguageOnTitle(page: Page, lang: 'vi' | 'en') {
  // The language select lives in the title menu drawer
  await page.getByTestId('title-menu-btn').click();
  const select = page.getByTestId('language-select');
  await expect(select).toBeVisible();
  await select.selectOption(lang);
  // The drawer takes focus a frame after it opens: Escape before that lands outside it and is lost.
  await select.focus();
  await page.keyboard.press('Escape');
  await expect(select).toBeHidden();
}

test.describe('[Wave 5 Tier B] Multi-Context Browser E2E (Online + GM Assistant)', () => {
  test('Online Multiplayer: 4 browser contexts (Host vi, Guest vi, Guest en, Mobile Guest vi)', async ({
    browser,
  }) => {
    const errors: string[] = [];
    const contexts: BrowserContext[] = [];

    try {
      const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await hostCtx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      const guestViCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await guestViCtx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      const guestEnCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await guestEnCtx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      const mobileGuestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await mobileGuestCtx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      contexts.push(hostCtx, guestViCtx, guestEnCtx, mobileGuestCtx);

      const hostPage = await hostCtx.newPage();
      const guestViPage = await guestViCtx.newPage();
      const guestEnPage = await guestEnCtx.newPage();
      const mobilePage = await mobileGuestCtx.newPage();

      await attachErrorTracker(hostPage, 'host-vi', errors);
      await attachErrorTracker(guestViPage, 'guest-vi', errors);
      await attachErrorTracker(guestEnPage, 'guest-en', errors);
      await attachErrorTracker(mobilePage, 'mobile-vi', errors);

      await Promise.all([
        hostPage.goto('/'),
        guestViPage.goto('/'),
        guestEnPage.goto('/'),
        mobilePage.goto('/'),
      ]);

      // Verify language selector strictly exposes only vi & en
      await hostPage.getByTestId('title-menu-btn').click();
      const langOptions = await hostPage
        .getByTestId('language-select')
        .locator('option')
        .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
      expect(langOptions).toEqual(['vi', 'en']);
      await hostPage.getByTestId('language-select').focus(); // same as setLanguageOnTitle
      await hostPage.keyboard.press('Escape');
      await expect(hostPage.getByTestId('language-select')).toBeHidden();

      // Set guestEn to English
      await setLanguageOnTitle(guestEnPage, 'en');

      // Host opens Online Lobby & creates room
      await hostPage.getByTestId('title-play-online-btn').click();
      await expect(hostPage.getByTestId('room-lobby-modal')).toBeVisible();
      await expect(hostPage.getByTestId('lobby-room-code')).toBeVisible();
      const roomCode = (await hostPage.getByTestId('lobby-room-code').innerText()).trim();
      expect(roomCode.length).toBeGreaterThanOrEqual(4);

      // All 3 guests join the Host's room code
      const joinGuest = async (page: Page) => {
        await page.getByTestId('title-play-online-btn').click();
        await expect(page.getByTestId('room-lobby-modal')).toBeVisible();
        await page.getByTestId('lobby-subtab-join').click();
        await page.getByTestId('lobby-join-code-input').fill(roomCode);
        await page.getByTestId('lobby-join-submit-btn').click();
        await expect(page.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
      };

      await joinGuest(guestViPage);
      await joinGuest(guestEnPage);
      await joinGuest(mobilePage);

      // Host verifies 4 humans joined, fills bots if needed to reach min room size, and starts
      await expect(hostPage.getByTestId('lobby-human-count')).toContainText('4');
      const fillBtn = hostPage.getByTestId('lobby-fill-bots-btn');
      if (await fillBtn.isVisible()) {
        await fillBtn.click();
      }
      await hostPage.getByTestId('lobby-start-online-btn').click();

      // Verify authoritative Role Card modal opens reliably on all 4 contexts!
      for (const page of [hostPage, guestViPage, guestEnPage, mobilePage]) {
        await expect(page.getByTestId('role-card-modal')).toBeVisible({ timeout: 20_000 });
        await page.getByTestId('role-card').click(); // the button shows once the card is turned
        await page.getByTestId('role-card-enter-match-btn').click();
      }

      // Verify localized HUD on EN guest vs VI host
      const enBody = await guestEnPage.locator('body').innerText();
      const viBody = await hostPage.locator('body').innerText();
      expect(enBody).toMatch(/Night|Dawn|Day|Survivors|Alive/i);
      expect(viBody).toMatch(/Đêm|Bình Minh|Ngày|Sống sót|Còn sống/i);

      // F5 mid-match: the guest must land back in the running match without retyping the code
      await guestViPage.reload();
      await expect(guestViPage.getByTestId('room-lobby-modal')).toBeHidden({ timeout: 20_000 });
      // phase and round now live on the moon dial
      await expect(guestViPage.getByTestId('moon-dial')).toHaveAttribute('aria-label', /Đêm|Ngày|Bỏ phiếu/i, { timeout: 20_000 });

      // Verify zero console/page errors across all 4 browser contexts
      expect(errors).toEqual([]);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });

  test('GM Assistant (?gm=CODE): Host virtual deck + 2 guests claim seats + Rematch redeal', async ({
    browser,
  }) => {
    const errors: string[] = [];
    const contexts: BrowserContext[] = [];

    try {
      const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await hostCtx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      const guest1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await guest1Ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      const guest2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await guest2Ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
      contexts.push(hostCtx, guest1Ctx, guest2Ctx);

      const hostPage = await hostCtx.newPage();
      const guest1Page = await guest1Ctx.newPage();
      const guest2Page = await guest2Ctx.newPage();

      await attachErrorTracker(hostPage, 'gm-host', errors);
      await attachErrorTracker(guest1Page, 'gm-guest-1', errors);
      await attachErrorTracker(guest2Page, 'gm-guest-2', errors);

      await hostPage.goto('/');
      await hostPage.getByTestId('title-play-gm-btn').click();
      await expect(hostPage.getByTestId('room-lobby-modal')).toBeVisible();
      await hostPage.getByTestId('lobby-gm-virtual-deck-btn').click();
      await hostPage.getByTestId('lobby-open-gm-panel-btn').click();

      await expect(hostPage.getByTestId('gm-host-standalone-shell')).toBeVisible();
      const gmCode = (await hostPage.getByTestId('gm-host-room-code').innerText()).trim();
      expect(gmCode.length).toBeGreaterThanOrEqual(4);

      // Both mobile guests open direct ?gm=CODE invite URL & claim seats during setup (before match starts)
      const joinGmGuest = async (page: Page, name: string) => {
        await page.goto(`/?gm=${encodeURIComponent(gmCode)}`);
        await expect(page.getByTestId('gm-player-card-view')).toBeVisible();
        await page.getByTestId('gm-player-name-input').fill(name);
        await page.getByTestId('gm-player-join-btn').click();
        await expect(page.getByTestId('gm-player-seat-name')).toBeVisible();
      };

      await joinGmGuest(guest1Page, 'Lan');
      await joinGmGuest(guest2Page, 'Minh');

      // During setup, virtual_deck roles MUST stay masked to prevent seat-hopping leaks
      await expect(guest1Page.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
      await expect(guest2Page.getByTestId('gm-waiting-for-deal-card')).toBeVisible();
      await expect(guest1Page.getByTestId('gm-reveal-my-card-btn')).toHaveCount(0);
      await expect(guest2Page.getByTestId('gm-reveal-my-card-btn')).toHaveCount(0);

      // Host starts match to deal virtual cards to claimed seats
      await hostPage.getByTestId('gm-start-match-btn').click();

      // Both guests automatically receive their private reveal card & MUST NOT see GM host controls
      await expect(guest1Page.getByTestId('gm-reveal-my-card-btn')).toBeVisible({ timeout: 10000 });
      await expect(guest2Page.getByTestId('gm-reveal-my-card-btn')).toBeVisible({ timeout: 10000 });
      await guest1Page.getByTestId('gm-reveal-my-card-btn').click();
      await guest2Page.getByTestId('gm-reveal-my-card-btn').click();
      await expect(guest1Page.getByTestId('gm-revealed-role-name')).toBeVisible();
      await expect(guest2Page.getByTestId('gm-revealed-role-name')).toBeVisible();
      await expect(guest1Page.getByTestId('gm-host-standalone-shell')).toHaveCount(0);
      await expect(guest2Page.getByTestId('gm-host-standalone-shell')).toHaveCount(0);

      // Host resets match for rematch redeal
      await hostPage.getByTestId('gm-menu-btn').click();
      await hostPage.getByTestId('gm-reset-match-btn').click();
      await hostPage.getByTestId('gm-confirm-reset-btn').click();
      await expect(hostPage.getByTestId('gm-setup-panel')).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });
});

// A tab in the background at dawn (the death film only plays on a visible one): coming back after the server's reading
// time, neither film nor poster may cover the running day. Same rule on every machine, so it tells no role.
test('back too late to a dawn: no film and no poster over the running day', async ({ browser }) => {
  test.setTimeout(420_000);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
    await ctx.addInitScript(() => {
      localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 10, dayDiscussSec: 120, dayVoteSec: 30 }));
      let hidden = false;
      Object.defineProperty(document, 'hidden', { get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
      (window as unknown as { __hide: (h: boolean) => void }).__hide = (h) => {
        hidden = h;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const page = await ctx.newPage();
    const hide = (h: boolean) => page.evaluate((v) => (window as unknown as { __hide: (h: boolean) => void }).__hide(v), h);
    await page.goto('/');
    await page.getByTestId('title-play-online-btn').click();
    await expect(page.getByTestId('lobby-room-code')).toBeVisible();
    // The room code shows before the server has seated us: a "fill" clicked that early is dropped.
    await expect(async () => {
      await page.getByTestId('lobby-fill-bots-btn').click({ timeout: 2000 });
      await expect(page.getByTestId('lobby-start-online-btn')).toBeEnabled({ timeout: 3000 });
    }).toPass();
    await page.getByTestId('lobby-start-online-btn').click();
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
    await hide(true);
    const board = page.getByTestId('gm-announcement-overlay').or(page.getByTestId('night-death-cinematic-overlay'));
    await expect(board.first()).toBeVisible({ timeout: 300_000 });
    await hide(false); // back in time: the board stays
    await expect(board.first()).toBeVisible();
    await hide(true);
    await page.waitForTimeout(14_000); // past the longest reading time of a dawn
    await hide(false);
    await expect(page.getByTestId('night-death-cinematic-overlay')).toHaveCount(0, { timeout: 1500 });
    // The night may have taken me: my own death is told on a sheet that waits for my tap.
    if (await page.locator('[data-ghost]').count()) await page.getByTestId('gm-announcement-continue-btn').click();
    // The board belongs to the talk gate: it goes when the gate opens, 30 s after dawn at the latest.
    await expect(board).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId('moon-dial')).toHaveAttribute('aria-label', /ngày/i);
    await page.reload(); // arriving late by another road
    await expect(page.getByTestId('moon-dial')).toHaveAttribute('aria-label', /ngày/i, { timeout: 30_000 });
    await page.waitForTimeout(3000);
    await expect(board).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

// Leaving an Online match is for good (the room refuses a started match), and a rated match still counts a loss.
test('the leave question of an Online match says there is no way back', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByTestId('title-play-online-btn').click();
    await expect(page.getByTestId('lobby-room-code')).toBeVisible();
    await expect(async () => {
      await page.getByTestId('lobby-fill-bots-btn').click({ timeout: 2000 });
      await expect(page.getByTestId('lobby-start-online-btn')).toBeEnabled({ timeout: 3000 });
    }).toPass();
    await page.getByTestId('lobby-start-online-btn').click();
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
    await page.getByTestId('hud-pause-btn').click();
    await page.getByTestId('pause-leave-btn').click();
    const ask = page.getByTestId('pause-modal').getByRole('alert');
    await expect(ask).toContainText('không vào lại được');
    await expect(ask).toContainText('thua vẫn bị trừ');
    await expect(ask.getByRole('button', { name: 'Ở lại' })).toBeInViewport();
    await expect(ask.getByRole('button', { name: 'Rời ván' })).toBeInViewport();
  } finally {
    await ctx.close();
  }
});

// Seats sit 2px apart on a phone: nothing on one card (friend button and its hit area, corner badge) may take a
// tap meant for the next one, or the wrong person gets a friend request.
const tapsStolenByNeighbour = (page: Page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-testid^="dock-player-"]')].map((b) => b.parentElement!);
    const bad: string[] = [];
    cards.forEach((card, k) => {
      const r = card.querySelector('[data-testid^="dock-player-"]')!.getBoundingClientRect();
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++) {
          const hit = document.elementFromPoint(r.left + r.width * (0.1 + 0.2 * i), r.top + r.height * (0.1 + 0.2 * j));
          const owner = cards.findIndex((c) => c.contains(hit));
          if (owner >= 0 && owner !== k) bad.push(`seat ${k + 1} <- seat ${owner + 1} at ${i},${j}`);
        }
    });
    return bad;
  });

// The add-friend button never sits on the eyes, nose or mouth of the portrait it shares a card with.
const friendButtonsOnFaces = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-tour-id="seats"] [data-testid^="quick-friend-"]')].flatMap((button) => {
      const card = button.closest('[data-testid^="dock-player-"]')?.parentElement ?? button.parentElement!.parentElement!;
      const p = card.querySelector('svg[viewBox="-50 -62 100 100"]')!.getBoundingClientRect();
      const b = button.getBoundingClientRect();
      const x = Math.min(b.right, p.left + p.width * 0.64) - Math.max(b.left, p.left + p.width * 0.36);
      const y = Math.min(b.bottom, p.top + p.height * 0.75) - Math.max(b.top, p.top + p.height * 0.45);
      return x > 0.5 && y > 0.5 ? [`${button.getAttribute('data-testid')} ${x.toFixed(1)}x${y.toFixed(1)}`] : [];
    })
  );

// Short landscape: every seat takes its own taps, none of it under the buttons or off the screen.
const unreachableSeats = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="dock-player-"]')].flatMap((seat, k) => {
      const r = seat.getBoundingClientRect();
      const reached = [0.15, 0.5, 0.85].every((x) =>
        [0.15, 0.5, 0.85].every((y) => seat.parentElement!.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y)))
      );
      return reached && r.width >= 43.5 && r.height >= 43.5 ? [] : [`seat ${k + 1}`];
    })
  );

// A tap in the middle of a card picks that seat: nothing else on the card may sit there.
const centresMissed = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="dock-player-"]')].flatMap((seat, k) => {
      seat.scrollIntoView({ inline: 'nearest', block: 'nearest' }); // the narrow row scrolls sideways
      const r = seat.getBoundingClientRect();
      return seat.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) ? [] : [`seat ${k + 1}`];
    })
  );

for (const size of [6, 8, 16, 20]) {
  test(`Online discussion on phones: every seat card keeps its own taps (${size} seats)`, async ({ browser }) => {
    test.setTimeout(900_000); // up to 4 rooms, each with a whole Online night in real time
    const contexts: BrowserContext[] = [];
    try {
      let host!: Page;
      // Night 1 is random: it can kill a human (the host then has a ghost's pad, a dead friend has no face) or end a
      // small match outright. Only a table where both humans see the day has what this test looks at.
      let ready = false;
      for (let attempt = 1; attempt <= 4 && !ready; attempt++) {
        for (const ctx of contexts.splice(0)) await ctx.close();
        const pages: Page[] = [];
        for (let i = 0; i < 2; i++) {
          const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
          await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
          await ctx.addInitScript((n) => localStorage.setItem('werewolf_pref_village_size', n), String(size));
          contexts.push(ctx);
          const page = await ctx.newPage();
          await page.goto('/');
          pages.push(page);
        }
        const guest = pages[1];
        host = pages[0];
        await host.getByTestId('title-play-online-btn').click();
        const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
        await guest.getByTestId('title-play-online-btn').click();
        await guest.getByTestId('lobby-subtab-join').click();
        await guest.getByTestId('lobby-join-code-input').fill(code);
        await guest.getByTestId('lobby-join-submit-btn').click();
        await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
        await host.getByTestId('lobby-fill-bots-btn').click();
        await host.getByTestId('lobby-start-online-btn').click();
        for (const page of pages) {
          await page.getByTestId('role-card').click();
          await page.getByTestId('role-card-enter-match-btn').click();
        }

        // Play the night on both phones until the village is talking (or the match is already over).
        await expect
          .poll(
            async () => {
              if ((await host.getByTestId('day-discussion-console').isVisible()) || (await host.getByTestId('game-over-modal').isVisible())) return true;
              for (const page of pages) {
                const night = page.getByTestId('active-night-role-console');
                if (await night.isVisible()) await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click({ timeout: 800 }).catch(() => {});
                for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-jump-my-turn-btn', 'role-console-seer-confirm-btn', 'role-console-confirm-btn']) {
                  const b = page.getByTestId(id).first();
                  if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
                }
              }
              return false;
            },
            { timeout: 180_000, intervals: [500] }
          )
          .toBe(true);
        await host.getByTestId('gm-announcement-continue-btn').click({ timeout: 2000 }).catch(() => {});
        ready =
          (await host.getByTestId('day-discussion-console').isVisible()) &&
          (await host.locator('[data-ghost]').count()) + (await guest.locator('[data-ghost]').count()) === 0;
      }
      expect(ready, 'both humans alive on day 1 in one of 4 rooms').toBe(true);
      const friendButton = host.locator('[data-tour-id="seats"] [data-testid^="quick-friend-"]');
      for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
        await host.setViewportSize({ width, height });
        await host.waitForTimeout(900); // the row re-measures itself
        if (process.env.SHOTS) await host.screenshot({ path: `${process.env.SHOTS}/after-final-${size}-${width}.png` });
        expect(await tapsStolenByNeighbour(host), `${width}x${height}`).toEqual([]);
        expect(await friendButtonsOnFaces(host), `${width}x${height}`).toEqual([]);
        // soft: one run names every screen that is wrong
        expect.soft(await centresMissed(host), `${width}x${height}`).toEqual([]);
        await expect.soft(friendButton, `${width}x${height}: narrow cards carry no friend button`).toHaveCount(0);
        // 9+ on an upright phone: every seat is on screen, nothing to swipe to.
        if (size > 8 && width < height)
          for (const seat of await host.locator('[data-testid^="dock-player-"]').all()) await expect(seat).toBeInViewport({ ratio: 1 });
        if (width > height) expect.soft(await unreachableSeats(host), `${width}x${height}`).toEqual([]);
      }
      // Wide cards keep the button, clear of the face (a full village is narrow even on a desktop).
      if (size <= 8) {
        await host.setViewportSize({ width: 1280, height: 800 });
        await expect(friendButton).toBeVisible();
        expect(await friendButtonsOnFaces(host)).toEqual([]);
        expect(await centresMissed(host)).toEqual([]);
        await host.setViewportSize({ width: 390, height: 844 });
      }
      // Still seated: no stick or jump over the village; "walk" brings them up and "back to seat" puts them away.
      await expect(host.getByTestId('dpad-jump-btn')).toHaveCount(0);
      await host.getByTestId('toggle-props-popover-btn').click();
      await host.getByTestId('walk-toggle-btn').click();
      await expect(host.getByTestId('dpad-jump-btn')).toBeVisible();
      await host.getByTestId('dpad-return-seat-btn').click();
      await expect(host.getByTestId('virtual-dpad')).toHaveCount(0);
    } finally {
      await Promise.all(contexts.map((c) => c.close()));
    }
  });
}
