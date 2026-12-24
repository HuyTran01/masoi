// After a match: the room is a lobby again, each player comes back when they like, newcomers hear nothing of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createRealtimeCore, WS_OPEN, type CoreSocket } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { startPast } from './testGate.ts';
import type { RoleId } from '../types/game.ts';

const T0 = 1_800_000_000_000;

/** Three people (p1 hosts), five bots, one match played to its end: p1 is the only Wolf and gets lynched. */
function finished(before?: (mgr: RealtimeRoomManager) => void) {
  const mgr = new RealtimeRoomManager();
  const ids = ['p1', 'p2', 'p3'];
  const user = (id: string) => ({ id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 });
  for (const id of ids) mgr.createOrJoinRoom('AFTER', user(id), { villageSize: 8, now: T0, net: `10.0.0.${ids.indexOf(id)}` });
  mgr.fillBots('AFTER', 'p1');
  const all = mgr.getRoom('AFTER')!.participants.map((p) => p.id);
  const customRoles = Object.fromEntries(all.map((id) => [id, id === 'p1' ? 'werewolf' : 'villager'] as [string, RoleId]));
  assert.ok(startPast(mgr, 'AFTER', 'p1', { now: T0, customRoles }).ok);
  const m = () => mgr.getMatchState('AFTER')!;
  const room = () => mgr.getRoom('AFTER')!;
  const until = (done: () => boolean) => {
    for (let i = 0; i < 60 && !done(); i++) mgr.tickRoom('AFTER', m().phaseEndsAt + 1);
    assert.ok(done(), `stuck in ${m().phase}`);
  };
  until(() => m().phase === 'day_voting');
  mgr.postChat('AFTER', { id: 'c1', senderId: 'p3', senderName: 'P3', text: 'trong ván', timestamp: T0 + 1 });
  for (const x of m().players) x.isAlive = x.id === 'p1' || x.id === 'p3';
  m().dayVotes = [{ voterId: 'p3', targetId: 'p1' }];
  m().botVotePlan = [];
  m().mayorId = 'p3';
  before?.(mgr);
  until(() => m().phase === 'game_over');
  const now = m().phaseStartedAt + 1000;
  const view = (id: string) => mgr.getMatchViewForUser('AFTER', id, now);
  const seen = (id: string) => mgr.getSanitizedRoomForUser('AFTER', id)!;
  const join = (id: string, at = now) => mgr.createOrJoinRoom('AFTER', user(id), { now: at, net: '10.0.1.9', createIfMissing: false });
  return { mgr, m, room, view, seen, join, now, all };
}

test('the match ends: the room waits again, nobody is moved, everyone still reads the result', () => {
  const { mgr, room, view, seen, now, all } = finished();
  assert.equal(room().status, 'waiting');
  assert.deepEqual(room().reviewing, ['p1', 'p2', 'p3']);
  assert.deepEqual(room().participants.map((p) => p.id), all);
  assert.equal(view('p2')!.phase, 'game_over');
  assert.equal(seen('p2').matchRoles!.p1, 'werewolf');
  assert.ok(seen('p2').chatMessages.some((c) => c.id === 'c1'), 'the match chat is still theirs');
  assert.ok(mgr.listOpenRooms().some((r) => r.code === 'AFTER'), 'listed');
  mgr.tickRoom('AFTER', now + 9 * 60_000);
  assert.ok(mgr.getRoom('AFTER'), 'the finished match no longer counts down to closing the room');
});

test('back to the room: only that seat, and it keeps everything but the finished match', () => {
  const { mgr, room, view, seen, now } = finished();
  const before = room().participants.find((p) => p.id === 'p2');
  assert.ok(mgr.backToRoom('AFTER', 'p2', now).ok);
  assert.ok(mgr.backToRoom('AFTER', 'p2', now).ok, 'twice is harmless');
  assert.deepEqual(room().reviewing, ['p1', 'p3']);
  assert.deepEqual(room().participants.find((p) => p.id === 'p2'), before);
  assert.equal(view('p2'), null);
  assert.equal(seen('p2').matchRoles, undefined);
  assert.equal(view('p3')!.phase, 'game_over', 'nobody else moved');
  assert.equal(mgr.backToRoom('AFTER', 'stranger', now).ok, false);
});

test('a newcomer gets a lobby and nothing of the match: no roles, view, chat, ghosts or pack', () => {
  const { mgr, room, view, seen, join, now } = finished();
  mgr.postChat('AFTER', { id: 'g1', senderId: 'p2', senderName: 'P2', text: 'ma', timestamp: now, isGhost: true });
  mgr.postChat('AFTER', { id: 'c2', senderId: 'p3', senderName: 'P3', text: 'sau ván', timestamp: now });
  assert.ok(join('new').ok, 'takes a bot seat in a full room');
  assert.equal(view('new'), null);
  const got = seen('new');
  assert.equal(got.matchRoles, undefined);
  assert.deepEqual(got.chatMessages.map((c) => c.id), ['c2'], 'the lobby talk since, nothing from the match');
  assert.deepEqual(got.votes, {});
  assert.ok(!JSON.stringify(got).includes('werewolf'));
  assert.deepEqual(room().reviewing, ['p1', 'p2', 'p3'], 'a newcomer is not on any result screen');
  // Both sides read what is said now.
  assert.ok(seen('p3').chatMessages.some((c) => c.id === 'c2'));
});

test('a seat given up and taken again is a newcomer', () => {
  const { mgr, room, view, join, now } = finished();
  mgr.leaveRoom('AFTER', 'p2', { now });
  assert.deepEqual(room().reviewing, ['p1', 'p3']);
  assert.ok(join('p2').ok);
  assert.equal(view('p2'), null);
});

test('the host runs the lobby while others still read, and Start deals everyone who holds a seat', () => {
  const { mgr, m, room, view, seen, join, now } = finished();
  assert.ok(mgr.backToRoom('AFTER', 'p1', now).ok);
  const bot = room().participants.find((p) => p.isBot)!.id;
  assert.ok(mgr.kickParticipant('AFTER', 'p1', bot).ok);
  assert.ok(mgr.addBot('AFTER', 'p1').ok);
  assert.ok(mgr.updateConfig('AFTER', 'p1', { isPrivate: true }).ok);
  assert.ok(!mgr.listOpenRooms().some((r) => r.code === 'AFTER'));
  assert.equal(view('p2')!.phase, 'game_over', 'the reader keeps the result');
  assert.ok(join('new').ok);
  assert.ok(mgr.startMatch('AFTER', 'p1', { now: now + 5 }).ok);
  assert.equal(m().matchId, 2);
  for (const id of ['p1', 'p2', 'p3', 'new']) assert.ok(m().players.some((p) => p.id === id), id);
  assert.equal(room().reviewing, undefined);
  assert.equal(m().gate?.kind, 'start', 'the 30 s gate waits for the late ones');
  assert.deepEqual(seen('p2').chatMessages.filter((c) => !c.isSystem), [], 'chat starts over');
  assert.equal(m().standIn, undefined);
});

test('an old page still sends room:restart: it deals straight from the reopened room', () => {
  const { mgr, m, room } = finished();
  assert.ok(mgr.restartMatch('AFTER', 'p1', { now: m().phaseStartedAt + 2000 }).ok);
  assert.equal(room().status, 'in_match');
  assert.equal(m().matchId, 2);
});

test('reload and hibernation keep who is back and who is still reading', () => {
  const { mgr, now } = finished();
  mgr.backToRoom('AFTER', 'p2', now);
  const woke = new RealtimeRoomManager();
  woke.importAllSnapshots(JSON.parse(JSON.stringify(mgr.exportAllSnapshots())), now + 1000, now, { preservePhaseClocks: true });
  assert.deepEqual(woke.getRoom('AFTER')!.reviewing, ['p1', 'p3']);
  woke.createOrJoinRoom('AFTER', { id: 'p2', name: 'P2', avatar: '🙂', elo: 1500 }, { now: now + 1000, createIfMissing: false });
  woke.createOrJoinRoom('AFTER', { id: 'p3', name: 'P3', avatar: '🙂', elo: 1500 }, { now: now + 1000, createIfMissing: false });
  assert.equal(woke.getMatchViewForUser('AFTER', 'p2', now + 1000), null);
  assert.equal(woke.getMatchViewForUser('AFTER', 'p3', now + 1000)!.phase, 'game_over');
});

test('the host leaving or dropping hands the lobby on by the lobby rules', () => {
  const left = finished();
  left.mgr.leaveRoom('AFTER', 'p1', { now: left.now });
  assert.equal(left.room().hostId, 'p2');

  const dropped = finished();
  dropped.mgr.leaveRoom('AFTER', 'p1', { isDisconnect: true, now: dropped.now });
  dropped.mgr.tickRoom('AFTER', dropped.now + 1000);
  assert.equal(dropped.room().hostId, 'p1', 'a reload keeps the crown');
  dropped.mgr.tickRoom('AFTER', dropped.now + 61_000);
  assert.equal(dropped.room().hostId, 'p2');
});

test('a match longer than the AFK limit: the host keeps the crown when the room reopens', () => {
  const { mgr, room, now } = finished((mgr) => mgr.markActive('AFTER', 'p1', T0 - 10 * 60_000));
  mgr.tickRoom('AFTER', now);
  assert.equal(room().hostId, 'p1');
});

test('offline when the match ends: a lobby grace from the end, then the seat is free', () => {
  const { mgr, room } = finished((mgr) => {
    mgr.leaveRoom('AFTER', 'p2', { isDisconnect: true, now: mgr.getMatchState('AFTER')!.phaseStartedAt });
  });
  const end = mgr.getMatchState('AFTER')!.phaseStartedAt;
  assert.ok((room().participants.find((p) => p.id === 'p2')!.disconnectedAt ?? 0) >= end);
  mgr.tickRoom('AFTER', end + 5000);
  assert.ok(room().participants.some((p) => p.id === 'p2'));
  mgr.tickRoom('AFTER', end + 181_000);
  assert.ok(!room().participants.some((p) => p.id === 'p2'), 'not held for ever');
});

/** Everything a newcomer's socket receives on joining: a room that has played a match, or a fresh one. */
async function joinFrames(afterAMatch: boolean) {
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true });
  await core.ready;
  const connect = (i: number) => {
    const got: Array<{ type: string; room?: Record<string, unknown> & { chatMessages: unknown[] } }> = [];
    const sock: CoreSocket = { readyState: WS_OPEN, close() {}, send: (raw: string) => void got.push(JSON.parse(raw)) };
    const h = core.onConnection(sock, `10.0.2.${i}`);
    const send = async (msg: object) => {
      await h.onMessage(JSON.stringify({ code: 'WIRE', ...msg }));
      await new Promise((r) => setTimeout(r, 15));
    };
    return { got, send };
  };
  const host = connect(1);
  await host.send({ type: 'room:join', user: { id: 'host', name: 'Host', avatar: '🙂' }, villageSize: 8 });
  if (afterAMatch) {
    await host.send({ type: 'room:fill_bots' });
    await host.send({ type: 'room:start' });
    const m = core.roomManager.getMatchState('WIRE')!;
    m.gate = null;
    Object.assign(m, { phase: 'day_voting', phaseEndsAt: Date.now() - 1, dayVotes: [] });
    for (const p of m.players) p.isAlive = p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup';
    await core.tick(Date.now());
    assert.equal(core.roomManager.getRoom('WIRE')!.status, 'waiting');
    await host.send({ type: 'room:back_to_lobby' });
    for (const p of core.roomManager.getRoom('WIRE')!.participants.filter((x) => x.isBot)) await host.send({ type: 'room:kick', targetId: p.id });
  }
  const guest = connect(2);
  await guest.send({ type: 'room:join', user: { id: 'guest', name: 'Guest', avatar: '🙂' } });
  core.closeAll();
  return guest.got;
}

test('on the wire: a newcomer after a match gets what a newcomer to a fresh room gets', async () => {
  const [after, fresh] = [await joinFrames(true), await joinFrames(false)];
  assert.deepEqual(after.map((f) => f.type), fresh.map((f) => f.type));
  assert.ok(!after.some((f) => f.type === 'room:match_state'));
  const room = (frames: typeof after) => frames.find((f) => f.type === 'room:state')!.room!;
  // The one extra key says the lobby follows a match: who is still on the result screen (nobody left here).
  assert.deepEqual(Object.keys(room(after)).filter((k) => k !== 'reviewing').sort(), Object.keys(room(fresh)).sort());
  assert.deepEqual(room(after).reviewing, []);
  assert.deepEqual(room(after).votes, {});
  assert.ok(room(after).chatMessages.every((c) => !(c as { past?: boolean }).past));
});

/** Night 1, one Wolf (p2) and the host left alive: whatever happens to p1, the dawn ends the match. */
function lastNight() {
  const mgr = new RealtimeRoomManager();
  for (const [i, id] of ['p1', 'p2', 'p3'].entries()) mgr.createOrJoinRoom('CROWN', { id, name: id.toUpperCase(), avatar: '🙂', elo: 1500 }, { villageSize: 6, now: T0, net: `10.0.0.${i}` });
  mgr.fillBots('CROWN', 'p1');
  const all = mgr.getRoom('CROWN')!.participants.map((p) => p.id);
  assert.ok(startPast(mgr, 'CROWN', 'p1', { now: T0, customRoles: Object.fromEntries(all.map((id) => [id, id === 'p2' ? 'werewolf' : 'villager'] as [string, RoleId])) }).ok);
  const m = () => mgr.getMatchState('CROWN')!;
  for (const x of m().players) x.isAlive = x.id === 'p1' || x.id === 'p2';
  assert.equal(m().phase, 'night');
  const finish = (on = mgr) => {
    const s = () => on.getMatchState('CROWN')!;
    for (let i = 0; i < 60 && s().phase !== 'game_over'; i++) on.tickRoom('CROWN', s().phaseEndsAt + 1);
    assert.equal(s().phase, 'game_over');
  };
  return { mgr, m, finish };
}

/** The one rule: whoever holds the crown sits in the room. */
function crowned(mgr: RealtimeRoomManager, code = 'CROWN') {
  const room = mgr.getRoom(code)!;
  assert.ok(room.participants.some((p) => !p.isBot && p.id === room.hostId), `${room.hostId} holds the crown from outside`);
  assert.deepEqual(room.participants.filter((p) => p.isHost).map((p) => p.id), [room.hostId]);
  return room.hostId;
}

test('the host leaves in the night and that night ends the match: the lobby has a host at once', () => {
  const { mgr, m, finish } = lastNight();
  mgr.leaveRoom('CROWN', 'p1', { now: T0 + 100 });
  assert.equal(mgr.getRoom('CROWN')!.hostId, 'p1', 'not a word of it in the night');
  finish();
  assert.equal(mgr.getRoom('CROWN')!.status, 'waiting');
  const host = crowned(mgr);
  assert.ok(mgr.startMatch('CROWN', host, { now: m().phaseStartedAt + 2000 }).ok);
});

test('the host leaves in the night and the room sleeps before the crown moved', () => {
  const { mgr, finish } = lastNight();
  mgr.leaveRoom('CROWN', 'p1', { now: T0 + 100 });
  const woke = new RealtimeRoomManager();
  woke.importAllSnapshots(JSON.parse(JSON.stringify(mgr.exportAllSnapshots())), T0 + 500, T0 + 200, { preservePhaseClocks: true });
  assert.equal(woke.getRoom('CROWN')!.hostId, 'p1', 'the night still runs');
  finish(woke);
  crowned(woke);
});

test('a room saved with nobody wearing the crown gets a host on loading, in the lobby too', () => {
  const { mgr, finish } = lastNight();
  finish();
  const saved = JSON.parse(JSON.stringify(mgr.exportAllSnapshots()));
  saved[0].room.hostId = 'gone';
  for (const load of ['all', 'one'] as const) {
    const woke = new RealtimeRoomManager();
    if (load === 'all') woke.importAllSnapshots(saved, T0 + 500_000, T0 + 500_000, { preservePhaseClocks: true });
    else {
      woke.importSnapshot(saved[0]);
      woke.tickRoom('CROWN', saved[0].room.updatedAt + 1000);
    }
    crowned(woke);
  }
});

test('the host only dropped when the match ended: the crown waits out the lobby rules', () => {
  const { mgr, m, finish } = lastNight();
  mgr.leaveRoom('CROWN', 'p1', { isDisconnect: true, now: T0 + 100 });
  finish();
  mgr.tickRoom('CROWN', m().phaseStartedAt + 500);
  assert.equal(mgr.getRoom('CROWN')!.hostId, 'p1');
});

test('the last person leaving still closes the room', () => {
  const { mgr } = lastNight();
  for (const id of ['p2', 'p3', 'p1']) mgr.leaveRoom('CROWN', id, { now: T0 + 100 });
  assert.equal(mgr.getRoom('CROWN'), null);
});
