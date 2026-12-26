import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discussDefault, isOldView, readHostRoom, type HostSide } from './gmSync';
import type { GMPlayerSeat } from '../server/gmRooms';
import type { RoleId } from '../types/game';

const seat = (n: number, roleId: RoleId, claimed: string | null = `phone${n}`, id = `p_${n}`): GMPlayerSeat =>
  ({ id, seatNumber: n, name: `P${n}`, avatar: '🙂', roleId, roleSource: 'auto_dealt', isAlive: true, claimedByUserId: claimed });
const host = (over: Partial<HostSide> = {}): HostSide => ({ started: false, resetOwed: false, unsent: false, released: new Set(), ...over });
const roles = (seats: GMPlayerSeat[]) => seats.map((s) => s.roleId);

test('with nothing owed the table takes the server as it is', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'villager')] };
  assert.deepEqual(readHostRoom(server, host())!.merge([seat(1, 'seer', null), seat(2, 'villager', null)]), server.seats);
});

test('a seat with a phone, removed while offline, does not come back when the server still has it', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'werewolf'), seat(3, 'witch')] };
  const known = new Set(['p_1', 'p_2', 'p_3']);
  const here = [seat(1, 'seer'), seat(2, 'werewolf')];
  assert.deepEqual(readHostRoom(server, host({ unsent: true, known }))!.merge(here).map((s) => s.id), ['p_1', 'p_2']);
  // Nothing failed any more, yet an older table still arrives: the removed seat stays removed.
  assert.deepEqual(readHostRoom(server, host({ known }))!.merge(here).map((s) => s.id), ['p_1', 'p_2']);
});

test('a phone that added a seat of its own to a full table is still taken in', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'werewolf'), seat(3, 'villager', 'late', 'p_x1_3')] };
  const known = new Set(['p_1', 'p_2']);
  for (const unsent of [false, true]) {
    const merged = readHostRoom(server, host({ unsent, known }))!.merge([seat(1, 'seer'), seat(2, 'werewolf')]);
    assert.deepEqual(merged.map((s) => s.id), ['p_1', 'p_2', 'p_x1_3']);
  }
});

test('an old answer that lands after "new match" was accepted never brings last match\'s roles back', () => {
  const dealt = [seat(1, 'villager'), seat(2, 'seer')];
  // Asked before the reset, answered after it: the server still said the old match was on.
  const late = { status: 'in_match' as const, updatedAt: 5, seats: [seat(1, 'werewolf'), seat(2, 'witch')] };
  assert.equal(readHostRoom(late, host({ seen: 9 })), null);
  // Without a number to go by (the page was reloaded), a running match is still not this table's.
  const read = readHostRoom(late, host());
  assert.deepEqual(roles(read!.merge(dealt)), ['villager', 'seer']);
  assert.equal(read!.behind, true);
});

test('an old answer from the same seating never takes back a role the moderator has since set', () => {
  const late = { status: 'setup' as const, updatedAt: 5, seats: [seat(1, 'villager')] };
  assert.equal(readHostRoom(late, host({ seen: 6 })), null);
  assert.ok(readHostRoom(late, host({ seen: 5 })), 'the same table again is news to nobody, and harmless');
});

test('once the clock has run today, landing on the usual length again does not make +15 the usual', () => {
  // Ran out to 0, +15 six times (90, the usual), and a seventh.
  assert.equal(discussDefault(90, { seconds: 90, running: false, ran: true }, 105), 90);
  // Never run yet: this is how the table's discussion length is set.
  assert.equal(discussDefault(90, { seconds: 90, running: false, ran: false }, 105), 105);
});

test('a phone ignores a view older than the one it shows (a slow poll answering after the socket)', () => {
  assert.equal(isOldView({ code: 'GM-1', updatedAt: 9 }, { code: 'GM-1', updatedAt: 5 }), true);
  assert.equal(isOldView({ code: 'GM-1', updatedAt: 9 }, { code: 'GM-1', updatedAt: 9 }), false);
  // Another room counts its own versions, and a phone showing nothing takes what comes.
  assert.equal(isOldView({ code: 'GM-1', updatedAt: 9 }, { code: 'GM-2', updatedAt: 5 }), false);
  assert.equal(isOldView(null, { code: 'GM-1', updatedAt: 5 }), false);
});

test('an answer that still holds a removed seat gets the removal sent again, three times and no more', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'werewolf'), seat(3, 'witch')] };
  const here = [seat(1, 'seer'), seat(2, 'werewolf')];
  // Nothing failed and no reset is owed: only the extra seat says the server is behind.
  const side = host({ known: new Set(['p_1', 'p_2', 'p_3']), here, resent: new Map() });
  assert.deepEqual(Array.from({ length: 5 }, () => readHostRoom(server, side)!.behind), [true, true, true, false, false]);
  assert.deepEqual(readHostRoom(server, side)!.merge(here).map((s) => s.id), ['p_1', 'p_2']);
});

test('a server that holds no removed seat is not behind', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(3, 'villager', 'late', 'p_x1_3')] };
  const side = host({ known: new Set(['p_1']), here: [seat(1, 'seer')], resent: new Map() });
  assert.equal(readHostRoom(server, side)!.behind, false);
});
