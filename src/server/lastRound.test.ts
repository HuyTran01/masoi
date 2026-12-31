// What bot-cham's five whole matches and bot-doc's last report turned up.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildTalkPrompt } from '../game/botDayPrompt.ts';
import { doomedMate } from '../game/botMind.ts';
import { newTable, saysOf, tableDone, tableDue, tableNextAt, tablePending } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';
import { falseAccount, lineFault, looksIn, scriptedLine } from '../game/botVoice.ts';
import { personaOf } from '../game/botPersona.ts';
import type { BotAiView } from '../game/botAi.ts';

test('nobody alive "died last night", and a claimer\'s death is told only when it happened', () => {
  const truth = { names: ['Minh Khôi', 'Đức Anh', 'Cyan'], self: 'Cyan', voted: [], claimed: ['Minh Khôi'], dead: [] as string[] };
  for (const line of ['Khôi chết đêm nên tui tin Khôi thiệt', 'khai tiên tri rồi chết đêm là chắc rồi', 'Đức Anh bị cắn rồi mà']) assert.equal(falseAccount(line, truth), true, line);
  for (const line of ['đêm nay chắc tới t', 'nếu Khôi chết đêm thì tin', 'Khôi chết đêm nay cho coi', 'Khôi chưa chết đâu']) assert.equal(falseAccount(line, truth), false, line);
  assert.equal(falseAccount('Khôi chết đêm nên tui tin', { ...truth, dead: ['Minh Khôi'] }), false);

  const view = (dead?: string): BotAiView => ({
    kind: 'chat', lang: 'vi', round: 2, self: { id: 'a', name: 'Cyan', roleId: 'villager' }, chat: [],
    players: [{ id: 'a', name: 'Cyan', alive: true }, { id: 'b', name: 'Minh Khôi', alive: !dead }],
    pinned: [{ by: 'b', role: 'seer', wolves: ['a'], goods: [], day: 1, replies: [], ...(dead ? { dead } : {}) }],
  });
  assert.doesNotMatch(buildTalkPrompt(view()).user, /ngay đêm đó|một đứa láo/);
  assert.match(buildTalkPrompt(view('bị cắn chết ngay đêm đó')).user, /đã bị cắn chết ngay đêm đó nên gần như chắc là thật/);
});

test('a plea is a plea, a tail swear is filler, and only a question about how is a lesson', () => {
  for (const text of [
    'ơ sao lại t loz, t mới chơi lần đầu mà', 'ơ nam oan t quá t mới chơi lần đầu bt gì đâu', 'ơ minh oan t quá t mới chơi lần đầu k biết gì hết',
    'ơ minh cấn t hả t oan mà bro', 'ơ trâm nghi t vô cớ z loz t k phải sói đâu bro', 'ơ t nói gì giờ loz t k phải sói bro',
  ]) assert.equal(saysOf(text), 'clean', text);
  assert.equal(saysOf('lạ cái loz, biết chơi đâu mà nói gì'), 'rude');
  assert.equal(saysOf('ai dạy t chơi game cái, kb chơi'), 'learn');
  for (const text of ['chán quá loz', 't mới chơi lần đầu', 'sao vote t vl']) assert.notEqual(saysOf(text), 'rude', text);
  assert.equal(saysOf('t mới chơi lần đầu'), undefined);
});

test('a ready-made line, and a first-impression word, is heard once a match', () => {
  const persona = personaOf('Gia Bảo');
  const used: string[] = [];
  for (let i = 0; i < 40; i++) {
    const line = scriptedLine('ack', { persona, used, rng: () => (i % 10) / 10 }) as { vi: string; key?: string } | null;
    if (!line) break;
    assert.ok(!used.includes(line.key!), line.vi);
    used.push(line.key!);
  }
  assert.equal(used.length, 6);
  assert.equal(scriptedLine('ack', { persona, used }), null);
  assert.ok(scriptedLine('ack', { persona }));
  assert.deepEqual(looksIn('thấy Nam gian gian, mắt đảo như rang lạc'), ['look:gian', 'look:mắt đảo như rang lạc']);
  assert.equal(lineFault('ổng gian lắm', { recent: [], self: 'Cyan', spoke: [], looks: ['look:gian'] }), 'repeat');
  for (let i = 0; i < 20; i++) assert.doesNotMatch(scriptedLine('defend', { persona, onMe: false, rng: () => i / 20 }).vi, /phí phiếu|ai rủ đó|oan quá/i);
});

test('a mayor yet to vote can still tie, and a Wolf\'s second look holds no vote open', () => {
  const o = (votes: Array<[string, string]>, mayorId: string | null) => ({ me: 'w1', round: 1, pack: ['w1', 'w2'], votes: votes.map(([voterId, targetId]) => ({ voterId, targetId })), mayorId, living: 7 });
  const four: Array<[string, string]> = [['a', 'w2'], ['b', 'w2'], ['c', 'w2'], ['d', 'w2']];
  let went = 0;
  for (let round = 1; round <= 40; round++) if (doomedMate({ ...o(four, null), round })) went++;
  assert.ok(went > 0);
  for (let round = 1; round <= 40; round++) assert.equal(doomedMate({ ...o(four, 'e'), round }), undefined);

  const t = newTable();
  t.jobs = [{ at: 9e12, botId: 'w1', kind: 'pile', targets: ['w2'], again: true }];
  assert.equal(tablePending(t), false);
  t.jobs[0].again = undefined;
  assert.equal(tablePending(t), true);
});

test('a bot still on its morning thought answers a person at once, and starts nothing of its own', () => {
  const t = newTable();
  const answer = { at: 0, botId: 'a', kind: 'talk' as const, why: { t: 'answer' as const, from: 'Cyan', text: 'sao vote t', toMe: true, human: true } };
  t.jobs = [{ at: 0, botId: 'a', kind: 'think' }];
  assert.equal(tableDue(t, 1000).length, 1);
  t.jobs = [{ at: 0, botId: 'a', kind: 'talk', why: { t: 'chat' } }, answer];
  assert.deepEqual(tableDue(t, 2000).map((j) => j.why?.t), ['answer']);
  // the thought coming back frees nothing that is mid-line, and the line ending frees nothing that is thinking
  tableDone(t, 'a', 'think');
  t.jobs = [{ ...answer }];
  assert.equal(tableDue(t, 3000).length, 0);
  tableDone(t, 'a', 'talk');
  assert.equal(tableDue(t, 4000).length, 1);
});

test('a second question waits for the answer under way instead of waking the table every millisecond', () => {
  const t = newTable();
  t.key = 'k';
  t.nextTalk = 9e12;
  const answer = (botId: string) => ({ at: 0, botId, kind: 'talk' as const, why: { t: 'answer' as const, from: 'Cyan', text: 'sao vote t', toMe: true, human: true } });
  t.jobs = [answer('a')];
  assert.equal(tableDue(t, 1000).length, 1);
  t.jobs = [answer('b')];
  assert.equal(tableDue(t, 1001).length, 0);
  assert.ok(tableNextAt(t, 1001)! >= 2000);
});

test('no AI calls and no ready-made line left: a silent table does not spin in the first 20 seconds of a day', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const players = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `Người${i}`, avatar: '', roleId: i % 6 === 1 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    const started = Date.now();
    const table = createSoloTable({
      matchId: () => 1, round: () => 2, lang: () => 'vi', phase: () => 'day_discussion', players: () => players, messages: () => messages, votes: () => [],
      brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 90_000, minds: () => minds,
      post: (msg) => void messages.push(msg), vote: () => true, ask: async () => null, replyNth: () => 0, act: () => {},
      sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    // every line and look already heard, every call already spent
    const used = Object.assign([] as string[], { includes: () => true });
    const starts: Record<number, number> = {};
    let counted: object | undefined;
    for (let i = 0; i < 20_000 && Date.now() < started + 20_000; i++) {
      // the table is looked at again the moment a job ends, as it is when its own change wakes it
      for (let again = 0; again < 20; again++) {
        table.tick();
        const state = minds.table!;
        state.used = used;
        state.spent = 1e9;
        if (state.busy !== counted) {
          counted = state.busy = new Proxy(state.busy, { set: (o, k: string, v: number) => ((starts[Math.floor((v - started) / 1000)] = (starts[Math.floor((v - started) / 1000)] ?? 0) + 1), (o[k] = v), true) });
        }
        await flush();
      }
      const state = minds.table!;
      const next = tableNextAt(state, Date.now(), started + 90_000) ?? Date.now() + 500;
      mock.timers.tick(Math.max(1, Math.min(500, next - Date.now())));
      await flush();
    }
    assert.ok(Date.now() >= started + 20_000, `the clock only got ${Date.now() - started} ms far`);
    assert.ok(Math.max(0, ...Object.values(starts)) <= 5, JSON.stringify(starts));
  } finally {
    mock.timers.reset();
  }
});

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
