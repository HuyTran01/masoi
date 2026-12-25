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
