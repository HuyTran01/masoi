import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { GATE_HUSH_MS } from './onlineMatchEngine.ts';
import { CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics.ts';
import type { RoleId } from '../types/game.ts';

const T0 = 1_800_000_000_000;
const HUMANS = ['a', 'b', 'c'];

/** a, b, c are people; three bots. `a` is the wolf unless the roles say otherwise. */
function table(roles: Partial<Record<string, RoleId>> = {}) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  for (const id of HUMANS) mgr.createOrJoinRoom('GATE', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6, timerConfig: { nightActionSec: 20, dayDiscussSec: 40, dayVoteSec: 30 } });
  mgr.fillBots('GATE', 'a');
  const customRoles = Object.fromEntries(mgr.getRoom('GATE')!.participants.map((p) => [p.id, roles[p.id] ?? (p.id === 'a' ? 'werewolf' : 'villager')] as [string, RoleId]));
  assert.ok(mgr.startMatch('GATE', 'a', { now: T0, customRoles }).ok);
  const m = () => mgr.getMatchState('GATE')!;
  const view = (id: string, at = T0) => mgr.getMatchViewForUser('GATE', id, at)!;
  const press = (id: string, at: number, kind: string = m().gate?.kind ?? 'none', round = m().round) => {
    const res = mgr.submitGateReady('GATE', id, kind, round, at);
    assert.ok(res.ok);
    return res.ok && res.changed;
  };
  /** Lets every clock run out until the wanted gate is waiting. */
  const until = (kind: 'night' | 'talk') => {
    let at = m().phaseStartedAt;
    for (let i = 0; i < 30 && m().gate?.kind !== kind; i++) {
      assert.notEqual(m().phase, 'game_over');
      at = m().phaseEndsAt + 1;
      mgr.tickRoom('GATE', at);
    }
    assert.equal(m().gate?.kind, kind);
    return at;
  };
  return { mgr, m, view, press, until };
}

test('start gate: night 1 waits for every person, then gets no extra time', () => {
  const { mgr, m, view, press } = table({ b: 'seer' });
  assert.equal(m().gate?.kind, 'start');
  assert.equal(m().phaseEndsAt, T0 + 30_000);
  assert.equal(mgr.getNextTickAt(T0), T0 + 30_000, 'the alarm opens it');
  assert.equal(view('a').currentNightStep, null);
  assert.equal(view('a').isMyNightTurn, false);
  assert.deepEqual(view('a').gate, { kind: 'start', ready: 0, total: 3, mine: false }, 'no names at the start');
  assert.equal(mgr.submitNightAction('GATE', 'a', { actionType: 'confirm_done' }, T0 + 1).ok, false);
  assert.deepEqual(m().nightActions, {}, 'no bot has played its turn either');

  assert.equal(press('a', T0 + 1000), true);
  assert.equal(press('a', T0 + 1100), false, 'twice');
  assert.equal(press('outsider', T0 + 1200), false);
  assert.equal(press('bot_1', T0 + 1200), false);
  assert.equal(press('b', T0 + 1300, 'night'), false, 'wrong gate');
  assert.equal(press('b', T0 + 1300, 'start', 2), false, 'wrong round');
  assert.equal(view('b').gate?.ready, 1);
  press('b', T0 + 2000);
  press('c', T0 + 3000);
  assert.equal(m().gate, null);
  assert.equal(m().phaseStartedAt, T0 + 3000);
  assert.equal(m().phaseEndsAt - m().phaseStartedAt, m().nightSchedule[0].humanDurationSec * 1000);
  assert.ok(view('a', T0 + 3000).currentNightStep);
  assert.equal(press('a', T0 + 3100, 'start'), false, 'closed');
});

test('start gate: opens at its deadline for a client that never presses (old build, phone left on a table)', () => {
  const { mgr, m, press } = table();
  press('a', T0 + 1000);
  mgr.tickRoom('GATE', T0 + 29_999);
  assert.equal(m().gate?.kind, 'start');
  mgr.tickRoom('GATE', T0 + 30_000);
  assert.equal(m().gate, null);
  assert.equal(m().nightStepIndex, 0);
});

test('a person who just dropped is waited for a few seconds, then not at all', () => {
  const { mgr, m, view, press } = table();
  press('a', T0 + 1000);
  press('b', T0 + 1000);
  mgr.leaveRoom('GATE', 'c', { isDisconnect: true, now: T0 + 2000 });
  assert.equal(view('a').gate?.total, 2);
  mgr.tickRoom('GATE', T0 + 5000);
  assert.equal(m().gate?.kind, 'start');
  assert.equal(mgr.getNextTickAt(T0 + 5000), T0 + 12_000);
  mgr.tickRoom('GATE', T0 + 12_000);
  assert.equal(m().gate, null);
});

test('night gate: still day, ballots closed, the verdict shown; night starts when the living have read', () => {
  const { mgr, m, view, press, until } = table({ a: 'werewolf' });
  let at = until('talk');
  for (const id of HUMANS) if (m().players.find((p) => p.id === id)!.isAlive) press(id, at + GATE_HUSH_MS);
  at = m().phaseEndsAt + 1;
  mgr.tickRoom('GATE', at); // discussion -> vote
  const living = m().players.filter((p) => p.isAlive);
  const victim = living.find((p) => p.isBot && p.roleId !== 'werewolf')!.id;
  for (const p of living) if (!p.isBot) assert.ok(mgr.castVote('GATE', p.id, victim, at + 1).ok);
  m().botVotePlan = [];
  at = m().phaseEndsAt + 1;
  mgr.tickRoom('GATE', at);

  assert.equal(m().phase, 'day_voting');
  assert.equal(m().gate?.kind, 'night');
  assert.equal(m().phaseEndsAt, at + 60_000);
  const waited = m().players.filter((p) => !p.isBot && p.isAlive).map((p) => p.id);
  const v = view(waited[0], at);
  assert.equal(v.announcement?.kind, 'dusk');
  assert.equal(v.currentNightStep, null);
  assert.deepEqual(v.gate?.waitingIds, waited);
  assert.equal(mgr.castVote('GATE', waited[0], CAMPFIRE_ABSTAIN_ID, at + 5).ok, false, 'ballots are locked');
  assert.ok(mgr.postChat('GATE', { id: 'x1', senderId: waited[0], senderName: 'A', text: 'hm', timestamp: at + 5 }).ok, 'the village still talks');

  const round = m().round;
  const dead = m().players.find((p) => !p.isAlive && !p.isBot);
  if (dead) assert.equal(press(dead.id, at + 6), false, 'the dead are not waited for');
  for (const id of waited) press(id, at + 1000);
  assert.equal(m().phase, 'night');
  assert.equal(m().round, round + 1);
  assert.equal(m().dayVotes.length, 0);
  assert.equal(m().phaseEndsAt - m().phaseStartedAt, m().nightSchedule[0].humanDurationSec * 1000, 'no extra time');
});

test('talk gate: the discussion clock starts only when it opens; an early vote-ready is not counted', () => {
  const { mgr, m, press, until } = table();
  const at = until('talk');
  assert.equal(m().phase, 'day_discussion');
  assert.equal(m().phaseEndsAt, at + 30_000);
  const living = m().players.filter((p) => !p.isBot && p.isAlive).map((p) => p.id);
  for (const id of living) assert.ok(mgr.submitDayReady('GATE', id, true, at + 10).ok);
  assert.equal(m().phase, 'day_discussion');
  assert.deepEqual(m().dayReadyByPlayer, {});
  assert.equal(mgr.getNextTickAt(at), at + GATE_HUSH_MS, 'the alarm ends the hush');
  const version = () => mgr.getRoom('GATE')!.version;
  const before = version();
  for (const id of living) press(id, at + 4000);
  assert.equal(version(), before, 'nothing moves for the others');
  assert.equal(m().gate?.kind, 'talk', 'all ready, still hushed');
  assert.deepEqual(mgr.getMatchViewForUser('GATE', living[0], at + 4000)!.gate, { kind: 'talk', mine: true });
  mgr.tickRoom('GATE', at + GATE_HUSH_MS - 1);
  assert.equal(m().gate?.kind, 'talk');
  mgr.tickRoom('GATE', at + GATE_HUSH_MS);
  assert.equal(m().gate, null);
  assert.equal(m().phaseEndsAt, at + GATE_HUSH_MS + 40_000);
});

test('talk gate: after the hush the counts show, never the seats; with nobody to wait for it still lasts the hush', () => {
  const { mgr, m, view, press, until } = table();
  const at = until('talk');
  const living = m().players.filter((p) => !p.isBot && p.isAlive).map((p) => p.id);
  press(living[0], at + 1000);
  mgr.tickRoom('GATE', at + GATE_HUSH_MS);
  assert.deepEqual(view(living[0], at + GATE_HUSH_MS).gate, { kind: 'talk', mine: true, ready: 1, total: living.length });
  for (const id of living.slice(1)) press(id, at + GATE_HUSH_MS + 1);
  assert.equal(m().gate, null);

  const empty = table();
  const dawn = empty.until('talk');
  for (const p of empty.m().players) if (!p.isBot) p.isAlive = false;
  empty.mgr.tickRoom('GATE', dawn + GATE_HUSH_MS - 1);
  assert.equal(empty.m().gate?.kind, 'talk');
  empty.mgr.tickRoom('GATE', dawn + GATE_HUSH_MS);
  assert.equal(empty.m().gate, null);
});

test('night gate with a Doppelganger dealt: hushed, and no seats named', () => {
  const { mgr, m, view, press, until } = table({ b: 'doppelganger' });
  let at = until('talk');
  for (const id of HUMANS) if (m().players.find((p) => p.id === id)!.isAlive) press(id, at + GATE_HUSH_MS);
  at = until('night');
  assert.equal(m().gate?.hushUntil, at + GATE_HUSH_MS);
  const waited = m().players.filter((p) => !p.isBot && p.isAlive).map((p) => p.id);
  assert.deepEqual(view(waited[0], at).gate, { kind: 'night', mine: false });
  for (const id of waited) press(id, at + 2000);
  assert.equal(m().gate?.kind, 'night');
  mgr.tickRoom('GATE', at + GATE_HUSH_MS);
  assert.equal(m().phase, 'night');
});

test('a room that sleeps in the middle of a gate wakes up with it', () => {
  const { mgr, press } = table();
  press('a', T0 + 1000);
  const woke = new RealtimeRoomManager();
  woke.importAllSnapshots(mgr.exportAllSnapshots(), T0 + 8000, T0 + 2000, { preservePhaseClocks: true });
  for (const id of HUMANS) woke.markParticipantConnected('GATE', id);
  assert.deepEqual(woke.getMatchState('GATE')!.gate, { kind: 'start', ready: { a: true } });
  assert.equal(woke.getNextTickAt(T0 + 8000), T0 + 30_000);
  woke.tickRoom('GATE', T0 + 30_000);
  assert.equal(woke.getMatchState('GATE')!.gate, null);
});

/** What a villager's socket gets from the dawn until the talk gate opens; the two Wolves press 8 s after everyone. */
async function hushFrames(wolvesArePeople: boolean) {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const flush = () => new Promise((r) => setTimeout(r, 15));
  const got: Array<{ at: number; type: string; gate?: unknown; phase?: unknown }> = [];
  const ids = ['w1', 'w2', 'v1', 'v2'];
  const send: Record<string, (msg: object) => Promise<unknown>> = {};
  for (const [i, id] of ids.entries()) {
    const sock: CoreSocket = {
      readyState: WS_OPEN,
      close() {},
      send(raw: string) {
        const m = JSON.parse(raw);
        if (id === 'v1') got.push({ at: Date.now(), type: m.type, gate: m.view?.gate, phase: m.view?.phase });
      },
    };
    const h = core.onConnection(sock, `10.0.0.${i + 1}`);
    send[id] = async (msg) => {
      await h.onMessage(JSON.stringify({ code: 'HUSH', ...msg }));
      await flush();
    };
    await send[id]({ type: 'room:join', user: { id, name: id, avatar: '🙂' }, villageSize: 8 });
  }
  const mgr = core.roomManager;
  mgr.fillBots('HUSH', 'w1');
  const bots = mgr.getRoom('HUSH')!.participants.filter((p) => p.isBot).map((p) => p.id);
  const wolves = wolvesArePeople ? ['w1', 'w2'] : [bots[0], bots[1]];
  const customRoles = Object.fromEntries([...ids, ...bots].map((id) => [id, wolves.includes(id) ? 'werewolf' : 'villager'] as [string, RoleId]));
  assert.ok(mgr.startMatch('HUSH', 'w1', { now: T0, customRoles }).ok);
  const m = () => mgr.getMatchState('HUSH')!;
  const press = (id: string) => send[id]({ type: 'room:gate_ready', gate: m().gate!.kind, round: m().round });
  for (const id of ids) await press(id);
  assert.equal(m().gate, null);
  let at = T0;
  while (m().phase === 'night') {
    Object.assign(m().nightActions, { wolfTargetId: bots[2] });
    at = m().phaseEndsAt + 1;
    mock.timers.setTime(at);
    got.length = 0;
    await core.tick(at);
    await flush();
  }
  assert.equal(m().gate?.kind, 'talk');
  for (let second = 1; m().gate && second <= 30; second++) {
    mock.timers.setTime(at + second * 1000);
    if (second === 1) for (const id of ['v1', 'v2']) await press(id);
    if (second === 9) for (const id of ['w1', 'w2']) await press(id);
    await core.tick(at + second * 1000);
    await flush();
  }
  mock.timers.reset();
  return got.map((f) => ({ ...f, at: f.at - at }));
}

test('talk gate on the wire: a villager gets the same frames whether the Wolves are people or bots', async () => {
  const people = await hushFrames(true);
  const robots = await hushFrames(false);
  assert.deepEqual(people, robots);
  const hushed = people.filter((f) => f.at < GATE_HUSH_MS && f.type === 'room:match_state');
  assert.deepEqual(hushed.map((f) => [f.at, f.gate]), [
    [0, { kind: 'talk', mine: false }],
    [1000, { kind: 'talk', mine: true }], // the answer to the villager's own press
  ]);
  assert.equal(people.at(-1)!.at, GATE_HUSH_MS, 'the gate opens when the hush ends, not before');
});
