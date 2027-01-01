// A server just woken has not read the AI switch yet. That is not "off": nothing of the scripted table may speak or
// vote for a bot while it is read. A switch that never comes is given five seconds, then the table plays as with AI off.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { createAiService, DEFAULT_AI_SETTINGS } from './aiService.ts';
import { passGate } from './testGate.ts';
import type { BotAiView } from '../game/botAi.ts';

const flush = async () => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};
const SAID = 'ừ để coi';

/** The real AI service, its settings read `delay` ms late (never, when null); the model says one line and holds its ballot. */
function slowAi(delay: number | null) {
  const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, online: true, solo: true, provider: 'openai' as const, baseUrl: 'https://x/v1', model: 'm', dailyLimit: 0, perMatchLimit: 0, chatReplyLimit: 0 };
  return createAiService({
    source: {
      claim: (want: number) => (delay === null ? new Promise(() => {}) : new Promise((r) => setTimeout(() => r({ settings, granted: want }), delay))),
      reportError: () => {},
      reportTokens: () => {},
    } as never,
    fetchImpl: (async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ nghi: 'x', say: SAID, vote: 'giữ nguyên', book: 'x' }) } }] }), { status: 200 })) as typeof fetch,
  });
}

type Mgr = RealtimeRoomManager;
const quiet = { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: async (v: BotAiView) => (v.kind === 'chat' ? { kind: 'chat', quiet: true } : null) };

async function step(mgr: Mgr, code: string, seconds: number) {
  for (let i = 0; i < seconds; i++) {
    mock.timers.tick(1000);
    (mgr as any).markHere?.(code, 'u_a');
    mgr.tickRoom(code, Date.now());
    passGate(mgr, code);
    await flush();
  }
}

/** A match with the person a Wolf, played by a silent model until `ready`, then `fn` on mock time. */
async function match(ready: (m: any) => boolean, fn: (mgr: Mgr, code: string) => Promise<void>) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const real = Math.random;
  try {
    for (let seed = 1; seed < 60; seed++) {
      let s = seed * 7919;
      Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
      const mgr = new RealtimeRoomManager();
      const code = `C${seed}AAA`;
      mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 12, timerConfig: { nightActionSec: 25, dayDiscussSec: 60, dayVoteSec: 60 } });
      mgr.fillBots(code, 'u_a');
      mgr.botAi = createOnlineBotAi({ rooms: mgr, onChange() {}, paceMs: (ms) => ms, ai: quiet as never });
      assert.ok(mgr.startMatch(code, 'u_a').ok);
      const m = () => mgr.getMatchState(code)!;
      if (m().players.find((p) => p.id === 'u_a')!.roleId !== 'werewolf' || !m().players.some((p) => p.isBot && p.roleId === 'werewolf')) continue;
      for (let i = 0; i < 300 && !ready(m()); i++) await step(mgr, code, 1);
      if (!ready(m())) continue;
      return await fn(mgr, code);
    }
    assert.fail('no seed gets there');
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
}

/** The same match on a server just woken: new rooms, a new bot director, the settings still to be read. */
function wake(from: Mgr, code: string, delay: number | null) {
  const snap = structuredClone(from.exportSnapshot(code)!);
  const mgr = new RealtimeRoomManager();
  const ai = slowAi(delay);
  mgr.botAi = createOnlineBotAi({ rooms: mgr, onChange() {}, paceMs: () => 0, ai: ai as never });
  mgr.importAllSnapshots([snap]);
  mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }); // back on the line
  const seen = new Set(mgr.getRoom(code)!.chatMessages.map((c) => c.id));
  const botLines = () => mgr.getRoom(code)!.chatMessages.filter((c) => !seen.has(c.id) && !c.isSystem && c.senderId !== 'u_a');
  const say = (text: string, extra: object = {}) => mgr.postChat(code, { id: `w${seen.size}`, senderId: 'u_a', senderName: 'Cyan', text, timestamp: Date.now(), isSystem: false, isGhost: false, ...extra });
  return { mgr, ai, botLines, say };
}
const stock = (lines: Array<{ text: string }>) => lines.map((c) => c.text).filter((t) => t !== SAID);

test('woken while the village talks: no ready line, neither for what is typed at once', async () => {
  await match(
    (m) => m.phase === 'day_discussion' && !m.gate,
    async (from, code) => {
      const w = wake(from, code, 1500);
      w.say('ai là sói vậy mọi người');
      await step(w.mgr, code, 20);
      assert.deepEqual(stock(w.botLines()), []);
      assert.ok(w.botLines().length > 0, 'once the switch is read, the heads speak');
    },
  );
});

test('woken in the vote, a bot past its slot: no scripted ballot before its head was ever asked', async () => {
  await match(
    (m) => m.phase === 'day_voting' && !m.gate,
    async (from, code) => {
      const before = from.getMatchState(code)!;
      // slept through every slot: the alarm wakes it to cast them
      for (const e of before.botVotePlan ?? []) Object.assign(e, { at: Date.now() + 500, asked: false });
      const had = new Set(before.dayVotes.map((v) => v.voterId));
      assert.ok((before.botVotePlan?.length ?? 0) > 3, 'no bot left to vote');
      const w = wake(from, code, 1500);
      await step(w.mgr, code, 20);
      const m = w.mgr.getMatchState(code)!;
      assert.equal(m.phase, 'day_voting');
      assert.deepEqual(m.dayVotes.filter((v) => !had.has(v.voterId) && v.voterId !== 'u_a' && v.targetId), []);
    },
  );
});

test('woken in the vote with a pack Wolf standing elsewhere than the pack asks: nothing is said for it', async () => {
  await match(
    (m) => m.phase === 'day_voting' && !m.gate,
    async (from, code) => {
      const m = from.getMatchState(code)!;
      const wolf = m.players.find((p) => p.isBot && p.roleId === 'werewolf')!;
      const [a, b] = m.players.filter((p) => p.isAlive && p.roleId !== 'werewolf' && p.id !== 'u_a');
      // it had told the pack it would vote b, and its ballot is on a
      m.dayVotes = [{ voterId: wolf.id, targetId: a.id }];
      (from as any).rooms.get(code).chatMessages.push({ id: 'bot_wolf_word', senderId: wolf.id, senderName: wolf.name, text: `t vote ${b.name.replace(/^Bot |\s*\(.*\)/g, '')}`, timestamp: Date.now(), isSystem: false, isGhost: false, isWolf: true });
      const w = wake(from, code, 1500);
      // any ballot makes the engine look at the pack's words again
      assert.ok(w.mgr.castVote(code, 'u_a', b.id).ok);
      await step(w.mgr, code, 20);
      assert.deepEqual(stock(w.botLines()), []);
    },
  );
});

test('woken at night with the person in the pack: the channel gets no ready line', async () => {
  await match(
    (m) => m.phase === 'night' && !m.gate && m.nightSchedule[m.nightStepIndex]?.key === 'werewolf',
    async (from, code) => {
      const w = wake(from, code, 1500);
      w.say('cắn ai đây', { isWolf: true });
      await step(w.mgr, code, 15);
      assert.deepEqual(stock(w.botLines()), []);
      assert.ok(w.botLines().length > 0, 'once the switch is read, the heads speak');
    },
  );
});

test('woken with the person dead and typing to the ghosts: no ready line', async () => {
  await match(
    (m) => m.phase === 'day_discussion' && !m.gate,
    async (from, code) => {
      const m = from.getMatchState(code)!;
      m.players.find((p) => p.id === 'u_a')!.isAlive = false;
      m.players.find((p) => p.isBot && p.roleId !== 'werewolf')!.isAlive = false;
      const w = wake(from, code, 1500);
      w.say('buồn ghê chết sớm', { isGhost: true });
      await step(w.mgr, code, 15);
      assert.deepEqual(stock(w.botLines()), []);
      assert.ok(w.botLines().length > 0, 'once the switch is read, the heads speak');
    },
  );
});

test('woken as the match ends: no ready line at the reunion', async () => {
  await match(
    (m) => m.phase === 'day_discussion' && !m.gate,
    async (from, code) => {
      const m = from.getMatchState(code)!;
      Object.assign(m, { phase: 'game_over', phaseStartedAt: Date.now(), gameResult: { winner: 'villager', reason: 'x' } });
      const w = wake(from, code, 1500);
      w.say('ván này vui ghê');
      await step(w.mgr, code, 20);
      assert.deepEqual(stock(w.botLines()), []);
      assert.ok(w.botLines().length > 0, 'once the switch is read, the heads speak');
    },
  );
});

test('the settings dropped under a running table (another room\'s new match): the scripted table does not step in', async () => {
  await match(
    (m) => m.phase === 'day_discussion' && !m.gate,
    async (from, code) => {
      const w = wake(from, code, 1500);
      await step(w.mgr, code, 5);
      w.ai.invalidate(); // what poke() does for any room's new match, on a server that holds many
      w.say('ai là sói vậy mọi người');
      await step(w.mgr, code, 20);
      assert.deepEqual(stock(w.botLines()), []);
    },
  );
});

test('a switch that never comes does not stop the match: after five seconds it plays as with the AI off', async () => {
  await match(
    (m) => m.phase === 'day_discussion' && !m.gate,
    async (from, code) => {
      const w = wake(from, code, null);
      w.say('ai là sói vậy mọi người');
      await step(w.mgr, code, 4);
      assert.deepEqual(w.botLines(), [], 'nothing before the wait is over');
      await step(w.mgr, code, 25);
      assert.ok(w.botLines().length > 0, 'the table never spoke');
    },
  );
});
