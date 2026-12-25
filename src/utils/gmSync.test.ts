import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHostRoom, type HostSide } from './gmSync';
import type { GMPlayerSeat } from '../server/gmRooms';
import type { RoleId } from '../types/game';

const seat = (n: number, roleId: RoleId, claimed: string | null = `phone${n}`, id = `p_${n}`): GMPlayerSeat =>
  ({ id, seatNumber: n, name: `P${n}`, avatar: '🙂', roleId, roleSource: 'auto_dealt', isAlive: true, claimedByUserId: claimed });
const host = (over: Partial<HostSide> = {}): HostSide => ({ started: false, resetOwed: false, unsent: false, released: new Set(), ...over });
const roles = (seats: GMPlayerSeat[]) => seats.map((s) => s.roleId);

test('with nothing owed the table takes the server as it is', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'villager')] };
  assert.deepEqual(readHostRoom(server, host()).merge([seat(1, 'seer', null), seat(2, 'villager', null)]), server.seats);
});

test('a seat with a phone, removed while offline, does not come back when the server still has it', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'werewolf'), seat(3, 'witch')] };
  const known = new Set(['p_1', 'p_2', 'p_3']);
  const here = [seat(1, 'seer'), seat(2, 'werewolf')];
  assert.deepEqual(readHostRoom(server, host({ unsent: true, known })).merge(here).map((s) => s.id), ['p_1', 'p_2']);
  // Nothing failed any more, yet an older table still arrives: the removed seat stays removed.
  assert.deepEqual(readHostRoom(server, host({ known })).merge(here).map((s) => s.id), ['p_1', 'p_2']);
});

test('a phone that added a seat of its own to a full table is still taken in', () => {
  const server = { status: 'setup' as const, updatedAt: 2, seats: [seat(1, 'seer'), seat(2, 'werewolf'), seat(3, 'villager', 'late', 'p_x1_3')] };
  const known = new Set(['p_1', 'p_2']);
  for (const unsent of [false, true]) {
    const merged = readHostRoom(server, host({ unsent, known })).merge([seat(1, 'seer'), seat(2, 'werewolf')]);
    assert.deepEqual(merged.map((s) => s.id), ['p_1', 'p_2', 'p_x1_3']);
  }
});
