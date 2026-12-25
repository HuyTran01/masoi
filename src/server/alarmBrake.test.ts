// Drives rooms the way Cloudflare does: wake only at the time getNextTickAt asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALARM_FAST_WAKES, alarmDelay, countStuckWake, earlierAlarm } from './alarmBrake.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createRealtimeCore } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { startPast } from './testGate.ts';

const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

test('a whole match and the lobby after it never touch the brake', () => {
  for (let run = 0; run < 5; run++) {
    const mgr = new RealtimeRoomManager();
    for (const [i, id] of ['p1', 'p2', 'p3', 'p4'].entries()) mgr.createOrJoinRoom('WAKE', { id, name: id, avatar: '🙂', elo: 1500 }, { villageSize: 8, now: T0, net: `10.0.0.${i}` });
    mgr.fillBots('WAKE', 'p1');
    // Idle people: the Wolves are bots, so the match still reaches an end.
    const all = mgr.getRoom('WAKE')!.participants;
    const wolves = all.filter((p) => p.isBot).slice(0, 2).map((p) => p.id);
    const customRoles = Object.fromEntries(all.map((p) => [p.id, wolves.includes(p.id) ? 'werewolf' as const : 'villager' as const]));
    assert.ok(mgr.startMatch('WAKE', 'p1', { now: T0, customRoles }).ok);
    let now = T0;
    let stuck = 0;
    let worst = 0;
    let ended = false;
    for (let wakes = 0; wakes < 3000 && now < T0 + 2 * HOUR; wakes++) {
      const at = mgr.getNextTickAt(now);
      if (at === null) break;
      now = Math.max(now + alarmDelay(stuck), at);
      mgr.tickRoom('WAKE', now);
      stuck = countStuckWake(stuck, mgr.getNextTickAt(now), now);
      worst = Math.max(worst, stuck);
      ended ||= mgr.getMatchState('WAKE')?.phase === 'game_over';
    }
    assert.ok(ended, `match ${run} did not end`);
    assert.ok(worst <= ALARM_FAST_WAKES, `match ${run}: ${worst} wakes in a row with work overdue`);
  }
});

test('a room stuck in the past wakes fewer than 100 times an hour', () => {
  let now = T0;
  let stuck = 0;
  let wakes = 0;
  while (now < T0 + HOUR) {
    now += alarmDelay(stuck);
    wakes++;
    stuck = countStuckWake(stuck, T0, now);
  }
  assert.ok(wakes < 100, `${wakes} wakes`);
  assert.equal(countStuckWake(stuck, now + 1, now), 0, 'a due time ahead starts the count over');
});

test('a lobby whose holder is not in it hands the crown on at the next tick', () => {
  const mgr = new RealtimeRoomManager();
  for (const id of ['p1', 'p2']) mgr.createOrJoinRoom('LOST', { id, name: id, avatar: '🙂', elo: 1500 }, { now: T0 });
  const saved = JSON.parse(JSON.stringify(mgr.exportAllSnapshots()));
  saved[0].room.hostId = 'gone';
  const woke = new RealtimeRoomManager();
  woke.importSnapshot(saved[0]);
  woke.tickRoom('LOST', T0 + 1000);
  assert.ok(['p1', 'p2'].includes(woke.getRoom('LOST')!.hostId));
  assert.ok(woke.getNextTickAt(T0 + HOUR)! > 0);
});

test('bot work only ever brings the alarm forward, and not for a half second', () => {
  assert.equal(earlierAlarm(T0 + 60_000, T0 + 7000, T0, 0), T0 + 7000);
  assert.equal(earlierAlarm(null, T0 - 1, T0, 0), T0 + 50);
  assert.equal(earlierAlarm(T0 + 7000, T0 + 60_000, T0, 0), null, 'later: the old alarm wakes and moves itself');
  assert.equal(earlierAlarm(T0 + 7400, T0 + 7000, T0, 0), null);
  assert.equal(earlierAlarm(T0 + 60_000, null, T0, 0), null);
  assert.equal(earlierAlarm(T0 - 4000, T0 - 4000, T0, 0), null, 'just overdue: about to fire');
  assert.equal(earlierAlarm(T0 - 6000, T0 - 6000, T0, 0), T0 + 50, 'long overdue: it never fired, set again');
  assert.equal(earlierAlarm(T0 + 60_000, T0, T0, ALARM_FAST_WAKES + 1), T0 + alarmDelay(ALARM_FAST_WAKES + 1), 'a braked room stays braked');
});

// Every ballot is in, a person says a line, the bots think again, the table goes quiet. Driven as the Durable Object
// does it: after that one message the only thing that ticks is the alarm.
for (const [what, answer, away] of [['keep their ballots', '{}'], ['change their ballots', '{"target":"abstain"}'], ['change their ballots and one person walked away', '{"target":"abstain"}', 'c']] as const) {
  test(`bots ${what}: the vote still closes early in a sleeping room`, async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: T0 });
    const flush = () => new Promise<void>((r) => setImmediate(r));
    let alarm = 0;
    let asked = 0;
    const core = createRealtimeCore({
      store: new MemoryStateStore(),
      disableRateLimits: true,
      noSnapshotTimer: true,
      saveSnapshot: () => {},
      ai: {
        source: { claim: async (w) => ({ ok: true, granted: w, count: w, dailyLimit: 500, settings: { ...DEFAULT_AI_SETTINGS, enabled: true, online: true } }), reportCall: () => {}, reportError: () => {} },
        runWorkersAi: async () => { asked++; await new Promise((r) => setTimeout(r, 4000)); return { response: answer }; },
      },
      onBotWorkDone: () => { alarm = earlierAlarm(alarm, core.getNextAlarmAt(), Date.now(), 0) ?? alarm; },
    });
    const mgr = core.roomManager;
    for (const id of away ? ['a', 'b', away] : ['a', 'b']) mgr.createOrJoinRoom('QUIET', { id, name: id, avatar: '🙂', elo: 1000 }, { villageSize: 6, now: T0, timerConfig: { dayVoteSec: 120 } });
    mgr.fillBots('QUIET', 'a');
    assert.ok(startPast(mgr, 'QUIET', 'a', { now: T0 }).ok);
    const m = mgr.getMatchState('QUIET')!;
    Object.assign(m, { phase: 'day_voting', gate: undefined, phaseStartedAt: T0, phaseEndsAt: T0 + 120_000, dayVotingBaseEndsAt: T0 + 120_000, botVotePlan: [], voteTalkAt: T0 });
    m.dayVotes = m.players.map((p, i) => ({ voterId: p.id, targetId: m.players[(i + 1) % m.players.length].id })).filter((v) => v.voterId !== away);
    if (away) m.idle = { [away]: true };
    const run = async (ms: number) => {
      for (let at = 0; at < ms; at += 100) {
        t.mock.timers.tick(100);
        await flush();
        if (Date.now() < alarm || m.phase !== 'day_voting' || m.gate) continue;
        await core.tick(Date.now());
        await core.flushSnapshotsNow(true);
        await flush();
        alarm = core.getNextAlarmAt()!;
      }
    };
    alarm = core.getNextAlarmAt()!;
    mgr.botAi!.poke('QUIET');
    await run(1000);
    const said = Date.now();
    m.botReply = { round: m.round, n: 0, lastId: 'q' }; // no bot answers the line: only the re-think is left to report
    const line = mgr.postChat('QUIET', { id: 'q', senderId: 'b', senderName: 'b', text: 'treo a đi mọi người', timestamp: said });
    assert.equal(line.ok ? '' : line.error, '');
    mgr.botAi!.poke('QUIET');
    await flush();
    alarm = core.getNextAlarmAt()!; // the DO re-arms once, after the message
    assert.equal(alarm - said <= 7000, false, 'the bots are still thinking, so the alarm is far off');
    await run(60_000);
    assert.ok(asked > 0, 'no bot thought again: the test proves nothing');
    assert.ok(m.gate || m.phase !== 'day_voting', 'still voting a minute after the last line');
    core.closeAll();
  });
}

test('a room that woke without its AI settings reports the earlier bot votes once it has read them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  let alarm = T0 + 45_000;
  const core = createRealtimeCore({
    store: new MemoryStateStore(),
    noSnapshotTimer: true,
    saveSnapshot: () => {},
    ai: { source: { claim: async (w) => ({ ok: true, granted: w, count: w, dailyLimit: 500, settings: DEFAULT_AI_SETTINGS }), reportCall: () => {}, reportError: () => {} } },
    onBotWorkDone: () => { alarm = earlierAlarm(alarm, core.getNextAlarmAt(), Date.now(), 0) ?? alarm; },
  });
  const mgr = core.roomManager;
  mgr.createOrJoinRoom('COLD', { id: 'a', name: 'a', avatar: '🙂', elo: 1000 }, { villageSize: 6, now: T0 });
  mgr.fillBots('COLD', 'a');
  assert.ok(startPast(mgr, 'COLD', 'a', { now: T0 }).ok);
  const m = mgr.getMatchState('COLD')!;
  const bot = m.players.find((x) => x.isBot)!.id;
  Object.assign(m, { phase: 'day_voting', gate: undefined, phaseEndsAt: T0 + 45_000, dayVotes: [], botVotePlan: [{ botId: bot, askAt: T0 + 5000, at: T0 + 20_000 }] });
  mgr.botAi!.poke('COLD');
  for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
  assert.equal(alarm, T0 + 5000, 'AI is off, so the ballot is due at its slot');
  core.closeAll();
});
