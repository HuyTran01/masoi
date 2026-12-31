// A bot asks, is answered, and has something to say about the answer. The model that writes the reaction is the one
// that reads the answer: nothing in the code guesses what it meant.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, tableDue, tableSync, type TableCtx, type TableJob, type Why } from '../game/botTable.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { lineFault } from '../game/botVoice.ts';

const NAMES = ['Tùng', 'Thảo My', 'Đức Huy', 'Tuấn Kiệt', 'Hữu Phước', 'Thảo Vy', 'Lan Anh'];
const id = (name: string) => `p${NAMES.indexOf(name)}`;
const who = (j: TableJob) => NAMES[Number(j.botId.slice(1))];
type Answer = Extract<Why, { t: 'answer' }>;

/** A table where `people` are the humans; `say` posts a line and gives back what is queued after it. */
function rig(seed: number, { people = ['Tùng'], seer = '' } = {}) {
  let x = seed;
  let at = 1_000_000;
  let n = 0;
  const t = newTable();
  const minds = emptyMinds();
  const chat: TableCtx['chat'] = [];
  const seats = NAMES.map((name) => ({ id: id(name), name, alive: true, bot: !people.includes(name) }));
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: at + 90_000, seats, chat, dayStartedAt: 999_000, votes: [], minds, rng: () => ((x = (x * 48271) % 2147483647) / 2147483647), checks: (bot) => (bot === id(seer) ? [{ id: id('Lan Anh'), wolf: true }] : undefined) });
  tableSync(t, ctx());
  t.jobs = [];
  return {
    t,
    due: (after: number) => tableDue(t, at + after),
    say(name: string, text: string, { head = people.includes(name) ? 'h' : 'bot_chat', keep = false, after = 4000 } = {}) {
      at += after;
      if (!keep) t.jobs = [];
      chat.push({ id: `${head}_${n++}`, senderId: id(name), text, at });
      tableSync(t, ctx());
      const jobs = t.jobs.filter((j) => j.why?.t === 'answer');
      const back = jobs.find((j) => (j.why as Answer).follow);
      return { jobs, back, by: back && who(back), now: at };
    },
  };
}
type Said = ReturnType<ReturnType<typeof rig>['say']>;
const over = (play: (seed: number) => Said) => Array.from({ length: 200 }, (_, i) => play(i * 97 + 1)).filter((r) => r.back);

test('the one who asked comes back about six times in ten, once, and nobody else answers for it', () => {
  for (const [answerer, head] of [['Thảo Vy', 'bot_answer'], ['Tùng', 'h']] as const) {
    const got = over((seed) => {
      const r = rig(seed);
      r.say('Đức Huy', `${answerer.split(' ').pop()} sao hôm qua đổi phiếu, nói t nghe coi`);
      return r.say(answerer, 'tại hôm qua t thấy phiếu dồn lạ quá nên mới đổi', { head });
    });
    assert.ok(got.length > 90 && got.length < 150, `${answerer} ${got.length}/200`);
    for (const g of got) assert.deepEqual([g.by, g.jobs.length], ['Đức Huy', 1], answerer);
  }
  const r = rig(1);
  r.say('Đức Huy', 'Vy sao hôm qua đổi phiếu, nói t nghe coi');
  r.say('Thảo Vy', 'kệ t', { head: 'bot_answer' });
  assert.equal(r.say('Thảo Vy', 'nói rồi đó', { head: 'bot_answer' }).back, undefined, 'one reaction per question');
  r.say('Đức Huy', 'né hoài v Vy, nói thẳng coi', { head: 'bot_follow' });
  assert.equal(r.t.quiz?.[id('Thảo Vy')], undefined);
});

/** A seed where the asker does come back on Tùng. */
const hooked = () => {
  for (let seed = 1; ; seed += 97) {
    const r = rig(seed);
    r.say('Đức Huy', 'Tùng nghi ai vậy, nói coi');
    const first = r.say('Tùng', 'khoan');
    if (first.back) return { r, first };
  }
};

test("a person's answer is everything they type until the asker speaks, and it waits for them", () => {
  const { r, first } = hooked();
  assert.ok(first.back!.at - first.now >= 2500, 'it waits for them to finish');
  const second = r.say('Tùng', 't nghi Kiệt', { keep: true, after: 1500 });
  assert.equal((second.back!.why as Answer).text, 'khoan / t nghi Kiệt');
  assert.ok(second.back!.at - second.now >= 2500, 'and waits again');
  assert.equal(second.jobs.length, 1, 'no second answer beside it');
  // a line of theirs that asks somebody else gets that one, and the follow-up stays
  const third = r.say('Tùng', 'Vy nói gì đi', { keep: true, after: 1000 });
  assert.deepEqual(third.jobs.map(who).sort(), ['Thảo Vy', 'Đức Huy'].sort());
  assert.match((third.back!.why as Answer).text, /t nghi Kiệt/);
});

test('a name said in passing, or somebody asking a third one, is not the answer to anything', () => {
  const r = rig(1);
  r.say('Đức Huy', 'Tiên Tri mỗi đêm chỉ 1 người để soi xem họ là Dân Làng hay Ma Sói đó Tùng.', { head: 'bot_reply' });
  assert.equal(r.t.quiz?.[id('Tùng')], undefined);
  r.say('Đức Huy', 'Vy sao im vậy');
  assert.equal(r.say('Thảo Vy', 'Kiệt nghi ai vậy').back, undefined);
  assert.ok(r.t.quiz?.[id('Thảo Vy')], 'still unanswered');
  // nor is asking the asker something (thuong-8, day 1: "vay khoi thay ai roi ke t nghe" was judged as her answer)
  assert.equal(r.say('Thảo Vy', 'vay huy thay ai roi ke t nghe').back, undefined);
  assert.ok(r.t.quiz?.[id('Thảo Vy')]);
});

test('a person asked twice today is not asked for more, and silence is not held against them', () => {
  const last = new Set<boolean>();
  for (let seed = 1; seed < 2000; seed += 97) {
    const r = rig(seed);
    r.say('Đức Huy', 'Tùng nghi ai vậy, nói coi');
    const one = r.say('Tùng', 'hỏng biết');
    if (one.back) last.add((one.back.why as Answer).follow!.last ?? false);
    r.say('Thảo Vy', 'Tùng vote ai đó, nói coi');
    const two = r.say('Tùng', 'chưa biết');
    if (two.back) assert.equal((two.back.why as Answer).follow!.last, true);
  }
  assert.deepEqual([...last], [false]);
  const quiet = rig(5);
  quiet.say('Đức Huy', 'Tùng nghi ai vậy, nói coi');
  assert.equal(quiet.say('Thảo My', 'trời nóng ghê').back, undefined);
});

test('who comes back does not move with who holds the role', () => {
  for (let seed = 1; seed < 60; seed++) {
    const [a, b, c] = ['', 'Đức Huy', 'Thảo Vy'].map((seer) => {
      const r = rig(seed * 89, { seer });
      r.say('Đức Huy', 'Vy sao hôm qua đổi phiếu, nói t nghe coi');
      const got = r.say('Thảo Vy', 'kệ t đi', { head: 'bot_answer' });
      return [got.by, got.jobs.length, (got.back?.why as Answer | undefined)?.follow];
    });
    assert.deepEqual([b, c], [a, a], `seed ${seed}`);
  }
});

/** One follow-up through the job code: the line posted, what the model was asked, and what the asker now doubts. */
async function comeBack(reply: { say: string; doc?: string } | null, { level = 0 as number, times = 1, about = 'Thảo Vy' } = {}) {
  const posted: Array<[string, string]> = [];
  const asked: BotAiView[] = [];
  const minds = emptyMinds();
  const table = newTable();
  if (level) mindOf(minds, 'p2').suspects.push({ id: id(about), level, why: 'im quá' });
  const view: BotAiView = { kind: 'chat', lang: 'vi', round: 2, self: { id: 'p2', name: 'Đức Huy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] };
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds, table,
    seats: NAMES.map((name) => ({ id: id(name), name, alive: true, bot: name !== 'Tùng' })), votes: [], chat: [],
    view: () => structuredClone(view),
    checks: () => undefined, lean: () => undefined, post: (_id, l, msgId) => posted.push([l.vi, msgId]), vote: () => true,
  };
  let n = 0;
  const room: BotRoom = {
    live: (fn) => fn(live), keep: (fn) => fn(live.minds),
    // the real parser, so a reply it throws away changes nothing
    ask: async (v) => (asked.push(v), reply ? parseBotAiDecision(v, JSON.stringify({ ...reply, say: `${reply.say} ${['nha', 'đó', 'á'][n++ % 3]}` })) : null),
    typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => 100_000, rng: () => 0.4, late: () => {},
  };
  const job: TableJob = { at: 0, botId: 'p2', kind: 'talk', why: { t: 'answer', from: about, text: 'kệ t', toMe: true, follow: { q: 'sao đổi phiếu v Vy', about: id(about) }, ...(about === 'Tùng' ? { human: true } : {}) } };
  for (let i = 0; i < times; i++) await runTableJob(room, job);
  return { posted, asked, mind: mindOf(minds, 'p2'), level: mindOf(minds, 'p2').suspects.find((x) => x.id === id(about))?.level, quizzed: table.quizzed?.[id(about)]?.n ?? 0 };
}

test('the model is shown all three ways in both languages and says which it took', async () => {
  const got = await comeBack({ say: 'né hoài vậy, nói thẳng coi', doc: 'ne' });
  const prompt = (lang: 'vi' | 'en') => buildBotAiPrompt(sanitizeBotAiView({ ...got.asked[0], lang }) ?? got.asked[0]).user;
  for (const lang of ['vi', 'en'] as const) {
    for (const word of ['sao đổi phiếu v Vy', 'kệ t', '"xuoi"', '"ne"', '"vo_ly"', '"doc":"xuoi|ne|vo_ly"']) assert.ok(prompt(lang).includes(word), `${lang} ${word}`);
  }
  assert.match(got.posted[0][1], /^bot_follow_/);
});

test('fair enough eases the doubt, nonsense feeds it, a dodge or no model moves nothing: once a day per seat', async () => {
  assert.equal((await comeBack({ say: 'ừ nghe được', doc: 'xuoi' }, { level: 2 })).level, 1);
  assert.equal((await comeBack({ say: 'né rồi kìa', doc: 'ne' }, { level: 2 })).level, 2);
  assert.equal((await comeBack({ say: 'ủa đâu có vậy', doc: 'vo_ly' }, { level: 2 })).level, 3);
  assert.equal((await comeBack({ say: 'ủa đâu có vậy', doc: 'vo_ly' }, { level: 2, times: 3 })).level, 3, 'once');
  assert.equal((await comeBack({ say: 'ừ nghe được', doc: 'xuoi' }, { level: 5 })).level, 5, 'its own check is beyond talk');
  assert.equal((await comeBack({ say: 'ủa đâu có vậy', doc: 'vo_ly' })).level, 2);
  for (const reply of [null, { say: 'ừ để coi' }, { say: 'kỳ ghê', doc: 'maybe' }]) {
    const got = await comeBack(reply, { level: 2 });
    assert.equal(got.level, 2);
    assert.equal(got.mind.judged, undefined);
  }
  // a person pushed on is one more of the day's questions to them; let go, it is not
  assert.equal((await comeBack({ say: 'né rồi kìa', doc: 'ne' }, { about: 'Tùng' })).quizzed, 1);
  assert.equal((await comeBack({ say: 'ừ nghe được', doc: 'xuoi' }, { about: 'Tùng' })).quizzed, 0);
});

test('the two-a-day limit holds a question a bot opens, not an answer or a letting go that says the name', () => {
  const rules = { recent: [], self: 'Đức Huy', spoke: [], noPush: ['Tùng'] };
  assert.equal(lineFault('Tùng nghi ai vậy', rules), 'demand');
  assert.equal(lineFault('thôi nha Tùng, tui xuôi, để trắng hết', rules), null);
  assert.equal(lineFault('tại hôm qua Tùng đổi phiếu đó', rules), null);
});
