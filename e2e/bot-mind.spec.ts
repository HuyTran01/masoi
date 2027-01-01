// "Trong đầu họ" on the result screen (Solo, Online host and guest), the typing marks, the after-match bubble.
// The bots' thoughts and typing events are test data: the server side of them is written elsewhere.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { createRealtimeAppServer } from '../src/server/realtimeServer.ts';
import { fixtureFinishedSolo } from './botFixture.ts';
import { cardMarks } from './marks';

const PORT = Number(process.env.E2E_PORT || 3000) + 1;
const SHOTS = process.env.SHOTS;
let server: Awaited<ReturnType<typeof createRealtimeAppServer>>;

test.beforeAll(async () => {
  process.env.npm_lifecycle_event = 'dev'; // serve the source, never a leftover dist/
  process.env.PORT = String(PORT); // Vite's socket port follows it
  const data = mkdtempSync(join(tmpdir(), 'masoi-e2e-'));
  server = await createRealtimeAppServer({
    port: PORT, host: '127.0.0.1', attachVite: true, quiet: true, disableRateLimits: true, tickIntervalMs: 200,
    accountsDbPath: join(data, 'accounts.json'), snapshotPath: join(data, 'rooms.json'),
  });
});
test.afterAll(async () => server.close());
// A page left open keeps drawing its 3D table and starves every later test in the same run.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.waitForTimeout(700); // let a sheet finish sliding
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function open(browser: Browser, device: typeof PHONE | typeof DESKTOP, data?: unknown) {
  const ctx = await browser.newContext({ ...device, baseURL: server.baseUrl });
  await ctx.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await ctx.addInitScript((solo) => {
    localStorage.setItem('werewolf_graphics_quality', 'low');
    localStorage.setItem('werewolf_3d_tour_done', '1');
    if (solo && !sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      sessionStorage.setItem('werewolf_finished_solo', solo);
    }
  }, data ? JSON.stringify(data) : '');
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return Object.assign(page, { errors });
}

/** Teaser, next and back, swipe, Escape, the card, the Back button; the screen underneath stays as it was. */
async function readHeads(page: Page, touch: boolean, first: string, ends?: string) {
  const sheet = page.getByTestId('mind-sheet');
  const person = page.getByTestId('mind-person');
  const idNow = () => person.getAttribute('data-player-id');
  const url = page.url();

  await page.getByTestId('mind-teaser').click();
  await expect(sheet).toBeVisible();
  expect(await idNow()).toBe(first);
  // a line and a thought are shown whole, however long: the sheet scrolls, nothing is clamped
  expect(await sheet.locator('p').evaluateAll((all) => all.filter((p) => p.scrollHeight > p.clientHeight + 1).map((p) => p.textContent!.slice(-30)))).toEqual([]);
  // nor cut on the way to the screen: the last words of the line and of the thought are both there
  if (ends) expect(await sheet.locator('p', { hasText: ends }).count()).toBeGreaterThanOrEqual(2);
  // turning the page moves neither the sheet's top nor, so, its X
  const height = async () => Math.round((await sheet.boundingBox())!.height);
  const tall = await height();
  await page.getByTestId('mind-next-btn').click();
  await expect.poll(idNow).not.toBe(first);
  if (touch) expect(await height()).toBe(tall);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(idNow).toBe(first);
  if (touch) {
    const swipe = (from: number, to: number) =>
      person.evaluate((el, [a, b]) => {
        const at = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [at(a)], changedTouches: [at(a)] }));
        el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [at(b)] }));
      }, [from, to]);
    await swipe(300, 80);
    await expect.poll(idNow).not.toBe(first);
    await swipe(80, 300);
    await expect.poll(idNow).toBe(first);
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('game-over-modal')).toBeVisible();

  const card = page.locator('[data-testid^="mind-card-"]').last();
  const id = (await card.getAttribute('data-testid'))!.replace('mind-card-', '');
  await card.click();
  await expect(sheet).toBeVisible();
  expect(await idNow()).toBe(id);
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('game-over-modal')).toBeVisible();
  expect(page.url()).toBe(url);
}

for (const [name, device] of [['phone', PHONE], ['desktop', DESKTOP]] as const) {
  test(`Solo result on a ${name}: read the heads, then play again`, async ({ browser }) => {
    const data = fixtureFinishedSolo(8);
    // as long as a line or a thought is ever kept
    const long = 'tui thấy nó lạ lắm nha, để coi thêm '.repeat(8).slice(0, 233) + ' hết ý.';
    for (const t of data.botMinds!.thoughts) if (t.playerId === 'bot_7') (t.think = long), t.said && (t.said = long);
    const page = await open(browser, device, data);
    await page.goto('/');
    await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
    // only bots with something to read carry the mark
    await expect(page.locator('[data-testid^="mind-card-"]')).toHaveCount(5);
    await shot(page, `solo-${name}-ketqua`);
    // "Người quen": the finished match is kept on this device, codes and names only
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('werewolf_old_friends') ?? 'null'));
    expect(kept).toHaveLength(1);
    expect(kept[0].bots).toContainEqual({ name: 'Kim Ngân', role: 'werewolf', code: 'player_lynched_me' });
    expect(JSON.stringify(kept)).not.toContain('thêm đêm');
    await readHeads(page, name === 'phone', 'bot_7', 'hết ý.');
    await page.getByTestId('gameover-rematch-btn').click();
    await expect(page.getByTestId('role-card')).toBeVisible();
    await expect(page.getByTestId('mind-sheet')).toHaveCount(0);
    expect(page.errors).toEqual([]);
  });
}

test('a sideways phone keeps the marks, drops the teaser, and every card stays whole', async ({ browser }) => {
  const page = await open(browser, { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true }, fixtureFinishedSolo(8));
  await page.goto('/');
  await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
  for (const [width, height] of [[844, 390], [667, 375], [640, 342]]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId('mind-teaser')).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-mind-mark]')].flatMap((mark) => {
            const card = mark.closest('li')!;
            const m = mark.getBoundingClientRect();
            const picture = card.firstElementChild!.getBoundingClientRect();
            const over = [...card.querySelectorAll('[role="img"], svg[aria-label]')].filter((other) => {
              const r = other.getBoundingClientRect();
              return m.left < r.right - 0.5 && m.right > r.left + 0.5 && m.top < r.bottom - 0.5 && m.bottom > r.top + 0.5;
            });
            const out = m.top < picture.top - 0.5 || m.bottom > picture.bottom + 0.5 || m.right > picture.right + 0.5;
            return over.length || out ? [`${card.getAttribute('title')} ${over.map((o) => o.getAttribute('aria-label')).join()}${out ? ' cut' : ''}`] : [];
          })
        ), { message: `${width}x${height}` })
      .toEqual([]);
    expect((await cardMarks(page)).bad).toEqual([]);
  }
});

/**
 * A line or its dots sit over their owner, the pointer on the plate: slid aside or a little higher when something is in
 * the way. With no clear spot they are not drawn and the plate carries the speaking mark.
 */
const above = async (page: Page, testid: string) =>
  expect
    .poll(async () => {
      const plate = page.locator('[data-testid="player-nameplate"]').filter({ has: page.getByTestId(testid) });
      if (!(await page.getByTestId(testid).isVisible())) return plate.locator('[data-talk-mark]').isVisible();
      return page.getByTestId(testid).evaluate((bubble) => {
        const b = bubble.getBoundingClientRect();
        const p = bubble.closest('[data-testid="player-nameplate"]')!.getBoundingClientRect();
        // placeTalk's rule: a line may stand beside what is in its way, while its pointer still aims within its owner's plate
        const tip = bubble.lastElementChild!.getBoundingClientRect();
        const aim = tip.left + tip.width / 2;
        const points = aim >= p.left + 5 && aim <= p.right - 5;
        const gap = p.top - b.bottom;
        return points && gap >= 2 && gap <= 32;
      });
    }, { message: testid })
    .toBe(true);

/** Inside the width of its speaker's card. */
const inCard = async (page: Page, testid: string, playerId: string) => {
  const bubble = (await page.getByTestId(testid).boundingBox())!;
  const card = (await page.locator(`[data-seat-card="${playerId}"]`).boundingBox())!;
  expect(bubble.x).toBeGreaterThanOrEqual(card.x - 1);
  expect(bubble.x + bubble.width).toBeLessThanOrEqual(card.x + card.width + 1);
  expect(bubble.y).toBeGreaterThanOrEqual(card.y - 1);
  expect(bubble.y + bubble.height).toBeLessThanOrEqual(card.y + card.height + 1);
};

test('no teaser line (12 seats on a phone): the card grows the thought for a while, and a tap opens it', async ({ browser }) => {
  const page = await open(browser, PHONE, fixtureFinishedSolo(12));
  await page.goto('/');
  await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mind-teaser')).toBeHidden();
  const peek = page.getByTestId('mind-peek');
  await expect(peek).toBeVisible();
  // at twelve seats the choicest thought is the second Wolf's about me (Lan Anh)
  await shot(page, 'solo-phone-12-no'); // 0.7 s: it has grown to full size
  // it never leaves its card, the pop included: every moment of it, not whichever one this run happens to catch
  const over = await peek.evaluate((el) => {
    const card = document.querySelector('[data-seat-card="bot_10"]')!.getBoundingClientRect();
    const [pop] = el.getAnimations();
    const at = pop.currentTime;
    let worst = -Infinity;
    for (let t = 0; t <= 5000; t += 25) {
      pop.currentTime = t;
      const b = el.getBoundingClientRect();
      worst = Math.max(worst, b.right - card.right, card.left - b.left, card.top - b.top, b.bottom - card.bottom);
    }
    pop.currentTime = at;
    return worst;
  });
  expect(over).toBeLessThanOrEqual(1);
  await inCard(page, 'mind-peek', 'bot_10');
  await expect(peek).toHaveCount(0, { timeout: 7_000 });
  await page.reload();
  await page.getByTestId('mind-peek').click();
  await expect(page.getByTestId('mind-person')).toHaveAttribute('data-player-id', 'bot_10');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mind-sheet')).toBeHidden();
  await page.waitForTimeout(1500);
  await expect(peek).toHaveCount(0); // read once, not offered again
});

// the panel goes on laying itself out after the bubble is placed (a line of the story comes in, one goes): it follows
for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
  test(`the card moves up under the thought: the bubble stays off the name (${width}x${height})`, async ({ browser }) => {
    const page = await open(browser, { viewport: { width, height }, isMobile: true, hasTouch: true }, fixtureFinishedSolo(12));
    await page.goto('/');
    const peek = page.getByTestId('mind-peek');
    await expect(peek).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(500); // grown to full size
    const card = page.locator('[data-seat-card="bot_10"]');
    await card.evaluate((el) => (el.parentElement!.style.translate = '0 -40px'));
    await page.waitForTimeout(200);
    if (width === 390) await expect(peek).toBeVisible();
    // gone is fine (its card left the panel's view); up, it ends above the picture's foot, where the name starts
    const over = await card.evaluate((el) => {
      const bubble = document.querySelector('[data-testid="mind-peek"]');
      return bubble ? bubble.getBoundingClientRect().bottom - el.firstElementChild!.getBoundingClientRect().bottom : 0;
    });
    expect(over).toBeLessThanOrEqual(1);
  });
}

test('the line under the verdict finds room: the thought over the card goes', async ({ browser }) => {
  const page = await open(browser, PHONE, fixtureFinishedSolo(12));
  await page.goto('/');
  const peek = page.getByTestId('mind-peek');
  await expect(peek).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('mind-teaser')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 1300 });
  await expect(page.getByTestId('mind-teaser')).toBeVisible();
  await expect(peek).toHaveCount(0, { timeout: 500 });
});

test('a frame that comes as its time runs out does not put the thought back for good', async ({ browser }) => {
  const page = await open(browser, PHONE, fixtureFinishedSolo(12));
  // when the five seconds are up, the frames already asked for run at once: before React has cleared anything
  await page.addInitScript(() => {
    const pending = new Map<number, FrameRequestCallback>();
    const [raf, caf, later] = [window.requestAnimationFrame.bind(window), window.cancelAnimationFrame.bind(window), window.setTimeout.bind(window)];
    window.requestAnimationFrame = (fn) => {
      const id = raf((at) => (pending.delete(id), fn(at)));
      pending.set(id, fn);
      return id;
    };
    window.cancelAnimationFrame = (id) => (pending.delete(id), caf(id));
    window.setTimeout = ((fn: () => void, ms?: number) =>
      later(ms === 5000 ? () => (fn(), [...pending.values()].forEach((frame) => frame(performance.now()))) : fn, ms)) as typeof window.setTimeout;
  });
  await page.goto('/');
  const peek = page.getByTestId('mind-peek');
  await expect(peek).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(6000);
  await expect(peek).toHaveCount(0);
});

// the story button wears a 7px frame outside its box: the paper beside it starts clear of that
for (const [width, height] of [[1440, 900], [390, 844], [360, 640]]) {
  test(`the word and the tale buttons do not touch (${width}x${height})`, async ({ browser }) => {
    const phone = width < 500;
    const page = await open(browser, { viewport: { width, height }, isMobile: phone, hasTouch: phone }, fixtureFinishedSolo(12));
    await page.goto('/');
    const tale = page.getByTestId('gameover-story-btn');
    const word = page.getByTestId('gift-word-btn');
    await expect(word).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2500); // the paper's one shake is over
    const a = (await tale.boundingBox())!;
    const b = (await word.boundingBox())!;
    expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(9);
    expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(4); // one row
  });
}

// on a low picture there is no room for two full lines under the seat number: two small ones, ending on a whole word
for (const [width, height] of [[390, 844], [360, 640], [844, 390]]) {
  test(`the thought on a card leaves the seat number and the name clear (${width}x${height})`, async ({ browser }) => {
    const page = await open(browser, { viewport: { width, height }, isMobile: true, hasTouch: true }, fixtureFinishedSolo(12));
    await page.goto('/');
    const peek = page.getByTestId('mind-peek');
    await expect(peek).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(900); // grown to full size
    const card = page.locator('[data-seat-card="bot_10"]');
    const bubble = (await peek.boundingBox())!;
    const seal = (await card.locator(':scope > span').first().locator(':scope > :nth-child(2)').boundingBox())!;
    const name = (await card.locator('[data-card-name]').boundingBox())!;
    expect(bubble.y).toBeGreaterThanOrEqual(seal.y + seal.height);
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(name.y);
    await inCard(page, 'mind-peek', 'bot_10');
    const shown = (await peek.locator('span').first().textContent())!;
    const whole = (await peek.getAttribute('aria-label'))!.split(': ').slice(1).join(': ');
    expect(shown.length).toBeGreaterThanOrEqual(12);
    if (shown !== whole) expect(whole.startsWith(`${shown.slice(0, -1)} `)).toBe(true);
  });
}

test('reduced motion: the thought just appears and goes', async ({ browser }) => {
  const page = await open(browser, PHONE, fixtureFinishedSolo(12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const peek = page.getByTestId('mind-peek');
  await expect(peek).toBeVisible({ timeout: 30_000 });
  expect(await peek.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity])).toEqual(['none', '1']);
  await expect(peek).toHaveCount(0, { timeout: 7_000 });
});

test('the teaser line on screen: nothing grows out of the cards', async ({ browser }) => {
  const page = await open(browser, PHONE, fixtureFinishedSolo(8));
  await page.goto('/');
  await expect(page.getByTestId('mind-teaser')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByTestId('mind-peek')).toHaveCount(0);
});

test('no data, no mark', async ({ browser }) => {
  const data = fixtureFinishedSolo(8);
  delete (data as { botMinds?: unknown }).botMinds;
  const page = await open(browser, PHONE, data);
  await page.goto('/');
  await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid^="mind-"], [data-mind-mark]')).toHaveCount(0);
});

test('Online: typing marks, then host and guest read the heads only after the match', async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await open(browser, DESKTOP);
  const guest = await open(browser, PHONE);
  // the server's future events, slipped into each page's own socket
  const sockets = new Map<Page, WebSocketRoute>();
  const leaked: string[] = [];
  let over = false;
  for (const page of [host, guest])
    await page.routeWebSocket((url) => url.port === String(PORT), (ws) => {
      const real = ws.connectToServer();
      sockets.set(page, ws);
      real.onMessage((m) => {
        // the server's own bots type and talk now: only this test's events may reach a page before the result
        const t = String(m);
        if (!over && (t.includes('"type":"room:typing"') || (t.includes('"type":"room:chat"') && t.includes('"senderId":"bot_')))) return;
        if (!over && String(m).includes('SECRET-THOUGHT') && !String(m).includes('"game_over"')) leaked.push(String(m).slice(0, 200));
        ws.send(m);
      });
      ws.onMessage((m) => real.send(m));
    });
  const push = (message: object) => { for (const ws of sockets.values()) ws.send(JSON.stringify(message)); };
  await host.goto('/');
  await guest.goto('/');

  await host.getByTestId('title-play-online-btn').click();
  const code = (await host.getByTestId('lobby-room-code').first().innerText()).trim();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(1);
  await guest.getByTestId('title-play-online-btn').click();
  await guest.getByTestId('lobby-subtab-join').click();
  await guest.getByTestId('lobby-join-code-input').fill(code);
  await guest.getByTestId('lobby-join-submit-btn').click();
  await expect.poll(() => server.roomManager.getRoom(code)?.participants.length).toBe(2);
  await host.getByTestId('lobby-fill-bots-btn').first().click();
  await expect.poll(() => server.roomManager.getRoom(code)!.participants.length).toBeGreaterThan(5);
  await host.getByTestId('lobby-start-online-btn').click();
  for (const page of [host, guest]) {
    await page.getByTestId('role-card').click();
    await page.getByTestId('role-card-enter-match-btn').click();
  }

  const match = server.roomManager.getMatchState(code)!;
  const humans = match.players.filter((p) => !p.isBot);
  const hostId = server.roomManager.getRoom(code)!.hostId;
  const me = humans.find((p) => p.id === hostId)!;
  const [wolf, villager, chatty] = match.players.filter((p) => p.isBot);
  for (const p of match.players) {
    p.roleId = p === wolf ? 'werewolf' : 'villager';
    p.isAlive = p === wolf || p === villager || p === chatty || humans.includes(p);
  }
  match.mayorId = null;
  match.roleDeck = match.players.map((p) => p.roleId);
  const due = () => Object.assign(match, { dayBotVotesComputed: true, botVotePlan: [], phaseEndsAt: Date.now() });
  Object.assign(match, { nightSchedule: [], nightActions: {}, wolfPackPicks: {} }); // a quiet first night
  due();
  await expect.poll(() => match.phase).toBe('day_discussion');
  for (const page of [host, guest]) await page.getByTestId('gm-announcement-continue-btn').click();
  match.gate!.hushUntil = Date.now();
  await expect.poll(() => match.gate).toBeFalsy();
  match.phaseEndsAt = Date.now() + 120_000;

  // Typing: dots in the chat and over the head, then the line in their place.
  await guest.getByTestId('hud-chat-btn').click();
  push({ type: 'room:typing', playerId: chatty.id, channel: 'main', ms: 15_000 });
  push({ type: 'room:typing', playerId: wolf.id, channel: 'nonsense', ms: 15_000 });
  await expect(guest.getByTestId('chat-typing')).toContainText(chatty.name.replace(/\s*\(bot\)$/i, ''));
  await expect(host.getByTestId('character-typing-bubble')).toHaveCount(1);
  await above(host, 'character-typing-bubble');
  await shot(guest, 'online-phone-dang-go');
  await shot(host, 'online-desktop-dang-go');
  const said = (page: Page, id: string, playerId: string, text: string) =>
    sockets.get(page)!.send(JSON.stringify({ type: 'room:chat', code, message: { id, senderId: playerId, senderName: match.players.find((p) => p.id === playerId)!.name, text, timestamp: Date.now() } }));
  for (const page of [host, guest]) said(page, 'm1', chatty.id, 'ơ t làm gì mà vote t');
  await expect(guest.getByTestId('chat-typing')).toHaveCount(0);
  await expect(host.getByTestId('character-speech-bubble')).toHaveText('ơ t làm gì mà vote t');
  await above(host, 'character-speech-bubble');
  await shot(host, 'online-desktop-noi');
  await expect(host.getByTestId('character-speech-bubble')).toHaveCount(0, { timeout: 10_000 });
  // a new phase wipes what is still typing
  push({ type: 'room:typing', playerId: chatty.id, channel: 'main', ms: 20_000 });
  await expect(guest.getByTestId('chat-typing')).toBeVisible();
  await guest.keyboard.press('Escape');
  // the phone, chat closed: dots, then the line, in the same place over the head
  await expect(guest.getByTestId('chat-drawer')).toBeHidden();
  await above(guest, 'character-typing-bubble');
  await shot(guest, 'online-phone-dau-go');
  said(guest, 'm2', chatty.id, 'ơ t làm gì mà vote t');
  await expect(guest.getByTestId('character-speech-bubble')).toHaveText('ơ t làm gì mà vote t');
  await above(guest, 'character-speech-bubble');
  await shot(guest, 'online-phone-noi');

  match.botMinds = {
    seq: 3,
    minds: {},
    thoughts: [
      { playerId: wolf.id, day: 1, when: 'dawn', think: 'SECRET-THOUGHT đẩy sang chủ phòng cho cả làng nhìn đi chỗ khác', aboutId: me.id, said: 'tiếc quá, mà sao im re vậy', at: 1 },
      { playerId: villager.id, day: 1, when: 'vote', think: 'SECRET-THOUGHT vote đại cho rồi', aboutId: me.id, said: 'ừ', at: 2 },
      { playerId: chatty.id, day: 1, when: 'dawn', think: 'SECRET-THOUGHT chưa biết nghi ai', at: 3 },
    ],
  };
  due();
  await expect.poll(() => match.phase).toBe('day_voting');
  await expect(host.locator('[data-testid^="mind-"]')).toHaveCount(0);
  match.dayVotes = match.players.filter((p) => p.isAlive && p.id !== wolf.id).map((p) => ({ voterId: p.id, targetId: wolf.id }));
  over = true;
  due();
  for (const page of [host, guest]) await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 60_000 });
  expect(leaked).toEqual([]);
  await expect(host.getByTestId('chat-typing')).toHaveCount(0);

  for (const [page, name] of [[host, 'host'], [guest, 'guest']] as const) {
    await expect(page.locator('[data-testid^="mind-card-"]')).toHaveCount(3);
    await shot(page, `online-${name}-ketqua`);
    await readHeads(page, name === 'guest', wolf.id);
  }

  // the table still talks: the line takes the teaser's strip, whole, with its speaker, and covers no card
  await host.waitForTimeout(1500);
  const spoken = 'ơ bà là sói à, t tin bà nhất luôn, ai ngờ bà dắt cả làng đi một vòng rồi cắn t';
  said(host, 'after-1', chatty.id, spoken);
  const bubble = host.locator('[data-testid="after-talk-line"], [data-testid="after-talk-bubble"]');
  await expect(bubble).toContainText(spoken);
  await expect(bubble).toContainText(chatty.name.replace(/\s*\(bot\)$/i, ''));
  await shot(host, 'online-host-tan-van');
  expect(
    await bubble.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const clipped = [el, ...el.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflow !== 'visible').length;
      const covered = [...document.querySelectorAll('[data-seat-card]')].filter((c) => {
        const b = c.getBoundingClientRect();
        return r.left < b.right - 0.5 && b.left < r.right - 0.5 && r.top < b.bottom - 0.5 && b.top < r.bottom - 0.5;
      }).length;
      return { clipped, covered };
    })
  ).toEqual({ clipped: 0, covered: 0 });
  await expect(bubble).toHaveCount(0, { timeout: 8_000 });

  await host.getByTestId('gameover-online-rematch-btn').click();
  await expect(host.getByTestId('game-over-modal')).toBeHidden({ timeout: 15_000 });
  expect([...host.errors, ...guest.errors]).toEqual([]);
});

/** The model the Solo browser asks, standing in: one answer per kind of question, each marked so it can be found. */
async function fakeModel(page: Page) {
  const asked: any[] = [];
  let wolfSeat = '';
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { solo: true } }));
  await page.route('**/api/ai/solo', async (r) => {
    const view = r.request().postDataJSON().view;
    asked.push(view);
    const person = view.players.find((p: any) => !p.id.startsWith('bot_'));
    const prey = view.players.find((p: any) => p.alive && p.id !== person.id && p.id !== view.self.id && !view.pack?.includes(p.id));
    let decision: unknown = null;
    if (view.kind === 'night') decision = { kind: 'night', step: view.step, target: prey.id, think: `NGHĨ-ĐÊM cắn ${prey.name}, để ${person.name} sống đã` };
    else if (view.kind === 'think') decision = { kind: 'think', head: { think: view.aside ? `NGHĨ-LÉN, làm bộ hiền thôi, ${person.name} mà im là t dí` : 'NGHĨ-SÁNG chưa chắc ai' } };
    else if (view.kind === 'vote') {
      // the whole table goes for the first Wolf seat; the Wolf itself for a villager
      const target = view.self.roleId === 'werewolf' ? prey.id : (view.players.find((p: any) => p.id === wolfSeat) ?? prey).id;
      decision = view.revote ? { kind: 'vote', target: view.revote.current, heard: 0 } : { kind: 'vote', target, why: 'thấy lạ', think: `NGHĨ-PHIẾU chốt vậy` };
    } else {
      // a line naming itself would be refused, and two alike are an echo
      const n = asked.filter((v) => v.kind === 'chat').length;
      const words = ['ai nghi ai nói nghe coi', 'đêm qua im ắng ghê ha', 'thôi đừng úp mở nữa', 'tui thấy lạ lạ á', 'khoan vote vội nha', 'ủa sao im re vậy', 'nói gì đi mấy bà', 'căng rồi nha', 'để tui coi đã', 'kỳ cục thiệt chứ'];
      decision = { kind: 'chat', vi: view.after ? `SAU-VÁN ${words[n % words.length]}` : `CÂU-NÓI ${words[n % words.length]}` };
      // the brain's day turn: its private half and, while the vote is open, its ballot come in the same answer
      if (view.talk && !view.after && view.facts?.phase !== 'night') {
        const vote = view.facts?.phase !== 'day_voting' ? undefined : view.self.roleId === 'werewolf' ? prey.id : (view.players.find((p: any) => p.id === wolfSeat) ?? prey).id;
        decision = { ...(decision as object), think: `NGHĨ-LÉN, làm bộ hiền thôi, ${person.name} mà im là t dí`, ...(vote ? { vote } : {}) };
      }
    }
    await r.fulfill({ json: { ok: true, decision } });
  });
  return { asked, setWolf: (id: string) => (wolfSeat = id) };
}

test('Solo from the first night to the result, the bots answered by a stand-in model', async ({ browser }) => {
  test.setTimeout(270_000);
  const page = await open(browser, PHONE);
  const model = await fakeModel(page);
  const KEY = 'werewolf_active_match_v1';
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 30, botStepSec: 3, dayDiscussSec: 60, dayVoteSec: 40 }));
    // one Wolf, me the Elder (the first night's bite does not end my match): written as the next page loads
    if (!sessionStorage.getItem('e2e_forge')) return;
    sessionStorage.removeItem('e2e_forge');
    const s = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    const mine = s.players.find((p: any) => !p.id.startsWith('bot_'));
    const others = s.players.filter((p: any) => p !== mine);
    // the Wolf the model was asked about stays the one Wolf, so its night thought is its own
    others.sort((a: any, b: any) => Number(b.id === sessionStorage.getItem('e2e_pick')) - Number(a.id === sessionStorage.getItem('e2e_pick')));
    [mine, ...others].forEach((p: any, i: number) => Object.assign(p, { roleId: i === 1 ? 'werewolf' : i === 0 ? 'elder' : 'villager', isAlive: true, loverId: undefined, elderLives: undefined }));
    Object.assign(s, { cupidLovers: null, aiBrain: null, story: null, phase: 'night', round: 1, nightStepIndex: 0, tonightWolfVictimId: null, secondWolfTargetId: null, roleDeck: s.players.map((p: any) => p.roleId) });
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(s));
    sessionStorage.setItem('e2e_wolf', others[0].id);
  });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();
  await expect.poll(() => page.evaluate((k) => Boolean(sessionStorage.getItem(k)), KEY)).toBe(true);
  // no Wolf is asked about when the deal made me the Wolf: then there is no night thought to look for
  await expect.poll(() => model.asked.filter((v) => v.kind === 'night').length).toBeGreaterThan(0);
  await page.waitForTimeout(3000);
  const pick = model.asked.find((v) => v.kind === 'night' && v.step === 'werewolf')?.self.id;
  await page.evaluate((id) => {
    sessionStorage.setItem('e2e_pick', id ?? '');
    sessionStorage.setItem('e2e_forge', '1');
  }, pick);
  await page.reload();
  const wolf = (await page.evaluate(() => sessionStorage.getItem('e2e_wolf')))!;
  model.setWolf(wolf);
  await page.getByTestId('resume-match-btn').tap();

  // the night runs by itself, then the dawn news
  await page.getByTestId('gm-announcement-continue-btn').tap({ timeout: 60_000 });
  // the night's thought is kept at dawn, once the choice it belongs to was used
  if (pick) await expect.poll(() => page.evaluate(([k, id]) => Boolean(JSON.parse(sessionStorage.getItem(k)!).botMinds?.thoughts.some((t: any) => t.playerId === id)), [KEY, pick])).toBe(true);
  // dots first, then the line: in the chat
  await page.getByTestId('hud-chat-btn').tap({ timeout: 30_000 });
  await expect(page.getByTestId('chat-typing')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('chat-drawer')).toContainText('CÂU-NÓI', { timeout: 45_000, ignoreCase: true });
  await shot(page, 'solo-ai-chat');
  // the Wolf may sit out a whole short day: asked by name it answers, and the private half of that line is asked for
  const wolfName = await page.evaluate(([k, id]) => JSON.parse(sessionStorage.getItem(k)!).players.find((p: any) => p.id === id).name.replace(/\s*\(bot\)$/i, ''), [KEY, wolf]);
  await page.getByTestId('chat-message-input').fill(`${wolfName} nghĩ sao`);
  await page.getByTestId('chat-send-btn').tap();
  // the private half of one of the Wolf's own lines (there is no other bot with a secret at this table)
  await expect
    .poll(
      () => page.evaluate(([k, id]) => (JSON.parse(sessionStorage.getItem(k)!).botMinds?.thoughts ?? []).some((t: any) => t.playerId === id && /NGHĨ-LÉN/.test(t.think ?? '') && /câu-nói/i.test(t.said ?? '')), [KEY, wolf]),
      { timeout: 45_000 }
    )
    .toBe(true);
  await page.keyboard.press('Escape');

  // the day runs out by itself and the bots' ballots hang the Wolf
  await expect(page.getByTestId('game-over-modal')).toBeVisible({ timeout: 150_000 });

  // the table still talks, by the model
  await expect.poll(() => model.asked.filter((v) => v.after).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId('after-talk-line')).toContainText('SAU-VÁN', { timeout: 20_000 });
  await shot(page, 'solo-ai-ketqua');

  // and the heads hold what the game's own code filed
  await page.locator(`[data-testid="mind-card-${wolf}"]`).tap();
  const person = page.getByTestId('mind-person');
  if (pick) await expect(person).toContainText('NGHĨ-ĐÊM');
  await expect(person).toContainText('NGHĨ-LÉN');
  await expect(person).toContainText('CÂU-NÓI', { ignoreCase: true });
  await expect(person).not.toContainText('để ý'); // nothing of its made-up head
  await expect(person.locator('[data-two-faced]').first()).toBeVisible();
  await shot(page, 'solo-ai-dau');
  expect(page.errors).toEqual([]);
});

test('a reload in the middle of the night: the bots are still asked about that night', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await open(browser, PHONE);
  const model = await fakeModel(page);
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_pref_role', 'villager');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 30, botStepSec: 10, dayDiscussSec: 60, dayVoteSec: 40 }));
  });
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').tap();
  await page.getByTestId('role-card').tap();
  await page.getByTestId('role-card-enter-match-btn').tap();
  const nightAsks = () => model.asked.filter((v) => v.kind === 'night').length;
  await expect.poll(nightAsks, { timeout: 30_000 }).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') ?? 'null')?.phase)).toBe('night');
  const before = nightAsks();
  await page.reload();
  await page.getByTestId('resume-match-btn').tap();
  // every bot step of the night, the one being resumed included, asked again: the page lost the first answers
  await expect.poll(nightAsks, { timeout: 8_000 }).toBe(before * 2);
  expect(page.errors).toEqual([]);
});
