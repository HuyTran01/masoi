import { test, expect, type Page } from '@playwright/test';
import { overlaps } from './overlap';
import { forgetMatch } from './forget.ts';
import { VOICE_NAMES } from '../src/game/voiceNames';

// Phone layout: in every phase, at four phone sizes, nothing that floats over the scene crosses another such
// thing or hides a living player's head or body. OVERLAP_SHOTS=<dir> also saves a screenshot per state and size.
const SIZES = [
  [390, 844],
  [360, 640],
  [844, 390],
  [667, 375],
] as const;
const SHOTS = process.env.OVERLAP_SHOTS;

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ timeout: 420_000 });

const has = (page: Page, id: string) => page.getByTestId(id).first().isVisible().catch(() => false);
const click = async (page: Page, id: string) => {
  if (!(await has(page, id))) return false;
  await page.getByTestId(id).first().click({ timeout: 3000, force: true }).catch(() => {});
  return true;
};

async function check(page: Page, state: string, also: ReadonlyArray<readonly [number, number]> = []) {
  // With OVERLAP_SHOTS, a desktop shot too (the phone rules are only asserted on phones).
  if (SHOTS) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${SHOTS}/${state}-1280x800.png` });
  }
  for (const [w, h] of [...SIZES, ...also]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(1600); // the camera reframes around what floats
    let found = await overlaps(page);
    // name plates hold their place for a few passes before moving: only what is still there counts
    for (let again = 0; again < 2 && (found.pairs.length || found.covered.length); again++) {
      await page.waitForTimeout(900);
      found = await overlaps(page);
    }
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/${state}-${w}x${h}.png` });
      console.log('COUNT', state, `${w}x${h}`, JSON.stringify({ buttons: found.buttons, words: found.words }));
    }
    if (found.pairs.length || found.covered.length) console.log('OVERLAP', state, `${w}x${h}`, JSON.stringify(found));
    expect.soft({ pairs: found.pairs, covered: found.covered }, `${state} at ${w}x${h}`).toEqual({ pairs: [], covered: [] });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
}

async function open(page: Page, role: string, size: number, url = '/', lang = 'vi', motion: 'reduce' | 'no-preference' = 'reduce') {
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.addInitScript(
    ([r, n, l]) => {
      localStorage.setItem('werewolf_lang', l);
      localStorage.setItem('werewolf_3d_tour_done', '1');
      localStorage.setItem('masoi_tips_off', '1');
      localStorage.setItem('werewolf_pref_role', r);
      localStorage.setItem('werewolf_pref_village_size', n);
      localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 90, botStepSec: 3, dayDiscussSec: 180, dayVoteSec: 120 }));
    },
    [role, String(size), lang]
  );
  await page.emulateMedia({ reducedMotion: motion });
  await page.goto(url);
}

async function startSolo(page: Page, role: string, size: number, card = false, motion: 'reduce' | 'no-preference' = 'reduce') {
  await open(page, role, size, '/', 'vi', motion);
  await page.getByTestId('title-quick-play-ai-btn').click();
  await expect(page.getByTestId('role-card')).toBeVisible({ timeout: 60_000 });
  if (card) await check(page, `card-down-${role}`);
  await page.getByTestId('role-card').click();
  if (card) await check(page, `card-up-${role}`);
  await page.getByTestId('role-card-enter-match-btn').click();
  await page.waitForTimeout(2000);
}

async function myNightTurn(page: Page) {
  for (let i = 0; i < 80; i++) {
    if (await has(page, 'active-night-role-console')) return;
    await click(page, 'blindfold-jump-my-turn-btn');
    await click(page, 'skip-skill-cutscene-btn');
    await page.waitForTimeout(500);
  }
  throw new Error('my night turn never came');
}

/** Ends the night and stops on the first dawn board (measured once), then on the day. */
async function toDay(page: Page, tag: string, measureDawn: boolean) {
  let dawn = !measureDawn;
  for (let i = 0; i < 90; i++) {
    if (await has(page, 'gm-announcement-continue-btn')) {
      if (!dawn) await check(page, `dawn-${tag}`);
      dawn = true;
      await click(page, 'gm-announcement-continue-btn');
      await page.waitForTimeout(800);
    }
    if (await has(page, 'day-discussion-console')) {
      await page.waitForTimeout(800);
      if (!(await has(page, 'gm-announcement-continue-btn'))) return;
    }
    // A seat before the buttons: "confirm" with nothing chosen is "Skip", and a human wolf then bites nobody.
    if ((await has(page, 'active-night-role-console')) && !(await page.locator('[data-testid^="dock-player-"][aria-pressed="true"]').count())) {
      const seats = page.locator('[data-testid^="dock-player-"]:not([disabled])');
      if (await seats.count()) await seats.last().click({ force: true }).catch(() => {});
    }
    for (const id of ['role-console-seer-confirm-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-night-btn', 'blindfold-jump-my-turn-btn', 'role-console-confirm-btn', 'auto-gm-next-step-btn']) await click(page, id);
    await page.waitForTimeout(600);
  }
  throw new Error('the day never came');
}

/**
 * The pack may take the player on night 1, and the dead have no vote: write the saved match with the player alive and
 * pick it up again. Done whether or not they died, so every run walks the same path.
 */
async function setPlayerAlive(page: Page, alive: boolean) {
  await page.addInitScript((value) => {
    if (sessionStorage.getItem('e2e_rig') !== String(value)) return;
    sessionStorage.removeItem('e2e_rig');
    const key = 'werewolf_active_match_v1';
    const s = JSON.parse(sessionStorage.getItem(key)!);
    s.players.find((p: { isBot?: boolean }) => !p.isBot).isAlive = value;
    sessionStorage.setItem(key, JSON.stringify(s));
  }, alive);
  await page.evaluate((value) => sessionStorage.setItem('e2e_rig', value), String(alive));
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
  await expect(page.getByTestId('day-discussion-console')).toBeVisible({ timeout: 60_000 });
  await click(page, 'gm-announcement-continue-btn');
  await page.waitForTimeout(2000);
}

/** My own plate is never drawn, but it says whether I am still alive. */
const meAlive = async (page: Page) =>
  (await page.locator('[data-testid="player-nameplate"]:not([data-player-id^="bot_"])').first().getAttribute('data-alive')) === 'true';

/** A ghost cannot vote, so a night that kills me is dealt again: the draw must not fail a test. */
async function survive(page: Page, deal: () => Promise<void>) {
  for (let i = 0; i < 6; i++) {
    if (i) {
      console.log('DEAL AGAIN', i);
      await forgetMatch(page);
    }
    await deal();
    if (await meAlive(page)) return;
  }
  throw new Error('killed on the first night in six deals');
}

/** Discussion, the three vote states and the verdict board. */
async function dayAndVote(page: Page, tag: string) {
  await check(page, `day-${tag}`);
  await click(page, 'day-ready-vote-btn');
  await click(page, 'day-console-go-vote-btn');
  await expect(page.getByTestId('vote-prints')).toBeVisible({ timeout: 30_000 });
  await check(page, `vote-none-${tag}`);
  const seats = page.locator('[data-testid^="dock-player-"]:not([disabled])');
  await seats.last().click();
  await check(page, `vote-picked-${tag}`);
  await page.getByTestId('voting-console-confirm-btn').click();
  await page.waitForTimeout(600);
  if (await has(page, 'vote-prints')) await check(page, `vote-locked-${tag}`);
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible({ timeout: 90_000 });
  await check(page, `verdict-${tag}`);
}

test('wolf, 12 seats: role card, night turn, dawn, discussion, vote, verdict', async ({ page }) => {
  await survive(page, async () => {
    await startSolo(page, 'werewolf', 12, true);
    await myNightTurn(page);
    await check(page, 'night-werewolf');
    await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click();
    await check(page, 'night-werewolf-picked');
    await toDay(page, 'wolf', true); // the witch can poison a wolf
  });
  await dayAndVote(page, 'wolf');
});

test('villager, 8 seats: asleep, discussion, vote', async ({ page }) => {
  await startSolo(page, 'villager', 8);
  await expect(page.getByTestId('night-blindfold-overlay')).toBeVisible({ timeout: 20_000 });
  await check(page, 'asleep');
  await toDay(page, 'villager', false);
  await setPlayerAlive(page, true);
  await dayAndVote(page, 'villager');
});

for (const role of ['seer', 'witch', 'bodyguard']) {
  test(`${role}, 8 seats: night turn`, async ({ page }) => {
    await startSolo(page, role, 8);
    await myNightTurn(page);
    await check(page, `night-${role}`);
    if (role === 'seer') {
      await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click();
      await page.getByTestId('role-console-seer-confirm-btn').click();
      await expect(page.getByTestId('role-console-seer-result')).toBeVisible({ timeout: 15_000 });
      await check(page, 'seer-result');
    }
  });
}

test('ghost by night and by day, 8 seats', async ({ page }) => {
  await open(page, 'villager', 8, '/?autostart=1&ghosts=1');
  await click(page, 'role-card');
  await click(page, 'role-card-enter-match-btn');
  await page.waitForTimeout(3000);
  // the dead have a button more beside the seats (walk about): one more sideways phone for them
  await check(page, 'ghost-night', [[740, 360]]);
  await toDay(page, 'ghost', false);
  await check(page, 'ghost-day', [[740, 360]]);
});

test('standing up to walk, 12 seats', async ({ page }) => {
  await startSolo(page, 'villager', 12);
  await toDay(page, 'walk', false);
  await setPlayerAlive(page, true);
  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await page.keyboard.up('w');
  await check(page, 'walking');
});

// Every seat in turn says the longest line a bubble can hold, and its dots; then the usual lengths of real bot lines
// (p10, median, p90 of two saved matches). Nothing a line or dots show may cross anything; with no clear spot they are
// not drawn and the plate carries the speaking mark. The share still drawn is printed (TALK lines).
const LINES = {
  longest: 'ủa tui cười hồi nào vậy trời, ông nghi tui hoài dị, đêm qua tui ngủ say như chết luôn, có nghe thấy gì đâu mà ông cứ dí tui hoài vậy chớ',
  p10: 'ừ, ba người đó là ai',
  p50: 'Hoàng ơi, tớ vote Hoàng rồi mà, dồn tớ chi dị',
  p90: 'hả Cyan, lý do gì vậy huhu, mình chỉ thấy Kiệt nghi ông Phước thôi á',
  dots: '',
};

/** Says every line of `kinds` from every bot at every size, and returns how many of the longest were cut, of how many drawn. */
async function talkAround(page: Page, tag: string, kinds: [string, string][]) {
  const bots = await page.locator('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-player-id')!));
  let cuts = 0;
  let drawn = 0;
  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(1600);
    const tally: Record<string, [number, number]> = {};
    let cut = 0;
    for (const [kind, line] of kinds) {
      for (const id of bots) {
        const plate = page.locator(`[data-testid="player-nameplate"][data-player-id="${id}"]`);
        if (!(await plate.isVisible())) continue;
        const bubble = plate.locator(kind === 'dots' ? '[data-testid="character-typing-bubble"]' : '[data-testid="character-speech-bubble"]');
        let shown = false;
        // a real line from the table may land in between and be the newer one: say it again
        for (let go = 0; go < 3; go++) {
          await page.evaluate(([who, text]) => (window as unknown as { __VILLAGE_DEBUG__: { say: (p: string, t: string) => void } }).__VILLAGE_DEBUG__.say(who, text), [id, line]);
          await page.waitForTimeout(250);
          shown = await bubble.isVisible();
          if (shown) break;
        }
        // drawn or not, the plate says who is talking (a lit plate with its own mark), inside its own box
        const mark = plate.locator((await plate.getAttribute('data-speaking')) === 'true' && (await plate.getAttribute('data-mode')) !== 'pill' ? '[data-name] ~ [aria-hidden]' : '[data-talk-mark]');
        if (await plate.isVisible()) {
          if (!shown) await expect.soft(mark, `${tag} ${w}x${h} ${kind} ${id}`).toBeVisible();
          if (await mark.isVisible()) {
            // both boxes in one go: the plate moves between two round trips
            const out = await mark.evaluate((el) => {
              const [m, own] = [el.getBoundingClientRect(), el.closest('[data-testid="player-nameplate"]')!.getBoundingClientRect()];
              return Math.max(0, own.left - m.left, m.right - own.right, own.top - m.top - 1, m.bottom - own.bottom - 1);
            });
            expect.soft(out, `${tag} ${w}x${h} ${id} mark inside its plate`).toBeLessThanOrEqual(1);
          }
        }
        const t = (tally[kind] ??= [0, 0]);
        t[1]++;
        if (!shown) continue;
        t[0]++;
        // the longest line a bubble can hold is read to its end, not cut with "…". Some far seats sit under the top
        // buttons with no such spot (more at vote and at 667x375): counted, and held to a third of a phase below.
        if (kind === 'longest' && !(await bubble.locator('[data-said]').evaluate((e) => e.scrollHeight <= e.clientHeight + 2))) cut++;
        // a sentence with no clean spot may lie over a body rather than be cut: never over a face, name, button or line
        const talk = (s: string) => /character-(speech|typing)-bubble/.test(s) && !/character-speech-bubble over body /.test(s);
        const measure = async () => {
          const found = await overlaps(page);
          return { pairs: found.pairs.filter(talk), covered: found.covered.filter(talk) };
        };
        // as check() does: plates hold their place for a few passes before moving, only what is still there counts
        let found = await measure();
        for (let again = 0; again < 2 && (found.pairs.length || found.covered.length); again++) {
          await page.waitForTimeout(900);
          found = await measure();
        }
        expect.soft(found, `${tag} ${w}x${h} ${kind} ${id}`).toEqual({ pairs: [], covered: [] });
      }
      // let the last line go before the next round
      await page.waitForTimeout(300);
    }
    console.log('TALK', tag, `${w}x${h}`, Object.entries(tally).map(([k, [a, n]]) => `${k} ${a}/${n}`).join(', '), `| longest cut ${cut}`);
    cuts += cut;
    drawn += tally.longest?.[0] ?? 0;
  }
  await page.setViewportSize({ width: 390, height: 844 });
  return { cuts, drawn };
}

for (const size of [8, 12]) {
  test(`talk bubbles from every seat, ${size} seats: nothing is covered`, async ({ page }) => {
    // how many long lines find a whole-line spot swings with the deal (6 of 15 in one, 3 of 22 in the next), so the
    // third is held over five deals together. The first is checked with every line, the other four with the longest only.
    test.setTimeout(900_000);
    const sum = { day: { cuts: 0, drawn: 0 }, vote: { cuts: 0, drawn: 0 } };
    for (let deal = 0; deal < 5; deal++) {
      if (deal) await forgetMatch(page, true);
      const kinds = Object.entries(LINES).filter(([kind]) => !deal || kind === 'longest');
      await startSolo(page, 'villager', size);
      await toDay(page, 'talk', false);
      await setPlayerAlive(page, true);
      for (const phase of ['day', 'vote'] as const) {
        if (phase === 'vote') {
          await click(page, 'day-ready-vote-btn');
          await click(page, 'day-console-go-vote-btn');
          await expect(page.getByTestId('vote-prints')).toBeVisible({ timeout: 30_000 });
        }
        const got = await talkAround(page, `${phase}${size}`, kinds);
        sum[phase].cuts += got.cuts;
        sum[phase].drawn += got.drawn;
      }
    }
    for (const [phase, { cuts, drawn }] of Object.entries(sum)) {
      console.log('CUT', `${phase}${size}`, `${cuts}/${drawn}`);
      expect.soft(cuts, `${phase}${size}: longest lines cut over five deals, of ${drawn} drawn`).toBeLessThanOrEqual(Math.floor(drawn / 3));
    }
  });
}

// By day the pack tab has the pack's own mic. A click there takes an open mic along; every way back to the village
// shuts it.
for (const lang of ['vi', 'en'] as const) {
  test(`wolf by day: the mic follows the pack tab and shuts on the way back (${lang})`, async ({ page }) => {
    // a headless browser has no microphone: give it a silent one, or the mic switches itself off again
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
    });
    await open(page, 'werewolf', 8, '/', lang);
    for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click({ timeout: 60_000 });
    const mic = () => page.getByTestId('hud-mic-toggle-btn').or(page.getByTestId('drawer-voice-mic-btn')).filter({ visible: true }).first();
    const speaksTo = () => page.locator('[data-testid="hud-mic-toggle-btn"], [data-testid="drawer-voice-chat-panel"]').filter({ visible: true }).first();
    const is = async (on: boolean, channel: 'living' | 'wolf', why: string) => {
      await expect(mic(), why).toHaveAttribute('aria-pressed', String(on));
      await expect(speaksTo(), why).toHaveAttribute('data-voice-channel', channel);
    };
    const openPack = async () => {
      if (!(await has(page, 'chat-drawer'))) await page.getByTestId('hud-chat-btn').click();
      await page.getByTestId('chat-wolf-tab-btn').click();
    };
    const closeChat = () => page.getByTestId('chat-drawer').getByRole('button', { name: lang === 'vi' ? 'Đóng' : 'Close', exact: true }).click();

    await myNightTurn(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await openPack();
    await mic().click();
    await is(true, 'wolf', 'at night the mic is the pack\'s');
    await mic().click();
    await closeChat();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click();
    await toDay(page, 'wolf', false);
    await setPlayerAlive(page, true); // the witch can poison a wolf

    for (const [w, h] of [[844, 390], [667, 375], [390, 844], [1280, 800]] as const) {
      const at = `${w}x${h}`;
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(800);
      await openPack();
      await is(false, 'wolf', `${at}: pack tab, mic off`);
      await mic().click();
      await is(true, 'wolf', `${at}: pack tab, mic on`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/mic-${lang}-${at}.png` });
      await page.getByTestId('chat-main-tab-btn').click();
      await is(false, 'living', `${at}: back on the village tab it is off`);
      await mic().click();
      await is(true, 'living', `${at}: village mic`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/mic-village-${lang}-${at}.png` });
      await page.getByTestId('chat-wolf-tab-btn').click();
      await is(true, 'wolf', `${at}: the click takes the open mic to the pack`);
      await closeChat();
      await is(false, 'living', `${at}: shutting the chat shuts the mic`);
      await mic().click();
      await is(true, 'living', `${at}: village mic, chat shut`);
      await page.getByTestId('hud-chat-btn').click(); // the chat opens on the pack tab it was left on
      await is(true, 'wolf', `${at}: opened at the pack tab`);
      await expect(page.getByText(/Cả làng nghe|Whole village hears/)).toHaveCount(0);
      await mic().click();
    }
    await closeChat();
  });
}

// A window too low for two rows but wide enough for the "back to my seat" button, which stands beside the seats too.
test('standing up on a wide low window: no seat card runs under a button beside the row', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 480 } });
  const page = await context.newPage();
  await startSolo(page, 'villager', 12);
  await toDay(page, 'walk', false);
  await setPlayerAlive(page, true);
  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await page.keyboard.up('w');
  await expect(page.getByTestId('return-to-seat-btn')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const cards = [...document.querySelectorAll('[data-testid^="dock-player-"]')].map((e) => e.getBoundingClientRect());
        const tools = [...document.querySelector('[data-testid="hud-chat-btn"]')!.parentElement!.children].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
        return tools.filter((t) => cards.some((r) => r.left < t.right - 1 && r.right > t.left + 1 && r.top < t.bottom - 1 && r.bottom > t.top + 1)).length;
      })
    )
    .toBe(0);
  await context.close();
});

// index.css gives every element a 0.01ms transition under reduced motion: a box that does not turn it off stands at
// its old offset until the next frame, on a plate that has already jumped
test('reduced motion: a line and its pointer are where they were put, at once', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await startSolo(page, 'villager', 12);
  await toDay(page, 'talk', false);
  await setPlayerAlive(page, true);
  // any seat whose line finds a spot on this screen
  const line = page.locator('[data-testid="character-speech-bubble"]').filter({ visible: true });
  for (const bot of await page.locator('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-player-id')!))) {
    await page.evaluate((id) => (window as unknown as { __VILLAGE_DEBUG__: { say: (p: string, t: string) => void } }).__VILLAGE_DEBUG__.say(id, 'ừ, ba người đó là ai'), bot);
    await page.waitForTimeout(300);
    if (await line.count()) break;
  }
  await expect(line.first()).toBeVisible();
  await page.waitForTimeout(500);
  const moved = await line.first().evaluate((el) => {
    const box = el.closest<HTMLElement>('[data-bubble]')!;
    const tail = el.lastElementChild as HTMLElement;
    const [x, tailX] = [box.getBoundingClientRect().x, tail.getBoundingClientRect().x - box.getBoundingClientRect().x];
    const at = new DOMMatrix(getComputedStyle(box).transform);
    box.style.transform = `translate(${at.m41 + 100}px, ${at.m42}px)`;
    box.style.setProperty('--tail', `${parseFloat(box.style.getPropertyValue('--tail')) + 20}px`);
    const now = box.getBoundingClientRect().x;
    return { line: Math.round(now - x), pointer: Math.round(tail.getBoundingClientRect().x - now - tailX) };
  });
  expect(moved).toEqual({ line: 100, pointer: 20 });
});

// the label pass writes data-mode and reads the size in the same breath: a 0.01ms transition (index.css, reduced
// motion) hands it the old padding and height, so a plate is placed small and drawn big, over the next head
test('reduced motion: a plate has its new size as soon as its mode is set', async ({ page }) => {
  await startSolo(page, 'villager', 12);
  await toDay(page, 'talk', false);
  const plate = page.locator('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]').filter({ visible: true }).first();
  const stale = await plate.evaluate((el: HTMLElement) =>
    ['focus', 'pill', 'role', 'pill', 'name', 'dead', 'pill', 'focus'].flatMap((mode) => {
      el.dataset.mode = mode;
      const now = `${el.offsetWidth}x${el.offsetHeight}`;
      el.getAnimations({ subtree: true }).forEach((a) => a.finish());
      const settled = `${el.offsetWidth}x${el.offsetHeight}`;
      return now === settled ? [] : [`${mode}: read ${now}, drawn ${settled}`];
    }));
  expect(stale).toEqual([]);
});

// The rest of this file runs with reduced motion; this one with motion on. The speaking light follows real messages,
// so it is set here by hand, speaker icon and all. The head drawn is 1.6 times as wide as the hook's box.
for (const size of [8, 12]) {
  test(`motion on, ${size} seats: a speaking plate stays off the other heads`, async ({ page }) => {
    await startSolo(page, 'villager', size, false, 'no-preference');
    await toDay(page, 'talk', false);
    await setPlayerAlive(page, true);
    for (const [w, h] of [[390, 844], [844, 390]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(1600);
      const bots = await page.locator('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-player-id')!));
      for (const id of bots) {
        const plate = page.locator(`[data-testid="player-nameplate"][data-player-id="${id}"]`);
        await plate.evaluate((el: HTMLElement) => {
          el.dataset.speaking = 'true';
          el.querySelector('[data-name]')!.after(Object.assign(document.createElement('span'), { textContent: '🔊', className: 'lit group-data-[mode=pill]:hidden' }));
        });
        await page.waitForTimeout(600);
        const over = () => page.evaluate(() => {
          const hook = (window as unknown as { __VILLAGE_DEBUG__: { getBodies: () => Array<{ id: string; seat: number; head: { x: number; y: number; w: number; h: number } }> } }).__VILLAGE_DEBUG__;
          const names = [...document.querySelectorAll<HTMLElement>('[data-testid="player-nameplate"]:not([data-mode="pill"])')].filter((e) => e.style.display !== 'none');
          return hook.getBodies().flatMap(({ id, seat, head }) => names.filter((e) => e.dataset.playerId !== id).flatMap((e) => {
            const q = e.querySelector('[data-name]')!.parentElement!.parentElement!.getBoundingClientRect();
            const across = Math.min(q.right, head.x + head.w * 1.3) - Math.max(q.left, head.x - head.w * 0.3);
            const down = Math.min(q.bottom, head.y + head.h) - Math.max(q.top, head.y);
            return across > 1.5 && down > 1.5 ? [`${e.innerText.replace(/\n/g, ' ')} over head ${seat}`] : [];
          }));
        });
        let found = await over();
        if (found.length) {
          await page.waitForTimeout(900); // a plate holds its place for a few passes before it moves
          found = await over();
        }
        expect.soft(found, `${w}x${h}, ${id} speaking`).toEqual([]);
        await plate.evaluate((el: HTMLElement) => {
          el.dataset.speaking = 'false';
          el.querySelector('.lit')?.remove();
        });
      }
    }
  });
}

// The owner plays 20 seats and calls chairs by number: on a phone every living seat keeps one, by day and at the vote.
// The small sideways phones run 12 seats, where the clock and the lantern string leave the far chairs little room.
for (const [size, w, h] of [[20, 390, 844], [20, 360, 640], [12, 568, 320], [12, 667, 375]]) {
  test(`${size} seats at ${w}x${h}: every living seat shows its number, day and vote`, async ({ page }) => {
    await startSolo(page, 'villager', size);
    await toDay(page, 'talk', false);
    await setPlayerAlive(page, true);
    await page.setViewportSize({ width: w, height: h });
    for (const phase of ['day', 'vote']) {
      if (phase === 'vote') {
        await click(page, 'day-ready-vote-btn');
        await click(page, 'day-console-go-vote-btn');
        await expect(page.getByTestId('vote-prints')).toBeVisible({ timeout: 30_000 });
      }
      await page.waitForTimeout(2500);
      const seats = () => page.evaluate(() => {
        const plates = [...document.querySelectorAll<HTMLElement>('[data-testid="player-nameplate"][data-player-id^="bot_"][data-alive="true"]')];
        return { living: plates.length, without: plates.filter((e) => e.style.display === 'none').map((e) => `${Number(e.dataset.playerId!.slice(4)) + 1}`) };
      });
      let got = await seats();
      if (got.without.length) {
        await page.waitForTimeout(900);
        got = await seats();
      }
      expect(got.living, 'a table still mostly alive').toBeGreaterThan(size * 0.7);
      expect.soft(got.without, `${phase}: living seats with no number`).toEqual([]);
      // and no number was found by laying it on somebody: another plate, a face or a button
      const found = await overlaps(page);
      const bad = [...found.pairs.filter((p) => /player-nameplate/.test(p) && !/bubble|over body/.test(p)), ...found.covered.filter((c) => c.startsWith('player-nameplate'))];
      expect.soft(bad, `${phase}: a plate lies on something`).toEqual([]);
      // People call chairs by number. A plate with no line reads as the nearest head, so that head is its owner's; a
      // plate on a line never stands straight over somebody else's head.
      const astray = await page.evaluate(() => {
        type Box = { x: number; y: number; w: number; h: number };
        const hook = (window as unknown as { __VILLAGE_DEBUG__: { getBodies: () => Array<{ id: string; seat: number; head: Box }> } }).__VILLAGE_DEBUG__;
        const heads = hook.getBodies();
        return [...document.querySelectorAll<HTMLElement>('[data-testid="player-nameplate"][data-alive="true"]')].filter((e) => e.style.display !== 'none').flatMap((e) => {
          const own = heads.find((h) => h.id === e.dataset.playerId);
          if (!own) return [];
          const q = e.querySelector('[data-name]')!.parentElement!.parentElement!.getBoundingClientRect();
          if (e.querySelector<HTMLElement>('[data-leader]')!.style.display !== 'block') {
            const away = (h: Box) => Math.hypot(q.x + q.width / 2 - h.x - h.w / 2, q.y + q.height / 2 - h.y - h.h / 2);
            const nearest = heads.reduce((a, b) => (away(b.head) < away(a.head) ? b : a));
            return nearest.id === own.id ? [] : [`${own.seat} reads as ${nearest.seat}`];
          }
          return heads.filter((h) => h.id !== own.id &&
            Math.min(q.right, h.head.x + h.head.w * 1.3) - Math.max(q.left, h.head.x - h.head.w * 0.3) > 4 &&
            Math.min(q.bottom, h.head.y) - Math.max(q.top, h.head.y - 28) > 4).map((h) => `${own.seat}, on a line, stands over ${h.seat}`);
        });
      });
      expect.soft(astray, `${phase}: numbers that read as somebody else's`).toEqual([]);
      // A line from a moved number passes the other plates with at least 1px to spare. Only on the upright phones: on a
      // 568x320 screen a number's only spot can leave its line no way round a neighbour.
      if (size === 20) {
        const grazed = await page.evaluate(() => {
          const plates = [...document.querySelectorAll<HTMLElement>('[data-testid="player-nameplate"]')].filter((e) => e.style.display !== 'none');
          const chip = (e: HTMLElement) => e.querySelector('[data-name]')!.parentElement!.parentElement!.getBoundingClientRect();
          return plates.flatMap((e) => {
            const line = e.querySelector<HTMLElement>('[data-leader]')!;
            if (line.style.display !== 'block') return [];
            const own = e.getBoundingClientRect();
            const length = parseFloat(line.style.width);
            const angle = parseFloat(line.style.transform.slice(7));
            const [x, y] = [own.x + own.width / 2 + (parseFloat(line.style.marginLeft) || 0), own.bottom];
            return plates.filter((o) => o !== e).flatMap((o) => {
              const q = chip(o);
              const near = Math.min(...Array.from({ length: 81 }, (_, k) => {
                const [px, py] = [x + Math.cos(angle) * length * k / 80, y + Math.sin(angle) * length * k / 80];
                return Math.hypot(Math.max(q.left - px, 0, px - q.right), Math.max(q.top - py, 0, py - q.bottom));
              }));
              return near < 3 ? [`the line of ${e.textContent} passes ${o.textContent} at ${near.toFixed(1)}px`] : [];
            });
          });
        });
        expect.soft(grazed, `${phase}: a line on another plate`).toEqual([]);
      }
      if (phase === 'day') {
        // the count stays inside the button's rim (3px of border, 3px of inner ring), however full the table
        const spill = await page.getByTestId('hud-survivor-counter').evaluate((count) => {
          const button = count.closest('button')!;
          const old = count.textContent;
          const out = ['9/9', '19/20', '20/20'].flatMap((text) => {
            count.textContent = text;
            const range = document.createRange();
            range.selectNodeContents(count);
            const [q, b] = [range.getBoundingClientRect(), button.getBoundingClientRect()];
            const over = Math.max(b.left + 6 - q.left, q.right - b.right + 6);
            return over > 0.5 ? [`${text} by ${over.toFixed(1)}px`] : [];
          });
          count.textContent = old;
          return out;
        });
        expect.soft(spill, 'the players count over its rim').toEqual([]);
      } else {
        // no mark of a name is shaved off by the boxes that clip its line: "Bạn", "Ngọc", "Ánh"
        const cut = await page.evaluate(async () => {
          await document.fonts.ready;
          const ink = document.createElement('canvas').getContext('2d')!;
          return [...document.querySelectorAll<HTMLElement>('[data-testid^="dock-player-"] [data-seat-name]')].flatMap((name) => {
            const words = name.querySelectorAll<HTMLElement>('span').length ? [...name.querySelectorAll<HTMLElement>('span')] : [name];
            const seen: Array<{ top: number; bottom: number }> = [];
            const clear = name.closest('button')!;
            const floor = clear.getBoundingClientRect().bottom - parseFloat(getComputedStyle(clear).borderBottomWidth);
            const found = words.flatMap((word) => {
              ink.font = getComputedStyle(word).font;
              const m = ink.measureText(word.textContent!);
              const mark = document.createElement('span');
              mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
              word.prepend(mark);
              const base = mark.getBoundingClientRect().bottom;
              mark.remove();
              seen.push({ top: base - m.actualBoundingBoxAscent, bottom: base + m.actualBoundingBoxDescent });
              return [word, name].flatMap((box) => {
                const r = box.getBoundingClientRect();
                const over = Math.max(r.top - (base - m.actualBoundingBoxAscent), base + m.actualBoundingBoxDescent - r.bottom);
                return over > 0.4 ? [`${word.textContent} by ${over.toFixed(1)}px`] : [];
              });
            });
            // nor may the marks of one line run into the other, or the last dot sit on the card's rim
            seen.slice(1).forEach((line, i) => {
              if (line.top > seen[i].top + 4 && line.top - seen[i].bottom < -0.2) found.push(`${name.textContent} lines collide by ${(seen[i].bottom - line.top).toFixed(1)}px`);
            });
            if (seen.at(-1)!.bottom > floor + 0.2) found.push(`${name.textContent} on the rim by ${(seen.at(-1)!.bottom - floor).toFixed(1)}px`);
            return found;
          });
        });
        expect.soft(cut, 'marks cut off a name').toEqual([]);
        // every name a bot can carry, tried on a two-line card: words that share a line stay inside the card's rim,
        // and two lines hold them all
        const wide = await page.evaluate((names) => {
          const name = [...document.querySelectorAll<HTMLElement>('[data-testid^="dock-player-"] [data-seat-name]')].find((e) => e.offsetHeight > 20);
          if (!name) return [];
          const card = name.closest('button')!;
          const [old, size] = [name.innerHTML, name.style.fontSize];
          const word = name.querySelector('span')!;
          const style = getComputedStyle(card);
          const box = card.getBoundingClientRect();
          const [left, right] = [box.left + parseFloat(style.borderLeftWidth), box.right - parseFloat(style.borderRightWidth)];
          const out = names.flatMap((full) => {
            const words = full.split(' ');
            name.replaceChildren(...words.flatMap((text, i) => {
              const span = word.cloneNode() as HTMLElement;
              span.textContent = text;
              return i ? [' ', span] : [span];
            }));
            // the size SeatTile gives it
            name.style.fontSize = `${Math.max(10, Math.min(12, (card.parentElement!.offsetWidth - 6) / (Math.max(...words.map((w) => w.length)) * 0.66)))}px`;
            const lines = new Map<number, DOMRect[]>();
            for (const span of name.querySelectorAll('span')) {
              const range = document.createRange();
              range.selectNodeContents(span);
              const r = range.getBoundingClientRect();
              lines.set(Math.round(r.top), [...(lines.get(Math.round(r.top)) ?? []), r]);
            }
            const over = [...lines.values()].map((l) => Math.max(left - Math.min(...l.map((r) => r.left)), Math.max(...l.map((r) => r.right)) - right));
            const cutShort = [...name.querySelectorAll<HTMLElement>('span')].some((s) => s.scrollWidth > s.clientWidth);
            // the ink of each last letter stays inside the box that clips the word
            const ink = document.createElement('canvas').getContext('2d')!;
            const shaved = [...name.querySelectorAll<HTMLElement>('span')].flatMap((s) => {
              const text = s.firstChild as Text;
              const last = document.createRange();
              last.setStart(text, text.length - 1);
              last.setEnd(text, text.length);
              ink.font = getComputedStyle(s).font;
              const cut = last.getBoundingClientRect().left + ink.measureText(text.data.slice(-1)).actualBoundingBoxRight - s.getBoundingClientRect().right;
              return cut > 0.2 ? [`${full}: last letter of ${text.data} shaved by ${cut.toFixed(1)}px`] : [];
            });
            return [
              ...shaved,
              ...(Math.max(...over) > 0.5 ? [`${full} over the rim by ${Math.max(...over).toFixed(1)}px`] : []),
              ...(lines.size > 2 ? [`${full} takes ${lines.size} lines`] : []),
              ...(cutShort ? [`${full} cut short`] : []),
            ];
          });
          name.innerHTML = old;
          name.style.fontSize = size;
          return out;
        }, VOICE_NAMES.slice(0, VOICE_NAMES.indexOf('Tom')));
        expect.soft(wide, 'bot names wider than their card').toEqual([]);
        // the vote count ends at the chin: never down over the name
        await expect(page.locator('[data-testid^="vote-count-"]').first()).toBeVisible({ timeout: 30_000 });
        const low = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('[data-testid^="vote-count-"]')].flatMap((count) => {
            const name = count.parentElement!.querySelector<HTMLElement>('[data-seat-name]');
            if (!name || name.offsetHeight <= 20) return []; // one-line and desktop cards lay their count elsewhere
            const over = count.getBoundingClientRect().bottom - name.getBoundingClientRect().top;
            return over > 1.5 ? [`count over ${name.textContent} by ${over.toFixed(1)}px`] : [];
          }));
        expect.soft(low, 'vote counts over a name').toEqual([]);
      }
    }
  });
}
