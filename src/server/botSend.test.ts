// What a bot's head sends in the day: a ballot that comes with talk falls at once, and no line is sent twice.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import type { BotAiDecision, BotAiView } from '../game/botAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { ChatMessage, Player } from '../types/game.ts';

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

async function solo(phase: 'day_discussion' | 'day_voting', answer: (v: BotAiView) => BotAiDecision, fn: (t: Harness) => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const players = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    const votes: Array<{ voterId: string; targetId: string; at: number }> = [];
    const asked: string[] = [];
    const started = Date.now();
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 90_000, minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => (votes.push({ voterId, targetId, at: Date.now() }), true),
      ask: async (v: BotAiView) => (asked.push(v.self.id), answer(v)),
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    const run = async (seconds: number) => {
      for (let i = 0; i < seconds * 4; i++) {
        table.tick();
        await flush();
        mock.timers.tick(250);
        await flush();
      }
    };
    const say = (text: string) => void messages.push({ id: `h${messages.length}`, senderId: 'p0', senderName: 'Cu Tèo', text, timestamp: Date.now() });
    await fn({ messages, votes, asked, run, say, table });
  } finally {
    mock.timers.reset();
  }
}
type Harness = {
  messages: ChatMessage[];
  votes: Array<{ voterId: string; targetId: string; at: number }>;
  asked: string[];
  run: (seconds: number) => Promise<void>;
  say: (text: string) => void;
  table: ReturnType<typeof createSoloTable>;
};

test('a line that comes with a ballot: the ballot falls with the answer, the words follow, and it is not asked again', async () => {
  const LINE = 'ừ thì tui vote Cu Tèo đó, nói hoài mà không thấy ai chịu nghe hết trơn á';
  await solo('day_voting', (v) => (v.self.id === 'p1' ? { kind: 'chat', vi: LINE, en: LINE, vote: 'p0' } : { kind: 'chat', quiet: true }) as never, async (t) => {
    t.say('Lan Anh sao chưa vote?');
    for (let i = 0; i < 40 && !t.asked.includes('p1'); i++) await t.run(0.25);
    await t.run(0.25);
    assert.equal(t.votes.filter((v) => v.voterId === 'p1').length, 1, 'the ballot waits for the typing');
    assert.ok(!t.messages.some((m) => m.text === LINE), 'the line had already landed');
    // its own voting turn comes while it is still typing
    const before = t.asked.filter((x) => x === 'p1').length;
    void t.table.ballot('p1');
    await t.run(8);
    assert.equal(t.asked.filter((x) => x === 'p1').length, before, 'asked for a ballot it had cast');
    assert.equal(t.messages.filter((m) => m.text === LINE).length, 1);
    assert.equal(t.votes.filter((v) => v.voterId === 'p1').length, 1);
  });
});

test('a bot does not send the very line it already sent today', async () => {
  const LINE = 'ờ chết Phước hả, tui cũng mới biết nè';
  await solo('day_discussion', () => ({ kind: 'chat', vi: LINE, en: LINE }) as never, async (t) => {
    for (const q of ['Lan Anh biết gì chưa?', 'Lan Anh nói gì đi', 'Lan Anh đâu rồi?']) {
      t.say(q);
      await t.run(8);
    }
    const mine = t.messages.filter((m) => m.senderId === 'p1').map((m) => m.text);
    assert.ok(t.asked.filter((x) => x === 'p1').length > 1, 'it was asked only once');
    assert.deepEqual(mine, [LINE]);
  });
});
