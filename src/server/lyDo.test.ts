// Asked why it votes somebody, a bot says the reason it holds, to them, and never that they are the quiet one.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { lineFault, toYou } from '../game/botVoice.ts';
import type { BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';

const NAMES = ['Lan Anh', 'Long', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo My', 'Quốc Trung'];
const REASON = 'Lan Anh làm bộ ngây thơ quá';
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

/** Bot p1 votes the person and holds `reason`; the model writes `drafts` in turn. Returns what p1 answered and what it was asked. */
async function asked(drafts: string[], question = 'sao vote t', reason = REASON, times = 1) {
  const realFetch = globalThis.fetch;
  const realRandom = Math.random;
  let seed = 7;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i > 5 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const minds = emptyMinds();
  const messages: ChatMessage[] = [];
  const said: string[] = [];
  const views: BotAiView[] = [];
  let votes = [{ voterId: 'p1', targetId: 'p0' }];
  const started = Date.now();
  const table = createSoloTable({
    matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => 'day_voting', players: () => players, messages: () => messages,
    votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 60_000, minds: () => minds,
    post: (msg) => (messages.push(msg), msg.senderId === 'p1' && msg.id.startsWith('bot_reply') && said.push(msg.text)),
    vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
    ask: async (view: BotAiView) => {
      if (view.self.id !== 'p1' || !view.replyTo) return null;
      views.push(view);
      const vi = drafts[Math.min(views.length, drafts.length) - 1];
      return { kind: 'chat', vi, en: vi } as never;
    },
    replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
  });
  const wait = async (ms: number) => {
    for (let t = 0; t < ms; t += 250) {
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
    }
  };
  try {
    await wait(1000);
    const mind = mindOf(minds, 'p1');
    Object.assign(mind, { day: 1, vote: { target: 'p0', why: reason, sure: 3 } });
    for (let i = 0; i < times; i++) {
      messages.push({ id: `h${i}`, senderId: 'p0', senderName: NAMES[0], text: question, timestamp: Date.now() });
      await wait(12_000);
    }
    return { said, views };
  } finally {
    mock.timers.reset();
    Math.random = realRandom;
  }
}

const shows = (said: string[], words: RegExp) => assert.match(said.join(' | ').toLowerCase(), words);

test('an answer with nothing of the reason held is asked for once more, then given the reason', async () => {
  for (const question of ['sao vote t', 'ủa vote t chi v']) {
    const second = await asked(['t vote ông, k đổi', 'thấy m ngây thơ kiểu giả'], question);
    assert.equal(second.views.length, 2, question);
    assert.equal(second.views[1].lack, REASON);
    shows(second.said, /ngây thơ kiểu giả/);
    const never = await asked(['k chắc', 't cấn m lắm đó'], question);
    assert.equal(never.views.length, 2, question);
    shows(never.said, /làm bộ ngây thơ/);
    assert.equal(never.said.length, 1);
  }
});

test('a person is never told they are the quiet one', async () => {
  const r = await asked(['m ít nói quá, t thấy lạ', 'tại m làm bộ ngây thơ']);
  assert.equal(r.views.length, 2);
  assert.doesNotMatch(r.said.join(' '), /ít nói/);
});

test('an answer that has the reason is said as written, and the person asking is spoken to, not about', async () => {
  const r = await asked(['tại Lan Anh làm bộ ngây thơ quá']);
  assert.equal(r.views.length, 1);
  assert.equal(r.said.length, 1);
  assert.doesNotMatch(r.said[0], /lan anh/i);
  shows(r.said, /làm bộ ngây thơ/);
  assert.equal(toYou('tại Lan Anh làm bộ ngây thơ quá', 'Lan Anh', 'm', NAMES), 'tại m làm bộ ngây thơ quá');
  assert.equal(toYou('ông Long cứ hỏi dồn t hoài', 'Long', 'm', NAMES), 'm cứ hỏi dồn t hoài');
  // "ông", "bà", "anh", "chị" say who they are, and a name says nothing about that: the name stays
  for (const goi of ['ông', 'bà', 'anh', 'chị', 'mn'])
    assert.equal(toYou('tại Lan Anh làm bộ ngây thơ', 'Lan Anh', goi, NAMES), 'tại Lan Anh làm bộ ngây thơ', goi);
  assert.equal(toYou('t nghi Lan Anh', 'Lan Anh', 'bạn', NAMES), 't nghi bạn');
  for (const line of ['Lan Anh ơi bình tĩnh', 'Lan Anh, t thấy lạ', 'thôi mà Lan Anh', 'Long lạ á'])
    assert.equal(toYou(line, 'Lan Anh', 'm', NAMES), line);
});

test('being quiet is never why a person is suspected', () => {
  const rules = { recent: [], self: 'Đức Huy', spoke: [], people: ['Lan Anh'] };
  for (const line of ['Lan Anh ít nói quá, nghi', 'Lan Anh cứ im im', 'nghi Lan Anh, im re à']) assert.equal(lineFault(line, rules), 'silence', line);
  assert.equal(lineFault('m ít nói, t thấy lạ', { ...rules, toPerson: true }), 'silence');
  assert.notEqual(lineFault('Khôi im re, t thấy lạ', rules), 'silence');
  assert.notEqual(lineFault('t ít nói chứ t dân', { ...rules, toPerson: true }), 'silence');
});

test('a held reason about their keeping quiet is not read to a person either', async () => {
  const r = await asked(['k chắc', 'k chắc'], 'sao vote t', 'Lan Anh im re từ nãy');
  assert.doesNotMatch(r.said.join(' '), /im re|ít nói|im im/);
});

test('asked a third time, the reason is not read out again', async () => {
  const r = await asked(['k chắc'], 'sao vote t', REASON, 3);
  assert.equal(r.said.length, 3, r.said.join(' | '));
  assert.ok(r.said[2] !== r.said[0] && r.said[2] !== r.said[1], r.said.join(' | '));
  assert.doesNotMatch(r.said[2], /ngây thơ/);
});
