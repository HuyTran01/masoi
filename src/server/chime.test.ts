// A bot made to butt in is given something to say: one move drawn by the code, with a real fact beside it; named but
// not asked, half the time it keeps quiet; an "ừ," in front of a line that stands without it is cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBotAiPrompt, sanitizeBotAiView } from '../game/botAi.ts';
import { newTable, tableSync, type TableCtx } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { dropYes } from '../game/botVoice.ts';
import { turn } from './talkRig.ts';

const names = ['Quốc Huy', 'Lan Anh', 'Tuấn Kiệt', 'Khánh Linh', 'Đức Anh', 'Thảo Vy'];
const view = (me: number, text: string, toMe: boolean, extra: object = {}) => ({
  kind: 'chat', lang: 'vi', round: 2, self: { id: `p${me}`, name: names[me], roleId: 'villager' },
  players: names.map((name, i) => ({ id: `p${i}`, name, alive: true })),
  chat: [{ from: 'Lan Anh', text: 'thấy sao sao á', by: 'p1' }, { from: 'Tuấn Kiệt', text, by: 'p2' }],
  votes: [{ voter: 'p2', target: 'p3' }],
  facts: { phase: 'day_voting', deaths: [], rounds: [{ round: 1, votes: [{ voter: 'p2', target: 'p4' }], lynched: null }], said: [{ id: 'p1', n: 1 }, { id: 'p2', n: 1 }] },
  replyTo: { from: 'Tuấn Kiệt', text, toMe, bot: true }, ...extra,
});
const task = (v: object) => /Việc \[CHAT\]: (.*)/.exec(buildBotAiPrompt(sanitizeBotAiView(v)!).user)![1];

// lines about nothing in the game, and lines about it
const SMALL_TALK = ['em ngủ mê quá ạ', 'tui rén quá mn ơi', 'Linh ăn phở rồi nè', 'buồn cười ghê á', 'đêm qua tui sợ thiệt'];
const GAME = ['tui nghi Linh á', 'Linh im quá, đáng nghi', 'Linh đổi phiếu nhanh thiệt', 'vote Linh đi mn', 'Đức Anh bênh Linh hoài'];
const lines = (pool: string[]) => Array.from({ length: 60 }, (_, i) => `${pool[i % pool.length]} ${'.'.repeat(i % 7)}${i}`);
const FACT = /đang vote|hôm qua [^,.]* vote|ngày \d|vote trắng|đã cà/;

test('no ballot and nothing else from the record is put into a butt-in, whatever the line is about', () => {
  for (const text of [...lines(SMALL_TALK), ...lines(GAME)]) {
    assert.doesNotMatch(task(view(0, text, false)), FACT, text);
    assert.doesNotMatch(task(view(0, text, true)), FACT, text);
  }
});

test('butting in is short, and most often feels along, asks, teases or argues', () => {
  const seen = new Set<string>();
  for (const text of [...lines(SMALL_TALK), ...lines(GAME)]) {
    const user = buildBotAiPrompt(sanitizeBotAiView(view(0, text, false))!).user;
    const t = /Việc \[CHAT\]: (.*)/.exec(user)![1];
    assert.match(t, /không mở đầu bằng "ừ"/, t);
    assert.doesNotMatch(t, /nối đúng câu đó, đừng đổi chuyện|Bạn chưa có ý gì|ừ cho qua|Không đồng ý suông/, t);
    const cap = /tối đa (\d+) chữ|1 tới (\d+) chữ/.exec(t);
    assert.ok(cap && Number(cap[1] ?? cap[2]) <= 12, t);
    for (const kind of ['hùa theo', 'cãi lại', 'chọc', 'hỏi']) if (t.includes(`việc này: ${kind}`) || t.includes(`. ${kind}`)) seen.add(kind);
  }
  assert.deepEqual([...seen].sort(), ['chọc', 'cãi lại', 'hùa theo', 'hỏi']);
});

test('the same words for every role, and a mention nobody asked about is still not "say one thing back"', () => {
  for (const text of lines(GAME).slice(0, 20)) {
    for (const roleId of ['werewolf', 'seer', 'witch', 'bodyguard']) {
      const other = { self: { id: 'p0', name: 'Quốc Huy', roleId } };
      for (const toMe of [false, true]) assert.equal(task(view(0, text, toMe)), task({ ...view(0, text, toMe), ...other }), roleId);
    }
    const back = task(view(0, text, true));
    assert.match(back, /Không ai hỏi bạn/);
    assert.doesNotMatch(back, /nói lại một câu đúng vào điều đó/);
  }
});

test('a bot named with no question stays quiet about half the time, and a question is still answered', () => {
  const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: true }));
  const queued = (line: string, person = false) => {
    let hits = 0;
    let s = 5;
    const rng = () => (s = (s * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 200; n++) {
      const t = newTable();
      const chat: TableCtx['chat'] = [];
      const ctx = { now: 1_000_000, matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 1_090_000, seats: person ? seats.map((x) => (x.id === 'p1' ? { ...x, bot: false } : x)) : seats, chat, dayStartedAt: 999_000, votes: [], minds: emptyMinds(), rng } as unknown as TableCtx;
      tableSync(t, ctx);
      t.jobs = [];
      chat.push({ id: `bot_chat_${n}`, senderId: 'p1', text: line, at: ctx.now });
      tableSync(t, ctx);
      hits += t.jobs.some((j) => j.botId === 'p2' && j.kind === 'talk') ? 1 : 0;
    }
    return hits / 200;
  };
  const named = queued('Kiệt diễn hơi sâu đó');
  assert.ok(named > 0.35 && named < 0.65, String(named));
  assert.ok(queued('Kiệt vote ai vậy?') > 0.9);
  // the rule is for bots' lines alone: a person who names a bot is answered as before
  assert.ok(queued('Kiệt diễn hơi sâu đó', true) > 0.9);
  // a question or a demand typed without its mark is still one
  for (const line of ['sao tin Kiệt được', 'Kiệt khai thiệt chưa đó', 'Kiệt cãi đi', 'Kiệt nói đi xem nào', 'Kiệt chắc không vậy']) assert.ok(queued(line) > 0.9, line);
});

test('an "ừ," in front of a line that stands alone is cut, not one that answers a yes-or-no', () => {
  assert.equal(dropYes('ừ, cảm giác thôi'), 'cảm giác thôi');
  assert.equal(dropYes('ừ thì Trâm cứ xem đi'), 'Trâm cứ xem đi');
  assert.equal(dropYes('Ờ mà Vy nói sao'), 'Vy nói sao');
  for (const kept of ['ừ', 'ừ nha', 'ok', 'ừa đúng', 'ừm... thôi']) assert.equal(dropYes(kept), kept);
  assert.equal(dropYes('ừ, t vote nó đó', 'm vote Vy hả?'), 'ừ, t vote nó đó');
  assert.equal(dropYes('ừ, t vote nó đó', 'có vote Vy không'), 'ừ, t vote nó đó');
  assert.equal(dropYes('ừ, vì nó im quá', 'sao m vote Vy v?'), 'vì nó im quá');
});

test('through the table: the "ừ," is gone from what is posted, and a bare "ừ" nobody waits for is not posted', async () => {
  const got = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'Vy kỳ thiệt á', write: ['ừ, để coi phiếu Vy đã'] });
  assert.equal(got.line.toLowerCase().startsWith('ừ'), false, got.line);
  assert.match(got.line, /phiếu/);
  const bare = await turn({ who: 'Đức Huy', asker: 'Linh', asked: 'Vy kỳ thiệt á', write: ['ừ'] });
  assert.equal(bare.line, '', bare.line);
});

test('nobody is picked on for having typed nothing: that is nearly always the person', () => {
  for (let i = 0; i < 80; i++) {
    // «Vy» has no line and no ballot all day; everybody else has typed
    const t = task(view(0, `Linh kỳ ghê ${i}`, false, { facts: { phase: 'day_discussion', deaths: [], rounds: [], said: [0, 1, 2, 3, 4].map((k) => ({ id: `p${k}`, n: 1 })) }, votes: [] }));
    assert.doesNotMatch(t, /«Vy»|chưa nhắn câu nào/, t);
  }
});

test('a butt-in carries nothing from inside a head: a Seer\'s check and a pack mate look like anybody\'s hunch', () => {
  // «Đức Anh» (p4) has done nothing in public; the Seer found a Wolf there, and says why only in its head
  const nothing = { votes: [], facts: { phase: 'day_discussion', deaths: [], rounds: [], said: [] } };
  const head = (why: string) => ({ mind: { suspects: [{ id: 'p4', level: 5, why }], hunches: [], trusts: [], memo: [], vote: null } });
  const seer = { self: { id: 'p0', name: 'Quốc Huy', roleId: 'seer' }, ...head('soi ra sói') };
  const wolf = { self: { id: 'p0', name: 'Quốc Huy', roleId: 'werewolf' }, pack: ['p0', 'p4'], ...head('đồng bọn t') };
  for (let i = 0; i < 80; i++) {
    const plain = task(view(0, `Đức Anh kỳ ghê ${i}`, false, nothing));
    for (const secret of [seer, wolf]) {
      const t = task(view(0, `Đức Anh kỳ ghê ${i}`, false, { ...nothing, ...secret }));
      assert.equal(t, plain, t);
      assert.doesNotMatch(t, /soi ra|đồng bọn/, t);
    }
  }
});

