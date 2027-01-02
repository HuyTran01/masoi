import { test, expect, type Page } from '@playwright/test';

// Solo with the brain playing (fake model): what a head chose at night stands, no scripted pick beside it.
type Saved = {
  round: number;
  nightStepIndex: number;
  tonightWolfVictimId: string | null;
  seerTargetTonightId?: string | null;
  roleDeck?: string[];
  players: { id: string; isAlive: boolean; loverId?: string }[];
};
const saved = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') || 'null') as Saved | null);

/** A Solo match as a wolf, reloaded with these roles (mine first) and these snapshot fields. */
async function table(page: Page, roles: string[], patch: Record<string, unknown>) {
  await page.addInitScript(() => {
    localStorage.setItem('werewolf_pref_role', 'werewolf');
    localStorage.setItem('werewolf_pref_village_size', '8');
    localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 10, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: 30 }));
    // applied as the next page loads, so nothing the old page saves on its way out can undo it
    const forge = sessionStorage.getItem('e2e_forge');
    if (!forge) return;
    sessionStorage.removeItem('e2e_forge');
    const { roles, patch } = JSON.parse(forge) as { roles: string[]; patch: Record<string, unknown> };
    if (patch.voteSec) localStorage.setItem('werewolf_timer_config', JSON.stringify({ nightActionSec: 10, botStepSec: 3, dayDiscussSec: 90, dayVoteSec: patch.voteSec }));
    const s = JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!);
    const mine = s.players.find((p: { id: string }) => !p.id.startsWith('bot_'));
    [mine, ...s.players.filter((p: unknown) => p !== mine)].forEach((p, i) =>
      Object.assign(p, { roleId: roles[i], isAlive: true, loverId: undefined, elderLives: undefined })
    );
    Object.assign(s, { cupidLovers: null, aiBrain: null, story: null, tonightWolfVictimId: null, secondWolfTargetId: null }, patch);
    if (patch.lovesBot !== undefined) s.cupidLovers = [mine.id, s.players.filter((p: unknown) => p !== mine)[patch.lovesBot as number].id];
    // a late table, by the order of `roles`: who is already dead, a couple, the Mayor, the names, the wolves' pick
    const seats = [mine, ...s.players.filter((p: unknown) => p !== mine)];
    for (const i of (patch.dead as number[]) ?? []) seats[i].isAlive = false;
    for (const [i, name] of Object.entries((patch.names as Record<string, string>) ?? {})) seats[Number(i)].name = name;
    if (patch.pair) {
      const [a, b] = (patch.pair as number[]).map((i) => seats[i]);
      Object.assign(a, { loverId: b.id });
      Object.assign(b, { loverId: a.id });
      s.cupidLovers = [a.id, b.id];
    }
    if (patch.mayor !== undefined) s.mayorId = seats[patch.mayor as number].id;
    seats.forEach((p) => (p.isMayor = p.id === s.mayorId));
    if (patch.biteMe) s.tonightWolfVictimId = mine.id;
    if (patch.dead) {
      // the night somebody fell, so the story knows who is gone
      const gone = (patch.dead as number[]).map((i) => ({ t: 'fell', to: s.players.indexOf(seats[i]) }));
      s.story = { v: 1, ch: [{ k: 'night', r: 1, ev: gone, roles: s.players.map((p: { roleId: string }) => p.roleId) }] };
    }
    sessionStorage.setItem('werewolf_active_match_v1', JSON.stringify(s));
  });
  await page.addInitScript({ path: 'e2e/quiet-audio.js' }); // test browsers stay silent
  await page.goto('/');
  await page.getByTestId('title-quick-play-ai-btn').click();
  await page.getByTestId('role-card').click();
  await page.getByTestId('role-card-enter-match-btn').click();
  await expect.poll(async () => (await saved(page))?.players.length).toBe(8);
  await page.evaluate((forge) => sessionStorage.setItem('e2e_forge', forge), JSON.stringify({ roles, patch }));
  await page.reload();
  await page.getByTestId('resume-match-btn').click();
}

const villagers = (n: number) => Array<string>(n).fill('villager');
test.describe.configure({ timeout: 120_000 });

type Seat = { id: string; roleId: string; isAlive: boolean; loverId?: string };
const seats = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!).players as Seat[]);

/** A fake model for the night steps only; everything else fails, so nothing but the night is under test. */
async function fake(page: Page, night: (step: string, players: Seat[]) => object | null) {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    const d = v.kind === 'night' ? night(v.step, await seats(page)) : null;
    return r.fulfill({ json: d ? { ok: true, decision: { kind: 'night', step: v.step, ...d } } : { ok: false } });
  });
}

async function dawn(page: Page) {
  await expect
    .poll(
      async () => {
        for (const id of ['gm-announcement-continue-btn', 'night-death-continue-btn', 'skip-skill-cutscene-btn']) {
          const b = page.getByTestId(id).first();
          if (await b.isVisible()) await b.click({ timeout: 800 }).catch(() => {});
        }
        return page.getByTestId('day-discussion-console').isVisible();
      },
      { timeout: 70_000, intervals: [700] }
    )
    .toBe(true);
}

test('a bitten Witch head that uses no potion dies: no scripted heal is added', async ({ page }) => {
  let answered = false;
  await fake(page, (step) => {
    if (step !== 'witch') return null;
    answered = true;
    return { heal: null, poison: null };
  });
  // the Wolves have bitten her (bot_2, the third seat of `roles`): her step is on
  await table(page, ['villager', 'werewolf', 'witch', ...villagers(5)], { phase: 'night', round: 2, nightStepIndex: 1, tonightWolfVictimId: 'bot_2' });
  // the player sleeps through: the steps still to come are settled in one go
  await expect.poll(() => answered, { timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(700); // in: the step has not been given it yet (a head is shown thinking first)
  await page.getByTestId('blindfold-skip-night-btn').click();
  await dawn(page);
  expect((await seats(page)).find((p) => p.roleId === 'witch')!.isAlive).toBe(false);
});

test('the bite I locked in stands while the Witch head thinks, and the night is not told to it as a quiet one', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  const nights: { step: string; phase?: string; bitten?: string[] }[] = [];
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    if (v.kind !== 'night') return r.fulfill({ json: { ok: false } });
    nights.push({ step: v.step, phase: v.facts?.phase, bitten: v.witch?.victims });
    await new Promise((res) => setTimeout(res, 6000));
    await r.fulfill({ json: { ok: true, decision: { kind: 'night', step: v.step, heal: null, poison: null } } });
  });
  await table(page, ['werewolf', 'witch', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0 });
  const prey = (await seats(page)).filter((p) => p.roleId === 'villager' && p.id.startsWith('bot_'));
  await page.getByTestId(`dock-player-${prey[0].id}`).click();
  await page.getByTestId('role-console-confirm-btn').click();
  await expect
    .poll(
      async () => {
        const skip = page.getByTestId('skip-skill-cutscene-btn').first();
        if (await skip.isVisible()) await skip.click({ timeout: 800 }).catch(() => {});
        return nights.some((n) => n.step === 'witch');
      },
      { timeout: 30_000 }
    )
    .toBe(true);
  // the Witch has been told whom I bit: touching another seat now changes nothing
  await page.getByTestId(`dock-player-${prey[1].id}`).click({ force: true, timeout: 3000 }).catch(() => {});
  await dawn(page);
  const after = await seats(page);
  expect([after.find((p) => p.id === prey[0].id)!.isAlive, after.find((p) => p.id === prey[1].id)!.isAlive]).toEqual([false, true]);
  expect(nights.find((n) => n.step === 'witch')!.bitten).toEqual([prey[0].id]);
  expect(nights.map((n) => n.phase)).toEqual(nights.map(() => 'night'));
});

/** A table of AI heads whose `step` takes `ms` to answer. */
async function slowNight(page: Page, step: string, ms: number, decide: (view: { witch?: { victims: string[] }; players: Array<{ id: string }>; self: { id: string } }) => object) {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  const asked: string[] = [];
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    if (v.kind !== 'night' || v.step !== step) return r.fulfill({ json: { ok: false } });
    asked.push(v.step);
    await new Promise((res) => setTimeout(res, ms));
    await r.fulfill({ json: { ok: true, decision: { kind: 'night', step, ...decide(v) } } });
  });
  return asked;
}

test('a skipped night does not wait out a slow head: 15 seconds, then the machine picks', async ({ page }) => {
  const asked = await slowNight(page, 'werewolf', 30_000, () => ({ target: null }));
  await table(page, ['villager', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0 });
  await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(0);
  const pressed = Date.now();
  await page.getByTestId('blindfold-skip-night-btn').click();
  await dawn(page);
  expect(Date.now() - pressed).toBeLessThan(21_000);
});

test('a night turn I decide waits for the Witch head, slow as it is', async ({ page }) => {
  const asked = await slowNight(page, 'witch', 12_000, (v) => ({ heal: v.witch!.victims[0], poison: null }));
  await table(page, ['werewolf', 'witch', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0 });
  const prey = (await seats(page)).find((p) => p.roleId === 'villager' && p.id.startsWith('bot_'))!;
  await page.getByTestId(`dock-player-${prey.id}`).click();
  await page.getByTestId('role-console-confirm-btn').click();
  await expect
    .poll(
      async () => {
        const skip = page.getByTestId('skip-skill-cutscene-btn').first();
        if (await skip.isVisible()) await skip.click({ timeout: 800 }).catch(() => {});
        return asked.length;
      },
      { timeout: 30_000 }
    )
    .toBeGreaterThan(0);
  await dawn(page);
  expect((await seats(page)).find((p) => p.id === prey.id)!.isAlive).toBe(true);
});

test('the Cupid head\'s pair stands, even where the script would have put me in it', async ({ page }) => {
  // every shuffle leaves the order as it is: the scripted pair is the first two seats, me included
  await page.addInitScript(() => (Math.random = () => 0.99));
  let chosen: string[] = [];
  await fake(page, (step, players) => {
    if (step !== 'cupid') return null;
    chosen = players.filter((p) => p.id.startsWith('bot_') && p.roleId === 'villager').slice(-2).map((p) => p.id);
    return { lovers: chosen };
  });
  await table(page, ['villager', 'cupid', 'werewolf', ...villagers(5)], { phase: 'night', round: 1, nightStepIndex: 0 });
  await dawn(page);
  const paired = (await seats(page)).filter((p) => p.loverId).map((p) => p.id);
  expect(chosen).toHaveLength(2);
  expect(paired.sort()).toEqual([...chosen].sort());
});

test('AI on and the calls spent: a Wolf who writes in the pack gets silence, not a ready-made line', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  let asked = 0;
  await page.route('**/api/ai/solo', (r) => {
    // only the pack's own calls say the day is spent: the two turns a day opens with would say it before the Wolf writes
    const pack = r.request().postDataJSON().view.wolfChannel;
    if (pack) asked++;
    return r.fulfill({ json: pack ? { ok: false, left: { idle: 0, all: 0 } } : { ok: false } });
  });
  await table(page, ['werewolf', 'werewolf', ...villagers(6)], { phase: 'day_discussion', round: 2 });
  await page.getByTestId('hud-chat-btn').click();
  await page.getByTestId('chat-wolf-tab-btn').click();
  const box = page.getByTestId('chat-drawer').locator('input, textarea').first();
  await box.fill('cắn ai đây');
  await box.press('Enter');
  await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThan(0);
  // past the pack's opening line too, which is due 6 to 12 s into the day
  await page.waitForTimeout(13_000);
  const pack = ((await page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!).messages)) as { isWolf?: boolean; text: string }[]).filter((m) => m.isWolf).map((m) => m.text);
  expect(pack).toEqual(['cắn ai đây']);
});

test('a bot ghost still speaks up by itself when the Ghost channel stays quiet', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  await page.route('**/api/ai/solo', (r) => {
    const v = r.request().postDataJSON().view;
    return r.fulfill({ json: v.ghostChannel ? { ok: true, decision: { kind: 'chat', vi: 'chết lãng xẹt', en: 'what a way to go' } } : { ok: false } });
  });
  // me and one bot are already dead; nobody types anything
  // two wolves: a village that hangs one on day 2 must not end the match before the dead have spoken
  await table(page, ['villager', 'werewolf', 'werewolf', ...villagers(5)], { phase: 'day_discussion', round: 2, dead: [0, 3] });
  // the quiet clock (45 s) starts again when the phase turns to the vote, so the line can be 75 s away
  const ghosts = async () => ((await page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1') || 'null')?.messages ?? [])) as { isGhost?: boolean; text: string }[]).filter((m) => m.isGhost).map((m) => m.text);
  await expect.poll(ghosts, { timeout: 100_000, intervals: [2000] }).toEqual(['chết lãng xẹt']);
});

test('no bot throws anything its head did not choose', async ({ page }) => {
  const acts: string[] = [];
  let turns = 0;
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  await page.route('**/api/ai/solo', (r) => {
    const v = r.request().postDataJSON().view;
    if (v.kind !== 'chat') return r.fulfill({ json: { ok: false } });
    turns++;
    acts.push(...(v.acts ?? []).map((a: unknown) => JSON.stringify(a)));
    return r.fulfill({ json: { ok: true, decision: { kind: 'chat', quiet: true } } });
  });
  await table(page, ['villager', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0 });
  await dawn(page);
  await expect.poll(() => turns, { timeout: 40_000 }).toBeGreaterThan(3);
  expect(acts.filter((a) => /ném|tạt|tặng/.test(a))).toEqual([]);
});

for (const [phase, stamped] of [['day_discussion', true], ['day_voting', true], ['day_discussion', false]] as const)
  test(`after a reload in ${phase}${stamped ? '' : ' (a snapshot with no day stamp)'} a head is told today's talk and not yesterday's`, async ({ page }) => {
    await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
    const told: string[] = [];
    await page.route('**/api/ai/solo', (r) => {
      const v = r.request().postDataJSON().view;
      if (v.kind !== 'night' && !v.wolfChannel && !v.ghostChannel && v.talk) told.push(JSON.stringify(v.talk));
      return r.fulfill({ json: { ok: true, decision: { kind: 'chat', quiet: true } } });
    });
    const now = Date.now();
    const line = (id: string, ago: number, text: string, isSystem?: boolean) => ({ id, senderId: isSystem ? 'gm' : 'usr', senderName: 'x', text, isSystem, timestamp: now - ago });
    await table(page, ['villager', 'werewolf', 'werewolf', ...villagers(5)], {
      phase,
      round: 2,
      ...(stamped ? { dayStartedAt: now - 30_000 } : {}),
      messages: [line('m0', 100_000, 'chuyện hôm qua'), line('sys_dawn_1_2', 30_000, 'Trời sáng', true), line('m1', 20_000, 'chuyện sáng nay')],
    });
    await expect.poll(() => told.length, { timeout: 40_000 }).toBeGreaterThan(0);
    expect(told[0]).toContain('chuyện sáng nay');
    expect(told[0]).not.toContain('chuyện hôm qua');
  });

test('a vote skipped on takes every head\'s ballot and line, however slow the heads are', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  const chosen = new Map<string, string>();
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    if (v.kind !== 'chat' || v.facts?.phase !== 'day_voting' || !['vote', 'last'].includes(v.turn?.why)) return r.fulfill({ json: { ok: false } });
    // slower than the old 8 s wait for a ballot, well inside the 15 s a skip gives
    await new Promise((res) => setTimeout(res, 10_000));
    const target = (v.players as Array<{ id: string; isAlive?: boolean; alive?: boolean }>).find((p) => (p.isAlive ?? p.alive) !== false && p.id !== v.self.id && p.id !== 'me');
    if (!target) console.log('VIEW', JSON.stringify([v.self, v.players.slice(0, 2)]));
    chosen.set(v.self.id, target!.id);
    await r.fulfill({ json: { ok: true, decision: { kind: 'chat', vi: `tui treo theo ý tui ${v.self.id}`, en: 'x', vote: target!.id } } });
  });
  // I am dead, as when a player skips day after day
  await table(page, ['villager', 'werewolf', 'werewolf', ...villagers(5)], { phase: 'day_voting', round: 2, dead: [0] });
  await page.getByTestId('voting-console-confirm-btn').click();
  const after = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!) as { phase: string; messages: Array<{ text: string }>; aiBrain: { voteHistory: Array<{ votes: Array<{ voterId: string; targetId: string }> }> } });
  const pressed = Date.now();
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 40_000 });
  expect(Date.now() - pressed).toBeLessThan(20_000);
  const s = await after();
  const bots = (await seats(page)).filter((p) => p.id.startsWith('bot_'));
  const cast = s.aiBrain.voteHistory.at(-1)!.votes;
  expect(chosen.size).toBe(bots.length);
  expect(bots.filter((b) => cast.find((v) => v.voterId === b.id)?.targetId === chosen.get(b.id)).length).toBe(bots.length);
  expect(bots.filter((b) => s.messages.some((m) => m.text === `tui treo theo ý tui ${b.id}`)).length).toBe(bots.length);
});

test('a skipped night takes a head that answers in 11 seconds', async ({ page }) => {
  let prey = '';
  const asked = await slowNight(page, 'werewolf', 11_000, (v) => ({ target: (prey = (v.players as Array<{ id: string; roleId?: string }>).find((p) => p.id.startsWith('bot_') && p.id !== v.self.id)!.id) }));
  await table(page, ['villager', 'werewolf', ...villagers(6)], { phase: 'night', round: 2, nightStepIndex: 0 });
  await expect.poll(() => asked.length, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.getByTestId('blindfold-skip-night-btn').click();
  await dawn(page);
  expect((await seats(page)).find((p) => p.id === prey)!.isAlive).toBe(false);
});

// The owner's case: the Couple dead, one Wolf, the Cursed and me left. The Wolf bites the Cursed: over at dawn.
test('a last night that turns the Cursed ends the match: the result screen, and no new day', async ({ page }) => {
  await slowNight(page, 'werewolf', 0, (v) => ({ target: (v.players as Array<{ id: string; name?: string }>).find((p) => p.name?.includes('Gia Đình'))?.id }));
  await table(page, ['villager', 'werewolf', 'cursed', 'cupid', 'villager', ...villagers(3)], { phase: 'night', round: 6, nightStepIndex: 0, dead: [3, 4, 5, 6, 7], pair: [3, 4], names: { 2: 'Gia Đình' } });
  let dayOpened = false;
  await expect
    .poll(
      async () => {
        dayOpened ||= await page.getByTestId('day-discussion-console').isVisible();
        const next = page.getByTestId('gm-announcement-continue-btn');
        if (await next.isVisible()) await next.click().catch(() => {});
        return page.getByTestId('game-over-modal').isVisible();
      },
      { timeout: 60_000 }
    )
    .toBe(true);
  expect(dayOpened).toBe(false);
  await expect(page.getByTestId('game-over-modal')).toContainText(/Ma Sói (đã )?(chiến )?thắng|Phe Sói/i);
});

// As the owner plays on once dead: the day breaks, two heads are already thinking, and the skip comes a second later.
test('a skip at daybreak does not leave two ballots waiting for thoughts still running', async ({ page }) => {
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { ok: true, solo: true, online: true } }));
  const chosen = new Map<string, string>();
  const lines: string[] = [];
  let thinking = 0;
  await page.route('**/api/ai/solo', async (r) => {
    const v = r.request().postDataJSON().view;
    const ballot = v.kind === 'chat' && v.facts?.phase === 'day_voting' && ['vote', 'last'].includes(v.turn?.why);
    if (!ballot) {
      if (v.kind === 'chat' && v.facts?.phase === 'day_discussion') thinking++;
      await new Promise((res) => setTimeout(res, 12_000));
      return r.fulfill({ json: { ok: false } }).catch(() => {});
    }
    await new Promise((res) => setTimeout(res, 9_000));
    const target = (v.players as Array<{ id: string; isAlive?: boolean; alive?: boolean }>).find((p) => (p.isAlive ?? p.alive) !== false && p.id !== v.self.id && p.id.startsWith('bot_'))!.id;
    chosen.set(v.self.id, target);
    const say = v.turn?.say ? `tui treo theo ý tui ${v.self.id}` : '';
    if (say) lines.push(say);
    await r.fulfill({ json: { ok: true, decision: { kind: 'chat', vi: say, en: say, vote: target, ...(say ? {} : { quiet: true }) } } }).catch(() => {});
  });
  await table(page, ['villager', 'werewolf', 'werewolf', ...villagers(5)], { phase: 'day_discussion', round: 2, dead: [0], voteSec: 90 });
  await expect.poll(() => thinking, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1000);
  await page.getByTestId('day-console-go-vote-btn').click();
  await page.getByTestId('voting-console-confirm-btn').click();
  await expect(page.getByTestId('gm-announcement-continue-btn')).toBeVisible({ timeout: 40_000 });
  const s = await page.evaluate(() => JSON.parse(sessionStorage.getItem('werewolf_active_match_v1')!) as { messages: Array<{ text: string }>; aiBrain: { voteHistory: Array<{ votes: Array<{ voterId: string; targetId: string }> }> } });
  const bots = (await seats(page)).filter((p) => p.id.startsWith('bot_'));
  const cast = s.aiBrain.voteHistory.at(-1)!.votes;
  // (a ballot the machine left white is not on record at all, and neither is what a late head chose)
  expect(bots.filter((b) => chosen.has(b.id) && cast.find((v) => v.voterId === b.id)?.targetId === chosen.get(b.id)).length).toBe(bots.length);
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.filter((l) => !s.messages.some((m) => m.text === l))).toEqual([]);
});
