import assert from 'node:assert/strict';
import test from 'node:test';
import { seatLobby, titleCast } from './lobbySeat';
import type { Player } from '../../../types/game';

test('lobby chairs: newcomers take the first free one, nobody else moves', () => {
  const a = seatLobby([], ['host', 'b'], 4);
  assert.deepEqual(a, ['host', 'b', null, null]);
  const b = seatLobby(seatLobby(a, ['host', 'b', 'c'], 4), ['host', 'c'], 4);
  assert.deepEqual(b, ['host', null, 'c', null]);
  assert.deepEqual(seatLobby(b, ['host', 'c', 'd'], 4), ['host', 'd', 'c', null]);
  assert.equal(seatLobby(b, ['host', 'c', 'd', 'e', 'f'], 4).filter(Boolean).length, 5);
});

test('the home screen shows the faces of a held seat and nothing of its match', () => {
  const wolf = { id: 'me', name: 'Huy', avatar: '🙂', hat: 'straw', cloakColor: 3, roleId: 'werewolf', isAlive: true, loverId: 'b', protectedLastNight: true } as Player;
  const dead = { id: 'b', name: 'Lan', avatar: '🙂', roleId: 'wolf_pup', isAlive: false, lynched: true, loverId: 'me' } as Player;
  assert.deepEqual(titleCast([wolf, dead]), [
    { id: 'me', name: 'Huy', avatar: '🙂', hat: 'straw', cloakColor: 3, roleId: 'villager', isAlive: true },
    { id: 'b', name: 'Lan', avatar: '🙂', hat: undefined, cloakColor: undefined, roleId: 'villager', isAlive: true },
  ]);
});
