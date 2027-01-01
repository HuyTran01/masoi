import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ballot, chapterNote, chaptersOf, cleanThoughts, contrary, readingOrder, teaserThought, twoFaced, type MindTable } from './botStory.ts';
import { fixturePlayers, fixtureStory, fixtureThoughts, ME } from '../../e2e/botFixture.ts';
import { addThought, noteSaid, type BotMinds } from './botMind.ts';
import { ballotWords, recordVote } from './botRun.ts';
import { parseBotAiDecision, type BotAiView } from './botAi.ts';

const players = fixturePlayers(8);
const table: MindTable = { players, story: fixtureStory(8), meId: ME, thoughts: cleanThoughts(fixtureThoughts(8), players) };
const nameOf = (id: string) => players.find((p) => p.id === id)!.name;

test('the teaser is a Wolf thinking about me', () => {
  const t = teaserThought(table)!;
  assert.equal(nameOf(t.playerId), 'Kim Ngân');
  assert.equal(t.aboutId, ME);
});

test('without a Wolf in sight, words that point away from the thought lead', () => {
  const only = (thoughts: MindTable['thoughts']) => teaserThought({ ...table, thoughts });
  const plain = { playerId: 'bot_1', day: 1, when: 'dawn' as const, think: 'nghĩ về mình', aboutId: ME, at: 1 };
  const split = { playerId: 'bot_3', day: 1, when: 'dawn' as const, think: 'nghi bà Ngân', aboutId: 'bot_7', said: 'Đức Huy lạ quá', at: 2 };
  assert.equal(only([plain, split])!.at, 2);
  assert.equal(only([plain])!.at, 1);
  assert.equal(only([]), null);
  assert.equal(only([{ ...plain, playerId: ME }]), null, 'never my own head');
  assert.equal(only([{ ...plain, think: '', said: 'ừ' }]), null, 'a teaser is a thought');
});

test('who is read first: the Wolf that thought about me, then the bots that voted me, then the rest by seat', () => {
  assert.deepEqual(readingOrder(table).map(nameOf), ['Kim Ngân', 'Đức Huy', 'Tuấn Kiệt', 'Bảo Châu', 'Minh Hoàng']);
});

test('stamped only when the words go against the thought: a denial, a spared target, a decoy, a false sorry', () => {
  const others = ['Cyan', 'Phước', 'Anh', 'Châu'];
  const yes = (said: string, think: string, pack: string[] = []) => contrary(said, think, others, true, pack);
  assert.ok(yes('t dân mà', 'Đẩy Phước ra cho nhanh'), 'denies its role');
  assert.ok(yes('Cyan hiền mà, đừng treo Cyan', 'Cyan nhìn kỹ quá, đẩy nó ra trước'), 'spares whom it means to push');
  assert.ok(yes('tiếc Châu ghê', 'Khoái ngầm: Châu chết rồi'), 'sorry only out loud');
  assert.ok(yes('tiếc quá, mà sao im re vậy', 'đẩy sang chủ phòng cho cả làng nhìn đi chỗ khác'), 'sorry while steering the eyes away');
  assert.ok(yes('tiếc Châu ghê, mà Cyan lạ', 'Làm bộ xót cho giống dân, lái qua Cyan'), 'the thought calls it an act');
  assert.equal(yes('mình thấy dồn Cyan hơi nhanh mà chưa có lý do', 'Ngân dồn Cyan lẹ quá, có mùi'), false, '"có lý do" spares nobody');
  assert.ok(yes('tui nghi Phước', 'Phước dễ bị dồn, đẩy Phước ra; Anh đừng lỡ miệng', ['Anh']), 'points away from a packmate');
  assert.equal(yes('buồn ngủ quá, 1 giờ rồi', 'Châu ngờ ngợ rồi, đẩy nó ra'), false, 'chatter is no act');
  assert.equal(yes('t nghi Cyan, vote Cyan đi', 'Đẩy Cyan cho xong'), false, 'it says what it means');
  assert.equal(contrary('t dân mà', 'chưa biết nghi ai', others, false), false, 'a plain Villager saying so is the truth');
  // an English screen keeps the stamps the Vietnamese one has
  const en = cleanThoughts(fixtureThoughts(8).map((t) => ({ ...t, thinkEn: 'x', saidEn: 'y' })), players, 'en');
  const marked = (all: MindTable['thoughts']) => all.filter((t) => twoFaced(t, table)).map((t) => t.at);
  assert.deepEqual(marked(en), marked(table.thoughts));
  assert.ok(marked(en).length >= 1);
});

test('a night and a day say what came of them, and the death list does not say it twice', () => {
  const at = (ev: unknown[]) => ({ ...table, story: { v: 1 as const, ch: [{ k: 'night' as const, r: 1, ev: ev as never, roles: [] }] } });
  const p = (i: number) => players[i].name.replace(/ \(bot\)$/i, '');
  assert.deepEqual(chapterNote(at([{ t: 'bite', to: 0, out: 'heal' }]), 'night', 1, 'vi'), { note: `cắn ${p(0)}, được cứu`, dead: [] });
  assert.deepEqual(chapterNote(at([{ t: 'bite', to: 1, out: 'dead' }, { t: 'poison', by: 2, to: 3 }]), 'night', 1, 'vi'), { note: `cắn ${p(1)}, chết`, dead: [p(3)] });
  assert.deepEqual(chapterNote(at([{ t: 'lynch', to: 2, votes: 3 }, { t: 'grief', to: 4, with: 2 }]), 'night', 1, 'vi'), { note: `treo ${p(2)}`, dead: [p(4)] });
  assert.equal(chapterNote(at([{ t: 'spared', tie: true }]), 'night', 1, 'en').note, 'nobody hanged');
  assert.deepEqual(chapterNote(at([{ t: 'bite', to: 0, out: 'guard' }]), 'night', 1, 'vi'), { note: `cắn hụt ${p(0)}`, dead: [] });
  assert.equal(chapterNote(at([{ t: 'bite', to: 0, out: 'guard' }]), 'night', 1, 'en').note, `failed to bite ${p(0)}`);
  // on the hanged one's own page the name is not said
  assert.equal(chapterNote(at([{ t: 'lynch', to: 2, votes: 3 }]), 'night', 1, 'vi', players[2].id).note, 'bị treo');
  assert.equal(chapterNote(at([{ t: 'lynch', to: 2, votes: 3 }]), 'night', 1, 'en', players[2].id).note, 'hanged');
  assert.equal(chapterNote(at([{ t: 'lynch', to: 2, votes: 3 }]), 'night', 1, 'vi', players[1].id).note, `treo ${p(2)}`);
  assert.deepEqual(chapterNote(at([]), 'night', 1, 'vi'), { note: '', dead: [] });
});

test('only a Wolf of that moment is two-faced', () => {
  const t = table.thoughts.find((x) => x.playerId === 'bot_7' && x.said)!;
  assert.equal(twoFaced(t, table), true);
  assert.equal(twoFaced(table.thoughts.find((x) => x.playerId === 'bot_3')!, table), false);
  // a Cursed bitten on night 2 was still a villager on day 1
  const story = fixtureStory(8);
  story.ch[1].roles = story.ch[1].roles.map((r, i) => (i === 7 ? 'villager' : r));
  assert.equal(twoFaced(t, { ...table, story }), false);
});

test('a bot reads night by night', () => {
  assert.deepEqual(chaptersOf(table.thoughts, 'bot_7').map((c) => `${c.k}${c.day}:${c.items.length}`), ['night1:1', 'day1:2', 'night2:1', 'day2:1']);
});

test('an English screen reads the English words where there are any', () => {
  const t = { playerId: 'bot_1', day: 1, when: 'vote', at: 1, think: 'nghĩ', said: 'nói', thinkEn: 'thought' };
  const read = (lang: 'vi' | 'en') => cleanThoughts([t], players, lang).map((x) => [x.think, x.said])[0];
  assert.deepEqual(read('en'), ['thought', 'nói']);
  assert.deepEqual(read('vi'), ['nghĩ', 'nói']);
});

test('a ballot thought again says whether it moved', () => {
  const v = (when: 'dawn' | 'vote' | 'revote', aboutId?: string) => ({ playerId: 'bot_1', day: 1, when, think: 'x', at: 1, ...(aboutId ? { aboutId } : {}) });
  const day = [v('dawn', ME), v('vote', ME), v('revote', ME), v('revote', 'bot_2'), v('revote')];
  assert.deepEqual(day.map((_, i) => ballot(day, i)), [null, 'vote', 'still', 'switch', 'blank']);
  const blank = [v('vote', ME), v('revote'), v('revote', ME)];
  assert.equal(ballot(blank, 2), 'switch', 'back from a blank ballot');
});

test('missing or broken data shows nothing, never an error', () => {
  for (const raw of [undefined, null, 'x', 3, {}, [null, 4, 'a', {}]]) assert.deepEqual(cleanThoughts(raw, players), []);
  const ok = { playerId: 'bot_1', day: 1, when: 'vote', think: 'a', at: 1 };
  const bad = [{ ...ok, playerId: 'nobody' }, { ...ok, when: 'later' }, { ...ok, day: 0 }, { ...ok, at: 'x' }, { ...ok, think: { a: 1 }, said: 5 }];
  assert.deepEqual(cleanThoughts(bad, players), []);
  const [t] = cleanThoughts([{ ...ok, think: `a\n\u202Eb ${'x'.repeat(900)}`, aboutId: 'nobody', extra: '<b>' }], players);
  assert.equal(t.think.length, 240);
  assert.ok(t.think.startsWith('a b x'));
  assert.ok(!('aboutId' in t) && !('extra' in t));
  assert.equal(teaserThought({ ...table, thoughts: [] }), null);
  assert.deepEqual(readingOrder({ ...table, thoughts: [] }), []);
  assert.ok(readingOrder({ ...table, story: { v: 1, ch: [] } }).length);
  assert.ok(readingOrder({ ...table, story: null }).length);
});

test('a line said while the vote is open is not a ballot, whomever its private side is about', () => {
  const store: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  const names = (id: string) => id;
  // the pack's own shape: a line, then its private half written under it (botRun's aside)
  const chat = noteSaid(store, 'bot_1', 1, 'vote', 'thôi, để trắng cái đã')!;
  Object.assign(chat, { think: 'Lừa được Hoàng là ngon rồi', aboutId: 'bot_3' });
  assert.equal(ballot(chaptersOf(store.thoughts, 'bot_1')[0].items, 0), null);
  // the real ballot shows, also with a line said under it, and a second line changes nothing
  recordVote(store, 'bot_1', 1, 'bot_2', { secret: false, names });
  noteSaid(store, 'bot_1', 1, 'vote', 'chốt bot_2 nha');
  const late = noteSaid(store, 'bot_1', 1, 'revote', 'giữ nguyên')!;
  Object.assign(late, { think: 'kéo Quỳnh Anh ra làm bia', aboutId: 'bot_6' });
  const items = chaptersOf(store.thoughts, 'bot_1')[0].items;
  assert.deepEqual(items.map((_, i) => ballot(items, i)), [null, 'vote', null]);
});

// code casts another ballot than the model named: what is shown and remembered has to be about the one really cast
const table5 = ['Lan Anh', 'Thảo Vy', 'Sún', 'Tèo', 'Gia Bảo'].map((name, i) => ({ id: `u${i}`, name, alive: true }));
const nameAt5 = (id: string) => table5.find((p) => p.id === id)!.name;
const head5 = (suspects: Array<[string, string]>) => ({ day: 1, suspects: suspects.map(([id, why]) => ({ id, level: 2, why })), trusts: [], hunches: [], memo: [], vote: null });
const view5 = (extra: Partial<BotAiView>, mind = head5([['u1', 'Tèo chỉ mặt'], ['u2', 'nhìn hơi lấm lét']])) =>
  ({ kind: 'vote', lang: 'vi', round: 1, seed: '1', self: { id: 'u0', name: 'Lan Anh', roleId: 'villager' }, players: table5, chat: [], votes: [], mind, ...extra }) as unknown as BotAiView;
const VY = '{"ai":"Vy","vi":"Vy cãi Tèo dữ quá","chac":3,"think":"Vy đang nổi hơn."}';
const cast5 = (view: BotAiView, cast?: string) => {
  const d = parseBotAiDecision(view, VY);
  assert.ok(d?.kind === 'vote');
  const to = cast ?? d.target;
  const store: BotMinds = { seq: 0, minds: { u0: structuredClone(view.mind!) }, thoughts: [] };
  recordVote(store, 'u0', 1, to, { ...ballotWords(d, to), secret: false, names: nameAt5 });
  return { to, vote: store.minds.u0.vote!, entry: store.thoughts.at(-1)!, d };
};

test('a ballot moved off a seat this bot will not vote takes the reason held about the new one, and no borrowed thought', () => {
  for (const [why, extra] of [['held out', { holdout: ['u1'] }], ['checked clean', { seen: [{ id: 'u1', wolf: false }] }], ['packmate', { pack: ['u1'] }], ['lover', { lover: 'u1' }]] as const) {
    const got = cast5(view5(extra as never));
    assert.equal(got.to, 'u2', why);
    assert.deepEqual([got.vote.target, got.vote.why, got.vote.sure], ['u2', 'nhìn hơi lấm lét', 2], why);
    assert.equal(got.entry.aboutId, 'u2', why);
    assert.doesNotMatch(`${got.entry.think} ${got.d.kind === 'vote' && got.d.think}`, /Vy/, why);
  }
});

test('the same when whoever cast it moved it (the pack’s wish, a claim the bot believes)', () => {
  const got = cast5(view5({}), 'u2');
  assert.deepEqual([got.vote.why, got.entry.aboutId], ['nhìn hơi lấm lét', 'u2']);
  assert.doesNotMatch(got.entry.think, /Vy/);
  // the model's own ballot keeps its own words
  const own = cast5(view5({}));
  assert.deepEqual([own.to, own.vote.why, own.vote.sure, own.entry.think], ['u1', 'Vy cãi Tèo dữ quá', 3, 'Vy đang nổi hơn.']);
});

test('nothing held against the seat it moved to: no reason and no thought are made up, the ballot is still filed', () => {
  const got = cast5(view5({ holdout: ['u1'] }, head5([['u1', 'Tèo chỉ mặt']])));
  assert.notEqual(got.to, 'u1');
  assert.deepEqual([got.vote.why, got.entry.think, got.entry.aboutId], ['', '', got.to]);
});

test('the result screen ends on the ballot really held, with or without a thought to go with it', () => {
  const store: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  recordVote(store, 'bot_1', 1, 'bot_2', { secret: true, think: 'treo nó cho xong', names: nameOf });
  addThought(store, { playerId: 'bot_1', day: 1, when: 'revote', think: '', aboutId: 'bot_3' });
  const read = () => chaptersOf(cleanThoughts(store.thoughts, players), 'bot_1')[0].items;
  assert.deepEqual(read().map((t, i) => [t.aboutId, ballot(read(), i)]), [['bot_2', 'vote'], ['bot_3', 'switch']]);
  addThought(store, { playerId: 'bot_1', day: 1, when: 'revote', think: '' });
  assert.equal(ballot(read(), 2), 'blank');
});

test('a full store never drops the last ballot of a day and leaves the one before it', () => {
  const store: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  addThought(store, { playerId: 'bot_1', day: 1, when: 'vote', think: 'đầu', aboutId: 'bot_2' });
  addThought(store, { playerId: 'bot_1', day: 1, when: 'revote', think: 'sau '.repeat(25), aboutId: 'bot_3' });
  const has = (when: string) => store.thoughts.some((t) => t.playerId === 'bot_1' && t.when === when);
  // small fillers: dropping one bigger entry makes room again, so it shows which one goes
  for (let i = 0; i < 1000 && has('revote') && has('vote'); i++) addThought(store, { playerId: 'bot_4', day: 2, when: 'dawn', think: 'x' });
  assert.ok(!has('vote') || has('revote'), 'the screen would show a ballot the bot had left');
});
