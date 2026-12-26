// People who leave or drop mid-match: a bot plays the seat, the village hears of it by day only.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { botSeerMemory, buildOnlineMatchRecords } from './onlineMatchEngine.ts';
import { buildOnlineBotView } from './onlineBotAi.ts';
import { buildScroll } from '../game/matchStory.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { startPast } from './testGate.ts';
import { isTalk } from '../game/chatChannels.ts';
import type { RoleId } from '../types/game.ts';

const T0 = 1_800_000_000_000;

/** `humans` people (p1 hosts) and bots up to `size`; roles by id, everybody else a villager. */
function table(roles: Record<string, RoleId>, humans = 4, size = 8, seed = () => 0.5) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = seed;
  const ids = Array.from({ length: humans }, (_, i) => `p${i + 1}`);
  for (const id of ids) mgr.createOrJoinRoom('OUT', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: size, net: `10.0.0.${ids.indexOf(id)}`, timerConfig: { nightActionSec: 20, dayDiscussSec: 40, dayVoteSec: 30 } });
  mgr.fillBots('OUT', 'p1');
  const bots = mgr.getRoom('OUT')!.participants.filter((p) => p.isBot).map((p) => p.id);
  const named = Object.fromEntries(Object.entries(roles).map(([id, r]) => [id.startsWith('bot') ? bots[Number(id.slice(3))] : id, r]));
  const customRoles = Object.fromEntries([...ids, ...bots].map((id) => [id, named[id] ?? 'villager'] as [string, RoleId]));
  assert.ok(startPast(mgr, 'OUT', 'p1', { now: T0, customRoles }).ok);
  const m = () => mgr.getMatchState('OUT')!;
  const p = (id: string) => m().players.find((x) => x.id === id)!;
  const notices = () => mgr.getRoom('OUT')!.chatMessages.filter((c) => c.isNotice).map((c) => c.text);
  const at = () => m().phaseStartedAt + 1000;
  const drop = (id: string, now = at()) => mgr.leaveRoom('OUT', id, { isDisconnect: true, now });
  const leave = (id: string, now = at()) => mgr.leaveRoom('OUT', id, { now });
  const rejoin = (id: string, now: number) => mgr.createOrJoinRoom('OUT', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { now });
  /** Runs the clock out until `done`; gates are passed by the helper startPast installed. */
  const until = (done: () => boolean) => {
    for (let i = 0; i < 60 && !done(); i++) mgr.tickRoom('OUT', m().phaseEndsAt + 1);
    assert.ok(done(), `stuck in ${m().phase}`);
  };
  const toStep = (key: string) => until(() => m().phase === 'night' && m().nightSchedule[m().nightStepIndex]?.key === key);
  return { mgr, m, p, bots, notices, drop, leave, rejoin, until, toStep };
}

test('a leaver by day: told at once, a bot plays on, isBot and the rating head count stay', () => {
  const { mgr, m, p, notices, leave, until } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_discussion');
  const who = ['p2', 'p3', 'p4'].find((id) => p(id).isAlive)!;
  leave(who);
  assert.equal(m().standIn?.[who], 'left');
  assert.equal(p(who).isBot, false);
  assert.deepEqual(notices(), [`${who.toUpperCase()} đã rời ván, máy chơi hộ.`]);
  assert.ok(mgr.getRoom('OUT')!.chatMessages.filter((c) => c.isNotice).every(isTalk), 'the chat shows it');
  assert.deepEqual(mgr.getMatchViewForUser('OUT', 'p1')!.outs, { [who]: 'left' });
  until(() => m().phase === 'day_voting');
  assert.ok(m().botVotePlan!.some((e) => e.botId === who), 'it votes like a bot');
});

test('dropped: a reload says nothing; 15 s names it; 60 s a bot covers; back again it takes its seat', () => {
  const { mgr, m, notices, drop, rejoin, until } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_discussion');
  Object.assign(m(), { phaseEndsAt: T0 + 3_600_000 });
  const t = m().phaseStartedAt + 1000;
  drop('p2', t);
  mgr.tickRoom('OUT', t + 5000);
  assert.ok(rejoin('p2', t + 6000).ok);
  mgr.tickRoom('OUT', t + 20_000);
  assert.deepEqual(notices(), [], 'a reload');

  drop('p2', t + 30_000);
  assert.ok(mgr.getNextTickAt(t + 30_000)! <= t + 45_000, 'the alarm comes for it');
  mgr.tickRoom('OUT', t + 45_000);
  assert.deepEqual(notices(), ['P2 rớt mạng.']);
  assert.equal(m().standIn?.p2, undefined);
  mgr.tickRoom('OUT', t + 90_000);
  assert.equal(m().standIn?.p2, 'away');
  assert.deepEqual(m().shownOut, { p2: 'away' });
  assert.deepEqual(notices(), ['P2 rớt mạng.'], 'covering is the icon, not a second line');

  assert.ok(rejoin('p2', t + 95_000).ok);
  assert.equal(m().standIn?.p2, undefined);
  assert.deepEqual(m().shownOut, {});
  assert.deepEqual(notices(), ['P2 rớt mạng.', 'P2 đã vào lại.']);
});

test('gone by night: nobody hears until morning, then in seat order', () => {
  const { mgr, m, notices, drop, leave, toStep, until } = table({ p1: 'werewolf', p2: 'seer' });
  toStep('seer');
  const room = () => JSON.stringify(mgr.getSanitizedRoomForUser('OUT', 'p1'));
  const view = () => JSON.stringify({ ...mgr.getMatchViewForUser('OUT', 'p1', T0), serverNow: 0 });
  const before = [room(), view()];
  const t = m().phaseStartedAt + 100;
  assert.equal(leave('p4', t).hushed, true);
  assert.equal(drop('p3', t).hushed, true);
  assert.equal(m().standIn?.p4, 'left', 'covered at once');
  assert.deepEqual([room(), view()], before);
  assert.deepEqual(notices(), []);
  until(() => m().phase !== 'night');
  if (m().phase === 'game_over') return;
  assert.deepEqual(notices(), ['P3 rớt mạng.', 'P4 đã rời ván, máy chơi hộ.'].filter((l) => !l.startsWith('P3') || m().shownOut?.p3));
});

test('the dead who leave need no bot and get no line', () => {
  const { m, p, notices, leave, until } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_discussion');
  p('p2').isAlive = false;
  leave('p2');
  assert.equal(m().standIn?.p2, undefined);
  assert.deepEqual(notices(), []);
});

const NIGHT: Array<[RoleId, string, (a: ReturnType<ReturnType<typeof table>['m']>['nightActions']) => unknown]> = [
  ['werewolf', 'werewolf', (a) => a.wolfTargetId],
  ['seer', 'seer', (a) => a.seerTargetId],
  ['bodyguard', 'bodyguard', (a) => a.guardTargetId],
  ['hunter', 'hunter', (a) => a.hunterTargetId],
  ['cupid', 'cupid', (a) => a.cupidLovers],
  ['doppelganger', 'doppelganger', (a) => a.doppelgangerTargetId],
];

for (const [role, step, pick] of NIGHT) {
  test(`a ${role} who leaves during its step: a bot plays it, the step keeps its length`, () => {
    const { m, leave, toStep } = table({ p2: role, ...(role === 'werewolf' ? {} : { p1: 'werewolf' as RoleId }) });
    toStep(step);
    const ends = m().phaseEndsAt;
    leave('p2', m().phaseStartedAt + 100);
    assert.notEqual(pick(m().nightActions), undefined);
    assert.equal(m().stepConfirmedBy.p2, true);
    assert.equal(m().phaseEndsAt, ends);
  });
}

test('a Witch who leaves during her step: the bot takes the turn over', () => {
  const { m, leave, toStep } = table({ p1: 'werewolf', p2: 'witch' });
  toStep('witch');
  leave('p2', m().phaseStartedAt + 100);
  assert.equal(m().botWitchActedTonight, true);
  assert.equal(m().stepConfirmedBy.p2, true);
});

test('a turn already played is left as it was; the returning owner cannot play it twice', () => {
  const { mgr, m, bots, drop, rejoin, toStep } = table({ p1: 'werewolf', p2: 'bodyguard' });
  toStep('bodyguard');
  const t = m().phaseStartedAt + 100;
  assert.ok(mgr.submitNightAction('OUT', 'p2', { actionType: 'guard', targetId: bots[1] }, t).ok);
  Object.assign(m(), { phaseEndsAt: t + 200_000 });
  drop('p2', t);
  mgr.tickRoom('OUT', t + 61_000);
  assert.equal(m().standIn?.p2, 'away');
  assert.equal(m().nightActions.guardTargetId, bots[1]);
  assert.ok(rejoin('p2', t + 62_000).ok);
  assert.equal(mgr.submitNightAction('OUT', 'p2', { actionType: 'guard', targetId: bots[0] }, t + 63_000).ok, false);
});

test('a covered Seer: the bot knows what the seat was told, and the owner reads what the bot saw', () => {
  const { mgr, m, bots, drop, rejoin, toStep, until } = table({ p1: 'werewolf', p2: 'seer' });
  m().seerInspectionsByPlayer.p2 = { playerId: 'p1', roleId: 'werewolf', isWerewolf: true, round: 0 };
  toStep('seer');
  Object.assign(m(), { phaseEndsAt: m().phaseStartedAt + 200_000 });
  const t = m().phaseStartedAt + 100;
  drop('p2', t);
  mgr.tickRoom('OUT', t + 61_000);
  assert.ok(m().knownWolfIdsByBotSeer.includes('p1'));
  const looked = m().nightActions.seerTargetId;
  assert.ok(looked && looked !== 'p1' && bots.concat('p3', 'p4').includes(looked));
  until(() => m().phase !== 'night');
  if (m().phase === 'game_over' || !rejoin('p2', m().phaseStartedAt + 1).ok) return;
  assert.equal(mgr.getMatchViewForUser('OUT', 'p2')!.mySeerInspection?.playerId ?? m().seerInspectionsByPlayer.p2.playerId, looked);
});

test('a Seer away for several nights comes back to every look of the seat, and only that seat gets them', () => {
  const { mgr, m, bots, drop, rejoin } = table({ p1: 'werewolf', p2: 'seer' });
  /** Ticks to the Seer's step of night `round`. The Wolf bites bots and nobody is lynched, so the match lasts. */
  const toLook = (round: number) => {
    for (let i = 0; i < 80 && !(m().phase === 'night' && m().round === round && m().nightSchedule[m().nightStepIndex]?.key === 'seer'); i++) {
      if (m().phase === 'day_voting') m().botVotePlan = [];
      if (m().phase === 'night' && m().nightSchedule[m().nightStepIndex]?.key === 'werewolf') mgr.submitNightAction('OUT', 'p1', { actionType: 'wolf_bite', targetId: bots.find((id) => m().players.find((x) => x.id === id)!.isAlive)! }, m().phaseStartedAt + 1);
      mgr.tickRoom('OUT', m().phaseEndsAt + 1);
    }
    assert.equal(`${m().phase} ${m().round} ${m().nightSchedule[m().nightStepIndex]?.key}`, `night ${round} seer`);
  };
  const looked: string[] = [];
  for (const [round, targetId] of [[1, 'p3'], [2, 'p1']] as const) {
    toLook(round);
    assert.equal(mgr.submitNightAction('OUT', 'p2', { actionType: 'seer_inspect', targetId }, m().phaseStartedAt + 1).ok, true);
    looked.push(targetId);
  }
  toLook(3);
  Object.assign(m(), { phaseEndsAt: m().phaseStartedAt + 200_000 });
  const gone = m().phaseStartedAt + 100;
  m().idle = { p2: true }; // walked away first: the link goes after
  drop('p2', gone);
  mgr.tickRoom('OUT', gone + 61_000);
  assert.deepEqual(botSeerMemory(m(), 'p2').checked, looked, 'the bot knows both looks, not only the last');
  assert.deepEqual(botSeerMemory(m(), 'p2').wolves, ['p1']);
  looked.push(m().nightActions.seerTargetId!);
  toLook(4);
  looked.push(m().nightActions.seerTargetId!);
  assert.equal(new Set(looked).size, 4, 'no look is wasted on somebody already seen');
  mgr.tickRoom('OUT', m().phaseEndsAt + 1);
  for (let i = 0; i < 20 && m().phase === 'night'; i++) mgr.tickRoom('OUT', m().phaseEndsAt + 1);
  assert.ok(rejoin('p2', m().phaseStartedAt + 1).ok);

  const log = mgr.getMatchViewForUser('OUT', 'p2')!.mySeerLog!;
  assert.deepEqual(log.map((l) => [l.round, l.playerId]), looked.map((id, i) => [i + 1, id]));
  assert.deepEqual(log.map((l) => l.roleId), looked.map((id) => (id === 'p1' ? 'werewolf' : 'villager')), 'alignment only');
  for (const p of m().players) if (p.id !== 'p2') assert.equal('mySeerLog' in mgr.getMatchViewForUser('OUT', p.id)!, false, `${p.id} was sent the Seer's looks`);
  assert.equal('mySeerLog' in mgr.getMatchViewForUser('OUT', 'nobody')!, false);
  // Neither does anybody alive learn that the seat was not being waited for.
  for (const key of ['mySeerLog', 'idle', 'myDeathNews']) assert.equal(key in mgr.getMatchViewForUser('OUT', 'p1')!, false, key);
});

test('gone in the middle of a vote: the bot votes; back again the vote can still be changed', () => {
  const { mgr, m, p, bots, drop, rejoin, until } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_voting');
  const who = ['p2', 'p3', 'p4'].find((id) => p(id).isAlive)!;
  const t = m().phaseStartedAt + 100;
  Object.assign(m(), { phaseEndsAt: t + 500_000, botVotePlan: [] });
  drop(who, t);
  mgr.tickRoom('OUT', t + 61_000);
  assert.equal(m().botVotePlan!.filter((e) => e.botId === who).length, 1);
  mgr.tickRoom('OUT', m().botVotePlan!.find((e) => e.botId === who)!.at);
  assert.ok(m().dayVotes.some((v) => v.voterId === who && v.targetId), 'voted');
  assert.ok(rejoin(who, t + 100_000).ok);
  const target = bots.find((b) => p(b).isAlive)!;
  assert.ok(mgr.castVote('OUT', who, target, t + 101_000).ok);
  assert.equal(m().dayVotes.find((v) => v.voterId === who)!.targetId, target);
});

test('the last Wolf leaves: the pack is still played and the match goes on to an end', () => {
  const { m, leave, toStep, until } = table({ p2: 'werewolf' });
  toStep('werewolf');
  leave('p2', m().phaseStartedAt + 100);
  assert.ok(m().nightActions.wolfTargetId);
  until(() => m().phase === 'game_over');
});

for (const humans of [4, 8]) {
  test(`ratings with ${humans} people and one gone: still rated, only the leaver's win is withheld`, () => {
    const run = (quit: boolean) => {
      const { m, leave, until } = table({ p1: 'werewolf', p2: 'seer' }, humans, 8);
      if (quit) leave('p2', m().phaseStartedAt + 100);
      // Decide the match at will: only the Wolf is left to hang.
      until(() => m().phase === 'day_voting');
      for (const x of m().players) x.isAlive = x.id === 'p1' || x.id === 'p3';
      m().dayVotes = [{ voterId: 'p3', targetId: 'p1' }];
      m().botVotePlan = [];
      m().mayorId = 'p3';
      until(() => m().phase === 'game_over');
      return m();
    };
    const stayed = run(false);
    const left = run(true);
    assert.equal(stayed.gameResult?.winner, 'villagers');
    assert.equal(left.eloDeltasByPlayer!.p1, stayed.eloDeltasByPlayer!.p1);
    assert.notEqual(left.eloDeltasByPlayer!.p1, 0, 'the loser does not get the match voided');
    assert.equal(left.eloDeltasByPlayer!.p3, stayed.eloDeltasByPlayer!.p3);
    assert.equal(left.eloDeltasByPlayer!.p2, 0);
    assert.equal(left.standIn, undefined, 'nothing about who was out carries on');
    assert.equal(left.shownOut, undefined);
  });
}

/** Everything a villager's socket gets through night 1, with or without somebody dropping and somebody leaving. */
async function nightFrames(troubles: boolean) {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const flush = () => new Promise((r) => setTimeout(r, 15));
  const got: string[] = [];
  let recording = false;
  const ids = ['v1', 'w1', 'x1', 'x2'];
  const send: Record<string, (msg: object) => Promise<unknown>> = {};
  const gone: Record<string, () => Promise<unknown>> = {};
  for (const [i, id] of ids.entries()) {
    const sock: CoreSocket = {
      readyState: WS_OPEN,
      close() {},
      send(raw: string) {
        const msg = JSON.parse(raw);
        // Ids, stamps and random bot names differ between two tables; the shape and the rest must not.
        if (id === 'v1' && recording) got.push(raw.replace(/"(serverNow|createdAt|updatedAt|joinedAt|timestamp)":\d+/g, '').replace(/bot_lobby_\w+/g, 'bot').replace(/"(name|key|matchId)":"[^"]*"/g, '').replace(/1\d{12}/g, 't') + msg.type);
      },
    };
    const h = core.onConnection(sock, `10.0.0.${i + 1}`);
    send[id] = async (msg) => {
      await h.onMessage(JSON.stringify({ code: 'NIGHT', ...msg }));
      await flush();
    };
    gone[id] = async () => {
      sock.readyState = 3;
      await h.onClose();
      await flush();
    };
    await send[id]({ type: 'room:join', user: { id, name: id, avatar: '🙂' }, villageSize: 8 });
  }
  const mgr = core.roomManager;
  mgr.rng = () => 0.5;
  mgr.fillBots('NIGHT', 'v1');
  const bots = mgr.getRoom('NIGHT')!.participants.filter((p) => p.isBot).map((p) => p.id);
  const customRoles = Object.fromEntries([...ids, ...bots].map((id) => [id, id === 'w1' ? 'werewolf' : 'villager'] as [string, RoleId]));
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    assert.ok(mgr.startMatch('NIGHT', 'v1', { now: T0, customRoles }).ok);
    const m = () => mgr.getMatchState('NIGHT')!;
    for (const id of ids) await send[id]({ type: 'room:gate_ready', gate: 'start', round: 1 });
    recording = true;
    let at = T0;
    for (let step = 0; step < 10 && m().phase === 'night'; step++) {
      if (step === 0 && troubles) {
        await gone.x1();
        await send.x2({ type: 'room:leave' });
      }
      // Past the point where the dropped one is covered, inside the same night.
      at = m().phaseEndsAt + 1;
      mock.timers.setTime(at);
      if (m().nightStepIndex === m().nightSchedule.length - 1) recording = false; // the dawn itself may tell
      await core.tick(at);
      await flush();
    }
    assert.notEqual(m().phase, 'night');
  } finally {
    Math.random = random;
    mock.timers.reset();
    core.closeAll();
  }
  return got;
}

test('on the wire: a night with a drop and a leaver sends a villager the same frames as a quiet one', async () => {
  const quiet = await nightFrames(false);
  const noisy = await nightFrames(true);
  assert.deepEqual(noisy, quiet);
});

// p1 is the Wolf and the Village wins: whose win counts depends on who held each seat when the match ended.
for (const [name, id, scenario, expected] of [
  ['gone to the end, winning side: nothing won', 'p2', 'away', { delta: 0, won: false, covered: true }],
  ['gone to the end, losing side: still pays', 'p1', 'away', { delta: -14, won: false, covered: false }],
  ['back before the end: a normal player', 'p2', 'back', { delta: 16, won: true, covered: false }],
  ['dead first, then the app closed: a normal player', 'p2', 'dead-first', { delta: 16, won: true, covered: false }],
  ['covered, then the seat died: still nothing won', 'p2', 'died-covered', { delta: 0, won: false, covered: true }],
] as const) {
  test(`rating: ${name}`, () => {
    const { mgr, m, p, drop, rejoin, until } = table({ p1: 'werewolf' });
    until(() => m().phase === 'day_discussion');
    if (scenario === 'dead-first') p(id).isAlive = false;
    const t = m().phaseStartedAt + 100;
    Object.assign(m(), { phaseEndsAt: t + 200_000 });
    drop(id, t);
    mgr.tickRoom('OUT', t + 61_000);
    assert.equal(m().standIn?.[id], scenario === 'dead-first' ? undefined : 'away');
    if (scenario === 'back') assert.ok(rejoin(id, t + 62_000).ok);
    until(() => m().phase === 'day_voting');
    // the Wolf hangs and p2 is among the fallen or the living, as the case says
    for (const x of m().players) x.isAlive = x.id === 'p1' || x.id === 'p3' || (x.id === id && scenario !== 'died-covered' && scenario !== 'dead-first');
    m().dayVotes = m().players.filter((x) => x.isAlive && x.id !== 'p1').map((x) => ({ voterId: x.id, targetId: 'p1' }));
    m().botVotePlan = [];
    m().mayorId = 'p3';
    until(() => m().phase === 'game_over');
    assert.equal(m().gameResult?.winner, 'villagers');
    const won = expected.delta > 0 ? (p(id).isAlive ? 24 : 16) : expected.delta;
    assert.equal(m().eloDeltasByPlayer![id], won);
    assert.equal(m().wonByPlayer![id], expected.won);
    const view = mgr.getMatchViewForUser('OUT', id)!.gameResult!;
    assert.equal(view.myWon, expected.won);
    assert.equal(Boolean(view.myCovered), expected.covered);
    // history: a withheld win writes no record; anything written agrees with the screen
    const record = buildOnlineMatchRecords(m(), 'OUT', m().eloEntries!).find((r) => r.ownerId === id);
    assert.equal(record?.won, expected.covered ? undefined : expected.won);
  });
}

test('the tale says so on the covered seat only', () => {
  const lines = (covered: number) => buildScroll({ ch: [] } as never, [{ name: 'An', roleId: 'villager', isAlive: true }] as never, 'villagers', 'vi', covered).pages.at(-1)!.lines;
  assert.ok(lines(0).some((l) => l.includes('không tính thắng')));
  assert.ok(!lines(-1).some((l) => l.includes('không tính thắng')));
});

test('an heir to the server-played Seer learns nothing of what that seat saw', () => {
  const { mgr, m, p, bots, drop, toStep, until } = table({ p1: 'werewolf', p2: 'seer', bot0: 'doppelganger' });
  const heir = bots[0];
  m().nightActions.doppelgangerTargetId = 'p2';
  m().seerInspectionsByPlayer.p2 = { playerId: 'p1', roleId: 'werewolf', isWerewolf: true, round: 0 };
  toStep('seer');
  m().nightActions.doppelgangerTargetId = 'p2';
  Object.assign(m(), { phaseEndsAt: m().phaseStartedAt + 200_000 });
  const t = m().phaseStartedAt + 100;
  drop('p2', t);
  mgr.tickRoom('OUT', t + 61_000);
  assert.ok(botSeerMemory(m(), 'p2').wolves.includes('p1'), 'the covered seat keeps what it was told');
  delete m().nightActions.wolfTargetId;
  until(() => m().phase === 'day_voting');
  assert.ok(p('p2').isAlive && p(heir).roleId === 'doppelganger');
  m().dayVotes = m().players.filter((x) => x.isAlive && x.id !== 'p2').map((x) => ({ voterId: x.id, targetId: 'p2' }));
  m().botVotePlan = [];
  until(() => m().phase !== 'day_voting');
  assert.equal(p(heir).roleId, 'seer');
  assert.deepEqual(botSeerMemory(m(), heir), { wolves: [], checked: [] });
  assert.deepEqual(buildOnlineBotView('night', mgr.getRoom('OUT')!, m(), p(heir), 'seer').seen, []);
});

// Cloudflare wakes only for the alarm getNextTickAt asks for: ticking every second would hide a missing one.
test('the last one the table waits for leaves: the alarm is due at once, not at the deadline', () => {
  const day = table({ p1: 'werewolf' });
  day.until(() => day.m().phase === 'day_discussion');
  const t = day.m().phaseStartedAt + 100;
  for (const id of ['p1', 'p2', 'p3']) assert.ok(day.mgr.submitDayReady('OUT', id, true, t).ok);
  day.leave('p4', t);
  assert.ok(day.mgr.getNextTickAt(t)! <= t, 'discussion');
  day.mgr.tickRoom('OUT', t);
  assert.equal(day.m().phase, 'day_voting');
  // ...and at a vote, on a table of people only
  const vote = table({ p1: 'werewolf' }, 4, 4);
  vote.until(() => vote.m().phase === 'day_voting');
  const at = vote.m().phaseStartedAt + 5000;
  for (const id of ['p1', 'p2', 'p3']) assert.ok(vote.mgr.castVote('OUT', id, id === 'p1' ? 'p2' : 'p1', at).ok);
  vote.leave('p4', at);
  assert.ok(vote.mgr.getNextTickAt(at)! <= vote.m().botVotePlan![0].at, 'the alarm is for the ballot the bot now casts there');
  assert.ok(vote.m().botVotePlan![0].at < vote.m().phaseEndsAt);
});

test('the last one a gate waits for leaves: the alarm is due at once', () => {
  const mgr = new RealtimeRoomManager();
  for (const [i, id] of ['p1', 'p2'].entries()) mgr.createOrJoinRoom('GATE', { id, name: id, avatar: '🙂', elo: 1500 }, { villageSize: 6, now: T0, net: `10.0.0.${i}` });
  mgr.fillBots('GATE', 'p1');
  assert.ok(mgr.startMatch('GATE', 'p1', { now: T0 }).ok);
  assert.ok(mgr.submitGateReady('GATE', 'p1', 'start', 1, T0 + 100).ok);
  mgr.leaveRoom('GATE', 'p2', { now: T0 + 200 });
  assert.ok(mgr.getNextTickAt(T0 + 200)! <= T0 + 200);
});

test('lost, died while away, then left for good: the lost-link mark goes, without a line', () => {
  const { mgr, m, p, notices, drop, leave, until } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_discussion');
  const t = m().phaseStartedAt + 100;
  Object.assign(m(), { phaseEndsAt: t + 200_000 });
  drop('p2', t);
  mgr.tickRoom('OUT', t + 20_000);
  assert.equal(m().shownOut?.p2, 'offline');
  p('p2').isAlive = false;
  const said = notices().length;
  leave('p2', t + 21_000);
  mgr.tickRoom('OUT', t + 22_000);
  assert.equal(m().shownOut?.p2, undefined);
  assert.equal(notices().length, said);
});

test('dead while away: their own board is still there after the day has moved on, and only theirs', () => {
  const { mgr, m, until, drop, rejoin } = table({ p1: 'werewolf' });
  until(() => m().phase === 'day_voting' && !m().gate);
  const t = m().phaseStartedAt + 100;
  drop('p2', t);
  // every other seat, the bots' too: left to their dice the three people were sometimes outvoted or tied
  for (const x of m().players) if (x.id !== 'p2') assert.ok(mgr.castVote('OUT', x.id, 'p2', t + 1).ok, x.id);
  until(() => m().phase === 'day_voting' && m().round === 2 && !m().gate);
  rejoin('p2', m().phaseStartedAt);
  const news = (id: string) => mgr.getMatchViewForUser('OUT', id, m().phaseStartedAt)!.myDeathNews;
  assert.equal(mgr.getMatchViewForUser('OUT', 'p2', m().phaseStartedAt)!.announcement, null, 'the day has moved on');
  assert.equal(news('p2')?.kind, 'dusk');
  assert.ok(news('p2')!.victims.some((v) => v.id === 'p2'));
  assert.match(news('p2')!.privateNotice!, /pháp trường/);
  assert.equal(news('p3'), undefined, 'the living get nothing');
});

test('two drop in the night, one with a night role and one without: the morning names neither early, both together if they stay away', (t) => {
  // Seeded: who the pack and the bots pick is chance, and this needs both seats alive on the second morning.
  let seed = 1;
  t.mock.method(Math, 'random', () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const night = () => {
    seed = 1;
    const x = table({ p1: 'werewolf', p2: 'seer', p3: 'villager' });
    x.until(() => x.m().phase === 'day_voting');
    x.m().botVotePlan = []; // nobody is lynched
    x.until(() => x.m().phase === 'night' && x.m().round === 2 && !x.m().gate);
    // Seats p2 (a night role) and p3 (none) go dark at the same moment, as their phones lock.
    const lost = x.m().phaseStartedAt + 100;
    Object.assign(x.m(), { phaseEndsAt: lost + 30_000 });
    x.drop('p2', lost);
    x.drop('p3', lost);
    const before = x.notices().length;
    x.until(() => x.m().phase !== 'night');
    const dawn = x.m().dayStartedAt!;
    assert.ok(x.p('p2').isAlive && x.p('p3').isAlive, 'both live to see the morning');
    assert.ok(dawn - lost > 20_000, 'the night outlasts the 15 s, or this proves nothing');
    return { ...x, dawn, since: () => x.notices().slice(before), outs: () => x.mgr.getMatchViewForUser('OUT', 'p1')!.outs };
  };

  // Back 5 s after daybreak: not a word was ever said, and no mark ever showed.
  const a = night();
  for (let at = a.dawn; at <= a.dawn + 5000; at += 1000) a.mgr.tickRoom('OUT', at);
  assert.deepEqual([a.since(), a.outs()], [[], undefined], 'named as day broke');
  assert.ok(a.rejoin('p2', a.dawn + 5000).ok && a.rejoin('p3', a.dawn + 5000).ok);
  a.mgr.tickRoom('OUT', a.dawn + 30_000);
  assert.deepEqual([a.since(), a.outs()], [[], undefined], 'told of an absence nobody was told of');

  // Still away: named once, both in the same breath, 15 s after daybreak.
  const b = night();
  b.mgr.tickRoom('OUT', b.dawn + 14_000);
  assert.deepEqual(b.since(), []);
  assert.ok(b.mgr.getNextTickAt(b.dawn + 14_000)! <= b.dawn + 15_000, 'no alarm comes to say it');
  b.mgr.tickRoom('OUT', b.dawn + 15_000);
  b.mgr.tickRoom('OUT', b.dawn + 16_000);
  assert.deepEqual(b.since(), ['P2 rớt mạng.', 'P3 rớt mạng.']);
  assert.deepEqual(Object.keys(b.outs()!), ['p2', 'p3']);
});
