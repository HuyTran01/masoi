import type { RoleId } from '../types/game.ts';
// Five things three real matches showed wrong (cham-b3): what a line is taken to mean, what a bot may say of
// its own ballot, the pack after the match, off-topic talk, and ready-made lines at the reunion.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { newTable, stances, tableSync, type TableCtx } from '../game/botTable.ts';
import { falseAccount, type LineRules } from '../game/botVoice.ts';
import { buildAfterPrompt } from '../game/botDayPrompt.ts';
import { afterFault, strays, cannedAfter, matchBallots, matchHangs, pickReactors, runAfterTalk } from '../game/afterMatch.ts';
import { memoryLine, oldTalkOnly, pickOldFriends } from '../game/oldFriends.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { BotAiView } from '../game/botAi.ts';

const NAMES = ['Hải', 'Bảo Trâm', 'Tuấn Kiệt', 'Minh Khôi', 'Lan Anh', 'Đức Anh', 'Khánh Linh', 'Thảo Vy'];
const SEATS = NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
const read = (line: string) => {
  const s = stances(line, SEATS);
  return { against: s.against.map((x) => x.name), backed: s.backed.map((x) => x.name) };
};

/** This one test runs on the old scripted table (MASOI_BRAIN=old), whatever the file's other tests run on. */
function scripted(t: TestContext): void {
  const was = process.env.MASOI_BRAIN;
  process.env.MASOI_BRAIN = 'old';
  t.after(() => (was === undefined ? delete process.env.MASOI_BRAIN : (process.env.MASOI_BRAIN = was)));
}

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

test('after the match a line that the cards say is not so is caught', (t) => {
  scripted(t);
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

test('a false after-match line is written again once; still false, the ready line for its hook goes out', async (t) => {
  scripted(t); // the ready-made line belongs to the table without the brain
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
  const { asked, posted } = await run(['tui bị treo oan nghen', 'tui là dân mà']);
  assert.deepEqual([asked, posted.length], [2, 1]);
  assert.equal(afterFault(posted[0], after(4, 'villagers') as unknown as BotAiView), false);
});

test('a Cursed turned in the night is not told it knew its pack from the start', () => {
  const roles = ['werewolf', 'villager', 'werewolf'] as const;
  const players = roles.map((roleId, i) => ({ id: `p${i}`, roleId, isBot: true }));
  const story = { v: 1 as const, ch: [{ k: 'night' as const, r: 2, roles: [], ev: [{ t: 'bite' as const, to: 2, out: 'turn' as const }] }] };
  const picks = pickReactors({ players, story, winner: 'werewolves', trusts: {} }, () => 0.9);
  const hooks = [...picks, ...pickReactors({ players, story, winner: 'werewolves', trusts: {} }, () => 0.1)];
  assert.equal(hooks.find((p) => p.botId === 'p2'), undefined, 'nothing true to crow about: it keeps quiet');
  const view = (hook: object) => ({ kind: 'chat', lang: 'vi', round: 3, self: { id: 'p2', name: NAMES[2], roleId: 'werewolf' }, players: SEATS.slice(0, 3).map((s) => ({ id: s.id, name: s.name, alive: true })), chat: [], after: { hook, winner: 'werewolves', roles: Object.fromEntries(roles.map((r, i) => [`p${i}`, r])) } }) as unknown as BotAiView;
  const turned = buildAfterPrompt(view({ t: 'wolf_won', since: 2 })).user;
  assert.match(turned, /giữa ván mới hóa Sói/);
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

test('after the match: a winning Wolf gets one true thing, trust is dropped against its own deeds, the board is law', (t) => {
  scripted(t);
  const players = ['werewolf', 'villager', 'seer', 'villager'].map((roleId, i) => ({ id: `p${i}`, roleId: roleId as RoleId, isBot: true }));
  const story = { v: 1 as const, ch: [{ k: 'day' as const, r: 1, roles: [], ev: [{ t: 'lynch' as const, to: 2, votes: 2 }], votes: [[0, 2], [1, 2], [2, 0]] as Array<[number, number]> }] };
  const hook = (id: string, winner: string, trusts = {}, accused = {}) => pickReactors({ players, story, winner, trusts, accused }, () => 0.5).find((p) => p.botId === id)?.hook;
  assert.deepEqual(hook('p0', 'werewolves'), { t: 'wolf_won', feat: { k: 'hung', day: 1, who: 'p2' } });
  assert.equal(hook('p3', 'werewolves', { p3: ['p0'] })?.t, 'trusted_wolf');
  assert.notEqual(hook('p3', 'werewolves', { p3: ['p0'] }, { p3: ['p0'] })?.t, 'trusted_wolf');
  assert.notEqual(hook('p2', 'werewolves', { p2: ['p0'] })?.t, 'trusted_wolf', 'it voted that one');
  const view = (self: number, h: object, winner = 'werewolves') =>
    ({ kind: 'chat', lang: 'vi', round: 2, chat: [], self: { id: `p${self}`, name: NAMES[self], roleId: players[self].roleId }, players: players.map((p, i) => ({ id: p.id, name: NAMES[i], alive: i !== 2 })),
      after: { hook: h, winner, roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])), ballots: matchBallots(story, players), hangs: matchHangs(story, players) } }) as unknown as BotAiView;
  const wolfView = view(0, hook('p0', 'werewolves')!);
  for (const lie of [`ủa tụi em bị lừa hết v ạ`, `mấy ông bà tin ${NAMES[2]} quá trời luôn`, `${NAMES[1]} bị treo oan mà`, `${NAMES[3]} vote t kìa`, `t vote ${NAMES[3]} mà`, `mình vote oan ${NAMES[0]} rồi`])
    assert.equal(afterFault(lie, lie.includes('oan ' + NAMES[0]) ? view(1, { t: 'caught_wolf', who: 'p0', day: 1 }) : wolfView), true, lie);
  for (const fine of [`làng treo ${NAMES[2]} mà t góp phiếu luôn`, `${NAMES[2]} vote t mà vẫn thua`, `t vote ${NAMES[2]} đó, cả làng theo`, `tụi nó bị t lừa hết`, `tưởng tụi em bị lừa chứ`])
    assert.equal(afterFault(fine, wolfView), false, fine);
  for (const [self, winner] of [[0, 'werewolves'], [0, 'villagers'], [1, 'werewolves'], [2, 'villagers'], [3, 'werewolves']] as const)
    for (const h of [{ t: 'wolf_won', feat: { k: 'hung', day: 1, who: 'p2' } }, { t: 'wolf_caught', day: 1, by: ['p2'] }, { t: 'hanged_wrong', day: 1, by: ['p0', 'p1'] }, { t: 'dogged', who: 'p2', day: 1 }, { t: 'caught_wolf', who: 'p0', day: 1 }]) {
      const own = (h.t === 'wolf_won' && self === 0 && winner === 'werewolves') || (h.t === 'wolf_caught' && self === 0 && winner === 'villagers') || (h.t === 'hanged_wrong' && self === 2) || (h.t === 'dogged' && self === 0) || (h.t === 'caught_wolf' && self === 2);
      if (!own) continue;
      const v = view(self, h, winner);
      const line = cannedAfter(v);
      assert.equal(afterFault(line.vi, v) || afterFault(line.en, v), false, `${h.t} ${line.vi}`);
    }
  const user = buildAfterPrompt(wolfView).user;
  assert.match(user, /Phe của bạn: Sói, vừa THẮNG/);
  assert.match(user, /làng treo «Kiệt» \(bài thật: Tiên Tri\)/);
});

test('after the match: blank ballots, who hanged whom and the Tanner are held to the record', (t) => {
  scripted(t);
  const view = (roleId: RoleId, winner: string) =>
    ({ kind: 'chat', lang: 'vi', round: 2, chat: [], self: { id: 'p0', name: NAMES[0], roleId }, players: NAMES.slice(0, 3).map((name, i) => ({ id: `p${i}`, name, alive: true })),
      after: { hook: { t: 'found_out', who: 'p1' }, winner, roles: { p0: roleId, p1: 'werewolf', p2: 'villager' }, ballots: [[1, 'p0', 'p2'], [2, 'p0', 'p1']], hangs: [[1, ''], [2, 'p1']] } }) as unknown as BotAiView;
  assert.equal(afterFault('hên mà t bỏ trắng ngày đó', view('villager', 'villagers')), true);
  assert.equal(afterFault(`${NAMES[1]} treo ${NAMES[2]} mà`, view('villager', 'villagers')), true);
  assert.equal(afterFault('bị treo oan rồi nè', view('tanner', 'tanner')), true);
  assert.equal(afterFault(`t vote ${NAMES[2]} mà`, view('villager', 'villagers')), false);
  assert.equal(afterFault(`t vote ${NAMES[2]} ngày 1 mà`, view('villager', 'villagers')), true, 'no day numbers');
});

test('after the match: the Tanner that won always speaks, and counts and "vote t" are held to the ballots', async (t) => {
  scripted(t); // the ready-made line belongs to the table without the brain
  const players = ['tanner', 'villager', 'villager'].map((roleId, i) => ({ id: `p${i}`, roleId: roleId as RoleId, isBot: true }));
  const story = { v: 1 as const, ch: [{ k: 'day' as const, r: 1, roles: [], ev: [{ t: 'lynch' as const, to: 0, votes: 2 }], votes: [[1, 0], [2, 0]] as Array<[number, number]> }] };
  const picks = pickReactors({ players, story, winner: 'tanner', trusts: {} }, () => 0.5);
  assert.deepEqual(picks[0], { botId: 'p0', hook: { t: 'tanner_won', day: 1, by: ['p1', 'p2'] } });
  const view = (self: number) =>
    ({ kind: 'chat', lang: 'vi', round: 2, chat: [], self: { id: `p${self}`, name: NAMES[self], roleId: players[self].roleId }, players: players.map((p, i) => ({ id: p.id, name: NAMES[i], alive: i > 0 })),
      after: { hook: picks[0].hook, winner: 'tanner', roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])), ballots: matchBallots(story, players), hangs: matchHangs(story, players) } }) as unknown as BotAiView;
  const posted: string[] = [];
  await runAfterTalk({ view: () => view(0), name: () => NAMES[0], ask: async () => null, typing: () => {}, post: (_i, l) => void posted.push(l.vi), sleep: async () => {}, now: () => 0, rng: () => 0 }, [picks[0]]);
  assert.equal(posted.length, 1);
  assert.equal(afterFault(posted[0], view(0)), false, posted[0]);
  const user = buildAfterPrompt(view(0)).user;
  assert.match(user, /Bạn là Kẻ Chán Đời, muốn bị treo/);
  assert.doesNotMatch(user, /phải hiểu|Cảm xúc/);
  assert.doesNotMatch(user, /Vài câu đúng giọng|Phiếu dính tới bạn|Làng đã treo/);
  assert.equal(afterFault('vote t làm chi', view(1)), true);
  assert.equal(afterFault('vote t làm chi', view(0)), false);
  assert.equal(afterFault(`${NAMES[1]} vote t 3 ngày liền`, view(0)), true);
  assert.equal(afterFault(`${NAMES[1]} vote t một lần là đủ`, view(0)), false);
});

test('after the match: the bot is told no feeling and no day, and a Wolf never sounds wronged', (t) => {
  scripted(t);
  const view = (self: number, roleId: RoleId, hook: object, winner: string) =>
    ({ kind: 'chat', lang: 'vi', round: 3, chat: [], self: { id: `p${self}`, name: NAMES[self], roleId }, players: NAMES.slice(0, 3).map((name, i) => ({ id: `p${i}`, name, alive: true })),
      after: { hook, winner, roles: { p0: 'werewolf', p1: 'villager', p2: 'villager' }, ballots: [[1, 'p1', 'p0'], [1, 'p0', 'p2']], hangs: [[1, 'p0']] } }) as unknown as BotAiView;
  const caught = view(0, 'werewolf', { t: 'wolf_caught', day: 1, by: ['p1'] }, 'villagers');
  for (const line of ['sao lại vote t', 'oan quá trời', `vote ${NAMES[2]} là đúng mà`]) assert.equal(afterFault(line, caught), true, line);
  assert.equal(afterFault(`thua, ${NAMES[1]} tinh thiệt`, caught), false);
  assert.equal(afterFault(`${NAMES[0]} bênh t mà`, view(1, 'villager', { t: 'trusted_wolf', who: 'p0' }, 'werewolves')), true);
  for (const h of [{ t: 'wolf_caught', day: 1, by: ['p1'] }, { t: 'wolf_won', since: 2, feat: { k: 'hung', day: 1, who: 'p2' } }]) {
    const user = buildAfterPrompt(view(0, 'werewolf', h, h.t === 'wolf_won' ? 'werewolves' : 'villagers')).user;
    assert.doesNotMatch(user, /Cảm xúc|phải hiểu|Chỉ nói chuyện đó|đáng khoe/);
    assert.ok(user.indexOf('Cách người ta chat') > 0 && user.indexOf('Cách người ta chat') < user.indexOf('[AFTER]'), user);
    assert.doesNotMatch(user, /(?:ngày|đêm) \d/);
  }
});

test('after the match: a name outside the speaker\'s own story is written again', () => {
  const view = { self: { id: 'p0', name: NAMES[0] }, players: NAMES.map((name, i) => ({ id: `p${i}`, name })), after: { hook: { t: 'caught_wolf', who: 'p2', day: 1 }, winner: 'villagers', roles: {} } } as unknown as BotAiView;
  assert.equal(strays('đã bảo Kiệt là Sói mà', view), false);
  assert.equal(strays(`đã bảo mà, ${NAMES[1]} cứ cãi`, view), true);
});

test('after the match: no swearing, and the hanged Seer was no fake', async (t) => {
  scripted(t); // the ready-made line belongs to the table without the brain
  const view = { kind: 'chat', lang: 'vi', round: 2, chat: [], self: { id: 'p0', name: NAMES[0], roleId: 'werewolf' }, players: NAMES.slice(0, 3).map((name, i) => ({ id: `p${i}`, name })),
    after: { hook: { t: 'wolf_won', feat: { k: 'hung', day: 1, who: 'p2' } }, winner: 'werewolves', roles: { p0: 'werewolf', p1: 'villager', p2: 'seer' } } } as unknown as BotAiView;
  assert.equal(afterFault('ai biểu làm tiên tri giả', view), true);
  const posted: string[] = [];
  await runAfterTalk({ view: () => view, name: () => NAMES[0], ask: async () => ({ kind: 'chat', vi: 'đéo ngờ luôn' }), typing: () => {}, post: (_i, l) => void posted.push(l.vi), sleep: async () => {}, now: () => 0, rng: () => 0 }, [{ botId: 'p0' }]);
  assert.equal(posted.length, 1);
  assert.doesNotMatch(posted[0], /đéo/);
});

test('after the match, second reading: a Wolf is not sorry for an act, "hoài" is a count, true lines stand, and each keeps its own word for itself', async (t) => {
  scripted(t); // the ready-made line belongs to the table without the brain
  const names = ['Bảo Trâm', 'Tuấn Kiệt', 'Ngọc Hân', 'Quốc Huy', 'Minh Khôi'];
  const roles: RoleId[] = ['werewolf', 'villager', 'villager', 'villager', 'werewolf'];
  const ballots: Array<[number, string, string]> = [[1, 'p0', 'p2'], [1, 'p1', 'p0'], [1, 'p2', 'p3'], [1, 'p4', 'p2'], [2, 'p1', 'p4']];
  const view = (self: number, hook: object, winner: string) =>
    ({ kind: 'chat', lang: 'vi', round: 3, chat: [], self: { id: `p${self}`, name: names[self], roleId: roles[self] }, players: names.map((name, i) => ({ id: `p${i}`, name, alive: true })),
      after: { hook, winner, roles: Object.fromEntries(roles.map((r, i) => [`p${i}`, r])), ballots, hangs: [[1, 'p2'], [2, 'p4']] } }) as unknown as BotAiView;
  const story = { v: 1 as const, ch: [{ k: 'day' as const, r: 1, roles: [], ev: [], votes: [[0, 1]] as Array<[number, number]> }] };
  const picks = pickReactors({ players: [{ id: 'p0', roleId: 'werewolf', isBot: true }, { id: 'p1', roleId: 'villager', isBot: false }], story, winner: 'villagers', trusts: {} }, () => 0.5);
  assert.deepEqual(picks.map((p) => p.hook.t), ['wolf_caught'], 'a Wolf that went at a villager was acting');
  const caught = view(0, { t: 'wolf_caught', day: 1, by: ['p1'] }, 'villagers');
  assert.equal(afterFault('Kiệt vote t hoài, cay ghê', caught), true, 'once is not "hoài"');
  const fine = [
    [view(1, { t: 'caught_wolf', who: 'p4', day: 2 }, 'villagers'), 'ơ, vote Khôi đúng luôn nha, đã bảo mà Huy ơi'],
    [view(0, { t: 'wolf_won', feat: { k: 'hung', day: 1, who: 'p2' } }, 'werewolves'), 'Hân bị treo oan mà còn đòi vote Huy, vui ghê nha'],
  ] as const;
  for (const [v, line] of fine) assert.equal(afterFault(line, v) || strays(line, v), false, line);
  assert.equal(afterFault('t bị treo oan quá', caught), true, 'a Wolf is still never wronged');
  // Bảo Trâm says "mình", in the model's line and in the ready one
  for (const vi of ['t chịu thua rồi', 'đéo chịu']) {
    const out: string[] = [];
    await runAfterTalk({ view: () => caught, name: () => names[0], ask: async () => ({ kind: 'chat', vi }), typing: () => {}, post: (_i, l) => void out.push(l.vi), sleep: async () => {}, now: () => 0, rng: () => 0 }, [{ botId: 'p0' }]);
    assert.match(out[0], /(?<!\p{L})mình(?!\p{L})/iu, out[0]);
    assert.doesNotMatch(out[0], /(?<!\p{L})t(?!\p{L})/iu);
  }
});

test('a Wolf made in mid-match brags of nothing it did as a villager', () => {
  const roles = ['werewolf', 'villager', 'werewolf', 'villager', 'villager'] as const;
  const players = roles.map((roleId, i) => ({ id: `p${i}`, roleId, isBot: true }));
  // p2 (bitten, or heir to the Wolf it copied) helped hang the villager p3 on day 1, while it was still village side
  const day1 = { k: 'day' as const, r: 1, roles: [], ev: [{ t: 'lynch' as const, to: 3 }], votes: [[2, 3], [0, 3], [1, 3]] as Array<[number, number]> };
  for (const change of [{ t: 'bite' as const, to: 2, out: 'turn' as const }, { t: 'heir' as const, by: 2, role: 'werewolf' as const, from: 0 }]) {
    const story = { v: 1 as const, ch: [day1, { k: 'night' as const, r: 2, roles: [], ev: [change] }] };
    for (const at of [0.1, 0.9]) assert.equal(pickReactors({ players, story: story as never, winner: 'werewolves', trusts: {} }, () => at).find((p) => p.botId === 'p2'), undefined, change.t);
    // (only two or three speak: the seats that do not matter here are people)
    const few = players.map((p) => ({ ...p, isBot: p.id === 'p2' }));
    assert.deepEqual(pickReactors({ players: few, story: story as never, winner: 'villagers', trusts: {} })[0]?.hook, { t: 'wolf_caught', day: 0, since: 2 }, change.t);
  }
  // taken over by day, the change counts from the next one
  const byDay = { v: 1 as const, ch: [{ ...day1, ev: [...day1.ev, { t: 'heir' as const, by: 2, role: 'werewolf' as const }] }] };
  assert.equal(pickReactors({ players, story: byDay as never, winner: 'werewolves', trusts: {} }, () => 0.1).find((p) => p.botId === 'p2'), undefined);
});

test('the Traitor is called no Wolf after the match, by itself or by anybody', () => {
  const roles = ['werewolf', 'villager', 'traitor', 'villager', 'villager'] as const;
  const players = roles.map((roleId, i) => ({ id: `p${i}`, roleId, isBot: i > 0 }));
  const story = { v: 1, ch: [{ k: 'day', r: 1, roles: [], ev: [{ t: 'lynch', to: 2 }], votes: [[1, 2], [3, 2], [4, 2]] }] } as never;
  for (const winner of ['werewolves', 'villagers']) {
    for (const at of [0.1, 0.9]) {
      const picks = pickReactors({ players, story, winner, trusts: { p3: ['p2'] } }, () => at);
      assert.equal(picks.find((p) => p.botId === 'p2'), undefined, 'it is silent: it has no Wolf story to tell');
      assert.ok(picks.every((p) => !['trusted_wolf', 'found_out', 'caught_wolf'].includes(p.hook.t) || ('who' in p.hook && p.hook.who === 'p0')), JSON.stringify(picks));
    }
  }
  const seats = SEATS.slice(0, 5).map((s) => ({ id: s.id, name: s.name, alive: true }));
  const view = { kind: 'chat', lang: 'vi', round: 2, self: { id: 'p1', name: seats[1].name, roleId: 'villager' }, players: seats, chat: [],
    after: { hook: { t: 'found_out', who: 'p0' }, winner: 'werewolves', roles: Object.fromEntries(seats.map((s, i) => [s.id, roles[i]])) } } as unknown as BotAiView;
  const who = seats[2].name;
  assert.equal(afterFault(`${who} đâu phải sói`, view), false);
  const wolfView = { ...view, self: { ...view.self, id: 'p0' }, after: { ...view.after!, hook: { t: 'wolf_won' as const } } };
  assert.doesNotMatch(buildAfterPrompt(wolfView).user, new RegExp(`Đồng bọn Sói của bạn: «${who}`));
  assert.match(buildAfterPrompt(wolfView).user, /Bạn là Sói duy nhất/);
});
