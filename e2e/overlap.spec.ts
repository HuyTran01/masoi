import { test, expect, type Page } from '@playwright/test';
import { overlaps } from './overlap';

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

async function check(page: Page, state: string) {
  // With OVERLAP_SHOTS, a desktop shot too (the phone rules are only asserted on phones).
  if (SHOTS) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${SHOTS}/${state}-1280x800.png` });
  }
  for (const [w, h] of SIZES) {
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

async function open(page: Page, role: string, size: number, url = '/', lang = 'vi') {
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
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url);
}

async function startSolo(page: Page, role: string, size: number, card = false) {
  await open(page, role, size);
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
    for (const id of ['role-console-seer-confirm-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-night-btn', 'blindfold-jump-my-turn-btn', 'role-console-confirm-btn', 'auto-gm-next-step-btn']) await click(page, id);
    if ((await has(page, 'active-night-role-console')) && !(await has(page, 'role-console-confirm-btn'))) {
      const seats = page.locator('[data-testid^="dock-player-"]:not([disabled])');
      if (await seats.count()) await seats.last().click({ force: true }).catch(() => {});
    }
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
      await page.evaluate(() => sessionStorage.clear());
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
  await check(page, 'ghost-night');
  await toDay(page, 'ghost', false);
  await check(page, 'ghost-day');
});

test('standing up to walk, 12 seats', async ({ page }) => {
  await startSolo(page, 'villager', 12);
  await toDay(page, 'walk', false);
  await page.keyboard.down('w');
  await page.waitForTimeout(900);
  await page.keyboard.up('w');
  await check(page, 'walking');
});

// The pack tab by day looks like a pack mic. Short screens hide the voice bar that says otherwise, so turning the mic
// on there says it; where the bar shows, the words are already beside the button and must not come twice.
for (const [lang, heard] of [['vi', 'Cả làng nghe'], ['en', 'Whole village hears']] as const) {
  test(`wolf by day turning the mic on at the pack tab is told the village hears it (${lang})`, async ({ page }) => {
    // a headless browser has no microphone: give it a silent one, or the mic switches itself off again
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream;
    });
    await open(page, 'werewolf', 8, '/', lang);
    for (const id of ['title-quick-play-ai-btn', 'role-card', 'role-card-enter-match-btn']) await page.getByTestId(id).click({ timeout: 60_000 });
    const told = page.getByText(heard, { exact: true }).filter({ visible: true });
    const mic = () => page.getByTestId('hud-mic-toggle-btn').or(page.getByTestId('drawer-voice-mic-btn')).filter({ visible: true }).first();
    const openPack = async () => {
      if (!(await has(page, 'chat-drawer'))) await page.getByTestId('hud-chat-btn').click();
      await page.getByTestId('chat-wolf-tab-btn').click();
    };

    await myNightTurn(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await openPack();
    await mic().click();
    await page.waitForTimeout(500);
    await expect(told, 'at night the mic is the pack\'s').toHaveCount(0);
    await mic().click();
    await page.getByTestId('chat-drawer').getByRole('button', { name: lang === 'vi' ? 'Đóng' : 'Close', exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-testid^="dock-player-"]:not([disabled])').last().click();
    await toDay(page, 'wolf', false);

    for (const [w, h] of [[844, 390], [667, 375], [390, 844], [1280, 800]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(800);
      await openPack();
      const short = h <= 450;
      await expect(told, `${w}x${h} mic off`).toHaveCount(short ? 0 : 1);
      await mic().click();
      await expect(mic()).toHaveAttribute('aria-pressed', 'true');
      await expect(told, `${w}x${h} mic on`).toHaveCount(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/mic-${lang}-${w}x${h}.png` });
      await page.getByTestId('chat-main-tab-btn').click();
      await expect(told, `${w}x${h} village tab`).toHaveCount(0);
      await page.getByTestId('chat-wolf-tab-btn').click();
      await mic().click();
      await expect(mic()).toHaveAttribute('aria-pressed', 'false');
      await expect(told, `${w}x${h} mic off again`).toHaveCount(short ? 0 : 1);
      // opened at the village tab, then carried to the pack tab: the same sentence, once
      await page.getByTestId('chat-main-tab-btn').click();
      await mic().click();
      await expect(mic()).toHaveAttribute('aria-pressed', 'true');
      await expect(told, `${w}x${h} village tab, mic on`).toHaveCount(0);
      await page.getByTestId('chat-wolf-tab-btn').click();
      await expect(told, `${w}x${h} switched with the mic on`).toHaveCount(1);
      await mic().click();
      // the dock mic with the chat shut, then the chat: and it stays, past any toast
      await page.getByTestId('chat-drawer').getByRole('button', { name: lang === 'vi' ? 'Đóng' : 'Close', exact: true }).click();
      await page.getByTestId('hud-mic-toggle-btn').click();
      await openPack();
      await page.waitForTimeout(7000);
      await expect(told, `${w}x${h} mic opened before the chat, 7s on`).toHaveCount(1);
      if (short) {
        const [line, input] = await Promise.all([page.getByTestId('chat-overheard').boundingBox(), page.getByTestId('chat-drawer').getByRole('textbox').boundingBox()]);
        expect(line!.y + line!.height, `${w}x${h}: the line sits above the box`).toBeLessThanOrEqual(input!.y);
      }
      await mic().click();
    }
  });
}
