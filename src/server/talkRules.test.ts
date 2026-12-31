// Somebody new asks the table how the game works: one bot answers, by the rules the code plays by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, tableSync, type TableCtx } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { ruleAsked } from '../game/botRules.ts';
import { buildBotAiPrompt, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { turn } from './talkRig.ts';

// thu-online-20 and the owner, word for word, with the ones that already worked
const ASKED = [
  ['tiên tri là làm gì vậy mn', /soi/],
  ['mà sói thắng kiểu gì vậy ạ', /bằng hoặc đông hơn/],
  ['bảo vệ làm gì z', /bảo vệ 1 người/],
  ['phiếu trắng là sao vậy', /bỏ phiếu/],
  ['dân thắng kiểu gì', /hết Sói/],
  ['phù thủy là gì', /lọ thuốc/],
  ['what does the seer do?', /Werewolves/],
  ['how do wolves win', /Wolves win/],
] as const;
const NOT_ASKED = ['ai là sói', 'tiên tri đâu rồi', 'sao bảo vệ không đỡ', 'Bảo làm gì lạ', 't là tiên tri, soi Kiệt ra sói', 'sói làm gì mà ác v', 'mà sao m vote t', 'Trúc Lam nói gì mình chưa hiểu, chỉ mình với', 'đêm qua làm gì mà im re', 'ai thắng kiểu gì cũng được'];

test('a role gets the half that matters, and somebody arguing gets no lecture', () => {
  assert.match(ruleAsked('thợ săn là làm gì vậy') ?? '', /chết.*(?:bắn|kéo)/i);
  assert.match(ruleAsked('tien tri la gi vay') ?? '', /Tiên Tri/);
  assert.match(ruleAsked('làm sao để dân thắng') ?? '', /Dân thắng/);
  for (const line of ['m vote sao v', 'Khôi vote sao vậy', 'soi t ra sói là sao']) assert.equal(ruleAsked(line), undefined, line);
});

test('which lines ask for a rule, and the rule each gets', () => {
  for (const [line, want] of ASKED) assert.match(ruleAsked(line, /^(?:what|how)/.test(line) ? 'en' : 'vi') ?? '', want, line);
  for (const line of NOT_ASKED) assert.equal(ruleAsked(line), undefined, line);
});

const NAMES = ['Tùng', 'Thảo My', 'Đức Huy', 'Tuấn Kiệt', 'Hữu Phước', 'Thảo Vy', 'Lan Anh'];
function pick(line: string, seed: number, phase: string, seer = '', votes: TableCtx['votes'] = [], people = ['Tùng']) {
  let x = seed;
  const t = newTable();
  const seats = NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: !people.includes(name) }));
  const ctx = (chat: TableCtx['chat']): TableCtx => ({ now: 1_000_000, matchKey: 'm', day: 1, phase, endsAt: 1_030_000, seats, chat, dayStartedAt: 999_000, votes, minds: emptyMinds(), rng: () => ((x = (x * 48271) % 2147483647) / 2147483647), checks: (bot) => (bot === seats.find((s) => s.name === seer)?.id ? [{ id: 'p6', wolf: true }] : undefined) });
  tableSync(t, ctx([]));
  t.jobs = [];
  tableSync(t, ctx([{ id: 'h', senderId: 'p0', text: line, at: 1_000_000 }]));
  return { jobs: t.jobs.filter((j) => j.kind !== 'think'), t };
}

test('one bot answers, talking or voting, in a room of people too, and nobody weighs it as a case', () => {
  for (let seed = 1; seed < 40; seed++) {
    for (const [phase, votes, people] of [
      ['day_discussion', [], ['Tùng']],
      ['day_voting', [{ voterId: 'p1', targetId: 'p0' }, { voterId: 'p2', targetId: 'p0' }], ['Tùng']],
      ['day_discussion', [], ['Tùng', 'Lan Anh']],
    ] as const) {
      const got = pick('tiên tri là làm gì vậy mn', seed * 97, phase, '', [...votes], [...people]);
      assert.deepEqual(got.jobs.map((j) => [j.kind, j.why?.t === 'answer' && j.why.says, j.held]), [['talk', 'rule', undefined]], `${phase} ${seed}`);
      // the same seat whoever holds the role
      for (const seer of ['Thảo My', 'Đức Huy', 'Thảo Vy']) assert.equal(pick('tiên tri là làm gì vậy mn', seed * 97, phase, seer, [...votes], [...people]).jobs[0].botId, got.jobs[0].botId);
    }
  }
});

test('the rule goes into the question, and the answer stands even when the model gives nothing', async () => {
  const view: BotAiView = { kind: 'chat', lang: 'vi', round: 1, self: { id: 'p1', name: 'Đức Huy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [{ from: 'Tùng', text: 'mà sói thắng kiểu gì vậy ạ' }], replyTo: { from: 'Tùng', text: 'mà sói thắng kiểu gì vậy ạ', toMe: false, says: 'rule' } };
  const prompt = buildBotAiPrompt(sanitizeBotAiView(view) ?? view).user;
  assert.match(prompt, /bằng hoặc đông hơn/);
  assert.match(prompt, /không phải lý do nghi/);
  const said = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'mà sói thắng kiểu gì vậy ạ', write: ['khi sói còn đông bằng người còn lại là sói thắng nha'] });
  assert.match(said.line, /sói thắng/);
  assert.equal(said.asked[0].replyTo?.says, 'rule');
  // nothing usable from the model: the rule itself, in the bot's voice
  const silent = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'tiên tri là làm gì vậy mn', write: [''] });
  assert.match(silent.line.toLowerCase(), /tiên tri.*soi/);
});

test('in an answer a bare short name is the person answered, whoever the ballot is on', async () => {
  const { line } = await turn({ who: 'Gia Bảo', asker: 'Vy Vy', asked: 'sao giờ, mình nghĩ vậy đúng không', people: ['Vy Vy'], votes: [['Gia Bảo', 'Thảo Vy']], write: ['Vy nói cũng đúng á'] });
  assert.match(line.toLowerCase(), /^vy vy nói cũng đúng/);
});
