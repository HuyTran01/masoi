// Play with bots: a claim counts for the scripted heads once its line is up, and not while it is only lined up.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { createAIMatchBrain, type AIMatchBrain } from '../game/smartAI.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { BotAiDecision } from '../game/botAi.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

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
