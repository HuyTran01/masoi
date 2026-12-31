// One line from the accused, weighed by one bot: a ballot on a feeling gives way, one with something behind it holds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { newTable, tableDue, tableSync, type TableCtx } from '../game/botTable.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { ABSTAIN } from '../game/botAi.ts';

const NOW = 100_000;
/** Huy (a person) is being voted by one bot; it weighs `text`. Returns where its ballot ends up. */
async function weighs(o: { who: string; text: string; heard: 'ly' | 'xin' | 'chui' | 'hoi'; sure: number; claimed?: boolean }) {
  const names = ['Huy', o.who, 'Vy', 'Nam'];
  const votes = [{ voterId: 'p1', targetId: 'p0' }];
  const minds = emptyMinds();
  mindOf(minds, 'p1').vote = { target: 'p0', why: 'đoán mò mà thấy hợp', sure: o.sure };
  const table = newTable();
  if (o.claimed) for (const [by, wolves] of [['p2', ['p0']], ['p3', []]] as const) table.claims.push({ by, role: 'seer', day: 2, wolves: [...wolves], goods: [], replies: [] });
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_voting', endsAt: NOW + 20_000, dayStartedAt: 0, minds, table, votes, chat: [],
    seats: names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 })),
    view: (kind) => ({ kind, lang: 'vi', round: 2, self: { id: 'p1', name: o.who, roleId: 'villager' }, players: names.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }),
    checks: () => undefined, lean: () => undefined, post: () => {},
    vote: (_bot, to) => ((votes[0].targetId = to), true),
  };
  const room: BotRoom = {
    live: (fn) => fn(live), keep: (fn) => fn(live.minds),
    ask: async (v) => (v.hear ? { kind: 'hear', loai: o.heard, trung: [], y: 'Huy kêu oan' } : { kind: 'chat', vi: 'thôi t không chỉ Huy nữa, để trống', en: 'ok' }),
    typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => NOW, rng: () => 0.25, late: () => {},
  };
  await runTableJob(room, { at: 0, botId: 'p1', kind: 'rethink', lead: true, args: [{ from: 'Huy', text: o.text }] });
  return votes[0].targetId;
}

test('a ballot on a feeling is argued off however sure the model said it was; one with a claim behind it holds', async () => {
  const line = 'đoán mò mà vote t hả, vote người khác đi';
  assert.equal(await weighs({ who: 'Đức Anh', text: line, heard: 'ly', sure: 4 }), ABSTAIN, 'a stubborn one too');
  assert.equal(await weighs({ who: 'Đức Anh', text: line, heard: 'ly', sure: 3, claimed: true }), 'p0', 'somebody said they are a Wolf');
});

test('the accused saying they are no Wolf counts, even heard as a sulk or a question', async () => {
  for (const heard of ['chui', 'hoi'] as const) {
    assert.equal(await weighs({ who: 'Gia Bảo', text: 'tram thu cai j, t dan. bat bay do', heard, sure: 2 }), ABSTAIN, heard);
    assert.equal(await weighs({ who: 'Gia Bảo', text: 'tram thu cai j vay troi', heard, sure: 2 }), 'p0', `${heard}, nothing said`);
  }
});

test('the accused calling for another seat is an argument, even heard as a question', async () => {
  assert.equal(await weighs({ who: 'Gia Bảo', text: 'sao vote t? qua Vy đi', heard: 'hoi', sure: 2 }) === 'p0', false);
  assert.equal(await weighs({ who: 'Gia Bảo', text: 'sao vote t vậy?', heard: 'hoi', sure: 2 }), 'p0');
});

test('a person arguing at the vote is weighed at once, again and again while it is open', () => {
  const minds = emptyMinds();
  const t = newTable();
  const seats = ['Huy', 'Lan Anh', 'Gia Bảo'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const chat: TableCtx['chat'] = [];
  let now = 1_000_000;
  const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 1, phase: 'day_voting', endsAt: 1_045_000, seats, chat, dayStartedAt: 999_000, votes: [{ voterId: 'p1', targetId: 'p0' }, { voterId: 'p2', targetId: 'p0' }], minds, rng: () => 0.99 });
  const say = (text: string) => {
    chat.push({ id: `h_${now}`, senderId: 'p0', text, at: now });
    tableSync(t, ctx());
  };
  const waits = () => t.jobs.filter((j) => j.kind === 'rethink').map((j) => j.at - now);
  tableSync(t, ctx());
  t.jobs = [];
  now += 5000;
  say('đoán mò mà vote t hả');
  assert.equal(waits().length, 2);
  assert.ok(Math.max(...waits()) <= 3000, String(waits()));
  for (const job of tableDue(t, now + 3000)) t.rethought[job.botId] = now + 3000;
  t.jobs = [];
  t.busy = {};
  now += 9000;
  say('t dân thiệt mà, cứu t');
  assert.ok(Math.max(...waits()) <= 3000, `the second line too: ${waits()}`);
});
