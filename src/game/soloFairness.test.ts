// Solo: scripted bots must not single the player out. The player sits in seat 0, so both "pick the human" and
// "first seat wins a tie" count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSmartBotNightAction, createAIMatchBrain, generateHumanChatResponses, generateScheduledDiscussionBeats } from './smartAI.ts';
import { computeSmartBotDayVotes } from './autoGM.ts';
import type { Player, RoleId } from '../types/game.ts';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const table = (roles: RoleId[]): Player[] =>
  roles.map((roleId, i) => ({ id: `p${i}`, name: `Ghe${i}`, avatar: '', roleId, isAlive: true, isBot: i > 0 }));
const RUNS = 600;
// Seven eligible seats: a fair pick lands on the player about one time in seven.
const fair = (hits: number, total: number, label: string) => {
  assert.ok(total > 100, `${label}: only ${total} picks`);
  assert.ok(hits / total < 0.3, `${label}: the player was picked ${hits}/${total}`);
};

test('a lying Wolf bot does not frame the player first, early or as a counter-claim', () => {
  for (const early of [true, false]) {
    let hits = 0;
    let total = 0;
    for (let s = 0; s < RUNS; s++) {
      const rng = seeded(s + 1);
      const players = table(['villager', 'werewolf', 'werewolf', 'seer', 'villager', 'villager', 'villager', 'villager']);
      const brain = createAIMatchBrain(players, 'twin_seers', 'p0', rng);
      brain.wolfBluffPlan.early = early;
      for (const b of generateScheduledDiscussionBeats(brain, { players, round: 1, lang: 'vi', killedNames: [], rng })) {
        if (b.claimedRole !== 'seer' || b.checkResult !== 'wolf') continue;
        total++;
        if (b.targetId === 'p0') hits++;
      }
    }
    fair(hits, total, early ? 'early claim' : 'counter-claim');
  }
});

test('the vote-history question does not go to the first seat that voted with the crowd', () => {
  let hits = 0;
  let total = 0;
  for (let s = 0; s < RUNS; s++) {
    const rng = seeded(s + 1);
    const players = table(['villager', 'villager', 'villager', 'villager', 'villager', 'villager', 'villager', 'werewolf']);
    const brain = createAIMatchBrain(players, 'classic_deduction', 'p0', rng);
    brain.voteHistory.push({ round: 1, votes: players.map((p) => ({ voterId: p.id, targetId: 'gone' })), lynchedId: 'gone' });
    for (const b of generateScheduledDiscussionBeats(brain, { players, round: 2, lang: 'vi', killedNames: [], rng })) {
      const named = /Ngày 1: (Ghe\d)/.exec(b.text)?.[1];
      if (!named) continue;
      total++;
      if (named === 'Ghe0') hits++;
    }
  }
  fair(hits, total, 'vote history');
});

test('a tie for the poison is not the player by seat number', () => {
  const picked = new Set<string>();
  for (let s = 0; s < 100; s++) {
    const rng = seeded(s + 1);
    const players = table(['villager', 'witch', 'villager', 'werewolf', 'villager', 'villager', 'villager', 'villager']);
    const brain = createAIMatchBrain(players, 'classic_deduction', 'p0', rng);
    brain.publicSuspicion.p0 = 60;
    brain.publicSuspicion.p3 = 60;
    const act = computeSmartBotNightAction(brain, 'witch', players, {}, { round: 2, wolfPupFrenzy: false, humanPlayerId: 'p0', rng });
    picked.add(String(act.witchPoisonTargetId));
  }
  assert.deepEqual([...picked].sort(), ['p0', 'p3']);
});

test('a false Seer claim by the player is answered, and costs no more than a Wolf bot’s false claim', () => {
  const players = table(['villager', 'seer', 'werewolf', 'villager', 'villager']);
  const brain = createAIMatchBrain(players, 'classic_deduction', 'p0', seeded(3));
  const replies = generateHumanChatResponses(brain, 'Tôi là Tiên Tri, soi Ghe2 là sói', players, 1, 'vi', seeded(4));
  assert.ok(replies.some((r) => r.speakerId === 'p1'), 'the real Seer answers');
  assert.ok(brain.publicSuspicion.p0 <= 0, `suspicion on the player: ${brain.publicSuspicion.p0}`);
});

test('a scripted bot that suspects several seats does not always vote the lowest one', () => {
  const signals = { suspectsByVoter: { p3: ['p0', 'p1', 'p2'] }, alliesByVoter: {}, suspectsSilentVoters: [], silentPlayerIds: [], seerClaims: [] };
  for (const role of ['villager', 'werewolf', 'traitor'] as const) {
    const players = table(['villager', 'villager', 'villager', role, 'villager']);
    const picked = new Set<string>();
    for (let i = 0; i < 200; i++) picked.add(computeSmartBotDayVotes(players, [], null, signals).find((v) => v.voterId === 'p3')!.targetId);
    assert.ok(['p0', 'p1', 'p2'].every((id) => picked.has(id)), `${role}: ${[...picked]}`);
  }
});
