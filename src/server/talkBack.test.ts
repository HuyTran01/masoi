// A bot asks, is answered, and has something to say about the answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, readAnswer, tableSync, type TableCtx, type TableJob } from '../game/botTable.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { buildBotAiPrompt, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';

const NAMES = ['Tùng', 'Thảo My', 'Đức Huy', 'Tuấn Kiệt', 'Hữu Phước', 'Thảo Vy', 'Lan Anh'];
const id = (name: string) => `p${NAMES.indexOf(name)}`;

/** A table where `people` are the humans; `say` posts a line and gives back what was queued for it. */
function rig(seed: number, { people = ['Tùng'], seer = '', votes = [] as TableCtx['votes'] } = {}) {
  let x = seed;
  let at = 1_000_000;
  let n = 0;
  const t = newTable();
  const minds = emptyMinds();
  const chat: TableCtx['chat'] = [];
  const seats = NAMES.map((name) => ({ id: id(name), name, alive: true, bot: !people.includes(name) }));
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: at + 90_000, seats, chat, dayStartedAt: 999_000, votes, minds, rng: () => ((x = (x * 48271) % 2147483647) / 2147483647), checks: (bot) => (bot === id(seer) ? [{ id: id('Lan Anh'), wolf: true }] : undefined) });
  tableSync(t, ctx());
  t.jobs = [];
  return {
    t,
    say(who: string, text: string, head = people.includes(who) ? 'h' : 'bot_chat') {
      at += 4000;
      t.jobs = [];
      chat.push({ id: `${head}_${n++}`, senderId: id(who), text, at });
      tableSync(t, ctx());
      const jobs = t.jobs.filter((j) => j.why?.t === 'answer');
      const back = jobs.find((j) => j.why?.t === 'answer' && j.why.follow);
      return { jobs, back, verdict: back?.why?.t === 'answer' ? back.why.follow?.verdict : undefined, by: back ? NAMES[Number(back.botId.slice(1))] : undefined };
    },
  };
}
/** Runs `play` over many seeds and gives back the ones where somebody came back on the answer. */
const over = <T,>(play: (seed: number) => { back?: T }) => Array.from({ length: 200 }, (_, i) => play(i * 97 + 1)).filter((r) => r.back);

test('the one who asked comes back about six times in ten, once, and nobody else answers for it', () => {
  const got = over((seed) => {
    const r = rig(seed);
    r.say('Đức Huy', 'Vy sao hôm qua đổi phiếu, nói t nghe coi');
    return r.say('Thảo Vy', 'tại hôm qua t thấy phiếu dồn lạ quá nên mới đổi', 'bot_answer');
  });
  assert.ok(got.length > 90 && got.length < 150, `${got.length}/200`);
  for (const g of got as Array<ReturnType<ReturnType<typeof rig>['say']>>) assert.deepEqual([g.by, g.verdict, g.jobs.length], ['Đức Huy', 'xuoi', 1]);
  const r = rig(1);
  r.say('Đức Huy', 'Vy sao hôm qua đổi phiếu, nói t nghe coi');
  r.say('Thảo Vy', 'kệ t', 'bot_answer');
  assert.equal(r.say('Thảo Vy', 'nói rồi đó', 'bot_answer').back, undefined, 'one reaction per question');
  // and what it says back is not a new question to react to
  r.say('Đức Huy', 'né hoài v Vy, nói thẳng coi', 'bot_follow');
  assert.equal(r.t.quiz?.[id('Thảo Vy')], undefined);
});

test('grounds, a dodge and a ballot that is not the one held read differently', () => {
  const seats = NAMES.map((name) => ({ id: id(name), name }));
  const votes = [{ voterId: id('Thảo Vy'), targetId: id('Hữu Phước') }];
  assert.equal(readAnswer('tại hôm qua Phước đổi phiếu phút chót á', id('Thảo Vy'), seats, votes), 'xuoi');
  assert.equal(readAnswer('hỏi hoài, kệ t', id('Thảo Vy'), seats, votes), 'ne');
  assert.equal(readAnswer('t vote Kiệt mà, có gì đâu', id('Thảo Vy'), seats, votes), 'vo_ly');
  assert.equal(readAnswer('t không vote Kiệt đâu', id('Thảo Vy'), seats, votes), 'ne');
  // hoi-2, day 3: she had hanged Vy the day before
  const cast: Array<[string, string]> = [[id('Lan Anh'), id('Thảo Vy')]];
  assert.equal(readAnswer('ủa mình hôm qua có vote Vy đâu, mình vote ông Bảo mà', id('Lan Anh'), seats, [], cast), 'vo_ly');
  // a denial that is true is an answer
  assert.equal(readAnswer('ủa mình hôm qua có vote Kiệt đâu', id('Lan Anh'), seats, [], cast), 'xuoi');
});

test('a name said in passing is not a question', () => {
  const r = rig(1);
  r.say('Đức Huy', 'Tiên Tri mỗi đêm chỉ 1 người để soi xem họ là Dân Làng hay Ma Sói đó Tùng.', 'bot_reply');
  assert.equal(r.t.quiz?.[id('Tùng')], undefined);
  r.say('Đức Huy', 'Vy sao im vậy', 'bot_chat');
  assert.ok(r.t.quiz?.[id('Thảo Vy')]);
  // Vy asking somebody else something is not Vy answering
  assert.equal(r.say('Thảo Vy', 'Kiệt nghi ai vậy').back, undefined);
  assert.ok(r.t.quiz?.[id('Thảo Vy')], 'still unanswered');
});

test('a person is pressed at most twice a day, and saying nothing is not held against them', () => {
  let most = 0;
  for (let seed = 1; seed < 300; seed += 7) {
    const r = rig(seed);
    let pressed = 0;
    for (const who of ['Đức Huy', 'Thảo Vy', 'Tuấn Kiệt', 'Hữu Phước', 'Lan Anh']) {
      r.say(who, 'Tùng nghi ai vậy, nói coi');
      pressed++;
      if (r.say('Tùng', 'hỏng biết nữa').verdict === 'ne') pressed++;
    }
    most = Math.max(most, pressed - 5);
    assert.ok((r.t.quizzed?.[id('Tùng')]?.n ?? 0) >= 2);
  }
  // five questions were put in by hand here: what counts is that no press was added past the second one
  assert.equal(most, 1, 'one press, on top of the first question, is the second');
  const quiet = rig(5);
  quiet.say('Đức Huy', 'Tùng nghi ai vậy, nói coi');
  assert.equal(quiet.say('Thảo My', 'trời nóng ghê').back, undefined);
});

test('who comes back, and on what, does not move with who holds the role', () => {
  for (let seed = 1; seed < 60; seed++) {
    const [a, b, c] = ['', 'Đức Huy', 'Thảo Vy'].map((seer) => {
      const r = rig(seed * 89, { seer });
      r.say('Đức Huy', 'Vy sao hôm qua đổi phiếu, nói t nghe coi');
      const got = r.say('Thảo Vy', 'kệ t đi', 'bot_answer');
      return [got.by, got.verdict, got.jobs.length];
    });
    assert.deepEqual([b, c], [a, a], `seed ${seed}`);
  }
});

/** One follow-up through the job code: the line posted, what the model was asked, and what the asker now doubts. */
async function comeBack(verdict: 'xuoi' | 'ne' | 'vo_ly', write: string, level?: number) {
  const posted: Array<[string, string]> = [];
  const asked: BotAiView[] = [];
  const minds = emptyMinds();
  if (level !== undefined) mindOf(minds, 'p2').suspects.push({ id: 'p5', level, why: 'im quá' });
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds, table: newTable(),
    seats: NAMES.map((name) => ({ id: id(name), name, alive: true, bot: name !== 'Tùng' })), votes: [], chat: [],
    view: () => ({ kind: 'chat', lang: 'vi', round: 2, self: { id: 'p2', name: 'Đức Huy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }),
    checks: () => undefined, lean: () => undefined, post: (_id, l, msgId) => posted.push([l.vi, msgId]), vote: () => true,
  };
  const room: BotRoom = {
    live: (fn) => fn(live), keep: (fn) => fn(live.minds),
    ask: async (v) => (asked.push(v), write ? { kind: 'chat', vi: write } : null),
    typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => 100_000, rng: () => 0.4, late: () => {},
  };
  const job: TableJob = { at: 0, botId: 'p2', kind: 'talk', why: { t: 'answer', from: 'Thảo Vy', text: 'kệ t', toMe: true, follow: { q: 'sao đổi phiếu v Vy', verdict, about: 'p5' } } };
  await runTableJob(room, job);
  return { posted, asked, level: mindOf(minds, 'p2').suspects.find((x) => x.id === 'p5')?.level };
}

test('the answer moves what the asker doubts, the model is told what it asked, and silence from it still leaves a line', async () => {
  const dodge = await comeBack('ne', 'né hoài v, nói thẳng coi Vy', 2);
  assert.equal(dodge.level, 3);
  assert.match(dodge.posted[0][1], /^bot_follow_/);
  const prompt = buildBotAiPrompt(sanitizeBotAiView(dodge.asked[0]) ?? dodge.asked[0]).user;
  assert.match(prompt, /Bạn đã hỏi .*sao đổi phiếu v Vy.*đáp: "kệ t"\. Bạn thấy họ né/);
  assert.equal((await comeBack('xuoi', 'ừ nghe được', 2)).level, 1);
  assert.equal((await comeBack('xuoi', 'ừ nghe được', 5)).level, 5, 'its own check is beyond talk');
  assert.equal((await comeBack('vo_ly', 'ủa kỳ nha mn')).level, 3);
  const mute = await comeBack('ne', '');
  assert.equal(mute.posted.length, 1);
  assert.match(mute.posted[0][1], /^bot_follow_can/);
});
