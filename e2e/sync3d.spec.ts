import { test, expect, type BrowserContext, type Page } from '@playwright/test';

// Two real browsers in one Online room: does what one player does in 3D reach the other's screen?
test('Online 3D sync: guest walking and throwing a prop is seen by the host', async ({ browser }) => {
  test.setTimeout(900_000); // up to 3 rooms, each with a full night, then the 3D checks
  const contexts: BrowserContext[] = [];
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
    contexts.push(ctx);
    return ctx.newPage();
  };
  const isDay = (p: Page) => p.getByTestId('day-discussion-console').isVisible().catch(() => false);
  try {
    let host!: Page;
    let guest!: Page;
    let guestId: string | null = null;
    // Both humans must survive night 1 (one walks and throws, the other watches): a death means a new room.
    let bothAlive = false;
    for (let attempt = 1; attempt <= 3 && !bothAlive; attempt++) {
      for (const ctx of contexts.splice(0)) await ctx.close();
      host = await open();
      guest = await open();
      await Promise.all([host.goto('/'), guest.goto('/')]);

      await host.getByTestId('title-play-online-btn').click();
      const code = (await host.getByTestId('lobby-room-code').innerText()).trim();
      await guest.getByTestId('title-play-online-btn').click();
      await guest.getByTestId('lobby-subtab-join').click();
      await guest.getByTestId('lobby-join-code-input').fill(code);
      await guest.getByTestId('lobby-join-submit-btn').click();
      await expect(guest.getByTestId('lobby-guest-readonly-badge')).toBeVisible();
      await expect(host.getByTestId('lobby-human-count')).toContainText('2');
      const fill = host.getByTestId('lobby-fill-bots-btn');
      if (await fill.isVisible()) await fill.click();
      await host.getByTestId('lobby-start-online-btn').click();
      for (const p of [host, guest]) {
        await expect(p.getByTestId('role-card-modal')).toBeVisible({ timeout: 20_000 });
        await p.getByTestId('role-card').click(); // the button shows once the card is turned
        await p.getByTestId('role-card-enter-match-btn').click();
      }

      // Mic rules by phase and role: at night a living non-wolf has no mic at all (sleeping or on their own turn),
      // a wolf keeps the private 'wolf' channel; by day nobody is locked. Night 1 can end within seconds, so decide from ONE
      // page evaluation (separate awaits race with the phase change).
      await expect(host.locator('[data-testid="night-blindfold-overlay"], [data-testid="active-night-role-console"], [data-testid="hud-mic-toggle-btn"]').first()).toBeAttached({ timeout: 15_000 });
      const snap = await host.evaluate(() => {
        const mic = document.querySelector('[data-testid="hud-mic-toggle-btn"]') as HTMLButtonElement | null;
        return { night: /Đêm \d+/i.test(document.querySelector('[data-testid="moon-dial"]')?.getAttribute('aria-label') ?? ''), channel: mic?.dataset.voiceChannel, disabled: mic?.disabled, hasMic: !!mic };
      });
      if (snap.night && snap.hasMic) expect(snap.channel).toBe('wolf');
      if (!snap.night && snap.hasMic) expect(snap.disabled).toBe(false);

      // Push the night forward with the real in-game controls (host may skip bot steps; humans confirm/skip own turn).
      guestId = await guest.evaluate(() => sessionStorage.getItem('werewolf_client_uid'));
      expect(guestId).toBeTruthy();
      const clickers = [
        'auto-gm-next-step-btn',
        'blindfold-skip-step-btn',
        'skip-skill-cutscene-btn',
        'gm-announcement-continue-btn',
        'night-death-continue-btn',
      ];
      // Wall clock, not a number of tries: the longest legal night is 10s grace + 35s wolves + 20s for each of the six
      // other night roles = 165s, and a busy machine makes every try slower.
      const dawnBy = Date.now() + 210_000;
      while (Date.now() < dawnBy && !((await isDay(guest)) && (await isDay(host)))) {
        for (const p of [host, guest]) {
          for (const id of clickers) {
            const b = p.getByTestId(id);
            if (await b.isVisible().catch(() => false)) await b.click({ timeout: 500 }).catch(() => {});
          }
        }
        await host.waitForTimeout(600);
      }
      if (!(await isDay(guest))) {
        const dump = async (p: Page) =>
          (await p.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 700);
        console.log('HOST:', await dump(host));
        console.log('GUEST:', await dump(guest));
        const ids = async (p: Page) =>
          p.evaluate(() => [...document.querySelectorAll('[data-testid]')].filter((e) => (e as HTMLElement).offsetParent).map((e) => e.getAttribute('data-testid')).join(','));
        console.log('HOST TESTIDS:', (await ids(host)).slice(0, 900));
      }
      expect(await isDay(guest), 'night 1 never reached day').toBe(true);
      bothAlive = (await host.locator('[data-ghost]').count()) + (await guest.locator('[data-ghost]').count()) === 0;
    }
    test.skip(!bothAlive, 'a human died on night 1 in 3 rooms in a row');

    // Dismiss any late dawn modal so keyboard reaches the 3D canvas (never press blind Escape, which opens Pause).
    for (const p of [host, guest]) {
      for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn']) {
        const b = p.getByTestId(id);
        if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
      }
    }

    // 1) Movement: guest walks forward; on the host screen the guest must move RELATIVE to a seated bot
    //    (the host camera drifts on its own, so absolute screen deltas prove nothing).
    const plate = host.locator(`[data-testid="player-nameplate"][data-player-id="${guestId}"]`);
    // A bot killed on night 1 has its plate hidden: measure against one still alive.
    const ref = host.locator('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]').first();
    await expect(plate).toBeVisible({ timeout: 10_000 });
    await expect(ref).toBeVisible({ timeout: 10_000 });
    const rel = async () => {
      const [g, r] = await Promise.all([plate.boundingBox(), ref.boundingBox()]);
      return { x: g!.x - r!.x, y: g!.y - r!.y };
    };
    const before = await rel();
    // WASD is a window keydown listener, so no canvas click is needed (clicking WebGL in headless can hang).
    await guest.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await guest.keyboard.down('KeyW');
    await guest.waitForTimeout(1500);
    await guest.keyboard.up('KeyW');
    await host.waitForTimeout(1500);
    const after = await rel();
    const moved = Math.hypot(after.x - before.x, after.y - before.y);
    expect(moved, `host saw guest move ${moved.toFixed(1)}px relative to a seated bot`).toBeGreaterThan(10);

    // 1b) Mobile D-pad (390x844): virtual-dpad must appear without collapsing HUD first, stay above bottom dock, and move player.
    await guest.setViewportSize({ width: 390, height: 844 });
    const dpad = guest.getByTestId('virtual-dpad');
    await expect(dpad).toBeVisible({ timeout: 5_000 });
    const [dpadBox, dockBox] = await Promise.all([
      dpad.boundingBox(),
      guest.locator('[data-tour-id="bottom-dock"]').boundingBox(),
    ]);
    expect(dpadBox && dockBox).toBeTruthy();
    expect(dpadBox!.y + dpadBox!.height).toBeLessThanOrEqual(dockBox!.y + 4);
    const upCenter = (await guest.getByTestId('dpad-up-btn').boundingBox())!;
    // Push the stick DOWN (mirror of the up target): after 1.5s of KeyW the guest can be right against the fire
    // or a neighbour's stool, so "forward" is blocked and would read as 0px.
    await guest.mouse.move(upCenter.x + upCenter.width / 2, 2 * (dpadBox!.y + dpadBox!.height / 2) - (upCenter.y + upCenter.height / 2));
    await guest.mouse.down();
    await guest.waitForTimeout(1100);
    await guest.mouse.up();
    await host.waitForTimeout(900);
    const afterDpad = await rel();
    const dpadMoved = Math.hypot(afterDpad.x - after.x, afterDpad.y - after.y);
    expect(dpadMoved, `host saw mobile D-pad move ${dpadMoved.toFixed(1)}px`).toBeGreaterThan(6);
    await guest.setViewportSize({ width: 1280, height: 800 });

    // 2) Prop: guest arms a tomato and throws it at the host; host must see a reaction badge.
    await guest.getByTestId('toggle-props-popover-btn').click();
    await guest.getByTestId('prop-btn-tomato').click();
    const hostId = await host.evaluate(() => sessionStorage.getItem('werewolf_client_uid'));
    await guest.getByTestId(`dock-player-${hostId}`).click();
    await expect(host.getByTestId('character-prop-reaction').first()).toBeVisible({ timeout: 8_000 });
  } finally {
    for (const ctx of contexts) await ctx.close();
  }
});
