// A person asking a bot that votes them why is answered in seconds, whatever ballots are queued to move.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import { asksWhyVote, newTable, tableDone, tableDue } from '../game/botTable.ts';
import type { BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const NAMES = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo My', 'Quốc Trung', 'Hải Đăng', 'Ngọc Ánh'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

/** A Solo vote with four bots on the person; the model takes 1.3 s a call. */
async function vote(seed: number) {
  const realFetch = globalThis.fetch;
  const realRandom = Math.random;
  let s = seed;
  Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 7 || i === 8 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const minds = emptyMinds();
  const messages: ChatMessage[] = [];
  const said: Array<{ at: number; by: string; id: string }> = [];
  const calls: Array<{ at: number; kind: string }> = [];
  // the ballot each answer to the person was written from, against the one held when it went out
  const wrote = new Map<string, string | undefined>();
  const stale: string[] = [];
  const holds = (id: string) => votes.find((v) => v.voterId === id)?.targetId;
  let votes = [1, 2, 3, 4].map((i) => ({ voterId: `p${i}`, targetId: 'p0' }));
  const started = Date.now();
  let n = 0;
  const table = createSoloTable({
    matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => 'day_voting', players: () => players, messages: () => messages,
    votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 45_000, minds: () => minds,
    post: (msg) => {
      messages.push(msg);
      said.push({ at: Date.now(), by: msg.senderId, id: msg.id });
      if (msg.id.startsWith('bot_reply') && wrote.has(msg.senderId) && wrote.get(msg.senderId) !== holds(msg.senderId)) stale.push(msg.senderId);
    },
    vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
    ask: async (view: BotAiView) => {
      calls.push({ at: Date.now(), kind: view.hear ? 'hear' : view.kind });
      if (view.replyTo && !view.replyTo.bot) wrote.set(view.self.id, holds(view.self.id));
      await new Promise((r) => setTimeout(r, 1300));
      if (view.hear) return { kind: 'hear', loai: 'ly', trung: [], y: 'nói có lý' } as never;
      return view.kind === 'chat' ? ({ kind: 'chat', vi: `chắc tại ${++n} thôi á`, en: `guess ${n}` } as never) : null;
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
  const type = (text: string) => {
    messages.push({ id: `h${messages.length}`, senderId: 'p0', senderName: NAMES[0], text, timestamp: Date.now() });
    return Date.now();
  };
  const done = () => {
    mock.timers.reset();
    Math.random = realRandom;
  };
  await wait(2000);
  return { wait, type, said, calls, minds, stale, votes: () => votes, done };
}

const LOOK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

test('asked why while three ballots queue to move, the bot asked still answers within 8 s', async () => {
  let checked = 0;
  for (const seed of LOOK) {
    const t = await vote(seed);
    try {
      // an argument that sends all four to think again: their moves queue six seconds apart
      t.type('vote Đức Huy đi, t dân mà, treo t phí lắm');
      await t.wait(5000);
      const holding = Object.keys({ ...t.minds.table!.busy, ...t.minds.table!.weighing });
      const waiting = holding.filter((id) => t.votes().find((v) => v.voterId === id)?.targetId === 'p0');
      if (waiting.length < 3) continue;
      checked++;
      const who = waiting.at(-1)!;
      const asked = t.type(`${NAMES[Number(who.slice(1))]} sao vote t`);
      await t.wait(8000);
      const answer = t.said.find((l) => l.at > asked && l.by === who);
      assert.ok(answer, `seed ${seed}: silence`);
    } finally {
      t.done();
    }
  }
  assert.ok(checked >= 2, `${checked} tables with three waiting`);
});

test('a bare question is answered without hearing anybody out; one that argues is answered first, then weighed', async () => {
  for (const seed of LOOK.slice(0, 3)) {
    const bare = await vote(seed);
    try {
      await bare.wait(6000);
      const asked = bare.type('Lan Anh sao vote t');
      await bare.wait(8000);
      assert.ok(bare.said.some((l) => l.by === 'p1' && l.at > asked && l.id.startsWith('bot_reply')), `seed ${seed}`);
      assert.deepEqual(bare.calls.filter((c) => c.kind === 'hear' && c.at >= asked), [], 'nothing to hear out');
    } finally {
      bare.done();
    }
    const both = await vote(seed);
    try {
      await both.wait(6000);
      const asked = both.type('Lan Anh sao vote t, t có làm gì đâu, treo t phí lắm');
      const reply = () => both.said.find((l) => l.by === 'p1' && l.at > asked && l.id.startsWith('bot_reply'));
      await both.wait(15_000);
      assert.ok(reply() && reply()!.at - asked <= 8000, `seed ${seed}: answered`);
      // when its re-think was started: after the answer had gone out
      assert.ok((both.minds.table!.rethought.p1 ?? 0) >= reply()!.at, `seed ${seed}: weighed after the answer`);
      assert.ok(both.calls.some((c) => c.kind === 'hear' && c.at >= asked), 'and heard out');
    } finally {
      both.done();
    }
  }
});

test('an answer to the person is never said from a ballot the bot has just left', async () => {
  for (const seed of LOOK) {
    for (const after of [250, 1000, 2000]) {
      const t = await vote(seed);
      try {
        t.type('vote Đức Huy đi, t dân mà, treo t phí lắm');
        await t.wait(after);
        for (const id of Object.keys(t.minds.table!.weighing ?? {}).slice(0, 1)) t.type(`${NAMES[Number(id.slice(1))]} sao vote t`);
        await t.wait(15_000);
        assert.deepEqual(t.stale, [], `seed ${seed}, asked ${after} ms into the re-think`);
      } finally {
        t.done();
      }
    }
  }
});

// asked and nothing else: answered, nothing to weigh. One word of its own and it is answered, then weighed.
const BARE = ['Lan Anh sao vote t', 'Lan Anh sao cũng vote t', 'ủa sao cũng vote t vậy', 'ủa vote t chi v ông', 'sao lại nghi t', 'ai vote t vậy', 'giải thích đi'];
const ARGUES = ['đoán mò mà vote t hả', 'vote bừa hả', 'sao vote t, t có nói gì đâu', 'có bằng chứng gì mà vote t', 'sao vote t, t dân mà', 'sao vote t, bỏ đi', 'sao vote t, bỏ phiếu lại đi', 'sao vote t, t vote đâu'];
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

test('a bare question about the ballot is only answered; one with anything of its own is answered and then weighed', async () => {
  const wrong: string[] = [];
  for (const [lines, weighs] of [[BARE, false], [ARGUES, true]] as const) {
    for (const line of lines.flatMap((l) => [l, plain(l)])) {
      const t = await vote(1);
      try {
        await t.wait(6000);
        const asked = t.type(line);
        await t.wait(20_000);
        const answered = t.said.some((l) => l.at > asked && l.at - asked <= 8000 && l.id.startsWith('bot_reply'));
        const weighed = t.calls.some((c) => c.kind === 'hear' && c.at >= asked);
        if (!answered || weighed !== weighs) wrong.push(`${line}: answered ${answered}, weighed ${weighed}`);
      } finally {
        t.done();
      }
    }
  }
  assert.deepEqual(wrong, []);
});

// "ha", "chi", "ai", "sao" in an everyday line ask nothing, and "t vote ông đâu" denies: weighed, and no reason read out
const NOT_ASKED = ['vote nhanh ha', 'không sao, vote đi', 'sao cũng được, vote đi', 'ai cũng vote t rồi', 't vote ông đâu'];

test('a line that asks nothing is weighed, not answered with the reason', async () => {
  const wrong: string[] = [];
  for (const line of NOT_ASKED.flatMap((l) => [l, plain(l)])) {
    assert.equal(asksWhyVote(line, ['Lan Anh']), false, line);
    const t = await vote(1);
    try {
      await t.wait(6000);
      const asked = t.type(line);
      await t.wait(20_000);
      if (!t.calls.some((c) => c.kind === 'hear' && c.at >= asked)) wrong.push(line);
    } finally {
      t.done();
    }
  }
  assert.deepEqual(wrong, []);
});

test('an answer to a person waits for the claim the same bot is still writing', () => {
  const t = newTable();
  const answer = { t: 'answer' as const, from: 'Cu Tèo', text: 'sao vote t', toMe: true, human: true, since: 0 };
  t.jobs.push({ at: 0, botId: 'p1', kind: 'claim' }, { at: 10, botId: 'p1', kind: 'talk', why: answer });
  assert.deepEqual(tableDue(t, 0).map((j) => j.kind), ['claim']);
  assert.deepEqual(tableDue(t, 100), [], 'one line at a time');
  tableDone(t, 'p1', 'claim');
  assert.deepEqual(tableDue(t, 100).map((j) => j.kind), ['talk']);
});
