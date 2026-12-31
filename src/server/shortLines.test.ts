// A word or two, a line each persona draws its length for, and no final period.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBotAiPrompt, sanitizeChatLine, type BotAiView } from '../game/botAi.ts';
import { terseOf, wordCap } from '../game/botDayPrompt.ts';
import { bareName, lineFault, styleLine } from '../game/botVoice.ts';
import { PERSONAS } from '../game/botPersona.ts';

const players = ['Minh Khôi', 'Bảo Châu', 'Cyan', 'Lan Anh'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
const view = (over: Partial<BotAiView> = {}): BotAiView => ({ kind: 'chat', lang: 'vi', round: 2, self: { id: 'p1', name: 'Bảo Châu', roleId: 'villager' }, players, chat: [], ...over });
const shape = (v: BotAiView) => /(?:Trả|Reply) (\{.*\})/.exec(buildBotAiPrompt(v).user)![1];
const cap = (v: BotAiView) => Number(/(?:tối đa|at most) (\d+)/.exec(shape(v))?.[1]);

test('every table line is told its own length in the shape it fills, in both languages', () => {
  for (const [v, re] of [
    [view(), /"say":"<tối đa \d+ chữ>"/],
    [view({ lang: 'en' }), /"say":"<at most \d+ words>"/],
    [view({ lang: 'both' }), /"vi":"<tối đa \d+ chữ>","en":"<same in casual English, at most \d+ words>"/],
    [view({ say: { act: 'drop', from: 'Cyan', y: 'x', cur: 'Cyan', end: { how: 'self', way: 1 } } as never }), /"say":"<tối đa \d+ chữ>"/],
  ] as const) assert.match(shape(v), re);
  assert.doesNotMatch(buildBotAiPrompt(view()).user, /1 tới 12 chữ|1 to 12 words/);
  // a story asked for is not cut to a few words
  assert.match(shape(view({ replyTo: { from: 'Cyan', text: 'kể chuyện cười đi', toMe: true } })), /<câu của bạn>/);
});

test('the length follows what the line answers, never the card of who says it', () => {
  const lines = (over: Partial<BotAiView>) => Array.from({ length: 60 }, (_, i) => cap(view({ ...over, seed: `s${i}` })));
  const asked = lines({ replyTo: { from: 'Cyan', text: 'm vote ai', toMe: true } });
  const why = lines({ replyTo: { from: 'Cyan', text: 'sao m vote t', toMe: true } });
  assert.ok(asked.filter((n) => n <= 3).length > 10, `mostly curt: ${asked}`);
  assert.ok(why.every((n) => n >= 7 && n < 14), `room for a reason: ${why}`);
  for (let i = 0; i < 20; i++)
    assert.equal(cap(view({ seed: `s${i}` })), cap(view({ seed: `s${i}`, self: { id: 'p1', name: 'Bảo Châu', roleId: 'werewolf' } })));
  // the second draft of a line keeps its length
  assert.equal(cap(view({ seed: 'a' })), cap(view({ seed: 'a', redo: 'câu cũ' })));
});

test('a curt character is cut shorter more often', () => {
  assert.ok(terseOf('Bảo Châu') && terseOf('Đức Huy') && !terseOf('Kim Ngân'));
  const sum = (terse: boolean) => Array.from({ length: 200 }, (_, i) => wordCap('line', terse, `k${i}`)).reduce((a, b) => a + b, 0);
  assert.ok(sum(true) < sum(false) * 0.85);
});

test('a word or two may be said again, only not twice running', () => {
  const rules = { self: 'Châu', spoke: [], own: ['ừ', 'k chắc lắm'], said: ['ừ', 'để coi đã'], recent: ['ừ', 'k', 'để coi đã', 'ai biết'] };
  for (const line of ['ừ', 'k', 'Khôi á']) assert.equal(lineFault(line, rules), null, line);
  assert.equal(lineFault('ai biết', rules), 'echo', 'the very line just sent');
  assert.equal(lineFault('ừ', { ...rules, said: ['ừ'] }), 'echo', 'its own line again straight away');
  assert.equal(sanitizeChatLine('k', view()), 'k');
  assert.equal(sanitizeChatLine('.', view()), null);
});

test('no bot ends a line with a period; a careful one keeps its capital', () => {
  assert.equal(styleLine('Chưa đủ để treo đâu.', PERSONAS['Minh Khôi']), 'Chưa đủ để treo đâu');
  assert.equal(styleLine('Chưa đủ.', PERSONAS['Bảo Châu']), 'chưa đủ');
  assert.equal(styleLine('khó nói...', PERSONAS['Bảo Châu']), 'khó nói...');
});

test('a person who asked why or wrote at length is not answered in two words, and a ballot told of has room for the name', () => {
  const lowest = (over: Partial<BotAiView>) => Math.min(...Array.from({ length: 80 }, (_, i) => cap(view({ ...over, seed: `s${i}` }))));
  const reply = (text: string, bot?: boolean) => ({ replyTo: { from: 'Cyan', text, toMe: true, ...(bot ? { bot } : {}) } });
  const long = 't thấy nãy giờ m cứ né hoài mà chẳng nói được cái gì cho ra hồn hết';
  assert.ok(lowest(reply(long)) >= 5);
  assert.ok(lowest({ replyTo: { from: 'Cyan', text: 'sao m vote t', toMe: false } }) >= 5);
  assert.ok(lowest(reply(long, true)) < 5, 'bot to bot stays as drawn');
  assert.ok(lowest(reply('m vote ai')) < 5);
  assert.ok(lowest({ event: { t: 'voted', target: 'p2' } as never }) >= 3);
});

test('a name alone answers only who', () => {
  const names = ['Minh Khôi', 'Bảo Châu', 'Cyan'];
  for (const line of ['Bảo á', 'ơ, Châu', 'Khôi hả', 'Cyan']) assert.ok(bareName(line, 'sao hỏi mình vậy?', names), line);
  assert.ok(!bareName('Khôi á', 'm nghi ai?', names));
  for (const line of ['ừ', 'k', 'vote Khôi', 'Khôi hiền mà']) assert.ok(!bareName(line, 'm thấy sao?', names), line);
});
