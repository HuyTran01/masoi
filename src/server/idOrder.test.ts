import assert from 'node:assert/strict';
import test from 'node:test';
import { packBallot } from '../game/botAi.ts';
import { seatOrder } from '../game/botDayPrompt.ts';
import { seerBook } from '../game/botRun.ts';

// The ids the game really deals: `bot_1`..`bot_N` differ in the last character only, a person's do not look like them.
// Hashed with the id at the end of the key the bots bunch up, and the person comes first or last nearly every time.
let seed = 7;
const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const chars = (n: number, base: number) => Array.from({ length: n }, () => rand(base).toString(base)).join('');
const PEOPLE = { account: () => `acc_${chars(24, 16)}`, guest: () => `usr_${chars(8, 36)}_${chars(5, 36)}` };
const TRIALS = 3000;

for (const [kind, newId] of Object.entries(PEOPLE)) {
  for (const size of [8, 12, 20]) {
    test(`a ${kind} id at ${size} seats is picked by no id hash more than its share`, () => {
      const bots = Array.from({ length: size - 1 }, (_, i) => `bot_${i + 1}`);
      const hits = { first: 0, last: 0, cleared: 0, tie: 0 };
      for (let i = 0; i < TRIALS; i++) {
        const me = newId();
        const ids = [me, ...bots];
        const [self, mate] = [bots[i % bots.length], bots[(i + 1) % bots.length]];
        const players = ids.map((id) => ({ id, name: id, alive: true }));
        const matchKey = `match-${chars(12, 36)}`;

        const order = seatOrder({ players, self: { id: self }, seed: matchKey } as never);
        if (order[0].id === me) hits.first++;
        if (order[order.length - 1].id === me) hits.last++;

        // a Wolf that claims Seer makes up a check of night one
        const book = seerBook(
          { self: { id: self, roleId: 'werewolf' }, pack: [mate], players, round: 1 } as never,
          { matchKey, day: 1, table: { claims: [{ by: self, role: 'seer', day: 1, wolves: [], goods: [] }] } } as never,
          self
        )!;
        if (book[0].id === me) hits.cleared++;

        // a Wolf told to spare its pick, no ballot ahead of any other
        const outside = ids.filter((id) => id !== self && id !== mate);
        const spared = outside.find((id) => id !== me)!;
        if (packBallot(self, 1 + (i % 5), spared, { target: null, spare: [] }, outside, [], { target: null, spare: [spared] }) === me) hits.tie++;
      }
      const fair = { first: 1 / size, last: 1 / size, cleared: 1 / (size - 2), tie: 1 / (size - 3) };
      for (const [what, n] of Object.entries(hits)) {
        const share = n / TRIALS;
        assert.ok(share <= 1.5 * fair[what as keyof typeof fair], `${what}: ${(100 * share).toFixed(1)}%, fair ${(100 * fair[what as keyof typeof fair]).toFixed(1)}%`);
      }
    });
  }
}
