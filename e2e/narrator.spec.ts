import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { createRealtimeAppServer } from '../src/server/realtimeServer.ts';
import { NAME_LINES, NARRATION, clipUrl, fixedNarration, seatCall, survivorsLine, MAX_SEATS } from '../src/game/narration.ts';
import { VOICE_NAMES } from '../src/game/voiceNames.ts';
import { ROLE_CALLOUT_LINES } from '../src/utils/sound.ts';
import { ROLES } from '../src/game/roles.ts';
import type { RoleId } from '../src/types/game.ts';
import { forgetMatch } from './forget.ts';

// The recorded narrator in the game, from the role call to a death at dawn and a hanging at dusk.

const PORT = Number(process.env.E2E_PORT || 3000) + 61;
let server: Awaited<ReturnType<typeof createRealtimeAppServer>>;

test.beforeAll(async () => {
  process.env.npm_lifecycle_event = 'dev'; // serve the source, never a leftover dist/
  process.env.PORT = String(PORT);
  const data = mkdtempSync(join(tmpdir(), 'masoi-e2e-'));
  server = await createRealtimeAppServer({
    port: PORT, host: '127.0.0.1', attachVite: true, quiet: true, disableRateLimits: true, tickIntervalMs: 200,
    accountsDbPath: join(data, 'accounts.json'), snapshotPath: join(data, 'rooms.json'),
  });
});
test.afterAll(async () => server.close());
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

const LINES = [
  ...fixedNarration(Object.keys(ROLES) as RoleId[]),
  ...Object.values(ROLE_CALLOUT_LINES).map((r) => r.quotes.vi),
  ...[...VOICE_NAMES, ...Array.from({ length: MAX_SEATS }, (_, i) => seatCall(i + 1))].flatMap((c) => Object.values(NAME_LINES).map((say) => say(c))),
];
const TEXT = new Map(LINES.map((l) => [clipUrl(l), l]));

interface Clip { src: string; at: number; until: number; stopped: number | null }
const clips = (page: Page) => page.evaluate(() => (window as unknown as { __clips: Clip[] }).__clips);
const read = async (page: Page) => (await clips(page)).map((c) => TEXT.get(c.src) ?? c.src);
const left = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __clips: Clip[]; __audioNow?: () => number };
    const last = w.__clips.at(-1);
    return last && last.stopped === null ? last.until - w.__audioNow!() : 0;
  });
const reset = (page: Page) => page.evaluate(() => void ((window as unknown as { __clips: Clip[] }).__clips.length = 0));

/** Nothing is read over anything else. */
function expectNoOverlap(list: Clip[]) {
  for (let i = 1; i < list.length; i++)
    expect(list[i].at, `line ${i} starts over line ${i - 1}`).toBeGreaterThanOrEqual(Math.min(list[i - 1].until, list[i - 1].stopped ?? Infinity) - 0.001);
}

/** The board of this news is read out whole, and stays up until the last line is over. */
async function readsOut(page: Page, expected: RegExp[], label: string) {
  await expect(page.getByTestId('gm-announcement-overlay')).toBeVisible({ timeout: 20_000 });
  const fromOpening = async () => {
    const lines = await read(page);
    const at = lines.map((t) => expected[0].test(t)).lastIndexOf(true);
    return at < 0 ? [] : lines.slice(at);
  };
  await expect.poll(async () => (await fromOpening()).length, { timeout: 20_000, message: label }).toBeGreaterThanOrEqual(expected.length);
  const all = await clips(page);
  const texts = await fromOpening();
  const from = all.length - texts.length;
  expect(texts.length, `${label}: ${texts.join(' | ')}`).toBe(expected.length);
  expected.forEach((re, i) => expect(texts[i], label).toMatch(re));
  expectNoOverlap(all);
  console.log(`${label}: ${texts.join(' | ')} (${(all.at(-1)!.until - all[from].at).toFixed(1)} s)`);
  await page.waitForTimeout(Math.max(0, (await left(page)) - 0.4) * 1000);
  expect(await left(page), 'still reading').toBeGreaterThan(0);
  await expect(page.getByTestId('gm-announcement-overlay'), `${label}: the board closed while it was being read`).toBeVisible();
}

const exact = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
const NAMED = (say: (n: string) => string) => new RegExp(`^${say('(.+)').replace(/\.$/, '\\.')}$`);
const DAWN = [exact(NARRATION.dawn), NAMED(NAME_LINES.death), /^Ngôi làng còn \d+ người sống sót\.$/, exact(NARRATION.discuss)];
const DUSK = [exact(NARRATION.voteOver), NAMED(NAME_LINES.hanged), /^Ngôi làng còn \d+ người sống sót\.$/, exact(NARRATION.sleep)];

async function open(browser: Browser, device: object) {
  const ctx = await browser.newContext({ ...device, baseURL: server.baseUrl });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await ctx.addInitScript({ path: 'e2e/clip-log.js' });
  await ctx.addInitScript(() => {
    localStorage.setItem('werewolf_graphics_quality', 'low');
    localStorage.setItem('werewolf_3d_tour_done', '1');
  });
  const page = await ctx.newPage();
  await page.goto('/');
  return page;
}

test('Online, two devices: a death at dawn and a hanging at dusk are read by name, and both fetch the same files', async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await open(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const guest = await open(browser, { viewport: { width: 1280, height: 800 } });
  await host.getByTestId('title-play-online-btn').click();
  const code = (await host.getByTestId('lobby-room-code').first().innerText()).trim();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await guest.getByTestId('title-play-online-btn').click();
  await guest.getByTestId('lobby-subtab-join').click();
  await guest.getByTestId('lobby-join-code-input').fill(code);
  await guest.getByTestId('lobby-join-submit-btn').click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(2);
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(4);
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) {
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  }
  const match = server.roomManager.getMatchState(code)!;
  const humans = match.players.filter((p) => !p.isBot);
  const [wolf, bitten, hanged] = match.players.filter((p) => p.isBot);
  for (const p of match.players) {
    p.roleId = p === wolf ? 'werewolf' : 'villager';
    p.isAlive = p === wolf || p === bitten || p === hanged || humans.includes(p);
  }
  match.mayorId = null;
  match.roleDeck = match.players.map((p) => p.roleId);
  const now = (id: string) => match.players.find((p) => p.id === id)!;
  const due = () => Object.assign(match, { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() });

  // The role call of the night, on both.
  for (const page of [host, guest]) await expect.poll(async () => (await read(page)).length).toBeGreaterThan(0);

  Object.assign(match, { nightSchedule: [], nightActions: { wolfTargetId: bitten.id }, wolfPackPicks: { [wolf.id]: { primary: bitten.id } } });
  due();
  await readsOut(host, DAWN, 'dawn');
  expect((await read(host)).find((t) => NAMED(NAME_LINES.death).test(t))).toBe(NAME_LINES.death(bitten.name.replace(/ \(Bot\)$/, '')));
  await readsOut(guest, DAWN, 'dawn, second device');
  for (const page of [host, guest]) await page.getByTestId('gm-announcement-continue-btn').click();
  match.gate!.hushUntil = Date.now();
  await expect.poll(() => match.gate).toBeFalsy();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  for (const page of [host, guest]) await reset(page);
  match.dayVotes = match.players.filter((p) => p.isAlive && p.id !== hanged.id).map((p) => ({ voterId: p.id, targetId: now(hanged.id).id }));
  due();

  // The guest turns the sound off in the middle: quiet at once, the whole line on screen.
  await expect.poll(async () => (await read(guest)).length, { timeout: 20_000 }).toBe(4);
  await guest.waitForTimeout(2500);
  await guest.keyboard.press('KeyM');
  await expect(guest.getByTestId('narrator-subtitle')).toContainText(NARRATION.voteOver);
  expect((await clips(guest)).every((c) => c.stopped !== null)).toBe(true);
  await expect
    .poll(() => guest.evaluate(() => (window as unknown as { __audio: { peak(): number } }).__audio.peak()), { timeout: 5000 })
    .toBeLessThan(0.002);
  await readsOut(host, DUSK, 'dusk');

  const fetched = async (page: Page) => [...new Set(await page.evaluate(() => (window as unknown as { __fetched: string[] }).__fetched))].sort();
  expect(await fetched(guest)).toEqual(await fetched(host));
  expect((await fetched(host)).length).toBeGreaterThan(3 * match.players.length);
  for (const page of [host, guest]) expect(await page.evaluate(() => (window as unknown as { __audio: { speech: { text: string }[] } }).__audio.speech.filter((s) => s.text).length)).toBe(0);
});

test('Online: a match that ends on the vote keeps the verdict up until it has been read', async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await open(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  // names no take recorded: called by seat, the longest way
  await host.evaluate(() => sessionStorage.setItem('werewolf_guest_name', 'Vợ Minh'));
  await host.reload();
  await host.getByTestId('title-play-online-btn').click();
  const code = (await host.getByTestId('lobby-room-code').first().innerText()).trim();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(3);
  await host.getByTestId('lobby-start-online-btn').click();
  await host.getByTestId('role-card').click();
  await host.getByTestId('role-card-enter-match-btn').click();
  const match = server.roomManager.getMatchState(code)!;
  const me = match.players.find((p) => !p.isBot)!;
  const [wolf, villager] = match.players.filter((p) => p.isBot);
  for (const p of match.players) {
    p.roleId = p === wolf ? 'werewolf' : 'villager';
    p.isAlive = p === wolf || p === villager || p === me;
  }
  match.mayorId = null;
  match.roleDeck = match.players.map((p) => p.roleId);
  const due = () => Object.assign(match, { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() });
  Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {} }); // a quiet first night
  due();
  await expect.poll(() => match.phase).toBe('day_discussion');
  await host.getByTestId('gm-announcement-continue-btn').click();
  match.gate!.hushUntil = Date.now();
  await expect.poll(() => match.gate).toBeFalsy();
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  await reset(host);
  // the two bots turn on me: a Wolf and one other are left, the match is over
  const out = match.players.find((p) => p.id === me.id)!;
  match.dayVotes = [wolf, villager].map((p) => ({ voterId: p.id, targetId: out.id }));
  due();

  // Nobody touches anything: the sheet folds by itself, then the result.
  await expect(host.getByTestId('gm-announcement-overlay')).toHaveAttribute('data-kind', 'dusk', { timeout: 20_000 });
  const up = Date.now();
  await expect(host.getByTestId('gm-announcement-overlay')).toBeHidden({ timeout: 20_000 });
  const stayed = (Date.now() - up) / 1000;
  const stillReading = await left(host);
  console.log(`the last verdict stayed ${stayed.toFixed(1)} s: ${(await read(host)).join(' | ')}`);
  expect(stillReading, 'seconds still to be read when the verdict folded').toBeLessThanOrEqual(0.3);
  expect(await read(host)).toContain(NAME_LINES.hanged(seatCall(match.players.findIndex((p) => p.id === out.id) + 1)));
  expect(stayed).toBeGreaterThanOrEqual(7.5);
  expect(stayed).toBeLessThanOrEqual(13);
  await expect(host.getByTestId('game-over-modal')).toBeVisible({ timeout: 20_000 });
});

test('Solo: a death at dawn and a hanging at dusk are read by name', async ({ browser }) => {
  test.setTimeout(400_000);
  const page = await open(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => {
    localStorage.setItem('werewolf_pref_role', 'werewolf');
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 60, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 }));
  });
  const seen = (id: string) => page.getByTestId(id).first().isVisible();
  const click = (id: string) => page.getByTestId(id).first().click({ timeout: 2000 }).catch(() => {});
  const prey = page.locator('[data-testid^="dock-player-bot_"]:not([disabled])').first();
  for (let deal = 1; ; deal++) {
    expect(deal, 'no deal gave both a death and a hanging').toBeLessThan(6);
    await forgetMatch(page);
    await page.goto('/');
    await page.getByTestId('title-quick-play-ai-btn').click();
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
    await expect.poll(async () => (await read(page)).length, { message: 'the role call' }).toBeGreaterThan(0);
    for (let i = 0; i < 90 && !(await seen('gm-announcement-overlay')); i++) {
      if (await seen('role-console-confirm-btn')) {
        await prey.click({ timeout: 2000 }).catch(() => {});
        await click('role-console-confirm-btn');
      } else for (const id of ['night-death-continue-btn', 'skip-skill-cutscene-btn', 'blindfold-skip-step-btn', 'blindfold-skip-night-btn', 'auto-gm-next-step-btn']) if (await seen(id)) await click(id);
      await page.waitForTimeout(400);
    }
    await expect.poll(async () => (await read(page)).includes(NARRATION.discuss)).toBe(true);
    if (!(await read(page)).some((t) => NAMED(NAME_LINES.death).test(t)) || (await read(page)).some((t) => NAMED(NAME_LINES.also).test(t))) continue;
    await readsOut(page, DAWN, 'Solo dawn');
    await click('gm-announcement-continue-btn');
    await page.getByTestId('day-console-go-vote-btn').click({ timeout: 20_000 });
    await prey.click({ timeout: 5000 }).catch(() => {});
    await reset(page);
    await click('voting-console-confirm-btn');
    await expect.poll(async () => (await read(page)).includes(NARRATION.sleep) || (await seen('game-over-modal')), { timeout: 60_000 }).toBe(true);
    if (!(await read(page)).some((t) => NAMED(NAME_LINES.hanged).test(t))) continue;
    await readsOut(page, DUSK, 'Solo dusk');
    return;
  }
});
