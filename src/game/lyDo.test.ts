// A feeling the code dealt on day 1 is a reason for day 1 only: from day 2 the model is not shown the words again, and
// is told what the whole table has seen that seat do.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildThinkPrompt, buildVotePrompt } from './botDayPrompt.ts';
import { gutOnly, HUNCHES } from './botVoice.ts';
import type { BotAiView } from './botAi.ts';

const names = ['Lan Anh', 'Đức Anh', 'Khôi', 'Linh', 'Nam', 'Vy'];

test('a hunch, or the same hunch said again, holds no fact', () => {
  for (const [vi, en] of HUNCHES) assert.ok(gutOnly(vi, names) && gutOnly(en, names), vi);
  for (const why of ['Hiền kiểu diễn, ngờ ngợ, giữ phiếu', 'nghi Khôi nhất, cứ giả ngơ hoài', 't chả hiểu sao k ưa Vy, nghi bà', 'Cứ thấy không hợp cạ', 'hiền quá đâm nghi, vote Nam cho chắc', 'Hiền kiểu diễn, mình vẫn ngờ bà ấy']) assert.ok(gutOnly(why, names), why);
  for (const why of ['Khôi dồn Linh hoài, giờ Linh chết rồi nghi quá', 'rút phiếu rồi nói chưa chắc, vibe sai sai', 'ngày 1 nó vote t, giờ còn nói bà diễn', 't vote ông vì ông nói vote bừa', 'soi ra Sói']) assert.ok(!gutOnly(why, names), why);
});

const players = names.map((name, i) => ({ id: `p${i}`, name, alive: true }));
const view = (round: number, why: string, role = 'villager'): BotAiView => ({
  kind: 'think', lang: 'vi', round, self: { id: 'p0', name: 'Lan Anh', roleId: role as never }, players, chat: [],
  mind: { day: round, suspects: [{ id: 'p1', level: 2, why }], trusts: [], hunches: [], memo: [`ngày 1 t vote Đức Anh (${why})`], vote: { target: 'p1', why, sure: 2 } },
  myVote: 'p1',
  facts: { deaths: [], said: [], rounds: round > 1 ? [{ round: 1, votes: [{ voter: 'p1', target: 'p3' }], lynched: 'p3' }] : [] },
});

test('day 2: the hunch leaves the head, and the morning says what that seat did', () => {
  const why = 'cứ thấy không hợp cạ';
  assert.match(buildThinkPrompt(view(1, why)).user, new RegExp(why));
  for (const build of [(v: BotAiView) => buildThinkPrompt(v), (v: BotAiView) => buildVotePrompt({ ...v, kind: 'vote' }, ['p1', 'p2'])]) {
    const user = build(view(2, why)).user;
    assert.doesNotMatch(user, /hợp cạ/);
    assert.match(user, /linh cảm hôm trước|đoán đại/);
  }
  const think = buildThinkPrompt(view(2, why)).user;
  assert.match(think, /Đức Anh» ngày 1 bỏ cho «Linh» \(bị treo\)/);
  const added = think.split('Việc [THINK]')[1].length - buildThinkPrompt(view(2, 'Đức Anh đổi phiếu hai lần')).user.split('Việc [THINK]')[1].length;
  assert.ok(think.split('Việc [THINK]')[1].split(' Trả ')[0].split('đáng nghi.')[1].trim().split(/\s+/).length <= 60, `${added}`);
  // the same words for a Wolf
  assert.equal(buildThinkPrompt(view(2, why, 'werewolf')).user.split('Việc [THINK]')[1], think.split('Việc [THINK]')[1]);
});

test('a reason with something that happened in it stays as it was', () => {
  const user = buildThinkPrompt(view(2, 'Đức Anh đổi phiếu hai lần')).user;
  assert.match(user, /Đức Anh đổi phiếu hai lần/);
  assert.doesNotMatch(user, /linh cảm hôm trước/);
});

test('the scripted bots never go after whoever talks least', () => {
  for (const file of ['./smartAI.ts', './autoGM.ts']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /nói quá ít|hơi im lặng|ít đưa lập luận|im hơi|sự im lặng đó|né (?:tránh|trả lời|nhắc)|ẩn mình|dodging|pretty quiet|that quiet|quiet makes me|quieter seats|ghế im lặng|spokenCounts\[p\.id\] \?\? 0\) === 0\) score/, file);
  }
});

test('no character is written to watch who stays quiet', () => {
  assert.doesNotMatch(readFileSync(new URL('./botPersona.ts', import.meta.url), 'utf8'), /để ý (?:ai )?im|who(?:'s| is)? (?:quiet|silent)|notices (?:the )?silence/);
});
