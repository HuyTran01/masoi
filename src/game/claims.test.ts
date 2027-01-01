// What people really type at a table, and what the claim reader makes of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractChatVoteSignals } from './autoGM.ts';
import { ABSTAIN, packVoteWish, parseBotAiDecision } from './botAi.ts';
import { parseClaim, saysItChecked } from './claims.ts';
import { VILLAGE_NAMES } from './villageNames.ts';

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

test('a player named like a word of the game is a person when voted or named, and not when the word is used', () => {
  const players = ['Cyan', 'Trang', 'Skip', 'Sói', 'Minh Khôi'].map((name) => ({ id: name, name, isAlive: true, alive: true }));
  const view = { kind: 'vote', lang: 'vi', round: 1, players, self: { id: 'Cyan', roleId: 'villager' }, chat: [] };
  const vote = (ai: string) => {
    const d = parseBotAiDecision(view as never, JSON.stringify({ ai, vi: 'thử' }));
    return d?.kind === 'vote' ? d.target : null;
  };
  for (const name of ['Trang', 'Skip', 'Sói']) assert.equal(vote(name), name);
  assert.equal(vote('trang'), 'Trang');
  for (const blank of ['bo_phieu_trang', 'skip_vote', 'trắng', 'bỏ trắng']) assert.equal(vote(blank), ABSTAIN, blank);
  assert.equal(packVoteWish(['vote trang đi mn'], players).target, 'Trang');
  const read = (text: string) => extractChatVoteSignals([{ senderId: 'Cyan', text }], players as never).suspectsByVoter.Cyan ?? [];
  assert.deepEqual(read('Khôi là sói'), ['Minh Khôi']);
  assert.deepEqual(read('t nghi Sói nha'), ['Sói']);
  for (const line of ['t là tiên tri, Sói là sói', 't soi Sói ra sói']) assert.deepEqual(parseClaim(line, 'Cyan', players).wolves, ['Sói'], line);
  assert.deepEqual(parseClaim('t soi Khôi ra sói', 'Cyan', players).wolves, ['Minh Khôi']);
});

// A given name that reads like "I": Minh/mình, Anh/anh, Chi/chị, Em/em, and Ánh once the tones are gone.
const LOOKALIKES = ['Nhật Minh', 'Minh Khôi', 'Đức Anh', 'Linh Chi', 'Tú Em', 'Ngọc Ánh', 'Anh Khoai'];
const tones = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
/** A table with that seat, and the word it goes by. */
const seated = (name: string) => {
  const words = name.split(' ');
  const short = words.find((w) => /^(minh|anh|chi|em|ánh)$/i.test(w)) ?? words[words.length - 1];
  return { short, seats: ['Cyan', 'Tuấn Kiệt', 'Bảo Trâm', name].map((n) => ({ id: n, name: n })) };
};
const ABOUT_SOMEBODY = [
  '{X} nhận tiên tri kìa', '{X} là tiên tri hả mn', 'Trâm với {X} cùng nhận tiên tri', '{X} nhận tiên tri rồi', '{X} khai tiên tri kìa',
  'ê {X} tiên tri mà sao im', '{X} là phù thủy đó', 'tin {X} là tiên tri nha', '{y} nhan tien tri kia', 'chị {X} là bảo vệ',
  '{X} là thợ săn đó mn', 'ông {X} khai phù thủy kìa', 'bà {X} nhận bảo vệ rồi', '{X} tiên tri đó, đừng treo', 'ủa {X} là già làng hả',
  'ơ {X} nhận phù thủy sao giờ mới nói', '{X} là tiên tri thiệt không ta', '{X} nhận vai tiên tri mà chỉ Kiệt', '{X} khai là phù thủy nha mn', 'mn ơi {X} tiên tri đó',
  'thằng {X} là thợ săn đó', 'Kiệt và {X} cùng khai tiên tri', '{X} cũng nhận tiên tri nữa kìa', 'tin {x} la tien tri di', '{x} tien tri do mn',
  '{x} khai phu thuy roi', 'ong {x} la bao ve do', 'thấy {X} là tiên tri uy tín hơn', '{X} mới là phù thủy', 'chính {X} là tiên tri',
  '{X} soi Kiệt ra sói kìa', '{X} soi Kiệt là dân đó',
];
const ABOUT_MYSELF = [
  't là tiên tri', 'mình là tiên tri nha', 'anh là tiên tri nè', 'minh la tien tri nha', 't cũng nhận tiên tri',
  'em là phù thủy', 'T là tiên tri nè', 'Mình là phù thủy', 'tui là thợ săn đó', 'tao là tiên tri, soi Kiệt ra sói',
  'tớ là bảo vệ nha', 'tôi là Tiên Tri', 'mk là tt nè', 'chị là phù thủy nha', 'em nhận tiên tri',
  'anh khai là thợ săn', 't tiên tri đây', 't phu thuy ne', 'toi la tien tri', 'mình mới là tiên tri',
  'chính mình là tiên tri', 'tiên tri đây', 'phù thủy nè mn', 'thật ra t là già làng', 'thiệt em là bảo vệ á',
  't soi Kiệt ra sói', 'tui vừa soi Kiệt là dân', 'mình nhận vai phù thủy', 'i am the seer', 'lên tiếng luôn, t là tiên tri',
  'đêm qua soi Kiệt ra sói và t là tiên tri',
];

test('claims: a given name is never taken for the speaker', () => {
  const wrong: string[] = [];
  for (const name of [...LOOKALIKES, ...VILLAGE_NAMES]) {
    const { short, seats } = seated(name);
    for (const t of ABOUT_SOMEBODY) {
      const line = t.replace('{X}', short).replace('{x}', tones(short).toLowerCase()).replace('{y}', tones(short).toLowerCase());
      if (parseClaim(line, 'Cyan', seats).role) wrong.push(`${name}: ${line}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} lines read as the speaker's own claim`);
});

test('claims: "I" is still heard beside every village name', () => {
  const missed: string[] = [];
  for (const name of VILLAGE_NAMES) {
    const { seats } = seated(name);
    for (const line of ABOUT_MYSELF) if (!parseClaim(line, 'Cyan', seats).role) missed.push(`${name}: ${line}`);
  }
  assert.deepEqual(missed.slice(0, 20), [], `${missed.length} claims missed`);
});

test('claims: "I" with a toneless namesake seated, and words that only fold to "I"', () => {
  const table = ['Cyan', 'Nhật Minh', 'Đức Anh', 'Linh Chi', 'Tú Em'].map((n) => ({ id: n, name: n }));
  for (const line of ['t là tiên tri', 'mình là tiên tri nha', 'minh la tien tri nha', 't cũng nhận tiên tri', 'chị là phù thủy nha'])
    assert.ok(parseClaim(line, 'Cyan', table).role, line);
  // "ảnh" is him, "tới" and "tối" are not "tôi": no seat needed
  for (const line of ['ảnh là tiên tri đó', 'tới tiên tri soi', 'tối tiên tri soi ai']) assert.equal(parseClaim(line, 'Cyan', []).role, undefined, line);
  // your own name is still you
  assert.equal(parseClaim('Anh là tiên tri nè', 'Đức Anh', table).role, 'seer');
  assert.equal(saysItChecked('Minh soi Kiệt ra sói', 'Cyan', table), false);
  assert.equal(saysItChecked('t soi Kiệt ra sói', 'Cyan', table), true);
});

test('tones on the names only: the rest is still read as typed without them', () => {
  const seats = ['Tùng', 'Đức Anh', 'Lan Anh'].map((name, i) => ({ id: `p${i}`, name }));
  for (const line of [
    'tien tri day, soi Đức Anh ra soi, don Đức Anh di',
    't la tien tri, soi Đức Anh ra ma soi',
    't la tien tri, Đức Anh la soi',
    't la tien tri, hom qua soi Đức Anh, Đức Anh soi nha',
  ]) assert.deepEqual(parseClaim(line, 'p0', seats), { role: 'seer', wolves: ['p1'], goods: [] }, line);
  // a line with tones outside the names keeps the toned reading: "soi" there is the looking
  assert.deepEqual(parseClaim('t là tiên tri, đêm qua soi Đức Anh, ra dân', 'p0', seats).wolves, []);
});

test('a hint at a look is a look: who has claimed nothing may not make it', () => {
  const table = [{ id: 'p0', name: 'Cyan' }, { id: 'p1', name: 'Gia Bảo' }, { id: 'p2', name: 'Tuấn Kiệt' }];
  for (const line of ['đêm qua tui coi ai thì tui kể sau', 'tối qua tui soi rồi mà chưa nói đâu', 'tui coi ra rồi, mai tui kể', 'đêm qua tui check một người, từ từ nói', 'soi ai thì tui biết rồi, khỏi hỏi', 'tui coi được ai đêm qua đó'])
    assert.ok(saysItChecked(line, 'p2', table), line);
  for (const line of ['để tui coi ai nói trước', 'đêm qua Bảo soi ai vậy, nói luôn đi', 'tui coi nãy giờ thấy Khôi lạ', 'đêm qua tui ngủ có biết gì đâu', 'ủa hỏi Bảo mà, tui đâu có soi được', 'tui check lại chat cái đã', 'soi ai thì tui biết sao được', 'ai soi ai thì tui đâu biết'])
    assert.ok(!saysItChecked(line, 'p2', table), line);
});

test('a name of two letters is accused like any other', () => {
  for (const [full, call] of [['Thảo Vy', 'Vy'], ['Thảo Vy', 'Thảo Vy'], ['Vy', 'Vy'], ['Mỹ An', 'An'], ['Hà My', 'My'], ['Văn Tú', 'Tú']]) {
    const seats = [{ id: 'me', name: 'Huy' }, { id: 'x', name: full }, { id: 'k', name: 'Minh Khôi' }];
    for (const line of ['tui là tiên tri, X là sói', 'tui tiên tri nè, X là sói', 'tiên tri đây, X sói', 'tui tiên tri, đêm qua ra X sói', 'im the seer. X is a wolf'])
      assert.deepEqual(parseClaim(line.replace('X', call), 'me', seats), { role: 'seer', wolves: ['x'], goods: [] }, `${full}: ${line.replace('X', call)}`);
    assert.deepEqual(parseClaim(`${call} là sói đó`, 'me', seats, 'seer').wolves, ['x'], full);
  }
  // the same letters as a word are still a word
  const seats = [{ id: 'me', name: 'Huy' }, { id: 'x', name: 'Mỹ An' }, { id: 'k', name: 'Minh Khôi' }];
  assert.deepEqual(parseClaim('tui là tiên tri. An toàn nhất là treo Khôi, sói đó', 'me', seats).wolves.includes('x'), false);
});
