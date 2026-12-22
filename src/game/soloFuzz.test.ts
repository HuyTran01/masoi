// Seeded fuzz of the pure Solo pipeline (same call order as App.tsx: bot night steps -> resolve -> mayor -> votes -> lynch).
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDayLynch, checkWinCondition, getDyingWolfVictimsForWitch, resolveNightActions } from './rules.ts';
import { electMayorForVillage, resolveNextMayorIfNeeded, tallyVotesWithMayor, CAMPFIRE_ABSTAIN_ID } from './agrouMechanics.ts';
import { buildAutoGMNightSchedule, buildBotDayDiscussionLines, buildDawnGMAnnouncement, buildDuskGMAnnouncement, computeAutoGMBotNightStepAction, computeSmartBotDayVotes } from './autoGM.ts';
import { createAIMatchBrain, recordBotSeerInspection } from './smartAI.ts';
import { ROLES } from './roles.ts';
import type { NightActions, Player, RoleId } from '../types/game.ts';

const ROLE_IDS = Object.keys(ROLES) as RoleId[];
const MAX_ROUNDS = 100;

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runSolo(seed: number) {
  const rnd = prng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const n = 4 + Math.floor(rnd() * 13);
  let players: Player[] = Array.from({ length: n }, (_, i) => {
    const roleId = pick(ROLE_IDS);
    return { id: `p${i}`, name: `P${i}`, avatar: '🙂', roleId, isAlive: true, isBot: i > 0, elderLives: roleId === 'elder' ? 2 : undefined };
  });
  if (checkWinCondition(players).isOver) return; // random deck that is already decided
  const brain = seed % 2 ? createAIMatchBrain(players, undefined, 'p0') : null;
  let mayorId = electMayorForVillage(players, undefined, rnd);
  let frenzy = false;
  let seal = false;
  const dead = new Set<string>();
  const known: string[] = [];
  const checked: string[] = [];
  const settle = (next: Player[], round: number) => {
    assert.equal(next.length, n);
    for (const p of next) {
      if (dead.has(p.id)) assert.ok(!p.isAlive, `${p.id} came back to life in r${round}`);
      if (!p.isAlive) dead.add(p.id);
    }
    players = next;
    if (mayorId) mayorId = resolveNextMayorIfNeeded(players, mayorId, rnd).nextMayorId;
    if (mayorId) assert.ok(players.find((p) => p.id === mayorId)?.isAlive, 'dead mayor');
  };

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const alive = () => players.filter((p) => p.isAlive);
    let actions: NightActions = {};
    for (const step of buildAutoGMNightSchedule(players, round, undefined, 'p0')) {
      const act = computeAutoGMBotNightStepAction(step.key, players, actions, { round, wolfPupFrenzy: frenzy, humanPlayerId: 'p0', knownWolfIdsByBotSeer: known, checkedIdsByBotSeer: checked, brain });
      for (const [k, v] of Object.entries(act)) {
        for (const id of [v].flat()) if (typeof id === 'string') assert.ok(alive().some((p) => p.id === id), `r${round} ${k} targets dead/unknown ${id}`);
      }
      if (act.guardTargetId) assert.ok(!players.find((p) => p.id === act.guardTargetId)!.protectedLastNight, 'bot guard repeats target');
      if (act.witchHealTargetId) assert.ok(getDyingWolfVictimsForWitch(players, actions, frenzy).includes(act.witchHealTargetId), 'bot heals someone who is not dying');
      actions = { ...actions, ...act };
    }
    const night = resolveNightActions(players, actions, { wolfPupTriggered: frenzy, roundNumber: round, elderSealActive: seal });
    const seer = night.result.seerInspection;
    if (seer) {
      checked.push(seer.playerId);
      if (seer.isWerewolf) known.push(seer.playerId);
      const bot = night.updatedPlayers.find((p) => p.roleId === 'seer' && p.isBot && p.isAlive);
      if (brain && bot) recordBotSeerInspection(brain, bot.id, seer.playerId, seer.isWerewolf);
    }
    const before = players;
    settle(night.updatedPlayers, round);
    frenzy = Boolean(night.result.wolfPupTriggeredNextNight);
    buildDawnGMAnnouncement({ round, beforePlayers: before, afterPlayers: players, nightKilledIds: night.result.killedPlayerIds, hunterShots: night.result.hunterShots, humanPlayerId: 'p0', lang: 'vi' });
    if (checkWinCondition(players).isOver) return;

    buildBotDayDiscussionLines(players, before.filter((p) => p.isAlive && dead.has(p.id)).map((p) => p.name), 'vi', seer, round);
    const human = players[0];
    const others = alive().filter((p) => p.id !== 'p0');
    const humanTarget = human.isAlive && others.length ? (rnd() < 0.15 ? CAMPFIRE_ABSTAIN_ID : pick(others).id) : null;
    const bots = computeSmartBotDayVotes(players, known, humanTarget, null, brain, { mayorId, round });
    for (const v of bots) {
      assert.ok(alive().some((p) => p.id === v.voterId), `dead voter ${v.voterId}`);
      if (v.targetId && v.targetId !== CAMPFIRE_ABSTAIN_ID) assert.ok(v.targetId !== v.voterId && alive().some((p) => p.id === v.targetId), `bad vote ${v.voterId}->${v.targetId}`);
    }
    const tally = tallyVotesWithMayor(humanTarget ? [...bots, { voterId: 'p0', targetId: humanTarget }] : bots, mayorId);
    const victim = tally.targetId ? players.find((p) => p.id === tally.targetId) : undefined;
    if (!victim) continue;
    const beforeDusk = players;
    const lynch = applyDayLynch(players, victim.id, { elderSealActive: seal });
    seal ||= lynch.elderLynchedPenalty;
    frenzy ||= Boolean(lynch.wolfPupTriggeredNextNight);
    settle(lynch.updatedPlayers, round);
    buildDuskGMAnnouncement({ round, beforePlayers: beforeDusk, afterPlayers: players, lynchedVictim: victim, voteCounts: tally.counts, isTie: false, humanPlayerId: 'p0', lang: 'vi' });
    if (checkWinCondition(players, victim.id).isOver) return;
  }
  // Random decks with few killers can drag on; a long game is reported, a stuck pipeline cannot happen in a bounded loop.
  if (process.env.FUZZ_DEBUG) console.log(`SOLO_LONG seed=${seed} ${players.map((p) => p.id + ':' + p.roleId + (p.isAlive ? '' : '(x)') + (p.loverId ? '<3' + p.loverId : '') + (p.isBot ? '' : '[H]')).join()} ${brain ? 'brain' : 'nobrain'}`);
  assert.ok(players.some((p) => !p.isAlive), `[seed=${seed}] ${MAX_ROUNDS} rounds with nobody dying`);
}

// One-off deep run: FUZZ_MATCHES=3000 npx tsx --test src/game/soloFuzz.test.ts
test('seeded invariant fuzz: solo pipeline', () => {
  const only = Number(process.env.FUZZ_ONLY_SEED) || 0;
  const count = Number(process.env.FUZZ_MATCHES) || 500;
  const orig = Math.random;
  try {
    for (let seed = only || 1; seed <= (only || count); seed++) {
      Math.random = prng(seed * 31 + 7);
      try {
        runSolo(seed);
      } catch (e) {
        assert.fail(`[seed=${seed}] ${(e as Error).stack}`);
      }
    }
  } finally {
    Math.random = orig;
  }
});
