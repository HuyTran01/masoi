// What people really type at a table, and what the claim reader makes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractChatVoteSignals } from './autoGM.ts';
import { packVoteWish } from './botAi.ts';
import { parseClaim } from './claims.ts';

const P = ['Cyan', 'Minh Khôi', 'Tuấn Kiệt', 'Bảo Trâm', 'Lan Anh', 'Đức Anh'].map((name) => ({ id: name, name }));
const K = 'Minh Khôi';
const KI = 'Tuấn Kiệt';
/** [line, role, wolves, goods, already holds the seer claim] */
type Case = [string, 'seer' | 'witch' | 'hunter' | undefined, string[], string[], boolean?];
const cases: Record<string, Case[]> = {
  'a name called is not a name accused': [
    ['Kiệt ơi, t soi Khôi ra sói thiệt mà, đừng treo nhầm', undefined, [K], [], true],
    ['Cyan ơi tui soi Khôi là sói đó', undefined, [K], [], true],
    ['Cyan tin tui đi, Khôi là sói', undefined, [K], [], true],
    ['@Cyan Khôi là sói đó, tin t', undefined, [K], [], true],
    ['Trâm ơi t là tiên tri, soi Kiệt ra sói', 'seer', [KI], []],
  ],
  'the ways people claim': [
    ['t là tiên tri, khôi là sói', 'seer', [K], []],
    ['tao là tiên tri, soi thằng Khôi ra sói', 'seer', [K], []],
    ['tớ là tiên tri nè', 'seer', [], []],
    ['t tiên tri nè, Khôi sói', 'seer', [K], []],
    ['tiên tri đây, đêm qua soi Khôi ra sói', 'seer', [K], []],
    ['t là tt, Kiệt sói', 'seer', [KI], []],
    ['t soi Khôi rồi, sói đó', 'seer', [K], []],
    ['đêm qua t soi Kiệt, sói nha mn', 'seer', [KI], []],
    ['mình là phù thủy', 'witch', [], []],
    ['t là thợ săn đó, treo t là kéo theo', 'hunter', [], []],
    ['tôi là Tiên Tri, Khôi là Ma Sói', 'seer', [K], []],
    ['Kiệt là ma sói đó', undefined, [KI], [], true],
  ],
  'typed without accents': [
    ['khoi la soi', undefined, [K], [], true],
    ['t la tien tri, khoi la soi', 'seer', [K], []],
    ['t tien tri ne, kiet soi', 'seer', [KI], []],
    ['t soi kiet la dan, dung vote kiet', undefined, [], [KI], true],
    ['khoi k phai soi dau, t soi roi', undefined, [], [K], true],
    ['t la tien tri, khoi la ma soi', 'seer', [K], []],
  ],
  'two people in one line': [
    ['Khôi với Kiệt là sói', undefined, [K, KI], [], true],
    ['mình là tiên tri. Kiệt dân nha, Khôi mới là sói', 'seer', [K], [KI]],
    ['t soi Kiệt dân, còn Khôi là sói', undefined, [K], [KI], true],
  ],
  'somebody else\'s words, a question, a supposition, a denial': [
    ['Trâm bảo Khôi là sói kìa', undefined, [], []],
    ['Kiệt nói Khôi là sói mà', undefined, [], [], true],
    ['Khôi nghi Kiệt là sói mà Khôi mới là sói, t soi rồi', undefined, [K], [], true],
    ['Trâm là tiên tri mà', undefined, [], []],
    ['ai là tiên tri thì khai đi', undefined, [], []],
    ['nếu Khôi là sói thì sao', undefined, [], [], true],
    ['Khôi là sói hả', undefined, [], [], true],
    ['t k phải tiên tri', undefined, [], []],
    ['t là dân, k phải sói', undefined, [], []],
    ['t bảo vệ Kiệt đó', undefined, [], []],
    ['chị Lan Anh là sói á?', undefined, [], [], true],
    ['anh Kiệt là tiên tri hả, vậy anh soi Lan Anh là sói thiệt hả ạ', undefined, [], []],
    ['vậy anh soi Khôi ra sói thiệt hả ạ', undefined, [], []],
    ['anh soi Khôi đi, sói đó', undefined, [], []],
    ['Khôi là sói hả anh', undefined, [], [], true],
  ],
};

for (const [name, list] of Object.entries(cases)) {
  test(`claims: ${name}`, () => {
    for (const [line, role, wolves, goods, held] of list) {
      const got = parseClaim(line, 'Bảo Trâm', P, held ? 'seer' : undefined);
      assert.deepEqual([got.role, [...got.wolves].sort(), [...got.goods].sort()], [role, [...wolves].sort(), [...goods].sort()], line);
    }
  });
}

test('what else is read off a typed line: whom to hang or spare, whom it suspects or defends', () => {
  const players = P.map((p) => ({ ...p, isAlive: true }));
  for (const [line, target, spare] of [
    ['chốt Khôi', K, []], ['chot kiet le', KI, []], ['vote khoi di mn', K, []], ['Cyan ơi treo Khôi đi', K, []],
    ['k treo Khôi nha', null, [K]], ['dung treo tram', null, ['Bảo Trâm']],
  ] as const) {
    assert.deepEqual(packVoteWish([line], players), { target, spare: [...spare] }, line);
  }
  const read = (text: string) => extractChatVoteSignals([{ senderId: 'Cyan', text }], players as never);
  for (const line of ['t nghi khoi gian lam', 'Khôi gian vãi', 'Cyan ơi Khôi là sói đó']) assert.deepEqual(read(line).suspectsByVoter.Cyan, [K], line);
  for (const line of ['Kiệt dân mà', 'đừng vote Kiệt', 'Kiệt k phải sói đâu', 't tin kiệt']) {
    assert.deepEqual([read(line).alliesByVoter.Cyan, read(line).suspectsByVoter.Cyan], [[KI], undefined], line);
  }
  assert.deepEqual(read('t là tt, Kiệt sói').seerClaims![0], { by: 'Cyan', wolves: [KI] });
});
