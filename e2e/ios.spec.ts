// What Safari on an iPhone does differently from the desktop the other specs run on.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { forgetMatch } from './forget.ts';

const PHONE = { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true };

async function open(browser: Browser, init?: string): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(PHONE);
  await context.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await context.addInitScript({ path: 'e2e/clip-log.js' });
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

/** A narrator that only writes down its lines: headless browsers may have no voice of the game's languages. */
const RECORDING_NARRATOR = `
  window.__said = [];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => [{ lang: 'vi-VN', name: 'Linh' }], cancel() {}, speak: (u) => u.text && window.__said.push(u.text) } });
  localStorage.setItem('werewolf_bgm_muted', 'true'); // only effects are left to hear
  localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 20, dayDiscussSec: 90, dayVoteSec: 60 }));
`;

/** Loudest thing heard from now on; the effects bus idles at 0.0001. */
const listen = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __loud: number; __said: string[]; __audio: { peak(): number }; __ear?: number };
    w.__loud = 0;
    w.__said.length = 0;
    (window as unknown as { __clips: unknown[] }).__clips.length = 0;
    w.__ear ??= window.setInterval(() => (w.__loud = Math.max(w.__loud, w.__audio.peak())), 30);
  });
// `said`: the device's voice and the recorded lines alike.
const heard = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __said: string[]; __clips: { src: string }[]; __loud: number };
    return { said: [...w.__said, ...w.__clips.map((c) => c.src)], loud: w.__loud > 0.01 };
  });

/** A recorded line is sound like any other: let it end before listening for silence. */
const narratorDone = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(() => {
          const w = window as unknown as { __clips: { until: number; stopped: number | null }[]; __audioNow?: () => number };
          const last = w.__clips.at(-1);
          return !last || last.stopped !== null || last.until < w.__audioNow!();
        }),
      { timeout: 30_000 },
    )
    .toBe(true);

test('a device back in the middle of the night says nothing, whatever its role', async ({ browser }) => {
  test.setTimeout(150_000);
  const players: { page: Page; link: { cut: boolean; frames: number; sockets: { close(): Promise<void> }[] } }[] = [];
  for (let i = 0; i < 4; i++) {
    const { page } = await open(browser, RECORDING_NARRATOR);
    const link: (typeof players)[number]['link'] = { cut: false, frames: 0, sockets: [] };
    await page.routeWebSocket(/\/ws/, (ws) => {
      if (link.cut) return void ws.close();
      const server = ws.connectToServer();
      link.sockets.push(ws);
      server.onMessage((m) => {
        if (link.cut) return;
        if (String(m).includes('currentNightStep')) link.frames++;
        ws.send(m);
      });
    });
    await page.route('**/api/rooms/**', (r) => (link.cut ? r.abort() : r.continue()));
    await page.reload();
    players.push({ page, link });
  }
  const [host, ...guests] = players;
  await host.page.getByTestId('title-play-online-btn').tap();
  await expect(host.page.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  const code = (await host.page.getByTestId('lobby-room-code').innerText()).trim();
  for (const g of guests) {
    await g.page.getByTestId('title-play-online-btn').tap();
    await g.page.getByTestId('lobby-subtab-join').tap();
    await g.page.getByTestId('lobby-join-code-input').fill(code);
    await g.page.getByTestId('lobby-join-submit-btn').tap();
    await expect(g.page.getByTestId('lobby-guest-readonly-badge')).toBeAttached();
  }
  await host.page.getByTestId('lobby-start-online-btn').tap();
  const enter = async ({ page }: (typeof players)[number]) => {
    await page.getByTestId('role-card').tap();
    await page.getByTestId('role-card-enter-match-btn').tap();
  };
  // Three read their card and lock their phones; the night falls when the fourth has read hers.
  const [stays, ...away] = players;
  for (const p of away) await enter(p);
  for (const p of away) {
    p.link.cut = true;
    for (const s of p.link.sockets) await s.close().catch(() => {});
  }
  await listen(stays.page);
  await enter(stays);
  await expect.poll(async () => (await heard(stays.page)).said.length, { message: 'on time, the role is called' }).toBeGreaterThan(0);
  expect((await heard(stays.page)).loud).toBe(true);
  await stays.page.waitForTimeout(6000);
  for (const p of away) {
    await listen(p.page);
    p.link.frames = 0;
    p.link.cut = false;
  }
  for (const p of away) await expect.poll(() => p.link.frames, { message: 'back in the night', timeout: 40_000 }).toBeGreaterThan(0);
  await stays.page.waitForTimeout(3000);
  for (const [i, p] of away.entries()) expect.soft(await heard(p.page), `player ${i + 2}`).toEqual({ said: [], loud: false });
  for (const p of players) await p.page.context().close();
});

/** One human and bots, a few seconds into the first night; then the server's room frames stop, so only forged ones arrive. */
async function onlineWithBots(browser: Browser, init: string) {
  const { page } = await open(browser, init);
  const link = { frozen: false, last: '', send: (_message: object) => {} };
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    link.send = (message) => ws.send(JSON.stringify(message));
    server.onMessage((raw) => {
      const text = String(raw);
      if (link.frozen && text.includes('"room:')) return;
      if (text.includes('"room:match_state"')) link.last = text;
      ws.send(raw);
    });
  });
  await page.reload();
  await page.getByTestId('title-play-online-btn').tap();
  await expect(page.getByTestId('lobby-seat-filled-1').first()).toBeVisible();
  await page.getByTestId('lobby-fill-bots-btn').tap();
  await page.getByTestId('lobby-start-online-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();
  await expect.poll(() => link.last.includes('"currentNightStep":{')).toBe(true);
  await page.waitForTimeout(6000); // the bell and the first call die out
  await narratorDone(page);
  link.frozen = true;
  return { page, link, frame: JSON.parse(link.last) };
}

/** Which sounds are asked for, by name (`__calls`): the night step has sounds of its own, so loudness cannot tell them apart. */
const recordCalls = (page: Page) =>
  page.evaluate(async (path) => {
    const { sound } = await import(/* @vite-ignore */ path); // the dev server hands out the app's own instance
    const w = window as unknown as { __calls: string[] };
    w.__calls = [];
    const proto = Object.getPrototypeOf(sound);
    for (const name of Object.getOwnPropertyNames(proto)) {
      const real = Object.getOwnPropertyDescriptor(proto, name)!.value;
      if (name === 'constructor' || typeof real !== 'function') continue;
      sound[name] = function (...args: unknown[]) {
        w.__calls.push(name);
        return real.apply(this, args);
      };
    }
  }, '/src/utils/sound.ts');
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls.splice(0));

test('a throw that arrives old or at night makes no sound, and a phone whose clock is fast still hears a fresh one', async ({ browser }) => {
  const { page, link, frame } = await onlineWithBots(browser, `${RECORDING_NARRATOR} const now = Date.now; Date.now = () => now() + 60_000;`);
  const [from, to] = (frame.view.players as { id: string }[]).map((p) => p.id).filter((id) => id.startsWith('bot_'));
  const send = (view: object) =>
    link.send({ ...frame, serverNow: Date.now(), view: { ...frame.view, gate: null, phaseStartedAt: Date.now(), phaseEndsAt: Date.now() + 60_000, ...view } });
  const toss = (id: string, age: number) =>
    link.send({ type: 'room:prop', code: frame.code, event: { id, propType: 'tomato', fromPlayerId: from, targetPlayerId: to, timestamp: Date.now() - age } });
  send({ phase: 'day_discussion', currentNightStep: null });
  await page.waitForTimeout(1500);
  await listen(page);
  toss('old', 30_000); // a room read again over HTTP, or frames a frozen page gets all at once
  await page.waitForTimeout(2000);
  expect((await heard(page)).loud).toBe(false);
  toss('fresh', 0);
  await expect.poll(async () => (await heard(page)).loud).toBe(true);
  // Thrown just before nightfall, delivered after it (the night's state comes first in an HTTP answer).
  send({ round: 2, nightStepIndex: 0 });
  await page.waitForTimeout(1500);
  await recordCalls(page);
  toss('after_dark', 500);
  await page.waitForTimeout(1000);
  expect(await calls(page)).not.toContain('playThrowWhoosh');
  await page.context().close();
});

// The table heard the dusk at the night gate, before step 0: a device that missed the gate must stay quiet about it.
for (const [title, nightStepIndex, knock, missedDay] of [
  ['back in the first step of a later night, the bell rings and the dusk news is not heard again', 0, 'playNightBell', false],
  ['back in a later step of the night, the dusk news is shown but not heard again', 1, 'playNightStepEnd', false],
  ['away for a whole day and back as the next night falls, the bell rings here too', 0, 'playNightBell', true],
] as const) test(title, async ({ browser }) => {
  const { page, link, frame } = await onlineWithBots(browser, RECORDING_NARRATOR);
  const send = (view: object) =>
    link.send({ ...frame, serverNow: Date.now(), view: { ...frame.view, gate: null, phaseStartedAt: Date.now(), phaseEndsAt: Date.now() + 60_000, ...view } });
  // What this device saw before its link dropped: the vote, or (away all day) still the night before.
  if (!missedDay) send({ phase: 'day_voting', currentNightStep: null });
  await page.waitForTimeout(3000);
  await recordCalls(page);
  const news = {
    id: 'old_dusk', kind: 'dusk', round: 1, badge: 'Tin', headline: 'Tin thử', gmQuote: '', spokenNarration: 'Lời hoàng hôn cũ',
    chatMessageText: '', dayBarSummary: '', victims: [], publicEvents: [], privateNotice: null, aliveCount: 4, totalCount: 4, ctaLabel: 'Tiếp', isHumanDead: false,
  };
  await page.evaluate(() => void ((window as unknown as { __said: string[] }).__said.length = 0));
  await calls(page);
  send({ nightStepIndex, announcement: news, ...(missedDay ? { round: 2 } : {}) });
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible();
  await page.waitForTimeout(3500);
  const asked = await calls(page);
  const said = (await heard(page)).said;
  expect(asked).toContain(knock); // the knock every device gets, and proof the names are heard
  expect(asked.filter((n) => n !== knock && /^play(NightBell|Gavel|GhostWail|GMAnnouncement|Death|DayGong)$/.test(n))).toEqual([]);
  expect(said).not.toContain(news.spokenNarration);
  await page.context().close();
});

test('in an Online room an iPhone plays the recorded narrator and never the device voice', async ({ browser }) => {
  const { page } = await onlineWithBots(
    browser,
    `${RECORDING_NARRATOR} Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari' });`,
  );
  await expect.poll(async () => (await heard(page)).said.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said)).toEqual([]);
  await page.context().close();
});

test('a sound booked before a lock does not ring out on unlocking', async ({ browser }) => {
  const { page } = await open(browser, `${RECORDING_NARRATOR} window.AudioContext = class extends AudioContext { constructor() { super(); window.__ctx = this; } };`);
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap(); // night falls: the bell books a howl 2 to 5 s ahead
  await page.waitForTimeout(800);
  await page.getByTestId('hud-pause-btn').tap(); // nothing new is booked from here
  await page.waitForTimeout(500);
  const audio = (act: 'suspend' | 'resume') => page.evaluate((a) => (window as unknown as { __ctx: AudioContext }).__ctx[a](), act);
  await audio('suspend');
  await page.waitForTimeout(2000);
  await audio('resume');
  await page.waitForTimeout(150); // the meter still holds the drums from before the lock
  await listen(page);
  await page.waitForTimeout(4000);
  expect((await heard(page)).loud).toBe(false);
  await page.context().close();
});

test('the echo of what was ringing at a lock does not sound on unlocking', async ({ browser }) => {
  const { page } = await open(browser, `${RECORDING_NARRATOR} window.AudioContext = class extends AudioContext { constructor() { super(); window.__ctx = this; } };`);
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();
  await page.waitForTimeout(800);
  await page.getByTestId('hud-pause-btn').tap(); // nothing else is booked from here
  await page.waitForTimeout(5000); // the opening sounds die out
  await page.evaluate(async (path) => (await import(/* @vite-ignore */ path)).sound.playNightBell(), '/src/utils/sound.ts');
  /** Loudest output over the next moment; the echo is far below what `heard` calls loud. */
  const level = () =>
    page.evaluate(async () => {
      let top = 0;
      for (let i = 0; i < 16; i++) {
        top = Math.max(top, (window as unknown as { __audio: { peak(): number } }).__audio.peak());
        await new Promise((r) => setTimeout(r, 50));
      }
      return top;
    });
  const audio = (act: 'suspend' | 'resume') => page.evaluate((a) => (window as unknown as { __ctx: AudioContext }).__ctx[a](), act);
  await page.waitForTimeout(2800); // the howl runs from 2.1 to 5.1 s
  expect(await level(), 'locked while the howl rings').toBeGreaterThan(0.01);
  await audio('suspend');
  await page.waitForTimeout(2000);
  await audio('resume');
  await page.waitForTimeout(150); // the meter still holds the samples from before the lock
  expect(await level()).toBeLessThan(0.002);
  await page.context().close();
});

/** Solo, by day, the player alive (ask for the villager with `werewolf_pref_role`). Returns the props button. */
async function livingDay(page: Page) {
  const props = page.getByTestId('toggle-props-popover-btn');
  for (let match = 1; ; match++) {
    await page.getByTestId('title-quick-play-ai-btn').tap();
    await page.getByTestId('role-card').tap();
    await page.getByTestId('role-card-enter-match-btn').tap();
    let day = false;
    for (let i = 0; i < 60 && !day; i++) {
      for (const id of ['blindfold-skip-night-btn', 'night-death-continue-btn', 'gm-announcement-continue-btn']) {
        await page.getByTestId(id).tap({ timeout: 300 }).catch(() => {});
      }
      day = (await props.isVisible()) && (await page.getByTestId('gm-announcement-overlay').count()) === 0;
    }
    if (day) break;
    expect(match, 'a living villager by day within three matches').toBeLessThan(3);
    await forgetMatch(page);
    await page.goto('/');
  }
  return props;
}

test('a finger held on a seat tags it by day; while the seat is there to be picked a slow press still picks', async ({ browser }) => {
  test.setTimeout(150_000);
  const { page } = await open(browser, `localStorage.setItem('werewolf_pref_role', 'villager');`);
  await livingDay(page);
  // The mayor's and the lover's badge stay over a tag, so those two seats cannot show one.
  const seats = page.locator('[data-testid^="dock-player-bot_"]:not([disabled]):not(:has([data-badge="mayor"], [data-badge="lover"]))');
  const cdp = await page.context().newCDPSession(page);
  // A real touch: Chromium, like iOS Safari, fires no contextmenu for it here.
  const hold = async (tile: ReturnType<typeof seats.nth>) => {
    const box = (await tile.boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await page.waitForTimeout(800);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const tag = '[data-badge="wolf"], [data-badge="suspect"]';
  const talked = seats.nth(0);
  await hold(talked);
  await expect(talked.locator(tag)).toBeVisible({ timeout: 20_000 }); // the speaking badge goes first
  await expect(talked).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('day-console-go-vote-btn').tap();
  await expect(page.getByTestId('active-day-voting-console')).toBeVisible();
  const voted = seats.nth(1);
  await hold(voted);
  await expect(voted).toHaveAttribute('aria-pressed', 'true');
  await expect(voted.locator('[data-badge="speaking"]')).toHaveCount(0, { timeout: 20_000 });
  await expect(voted.locator(tag)).toHaveCount(0);
  await page.context().close();
});

test('a village rebuilt after a lost context throws nothing again', async ({ browser }) => {
  test.setTimeout(150_000);
  const { page } = await open(browser, `${RECORDING_NARRATOR} localStorage.setItem('werewolf_pref_role', 'villager');`);
  const props = await livingDay(page);
  await narratorDone(page); // the morning news is sound too
  await listen(page);
  await props.tap();
  await page.getByTestId('prop-btn-tomato').tap();
  await page.locator('[data-testid^="dock-player-"]:not([disabled])').nth(1).tap();
  await expect.poll(async () => (await heard(page)).loud).toBe(true);
  await page.getByTestId('hud-pause-btn').tap(); // the bots throw nothing while the game is paused
  await page.waitForTimeout(5000);
  await listen(page);
  const village = page.getByTestId('village-3d-canvas').locator('canvas');
  await village.evaluate((c: HTMLCanvasElement) => {
    (window as unknown as { __old: HTMLCanvasElement }).__old = c;
    (c.getContext('webgl2') ?? c.getContext('webgl'))!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  await expect.poll(() => village.evaluate((c) => c !== (window as unknown as { __old: Element }).__old)).toBe(true);
  await page.waitForTimeout(3000);
  expect((await heard(page)).loud).toBe(false);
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
