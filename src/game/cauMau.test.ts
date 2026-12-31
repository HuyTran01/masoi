// The same few sentences must not turn up match after match: what a line is asked to do, the words a character repeats,
// and a subject the bots keep tossing to each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawIntent, type IntentCtx, type IntentLog } from './botIntent.ts';
import { looped } from './botRun.ts';
import { dropHabits, ownPronouns, trimTics } from './botVoice.ts';
import { personaOf, withoutHabits, wornHabits } from './botPersona.ts';

const rng = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const seats = ['Cyan', 'Gia Bảo', 'Minh Khôi', 'Thảo Vy', 'Lan Anh', 'Tuấn Kiệt', 'Đức Anh', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, alive: i !== 3, bot: i > 0 }));
const ctx = (o: Partial<IntentCtx> = {}): IntentCtx => ({ me: 'p1', day: 1, seats, lines: [], suspects: [], trusts: [], votes: [], yesterday: [], switched: [], acts: [], argued: [], seerInDeck: true, nightDone: false, victim: 'p3', ...o });

test('no one way of opening the morning turns up in more than a match in ten', () => {
  const openers = new Map<string, number>();
  const random = rng(7);
  for (let i = 0; i < 4000; i++) {
    const d = drawIntent({ drawn: [], aimed: {} }, ctx(), random);
    openers.set(d.vi, (openers.get(d.vi) ?? 0) + 1);
  }
  assert.ok(openers.size >= 12, `${openers.size} openers`);
  for (const [vi, n] of openers) assert.ok(n <= 400, `${n}/4000 ${vi}`);
});

test('one match is never asked for the same thing the same way twice', () => {
  const log: IntentLog = { drawn: [], aimed: {} };
  const random = rng(11);
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) seen.push(drawIntent(log, ctx({ day: 2, victim: undefined, nightDone: true }), random).vi);
  // (the evasive line has one wording: it is rare)
  const plain = seen.filter((v) => !v.startsWith('Né'));
  assert.equal(new Set(plain).size, plain.length, plain.join('\n'));
});

test('a catchphrase said twice leaves the description, without being named as forbidden', () => {
  const p = personaOf('Đức Anh');
  assert.deepEqual(wornHabits(p, ['t chưa chắc', 'vẫn thế thôi', 'để coi']), []);
  const worn = wornHabits(p, ['vẫn thế thôi', 'để coi', 'ừ vẫn thế', 'nghe đã']);
  assert.deepEqual(worn, ['vẫn thế']);
  const q = withoutHabits(p, worn);
  assert.doesNotMatch(`${q.noi} ${q.mau.join(' ')}`, /vẫn thế|đừng/);
  assert.match(q.noi, /"k đổi"/);
  assert.doesNotMatch(q.noi, /,\s*,|hay\s*,/);
  // said just now: not again straight after
  assert.deepEqual(wornHabits(p, ['k đổi đâu']), ['k đổi']);
  assert.equal(dropHabits('ông đổi nhanh quá, t vẫn thế', worn), 'ông đổi nhanh quá');
  assert.equal(dropHabits('t vẫn thế', worn), 't vẫn thế');
  assert.equal(dropHabits('t giữ Linh k đổi, bà đừng dí t hoài', ['k đổi']), 't giữ Linh, bà đừng dí t hoài');
  assert.equal(dropHabits('ông hay đẩy dồn, k đổi đâu', ['k đổi']), 'ông hay đẩy dồn');
  // in the middle of a sentence, or with only a name left, it stays
  assert.equal(dropHabits('t vẫn thế mà nghi Vy lắm', worn), 't vẫn thế mà nghi Vy lắm');
  assert.equal(dropHabits('chốt lẹ Vy đi', ['chốt lẹ']), 'chốt lẹ Vy đi');
  // nothing that leans on the phrase loses it
  for (const [line, worn] of [['ông chối t cũng k đổi đâu', 'k đổi'], ['ok fair enough, still same on jamie tho', 'still same'], ['hanged me for nothing. not changing my read', 'not changing'], ["he's asking like everyone else. still same, Jamie", 'still same']]) assert.equal(dropHabits(line, [worn]), line);
  assert.equal(dropHabits('Linh né câu hỏi k đổi đâu', ['k đổi']), 'Linh né câu hỏi');
  assert.equal(dropHabits('t vẫn vote Linh, k đổi đâu. Cấn thì cứ cấn', ['k đổi']), 't vẫn vote Linh. Cấn thì cứ cấn');
  assert.equal(dropHabits('tính ra mình chắc 2 sói', ['tính ra']), 'mình chắc 2 sói');
});

test('a habit is in at most a third of what one player says, in either language', () => {
  const own = ['lol no', 'who did that', 'sure', 'not me', 'lol ok', 'fine'];
  assert.equal(trimTics('lol you are so loud', own, ''), 'you are so loud');
  assert.equal(trimTics('lol you are so loud', own.slice(1, 4), ''), 'lol you are so loud');
  assert.equal(trimTics('ngl that was odd', ['ngl no'], ''), 'that was odd');
});

test('a subject tossed round the bots past four lines is left', () => {
  const chat = (lines: Array<[string, string]>) => ({ seats, dayStartedAt: 0, chat: lines.map(([senderId, text], at) => ({ senderId, text, at })) }) as never;
  const toss: Array<[string, string]> = [['p2', 'ông đoán bừa à'], ['p4', 'đoán bừa gì đâu'], ['p5', 'đoán bừa rõ ràng'], ['p2', 'ai đoán bừa cơ'], ['p4', 'bà đoán bừa thì có']];
  assert.equal(looped(chat(toss)), 'đoán bừa');
  assert.equal(looped(chat(toss.slice(1))), undefined);
  // names and everyday pairs are not a subject
  assert.equal(looped(chat(Array.from({ length: 6 }, (_, i) => [`p${2 + (i % 3)}`, 't nghi Lan Anh á'] as [string, string]))), undefined);
  const d = drawIntent({ drawn: [], aimed: {} }, ctx({ nightDone: true, victim: undefined, looped: 'đoán bừa', suspects: [{ id: 'p2', why: 'đoán bừa' }] }), rng(3));
  assert.ok(!['suspect', 'tease', 'defend', 'claim'].includes(d.kind), d.kind);
});

test('padding is the voice: it is never a catchphrase, and leaves only its own word', () => {
  for (const [name, line] of [['Thiên Kim', 'Nam ơi, hôm qua sao Nam vote Vy vậy nè? hihi'], ['Gia Bảo', 'anh Duy hỏi em hả, em cũng đâu biết mà rối v ạ'], ['Thiên Kim', 'Lam nhìn là thấy có biến, mình nghi Lam hihi']]) {
    const p = personaOf(name);
    const worn = wornHabits(p, [line, line, line]);
    assert.equal(dropHabits(line, worn), line);
    assert.doesNotMatch(worn.join(' '), /hihi|nè|v ạ/);
  }
  assert.equal(trimTics('anh Duy hỏi em hả, em cũng đâu biết mà rối v ạ', ['ủa v ạ'], ''), 'anh Duy hỏi em hả, em cũng đâu biết mà rối');
  assert.equal(trimTics('mình nghi Lam hihi', ['hihi chưa biết'], ''), 'mình nghi Lam');
  assert.equal(trimTics('căng ghê ta', ['ghê ta'], ''), 'căng');
});

test('"mình nghi em" is said to the listener: the speaker does not become their own suspect', () => {
  for (const [xung, line] of [['mình', 'Mình nghi em vì em nói lươn lươn'], ['t', 'Bảo, t nghi em đổi lời hả? em nhớ lại coi']])
    assert.equal(ownPronouns(line, { xung, goi: 'ông' }, ['Gia Bảo', 'Minh Khôi']), line);
  // with no word of its own before the verb, "em" is still the speaker reading the listener's words back
  assert.equal(ownPronouns('ủa sao nghi em', { xung: 't', goi: 'ông' }, ['Gia Bảo']), 'ủa sao nghi t');
});
