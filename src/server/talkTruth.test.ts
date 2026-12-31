// Five things three real matches showed wrong (cham-b3): what a line is taken to mean, what a bot may say of
// its own ballot, the pack after the match, off-topic talk, and ready-made lines at the reunion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, stances, tableSync, type TableCtx } from '../game/botTable.ts';
import { falseAccount, type LineRules } from '../game/botVoice.ts';
import { buildAfterPrompt } from '../game/botDayPrompt.ts';
import { afterFault, pickReactors, runAfterTalk } from '../game/afterMatch.ts';
import { memoryLine, oldTalkOnly, pickOldFriends } from '../game/oldFriends.ts';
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

test('charges the first reading missed (bot-doc), and a wolf believed is no defence', () => {
  for (const [line, against] of [
    ['t vote Minh Khôi', 'Minh Khôi'], ['ai chưa vote thì dồn vô Trâm đi, để hòa là nhây lắm', 'Bảo Trâm'], ['t không tin Kiệt', 'Tuấn Kiệt'], ['đổi phiếu qua Trâm luôn đi', 'Bảo Trâm'],
    ['t tin Vy là sói', 'Thảo Vy'], ['t đúng khi vote Kiệt', 'Tuấn Kiệt'], ['Kiệt gian, sao không ai treo', 'Tuấn Kiệt'],
  ] as const)
    assert.deepEqual(read(line), { against: [against], backed: [] }, line);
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
  // short words that are about the game all the same
  for (const line of ['tha t đi', 'đúng rồi', 'đồng ý', 'theo luôn', 'nói lẹ đi', 'sắp hết giờ rồi', 'im hết vậy', 'agree', 'so quiet here'])
    assert.ok(talk(['trời mưa rồi', line])[1].answered >= 2, line);
  // talk about the game is not off the subject
  const [, game] = talk(['trời mưa rồi', 'mọi người nghĩ sói là ai?']);
  assert.ok(game.answered >= 2, JSON.stringify(game));
});

const CARDS = ['werewolf', 'villager', 'villager', 'villager', 'werewolf', 'villager', 'seer', 'villager'] as const;
const after = (self: number, winner: 'werewolves' | 'villagers') => ({
  self: { id: `p${self}`, name: NAMES[self], roleId: CARDS[self] },
  players: SEATS.map((s) => ({ id: s.id, name: s.name, alive: true })),
  after: { hook: { t: 'found_out' as const, who: 'p0' }, winner, roles: Object.fromEntries(CARDS.map((r, i) => [`p${i}`, r])) },
});

test('after the match a line that the cards say is not so is caught', () => {
  // Lan Anh (p4) is a Wolf of a pack that lost; Bảo Trâm (p1) is a villager
  const lost = after(4, 'villagers');
  for (const line of [
    'tui bị treo oan nghen', 'ráng chịu đi nha mấy ông', 'ừ thì Trâm là Sói, tự nhận vậy luôn', "Trâm's the wolf and I'm the wolf too", 'tui là dân mà', 'Hải là dân đó', 'tui thắng rồi nha', 'Lan Anh đâu phải Sói',
  ])
    assert.equal(afterFault(line, lost), true, line);
  for (const line of ['thua rồi, tui là Sói đó', 'Hải là Sói chung bầy với tui', 'tưởng Trâm là Sói ai ngờ không', 'Trâm không phải Sói', 'suýt nữa tui thắng rồi', 'Trâm soi ghê thiệt', 'Trâm là Tiên Tri hả'])
    assert.equal(afterFault(line, lost), false, line);
  // the same words from the side that won
  assert.equal(afterFault('ráng chịu đi nha mấy ông', after(4, 'werewolves')), false);
  assert.equal(afterFault('bị treo oan ghê', after(1, 'villagers')), false);
  // the loser saying who won is "well played"; claiming the win is still crowing
  assert.equal(afterFault('làng thắng rồi nè', after(4, 'villagers')), false);
  assert.equal(afterFault('sói thắng dễ ợt', after(1, 'werewolves')), false);
  assert.equal(afterFault('tụi mình thắng rồi', after(1, 'werewolves')), true);
  assert.equal(afterFault('tụi mình thắng rồi nè', after(4, 'villagers')), true);
});

test('a false after-match line is written again once; still false, nothing is said', async () => {
  const run = async (answers: string[]) => {
    const view = { kind: 'chat', lang: 'vi', round: 2, chat: [], ...after(4, 'villagers') } as unknown as BotAiView;
    const asked: Array<string | undefined> = [];
    const posted: string[] = [];
    let now = 0;
    await runAfterTalk(
      { view: () => view, name: () => 'Lan Anh', ask: async (v) => (asked.push(v.redo), { kind: 'chat', vi: answers[asked.length - 1] }), typing: () => {}, post: (_id, line) => void posted.push(line.vi), sleep: async (ms) => void (now += ms), now: () => now, rng: () => 0 },
      [{ botId: 'p4' }]
    );
    return { asked: asked.length, posted };
  };
  const fixed = await run(['tui bị treo oan nghen', 'thua thiệt, hay đó']);
  assert.equal(fixed.asked, 2);
  assert.equal(fixed.posted.length, 1);
  assert.deepEqual(await run(['tui bị treo oan nghen', 'tui là dân mà']), { asked: 2, posted: [] });
});

test('a Cursed turned in the night is not told it knew its pack from the start', () => {
  const roles = ['werewolf', 'villager', 'werewolf'] as const;
  const players = roles.map((roleId, i) => ({ id: `p${i}`, roleId, isBot: true }));
  const story = { v: 1 as const, ch: [{ k: 'night' as const, r: 2, roles: [], ev: [{ t: 'bite' as const, to: 2, out: 'turn' as const }] }] };
  const picks = pickReactors({ players, story, winner: 'werewolves', trusts: {} }, () => 0.9);
  const hooks = [...picks, ...pickReactors({ players, story, winner: 'werewolves', trusts: {} }, () => 0.1)];
  assert.deepEqual(hooks.find((p) => p.botId === 'p2')?.hook, { t: 'wolf_won', since: 2 });
  const view = (hook: object) => ({ kind: 'chat', lang: 'vi', round: 3, self: { id: 'p2', name: NAMES[2], roleId: 'werewolf' }, players: SEATS.slice(0, 3).map((s) => ({ id: s.id, name: s.name, alive: true })), chat: [], after: { hook, winner: 'werewolves', roles: Object.fromEntries(roles.map((r, i) => [`p${i}`, r])) } }) as unknown as BotAiView;
  const turned = buildAfterPrompt(view({ t: 'wolf_won', since: 2 })).user;
  assert.match(turned, /tới đêm 2 bị cắn mới hóa Sói/);
  assert.doesNotMatch(turned, /biết từ đầu/);
  assert.match(buildAfterPrompt(view({ t: 'wolf_won' })).user, /biết từ đầu/);
});

test('a match that ended minutes ago is "ván nãy", and that too is old talk', () => {
  const at = 1_800_000_000_000;
  const store = [{ id: 'm', day: '2026-12-31', role: 'villager' as const, won: true, at, bots: [{ name: 'Bảo Trâm', role: 'villager' as const, code: 'won_together' as const }] }];
  const soon = pickOldFriends(store, ['Bảo Trâm'], () => 0, at + 60_000)[0];
  const later = pickOldFriends(store, ['Bảo Trâm'], () => 0, at + 7_200_000)[0];
  assert.equal(soon.recent, true);
  assert.equal(later.recent, undefined);
  for (const r of [0, 0.99]) {
    const line = memoryLine(soon, 'tui', 'Hải', () => r).vi;
    assert.match(line, /ván nãy/);
    assert.ok(oldTalkOnly(line, true), line);
  }
  for (const line of ['ván nãy Hải vote treo tui đó', 'ván vừa rồi Hải làm Sói lừa cả làng']) assert.ok(oldTalkOnly(line, true), line);
  assert.equal(oldTalkOnly('ván nãy giờ Hải gian quá', true), false);
});
