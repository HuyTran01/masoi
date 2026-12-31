// What a voting bot takes from what it heard: the point keeps its meaning, and only words about its own ballot move it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBotAiDecision, retold, type BotAiView } from '../game/botAi.ts';
import { newTable, tableDue, tableSync, type TableCtx } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { turn } from './talkRig.ts';

const NAMES = ['Cyan', 'Khánh Duy', 'Tuấn Kiệt', 'Thảo My', 'Đức Huy', 'Gia Bảo'];
const id = (name: string) => `p${NAMES.indexOf(name)}`;

test('a point retold with "mình" says whose it is, instead of being thrown away', () => {
  for (const [y, want] of [
    ['Cyan xin mọi người tin mình là dân thật', 'Cyan xin mọi người tin Cyan là dân thật'],
    ['Cyan nói treo mình là mất một dân', 'Cyan nói treo Cyan là mất một dân'],
    ['Kiệt bảo tụi mình đang hùa', 'Kiệt bảo mọi người đang hùa'],
    ['Cyan kêu ngồi một mình nên bị nghi', 'Cyan kêu ngồi một mình nên bị nghi'],
    ['Cyan bảo anh em đừng treo vội', 'Cyan bảo anh em đừng treo vội'],
    ['Cyan says I am a villager, hanging me costs my village', "Cyan says Cyan is a villager, hanging Cyan costs Cyan's village"],
  ]) assert.equal(retold(y, NAMES, 'Cyan', /^Cyan says/.test(y)), want);
  // a seat called My is not anybody's \"my\", and two names in a line keep their own clause
  const two = [...NAMES, 'My', 'Vy', 'Huy'];
  assert.equal(retold('My bảo đổi qua đổi lại vô lý', two, 'Cyan'), 'My bảo đổi qua đổi lại vô lý');
  assert.equal(retold('My says hanging me is my loss', two, 'Cyan', true), "My says hanging My is My's loss");
  assert.equal(retold('Huy thúc dồn phiếu sang Vy, Vy hỏi ai vote mình', two, 'Cyan'), 'Huy thúc dồn phiếu sang Vy, Vy hỏi ai vote Vy');
  assert.equal(retold('Huy bảo đừng vội, treo mình là phí', two, 'Cyan'), 'Huy bảo đừng vội, treo Huy là phí');
  assert.equal(retold('xin đừng treo t', NAMES, ''), '', 'nobody to name it after');
  const view: BotAiView = { kind: 'vote', lang: 'vi', round: 1, self: { id: 'p1', name: 'Khánh Duy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [], revote: { current: 'p0' }, hear: [{ id: 'p1', why: '' }], args: [{ from: 'Cyan', text: 'tin mình đi' }] };
  const got = parseBotAiDecision(view, '{"loai":"xin","trung":[],"y":"xin mọi người tin mình"}');
  assert.equal(got?.kind === 'hear' && got.y, 'xin mọi người tin Cyan');
});

/** A bot votes Cyan, hears `line`, its ballot is moved to `now` before it gets to think again. */
async function rethinks(line: string, speaker: string, now: string) {
  const t = newTable();
  const minds = emptyMinds();
  const votes = [{ voterId: id('Khánh Duy'), targetId: id('Cyan') }];
  const chat: TableCtx['chat'] = [];
  const seats = NAMES.map((name) => ({ id: id(name), name, alive: true, bot: name !== 'Cyan' }));
  let at = 1_000_000;
  const ctx = (): TableCtx => ({ now: at, matchKey: 'm', day: 1, phase: 'day_voting', endsAt: at + 40_000, seats, chat, dayStartedAt: 999_000, votes, minds, rng: () => 0.4, checks: () => undefined });
  tableSync(t, ctx());
  t.jobs = [];
  chat.push({ id: 'h_1', senderId: id(speaker), text: line, at });
  tableSync(t, ctx());
  votes[0].targetId = id(now);
  at += 8000;
  const job = tableDue(t, at).find((j) => j.kind === 'rethink' && j.botId === id('Khánh Duy'));
  assert.ok(job, 'a re-think was queued');
  let asked = 0;
  const live: LiveTable = {
    matchKey: 'm', day: 1, phase: 'day_voting', endsAt: at + 40_000, dayStartedAt: 0, minds, table: t, seats, votes, chat: [],
    view: (kind) => ({ kind, lang: 'vi', round: 1, self: { id: id('Khánh Duy'), name: 'Khánh Duy', roleId: 'villager' }, players: NAMES.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }) as BotAiView,
    checks: () => undefined, lean: () => undefined, post: () => {}, vote: () => true,
  };
  const room: BotRoom = { live: (fn) => fn(live), keep: (fn) => fn(live.minds), ask: async () => (asked++, null), typing: () => {}, sleep: () => Promise.resolve(), pace: () => 0, now: () => at, rng: () => 0.4, late: () => {} };
  await runTableJob(room, job);
  return asked;
}

test('a plea for one seat does not move a ballot that has since gone to another', async () => {
  assert.ok((await rethinks('t dân thật mà, tha t đi mn', 'Cyan', 'Cyan')) > 0, 'still on the one pleading');
  assert.equal(await rethinks('t dân thật mà, tha t đi mn', 'Cyan', 'Tuấn Kiệt'), 0);
  assert.ok((await rethinks('mọi người bỏ trắng đi', 'Cyan', 'Tuấn Kiệt')) > 0, 'a rally is for anybody');
});

test('the same one asking again in a phase is a push, whatever the words; a rules question or another asker is not', async () => {
  const table = newTable();
  const say = (asked: string, asker = 'Tèo') => turn({ who: 'Đức Huy', asker, asked, write: ['t thấy Vy sai sai thôi', 'hỏng biết, đoán đại á'], table, people: ['Tèo', 'Tũn'] });
  assert.equal((await say('ủa?')).asked[0].replyTo?.again, undefined);
  assert.equal((await say('t á?')).asked[0].replyTo?.again?.n, 1);
  assert.equal((await say('t á?', 'Tũn')).asked[0].replyTo?.again, undefined);
  table.voting = true;
  assert.equal((await say('t á?')).asked[0].replyTo?.again, undefined, 'a new phase');
});

// the lead's nine pairs: a second question is a push only when it presses, or says nothing of its own
test('a new question from the same one gets its own answer', async () => {
  for (const [first, second, push] of [
    ['Vy nghi ai vậy?', 'Vy thấy Khôi sao?', false],
    ['Vy vote ai?', 'Vy ăn cơm chưa?', false],
    ['Vy thấy hôm qua sao?', 'mà Vy chơi game này lâu chưa?', false],
    ['Vy ơi nghi ai?', 'sao hôm qua Vy bỏ trắng?', false],
    ['sao Vy vote t?', 'Vy có tin Khôi là Tiên Tri không, hả?', false],
    ['ủa?', 't á?', true],
    ['sao Vy vote t?', 'là sao?', true],
    ['sao Vy nghi t?', 'nghi chỗ nào?', true],
    ['sao Vy vote t?', 'ủa sao vote t?', true],
  ] as const) {
    const table = newTable();
    const go = (asked: string) => turn({ who: 'Thảo Vy', asker: 'Tèo', asked, write: ['t thấy Khôi né câu hỏi hoài', 'thì t linh cảm vậy đó'], table });
    await go(first);
    assert.equal(Boolean((await go(second)).asked[0].replyTo?.again), push, `${first} → ${second}`);
  }
});
