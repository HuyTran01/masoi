import test from 'node:test';
import assert from 'node:assert/strict';
import type { Player, RoleId } from '../types/game.ts';
import { calledSeats, roleCounts, roleSentence } from './gmRoles.ts';

const table = (...roles: RoleId[]): Player[] => roles.map((roleId, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, avatar: '', roleId, isAlive: true }));
const lit = (role: RoleId, players: Player[]) => [...calledSeats(role, players)];

test('the wolf call lights every living wolf, the Pup included, and no dead one', () => {
  const players = table('werewolf', 'seer', 'wolf_pup', 'werewolf', 'traitor');
  players[3].isAlive = false;
  assert.deepEqual(lit('werewolf', players), ['p1', 'p3']);
});

test('a Cursed who has turned opens their eyes with the pack', () => {
  const players = table('werewolf', 'cursed', 'villager');
  assert.deepEqual(lit('werewolf', players), ['p1']);
  players[1].roleId = 'werewolf'; // bitten: the match now holds them as a wolf
  assert.deepEqual(lit('werewolf', players), ['p1', 'p2']);
});

test('each power call lights its own holder', () => {
  const players = table('bodyguard', 'hunter', 'witch', 'seer', 'cupid', 'doppelganger', 'werewolf');
  for (const [i, role] of (['bodyguard', 'hunter', 'witch', 'seer', 'cupid', 'doppelganger'] as const).entries())
    assert.deepEqual(lit(role, players), [`p${i + 1}`], role);
});

test('a dead or spent holder is still lit for the fake call, but never next to a living one', () => {
  const players = table('seer', 'villager', 'werewolf');
  players[0].isAlive = false;
  assert.deepEqual(lit('seer', players), ['p1']);
  players[0].isAlive = true;
  players[0].hasUsedPower = true;
  assert.deepEqual(lit('seer', players), ['p1']);
  players[1].roleId = 'seer'; // a Doppelganger who took over
  assert.deepEqual(lit('seer', players), ['p2']);
});

test('the deck reads as counts, wolves first and villagers last, whatever the seat order', () => {
  const deck: RoleId[] = ['villager', 'seer', 'werewolf', 'villager', 'werewolf'];
  assert.deepEqual(roleCounts(deck), [['werewolf', 2], ['seer', 1], ['villager', 2]]);
  assert.deepEqual(roleCounts(deck), roleCounts([...deck].reverse()));
  const read = (lang: 'vi' | 'en') => roleSentence(lang, deck).replace(/\u00a0/g, ' ');
  assert.match(roleSentence('vi', deck), /2\u00a0Ma\u00a0Sói/);
  assert.equal(read('vi'), 'Ván này có 2 Ma Sói, 1 Tiên Tri, 2 Dân Làng.');
  assert.match(read('en'), /^This game has 2 Werewolves, 1 Seer, 2 Villagers\.$/);
  assert.deepEqual(roleCounts(['seer', null, undefined]), [['seer', 1]]);
  assert.equal(roleSentence('vi', [null]), '');
});
