// A reload or a server restart in the middle of a bot's thought: what a person or the count is still waiting for is
// asked again of the same bot at once.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { passGate } from './testGate.ts';
import { emptyMinds, dropLostCalls, type BotMinds } from '../game/botMind.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { ABSTAIN, type BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';

const flush = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};
const NAMES = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'];
const ANSWER = 'ừ t đây';
const never = () => new Promise<never>(() => {});

/** A Solo table of five with this model; `reload()` is a new tab on what the old one had saved. */
async function solo(phase: 'day_discussion' | 'day_voting', fn: (t: ReturnType<typeof tab> & { reload: (ask: Ask) => ReturnType<typeof tab> }) => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const saved = { minds: emptyMinds(), messages: [] as ChatMessage[], votes: [] as Array<{ voterId: string; targetId: string }>, phase, ends: Date.now() + (phase === 'day_voting' ? 8000 : 120_000), started: Date.now() };
    const first = tab(saved, () => never());
    await fn({
      ...first,
      reload(ask) {
        first.dead = true;
        const copy = JSON.parse(JSON.stringify(saved)) as typeof saved;
        dropLostCalls(copy.minds);
        return tab(copy, ask);
      },
    });
  } finally {
    mock.timers.reset();
  }
}
type Ask = (view: BotAiView) => Promise<unknown>;
function tab(state: { minds: BotMinds; messages: ChatMessage[]; votes: Array<{ voterId: string; targetId: string }>; phase: string; ends: number; started: number }, model: Ask) {
  const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const asked: string[] = [];
  let ask = model;
  const out = {
    state,
    asked,
    dead: false,
    model: (next: Ask) => (ask = next),
    say: (text: string) => state.messages.push({ id: `m${state.messages.length}`, senderId: 'p0', senderName: 'Cu Tèo', text, timestamp: Date.now() }),
    async run(seconds: number) {
      for (let t = 0; t < seconds * 4; t++) {
        if (!out.dead) table.tick();
        await flush();
        mock.timers.tick(250);
        await flush();
      }
    },
  };
  const table = createSoloTable({
    matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => state.phase as never, players: () => players, messages: () => state.messages,
    votes: () => state.votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => state.started, endsAt: () => state.ends, minds: () => state.minds,
    post: (msg) => void (out.dead || state.messages.push(msg)),
    vote: (voterId, targetId) => ((state.votes = [...state.votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
    ask: ((view: BotAiView) => (asked.push(view.self.id), ask(view))) as never,
    replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
  });
  return out;
}
const answers = (v: BotAiView) => Promise.resolve({ kind: 'chat', vi: v.turn?.from ? ANSWER : 'chuyện phiếm', en: 'x', ...(v.facts?.phase === 'day_voting' || v.turn?.why === 'last' ? { vote: 'p0' } : {}) });
const replies = (t: ReturnType<typeof tab>, id: string) => t.state.messages.filter((m) => m.senderId === id && m.text === ANSWER);

test('Solo: asked by name, reloaded while it thinks: that bot still answers, at once', async () => {
  await solo('day_discussion', async (t) => {
    t.say('Lan Anh sao im v');
    await t.run(3);
    assert.ok(t.asked.includes('p1'), 'Lan Anh was never asked');
    const next = t.reload(answers);
    await next.run(3);
    assert.equal(replies(next, 'p1').length, 1);
  });
});

test('Solo: reloaded while the answer is still being typed: it is asked again, once', async () => {
  await solo('day_discussion', async (t) => {
    t.model((v) => (v.self.id === 'p1' ? Promise.resolve({ kind: 'chat', vi: 'một câu trả lời dài thật là dài để gõ cho lâu nghe chưa', en: 'x' }) : never()));
    t.say('Lan Anh sao im v');
    await t.run(1);
    assert.ok(t.state.minds.talk!.typed?.length, 'nothing was being typed');
    const next = t.reload(answers);
    await next.run(3);
    assert.equal(replies(next, 'p1').length, 1);
  });
});

test('Solo: an answer that has landed is not asked for again', async () => {
  await solo('day_discussion', async (t) => {
    t.model((v) => (v.self.id === 'p1' ? answers(v) : never()));
    t.say('Lan Anh sao im v');
    await t.run(6);
    assert.equal(replies(t, 'p1').length, 1);
    const next = t.reload(answers);
    await next.run(3);
    assert.equal(replies(next, 'p1').length, 1);
  });
});

test('Solo: reloaded in the last turn of the vote: the ballots are still the heads\' own', async () => {
  await solo('day_voting', async (t) => {
    await t.run(2);
    const thinking = [...new Set(t.asked)];
    assert.ok(thinking.length, 'no bot was thinking about its ballot');
    const next = t.reload(answers);
    await next.run(4);
    for (const id of thinking) assert.equal(next.state.votes.find((v) => v.voterId === id)?.targetId, 'p0', id);
  });
});

// a bot that has said nothing all day may send a line with its ballot: a reload neither doubles it nor the ballot
const LINE = 't vote Tèo nha';
const votes = () => Promise.resolve({ kind: 'chat', vi: LINE, en: LINE, vote: 'p0' });
const linesOf = (t: ReturnType<typeof tab>, id: string) => t.state.messages.filter((m) => m.senderId === id && m.text === LINE).length;

test('Solo: reloaded while a quiet bot thinks about its ballot: one ballot, and still its one line', async () => {
  await solo('day_voting', async (t) => {
    await t.run(2);
    const thinking = [...new Set(t.asked)];
    assert.ok(thinking.length, 'no bot was thinking about its ballot');
    const next = t.reload(votes);
    await next.run(6);
    for (const id of thinking) {
      assert.deepEqual(next.state.votes.filter((v) => v.voterId === id).map((v) => v.targetId), ['p0'], id);
      assert.equal(next.asked.filter((x) => x === id).length, 1, `${id} asked again`);
      // its line goes only onto a free floor, and never twice
      assert.ok(linesOf(next, id) <= 1, id);
    }
    assert.ok(thinking.some((id) => linesOf(next, id) === 1), 'no line at all');
  });
});

test('Solo: reloaded while the line beside a ballot is still being typed: no second ballot, no second line', async () => {
  await solo('day_voting', async (t) => {
    t.model(votes);
    await t.run(0.5);
    const voted = t.state.votes.map((v) => v.voterId);
    assert.ok(voted.length, 'no ballot yet');
    assert.ok(voted.every((id) => linesOf(t, id) === 0), 'the lines had already landed');
    const again: string[] = [];
    const next = t.reload((v) => (v.turn?.why === 'vote' || v.turn?.why === 'last' ? (again.push(v.self.id), votes()) : votes()));
    await next.run(6);
    for (const id of voted) {
      assert.equal(next.state.votes.filter((v) => v.voterId === id).length, 1, id);
      assert.ok(!again.includes(id), `${id} asked for its ballot again`);
      assert.ok(linesOf(next, id) <= 1, id);
    }
  });
});

const short = (name: string) => name.replace(/^Bot |\s*\(.*\)/g, '');
type Mgr = RealtimeRoomManager;
const quiet = { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true };
const bots = (mgr: Mgr, decide: (v: BotAiView) => unknown) => createOnlineBotAi({ rooms: mgr, onChange() {}, paceMs: (ms) => ms, ai: { ...quiet, decide: async (v: BotAiView) => decide(v) } as never });
async function step(mgr: Mgr, code: string, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) {
    mock.timers.tick(500);
    (mgr as any).markHere?.(code, 'u_a');
    mgr.tickRoom(code, Date.now());
    passGate(mgr, code);
    await flush();
  }
}
/** An Online match of nine whose heads hang on `hang`, run until `ready`; then the server restarts. */
async function online(hang: (v: BotAiView) => boolean, ready: (m: any, hung: string[]) => boolean, fn: (next: Mgr, code: string, hung: string[], from: Mgr) => Promise<void>, before?: (mgr: Mgr, code: string) => void) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const real = Math.random;
  let s = 7 * 7919; // one deal: the person lives through the first night
  Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
  try {
    const mgr = new RealtimeRoomManager();
    const code = 'TLAAA';
    mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 9, timerConfig: { nightActionSec: 10, dayDiscussSec: 60, dayVoteSec: 40 } });
    mgr.fillBots(code, 'u_a');
    const hung: string[] = [];
    mgr.botAi = bots(mgr, (v) => (v.kind === 'chat' && v.turn && hang(v) ? (hung.push(v.self.id), never()) : v.kind === 'chat' ? { kind: 'chat', quiet: true } : null));
    assert.ok(mgr.startMatch(code, 'u_a').ok);
    const m = () => mgr.getMatchState(code)!;
    for (let i = 0; i < 400 && !(m().phase === 'day_discussion' && !m().gate); i++) await step(mgr, code, 0.5);
    assert.ok(m().players.find((p) => p.id === 'u_a')!.isAlive, 'this seed kills the person in the first night');
    before?.(mgr, code);
    for (let i = 0; i < 400 && !ready(m(), hung); i++) await step(mgr, code, 0.5);
    assert.ok(ready(m(), hung), 'the match never got there');
    const next = new RealtimeRoomManager();
    await fn(next, code, hung, mgr);
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
}
function restart(from: Mgr, next: Mgr, code: string, decide: (v: BotAiView) => unknown) {
  next.botAi = bots(next, decide);
  next.importAllSnapshots([structuredClone(from.exportSnapshot(code)!)]);
  next.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 });
}

test('Online: asked by name, the server restarts while the bot thinks: that bot still answers, at once', async () => {
  let asked = '';
  await online(
    (v) => v.turn?.why === 'line',
    (_m, hung) => hung.includes(asked),
    async (next, code, _hung, from) => {
      restart(from, next, code, (v) => (v.kind === 'chat' && v.turn ? { kind: 'chat', vi: v.turn.from ? ANSWER : 'ừm', en: 'x' } : null));
      await step(next, code, 4);
      assert.ok(next.getRoom(code)!.chatMessages.some((c) => c.senderId === asked && c.text === ANSWER), 'no answer');
    },
    (mgr, code) => {
      const bot = mgr.getMatchState(code)!.players.find((p) => p.isBot && p.isAlive)!;
      asked = bot.id;
      mgr.postChat(code, { id: 'q1', senderId: 'u_a', senderName: 'Cyan', text: `${short(bot.name)} sao im v`, timestamp: Date.now(), isSystem: false, isGhost: false });
    },
  );
});

test('Online: the server restarts while the ballots are being thought about: they are still the heads\' own', async () => {
  await online(
    (v) => v.turn?.why === 'vote' || v.turn?.why === 'last',
    (m, hung) => m.phase === 'day_voting' && hung.length >= 2,
    async (next, code, hung, from) => {
      restart(from, next, code, (v) => (v.kind !== 'chat' ? null : v.facts?.phase === 'day_voting' ? { kind: 'chat', quiet: true, vote: ABSTAIN } : { kind: 'chat', quiet: true }));
      await step(next, code, 10);
      const m = next.getMatchState(code)!;
      assert.equal(m.phase, 'day_voting');
      for (const id of new Set(hung)) assert.equal(m.dayVotes.find((v) => v.voterId === id)?.targetId, ABSTAIN, id);
    },
  );
});
