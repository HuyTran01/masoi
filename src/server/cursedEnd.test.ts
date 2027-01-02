// The last night: the Couple already dead, one Wolf, the Cursed and one Villager. Whoever is bitten, it is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkWinCondition, resolveNightActions } from '../game/rules.ts';
import type { Player, RoleId } from '../types/game.ts';

const seat = (id: string, roleId: RoleId, isAlive = true, loverId?: string): Player =>
  ({ id, name: id, avatar: '', isAlive, roleId, isBot: id !== 'me', ...(loverId ? { loverId } : {}) }) as unknown as Player;

const table = [
  seat('soi', 'werewolf'),
  seat('bansoi', 'cursed'),
  seat('dan', 'witch'),
  seat('cupid', 'cupid', false, 'nguoiyeu'),
  seat('nguoiyeu', 'villager', false, 'cupid'),
  seat('soi_chet', 'werewolf', false),
];
const dawn = (players: Player[], wolfTargetId: string) => checkWinCondition(resolveNightActions(players, { wolfTargetId } as never, 6 as never).updatedPlayers);

for (const bite of ['bansoi', 'dan'])
  test(`the Couple dead, the Wolf bites ${bite}: the Wolves have won at dawn`, () => {
    const win = dawn(table, bite);
    assert.deepEqual([win.isOver, win.winner], [true, 'werewolves']);
  });

test('one more Villager alive, and bitten: the Cursed untouched, the match goes on', () => {
  assert.equal(dawn([...table, seat('phuoc', 'villager')], 'phuoc').isOver, false);
});
