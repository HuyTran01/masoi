import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { ROLES } from '../game/roles.ts';
import { checkWinCondition } from '../game/rules.ts';
import type { RoleId } from '../types/game.ts';

const isWolfRole = (r: RoleId) => r === 'werewolf' || r === 'wolf_pup';
const MATCHES = 300;
// Random rosters can legitimately drag on (few killers vs many protectors); only a stuck engine runs past this.
const MAX_ROUNDS = Number(process.env.FUZZ_MAX_ROUNDS) || 100;
const MAX_TICKS = 3000;
const ROLE_IDS = Object.keys(ROLES) as RoleId[];

function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runMatchBody(seed: number, balanced = false): void {
  const rnd = prng(seed);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
  const fail = (msg: string) => assert.fail(`[seed=${seed}] ${msg}`);

  const n = 4 + Math.floor(rnd() * 13);
  const humans = 1 + Math.floor(rnd() * Math.min(n, 4));
  const mgr = new RealtimeRoomManager();
  const code = `FZ${seed}`;
  const ids: string[] = [];
  for (let i = 0; i < humans; i++) {
    const id = `h${i}`;
    ids.push(id);
    const r = mgr.createOrJoinRoom(code, { id, name: id, avatar: '🙂', elo: 1000 }, { villageSize: n });
    assert.ok(r.ok, `[seed=${seed}] join`);
  }
  assert.ok(mgr.fillBots(code, 'h0').ok);
  const all = mgr.getRoom(code)!.participants.map((p) => p.id);
  const customRoles: Record<string, RoleId> = {};
  if (!balanced) for (const id of all) customRoles[id] = pick(ROLE_IDS);
  let t = 1_700_000_000_000;
  // balanced: no customRoles, so the engine deals with the real point-balanced generateBalancedRoster
  const started = mgr.startMatch(code, 'h0', balanced ? { now: t } : { now: t, customRoles });
  if (!started.ok) fail(`start: ${started.error}`);
  const m = mgr.getMatchState(code)!;

  const nightDurations = new Map<string, Set<number>>();
  let lastStepKey = '';
  let ticks = 0;
  let lastRound = 0;
  let lastAlive = m.players.length;
  let quietRounds = 0;

  while (m.phase !== 'game_over') {
    if (m.round > lastRound) {
      lastRound = m.round;
      const aliveNow = m.players.filter((p) => p.isAlive).length;
      if (aliveNow < lastAlive) quietRounds = 0;
      else quietRounds++;
      lastAlive = aliveNow;
    }
    if (++ticks > MAX_TICKS || m.round > MAX_ROUNDS) {
      if (process.env.FUZZ_DEBUG) {
        console.log(
          `FUZZ_LONG seed=${seed} round=${m.round} ticks=${ticks} quietRounds=${quietRounds} alive=${lastAlive}/${m.players.length} roster=${m.players
            .map((p) => `${p.roleId}${p.isAlive ? '' : '(x)'}`)
            .join(',')}`
        );
        return;
      }
      fail(`soft-lock: phase=${m.phase} round=${m.round} step=${m.nightStepIndex}`);
    }

    // Inv 5: every night step has the same duration (step 0 may carry extra grace)
    if (m.phase === 'night') {
      const key = `${m.matchId}:${m.round}:${m.nightStepIndex}`;
      if (key !== lastStepKey) {
        lastStepKey = key;
        const step = m.nightSchedule[m.nightStepIndex];
        const d = m.phaseEndsAt - m.phaseStartedAt;
        if (m.nightStepIndex > 0) (nightDurations.get(step.key) ?? nightDurations.set(step.key, new Set()).get(step.key)!).add(d);
        if (m.nightStepIndex > 0 && d !== step.humanDurationSec * 1000) {
          fail(`night step ${step.key} duration ${d} != humanDurationSec`);
        }
      }
    }

    // Inv 1: living non-wolf viewers never see another living player's role
    for (const v of m.players) {
      if (!v.isAlive || isWolfRole(v.roleId) || v.isBot) continue;
      const view = mgr.getMatchViewForUser(code, v.id, t)!;
      for (const p of view.players) {
        if (p.id !== v.id && p.isAlive && p.roleId !== 'villager') {
          fail(`leak: ${v.id}(${v.roleId}) sees ${p.id} as ${p.roleId} in ${m.phase} r${m.round}`);
        }
      }
    }

    // Humans act randomly
    for (const id of ids) {
      const me = m.players.find((p) => p.id === id)!;
      if (!me.isAlive) continue;
      const living = m.players.filter((p) => p.isAlive && p.id !== id);
      const target = living.length ? pick(living).id : undefined;
      if (m.phase === 'night') {
        const types = ['wolf_bite', 'guard', 'hunter_mark', 'seer_inspect', 'witch_heal', 'witch_poison', 'cupid_link', 'doppelganger_pick', 'confirm_done'] as const;
        const actionType = pick([...types]);
        mgr.submitNightAction(code, id, { actionType, targetId: target, secondTargetId: living.length > 1 ? pick(living).id : undefined }, t);
        if (rnd() < 0.5) mgr.submitNightAction(code, id, { actionType: 'confirm_done' }, t);
      } else if (m.phase === 'day_discussion') {
        if (rnd() < 0.5) mgr.submitDayReady(code, id, true, t);
      } else if (m.phase === 'day_voting' && target) {
        mgr.castVote(code, id, rnd() < 0.2 ? 'abstain' : target, t);
      }
    }
    if ((m.phase as string) === 'game_over') break;

    const prevDead = new Set(m.players.filter((p) => !p.isAlive).map((p) => p.id));
    const prevPhase = m.phase;
    const prevDawn = m.pendingDawnNightResult;
    t = Math.max(t, m.phaseEndsAt) + 1;
    mgr.tickRoom(code, t);

    // Inv 4a: night shots only come from hunters who actually died and were not saved
    if (prevPhase === 'night' && m.pendingDawnNightResult !== prevDawn) {
      const saved = new Set(m.pendingDawnNightResult?.savedPlayerIds ?? []);
      for (const s of m.pendingDawnHunterShots ?? []) {
        const h = m.players.find((p) => p.id === s.hunterId)!;
        if (h.isAlive || saved.has(h.id)) fail(`hunter ${h.id} shot while alive/saved`);
      }
    }
    // Inv 4b: lynched hunter takes nobody along (only lynchee + lover may die at dusk)
    if (prevPhase === 'day_voting') {
      if ((m.pendingDuskHunterShots ?? []).length) fail('dusk hunter shot after lynch');
      const victim = m.pendingLynchedVictimId;
      const v = m.players.find((p) => p.id === victim);
      if (v?.roleId === 'hunter') {
        const extra = m.players.filter((p) => !p.isAlive && !prevDead.has(p.id) && p.id !== v.id && p.id !== v.loverId && v.id !== p.loverId);
        if (extra.length) fail(`lynched hunter ${v.id} killed ${extra.map((p) => p.id)}`);
      }
    }
  }

  // Inv 5 (cont.)
  for (const [k, ds] of nightDurations) if (ds.size > 1) fail(`step ${k} duration varies with living/dead actors: ${[...ds]}`);
  // Inv 3: winner matches rules
  const win = checkWinCondition(m.players, m.pendingLynchedVictimId ?? undefined);
  assert.equal(m.gameResult?.winner, win.winner, `[seed=${seed}] winner mismatch: engine=${m.gameResult?.winner} rules=${win.winner}`);
}

// The engine uses Math.random in many places; seed it per match so a seed is reproducible.
function runMatch(seed: number, balanced = false): void {
  const orig = Math.random;
  Math.random = prng(seed * 7919 + 1 + (Number(process.env.FUZZ_SALT) || 0));
  try {
    runMatchBody(seed, balanced);
  } finally {
    Math.random = orig;
  }
}

test('seeded invariant fuzz: 300 online matches', () => {
  const started = Date.now();
  const only = Number(process.env.FUZZ_ONLY_SEED) || 0;
  for (let seed = only || 1; seed <= (only || MATCHES); seed++) runMatch(seed);
  assert.ok(Date.now() - started < 20_000, 'fuzz exceeded 20s budget');
});

test('seeded invariant fuzz: 150 online matches with point-balanced rosters', () => {
  const started = Date.now();
  for (let seed = 1001; seed <= 1150; seed++) runMatch(seed, true);
  assert.ok(Date.now() - started < 20_000, 'balanced fuzz exceeded 20s budget');
});
