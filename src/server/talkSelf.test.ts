// A bot knows which lines at the table are its own, and does not deny what it typed or voted: every line here is from
// stored matches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deniesSelf } from '../game/botRecall.ts';
import { buildBaseView, buildBotAiPrompt, sanitizeBotAiView, toGhostTalk, toViewChat, toWolfTalk } from '../game/botAi.ts';
import { misremembers, recallOf } from '../game/botRecall.ts';
import { shortNames } from '../game/botVoice.ts';
import { newTable } from '../game/botTable.ts';
import { turn } from './talkRig.ts';

// what is read here is the old scripted prompts; the brain's own are botBrain.test.ts
process.env.MASOI_BRAIN = 'old';

const names = ['Quốc Huy', 'Lan Anh', 'Tuấn Kiệt', 'Khánh Linh', 'Đức Anh', 'Thảo Vy'];
const denies = (line: string, own: string[], to?: string, voted: string[] = []) => deniesSelf(line, { own, voted, to, names });

test('a denial of its own words or ballot is caught', () => {
  assert.ok(denies('ơ tao có nghi mày đâu, bình tĩnh coi', ['ờ, tao vẫn thấy mày giả ngơ đó'], 'Lan Anh'));
  assert.ok(denies('ủa t có hỏi gì đâu, ông tự nhiên trả lời', ['Kiệt, sao hôm qua t vote Khôi vậy ta?'], 'Tuấn Kiệt'));
  assert.ok(denies('Linh, tui có nói Linh cãi đâu, tui chỉ thấy nói hơi bực thôi', ['ủa vote đại mà nghe Linh cãi hoài cũng hơi bực á'], 'Khánh Linh'));
  assert.ok(denies('t chưa vote ai mà', [], 'Lan Anh', ['Đức Anh']));
  assert.ok(denies('mình có vote ông đâu', [], 'Đức Anh', ['Đức Anh']));
  assert.ok(denies('tui nghi Linh hồi nào', ['tui nghi Linh á'], 'Lan Anh'));
  assert.equal(denies('ơ tao có nghi mày đâu', ['ờ, tao vẫn thấy mày giả ngơ đó'], 'Lan Anh'), 'ờ, tao vẫn thấy mày giả ngơ đó');
});

test('a true denial is left alone', () => {
  // denying being something is no denial of having said it
  assert.equal(denies('ủa Huy, t có giả ngơ đâu', ['từ từ, t dân mà'], 'Quốc Huy'), null);
  assert.equal(denies('t chưa vote ai hết mà', ['hỏi tui thì tui hỏi ai'], 'Đức Anh'), null);
  assert.equal(denies('mình vote Lan Anh chứ có vote ông đâu', [], 'Đức Anh', ['Lan Anh']), null);
  // what it said was that somebody else does not, not that it does
  assert.equal(denies('v là sao, t có nói thương Bảo đâu, m đừng bóp méo', ['ủa Vy cũng đâu có thương gì Bảo đâu t thấy'], 'Thảo Vy'), null);
  assert.equal(denies('ơ tui có nghi Đức Anh đâu, tui chỉ thấy ông Huy lạ thôi', ['tui dân nha, đừng nghi tui'], 'Đức Anh'), null);
  // asking whom somebody suspects accuses nobody, and a phrase it quotes back is not its own claim
  assert.equal(denies('t có nghi ông Huy đâu, t thấy ông ấy lạ thôi', ['ừ, nghe cũng có lý, mà ông Huy nghi ai trước đi'], 'Quốc Huy'), null);
  assert.equal(denies('v là sao, t có nói thương Linh đâu, m đừng bóp méo', ['t nghi Vy vì cái câu "thương gì Linh" đó, cấn thiệt'], 'Thảo Vy'), null);
  // "đâu có sai" and "chứ đâu" own the deed; words it says somebody else typed are not its own
  assert.equal(denies('t dan cái j, t vote m đâu có sai', ['m bật t hoài'], 'Lan Anh', ['Lan Anh']), null);
  assert.equal(denies('ủa t hỏi Kiệt chứ đâu', ['Kiệt, sao hôm qua t vote Khôi vậy ta?'], 'Đức Anh'), null);
  assert.equal(denies('t có nói thương Linh đâu, m đọc lại đi', ['ủa câu thương Linh đó m nói mà, t nhớ nha'], 'Thảo Vy'), null);
  // about somebody else's words
  assert.equal(denies('ông có hỏi gì đâu', ['sao ông vote Linh?'], 'Đức Anh'), null);
  assert.equal(denies('ai bảo tui nghi ông đâu', ['ờ t nghi Linh'], 'Đức Anh'), null);
});

const view = (chat: Array<[string, string]>, extra: object = {}) => ({
  kind: 'chat', lang: 'vi', round: 2, self: { id: 'p0', name: 'Quốc Huy', roleId: 'villager' },
  players: names.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: chat.map(([from, text]) => ({ from, text, by: `p${names.indexOf(from)}` })), ...extra,
});
const promptOf = (v: object) => buildBotAiPrompt(sanitizeBotAiView(v)!).user;

test('its own lines are its own in every chat list, the others by the names of the living list', () => {
  const user = promptOf(view([['Quốc Huy', 'ờ, tao vẫn thấy mày giả ngơ đó'], ['Tuấn Kiệt', 'ghê v']]));
  assert.match(user, /(^|\n)bạn: "ờ, tao vẫn thấy mày giả ngơ đó"/);
  assert.match(user, /«Kiệt»: "ghê v"/);
  assert.doesNotMatch(user, /«Quốc Huy»: "|«Tuấn Kiệt»: "/);
  const wolf = promptOf(view([], { self: { id: 'p0', name: 'Quốc Huy', roleId: 'werewolf' }, pack: ['p0', 'p2'], wolfChannel: true, wolfTalk: [{ from: 'Quốc Huy', text: 'cắn Linh nha', by: 'p0' }, { from: 'Tuấn Kiệt', text: 'ok', by: 'p2' }] }));
  assert.match(wolf, /bạn: "cắn Linh nha" \| «Kiệt»: "ok"/);
});

test('answering about its words, it is shown the line it typed', () => {
  const user = promptOf(view([['Quốc Huy', 'ờ, tao vẫn thấy mày giả ngơ đó'], ['Lan Anh', 't có giả ngơ đâu']], { replyTo: { from: 'Lan Anh', text: 't có giả ngơ đâu', toMe: true, bot: true } }));
  assert.match(user, /Bạn đã nhắn \(cả bàn thấy, đừng chối\): "ờ, tao vẫn thấy mày giả ngơ đó"/);
  const other = promptOf(view([['Quốc Huy', 'trưa nay ăn gì chưa'], ['Lan Anh', 'chào mn']], { replyTo: { from: 'Lan Anh', text: 'chào mn', toMe: true, bot: true } }));
  assert.doesNotMatch(other, /đừng chối\): "trưa/);
});

test('a false denial is written again with the old line beside it, and two of them mean silence', async () => {
  const chat: Array<[string, string]> = [['Đức Huy', 'ờ, tao vẫn thấy mày giả ngơ đó'], ['Linh', 't có giả ngơ đâu']];
  const base = { who: 'Đức Huy', asker: 'Linh', asked: 't có giả ngơ đâu', chat };
  const got = await turn({ ...base, write: ['ơ tao có nghi mày đâu, bình tĩnh coi', 'thì thấy lạ nên nói vậy thôi =))'] });
  assert.equal(got.asked.length, 2);
  assert.equal(got.asked[1].denied, 'ờ, tao vẫn thấy mày giả ngơ đó');
  assert.match(got.line, /thấy lạ/);
  const still = await turn({ ...base, write: ['ơ tao có nghi mày đâu', 'tao đâu có nghi mày đâu mà'] });
  assert.equal(still.asked.length, 2);
  assert.equal(still.line, '');
  const user = buildBotAiPrompt(sanitizeBotAiView({ ...view([['Quốc Huy', 'x']]), redo: 'ơ tao có nghi mày đâu', denied: 'ờ, tao vẫn thấy mày giả ngơ đó' })!).user;
  assert.match(user, /chối điều chính bạn đã làm/);
  assert.match(user, /"ờ, tao vẫn thấy mày giả ngơ đó"/);
});

test('a claimed Seer asked again does not read the same line out', async () => {
  const table = newTable();
  table.claims.push({ by: 'p0', role: 'seer', wolves: ['p2'], goods: [], day: 2, replies: [] });
  const check = 'tui tiên tri, đêm qua soi Kiệt ra sói đó';
  const got = await turn({ who: 'Đức Huy', asker: 'Tèo', asked: 'soi ai nói lại coi', chat: [['Đức Huy', check], ['Kiệt', 'xạo'], ['Tèo', 'soi ai nói lại coi']], write: ['tui tiên tri, đêm qua soi Kiệt ra sói đó', 'Kiệt là sói, tui soi rồi'], table });
  assert.equal(got.asked.length, 2);
  assert.match(got.line, /Kiệt là sói/i, got.line);
  const user = promptOf(view([['Quốc Huy', check]], { replyTo: { from: 'Lan Anh', text: 'soi ai nói lại coi', toMe: true, bot: true }, pinned: [{ by: 'p0', role: 'seer', wolves: ['p2'], goods: [], day: 2, replies: [] }] }));
  assert.match(user, /cùng kết quả, chữ khác, ngắn hơn/);
});

test('a person who takes a bot\'s name puts no words in its mouth', () => {
  const seats = ['Quốc Huy', 'Lan Anh', 'Quốc Huy'].map((name, i) => ({ id: `p${i}`, name, roleId: 'werewolf' as const, isAlive: true, isBot: i === 0 }));
  const msg = (senderId: string, text: string, extra: object = {}) => ({ senderId, senderName: 'Quốc Huy', text, ...extra });
  const bot = buildBaseView('chat', 'vi', 2, seats[0] as never, seats as never, toViewChat([msg('p0', 'chào mn nha'), msg('p2', 't nghi Lan Anh, chắc luôn')]));
  bot.wolfTalk = toWolfTalk([msg('p2', 'cắn Lan Anh nha', { isWolf: true })]);
  bot.replyTo = { from: 'Lan Anh', text: 'sao ông nghi tui', toMe: true, bot: true };
  // Solo sends the view over the wire and Online hands it straight on: the same either way
  for (const v of [bot, sanitizeBotAiView(JSON.parse(JSON.stringify(bot)))!]) {
    const user = buildBotAiPrompt(v).user;
    assert.match(user, /bạn: "chào mn nha"/);
    assert.doesNotMatch(user, /bạn: "t nghi Lan Anh|đừng chối\): "t nghi/);
  }
  assert.doesNotMatch(buildBotAiPrompt({ ...bot, wolfChannel: true, pack: ['p0', 'p2'] }).user, /bạn: "cắn Lan Anh/);
  assert.equal(toGhostTalk([msg('p2', 'hi', { isGhost: true })])[0].by, 'p2');
  const rec = recallOf({ known: { names: seats.map((p) => [p.id, p.name]), rounds: [] } }, 'p0', 2, (n) => shortNames(n, false, true), { said: [{ senderId: 'p2', text: 't nghi Anh, lạ lắm' }] })!;
  assert.equal(misremembers('t có nghi Anh đâu', rec), false);
});
