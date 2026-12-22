import assert from 'node:assert/strict';
import test from 'node:test';
import { seatLobby } from './lobbySeat';

test('lobby chairs: newcomers take the first free one, nobody else moves', () => {
  const a = seatLobby([], ['host', 'b'], 4);
  assert.deepEqual(a, ['host', 'b', null, null]);
  const b = seatLobby(seatLobby(a, ['host', 'b', 'c'], 4), ['host', 'c'], 4);
  assert.deepEqual(b, ['host', null, 'c', null]);
  assert.deepEqual(seatLobby(b, ['host', 'c', 'd'], 4), ['host', 'd', 'c', null]);
  assert.equal(seatLobby(b, ['host', 'c', 'd', 'e', 'f'], 4).filter(Boolean).length, 5);
});
