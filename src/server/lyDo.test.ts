// Asked why it votes somebody: the reason a bot holds is its own thought, and no code ever says it for it.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { emptyMinds, mindOf } from '../game/botMind.ts';
import { lineFault, toYou } from '../game/botVoice.ts';
import type { BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const NAMES = ['Lan Anh', 'Long', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo My', 'Quốc Trung'];
const REASON = 'Lan Anh làm bộ ngây thơ quá';
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

/** Bot p1 votes the person and holds `reason`; the model writes `drafts` in turn. Returns what p1 answered and what it was asked. */
async function asked(drafts: Array<string | null>, question = 'sao vote t', reason = REASON, role = 'villager') {
  const realFetch = globalThis.fetch;
  const realRandom = Math.random;
  let seed = 7;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i > 5 ? 'werewolf' : i === 1 ? role : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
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
      return (vi && { kind: 'chat', vi, en: vi }) as never;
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
    messages.push({ id: 'h0', senderId: 'p0', senderName: NAMES[0], text: question, timestamp: Date.now() });
    await wait(12_000);
    return { said, views };
  } finally {
    mock.timers.reset();
    Math.random = realRandom;
  }
}

const shows = (said: string[], words: RegExp) => assert.match(said.join(' | ').toLowerCase(), words);

test('a Seer that has not claimed is never made to say what it saw', async () => {
  const seen = 'soi ra Lan Anh là sói rồi';
  for (const draft of ['k chắc', 'ngờ thôi', null]) {
    const r = await asked([draft], 'sao vote t', seen, 'seer');
    assert.ok(r.said.length, String(draft));
    assert.doesNotMatch(r.said.join(' | '), /soi|sói/i, String(draft));
  }
});

test('the reason held stays a thought: the line written is the line said', async () => {
  const r = await asked(['k chắc']);
  assert.deepEqual(r.said, ['k chắc']);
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
  const you = (line: string, person: string, goi: string, xung = 't') => toYou(line, person, { goi, xung }, NAMES);
  // first in its clause the name just goes, whatever the seat calls people: nothing is guessed
  for (const goi of ['m', 'ông', 'bà', 'anh', 'chị', 'mn']) {
    assert.equal(you('tại Lan Anh làm bộ ngây thơ quá', 'Lan Anh', goi), 'tại làm bộ ngây thơ quá', goi);
    assert.equal(you('ông Long cứ hỏi dồn t hoài', 'Long', goi), 'cứ hỏi dồn t hoài', goi);
    assert.equal(you('ừ, bà Long né hoài', 'Long', goi), 'ừ, né hoài', goi);
  }
  // elsewhere it takes a word that guesses nothing
  for (const [goi, word] of [['m', 'm'], ['mày', 'mày'], ['cậu', 'cậu'], ['em', 'em'], ['ông', 'bạn'], ['bà', 'bạn'], ['anh', 'bạn'], ['mn', 'bạn']])
    assert.equal(you('t ngờ Lan Anh á', 'Lan Anh', goi), `t ngờ ${word} á`, goi);
  assert.equal(you('tại ngờ ngợ Long, giác quan mách vậy', 'Long', 'bà'), 'tại ngờ ngợ bạn, giác quan mách vậy');
  for (const xung of ['em', 'anh']) assert.equal(you('em ngờ Lan Anh á', 'Lan Anh', 'anh', xung), 'em ngờ Lan Anh á', xung);
  for (const line of ['Lan Anh ơi bình tĩnh', 'Lan Anh, t thấy lạ', 'thôi mà Lan Anh', 'thôi, Lan Anh', 'Long lạ á'])
    assert.equal(you(line, 'Lan Anh', 'm'), line);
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

// dropping the name changed who the line was about: it goes only where nothing else can be read into the gap
test('the name is dropped only where the line still says who it means, else it is said as "m" or "bạn"', () => {
  const names = ['Long', 'Kiệt', 'Lan Anh'];
  const lines: Array<[string, string]> = [
    ['Kiệt im, Long né hoài', 'Kiệt im, {y} né hoài'],
    ['Kiệt lạ, Long cũng lạ', 'Kiệt lạ, {y} cũng lạ'],
    ['t ngờ Kiệt, Long nữa', 't ngờ Kiệt, {y} nữa'],
    ['Long với Kiệt bênh nhau hoài', '{y} với Kiệt bênh nhau hoài'],
    ['tại Long là sói á', 'tại {y} là sói á'],
    ['Long hay Kiệt gì cũng lạ', '{y} hay Kiệt gì cũng lạ'],
    ['Long mà sói thì t chịu', '{y} mà sói thì t chịu'],
    ['t thấy Long làm bộ', 't thấy {y} làm bộ'],
  ];
  for (const [goi, y] of [['m', 'm'], ['ông', 'bạn']])
    for (const [line, said] of lines) assert.equal(toYou(line, 'Long', { goi, xung: 't' }, names), said.replace('{y}', y), `${goi}: ${line}`);
  for (const [line] of lines) assert.equal(toYou(line, 'Long', { goi: 'anh', xung: 'em' }, names), line, line);
  // a sentence of its own starts clean
  assert.equal(toYou('Kiệt im. Long né hoài', 'Long', { goi: 'ông', xung: 't' }, names), 'Kiệt im. né hoài');
});
