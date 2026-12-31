// A person asks one bot and another one answers: whom a line is put to, what stays owed, and what keeps quiet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, tableDone, tableDue, tableNextAt, tableSync, type TableCtx, type TableJob, type Why } from '../game/botTable.ts';
import { askedSeats } from '../game/botAsked.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { emptyMinds } from '../game/botMind.ts';
import { buildBotAiPrompt, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';

const NAMES = ['Tùng', 'Thảo My', 'Đức Huy', 'Tuấn Kiệt', 'Hữu Phước', 'Thảo Vy', 'Lan Anh', 'Quỳnh Anh', 'Minh Hoàng', 'An'];
const id = (name: string) => `p${NAMES.indexOf(name)}`;
type Answer = Extract<Why, { t: 'answer' }>;

/** A table on day 1; `people` are the seats no server speaks for. */
function rig(people = ['Tùng'], seed = 1) {
  let x = seed;
  let at = 1_000_000;
  let n = 0;
  const t = newTable();
  const minds = emptyMinds();
  const chat: TableCtx['chat'] = [];
  const seats = NAMES.map((name) => ({ id: id(name), name, alive: true, bot: !people.includes(name) }));
  // the only thing the table can learn of a role: a bot Seer's checks
  let seer = '';
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: at + 90_000, seats, chat, dayStartedAt: 999_000, votes: [], minds, rng: () => ((x = (x * 48271) % 2147483647) / 2147483647), checks: (bot) => (bot === seer ? [{ id: id('Lan Anh'), wolf: true }] : undefined) });
  tableSync(t, ctx());
  t.jobs = [];
  return {
    t,
    deal(name: string) {
      seer = id(name);
    },
    say(text: string, who = people[0], after = 500) {
      at += after;
      chat.push({ id: `h${n++}`, senderId: id(who), text, at });
      tableSync(t, ctx());
    },
    owed: () => t.jobs.filter((j) => j.why?.t === 'answer' && j.why.human).sort((a, b) => a.at - b.at),
    who: () => t.jobs.filter((j) => j.why?.t === 'answer' && j.why.human).sort((a, b) => a.at - b.at).map((j) => NAMES[Number(j.botId.slice(1))]),
    due: (after: number) => tableDue(t, (at += after)),
    start(name: string) {
      t.busy[id(name)] = at;
    },
  };
}
const why = (j: TableJob) => j.why as Answer;
const asked = (line: string) => askedSeats(line, NAMES.slice(1).map((name) => ({ name }))).map((a) => a.seat.name);

test('whom a line is put to, typed with or without accents and capitals', () => {
  for (const [line, want] of [
    ['huy với kiệt nghi phước dựa vô đâu v, nói cụ thể coi', ['Tuấn Kiệt', 'Đức Huy']],
    ['my chua tra loi ly do soi phuoc, hoi hoai ma van ko noi. t vote my tam, my giai thich di roi t doi', ['Thảo My']],
    ['Huy có nghi ai k, nói t nghe coi', ['Đức Huy']],
    ['huy co nghi ai k', ['Đức Huy']],
    ['Thảo Vy ơi hôm qua ông vote ai á, hỏi thiệt', ['Thảo Vy']],
    ['lan anh noi gi di', ['Lan Anh']],
    ['Phước nghĩ sao? tui thấy My kỳ', ['Hữu Phước']],
    ['còn Kiệt thì sao', ['Tuấn Kiệt']],
    ['Kiệt vote Huy à', ['Tuấn Kiệt']],
    ['sao Huy im quá vậy', ['Đức Huy']],
    ['khôi nghi bạn, bạn nói gì đi lan anh ơi', ['Lan Anh']],
  ] as const)
    assert.deepEqual(asked(line), want, line);
  // only talked about: nobody is asked, and whoever is named may still argue
  for (const line of ['t nghi Phước', 'đừng treo Vy', 't tin Kiệt', 'vote Huy đi', 'Lan Anh gian lắm', 't bênh my', 'vy còn bảo tui nghe gì đâu'])
    assert.deepEqual(asked(line), [], line);
});

test('the one asked answers, not the ones only talked about', () => {
  for (let seed = 1; seed < 60; seed++) {
    for (const [line, want] of [
      ['my nói lý do soi phước đi, hỏi hoài mà chưa thấy trả lời', ['Thảo My']],
      ['Huy có nghi ai k, nói t nghe coi', ['Đức Huy']],
    ] as const) {
      const r = rig(['Tùng'], seed * 97);
      r.say(line);
      assert.deepEqual(r.who(), want, `${line} (seed ${seed})`);
    }
  }
});

test('who is picked does not move with who holds the role', () => {
  for (let seed = 1; seed < 40; seed++) {
    for (const line of ['Huy có nghi ai k', 't nghi Phước', 'mọi người thấy sao']) {
      const picks = ['Đức Huy', 'Hữu Phước', 'An'].map((seat) => {
        const r = rig(['Tùng'], seed * 89);
        r.deal(seat);
        r.say(line);
        return r.who();
      });
      assert.deepEqual([picks[1], picks[2]], [picks[0], picks[0]], `${line} (seed ${seed})`);
    }
  }
});

test('asked while busy: the answer waits, goes before anything else of that bot, and nobody takes its place', () => {
  const r = rig();
  r.start('Đức Huy');
  r.say('Huy có nghi ai k');
  assert.deepEqual(r.due(5000), []);
  r.say('ủa sao im vậy');
  assert.deepEqual(r.who(), ['Đức Huy'], 'a line that asks nobody does not take the question away');
  assert.match(why(r.owed()[0]).text, /Huy có nghi ai k \/ ủa sao im vậy/);
  r.t.jobs.push({ at: 0, botId: id('Đức Huy'), kind: 'talk', why: { t: 'seed', vi: 'Tôi là Tiên Tri' } });
  // while the answer waits its turn behind another one, the line behind it must not have the table woken at once
  tableDone(r.t, id('Đức Huy'), 'talk');
  r.start('Lan Anh');
  r.t.owed[id('Lan Anh')] = 'talk';
  const now = r.owed()[0].at + 100;
  assert.ok(tableNextAt(r.t, now)! >= now + 500, 'waiting, not spinning');
  delete r.t.owed[id('Lan Anh')];
  assert.deepEqual(r.due(2000).map((j) => j.why?.t), ['answer']);
});

test('one person cannot wipe out what another is owed; the same bot owes each of them', () => {
  const people = ['Tùng', 'Minh Hoàng', 'An', 'Quỳnh Anh'];
  const r = rig(people);
  r.say('Thảo Vy ơi hôm qua ông vote ai á, hỏi thiệt', 'Tùng');
  r.say('Lan Anh nói gì đi', 'Minh Hoàng');
  assert.deepEqual(r.who().sort(), ['Lan Anh', 'Thảo Vy']);
  r.say('Vy ơi còn tui hỏi ông nữa nè', 'An');
  assert.deepEqual(r.owed().filter((j) => j.botId === id('Thảo Vy')).map((j) => why(j).from).sort(), ['An', 'Tùng']);
});

test('three lines in a row from one person: one answer, written to all three', () => {
  const r = rig();
  r.say('t mới vô chả biết gì hết');
  r.say('chơi sao vậy');
  r.say('ai nói t nghe coi');
  const owed = r.owed();
  assert.equal(new Set(owed.map((j) => why(j).since)).size, 1);
  for (const j of owed) assert.equal(why(j).text, 't mới vô chả biết gì hết / chơi sao vậy / ai nói t nghe coi');
});

test('no more than three people are owed at once', () => {
  const people = ['Tùng', 'Minh Hoàng', 'An', 'Quỳnh Anh'];
  const r = rig(people);
  for (const [who, to] of [['Tùng', 'Vy'], ['Minh Hoàng', 'Lan Anh'], ['An', 'Huy'], ['Quỳnh Anh', 'Kiệt']] as const) r.say(`${to} ơi nói gì đi`, who);
  assert.equal(new Set(r.owed().map((j) => why(j).pid)).size, 3);
  assert.deepEqual(r.who().sort(), ['Lan Anh', 'Tuấn Kiệt', 'Đức Huy'].sort());
});

test('a line with two things in it tells each bot which is its own', () => {
  const r = rig();
  r.say('My im lặng từ nãy giờ, sao ko nói gì v. Kiệt với Phước sao chưa thấy ai nói gì hết');
  const part = (name: string) => why(r.owed().find((j) => j.botId === id(name))!).part;
  assert.match(part('Thảo My')!, /^My im lặng/);
  assert.match(part('Hữu Phước')!, /^Kiệt với Phước/);
  const view: BotAiView = {
    kind: 'chat', lang: 'vi', round: 1, self: { id: 'p1', name: 'Thảo My', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [],
    replyTo: { from: 'Tùng', text: why(r.owed()[0]).text, toMe: true, part: part('Thảo My') },
  };
  assert.ok(buildBotAiPrompt(sanitizeBotAiView(view) ?? view).user.includes('ý hỏi bạn là: "My im lặng từ nãy giờ'));
});

test('a ready-made line that answers no person stays unsaid right after one typed', async () => {
  const post = async (human: boolean, typedAgo: number, toPerson = false) => {
    const posted: string[] = [];
    const live: LiveTable = {
      matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds: emptyMinds(), table: newTable(),
      seats: NAMES.map((name) => ({ id: id(name), name, alive: true, bot: name !== 'Tùng' })),
      votes: [], chat: [{ id: 'h', senderId: id(human ? 'Tùng' : 'Lan Anh'), text: 'sao im vậy', at: 100_000 - typedAgo }],
      view: () => ({ kind: 'chat', lang: 'vi', round: 1, self: { id: 'p4', name: 'Hữu Phước', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }),
      checks: () => undefined, lean: () => undefined, post: (_id, _line, msgId) => posted.push(msgId), vote: () => true,
    };
    const room: BotRoom = {
      live: (fn) => fn(live), keep: (fn) => fn(live.minds), ask: async () => null, typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => 100_000, rng: () => 0.3, late: () => {},
    };
    await runTableJob(room, { at: 0, botId: id('Hữu Phước'), kind: 'talk', why: { t: 'answer', from: toPerson ? 'Tùng' : 'Lan Anh', text: 'sao im vậy', toMe: true, ...(toPerson ? { human: true } : {}) } });
    return posted.map((m) => m.split('_').slice(0, 3).join('_'));
  };
  assert.deepEqual(await post(true, 2000), []);
  assert.equal((await post(true, 6000)).length, 1);
  assert.equal((await post(false, 2000)).length, 1);
  assert.equal((await post(true, 2000, true)).length, 1, 'the answer owed to the person is said');
});
