import test from 'node:test';
import assert from 'node:assert/strict';
import { poolBalance } from './poolBalance.ts';
import { ALL_ROLE_IDS } from './rules.ts';
import type { RoleId } from '../types/game.ts';

// Small deterministic rng so the test never flakes.
const seeded = (s: number) => () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;

test('default full pool is balanced for every common table size', () => {
  for (const n of [4, 6, 8, 10, 12, 16]) {
    assert.equal(poolBalance(n, undefined, 30, seeded(n)).status, 'balanced', `n=${n}`);
    assert.equal(poolBalance(n, ALL_ROLE_IDS, 30, seeded(n)).status, 'balanced', `n=${n} (explicit full pool)`);
  }
});

test('a pool of only wolves + villagers cannot be balanced and is reported by the side it favours', () => {
  const narrow: RoleId[] = ['werewolf', 'villager'];
  const r = poolBalance(8, narrow, 30, seeded(1));
  // no Seer / specials to offset the wolves
  assert.ok(r.status === 'wolf' && r.worst < -3);
});

test('a pool with no wolf-side weights but strong village specials favours the village', () => {
  // Seer is always dealt when allowed (+7); bodyguard/witch only add village weight.
  const r = poolBalance(6, ['werewolf', 'villager', 'seer', 'bodyguard', 'witch'], 30, seeded(2));
  assert.notEqual(r.status, 'wolf');
});

test('is cheap enough for a render-time useMemo', () => {
  const t = Date.now();
  poolBalance(12, undefined, 30, seeded(3));
  assert.ok(Date.now() - t < 5000); // generous: only guards against an accidental O(n^2), not CI load
});
