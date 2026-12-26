// Village names meet version 12's absent players and reopened lobby: a seat keeps the name it was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { startPast } from './testGate.ts';
import { isVillageName, readsAlike } from '../game/villageNames.ts';
import type { RoleId } from '../types/game.ts';

const T0 = 1_800_000_000_000;

/** p1 and p2 both drew "Cu Tèo" before walking in, so p2 was given another name; p3 is "Bà Tám"; bots up to 8. */
function table() {
  const mgr = new RealtimeRoomManager();
  const asked: Record<string, string> = { p1: 'Cu Tèo', p2: 'Cu Tèo', p3: 'Bà Tám' };
  const user = (id: string, name = asked[id]) => ({ id, name, avatar: '🙂', elo: 1500 });
  const join = (id: string, now = T0, name = asked[id]) =>
    mgr.createOrJoinRoom('NAMES', user(id, name), { villageSize: 8, now, net: `10.0.0.${id.slice(1)}` });
  for (const id of ['p1', 'p3', 'p2']) assert.ok(join(id).ok); // p3 first, so p2's drawn name can never be theirs
  const room = () => mgr.getRoom('NAMES')!;
  const nameOf = (id: string) => room().participants.find((p) => p.id === id)!.name;
  const drawn = nameOf('p2');
  assert.ok(isVillageName(drawn) && !readsAlike(drawn, 'Cu Tèo'), drawn);
  const apart = () => {
    const names = room().participants.map((p) => p.name);
    assert.ok(names.every((a, i) => names.every((b, j) => i === j || !readsAlike(a, b))), names.join(', '));
  };
  return { mgr, join, room, nameOf, drawn, apart };
}

/** The same table mid-match: p1 is the only Wolf. */
function playing() {
  const t = table();
  t.mgr.fillBots('NAMES', 'p1');
  const roles = Object.fromEntries(t.room().participants.map((p) => [p.id, p.id === 'p1' ? 'werewolf' : 'villager'] as [string, RoleId]));
  assert.ok(startPast(t.mgr, 'NAMES', 'p1', { now: T0, customRoles: roles }).ok);
  const m = () => t.mgr.getMatchState('NAMES')!;
  const seat = (id: string) => m().players.find((p) => p.id === id)!.name;
  const until = (done: () => boolean) => {
    for (let i = 0; i < 60 && !done(); i++) t.mgr.tickRoom('NAMES', m().phaseEndsAt + 1);
    assert.ok(done(), `stuck in ${m().phase}`);
  };
  const at = () => m().phaseStartedAt + 1000;
  const finish = () => {
    until(() => m().phase === 'day_voting');
    for (const x of m().players) x.isAlive = x.id === 'p1' || x.id === 'p3';
    m().dayVotes = [{ voterId: 'p3', targetId: 'p1' }];
    m().botVotePlan = [];
    m().mayorId = 'p3';
    until(() => m().phase === 'game_over');
  };
  return { ...t, m, seat, until, at, finish };
}

test('the drawn name survives the other holder leaving, and a restart of the server', () => {
  const { mgr, join, nameOf, drawn } = table();
  mgr.leaveRoom('NAMES', 'p1', { now: T0 + 1 });
  assert.ok(join('p2', T0 + 2).ok);
  assert.equal(nameOf('p2'), drawn);
  const restored = new RealtimeRoomManager();
  restored.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot('NAMES'))));
  restored.createOrJoinRoom('NAMES', { id: 'p2', name: 'Cu Tèo', avatar: '🙂', elo: 1500 }, { now: T0 + 4 });
  assert.equal(restored.getRoom('NAMES')!.participants.find((p) => p.id === 'p2')!.name, drawn);
});

test('a lost link, a bot on the seat and the way back: the same name all along', () => {
  const t = playing();
  assert.equal(t.seat('p2'), t.drawn);
  t.until(() => t.m().phase === 'day_discussion');
  t.m().idle = { p2: true }; // they stopped answering, then the link went
  t.mgr.leaveRoom('NAMES', 'p2', { isDisconnect: true, now: t.at() });
  t.until(() => t.m().standIn?.p2 === 'away');
  assert.equal(t.seat('p2'), t.drawn);
  // What the village is told names the seat, not what the phone asked for.
  const told = () => t.room().chatMessages.filter((c) => c.isNotice).map((c) => c.text);
  assert.ok(told().includes(`${t.drawn} rớt mạng.`), told().join(' | '));
  assert.ok(t.join('p2', t.at()).ok);
  assert.equal(t.m().standIn?.p2, undefined, 'the seat is theirs again');
  assert.deepEqual([t.seat('p2'), t.nameOf('p2')], [t.drawn, t.drawn]);
  t.mgr.leaveRoom('NAMES', 'p2', { now: t.at() });
  assert.ok(told().includes(`${t.drawn} đã rời ván, máy chơi hộ.`), told().join(' | '));
});

test('after the match: back to the room, a reload and the next deal keep every name', () => {
  const t = playing();
  t.finish();
  assert.equal(t.room().status, 'waiting');
  const before = t.room().participants.map((p) => p.name);
  for (const id of ['p1', 'p2', 'p3']) {
    assert.ok(t.mgr.backToRoom('NAMES', id, t.at()).ok);
    assert.ok(t.join(id, t.at()).ok); // the page reloads and asks again under the name it has always had
  }
  assert.deepEqual(t.room().participants.map((p) => p.name), before);
  assert.ok(startPast(t.mgr, 'NAMES', 'p1', { now: t.at() + 1000 }).ok);
  assert.deepEqual(t.m().players.map((p) => p.name), before);
});

test('a newcomer after the match cannot take the name of a seat still held for somebody offline', () => {
  const t = playing();
  t.until(() => t.m().phase === 'day_discussion');
  t.mgr.leaveRoom('NAMES', 'p2', { isDisconnect: true, now: t.at() });
  t.finish();
  assert.ok(t.room().participants.some((p) => p.id === 'p2'), 'the seat is still held');
  assert.ok(t.join('p4', t.at(), t.drawn).ok); // takes a bot's chair
  assert.ok(t.join('p5', t.at(), 'Cu Tèo').ok);
  t.apart();
  assert.ok(t.join('p2', t.at()).ok);
  assert.equal(t.nameOf('p2'), t.drawn);
});

test('a name changed in the waiting room is the one everybody gets, drawn again only if it is taken', () => {
  const { join, nameOf, apart } = table();
  assert.ok(join('p2', T0 + 1, 'Tư Ếch').ok);
  assert.equal(nameOf('p2'), 'Tư Ếch');
  assert.ok(join('p2', T0 + 2, 'Bà Tám').ok); // p3 has it
  assert.notEqual(nameOf('p2'), 'Bà Tám');
  assert.ok(join('p2', T0 + 3, 'Huy').ok);
  assert.equal(nameOf('p2'), 'Huy');
  apart();
});

test('reconnecting under the name the seat holds never renames it, whatever others are called', () => {
  const mgr = new RealtimeRoomManager();
  const join = (id: string, name: string) => mgr.createOrJoinRoom('NAMES', { id, name, avatar: '🙂', elo: 1500 }, { villageSize: 6, now: T0 });
  join('a', 'Cu Tèo');
  join('b', 'Cu Tèo 2'); // typed by hand: it reads like the village name
  join('a', 'Cu Tèo');
  assert.deepEqual(mgr.getRoom('NAMES')!.participants.map((p) => p.name), ['Cu Tèo', 'Cu Tèo 2']);
});

test('a drawn name given up during a match is not owed back after the server reloads', () => {
  const t = playing(); // p1 holds "Cu Tèo", p2 asked for it and was given another
  assert.ok(t.join('p2', t.at(), 'Nam').ok);
  const mgr = new RealtimeRoomManager();
  mgr.importSnapshot(JSON.parse(JSON.stringify(t.mgr.exportSnapshot('NAMES'))));
  mgr.getMatchState('NAMES')!.phase = 'game_over';
  mgr.getRoom('NAMES')!.status = 'waiting';
  assert.ok(startPast(mgr, 'NAMES', 'p1', { now: T0 }).ok);
  mgr.getMatchState('NAMES')!.phase = 'game_over';
  mgr.getRoom('NAMES')!.status = 'waiting';
  mgr.leaveRoom('NAMES', 'p1', { now: T0 + 1 });
  assert.ok(mgr.createOrJoinRoom('NAMES', { id: 'p2', name: 'Cu Tèo', avatar: '🙂', elo: 1500 }, { now: T0 + 2 }).ok);
  assert.equal(mgr.getRoom('NAMES')!.participants.find((p) => p.id === 'p2')!.name, 'Cu Tèo');
});
