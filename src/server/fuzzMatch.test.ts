import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { ROLES } from '../game/roles.ts';
import { checkWinCondition } from '../game/rules.ts';
import { canSeeWolfChat } from '../game/chatChannels.ts';
import type { RoleId } from '../types/game.ts';
import { startPast } from './testGate.ts';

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

const JUNK_IDS = [undefined, '', 'nope', '__proto__', 'constructor', 'campfire_abstain'];
const NIGHT_TYPES = ['wolf_bite', 'wolf_second_bite', 'guard', 'hunter_mark', 'seer_inspect', 'witch_heal', 'witch_poison', 'cupid_link', 'doppelganger_pick', 'confirm_done', 'nope'] as const;

// Illegal / hostile traffic: none of it may throw, and nothing from a dead or unknown actor may be accepted.
function chaosStep(mgr: RealtimeRoomManager, code: string, humanIds: string[], pick: <T>(xs: readonly T[]) => T, rnd: () => number, t: number, seq: number, fail: (m: string) => never) {
  const m = mgr.getMatchState(code)!;
  const anyId = () => (rnd() < 0.7 ? pick(m.players).id : (pick(JUNK_IDS) as string));
  const actor = anyId();
  const who = m.players.find((p) => p.id === actor);
  const dead = !who || !who.isAlive;
  const night = mgr.submitNightAction(code, actor, { actionType: pick(NIGHT_TYPES) as never, targetId: anyId(), secondTargetId: anyId() }, t);
  if (dead && night.ok) fail(`dead/unknown ${actor} night action accepted`);
  const vote = mgr.castVote(code, actor, anyId(), t);
  if (dead && vote.ok) fail(`dead/unknown ${actor} vote accepted`);
  const ready = mgr.submitDayReady(code, actor, rnd() < 0.5, t);
  if (dead && ready.ok) fail(`dead/unknown ${actor} day-ready accepted`);
  if (mgr.advancePhase(code, pick(humanIds), t).ok) fail('host skip accepted online');
  if (startPast(mgr, code, 'h0', { now: t }).ok && m.phase !== 'game_over') fail('restart mid-match accepted');
  mgr.kickParticipant(code, 'h0', anyId());
  mgr.addBot(code, 'h0');
  mgr.fillBots(code, pick(humanIds));
  mgr.postChat(code, { id: `c${seq}`, senderId: actor || 'anon', senderName: 'x', text: rnd() < 0.1 ? 'y'.repeat(2000) : `say-${seq}`, timestamp: t, isGhost: rnd() < 0.4, isWolf: rnd() < 0.4 });
  mgr.updatePlayerPose(code, anyId(), { x: rnd() < 0.5 ? NaN : 1e9, stance: 'ghost' as never, isGhost: rnd() < 0.5 }, t);
  mgr.recordEmote(code, { id: `e${seq}`, playerId: anyId(), emote: 'wave' as never, timestamp: t });
  mgr.recordProp(code, { id: `p${seq}`, propType: 'tomato' as never, fromPlayerId: anyId(), targetPlayerId: anyId(), timestamp: t });
}

// Every participant (and a stranger) gets only what their seat may know.
function checkViews(mgr: RealtimeRoomManager, code: string, t: number, fail: (m: string) => never) {
  const m = mgr.getMatchState(code)!;
  if (m.phase === 'game_over') return;
  for (const id of [...m.players.map((p) => p.id), 'stranger']) {
    const me = m.players.find((p) => p.id === id);
    const room = mgr.getSanitizedRoomForUser(code, id)!;
    const dead = Boolean(me && !me.isAlive);
    const wolf = Boolean(me && isWolfRole(me.roleId));
    for (const c of room.chatMessages) {
      if (c.isGhost && !dead) fail(`ghost chat to ${id}`);
      if (c.isWolf && !canSeeWolfChat(me)) fail(`wolf chat to ${id}`);
    }
    if (dead) continue;
    for (const [pid, role] of Object.entries(room.matchRoles ?? {})) {
      if (pid !== id && !(wolf && isWolfRole(role))) fail(`room.matchRoles: ${id} gets ${pid}=${role}`);
    }
    const v = mgr.getMatchViewForUser(code, id, t)!;
    if (v.ghostNightState) fail(`ghost view to living ${id}`);
    if (v.wolfPackPicks && !wolf) fail(`wolf picks to ${id}`);
    if (v.dyingWolfVictimIds.length && me?.roleId !== 'witch') fail(`dying victims to ${id}`);
    for (const p of v.players) {
      if (p.id === id) continue;
      if (p.roleId !== 'villager' && !(wolf && isWolfRole(p.roleId))) fail(`view: ${id} sees ${p.id}=${p.roleId}`);
      if (p.hunterMarkId != null || p.targetPlayerId != null || p.targetRoleId != null || p.elderLives != null || p.hasUsedPower != null) fail(`view: ${id} sees private flags of ${p.id}`);
      if (p.loverId && me?.roleId !== 'cupid' && p.id !== me?.loverId && p.loverId !== id) fail(`view: ${id} sees lover of ${p.id}`);
    }
  }
}

// Snapshot -> fresh manager (DO cold start / server restart) must give identical state and views.
function restore(mgr: RealtimeRoomManager, code: string, t: number, fail: (m: string) => never): RealtimeRoomManager {
  const next = new RealtimeRoomManager();
  next.importAllSnapshots(JSON.parse(JSON.stringify(mgr.exportAllSnapshots())), t, undefined, { preservePhaseClocks: true });
  for (const p of mgr.getRoom(code)!.participants) if (!p.isBot && p.connected !== false) next.markParticipantConnected(code, p.id);
  const a = mgr.getMatchState(code)!;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(next.getMatchState(code))), JSON.parse(JSON.stringify(a)));
  for (const p of a.players) {
    if (JSON.stringify(next.getMatchViewForUser(code, p.id, t)) !== JSON.stringify(mgr.getMatchViewForUser(code, p.id, t))) fail(`view differs after restore for ${p.id} in ${a.phase}`);
  }
  return next;
}

function runMatchBody(seed: number, balanced = false, chaos = false): void {
  const rnd = prng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  const fail: (msg: string) => never = (msg) => assert.fail(`[seed=${seed}] ${msg}`);

  const n = 4 + Math.floor(rnd() * 13);
  const humans = 1 + Math.floor(rnd() * Math.min(n, 4));
  let mgr = new RealtimeRoomManager();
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
  const started = startPast(mgr, code, 'h0', balanced ? { now: t } : { now: t, customRoles });
  if (!started.ok) fail(`start: ${started.error}`);
  let m = mgr.getMatchState(code)!;
  const deck = JSON.stringify(m.roleDeck);
  let seq = 0;
  let restoredKey = '';
  const gone = new Set<string>(); // humans who quit: seat stays, they send nothing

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

    if (chaos) {
      // Disconnect, reconnect and mid-match quit (seat is kept; the room closes only when no human is left)
      const h = pick(ids);
      if (rnd() < 0.08) mgr.leaveRoom(code, h, { isDisconnect: true, now: t });
      else if (rnd() < 0.08 && !gone.has(h)) mgr.createOrJoinRoom(code, { id: h, name: h, avatar: '🙂', elo: 1000 });
      else if (rnd() < 0.02) {
        mgr.leaveRoom(code, h, { now: t });
        gone.add(h);
        if (!mgr.getRoom(code)) return;
      }
      chaosStep(mgr, code, ids, pick, rnd, t, seq++, fail);
      if ((m.phase as string) === 'game_over') break;
      if (m.players.length !== n || JSON.stringify(m.roleDeck) !== deck) fail('seats or role deck changed');
      if (m.phaseEndsAt < m.phaseStartedAt) fail(`negative clock in ${m.phase}`);
      const living = new Set(m.players.filter((p) => p.isAlive).map((p) => p.id));
      // Behind the night gate the verdict's ballots are still on the table, the hanged one's too.
      if (m.gate?.kind !== 'night' && m.dayVotes.some((v) => !living.has(v.voterId))) fail('dead voter counted');
      checkViews(mgr, code, t, fail);
      const key = `${m.phase}:${m.round}:${m.nightStepIndex}`;
      if (key !== restoredKey) {
        restoredKey = key;
        mgr = restore(mgr, code, t, fail);
        m = mgr.getMatchState(code)!;
      }
    }

    // Humans act randomly
    for (const id of ids.filter((x) => !gone.has(x))) {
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
    const before = mgr.getRoom(code);
    const ticked = mgr.tickRoom(code, t);
    if (ticked.deleted) {
      // Only an abandoned room (no connected human) may be torn down under a running match
      if (!chaos || before?.participants.some((p) => !p.isBot && p.connected !== false)) fail(`room deleted: ${ticked.closedReason}`);
      return;
    }
    // A deadline already in the past after its tick would re-arm the DO alarm in a tight loop (free-plan quota)
    const nextAt = mgr.getNextTickAt(t);
    if (chaos && nextAt !== null && nextAt <= t) {
      mgr.tickRoom(code, t);
      const again = mgr.getNextTickAt(t);
      if (again !== null && again <= t) fail(`alarm hot loop in ${m.phase}: due ${t - again}ms ago`);
    }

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
  // Inv 3: winner matches rules. The quiet draw counts from the public death record, which must miss nobody.
  const deaths = m.publicLog?.deaths ?? [];
  for (const p of m.players) if (!p.isAlive && !deaths.some((d) => d.id === p.id)) fail(`death of ${p.id} not on record`);
  const quietFor = m.gameOverAfter === 'dusk' ? m.round - Math.max(0, ...deaths.map((d) => d.round)) : 0;
  const win = checkWinCondition(m.players, m.pendingLynchedVictimId ?? undefined, { quietRounds: quietFor });
  assert.equal(m.gameResult?.winner, win.winner, `[seed=${seed}] winner mismatch: engine=${m.gameResult?.winner} rules=${win.winner}`);
}

// The engine uses Math.random in many places; seed it per match so a seed is reproducible.
function runMatch(seed: number, balanced = false, chaos = false): void {
  const orig = Math.random;
  Math.random = prng(seed * 7919 + 1 + (Number(process.env.FUZZ_SALT) || 0));
  try {
    runMatchBody(seed, balanced, chaos);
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

// One-off deep run: FUZZ_MATCHES=2000 npx tsx --test src/server/fuzzMatch.test.ts
test('seeded invariant fuzz: hostile input, disconnects, quits and snapshot restore', () => {
  const only = Number(process.env.FUZZ_ONLY_SEED) || 0;
  const count = Number(process.env.FUZZ_MATCHES) || 80;
  for (let seed = only || 1; seed <= (only || count); seed++) {
    try {
      runMatch(seed, seed % 2 === 0, true);
    } catch (e) {
      throw new Error(`[seed=${seed}] ${(e as Error).stack}`);
    }
  }
});

test('bot seats of one fill never share an id, even when clock and dice repeat', () => {
  const { random } = Math;
  const { now } = Date;
  Date.now = () => 1_700_000_000_000;
  Math.random = () => 0.5;
  try {
    const mgr = new RealtimeRoomManager();
    assert.ok(mgr.createOrJoinRoom('DUPID', { id: 'h0', name: 'h0', avatar: '🙂', elo: 1000 }, { villageSize: 20 }).ok);
    assert.ok(mgr.fillBots('DUPID', 'h0').ok);
    const ids = mgr.getRoom('DUPID')!.participants.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length);
  } finally {
    Math.random = random;
    Date.now = now;
  }
});

test('dusk private lines: the Lover dragged down and the Doppelganger heir are told what really happened', () => {
  const mgr = new RealtimeRoomManager();
  const ids = ['h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
  for (const id of ids) assert.ok(mgr.createOrJoinRoom('DUSKS', { id, name: id, avatar: '🙂', elo: 1000 }, { villageSize: 8 }).ok);
  const customRoles: Record<string, RoleId> = { h0: 'villager', h1: 'villager', h2: 'doppelganger', h3: 'cupid', h4: 'werewolf', h5: 'werewolf', h6: 'villager', h7: 'villager' };
  let t = 1_700_000_000_000;
  assert.ok(startPast(mgr, 'DUSKS', 'h0', { now: t, customRoles }).ok);
  const m = () => mgr.getMatchState('DUSKS')!;
  const tick = () => mgr.tickRoom('DUSKS', (t = Math.max(t, m().phaseEndsAt) + 1));
  while (m().phase === 'night') {
    const key = m().nightSchedule[m().nightStepIndex].key;
    if (key === 'cupid') assert.ok(mgr.submitNightAction('DUSKS', 'h3', { actionType: 'cupid_link', targetId: 'h0', secondTargetId: 'h1' }, t).ok);
    if (key === 'doppelganger') assert.ok(mgr.submitNightAction('DUSKS', 'h2', { actionType: 'doppelganger_pick', targetId: 'h1' }, t).ok);
    tick();
  }
  tick(); // talk is over
  assert.equal(m().phase, 'day_voting');
  for (const id of ids) if (id !== 'h0') mgr.castVote('DUSKS', id, 'h0', t);
  tick();
  const notice = (id: string) => mgr.getMatchViewForUser('DUSKS', id, t)!.announcement!.privateNotice!;
  assert.match(notice('h0'), /tại pháp trường/);
  assert.match(notice('h1'), /Tình nhân của bạn bị treo cổ/);
  assert.match(notice('h2'), /vừa qua đời/);
});

test('an enraged pack bites two when the human Wolf only names the bot\'s second choice in the channel', () => {
  const { random } = Math;
  const mgr = new RealtimeRoomManager();
  assert.ok(mgr.createOrJoinRoom('WISH', { id: 'h0', name: 'h0', avatar: '🙂', elo: 1000 }, { villageSize: 8 }).ok);
  assert.ok(mgr.fillBots('WISH', 'h0').ok);
  const ids = mgr.getRoom('WISH')!.participants.map((p) => p.id);
  const customRoles = Object.fromEntries(ids.map((id, i) => [id, (i < 2 ? 'werewolf' : 'villager') as RoleId]));
  let t = 1_700_000_000_000;
  assert.ok(startPast(mgr, 'WISH', 'h0', { now: t, customRoles }).ok);
  const m = mgr.getMatchState('WISH')!;
  m.wolfPupFrenzy = true;
  const second = m.players[3]; // with the dice held at 0 the bot takes seats 3 then 4
  assert.ok(mgr.postChat('WISH', { id: 'w1', senderId: 'h0', senderName: 'h0', text: `cắn ${second.name}`, timestamp: t, isWolf: true }).ok);
  Math.random = () => 0;
  try {
    while (mgr.getMatchState('WISH')!.phase === 'night') mgr.tickRoom('WISH', (t = Math.max(t, mgr.getMatchState('WISH')!.phaseEndsAt) + 1));
  } finally {
    Math.random = random;
  }
  const dead = mgr.getMatchState('WISH')!.players.filter((p) => !p.isAlive).map((p) => p.id);
  assert.equal(dead.length, 2, `dead: ${dead}`);
  assert.ok(dead.includes(second.id));
});
