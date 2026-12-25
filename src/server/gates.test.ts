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
  delete m().idle; // running the clocks out marked everybody away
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

/** `c` lets the start gate run out; everybody else presses. Leaves night 1 running. */
function idleAtStart(roles: Partial<Record<string, RoleId>> = {}) {
  const t = table(roles);
  t.press('a', T0 + 1000);
  t.press('b', T0 + 1000);
  t.mgr.tickRoom('GATE', T0 + 30_000);
  assert.deepEqual(t.m().idle, { c: true });
  return t;
}

test('away: only a connected living player who let the gate run out is marked, and only they are told', () => {
  const { mgr, m, view, press } = table();
  press('a', T0 + 1000);
  mgr.leaveRoom('GATE', 'b', { isDisconnect: true, now: T0 + 2000 });
  mgr.tickRoom('GATE', T0 + 30_000);
  assert.deepEqual(m().idle, { c: true }, 'the dropped one stays under the drop rules');
  assert.equal(view('c', T0 + 30_000).idle, true);
  assert.equal('idle' in view('a', T0 + 30_000), false);
  assert.equal(idleAtStart({ c: 'werewolf', a: 'villager' }).m().idle?.c, true, 'whatever the role');
});

test('away: the talk and night gates open without them, after the same hush', () => {
  const { mgr, m, press, until, view } = idleAtStart();
  const at = until('talk');
  press('a', at + 100);
  press('b', at + 200);
  assert.equal(m().gate?.kind, 'talk', 'the hush holds');
  assert.equal(view('a', at + 200).gate?.total, undefined);
  assert.equal(mgr.getNextTickAt(at + 200), at + GATE_HUSH_MS);
  mgr.tickRoom('GATE', at + GATE_HUSH_MS);
  assert.equal(m().gate, null);

  const dusk = until('night');
  assert.deepEqual(view('a', dusk).gate?.waitingIds?.sort(), ['a', 'b'].filter((id) => m().players.find((p) => p.id === id)!.isAlive));
  press('a', dusk + 100);
  press('b', dusk + 200);
  assert.equal(m().gate, null);
});

test('away: the vote is asked for and closed without them, their ballot blank', () => {
  const { mgr, m, press, until, view } = idleAtStart();
  const at = until('talk');
  press('a', at + GATE_HUSH_MS);
  press('b', at + GATE_HUSH_MS);
  const day = at + GATE_HUSH_MS + 100;
  assert.equal(view('a', day).dayReadyRequiredCount, 2);
  assert.ok(mgr.submitDayReady('GATE', 'a', true, day).ok);
  assert.ok(mgr.submitDayReady('GATE', 'b', true, day).ok);
  assert.equal(m().phase, 'day_voting');
  assert.ok(mgr.castVote('GATE', 'a', 'b', day + 100).ok);
  assert.ok(mgr.castVote('GATE', 'b', 'a', day + 100).ok);
  const ends = m().phaseEndsAt;
  for (let t = day + 1000; t < ends && m().phase === 'day_voting' && !m().gate; t += 1000) mgr.tickRoom('GATE', t);
  assert.ok(m().phaseEndsAt < ends || m().gate || m().phase !== 'day_voting', 'closed early');
  assert.deepEqual(m().publicLog!.rounds.at(-1)!.votes.filter((v) => v.voterId === 'c' && v.targetId !== CAMPFIRE_ABSTAIN_ID), [], 'blank, or nothing');
});

const touches: Array<[string, (t: ReturnType<typeof table>, at: number) => void]> = [
  ['the here message', (t) => void t.mgr.markHere('GATE', 'c')],
  // refused at night like any living player's line: it still says they are there
  ['a chat line', (t, at) => void t.mgr.postChat('GATE', { id: 'm1', senderId: 'c', senderName: 'C', text: 'đây', timestamp: at })],
  ['an emote', (t, at) => void t.mgr.recordEmote('GATE', { id: 'e1', playerId: 'c', emote: 'wave', timestamp: at })],
  ['a thrown prop', (t, at) => void t.mgr.recordProp('GATE', { id: 'p1', fromPlayerId: 'c', toPlayerId: 'a', propId: 'tomato', timestamp: at } as never)],
  ['a gate press', (t, at) => void t.press('c', at)],
  ['a ready for the vote', (t, at) => void t.mgr.submitDayReady('GATE', 'c', true, at)],
  ['a ballot', (t, at) => void t.mgr.castVote('GATE', 'c', 'a', at)],
];
for (const [name, touch] of touches) {
  test(`away: ${name} brings them back by day or at a gate, never in the night itself`, () => {
    const t = idleAtStart();
    if (name !== 'a gate press') {
      touch(t, T0 + 31_000);
      assert.deepEqual(t.m().idle, { c: true }, 'night');
    }
    touch(t, t.until('talk') + 100);
    assert.equal(t.m().idle?.c, undefined);
  });
}

test('away: a night action is no touch', () => {
  const t = idleAtStart({ c: 'seer' });
  t.mgr.tickRoom('GATE', t.m().phaseEndsAt + 1);
  assert.equal(t.m().nightSchedule[t.m().nightStepIndex]?.key, 'seer');
  assert.ok(t.mgr.submitNightAction('GATE', 'c', { actionType: 'seer_inspect', targetId: 'a' }, t.m().phaseStartedAt + 100).ok);
  assert.deepEqual(t.m().idle, { c: true });
});

test('away: back while a gate is open, it waits for them again', () => {
  const { mgr, m, press, until } = idleAtStart();
  const at = until('talk');
  press('a', at + 100);
  assert.equal(mgr.markHere('GATE', 'c'), true);
  press('b', at + 200);
  mgr.tickRoom('GATE', at + GATE_HUSH_MS);
  assert.equal(m().gate?.kind, 'talk');
});

test('away: back while an all-human vote is on its short close, the full vote is theirs again', () => {
  const mgr = new RealtimeRoomManager();
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) mgr.createOrJoinRoom('ALL', { id, name: id, avatar: '🙂', elo: 1500 }, { villageSize: 6, net: `10.1.0.${id.charCodeAt(0)}` });
  assert.ok(mgr.startMatch('ALL', 'a', { now: T0 }).ok);
  const m = mgr.getMatchState('ALL')!;
  Object.assign(m, { gate: null, phase: 'day_voting', idle: { f: true }, phaseEndsAt: T0 + 60_000, dayVotingBaseEndsAt: T0 + 60_000 });
  for (const id of ['a', 'b', 'c', 'd', 'e']) assert.ok(mgr.castVote('ALL', id, id === 'a' ? 'b' : 'a', T0 + 1000).ok);
  assert.equal(mgr.getMatchState('ALL')!.phaseEndsAt, T0 + 2500);
  mgr.markHere('ALL', 'f');
  assert.equal(mgr.getMatchState('ALL')!.phaseEndsAt, T0 + 60_000);
});

test('away: a table of nothing but away seats still takes its full time', () => {
  const { mgr, m } = table();
  mgr.tickRoom('GATE', T0 + 30_000);
  assert.deepEqual(m().idle, { a: true, b: true, c: true });
  let opened = 0;
  for (let i = 0; i < 60 && m().phase !== 'game_over' && opened < 3; i++) {
    const g = m().gate;
    const at = m().phaseEndsAt;
    mgr.tickRoom('GATE', at - 1);
    assert.equal(m().gate?.kind, g?.kind, 'nothing opens early');
    assert.ok(mgr.getNextTickAt(at - 1)! >= at - 1);
    mgr.tickRoom('GATE', at);
    if (g && !m().gate) opened++;
  }
  assert.ok(opened);
});

test('away: a ghost who is watching does not sit out the gates of the absent; a living person is told nothing more', () => {
  const ghost = (connected: boolean) => {
    const t = idleAtStart();
    t.until('night');
    // everybody alive walks away, and `b` (a villager) is dead
    t.m().players.find((p) => p.id === 'b')!.isAlive = false;
    for (const p of t.m().players) if (!p.isBot && p.isAlive) t.m().idle![p.id] = true;
    delete t.m().idle!.b;
    if (!connected) t.mgr.leaveRoom('GATE', 'b', { isDisconnect: true, now: t.m().phaseStartedAt });
    return t;
  };
  const dusk = ghost(true);
  const at = dusk.m().phaseStartedAt;
  assert.ok(dusk.mgr.getNextTickAt(at)! <= at, 'the night gate has nobody to wait for');
  dusk.mgr.tickRoom('GATE', at);
  assert.equal(dusk.m().gate, null);
  assert.equal(dusk.m().phase, 'night');
  const morning = dusk.until('talk');
  assert.equal(dusk.m().gate?.kind, 'talk');
  dusk.mgr.tickRoom('GATE', morning + GATE_HUSH_MS - 1);
  assert.equal(dusk.m().gate?.kind, 'talk', 'the hush holds');
  dusk.mgr.tickRoom('GATE', morning + GATE_HUSH_MS);
  assert.equal(dusk.m().gate, null);

  // the ghost's link is down: an empty table still takes its time
  const gone = ghost(false);
  const start = gone.m().phaseStartedAt;
  gone.mgr.tickRoom('GATE', gone.m().phaseEndsAt - 1);
  assert.equal(gone.m().gate?.kind, 'night');
  // and what a living person was sent while it stood is the same either way
  const seen = (t: ReturnType<typeof ghost>) => JSON.stringify(t.view('c', start).gate);
  assert.equal(seen(ghost(true)), seen(ghost(false)));
});

test('away: the night is as long as ever', () => {
  const full = table({ c: 'seer' });
  for (const id of ['a', 'b', 'c']) full.press(id, T0 + 30_000);
  const gone = idleAtStart({ c: 'seer' });
  assert.equal(gone.m().phaseEndsAt - gone.m().phaseStartedAt, full.m().phaseEndsAt - full.m().phaseStartedAt);
  assert.deepEqual(gone.view('a', T0 + 30_000).dayReadyRequiredCount, full.view('a', T0 + 30_000).dayReadyRequiredCount, 'and counts the same');
});

test('away: a room that slept and was loaded again still remembers', () => {
  const t = idleAtStart();
  const woke = new RealtimeRoomManager();
  woke.importSnapshot(JSON.parse(JSON.stringify(t.mgr.exportAllSnapshots()))[0]);
  assert.deepEqual(woke.getMatchState('GATE')!.idle, { c: true });
});

test('away: a villager cannot tell whether the seat nobody waits for is a wolf', () => {
  const seen = (roles: Partial<Record<string, RoleId>>) => {
    const t = idleAtStart(roles);
    const night = t.view('b', T0 + 30_000);
    const at = t.until('talk');
    t.press('a', at + 100);
    const talk = t.view('b', at + 100);
    t.mgr.tickRoom('GATE', at + GATE_HUSH_MS);
    const counts = t.view('b', at + GATE_HUSH_MS);
    return JSON.stringify([night, talk, counts], (k, v) => (['matchId', 'id', 'serverNow'].includes(k) && typeof v === 'string' && /^(match|gm_|sys|bot_day)/.test(v) ? '' : v))
      .replace(/(match|gm_dawn|gm_dusk|bot_lobby)_[\w-]+/g, '$1');
  };
  // the same deck, one wolf, dealt to the away seat or to another one
  assert.equal(seen({ c: 'werewolf', a: 'villager' }), seen({ c: 'villager', a: 'werewolf' }));
});

/**
 * Every frame a villager's socket gets from the dusk gate that `x` let run out to the end of the next morning's talk
 * gate. The same deck every time (one wolf, one Seer), the same bite and the same look; only who does them differs.
 */
async function awayFrames(x: 'villager' | 'seer' | 'werewolf', touchAtDawn: boolean) {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const flush = () => new Promise((r) => setTimeout(r, 15));
  const got: string[] = [];
  let recording = false;
  const ids = ['v1', 'x', 'h3', 'h4'];
  const send: Record<string, (msg: object) => Promise<void>> = {};
  for (const [i, id] of ids.entries()) {
    const sock: CoreSocket = {
      readyState: WS_OPEN,
      close() {},
      send(raw: string) {
        if (id === 'v1' && recording) got.push(raw.replace(/"(serverNow|createdAt|updatedAt|joinedAt|timestamp)":\d+/g, '').replace(/bot_lobby_\w+/g, 'bot').replace(/"(name|key|matchId)":"[^"]*"/g, '').replace(/(sys|gm)_[a-z]+_[\w-]+/g, '$1').replace(/1\d{12}/g, 't') + JSON.parse(raw).type);
      },
    };
    const h = core.onConnection(sock, `10.2.0.${i + 1}`);
    send[id] = async (msg) => {
      await h.onMessage(JSON.stringify({ code: 'AWAY', ...msg }));
      await flush();
    };
    await send[id]({ type: 'room:join', user: { id, name: id, avatar: '🙂' }, villageSize: 8 });
  }
  const mgr = core.roomManager;
  mgr.rng = () => 0.5;
  mgr.fillBots('AWAY', 'v1');
  const bots = mgr.getRoom('AWAY')!.participants.filter((p) => p.isBot).map((p) => p.id);
  const wolf = x === 'werewolf' ? 'x' : 'h3';
  const seer = x === 'seer' ? 'x' : 'h4';
  const customRoles = Object.fromEntries([...ids, ...bots].map((id) => [id, id === wolf ? 'werewolf' : id === seer ? 'seer' : 'villager'] as [string, RoleId]));
  const random = Math.random;
  Math.random = () => 0.5;
  let counted: unknown;
  try {
    assert.ok(mgr.startMatch('AWAY', 'v1', { now: T0, customRoles }).ok);
    const m = () => mgr.getMatchState('AWAY')!;
    const at = async (t: number) => {
      mock.timers.setTime(t);
      await core.tick(t);
      await flush();
    };
    const press = async (who: string[]) => {
      mock.timers.setTime(m().phaseStartedAt + 100);
      for (const id of who) await send[id]({ type: 'room:gate_ready', gate: m().gate!.kind, round: m().round });
    };
    const night = async (bite: string, look: string) => {
      for (let step = 0; step < 6 && m().phase === 'night' && !m().gate; step++) {
        const key = m().nightSchedule[m().nightStepIndex].key;
        mock.timers.setTime(m().phaseStartedAt + 100);
        // Whatever an away player's page or an old one might send in the dark.
        if (x !== 'villager' && m().round > 1) await send.x({ type: 'room:here' });
        if (key === 'werewolf') {
          if (x === 'werewolf') await send.x({ type: 'room:chat', message: { id: `c${m().round}`, text: 'cắn nhé', isWolf: true } });
          await send[wolf]({ type: 'room:night_action', actionType: 'wolf_bite', targetId: bite });
        } else if (key === 'seer') await send[seer]({ type: 'room:night_action', actionType: 'seer_inspect', targetId: look });
        await at(m().phaseEndsAt + 1);
      }
    };
    await press(ids);
    await night(bots[0], bots[3]);
    await press(ids);
    await at(m().phaseStartedAt + GATE_HUSH_MS);
    for (const id of ids) await send[id]({ type: 'room:day_ready', ready: true });
    assert.equal(m().phase, 'day_voting');
    for (const id of ids) await send[id]({ type: 'room:vote', targetId: bots[1] });
    for (let i = 0; i < 40 && !m().gate; i++) await at(m().phaseStartedAt + i * 1000);
    if (!m().gate) await at(m().phaseEndsAt + 1);
    assert.equal(m().gate?.kind, 'night');

    recording = true;
    await press(['v1', 'h3', 'h4']);
    await at(m().phaseEndsAt);
    assert.deepEqual(m().idle, { x: true });
    await night(bots[2], bots[3]);
    assert.equal(m().gate?.kind, 'talk');
    assert.deepEqual(m().idle, { x: true }, 'nothing done in the night cleared it');
    await press(['v1', 'h3', 'h4']);
    if (touchAtDawn) {
      mock.timers.setTime(m().phaseStartedAt + 1000);
      await send.x({ type: 'room:here' });
    }
    await at(m().phaseStartedAt + GATE_HUSH_MS);
    counted = mgr.getMatchViewForUser('AWAY', 'v1', Date.now())!.gate;
    if (m().gate) await at(m().phaseEndsAt);
    assert.equal(m().gate, null);
    assert.equal(m().phase, 'day_discussion');
  } finally {
    Math.random = random;
    mock.timers.reset();
    core.closeAll();
  }
  return { got, counted };
}

for (const touch of [false, true]) {
  test(`on the wire: ${touch ? 'back inside the dawn hush' : 'away all night'}, a villager cannot tell a villager from a Seer or a wolf`, async () => {
    const villager = await awayFrames('villager', touch);
    assert.ok(villager.got.length > 4);
    // waited for again: counted, and the gate stays; not waited for: it opened when the hush ended
    assert.deepEqual(villager.counted, touch ? { kind: 'talk', ready: 3, total: 4, mine: true } : undefined);
    for (const role of ['seer', 'werewolf'] as const) assert.deepEqual(await awayFrames(role, touch), villager, role);
  });
}

test('HTTP: pressing ready again changes nothing and tells nobody else', async () => {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const inbox: Record<string, any[]> = {};
  const secret: Record<string, string> = {};
  for (const id of ['h1', 'h2', 'h3', 'h4']) {
    inbox[id] = [];
    const h = core.onConnection({ readyState: WS_OPEN, send: (d: string) => inbox[id].push(JSON.parse(d)), close() {} } as CoreSocket, '10.0.1.' + id);
    await h.onMessage(JSON.stringify({ type: 'room:join', code: 'AGAIN', user: { id, name: id }, villageSize: 4 }));
    secret[id] = inbox[id].find((f) => f.type === 'room:joined').playerSecret;
  }
  const mgr = (core as any).roomManager as RealtimeRoomManager;
  assert.ok(mgr.startMatch('AGAIN', 'h1', {}).ok);
  const gate = mgr.getMatchState('AGAIN')!.gate!;
  const press = async () => {
    const res = await core.apiRouter.handleRequest(new Request('http://x/api/rooms/AGAIN/action', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'gate_ready', userId: 'h1', playerSecret: secret.h1, gate: gate.kind, round: mgr.getMatchState('AGAIN')!.round }),
    }));
    assert.equal(res.status, 200);
    await new Promise((r) => setTimeout(r, 5));
  };
  await press();
  for (const list of Object.values(inbox)) list.length = 0;
  await press();
  assert.deepEqual(['h2', 'h3', 'h4'].flatMap((id) => inbox[id].map((f) => f.type)), []);
  core.closeAll();
});
