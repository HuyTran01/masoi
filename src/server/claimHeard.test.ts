// Play with bots: a claim counts for the scripted heads once its line is up, and not while it is only lined up.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { createAIMatchBrain, generateScheduledDiscussionBeats, type AIMatchBrain } from '../game/smartAI.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { BotAiDecision } from '../game/botAi.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const CAST: Array<[string, string]> = [['Cyan', 'villager'], ['Bảo Trâm', 'seer'], ['Minh Khôi', 'werewolf'], ['Gia Bảo', 'villager'], ['Lan Anh', 'villager'], ['Tuấn Kiệt', 'witch']];

/** One Solo day in which the bot Seer is due to claim; the model takes `slow` ms. */
async function day(checked: number, result: 'wolf' | 'good', slow: number, run: (t: { brain: AIMatchBrain; claimed: () => boolean; ticks: (ms: number) => Promise<void>; phase: (p: string) => void; ballots: (b: AIMatchBrain) => string }) => Promise<void>) {
  const real = globalThis.fetch;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ solo: true }) })) as never;
    await refreshSoloAi(true);
    const players = CAST.map(([name, roleId], i) => ({ id: `p${i}`, name, roleId: roleId as RoleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
    const brain = createAIMatchBrain(players, 'random_dramatic', 'p0');
    const target = players[checked].id;
    brain.seerChecksByBot = { p1: { [target]: result } };
    brain.publicClaims.push({ speakerId: 'p1', claimedRole: 'seer', round: 2, targetId: target, checkResult: result, unheard: true });
    const messages: ChatMessage[] = [];
    const minds = emptyMinds();
    let phase = 'day_discussion';
    const table = createSoloTable({
      matchId: () => 1, round: () => 2, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages, votes: () => [],
      brain: () => brain, mayorId: () => null, mem: () => undefined, dayStartedAt: () => 1_700_000_000_000, endsAt: () => 0, minds: () => minds,
      post: (msg) => void messages.push(msg), vote: () => true, replyNth: () => 0, act: () => {},
      ask: (view) => new Promise<BotAiDecision | null>((r) => setTimeout(() => r(null), view.kind === 'chat' ? slow : 0)),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    table.seeds([{ delayMs: 500, speakerId: 'p1', speakerName: 'Bảo Trâm', text: '', claimedRole: 'seer', targetId: target, checkResult: result } as never], 0);
    await run({
      brain,
      claimed: () => messages.some((m) => m.senderId === 'p1' && /^bot_(claim|seed)/.test(m.id)),
      async ticks(ms) {
        for (let at = 0; at < ms; at += 500) {
          table.tick();
          await flush();
          mock.timers.tick(500);
        }
        await flush();
      },
      phase: (p) => void (phase = p),
      ballots(b) {
        const was = Math.random;
        const out: string[] = [];
        for (let i = 0; i < 40; i++) {
          let s = i * 7919 + 1;
          Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
          out.push(computeSmartBotDayVotes(players, [], null, null, structuredClone(b), { currentVotes: [], round: 2 }).map((v) => v.targetId).join());
        }
        Math.random = was;
        return out.join(';');
      },
    });
  } finally {
    globalThis.fetch = (async () => ({ ok: false })) as never;
    await refreshSoloAi(true);
    globalThis.fetch = real;
    mock.timers.reset();
  }
}

// a caught Wolf is claimed by the table's own turn, a cleared seat is written by soloTable itself: both paths
for (const [path, checked, result] of [['a Wolf caught', 2, 'wolf'], ['the player named a Wolf', 0, 'wolf'], ['a seat cleared', 3, 'good']] as const) {
  test(`${path}: the day closes before the line is up, and nobody has heard the claim`, () =>
    day(checked, result, 6000, async (t) => {
      const never = structuredClone(t.brain);
      await t.ticks(2000);
      assert.equal(t.claimed(), false);
      // the player has gone on to the ballot: a claim still being written moves none
      t.phase('day_voting');
      assert.equal(t.ballots(t.brain), t.ballots(never), 'a ballot changed for words nobody has read');
      t.phase('night');
      await t.ticks(20_000);
      assert.equal(t.claimed(), false);
      assert.deepEqual([t.brain.publicSuspicion, t.brain.spokenCounts], [never.publicSuspicion, never.spokenCounts]);
      assert.equal(t.brain.publicClaims[0].unheard, true);
    }));

  test(`${path}: a line that is up is heard once, and stays heard after a reload`, () =>
    day(checked, result, 300, async (t) => {
      const before = { suspicion: t.brain.publicSuspicion[`p${checked}`] ?? 0, spoken: t.brain.spokenCounts.p1 ?? 0 };
      await t.ticks(30_000);
      assert.equal(t.claimed(), true);
      const saved = JSON.parse(JSON.stringify(t.brain)) as AIMatchBrain;
      assert.equal(saved.publicClaims[0].unheard, undefined);
      assert.equal(saved.spokenCounts.p1, before.spoken + 1);
      assert.ok(result === 'wolf' ? saved.publicSuspicion[`p${checked}`] > before.suspicion : saved.publicSuspicion[`p${checked}`] < before.suspicion);
    }));
}

/**
 * A day as App starts it: the script's beats go to the table. The Seer is Bảo Trâm (or Gia Bảo once swapped);
 * `muted`: its claim is lined up far beyond the day, so it never gets to the chat.
 */
async function morning(o: { muted: boolean; swapped?: boolean; good?: boolean; late?: boolean; reload?: boolean }) {
  const real = globalThis.fetch;
  const random = Math.random;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const seeded = (seed: number) => {
    let s = seed * 7919 + 1;
    Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
  };
  try {
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ solo: true }) })) as never;
    await refreshSoloAi(true);
    seeded(5);
    const roles = ['villager', 'seer', 'werewolf', 'villager', 'villager', 'werewolf'];
    if (o.swapped) [roles[1], roles[3]] = [roles[3], roles[1]];
    const players = CAST.map(([name], i) => ({ id: `p${i}`, name, roleId: roles[i] as RoleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
    let brain = createAIMatchBrain(players, 'random_dramatic', 'p0');
    Object.assign(brain, { activeStoryline: 'twin_seers', wolfBluffPlan: { ...brain.wolfBluffPlan, bluffWolfId: 'p2', early: false }, publicSuspicion: {} });
    const seerId = o.swapped ? 'p3' : 'p1';
    brain.seerChecksByBot = { [seerId]: o.good ? { p4: 'good' } : { p2: 'wolf' } };
    const beats = generateScheduledDiscussionBeats(brain, { players, round: 2, lang: 'vi', killedNames: [], rng: Math.random, dayDiscussSec: 90 });
    const messages: ChatMessage[] = [];
    let minds = emptyMinds();
    let phase = 'day_discussion';
    const open = () => createSoloTable({
      matchId: () => 1, round: () => 2, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages, votes: () => [],
      brain: () => brain, mayorId: () => null, mem: () => undefined, dayStartedAt: () => 1_700_000_000_000, endsAt: () => 0, minds: () => minds,
      post: (msg) => void messages.push(msg), vote: () => true, replyNth: () => 0, act: () => {},
      // the Wolf gets words of its own: two ready-made claims can draw the same line, and the second is then not said
      ask: async (view) => (view.kind === 'chat' && view.self.id === 'p2' ? { kind: 'chat', vi: 't mới là tiên tri, Trâm là sói' } : null),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    let table = open();
    // late: the Seer's claim comes long after the counter-claim was due
    const when = o.muted ? 600_000 : o.late ? 40_000 : 0;
    table.seeds(beats.map((b) => (when && b.speakerId === seerId ? { ...b, delayMs: when } : b)), 0);
    for (let at = 0; at < 90_000; at += 500) {
      if (o.reload && at === 20_000) [minds, brain, table] = [JSON.parse(JSON.stringify(minds)), JSON.parse(JSON.stringify(brain)), open()];
      table.tick();
      await flush();
      mock.timers.tick(500);
    }
    const ballots: string[] = [];
    for (let i = 0; i < 40; i++) {
      seeded(i);
      const votes = computeSmartBotDayVotes(players, [], null, null, structuredClone(brain), { currentVotes: [], round: 2 });
      ballots.push(votes.filter((v) => v.voterId !== 'p1' && v.voterId !== 'p3').map((v) => v.targetId).join());
    }
    const claims = messages.filter((m) => /^bot_(claim|seed)/.test(m.id));
    const during = { beats, claims, ballots, suspicion: { ...brain.publicSuspicion } };
    phase = 'night';
    table.tick();
    return { ...during, brain, due: minds.due ?? [] };
  } finally {
    Math.random = random;
    globalThis.fetch = (async () => ({ ok: false })) as never;
    await refreshSoloAi(true);
    globalThis.fetch = real;
    mock.timers.reset();
  }
}

test('no Wolf answers a claim that never reached the chat, and it leaves no trace', async () => {
  const day = await morning({ muted: true });
  assert.ok(day.beats.some((b) => b.speakerId === 'p2' && b.answers === 'p1' && b.targetId === 'p1'), 'the script has the counter-claim lined up');
  assert.deepEqual(day.claims.map((m) => m.text), []);
  assert.deepEqual(day.suspicion, {});
  assert.equal(day.brain.publicClaims.some((c) => c.speakerId === 'p2'), false);
  assert.equal(day.brain.wolfBluffPlan.hasClaimed, false, 'the pack may weigh a claim again tomorrow');
  assert.equal(day.due.some((w) => w.after), false);
});

for (const [what, o] of [['a Wolf caught', {}], ['a seat cleared', { good: true }], ['late', { late: true }], ['late, a reload in between', { late: true, reload: true }]] as const) {
  test(`a claim that is up (${what}) is answered, some seconds later`, async () => {
    const day = await morning({ muted: false, ...o });
    const [first, second] = [day.claims.find((m) => m.senderId === 'p1'), day.claims.find((m) => m.senderId === 'p2')];
    assert.ok(first && second, JSON.stringify(day.claims.map((m) => m.senderId)));
    assert.ok(second.timestamp - first.timestamp >= 3000, `${second.timestamp - first.timestamp} ms`);
    assert.equal(day.brain.wolfBluffPlan.hasClaimed, true);
  });
}

test('with nothing posted, moving the Seer to another seat changes no ballot and no line', async () => {
  const [here, there] = [await morning({ muted: true }), await morning({ muted: true, swapped: true })];
  assert.deepEqual([here.claims, there.claims], [[], []]);
  assert.deepEqual(here.ballots, there.ballots);
  assert.deepEqual(here.suspicion, there.suspicion);
});
