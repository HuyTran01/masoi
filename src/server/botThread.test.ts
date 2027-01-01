// Threads: whoever a line names answers it first, somebody else chips in, and no exchange runs for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewToIt, newTable, saysOf, tableDue, tableDone, tableNote, tableSync, type TableCtx, type TableLine } from '../game/botTable.ts';
import { namedSeats } from '../game/autoGM.ts';
import { buildTalkPrompt } from '../game/botDayPrompt.ts';
import { casualNames, lineFault, meant, shortNames } from '../game/botVoice.ts';
import { honorific } from '../game/botPersona.ts';
import { packVoteWish } from '../game/botAi.ts';
import { parseClaim } from '../game/claims.ts';
import { emptyMinds } from '../game/botMind.ts';

const names = ['Cyan', 'Thảo Vy', 'Đức Anh', 'Bảo Trâm', 'Minh Khôi', 'Gia Bảo', 'Hoàng Nam'];
const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));

/** A table where every bot that is asked to talk says a line naming whom it answers. */
function play(opening: string, rng: () => number, reply = 'nghe nè') {
  const t = newTable();
  const chat: TableLine[] = [];
  const asked: Array<{ botId: string; from: string; at: number }> = [];
  const minds = emptyMinds();
  let now = 100_000;
  const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 0, seats, chat, dayStartedAt: 0, votes: [], minds, rng });
  tableSync(t, ctx());
  t.jobs = [];
  t.nextTalk = 1e12;
  chat.push({ id: 'bot_chat_x_1_p1', senderId: 'p1', text: opening, at: now });
  for (let step = 0; step < 60; step++) {
    now += 500;
    t.nextTalk = Math.max(t.nextTalk, 1e12);
    t.nudges = 4;
    tableSync(t, ctx());
    for (const job of tableDue(t, now)) {
      if (job.kind === 'talk' && job.why?.t === 'answer') {
        asked.push({ botId: job.botId, from: job.why.from, at: now });
        chat.push({ id: `bot_answer_x_${chat.length}_${job.botId}`, senderId: job.botId, text: `${job.why.from} ${reply}`, at: now });
      }
      tableDone(t, job.botId);
    }
  }
  return { chat, asked };
}

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('a bot that is asked by name answers first, within seconds, and the exchange stops by five lines', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { chat, asked } = play('Đức Anh sao nói nhiều vậy?', seeded(seed), 'sao vậy?');
    assert.equal(asked[0]?.botId, 'p2', `seed ${seed}`);
    assert.ok(asked[0].at - 100_000 <= 4000, `seed ${seed}: ${asked[0].at}`);
    assert.ok(chat.length >= 3 && chat.length <= 5, `seed ${seed}: ${chat.length} lines`);
  }
});

test('a passing mention is let go by about half the time, and when it is not, the one named answers first', () => {
  let quiet = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { chat, asked } = play('Đức Anh nói nhiều ghê', seeded(seed));
    if (!asked.length) {
      quiet++;
      continue;
    }
    assert.equal(asked[0].botId, 'p2', `seed ${seed}`);
    assert.ok(asked[0].at - 100_000 <= 4000, `seed ${seed}: ${asked[0].at}`);
    assert.ok(chat.length <= 5, `seed ${seed}: ${chat.length} lines`);
  }
  assert.ok(quiet > 70 && quiet < 130, String(quiet));
});

test('a line naming nobody still gets picked up by somebody else', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { asked } = play('ván này rối quá', seeded(seed));
    assert.ok(asked.length >= 1 && asked[0].botId !== 'p1', `seed ${seed}`);
  }
});

test('two bots never trade more than four lines in a row', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { chat } = play('Đức Anh nói nhiều ghê', seeded(seed));
    for (let i = 4; i < chat.length; i++) assert.ok(new Set(chat.slice(i - 4, i + 1).map((c) => c.senderId)).size > 2, `seed ${seed}: ${chat.map((c) => c.senderId).join(' ')}`);
  }
});

test('somebody asked by name mid-vote answers, though others are the ones voting the person asking', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const rng = seeded(seed);
    const t = newTable();
    const chat: TableLine[] = [];
    const votes = ['p2', 'p3'].map((voterId) => ({ voterId, targetId: 'p0' }));
    let now = 100_000;
    const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 1, phase: 'day_voting', endsAt: now + 60_000, seats, chat, dayStartedAt: 0, votes, minds: emptyMinds(), rng });
    tableSync(t, ctx());
    t.jobs = [];
    now += 1000;
    chat.push({ id: 'h1', senderId: 'p0', text: 'Gia Bảo ơi sao vote Đức Anh', at: now });
    tableSync(t, ctx());
    assert.ok(t.jobs.some((j) => j.botId === 'p5' && j.why?.t === 'answer'), `seed ${seed}: ${t.jobs.map((j) => `${j.botId}:${j.kind}`).join(' ')}`);
  }
});

test('a two-letter name is still a name: "Vy, sao m vote Nam" is hers to answer', () => {
  const t = newTable();
  const chat: TableLine[] = [];
  const table = seats.map((x) => ({ ...x }));
  let now = 100_000;
  const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: 0, seats: table, chat, dayStartedAt: 0, votes: [], minds: emptyMinds(), rng: seeded(7) });
  tableSync(t, ctx());
  t.jobs = [];
  now += 1000;
  chat.push({ id: 'bot_chat_x_1_p2', senderId: 'p2', text: 'Vy, hôm qua sao m vote Nam vậy?', at: now });
  tableSync(t, ctx());
  assert.deepEqual(t.jobs.filter((j) => j.kind === 'talk' && j.why?.t === 'answer').map((j) => j.botId), ['p1']);
});

test('a two-letter name typed small is a name where a person is meant, and nowhere else', () => {
  const names = ['Thảo Vy', 'Thảo My', 'Minh An', 'Gia Bảo'];
  const who = (text: string) => namedSeats(text, names).seats.map((i) => names[i]);
  for (const [text, want] of [['vote vy đi', 'Thảo Vy'], ['my ơi', 'Thảo My'], ['vy sao vote t', 'Thảo Vy'], ['t nghi an', 'Minh An'], ['@vy', 'Thảo Vy'], ['bà my à', 'Thảo My'], ['Vy, sao m vote', 'Thảo Vy']] as const) assert.deepEqual(who(text), [want], text);
  for (const text of ['cho an toàn đi', 'an ủi t với', 't vẫn an tâm', 'oh my god', 'vy vậy thôi']) assert.deepEqual(who(text), [], text);
  const players = names.map((name, i) => ({ id: `p${i}`, name, isAlive: true }));
  assert.equal(packVoteWish(['vote vy đi'], players).target, 'p0');
  assert.deepEqual(parseClaim('t là tiên tri, soi vy ra sói', 'Gia Bảo', players).wolves, ['p0']);
  assert.equal(packVoteWish(['treo cho an toàn'], players).target, null);
});

test('a question naming nobody, said back to a bot, is that bot\'s to answer', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const t = newTable();
    const chat: TableLine[] = [];
    let now = 100_000;
    const rng = seeded(seed);
    const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 0, seats, chat, dayStartedAt: 0, votes: [], minds: emptyMinds(), rng });
    tableSync(t, ctx());
    t.jobs = [];
    now += 1000;
    chat.push({ id: 'bot_chat_x_1_p6', senderId: 'p6', text: 'tui đang nghi Lan Anh á', at: now });
    tableSync(t, ctx());
    t.jobs = [];
    now += 4000;
    chat.push({ id: 'bot_answer_x_2_p3', senderId: 'p3', text: 'm nghi t là sao? t có làm gì đâu', at: now });
    tableSync(t, ctx());
    assert.deepEqual(t.jobs.filter((j) => j.why?.t === 'answer').map((j) => j.botId), ['p6'], `seed ${seed}`);
  }
});

test('a gesture is news once a match', () => {
  const t = newTable();
  for (const what of ['Lan Anh chỉ tay', 'Gia Bảo chỉ tay', 'Gia Bảo cười', 'Cyan ném cà chua vào Vy']) tableNote(t, what);
  assert.deepEqual(t.acts, ['Lan Anh chỉ tay', 'Gia Bảo cười', 'Cyan ném cà chua vào Vy']);
});

test('the word before a cast name fits the person, and a bare "Anh" is made a whole name or refused', () => {
  const names = ['Cyan', 'Bảo Trâm', 'Đức Anh', 'Anh Tuấn', 'Gia Bảo'];
  const fix = (line: string, all = names) => casualNames(line, all, honorific);
  assert.equal(fix('ông Trâm nói đi (nữ)'), 'bà Trâm nói đi');
  assert.equal(fix('Bà Bảo Trâm với bà Bảo'), 'Bà Trâm với ông Bảo');
  assert.equal(fix('ông Anh im re'), 'ông Đức Anh im re');
  assert.equal(fix('bà Anh Tuấn kìa'), 'ông Tuấn kìa');
  assert.equal(fix('ông Cyan sao vậy'), 'ông Cyan sao vậy');
  assert.equal(fix('ông anh Trâm ơi'), 'ông anh Trâm ơi');
  const two = ['Lan Anh', 'Đức Anh'];
  assert.equal(fix('ông Anh im re', two), 'ông Anh im re');
  assert.equal(lineFault('ông Anh im re', { recent: [], self: 'Cyan', spoke: [], anhs: two }), 'who');
  assert.equal(lineFault('ông Đức Anh im re', { recent: [], self: 'Cyan', spoke: [], anhs: two }), null);
});

const REAL = ['hello ae', 'ai dạy t chơi game cái, kb chơi', 'oke bro', 'lạ cái loz, biết chơi đâu mà nói gì', 'chỉ biết lá bài k phải là sói thôi'];

test('the owner\'s own five lines are read for what they are', () => {
  assert.deepEqual(REAL.map((x) => saysOf(x)), ['greet', 'learn', 'ok', 'rude', 'clean']);
  for (const text of ['t nghi Vy', 'ông không phải sói chứ?', 'ai vote t đó', 'chào buổi sáng mà sao Nam im vậy mọi người ơi']) assert.equal(saysOf(text), undefined, text);
});

test('a newcomer gets one lesson and one rib, and is remembered the next day', () => {
  const t = newTable();
  const chat: TableLine[] = [];
  const people = seats.map((s, i) => ({ ...s, name: i === 0 ? 'TrầnVăn Huy' : s.name }));
  let now = 100_000;
  let day = 1;
  const ctx = (): TableCtx => ({ now, matchKey: 'm', day, phase: 'day_discussion', endsAt: 0, seats: people, chat, dayStartedAt: 0, votes: [], minds: emptyMinds(), rng: seeded(7) });
  tableSync(t, ctx());
  t.jobs = [];
  chat.push({ id: 'h1', senderId: 'p0', text: REAL[1], at: now });
  tableSync(t, ctx());
  assert.deepEqual(t.jobs.map((j) => (j.why?.t === 'answer' ? j.why.says : j.why?.t)), ['learn', 'tease']);
  assert.equal(t.newbie, 'p0');
  day = 2;
  tableSync(t, ctx());
  assert.equal(t.newbie, 'p0');
  now += 1000;
  chat.push({ id: 'bot_open_x_2_p1', senderId: 'p1', text: 'Văn Huy nghi ai', at: now });
  tableSync(t, ctx());
  assert.equal(t.asked, 2);
  const rules = { recent: [], self: 'Gia Bảo', spoke: [], noAsk: { names: ['Văn Huy'], toOne: false } };
  assert.equal(lineFault('Văn Huy nghi ai vậy', rules), 'demand');
  assert.equal(lineFault('bạn nghi ai', { ...rules, noAsk: { ...rules.noAsk, toOne: true } }), 'demand');
  assert.equal(lineFault('Vy nghi ai vậy', rules), null);
});

test('a glued full name is called the way friends would, and not mistaken for the other Huy', () => {
  const names = ['TrầnVăn Huy', 'Quốc Huy', 'Cyan'];
  assert.equal(shortNames(names).get('TrầnVăn Huy'), 'Văn Huy');
  assert.equal(casualNames('TrầnVăn Huy chào nha', names), 'Văn Huy chào nha');
  assert.equal(meant('anh Huy không phải sói hả, Quốc Huy, Văn Huy', 'TrầnVăn Huy', names), 'anh Văn Huy không phải sói hả, Quốc Huy, Văn Huy');
  assert.equal(meant('Huy ơi', 'Cyan', names), 'Huy ơi');
  for (const [text, want] of [['Văn Huy ơi', [0]], ['trần văn huy im re', [0]], ['Quốc Huy đâu', [1]], ['Huy đâu', []]] as const) assert.deepEqual(namedSeats(text, names).seats, want, text);
});

test('an accusation or a grumble about playing is not somebody asking to be taught', () => {
  for (const text of [
    'nó chơi kiểu gì kỳ vậy', 'chơi sao cho đúng đi ba', 'chơi kiểu gì mà im re', 'cách chơi của nó lạ lắm', 'ông chơi thế nào mà treo t',
    'nhìn cách chơi là biết sói', 'mới chơi mà gáy to', 'thằng này mới chơi hả', 'bà mới chơi lần đầu hay giả bộ', 'không biết chơi thì đừng có gáy',
    'ai biết chơi đâu mà bắt bẻ, nghi lắm', 't nghi nó giả vờ mới chơi', 't mới chơi mà sao vote t', 'chả hiểu chơi kiểu gì luôn á', 'chơi vậy thì chịu',
    'game này chơi sao mà chán thế', 'mọi người chơi kiểu gì cũng được', 't chơi kiểu gì cũng thua', 'tụi bây chơi sao mà treo t', 'chỉ tay vô t làm gì',
    'ai dạy bạn nói vậy', 't thấy nó chơi kiểu gì ấy',
  ]) assert.equal(isNewToIt(text), false, text);
  assert.equal(isNewToIt('t mới chơi, Khôi dạy đi', true), false);
  for (const text of ['t mới chơi', 'em chưa biết chơi ạ', 'mình lần đầu chơi nha', 'chỉ t với', 'dạy em chơi với', 'ai chỉ mình cách chơi', 'giờ t phải chơi sao', 'kb chơi', REAL[1], REAL[2 + 1]])
    assert.equal(isNewToIt(text), true, text);
});

test('new to the game buys gentle talk on day 1; from day 2 it is only something they said', () => {
  const people = [{ id: 'p0', name: 'Cyan', alive: true }, { id: 'p1', name: 'Gia Bảo', alive: true }];
  const prompt = (round: number) => buildTalkPrompt({ kind: 'chat', lang: 'vi', round, self: { id: 'p1', name: 'Gia Bảo', roleId: 'villager' }, players: people, chat: [], newbie: 'p0' }).user;
  assert.match(prompt(1), /«Cyan» mới chơi .*đừng hỏi dồn.*Phiếu và bằng chứng thì tính như mọi người/);
  assert.match(prompt(2), /«Cyan» bảo là mới chơi\./);
  assert.doesNotMatch(prompt(2), /nương tay|đừng hỏi/);
});
