// Wolf pack night channel: only living wolves may see/send it; no prompt, packet or scripted bot outside the pack reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi, buildOnlineBotView } from './onlineBotAi.ts';
import { humanWolfWish } from './onlineMatchEngine.ts';
import { buildBotAiPrompt, sanitizeBotAiView, toViewChat, toWolfTalk, type BotAiView } from '../game/botAi.ts';
import { canSeeWolfChat, scriptedWolfReply } from '../game/chatChannels.ts';
import { extractChatVoteSignals } from '../game/autoGM.ts';
import type { Player } from '../types/game.ts';
import { startPast } from './testGate.ts';

// what is read here is the old scripted prompts; the brain's own are botBrain.test.ts
process.env.MASOI_BRAIN = 'old';

const MARK = 'WOLFMARK-7';
const settle = () => new Promise((r) => setTimeout(r, 8));

function fakeAi(on: boolean) {
  const pending: Array<{ view: BotAiView; resolve: (d: unknown) => void }> = [];
  return {
    pending,
    invalidate() {},
    noteFallback() {},
    peek: () => on as boolean | undefined,
    warm: () => Promise.resolve(),
    decide(view: BotAiView) {
      return new Promise<unknown>((resolve) => pending.push({ view, resolve }));
    },
  };
}

/** u_w = human wolf, u_v = human villager, bots: 1 wolf + seer + villager. */
function setup(on: boolean) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  const ai = fakeAi(on);
  const sent: RealtimeChatMessage[] = [];
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange: (_c, w) => w.chat && sent.push(w.chat) });
  const code = 'WOLF-CH';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 6, timerConfig: { nightActionSec: 10, dayDiscussSec: 15, dayVoteSec: 12 } });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  const [bw, bs, bv, bv2] = bots;
  const res = startPast(mgr, code, 'u_w', { now: 1_700_000_000_000, customRoles: { u_w: 'werewolf', u_v: 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager' } });
  assert.ok(res.ok);
  const m = () => mgr.getMatchState(code)!;
  const say = (id: string, text: string, extra: Partial<RealtimeChatMessage> = { isWolf: true }, sender = 'u_w') =>
    mgr.postChat(code, { id, senderId: sender, senderName: sender, text, timestamp: m().phaseStartedAt + 10, ...extra });
  return { mgr, ai, code, m, say, bots, bw, bs, bv, sent };
}

test('server rejects wolf-channel posts from non-wolves, dead wolves and outside a match', () => {
  const { m, say } = setup(false);
  assert.equal(m().phase, 'night');
  assert.equal(say('a1', MARK, { isWolf: true }, 'u_v').ok, false, 'villager cannot post in wolf channel');
  assert.equal(say('a2', MARK, { isWolf: false }).ok, false, 'night main chat stays closed even for wolves');
  assert.equal(say('a3', MARK).ok, true);
  m().phase = 'day_discussion';
  assert.equal(say('a4', MARK).ok, true, 'and stays open by day');
  m().phase = 'night';
  m().players.find((p) => p.id === 'u_w')!.isAlive = false;
  assert.ok(say('a5', MARK).ok, 'dead wolf: accepted only as a ghost line (see ghostChannel.test)');
  const lobby = new RealtimeRoomManager();
  lobby.createOrJoinRoom('LOB-1', { id: 'x', name: 'X', avatar: '🙂', elo: 1500 });
  assert.equal(lobby.postChat('LOB-1', { id: 'l1', senderId: 'x', senderName: 'X', text: MARK, timestamp: 1, isWolf: true }).ok, false);
});

test('snapshots (room:state / reconnect / HTTP) carry the mark only for living wolves', () => {
  const { mgr, say, code, m, bw } = setup(false);
  assert.ok(say('b1', `${MARK} giết ai đây?`).ok);
  const has = (id: string | null) => mgr.getSanitizedRoomForUser(code, id)!.chatMessages.some((c) => c.text.includes(MARK));
  assert.equal(has('u_w'), true);
  assert.equal(has(bw), true, 'packmate (bot) sees it');
  assert.equal(has('u_v'), false);
  assert.equal(has('nobody'), false, 'unknown/spectator socket');
  assert.equal(has(null), false);
  // ghosts do not read the pack channel, and neither does anyone after the wolf dies or the match ends
  m().players.find((p) => p.id === 'u_v')!.isAlive = false;
  assert.equal(has('u_v'), false, 'dead villager (ghost)');
  m().players.find((p) => p.id === 'u_w')!.isAlive = false;
  assert.equal(has('u_w'), false, 'dead wolf');
  m().players.find((p) => p.id === 'u_w')!.isAlive = true;
  m().phase = 'game_over';
  assert.equal(has('u_v'), false, 'game over does not reveal the pack chat');
});

test('every non-wolf bot view/prompt (day, vote, night, all roles) is free of the mark', () => {
  const { mgr, say, code, m } = setup(false);
  say('c1', `${MARK} giết ai đây?`);
  const room = { chatMessages: mgr.getRoom(code)!.chatMessages };
  for (const bot of m().players.filter((p) => p.isBot)) {
    const wolf = canSeeWolfChat(bot);
    for (const kind of ['chat', 'vote', 'night'] as const) {
      for (const step of kind === 'night' ? (['werewolf', 'seer'] as const) : [undefined]) {
        const view = buildOnlineBotView(kind, room, m(), bot, step);
        const p = buildBotAiPrompt(view);
        const text = JSON.stringify(view) + p.system + p.user;
        if (!(wolf && step === 'werewolf')) assert.ok(!text.includes(MARK), `${bot.roleId}/${kind}/${step} leaked`);
        else assert.ok(text.includes(MARK), 'a wolf decision does hear its pack');
      }
    }
  }
  assert.ok(!JSON.stringify(toViewChat(room.chatMessages)).includes(MARK));
});

test('server-side sanitizeBotAiView drops wolfTalk/wolfChannel for non-wolves and day chat views', () => {
  const base = (roleId: string, extra: object) => ({
    kind: 'chat', lang: 'vi', round: 1, self: { id: 'a', roleId },
    players: [{ id: 'a', name: 'A', alive: true }, { id: 'b', name: 'B', alive: true }],
    wolfTalk: [{ from: 'B', text: MARK }], ...extra,
  });
  assert.equal(sanitizeBotAiView(base('seer', { wolfChannel: true }))!.wolfTalk, undefined);
  assert.equal(sanitizeBotAiView(base('seer', { wolfChannel: true }))!.wolfChannel, undefined);
  assert.equal(sanitizeBotAiView(base('werewolf', {}))!.wolfTalk, undefined, 'wolf day chat view never carries pack talk');
  const ok = sanitizeBotAiView(base('werewolf', { wolfChannel: true, pack: ['a'] }))!;
  assert.equal(ok.wolfTalk?.[0].text, MARK);
  assert.match(buildBotAiPrompt(ok).user, /kênh chat riêng|private chat/i);
});

test('wolf bot day prompt carries nothing of the pack chat, not even that it exists', () => {
  const { mgr, say, code, m, bw } = setup(false);
  say('d1', `${MARK} cắn ai?`);
  m().phase = 'day_discussion';
  const room = { chatMessages: mgr.getRoom(code)!.chatMessages };
  const bot = m().players.find((p) => p.id === bw)!;
  const p = buildBotAiPrompt(buildOnlineBotView('chat', room, m(), bot));
  assert.doesNotMatch(p.user, /wolf pack|allies|private chat/);
  assert.ok(!p.user.includes(MARK));
});

test('scripted bots never read the wolf channel (no accusing the speaker)', () => {
  const ps = [
    { id: 'a', name: 'An', isAlive: true, roleId: 'werewolf' },
    { id: 'b', name: 'Binh', isAlive: true, roleId: 'villager' },
    { id: 'c', name: 'Chi', isAlive: true, roleId: 'villager' },
  ] as Player[];
  const msgs = [{ id: 'm1', senderId: 'a', text: 'Binh đáng ngờ, vote Binh, treo cổ Binh', isWolf: true }];
  const s = extractChatVoteSignals(msgs, ps);
  assert.deepEqual(s.suspectsByVoter, {});
  assert.ok(s.silentPlayerIds.includes('a'), 'the wolf-channel line does not count as public speech either');
  assert.equal(Object.keys(extractChatVoteSignals(msgs.map((m) => ({ ...m, isWolf: false })), ps).suspectsByVoter).length, 1, 'control: same text in public chat IS read');
});

test('bot wolves answer the human wolf in the pack channel (AI on): audience = wolves only', async () => {
  const { mgr, ai, say, code, sent, bw } = setup(true);
  assert.ok(say('e1', `${MARK} giết ai đây?`).ok);
  await settle();
  const calls = ai.pending.filter((p) => p.view.wolfChannel);
  assert.equal(calls.length, 1, 'only one living bot wolf exists');
  assert.equal(calls[0].view.self.id, bw);
  assert.equal(calls[0].view.wolfTalk?.[0].text.includes(MARK), true);
  calls[0].resolve({ kind: 'chat', vi: 'Cắn Vera đi, nó hay nói.', en: 'Bite Vera.' });
  await new Promise((r) => setTimeout(r, 30));
  const reply = mgr.getRoom(code)!.chatMessages.find((c) => c.senderId === bw && c.isWolf);
  assert.ok(reply, 'bot wolf replied in the wolf channel');
  assert.equal(reply!.isGhost, false);
  assert.ok(sent.some((c) => c.id === reply!.id && c.isWolf), 'broadcast hook gets a wolf-flagged message');
  assert.equal(mgr.getSanitizedRoomForUser(code, 'u_v')!.chatMessages.some((c) => c.id === reply!.id), false);
  assert.equal(mgr.getSanitizedRoomForUser(code, 'u_w')!.chatMessages.some((c) => c.id === reply!.id), true);
});

test('AI off or failing: bot wolf answers with a scripted line (still inside the pack channel)', async () => {
  const off = setup(false);
  off.say('f1', `${MARK} giết ai đây?`);
  await new Promise((r) => setTimeout(r, 3600));
  const r1 = off.mgr.getRoom(off.code)!.chatMessages.find((c) => c.senderId === off.bw && c.isWolf);
  assert.ok(r1 && r1.text.length > 5, 'scripted reply posted');
  assert.equal(off.mgr.getSanitizedRoomForUser(off.code, 'u_v')!.chatMessages.some((c) => c.senderId === off.bw && c.isWolf), false);
  const fail = setup(true);
  fail.say('f2', `${MARK} cắn ai?`);
  await settle();
  fail.ai.pending.find((p) => p.view.wolfChannel)!.resolve(null);
  await new Promise((r) => setTimeout(r, 3600));
  assert.ok(fail.mgr.getRoom(fail.code)!.chatMessages.some((c) => c.senderId === fail.bw && c.isWolf), 'LLM failure falls back to the script');
});

test('scripted reply agrees with a named victim; a human wolf wish steers bot wolves; packmates are never victims', () => {
  const { m, mgr, code, say } = setup(false);
  const vera = m().players.find((p) => p.id === 'u_v')!;
  const r = scriptedWolfReply(`cắn ${vera.name} đi`, m().players, null, () => 0);
  assert.ok(r.vi.includes(vera.name) && r.en.includes(vera.name));
  say('g1', `cắn ${vera.name} nhé`);
  assert.equal(humanWolfWish(m(), mgr.getRoom(code)!.chatMessages).target, 'u_v');
  const packmate = m().players.find((p) => p.id !== 'u_w' && p.roleId === 'werewolf')!;
  assert.equal(scriptedWolfReply(`cắn ${packmate.name}`, m().players, null, () => 0).vi.includes(`cắn ${packmate.name}`), false);
});

test('toWolfTalk only returns wolf-flagged lines', () => {
  const t = toWolfTalk([{ senderId: 'a', senderName: 'A', text: 'x' }, { senderId: 'b', senderName: 'B (Bot)', text: MARK, isWolf: true }]);
  assert.deepEqual(t, [{ from: 'B', text: MARK, by: 'b' }]);
});

test('WS fan-out: wolf chat frames go to living wolves only; room:state / reconnect snapshots never carry the mark to others', async () => {
  const { MemoryStateStore } = await import('./stateStore.ts');
  const { createRealtimeCore, WS_OPEN } = await import('./realtimeCore.ts');
  const core = createRealtimeCore({ store: new MemoryStateStore(), disableRateLimits: true, noSnapshotTimer: true });
  await core.ready;
  const mk = (id: string) => {
    const sent: Array<Record<string, any>> = [];
    const sock = { readyState: WS_OPEN, send: (raw: string) => sent.push(JSON.parse(raw)), close() {} };
    const h = core.onConnection(sock as never, '127.0.0.1');
    return { id, sent, h };
  };
  const cs = ['w1', 'w2', 'v1', 'g1'].map(mk);
  const [w1, w2, v1, g1] = cs;
  for (const c of cs) {
    await c.h.onMessage(JSON.stringify({ type: 'room:join', code: 'WSWOLF', user: { id: c.id, name: c.id }, villageSize: 4 }));
  }
  assert.ok(startPast(core.roomManager, 'WSWOLF', 'w1', { now: Date.now(), customRoles: { w1: 'werewolf', w2: 'werewolf', v1: 'villager', g1: 'seer' } }).ok);
  const match = core.roomManager.getMatchState('WSWOLF')!;
  match.players.find((p) => p.id === 'g1')!.isAlive = false;
  for (const c of cs) c.sent.length = 0;

  await w1.h.onMessage(JSON.stringify({ type: 'room:chat', code: 'WSWOLF', message: { id: 'wc1', text: `${MARK} giết ai đây?`, isWolf: true } }));
  const got = (c: typeof w1) => c.sent.filter((m) => m.type === 'room:chat' && String(m.message?.text).includes(MARK));
  assert.equal(got(w1).length, 1, 'sender echo');
  assert.equal(got(w2).length, 1, 'packmate');
  assert.equal(v1.sent.length, 0, 'sleeping villager gets ZERO frames');
  assert.equal(g1.sent.length, 0, 'ghost gets ZERO frames (pack channel is wolves only)');

  // a villager forging isWolf gets an error and nobody hears anything
  for (const c of cs) c.sent.length = 0;
  await v1.h.onMessage(JSON.stringify({ type: 'room:chat', code: 'WSWOLF', message: { id: 'wc2', text: `${MARK} fake`, isWolf: true } }));
  assert.ok(v1.sent.some((m) => m.type === 'error'));
  assert.equal(cs.filter((c) => c !== v1).every((c) => c.sent.length === 0), true);

  // dawn: room:state / match_started / reconnect snapshots reach everyone; only the wolves may contain the mark
  match.phase = 'day_discussion';
  for (const c of cs) c.sent.length = 0;
  await w1.h.onMessage(JSON.stringify({ type: 'room:chat', code: 'WSWOLF', message: { id: 'wc3', text: 'main chat by day' } }));
  assert.equal(got(v1).length + got(g1).length, 0);
  const secret = (id: string) => core.roomManager.getOrIssuePlayerSecret('WSWOLF', id);
  const rejoin = mk('v1');
  await rejoin.h.onMessage(JSON.stringify({ type: 'room:join', code: 'WSWOLF', user: { id: 'v1', name: 'v1' }, villageSize: 4, playerSecret: secret('v1') }));
  const raw = JSON.stringify(rejoin.sent);
  assert.ok(raw.includes('room:state') || raw.includes('room:joined'));
  assert.equal(raw.includes(MARK), false, 'reconnect of a non-wolf never carries the mark');
  const wRejoin = mk('w2');
  await wRejoin.h.onMessage(JSON.stringify({ type: 'room:join', code: 'WSWOLF', user: { id: 'w2', name: 'w2' }, villageSize: 4, playerSecret: secret('w2') }));
  assert.ok(JSON.stringify(wRejoin.sent).includes(MARK), 'control: a wolf reconnect still gets its pack history');
  core.closeAll();
});

test('pack and ghost talk never pushes a line out of what somebody outside them is served', () => {
  const served = (hidden: number) => {
    const { mgr, code, m, say, bv } = setup(false);
    m().phase = 'day_discussion';
    m().players.find((p) => p.id === bv)!.isAlive = false; // a ghost to talk
    const inner = mgr as never as { rooms: Map<string, unknown>; createBridge(r: unknown): { appendChat(c: RealtimeChatMessage): void } };
    const bridge = inner.createBridge(inner.rooms.get(code));
    bridge.appendChat({ id: 'sys', senderId: 'sys', senderName: 'GM', text: 'dawn', timestamp: 1, isSystem: true });
    for (let i = 0; i < 118; i++) assert.ok(say(`v${i}`, `làng ${i}`, {}, 'u_v').ok);
    bridge.appendChat({ id: 'bot', senderId: bv, senderName: 'Bot', text: 'ừ', timestamp: 2 });
    for (let i = 0; i < hidden; i++) {
      assert.ok(say(`w${i}`, `bầy ${i}`).ok);
      assert.ok(say(`g${i}`, `ma ${i}`, { isGhost: true }, bv).ok);
      bridge.appendChat({ id: `wb${i}`, senderId: 'bot_x', senderName: 'Bot', text: 'ừ', timestamp: 3, isWolf: true });
    }
    const back = new RealtimeRoomManager();
    back.importSnapshot(mgr.exportSnapshot(code)!);
    const ids = (from: RealtimeRoomManager, viewer: string) => from.getSanitizedRoomForUser(code, viewer)!.chatMessages.map((c) => c.id);
    const main = (viewer: string) => [ids(mgr, viewer), ids(back, viewer)];
    const living = main('u_v');
    m().players.find((p) => p.id === 'u_v')!.isAlive = false;
    return { living, mgr, ids };
  };
  const quiet = served(0);
  const busy = served(200);
  assert.equal(quiet.living[0].length, 120);
  assert.deepEqual(busy.living, quiet.living);
  // a dead villager reads the village and the ghosts, never the pack: same village list, ghosts capped on their own
  const dead = busy.ids(busy.mgr, 'u_v');
  assert.deepEqual(dead.filter((id) => !id.startsWith('g')), quiet.living[0]);
  assert.deepEqual(dead.filter((id) => id.startsWith('g')), Array.from({ length: 120 }, (_, i) => `g${80 + i}`));
  // the pack keeps its own last 120, in the order they were said
  const wolf = busy.ids(busy.mgr, 'u_w').filter((id) => id.startsWith('w'));
  assert.equal(wolf.length, 120);
  assert.deepEqual(wolf.slice(-2), ['w199', 'wb199']);
});
