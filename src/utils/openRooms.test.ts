import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullRoomsLast, isFullRoom } from './openRooms.ts';

const room = (code: string, humanCount: number, playerCount = humanCount) => ({ code, humanCount, playerCount, villageSize: 8 });

test('a room is full once people hold every chair; a bot gives its chair up', () => {
  assert.equal(isFullRoom(room('A', 8)), true);
  assert.equal(isFullRoom(room('B', 7)), false);
  assert.equal(isFullRoom(room('C', 2, 8)), false);
});

test('full rooms go after the rooms with a chair, the rest keep their order', () => {
  const list = [room('FULL', 8), room('ONE', 1), room('BOTS', 2, 8), room('FULL2', 8)];
  assert.deepEqual(fullRoomsLast(list).map((r) => r.code), ['ONE', 'BOTS', 'FULL', 'FULL2']);
  assert.equal(list[0].code, 'FULL', 'the list it was given is left alone');
});
