// Drives rooms the way Cloudflare does: wake only at the time getNextTickAt asks for.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALARM_FAST_WAKES, alarmDelay, countStuckWake } from './alarmBrake.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';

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
