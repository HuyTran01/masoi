import assert from 'node:assert/strict';
import test from 'node:test';
import { believedClaim, pickPackPrey } from './seerTrust.ts';
import { buildBotDayDiscussionLines, computeAutoGMBotNightStepAction, extractChatVoteSignals } from './autoGM.ts';
import type { Player, RoleId } from '../types/game.ts';

const P = (id: string, roleId: RoleId, name: string) => ({ id, name, roleId, isAlive: true, isBot: true, avatar: '' }) as Player;
const table = [P('se', 'seer', 'Sera'), P('v1', 'villager', 'Vinh'), P('w1', 'werewolf', 'Wulf'), P('w2', 'werewolf', 'Ward')];
/** Deterministic rng over [0, 1). */
const seq = (n = 0) => () => ((n = (n + 0.6180339887) % 1), n);

test('a bot Seer holding a living Wolf says so, and the village hears a claim in both languages', () => {
  for (const lang of ['vi', 'en'] as const) {
    for (let i = 0; i < 20; i++) {
      const line = buildBotDayDiscussionLines(table, [], lang, null, 2, ['w1'])[0];
      assert.equal(line.senderId, 'se');
      const heard = extractChatVoteSignals([line], table).seerClaims;
      assert.deepEqual(believedClaim(heard!), { by: 'se', wolves: ['w1', 'w1'], contested: false }, line.text);
    }
  }
});

test('the Wolf a Seer names answers for himself without claiming anything or naming anybody', () => {
  for (let i = 0; i < 20; i++) {
    const lines = buildBotDayDiscussionLines(table, ['Old'], 'vi', null, 2, ['w1']);
    assert.equal(lines[1].senderId, 'w1');
    const signals = extractChatVoteSignals([lines[1]], table);
    assert.deepEqual([signals.seerClaims, signals.suspectsByVoter], [[], {}], lines[1].text);
  }
});

test('the wolf pack goes after a public Seer claimer', () => {
  let bitten = 0;
  for (let i = 0; i < 400; i++) {
    bitten += computeAutoGMBotNightStepAction('werewolf', table, {}, { round: 2, wolfPupFrenzy: false, humanPlayerId: '', seerClaimerIds: ['se'] }).wolfTargetId === 'se' ? 1 : 0;
  }
  assert.ok(bitten > 300 && bitten < 400, String(bitten));
});

test('two claimers: most believe the first; a claim made after being named is weak; naming the liar back is not', () => {
  const share = (said: Parameters<typeof believedClaim>[0]) => {
    const rng = seq();
    let first = 0;
    for (let i = 0; i < 2000; i++) first += believedClaim(said, rng)?.by === said[0].by ? 1 : 0;
    return first / 2000;
  };
  const even = share([{ by: 'a', wolves: ['x'] }, { by: 'b', wolves: ['y'] }]);
  const named = share([{ by: 'a', wolves: ['b'] }, { by: 'b', wolves: ['a'] }]);
  // a real Seer answering a liar who spoke first
  const answering = share([{ by: 'a', wolves: ['x'] }, { by: 'b', wolves: ['a'] }]);
  // an accusation the first claimer only makes later does not count against the second one
  const later = share([{ by: 'a', wolves: ['x'] }, { by: 'b', wolves: ['y'] }, { by: 'a', wolves: ['b'] }]);
  // of 1 in 10 who believe neither, none falls to the first claimer
  assert.ok(even > 0.47 && even < 0.55, String(even));
  assert.ok(named > 0.54 && named < 0.65, String(named)); // a little more, never the whole village
  assert.ok(Math.abs(answering - even) < 0.02 && Math.abs(later - even) < 0.02, `${answering} ${later}`);
});

test('the pack bite: any claimer by chance (not by seat), Wolf lovers spared, the second bite by the same rule', () => {
  const pack = [{ ...P('w1', 'werewolf', 'Wulf'), loverId: 'l' }, P('l', 'villager', 'Lan'), P('a', 'villager', 'An'), P('b', 'seer', 'Binh'), P('c', 'villager', 'Chi'), P('d', 'villager', 'Dung')];
  const rng = seq();
  const hits: Record<string, number> = {};
  let secondClaimer = 0;
  for (let i = 0; i < 2000; i++) {
    const first = pickPackPrey(pack, ['b', 'c', 'l'], null, rng)!;
    hits[first] = (hits[first] ?? 0) + 1;
    const second = pickPackPrey(pack, ['b', 'c'], first, Math.random)!;
    assert.ok(second !== first && second !== 'l' && second !== 'w1', second);
    secondClaimer += ['b', 'c'].includes(second) ? 1 : 0;
  }
  assert.deepEqual([hits.l, hits.w1], [undefined, undefined]);
  assert.ok(hits.b > 700 && hits.c > 700, JSON.stringify(hits));
  assert.ok(secondClaimer > 1400, String(secondClaimer));
});
