// Threads: whoever a line names answers it first, somebody else chips in, and no exchange runs for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, tableDue, tableDone, tableSync, type TableCtx, type TableLine } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';

const names = ['Cyan', 'Thảo Vy', 'Đức Anh', 'Bảo Trâm', 'Minh Khôi', 'Gia Bảo', 'Hoàng Nam'];
const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));

/** A table where every bot that is asked to talk says a line naming whom it answers. */
function play(opening: string, rng: () => number) {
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
        chat.push({ id: `bot_answer_x_${chat.length}_${job.botId}`, senderId: job.botId, text: `${job.why.from} nghe nè`, at: now });
      }
      tableDone(t, job.botId);
    }
  }
  return { chat, asked };
}

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

test('a bot that is named answers first, within seconds, and the exchange stops by five lines', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { chat, asked } = play('Đức Anh nói nhiều ghê', seeded(seed));
    assert.equal(asked[0]?.botId, 'p2', `seed ${seed}`);
    assert.ok(asked[0].at - 100_000 <= 4000, `seed ${seed}: ${asked[0].at}`);
    assert.ok(chat.length >= 3 && chat.length <= 5, `seed ${seed}: ${chat.length} lines`);
  }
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
