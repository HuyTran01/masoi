// A "why" question is no order, and a bot that has just spoken for its ballot does not silently jump to the pile.
import assert from 'node:assert/strict';
import test from 'node:test';
import { packDayWish, packVoteWish } from '../game/botAi.ts';
import { packBiteWish } from '../game/chatChannels.ts';
import { emptyMinds } from '../game/botMind.ts';
import { newTable, type TableJob } from '../game/botTable.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';

const seats = ['Thảo Vy', 'Tuấn Kiệt', 'Khánh Linh', 'Gia Bảo'].map((name, i) => ({ id: `s${i}`, name, isAlive: true, roleId: 'villager' }));
const [vy, kiet, linh] = seats.map((s) => s.id);
const vote = (l: string) => packVoteWish([l], seats);

test('asking why somebody votes is no order to vote', () => {
  for (const line of ['ủa sao m vote Thảo Vy', 'sao Vy vote Linh?', 'sao lại treo Linh', 'sao cứ dồn Vy vậy', 'vì sao e vote Vy', 'tại sao ông bầu Vy', 'mắc gì vote Vy', 'why vote Vy', 'why are you voting Vy', 'how come Linh voted Vy', 'sao Thảo Vy lại vote Linh']) {
    assert.deepEqual(vote(line), { target: null, spare: [] }, line);
    assert.equal(packDayWish([{ text: line, night: false }], seats).target, null, line);
    assert.deepEqual(packBiteWish([line], seats as never), { target: null, spare: [] }, line);
  }
  assert.equal(vote('vote Kiệt đi, sao vote Thảo Vy').target, kiet);
  assert.equal(vote('sao vote Thảo Vy, vote Kiệt đi').target, kiet);
  assert.equal(vote('sao vote Vy mà không vote Kiệt').target, kiet);
  assert.deepEqual(packBiteWish(['sao cắn Vy'], seats as never), { target: null, spare: [] });
  // still orders
  for (const line of ['sao không vote Vy', 'why not vote Vy', "why don't we vote Vy", 'sao cũng được vote Vy đi']) assert.equal(vote(line).target, vy, line);
});

/** Bot s0 sits on s1; the pile is on s2. */
async function pile(said: Array<{ ago: number; text: string; id?: string }>) {
  const now = 100_000;
  const table = newTable();
  let ballot = kiet;
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_voting', endsAt: now + 8000, dayStartedAt: 0, minds: emptyMinds(), table,
    seats: seats.map((p) => ({ id: p.id, name: p.name, alive: true, bot: true })),
    votes: [{ voterId: vy, targetId: kiet }],
    chat: said.map((s, i) => ({ id: s.id ?? `c${i}`, senderId: vy, text: s.text, at: now - s.ago })),
    view: () => ({ kind: 'vote', self: { id: vy, name: 'Thảo Vy', roleId: 'villager' }, players: seats, round: 2 }) as never,
    post: () => {},
    vote: (_id, target) => ((ballot = target), true),
  };
  const room: BotRoom = { live: (fn) => fn(live), keep: (fn) => fn(live.minds), ask: async () => null, typing: () => {}, sleep: async () => {}, pace: () => 0, now: () => now, rng: () => 0, late: () => {} };
  await runTableJob(room, { at: 0, botId: vy, kind: 'pile', targets: [linh] } as TableJob);
  const line = table.jobs.find((j) => j.botId === vy && j.why?.t === 'voted');
  return { ballot, line };
}

test('a bot that has just spoken about its ballot stays; one that said it earlier moves only with a line', async () => {
  const fresh = await pile([{ ago: 3000, text: 'ừ vote ông, tui thấy cấn' }]);
  assert.equal(fresh.ballot, kiet);
  const older = await pile([{ ago: 30_000, text: 't vote Kiệt nha' }]);
  assert.equal(older.ballot, linh);
  assert.ok(older.line, 'the move is told');
  const shout = await pile([{ ago: 30_000, text: 'Kiệt nha mọi người', id: 'x_bot_rv_shout_1' }]);
  assert.ok(shout.line, 'a ready-made shout is a statement too');
  const quiet = await pile([{ ago: 3000, text: 'đêm qua im quá' }]);
  assert.equal(quiet.ballot, linh, 'small talk binds nothing');
});
