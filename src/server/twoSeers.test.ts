// Two people claim the one Seer and nothing tells them apart: each head picks whom to believe, from public talk and
// itself only, so the village splits instead of all piling on whoever was named first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { claimHead, emptyMind, type BotMind, type Claim } from '../game/botMind.ts';
import { believedClaim } from '../game/seerTrust.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';

const ids = Array.from({ length: 16 }, (_, i) => `p${i}`);
const claim = (by: string, wolves: string[] = [], goods: string[] = []): Claim => ({ by, role: 'seer', day: 1, wolves, goods, replies: [] });
const opts = (seed: string, extra: object = {}) => ({ living: ids, deaths: [] as Array<{ id: string; round: number; how?: string }>, stubborn: false, name: (x: string) => x, seed, ...extra });
/** Claims arrive one at a time, as in a match. */
const hear = (mind: BotMind, bot: string, claims: Claim[], o: ReturnType<typeof opts>) => {
  for (let i = 1; i <= claims.length; i++) claimHead(mind, bot, claims.slice(0, i), o);
};

const SCENES: Record<string, Claim[]> = {
  'the second names the first': [claim('p0', [], ['p2']), claim('p1', ['p0'])],
  'they name each other': [claim('p0', ['p1']), claim('p1', ['p0'])],
  'the second names the first, who named a third': [claim('p0', ['p2']), claim('p1', ['p0'])],
  'the second clears whom the first named': [claim('p0', ['p2']), claim('p1', [], ['p2'])],
};

test('no one seat takes the whole village, and matches differ', () => {
  for (const [name, claims] of Object.entries(SCENES)) {
    const top: Record<string, number> = {};
    const perMatch = new Set<number>();
    let n = 0;
    for (let m = 0; m < 100; m++) {
      let onA = 0;
      for (const bot of ids.slice(3)) {
        const mind = emptyMind();
        hear(mind, bot, claims, opts(`m${m}`));
        const t = mind.suspects[0]?.id ?? 'none';
        top[t] = (top[t] ?? 0) + 1;
        onA += t === 'p0' ? 1 : 0;
        n++;
      }
      perMatch.add(onA);
    }
    for (const [who, k] of Object.entries(top)) assert.ok(k / n <= 0.65, `${name}: ${who} ${((100 * k) / n).toFixed(0)}% ${JSON.stringify(top)}`);
    assert.ok((top.none ?? 0) / n > 0.02 && (top.none ?? 0) / n < 0.2, `${name}: nobody ${JSON.stringify(top)}`);
    assert.ok(perMatch.size > 3, `${name}: every match the same`);
  }
});

test('a side is kept, gives its own reason, and takes back what the lone claim had put there', () => {
  const claims = SCENES['the second names the first, who named a third'];
  const whys = new Set<string>();
  let flipped = 0;
  for (const bot of ids.slice(3)) {
    const mind = emptyMind();
    hear(mind, bot, claims, opts('m1'));
    const first = JSON.stringify(mind.suspects);
    for (let i = 0; i < 3; i++) claimHead(mind, bot, claims, opts('m1'));
    assert.equal(JSON.stringify(mind.suspects), first, bot);
    mind.suspects.forEach((s) => whys.add(s.why.replace(/p\d+/g, 'x')));
    // believing the second one: nothing left on whom only the first had named, nor on the second
    if (mind.side?.by === 'p1') {
      flipped++;
      assert.deepEqual(mind.suspects.map((s) => s.id), ['p0'], `${bot} ${JSON.stringify(mind.suspects)}`);
    }
  }
  assert.ok(flipped > 2, String(flipped));
  assert.ok(whys.size >= 4, [...whys].join(' | '));
});

test('what the head held for reasons of its own stays, and tilts the choice', () => {
  const claims = SCENES['they name each other'];
  let onA = 0;
  let nobodyKept = 0;
  for (let m = 0; m < 300; m++) {
    const mind = emptyMind();
    mind.trusts = ['p1'];
    mind.suspects = [{ id: 'p7', level: 2, why: 'im' }];
    hear(mind, 'p5', claims, opts(`m${m}`));
    assert.ok(mind.suspects.some((s) => s.id === 'p7'));
    onA += mind.suspects[0].id === 'p0' ? 1 : 0;
    nobodyKept += mind.side?.by === null && mind.suspects[0].id === 'p7' ? 1 : 0;
  }
  assert.ok(onA > 150, `trusting p1 should mostly doubt p0: ${onA}`);
  assert.ok(nobodyKept > 5, String(nobodyKept));
});

test('a lone claim, a claimer bitten that night, and the claimers themselves are as before', () => {
  const lone = emptyMind();
  hear(lone, 'p5', [claim('p0', ['p2'])], opts('m'));
  assert.deepEqual(lone.suspects.map((s) => [s.id, s.level]), [['p2', 4]]);
  const claims = SCENES['the second names the first, who named a third'];
  for (const bot of ids.slice(3)) {
    const mind = emptyMind();
    hear(mind, bot, claims, opts('m'));
    claimHead(mind, bot, claims, opts('m', { deaths: [{ id: 'p0', round: 2, how: 'night' }], living: ids.slice(1) }));
    assert.deepEqual(mind.suspects.slice(0, 2).map((s) => [s.id, s.level]).sort(), [['p1', 4], ['p2', 5]], bot);
  }
  const real = emptyMind();
  hear(real, 'p0', claims, opts('m'));
  assert.deepEqual(real.suspects.map((s) => [s.id, s.level]), [['p2', 5], ['p1', 4]]);
});

test('scripted ballots split too, and are the same whichever of the two is the real Seer', () => {
  let n = 0;
  const share = { p0: 0, p1: 0, none: 0 };
  let k = 7;
  const rng = () => (k = (k * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const side = believedClaim([{ by: 'p0', wolves: ['p1'] }, { by: 'p1', wolves: ['p0'] }], rng);
    share[(side?.by ?? 'none') as keyof typeof share]++;
    n++;
  }
  for (const x of [share.p0, share.p1]) assert.ok(x / n <= 0.65, JSON.stringify(share));
  assert.ok(share.none / n > 0.06 && share.none / n < 0.14, JSON.stringify(share));

  const ballots = (first: 'seer' | 'werewolf') => {
    const roles = [first, first === 'seer' ? 'werewolf' : 'seer', ...Array(8).fill('villager')];
    const players = roles.map((roleId, i) => ({ id: `p${i}`, name: `G${i}`, roleId, isAlive: true, isBot: true }));
    const signals = { suspectsByVoter: {}, alliesByVoter: {}, suspectsSilentVoters: [], silentPlayerIds: [], seerClaims: [{ by: 'p0', wolves: ['p1'] }, { by: 'p1', wolves: ['p0'] }] };
    const keep = Math.random;
    let s = 99;
    Math.random = () => (s = (s * 48271) % 2147483647) / 2147483647;
    try {
      return Array.from({ length: 50 }, () => computeSmartBotDayVotes(players as never, [], null, signals as never).filter((v) => Number(v.voterId.slice(1)) > 1).map((v) => v.targetId));
    } finally {
      Math.random = keep;
    }
  };
  assert.deepEqual(ballots('seer'), ballots('werewolf'));
  const all = ballots('seer').flat();
  const onA = all.filter((x) => x === 'p0').length / all.length;
  const onB = all.filter((x) => x === 'p1').length / all.length;
  assert.ok(onA > 0.2 && onB > 0.2 && onA <= 0.65 && onB <= 0.65, `${onA} ${onB}`);
});
