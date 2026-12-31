// Five things three real matches showed wrong (cham-b3): what a line is taken to mean, what a bot may say of
// its own ballot, the pack after the match, off-topic talk, and ready-made lines at the reunion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, stances, tableSync, type TableCtx } from '../game/botTable.ts';
import { falseAccount, type LineRules } from '../game/botVoice.ts';
import { buildAfterPrompt } from '../game/botDayPrompt.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { BotAiView } from '../game/botAi.ts';

const NAMES = ['Hải', 'Bảo Trâm', 'Tuấn Kiệt', 'Minh Khôi', 'Lan Anh', 'Đức Anh', 'Khánh Linh', 'Thảo Vy'];
const SEATS = NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
const read = (line: string) => {
  const s = stances(line, SEATS);
  return { against: s.against.map((x) => x.name), backed: s.backed.map((x) => x.name) };
};

test('asking and passing on are neither a charge nor a defence', () => {
  for (const line of [
    'Trâm, sao hôm qua m vote Kiệt v?', "Trâm, why'd you vote Đức Anh yesterday?", 'ai vote Kiệt vậy?', 'ai nghi Kiệt?', 'Khôi hỏi Trâm sao vote Kiệt', 'Trâm vote Kiệt rồi đó',
    'ai tin Kiệt?', 'Kiệt dân hả?', 'sao m bênh Kiệt?', 'Kiệt là sói hả?', 'Kiệt đâu rồi?', 'Kiệt ơi nói gì đi', 'Khôi bị treo oan rồi',
  ])
    assert.deepEqual(read(line).against, line === 'Khôi bị treo oan rồi' ? [] : [], line);
  for (const line of ['ai tin Kiệt?', 'Kiệt dân hả?', 'sao m bênh Kiệt?', 'Trâm, sao hôm qua m vote Kiệt v?']) assert.deepEqual(read(line).backed, [], line);
});

test('a charge, a vote of its own and a call to vote still count; so does a defence', () => {
  for (const line of [
    'nghi Kiệt quá', 'Kiệt gian lắm', 'Kiệt là sói', 'sao Kiệt gian vậy?', 'tui vote Kiệt', 't dồn Kiệt đây', 'vote Kiệt đi', 'ông vote Kiệt đi', 'mọi người treo Kiệt nha', 'chốt Kiệt',
    'Kiệt kìa, gian lắm', 'voting Kiệt, spill if wrong', 'hang Kiệt, he is sus', 'tui thấy Kiệt né câu hỏi', 'sao ông vote Trâm? tui nghi Kiệt', 'Kiệt dí t hoài, nghi Kiệt',
  ])
    assert.ok(read(line).against.includes('Tuấn Kiệt'), `${line}: ${JSON.stringify(read(line))}`);
  assert.deepEqual(read('sao ông vote Trâm? tui nghi Kiệt').against, ['Tuấn Kiệt']);
  for (const line of ['đừng treo Kiệt', 'Kiệt hiền mà', 'tui tin Kiệt', 'Kiệt dân đó', 'Kiệt không phải sói đâu', 'leave Kiệt alone'])
    assert.deepEqual(read(line), { against: [], backed: ['Tuấn Kiệt'] }, line);
  for (const line of ['tui không nghi Kiệt', 'đừng vote Kiệt']) assert.deepEqual(read(line).against, [], line);
});

test('the ways real matches said it (cham-b3)', () => {
  for (const [line, against] of [
    ['ê Lan Anh, bả chỉ Đức Anh riết hôm qua, tui nghi bả nha', 'Lan Anh'],
    ['Kiệt ơi, t nghi m rồi á', 'Tuấn Kiệt'],
    ['t thấy Trâm im quá', 'Bảo Trâm'],
    ['Vy ném cà chua xong còn giả vờ ngây thơ', 'Thảo Vy'],
    ['nghĩ lại rồi, Kiệt', 'Tuấn Kiệt'],
    ['em tin Trâm nên bỏ phiếu Vy', 'Thảo Vy'],
    ['Vy is playing the innocent a bit too hard', 'Thảo Vy'],
    ['lol Đức Anh, i voted u first', 'Đức Anh'],
    ['Vy bênh Trâm hoài, tui thấy hơi lạ', 'Thảo Vy'],
    ['Kiệt nói nhiều về tui quá ha, nghi tui hơn nghi Vy á', 'Tuấn Kiệt'],
    ['Mình ngờ Trâm, chưa rõ', 'Bảo Trâm'],
  ] as const)
    assert.ok(read(line).against.includes(against), `${line}: ${JSON.stringify(read(line))}`);
  assert.deepEqual(read('em tin Trâm nên bỏ phiếu Vy'), { against: ['Thảo Vy'], backed: ['Bảo Trâm'] });
  assert.ok(!read('Vy is playing the innocent a bit too hard').backed.length);
  assert.ok(!read('Vy ném cà chua xong').against.length);
  for (const line of ['dồn Trâm hoài chi dữ dị', 'vậy thôi k dồn Trâm nữa', 'Trâm đừng vội', 'Trâm cãi gắt quá, bình tĩnh nha', 'Trâm mới nói cảm giác thôi mà, dồn dữ vậy'])
    assert.deepEqual(read(line).against, [], line);
});

test('what a bot says of its ballot now is where the ballot is; "you" is the one being answered', () => {
  const truth: NonNullable<LineRules['truth']> = { names: NAMES, self: 'Khánh Linh', voted: [['Khánh Linh', 'Hải'], ['Khánh Linh', 'Bảo Trâm']], claimed: [], mine: 'Bảo Trâm', to: ['Lan Anh'] };
  assert.equal(falseAccount('tui vote Hải cho chắc', truth), true);
  for (const line of ['tui vote Trâm cho chắc', 'hồi nãy tui vote Hải mà', 'lúc đầu t vote Hải, giờ đổi', 'i voted Hải earlier']) assert.equal(falseAccount(line, truth), false, line);
  // Lan Anh, the one answered, never voted Hải; somebody else who spoke lately did
  const answer = { ...truth, self: 'Minh Khôi', mine: 'Hải', voted: [['Minh Khôi', 'Hải']] as Array<[string, string]>, to: ['Khánh Linh'] };
  assert.equal(falseAccount('vì ông vote Hải nãy giờ đó', answer), true);
  assert.equal(falseAccount('vì ông vote Hải nãy giờ đó', { ...answer, to: ['Minh Khôi'] }), false);
  // "you did not go at them as much" states no such thing
  assert.equal(falseAccount('tại ông cà Linh với Thảo đâu có nhiều bằng', { ...truth, against: [], to: ['Tuấn Kiệt'] }), false);
});

test('the pack is named to a Wolf after the match, won or lost', () => {
  const players = NAMES.slice(0, 5).map((name, i) => ({ id: `p${i}`, name, alive: true }));
  const prompt = (t: 'wolf_won' | 'wolf_caught', wolves: number[]) =>
    buildAfterPrompt({
      kind: 'chat', lang: 'vi', round: 2, self: { id: 'p1', name: 'Bảo Trâm', roleId: 'werewolf' }, players, chat: [],
      after: { hook: t === 'wolf_won' ? { t } : { t, day: 1 }, winner: t === 'wolf_won' ? 'werewolves' : 'villagers', roles: Object.fromEntries(players.map((p, i) => [p.id, wolves.includes(i) ? 'werewolf' : 'villager'])) },
    } as unknown as BotAiView).user;
  for (const t of ['wolf_won', 'wolf_caught'] as const) {
    assert.match(prompt(t, [1, 3]), /Đồng bọn Sói của bạn: «Khôi», ngoài ra không còn ai/);
    assert.match(prompt(t, [1]), /Bạn là Sói duy nhất/);
  }
});

/** A table in day 2; the person types the lines one after another, then the bots answer the first of each. */
function talk(lines: string[]) {
  let at = 1_000_000;
  const t = newTable();
  const chat: TableCtx['chat'] = [];
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: at + 90_000, seats: SEATS, chat, dayStartedAt: 999_000, votes: [], minds: emptyMinds(), rng: () => 0.95 });
  tableSync(t, ctx());
  return lines.map((text, i) => {
    at += 5000;
    t.jobs = [];
    chat.push({ id: `h${i}`, senderId: 'p0', text, at });
    tableSync(t, ctx());
    const answers = t.jobs.filter((j) => j.why?.t === 'answer');
    const first = answers[0];
    t.jobs = [];
    if (first) {
      at += 1000;
      chat.push({ id: `bot_reply_${i}`, senderId: first.botId, text: 'ừ mưa thiệt, lạnh ghê ha', at });
      tableSync(t, ctx());
    }
    return { answered: answers.length, followed: t.jobs.filter((j) => j.why?.t === 'answer').length };
  });
}

test('from the second off-topic line of a day one bot answers and nobody picks it up', () => {
  const [first, second, third] = talk(['trời mưa rồi', 'abc abc', 'sạc pin cái đã']);
  assert.ok(first.answered >= 2 && first.followed > 0, `the first is banter as ever: ${JSON.stringify(first)}`);
  assert.deepEqual([second, third], [{ answered: 1, followed: 0 }, { answered: 1, followed: 0 }]);
  // talk about the game is not off the subject
  const [, game] = talk(['trời mưa rồi', 'mọi người nghĩ sói là ai?']);
  assert.ok(game.answered >= 2, JSON.stringify(game));
});
