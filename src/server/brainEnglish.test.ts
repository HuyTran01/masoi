// An English table is played by the same heads as a Vietnamese one: the one prompt, told to type in English. No turn
// falls back on the scripted prompts and no prepared line reaches the chat.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { buildSoloView, refreshSoloAi } from '../game/soloAi.ts';
import { ABSTAIN, buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

const ROLES: RoleId[] = ['werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'hunter', 'villager', 'villager', 'villager'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
/** Every question put to the model, and an answer whose line can be told from anything prepared. */
function model() {
  const asked: Array<{ system: string; user: string }> = [];
  const answer = () => JSON.stringify({ nghi: 'thử', say: `line ${asked.length}`, vote: 'blank', book: 'sổ' });
  return { asked, answer };
}
const brainOnly = (asked: Array<{ system: string; user: string }>) => {
  for (const p of asked) {
    assert.match(p.system, /^Bạn là một người thật đang chơi Ma Sói/, p.user.slice(-200));
    assert.match(p.user, /Bàn này nói tiếng Anh/);
    assert.match(p.user, /Ma Sói \(tiếng Anh: Werewolf\)/);
    assert.match(p.user, /How you type: /);
    assert.doesNotMatch(p.user, /Bạn hay xưng/);
    // no Vietnamese way of addressing, and the short length holds in English too
    assert.doesNotMatch(p.user, /gọi người khác/);
    assert.match(p.user, /thường 3 tới 10 từ/);
  }
};
const prepared = (lines: Array<{ text: string; textEn?: string }>) => lines.filter((c) => !/^line \d+$/.test(c.text) || (c.textEn && !/^line \d+$/.test(c.textEn))).map((c) => c.text);

test('Online, an English room: only the heads are asked, only their words reach the chat', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const realFetch = globalThis.fetch;
  try {
    const m_ = model();
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const [system, user] = (JSON.parse(String(init?.body)).messages as Array<{ content: string }>).map((x) => x.content);
      m_.asked.push({ system, user });
      return new Response(JSON.stringify({ choices: [{ message: { content: m_.answer() } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', dailyLimit: 100000, netDailyLimit: 100000, perMatchLimit: 2000 });
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true });
    await core.ready;
    const rm = core.roomManager as any;
    const code = 'ENG';
    const h = core.onConnection({ readyState: WS_OPEN, close() {}, send() {} } as any, '10.0.0.2');
    const send = async (o: object) => {
      await h.onMessage(JSON.stringify({ code, ...o }));
      await flush();
    };
    await send({ type: 'room:join', user: { id: 'me', name: 'Tom' }, villageSize: 10, lang: 'en' });
    await send({ type: 'room:fill_bots' });
    const bots: Array<{ id: string; name: string }> = rm.getRoom(code).participants.filter((p: any) => p.id !== 'me');
    const res = rm.startMatch(code, 'me', { now: Date.now(), customRoles: { me: 'villager', ...Object.fromEntries(bots.map((b, i) => [b.id, ROLES[i]])) }, timerConfig: { nightActionSec: 10, dayDiscussSec: 40, dayVoteSec: 30 } });
    assert.ok(res.ok, res.error);
    const match = () => rm.getMatchState(code);
    let typed = 0;
    for (let t = 0; t < 6000; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
      const st = match();
      if (st.phase === 'game_over' || st.round === 3) break;
      st.players.find((p: any) => p.id === 'me').isAlive = true;
      if (st.phase === 'day_discussion' && typed < st.round) {
        typed = st.round;
        await send({ type: 'room:chat', message: { text: `${plainOf(bots[3].name)} why are you so quiet? say something` } });
      }
      if (st.gate && t % 4 === 0) await send({ type: 'room:gate_ready', gate: st.gate.kind, round: st.round });
    }
    assert.ok(match().round >= 2, `${match().phase} ${match().round}`);
    brainOnly(m_.asked);
    assert.ok(m_.asked.length > 20, `${m_.asked.length} questions`);
    const said = (rm.getRoom(code).chatMessages as ChatMessage[]).filter((c) => !c.isSystem && c.senderId !== 'me');
    assert.ok(said.length > 5, `${said.length} lines`);
    assert.deepEqual(prepared(said), []);
    core.closeAll();
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
});
const plainOf = (n: string) => n.replace(/ \(Bot\)$/, '');

test('Solo, an English table: only the heads are asked, only their words reach the chat', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const m_ = model();
    const names = 'Tom|Lan Anh|Đức Huy|Minh Khôi|Bảo Trâm|Gia Bảo|Thảo My|Quốc Trung|Hải Đăng|Ngọc Ánh'.split('|');
    const players = names.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i ? ROLES[i - 1] : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase = 'day_discussion';
    const started = Date.now();
    let ends = started + 40_000;
    const ask = async (raw: BotAiView) => {
      const view = sanitizeBotAiView(JSON.parse(JSON.stringify(raw)))!;
      const p = buildBotAiPrompt(view);
      m_.asked.push(p);
      return parseBotAiDecision(view, m_.answer());
    };
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'en', phase: () => phase as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => ends, minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      ask, replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (let t = 0; t < 280; t++) {
      if (t === 40) messages.push({ id: 'h1', senderId: 'p0', senderName: 'Tom', text: 'Lan Anh why so quiet? say something', timestamp: Date.now() });
      if (t === 60) table.ask('p4', { t: 'hit', from: 'Tom', prop: 'tomato' }, 0);
      if (t === 160) (phase = 'day_voting'), (ends = Date.now() + 30_000);
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
    }
    // a night turn and the pack's channel, as App.tsx asks them
    await ask(buildSoloView('night', { lang: 'en', round: 1, bot: players[1], players, messages }, 'werewolf'));
    const pack = buildSoloView('chat', { lang: 'en', round: 1, bot: players[1], players, messages });
    pack.wolfChannel = true;
    await ask(pack);
    brainOnly(m_.asked);
    assert.ok(m_.asked.some((p) => /Tom vừa ném cà chua vào bạn/.test(p.user.replace(/[«»]/g, ''))), 'the tomato reached no head');
    const said = messages.filter((c) => c.senderId !== 'p0');
    assert.ok(said.length > 3, `${said.length} lines`);
    assert.deepEqual(prepared(said), []);
    // the ballot is read in English too
    const voting = buildSoloView('chat', { lang: 'en', round: 1, bot: players[3], players, messages, phase: 'day_voting' });
    voting.turn = { why: 'vote' };
    for (const vote of ['blank', 'abstain']) assert.equal((parseBotAiDecision(voting, JSON.stringify({ vote })) as { vote?: string }).vote, ABSTAIN, vote);
    assert.equal((parseBotAiDecision(voting, JSON.stringify({ vote: 'keep' })) as { vote?: string }).vote, undefined);
  } finally {
    mock.timers.reset();
  }
});
