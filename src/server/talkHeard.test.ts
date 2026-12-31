// What a voting bot takes from what it heard: the point keeps its meaning, and only words about its own ballot move it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBotAiDecision, retold, type BotAiView } from '../game/botAi.ts';
import { falseAccount, lineFault, offCourse, stillOn } from '../game/botVoice.ts';
import { newTable, tableDue, tableSync, type TableCtx } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { turn } from './talkRig.ts';

const NAMES = ['Cyan', 'Khánh Duy', 'Tuấn Kiệt', 'Thảo My', 'Đức Huy', 'Gia Bảo'];
const id = (name: string) => `p${NAMES.indexOf(name)}`;

test('a point retold with "mình" says whose it is, instead of being thrown away', () => {
  for (const [y, want] of [
    ['Cyan xin mọi người tin mình là dân thật', 'Cyan xin mọi người tin Cyan là dân thật'],
    ['Cyan nói treo mình là mất một dân', 'Cyan nói treo Cyan là mất một dân'],
    ['Kiệt bảo tụi mình đang hùa', 'Kiệt bảo mọi người đang hùa'],
    ['Cyan kêu ngồi một mình nên bị nghi', 'Cyan kêu ngồi một mình nên bị nghi'],
    ['Cyan bảo anh em đừng treo vội', 'Cyan bảo anh em đừng treo vội'],
    ['Cyan says I am a villager, hanging me costs my village', "Cyan says Cyan is a villager, hanging Cyan costs Cyan's village"],
  ]) assert.equal(retold(y, NAMES, 'Cyan', /^Cyan says/.test(y)), want);
  // a seat called My is not anybody's \"my\", and two names in a line keep their own clause
  const two = [...NAMES, 'My', 'Vy', 'Huy'];
  assert.equal(retold('My bảo đổi qua đổi lại vô lý', two, 'Cyan'), 'My bảo đổi qua đổi lại vô lý');
  assert.equal(retold('My says hanging me is my loss', two, 'Cyan', true), "My says hanging My is My's loss");
  assert.equal(retold('Huy thúc dồn phiếu sang Vy, Vy hỏi ai vote mình', two, 'Cyan'), 'Huy thúc dồn phiếu sang Vy, Vy hỏi ai vote Vy');
  assert.equal(retold('Huy bảo đừng vội, treo mình là phí', two, 'Cyan'), 'Huy bảo đừng vội, treo Huy là phí');
  assert.equal(retold('xin đừng treo t', NAMES, ''), '', 'nobody to name it after');
  const view: BotAiView = { kind: 'vote', lang: 'vi', round: 1, self: { id: 'p1', name: 'Khánh Duy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [], revote: { current: 'p0' }, hear: [{ id: 'p1', why: '' }], args: [{ from: 'Cyan', text: 'tin mình đi' }] };
  const got = parseBotAiDecision(view, '{"loai":"xin","trung":[],"y":"xin mọi người tin mình"}');
  assert.equal(got?.kind === 'hear' && got.y, 'xin mọi người tin Cyan');
});

/** A bot votes Cyan, hears `line`, its ballot is moved to `now` before it gets to think again. */
async function rethinks(line: string, speaker: string, now: string) {
  const t = newTable();
  const minds = emptyMinds();
  const votes = [{ voterId: id('Khánh Duy'), targetId: id('Cyan') }];
  const chat: TableCtx['chat'] = [];
  const seats = NAMES.map((name) => ({ id: id(name), name, alive: true, bot: name !== 'Cyan' }));
  let at = 1_000_000;
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 1, phase: 'day_voting', endsAt: at + 40_000, seats, chat, dayStartedAt: 999_000, votes, minds, rng: () => 0.4, checks: () => undefined });
  tableSync(t, ctx());
  t.jobs = [];
  chat.push({ id: 'h_1', senderId: id(speaker), text: line, at });
  tableSync(t, ctx());
  votes[0].targetId = id(now);
  at += 8000;
  const job = tableDue(t, at).find((j) => j.kind === 'rethink' && j.botId === id('Khánh Duy'));
  assert.ok(job, 'a re-think was queued');
  let asked = 0;
  const live: LiveTable = {
    matchKey: 'm', day: 1, phase: 'day_voting', endsAt: at + 40_000, dayStartedAt: 0, minds, table: t, seats, votes, chat: [],
    view: (kind) => ({ kind, lang: 'vi', round: 1, self: { id: id('Khánh Duy'), name: 'Khánh Duy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }) as BotAiView,
    checks: () => undefined, lean: () => undefined, post: () => {}, vote: () => true,
  };
  const room: BotRoom = { live: (fn) => fn(live), keep: (fn) => fn(live.minds), ask: async () => (asked++, null), typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => at, rng: () => 0.4, late: () => {} };
  await runTableJob(room, job);
  return asked;
}

test('a plea for one seat does not move a ballot that has since gone to another', async () => {
  assert.ok((await rethinks('t dân thật mà, tha t đi mn', 'Cyan', 'Cyan')) > 0, 'still on the one pleading');
  assert.equal(await rethinks('t dân thật mà, tha t đi mn', 'Cyan', 'Tuấn Kiệt'), 0);
  assert.ok((await rethinks('mọi người bỏ trắng đi', 'Cyan', 'Tuấn Kiệt')) > 0, 'a rally is for anybody');
});

test('the same one asking again in a phase is a push, whatever the words; a rules question or another asker is not', async () => {
  const table = newTable();
  const say = (asked: string, asker = 'Tèo') => turn({ who: 'Đức Huy', asker, asked, write: ['t thấy Vy sai sai thôi', 'hỏng biết, đoán đại á'], table, people: ['Tèo', 'Tũn'] });
  assert.equal((await say('ủa?')).asked[0].replyTo?.again, undefined);
  assert.equal((await say('t á?')).asked[0].replyTo?.again?.n, 1);
  assert.equal((await say('t á?', 'Tũn')).asked[0].replyTo?.again, undefined);
  table.voting = true;
  assert.equal((await say('t á?')).asked[0].replyTo?.again, undefined, 'a new phase');
});

// the lead's nine pairs: a second question is a push only when it presses, or says nothing of its own
test('a new question from the same one gets its own answer', async () => {
  for (const [first, second, push] of [
    ['Vy nghi ai vậy?', 'Vy thấy Khôi sao?', false],
    ['Vy vote ai?', 'Vy ăn cơm chưa?', false],
    ['Vy thấy hôm qua sao?', 'mà Vy chơi game này lâu chưa?', false],
    ['Vy ơi nghi ai?', 'sao hôm qua Vy bỏ trắng?', false],
    ['sao Vy vote t?', 'Vy có tin Khôi là Tiên Tri không, hả?', false],
    ['ủa?', 't á?', true],
    ['sao Vy vote t?', 'là sao?', true],
    ['sao Vy nghi t?', 'nghi chỗ nào?', true],
    ['sao Vy vote t?', 'ủa sao vote t?', true],
  ] as const) {
    const table = newTable();
    const go = (asked: string) => turn({ who: 'Thảo Vy', asker: 'Tèo', asked, write: ['t thấy Khôi né câu hỏi hoài', 'thì t linh cảm vậy đó'], table });
    await go(first);
    assert.equal(Boolean((await go(second)).asked[0].replyTo?.again), push, `${first} → ${second}`);
  }
});

// replay of round 5 through the first wording, read by hand: eight say the opposite of the ballot, two move badly
test('a line that lets a seat off may not go on doubting it, and a moved ballot names its seat without praise', () => {
  const others = ['Khánh Duy', 'Duy', 'Tuấn Kiệt', 'Kiệt', 'Thảo My', 'My', 'Gia Bảo', 'Bảo'];
  const off = (line: string, to: string[] = []) => offCourse(line, ['Cyan'], to, others.filter((n) => !to.includes(n)));
  for (const line of [
    'Cyan tự nhìn thấy mình ngoan thì cũng đâu có gì lạ, sói nào mà chẳng vậy.',
    'Cyan, t hỏi thật: dân thì sao lúc nãy im re, giờ mới lên tiếng xin tin?',
    'Cyan nói vậy hơi buồn á, mình chưa dám tin ngay huhu',
    'Cyan nói vậy t nghe rồi, nhưng nói thì ai cũng nói được.',
    '=)) Cyan tự cứu mình hơi lẹ đó nha, vậy bảo vệ là ai thiệt ta, giỡn thôi, mà sao ông biết treo bảo vệ thì sói cắn ai cũng chết?',
    '=)) Cyan treo mình là mất dân hả, vậy ông chắc chắn mình là dân sao?',
    '=)) ông tự khai dân rồi còn bắt tui treo ông hả? hỏi thiệt, ông dân thiệt hay diễn vậy?',
    'Cyan ơi, Cyan muốn mình tin thì tự nói đi, mình đâu biết Bảo có tin Cyan không mà nói giùm',
  ]) assert.ok(off(line), line);
  assert.ok(off('Cyan kêu dân thật nghe hơi tự khen ghê ta, t vẫn thấy ông Tuấn Kiệt nói ổn hơn.', ['Tuấn Kiệt', 'Kiệt']), 'praise');
  assert.ok(off('em theo phiếu bên đó ạ', ['Tuấn Kiệt', 'Kiệt']), 'no name');
  for (const line of [
    'ơ thôi tớ hấp tấp quá, Cyan bảo treo thì mất gì nếu không chỉ ra được hành vi giống Sói, vậy tạm bỏ qua nha',
    'ừ, Cyan nói vote giống nhau là dấu sói, nghe cũng hợp lý',
    'Cyan nói thì t tin, chứ t vẫn k chỉ ai lúc này, t hơi vội.',
    'ừ Cyan hứa sai thì chịu treo nghen, tui chưa chỉ ai hết á',
    'haha Cyan mới ngày đầu mà than oan dữ quá, tha cho ổng đi mấy ông',
    'Cyan nói vậy cũng đúng, mình chưa ai có lý do thật, mình hấp tấp quá á.',
    'Ờ, thôi t tha cho m hôm nay, mai chỉ ai thì cả nhóm vote người đó luôn nha.',
    'ủa chị Ngân bảo chốt lẹ hả, vậy em tính lại nha, em không chỉ ai hết á',
    'huhu Cyan xin sống 1 đêm, vậy thì tha đi, mai nhớ theo mn nha',
    'thôi Cyan đã nói là bảo vệ rồi mình tin đó huhu, mình sẽ không chỉ Cyan nữa',
  ]) assert.ok(!off(line), line);
  // the first hand read of the second wording
  assert.ok(off('Cyan đừng vội xin tin mà huhu, mình cũng đang rối lắm á'));
  assert.ok(off('ờ thì Cyan nói vậy cũng tội, t bỏ nghi Kiệt rồi nha, mà chưa biết vote ai haha'), 'the wrong seat let off');
  for (const [line, to] of [
    ['Khôi ơi, sao Cyan xin bỏ phiếu cho nó hoài vậy, tui thấy lạ.', 'Khôi'],
    ['Cyan xin phiếu mà còn kêu mình dân thiệt, t thấy kỳ kỳ, Tuấn Kiệt nghi bạn Cyan ghê ta', 'Tuấn Kiệt'],
    ['ông Gia Bảo, bốn người vote Cyan chưa ai có lý do thiệt hả, hay ông đang đỡ dùm Cyan vậy =))', 'Gia Bảo'],
    ['thôi đi Cyan, tui vẫn nghi ông, Gia Bảo nữa nè', 'Gia Bảo'],
    ['ơ Lan Anh, sao giờ t thấy m mới là người đáng nghi hơn Cyan đó', 'Lan Anh'],
    ['Lan Anh, ơ cái vụ Cyan kêu đừng treo nghe chướng tai ghê, sao mày không nói gì luôn?', 'Lan Anh'],
  ]) assert.ok(off(line, [to]), line);
  assert.ok(!off('ủa Cyan nói vậy nghe cũng hợp lý á huhu, mà mình vẫn thấy Thảo My hơi lạ, mình nghi Thảo My hơn', ['Thảo My', 'My']), 'the doubt is about the new seat');
  // moved: asking the new seat is fine, even about the one let off
  assert.ok(!off('ủa Gia Bảo, ông vote Cyan rồi mà sao im re vậy, ông nghe ổng nói treo là mất dân hả?', ['Gia Bảo', 'Bảo']));
  assert.ok(!off('ừ k chắc, nhưng nãy t cũng thấy Khánh Duy im hoài', ['Khánh Duy', 'Duy']));
});

// the lead's read of round 6: good lines thrown away for a ready-made one, and one read back as the bot's own
test('a remark about hanging is not a call to hang, and another seat\'s call is not this one\'s ballot', () => {
  for (const line of [
    'treo Cyan lỡ nhầm thì mất thêm dân, tớ bỏ nghi Cyan rồi',
    'ừ thôi tui hết nghi Cyan rồi, treo Cyan đúng là phí ngày',
    't thấy cũng đúng, treo Cyan lúc này thì đêm nay Sói cắn ai là người đó chết luôn, t thôi nghi Cyan rồi.',
    'mình thấy vote Cyan hơi vội rồi huhu, giờ mình để trống phiếu nha',
  ]) assert.ok(!stillOn(line, ['Cyan']), line);
  for (const line of ['thôi chỉ Cyan', 'chốt Cyan đi', 'mn vote Cyan luôn', 't vẫn treo Cyan', 'ừ, treo Cyan nha']) assert.ok(stillOn(line, ['Cyan']), line);
  const names = ['Cyan', 'Thảo My', 'Tuấn Kiệt', 'Đức Huy'];
  const truth = { names, self: 'Thảo My', mine: 'Tuấn Kiệt', voted: [], claimed: [], now: [['Thảo My', 'Tuấn Kiệt']] as Array<[string, string]> };
  assert.ok(!falseAccount('ông Tuấn Kiệt đòi chốt Cyan ngay mình thấy vội quá, nên mình vote ông nha', truth));
  assert.ok(!falseAccount('chị ấy cứ đòi chốt Cyan hoài', truth));
  assert.ok(falseAccount('thôi mình chốt Cyan nha', truth), 'its own call, on a seat its ballot is not on');
});

test('the person\'s "t" is not read back as a bot\'s own when no ballot is on it', () => {
  const truth = { names: ['Cyan', 'Đức Huy'], self: 'Đức Huy', mine: 'Cyan', voted: [], claimed: [], now: [['Đức Huy', 'Cyan']] as Array<[string, string]> };
  const rules = { recent: [], self: 'Đức Huy', xung: 't', spoke: [], truth };
  assert.equal(lineFault('bốn đứa vote t mà chưa đứa nào nêu được lý do, thôi t tha', rules), 'self');
  assert.equal(lineFault('treo t là mất một dân, thôi t tha', rules), 'self');
  for (const line of ['không ai vote t đâu ha', 'ông nghi t hả?', 't nghi Cyan thiệt']) assert.notEqual(lineFault(line, rules), 'self', line);
  assert.notEqual(lineFault('mấy người vote t hoài', { ...rules, truth: { ...truth, now: [['Cyan', 'Đức Huy']] } }), 'self');
  const view: BotAiView = { kind: 'chat', lang: 'vi', round: 1, self: { id: 'p0', name: 'Đức Huy', roleId: 'villager' }, players: [{ id: 'p0', name: 'Đức Huy', alive: true }], chat: [] };
  const got = parseBotAiDecision(view, '{"say":"thôi mình tin t·ự nhận đó"}');
  assert.equal(got?.kind === 'chat' && got.vi, 'thôi mình tin tự nhận đó');
});

test('a true line about yesterday\'s ballot, or against one, is the bot\'s to say', () => {
  const truth = { names: ['Cyan', 'Đức Huy'], self: 'Đức Huy', mine: 'Cyan', voted: [], claimed: [], now: [['Đức Huy', 'Cyan']] as Array<[string, string]> };
  const rules = { recent: [], self: 'Đức Huy', xung: 't', spoke: [], truth };
  for (const line of ['sao ông Cyan hôm qua vote t', 'Cyan vote t hôm qua đó, lạ ghê', 'đừng treo t, t dân thiệt', 'khỏi nghi t nha']) assert.notEqual(lineFault(line, rules), 'self', line);
  assert.equal(lineFault('bốn đứa vote t mà chưa đứa nào nêu lý do', rules), 'self');
});

test('both drafts dropped and the short word refused: the one asking is still answered later', async () => {
  const bad = { who: 'Vy', asker: 'Tèo', asked: 'Vy ơi nghi ai?', write: ['đm', 'đm'] };
  const said = await turn(bad);
  assert.ok(said.line, 'a short word is said');
  // the person has just typed those very words
  const refused = await turn({ ...bad, chat: [['Tèo', said.line], ['Tèo', bad.asked]] });
  assert.equal(refused.line, '');
  assert.equal(refused.late, 1);
});
