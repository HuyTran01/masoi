import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dealSoloDeck, dealSoloRoster, TRAITOR_SWAP_CHANCE } from './soloDeal.ts';
import { assignPreferredRoleToDeck, generateBalancedRoster, rosterBalance, rosterWolvesWinAfterCursedBite } from './rules.ts';
import { applyStorylineRoleSetup } from './smartAI.ts';
import { createOnlineMatchState } from '../server/onlineMatchEngine.ts';
import type { RoleId } from '../types/game.ts';

/** Runs `fn` with Math.random replaced by a seeded generator. */
function seeded<T>(seed: number, fn: () => T): T {
  const real = Math.random;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try { return fn(); } finally { Math.random = real; }
}
const biting = (d: RoleId[]) => d.filter((r) => r === 'werewolf' || r === 'wolf_pup').length;
const usualWolves = (n: number) => (n <= 6 ? 1 : n < 11 ? 2 : n < 17 ? 3 : 4);

test('a traded deck keeps the score, one Traitor at most, a biting wolf and the night-1 Cursed rule', () => {
  for (let n = 4; n <= 20; n++) {
    for (let s = 0; s < 200; s++) {
      const deck = seeded(n * 1000 + s, () => dealSoloRoster(n));
      assert.equal(deck.length, n);
      assert.ok(Math.abs(rosterBalance(deck)) <= 3, `n=${n} balance ${rosterBalance(deck)} ${deck}`);
      assert.ok(deck.filter((r) => r === 'traitor').length <= 1, `n=${n} two Traitors`);
      assert.ok(biting(deck) >= 1, `n=${n} no biting wolf`);
      assert.equal(rosterWolvesWinAfterCursedBite(deck), false);
      if (!TRAITOR_SWAP_CHANCE[n]) assert.equal(biting(deck), usualWolves(n), `n=${n} must not trade`);
      if (TRAITOR_SWAP_CHANCE[n] === 1) {
        assert.equal(biting(deck), usualWolves(n) - 1, `n=${n} always trades`);
        assert.ok(deck.includes('traitor'));
      }
    }
  }
});

test('a partial share trades about that often', () => {
  for (const [n, share] of Object.entries(TRAITOR_SWAP_CHANCE).filter(([, p]) => p < 1)) {
    let traded = 0;
    seeded(Number(n), () => { for (let s = 0; s < 4000; s++) if (biting(dealSoloRoster(Number(n))) < usualWolves(Number(n))) traded++; });
    assert.ok(Math.abs(traded / 4000 - share) < 0.03, `n=${n}: ${traded / 4000}`);
  }
});

test('a forced trade always leaves a biting wolf: 7 seats trade every time, a one-wolf table never', () => {
  for (let s = 0; s < 500; s++) {
    const seven = seeded(s + 1, () => dealSoloRoster(7, Math.random, 1));
    assert.ok(seven.includes('traitor') && biting(seven) === 1, `7 seats: ${seven}`);
    const six = seeded(s + 1, () => dealSoloRoster(6, Math.random, 1));
    assert.ok(!six.includes('traitor') && biting(six) === 1, `6 seats: ${six}`);
  }
});

test('a chosen role, storyline or pool is dealt as before, with no trade', () => {
  const pool: RoleId[] = ['villager', 'werewolf', 'seer', 'witch', 'bodyguard', 'hunter'];
  const choices = [['seer', 'random_dramatic', undefined], ['random', 'twin_seers', undefined], ['random', 'random_dramatic', pool]] as const;
  for (const [role, storyline, chosen] of choices) {
    for (let s = 0; s < 50; s++) {
      const now = seeded(s + 1, () => dealSoloDeck(12, role, storyline, chosen ? [...chosen] : undefined));
      const before = seeded(s + 1, () => applyStorylineRoleSetup(assignPreferredRoleToDeck(generateBalancedRoster(12, undefined, Math.random, chosen ? [...chosen] : undefined), role), storyline, 12, role));
      assert.deepEqual(now, before);
    }
  }
});

// Recorded from acc4886, before Solo got its own deal: the same seed must still give an Online room the same roles.
const ONLINE_AT_ACC4886: Record<number, string> = {
  8: 'villager villager seer villager werewolf villager wolf_pup villager',
  9: 'villager villager villager werewolf seer wolf_pup hunter villager cupid',
  11: 'villager villager werewolf hunter werewolf villager seer werewolf villager villager villager',
  12: 'villager witch bodyguard villager villager werewolf wolf_pup werewolf villager villager villager seer',
  16: 'seer werewolf werewolf villager villager villager villager villager villager villager villager villager villager villager werewolf villager',
  20: 'bodyguard villager villager villager villager werewolf wolf_pup villager villager villager seer villager werewolf villager villager villager villager tanner elder werewolf',
};

test('Online deals exactly as it did: same seed, same roles', () => {
  for (const [size, roles] of Object.entries(ONLINE_AT_ACC4886)) {
    const n = Number(size);
    const parts = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, avatar: '', isBot: i > 0, isHost: i === 0, elo: 1000, joinedAt: 0 }));
    const ctx = { hostId: 'p0', timerConfig: { nightActionSec: 20, dayDiscussSec: 35, dayVoteSec: 25 }, chatMessages: [], votes: {}, appendChat: () => {} };
    const dealt = seeded(n, () => createOnlineMatchState(parts, ctx, { now: 1 }).matchState.players.map((p) => p.roleId));
    assert.equal(dealt.join(' '), roles, `n=${n}`);
  }
});
