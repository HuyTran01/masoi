// Ghost channel: dead-only. Matrix sender x recipient x channel x phase, bots answer ghosts (AI on/off), prompts stay isolated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi, buildOnlineBotView, buildOnlineGhostView } from './onlineBotAi.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, toViewChat, toWolfTalk, type BotAiView } from '../game/botAi.ts';
import { GHOST_REPLIERS, canSeeGhostChat, canSeeWolfChat, filterGhostChat, filterWolfChat, scriptedGhostReply } from '../game/chatChannels.ts';
import { startPast } from './testGate.ts';

const MARK = 'GHOSTMARK-9';
const settle = (ms = 8) => new Promise((r) => setTimeout(r, ms));
/** A busy machine takes its time: wait for the thing itself, not for a fixed number of milliseconds. */
const until = async (done: () => boolean, max = 2000) => {
  for (const end = Date.now() + max; !done() && Date.now() < end; ) await settle();
};

function fakeAi(on: boolean) {
  const pending: Array<{ view: BotAiView; resolve: (d: unknown) => void }> = [];
  return {
    pending, invalidate() {}, noteFallback() {}, peek: () => on as boolean | undefined, warm: () => Promise.resolve(),
    decide(view: BotAiView) { return new Promise<unknown>((resolve) => pending.push({ view, resolve })); },
  };
}

/** Humans: u_w wolf, u_v villager, u_x villager. Bots: wolf, seer, 2 villagers (8 seats). */
function setup(on: boolean) {
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  const ai = fakeAi(on);
  const sent: RealtimeChatMessage[] = [];
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange: (_c, w) => w.chat && sent.push(w.chat) });
  const code = 'GHO-CH';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 8, timerConfig: { nightActionSec: 10, dayDiscussSec: 15, dayVoteSec: 12 } });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.createOrJoinRoom(code, { id: 'u_x', name: 'Xavi', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const [bw, bs, bv, bv2, bv3] = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  const res = startPast(mgr, code, 'u_w', { now: 1_700_000_000_000, customRoles: { u_w: 'werewolf', u_v: 'villager', u_x: 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager', [bv3]: 'villager' } });
  assert.ok(res.ok);
  const m = () => mgr.getMatchState(code)!;
  const kill = (...ids: string[]) => ids.forEach((id) => (m().players.find((p) => p.id === id)!.isAlive = false));
  const post = (id: string, sender: string, extra: Partial<RealtimeChatMessage>, text = MARK) =>
    mgr.postChat(code, { id, senderId: sender, senderName: sender, text, timestamp: m().phaseStartedAt + 10, ...extra });
  const see = (viewer: string | null) => mgr.getSanitizedRoomForUser(code, viewer)!.chatMessages.some((c) => c.text.includes(MARK));
  return { mgr, ai, code, m, kill, post, see, sent, bots: { bw, bs, bv, bv2, bv3 } };
}

test('matrix: sender(alive/dead x wolf/villager) x channel x phase -> accepted, routed, and who can read it', () => {
  for (const phase of ['night', 'day_discussion', 'day_voting'] as const) {
    for (const sender of ['u_w', 'u_v']) {
      for (const dead of [false, true]) {
        for (const flag of ['none', 'ghost', 'wolf'] as const) {
          const { m, kill, post, see, bots } = setup(false);
          m().phase = phase;
          if (dead) kill(sender);
          kill('u_x'); // a second ghost to read, always dead
          const r = post('mx', sender, flag === 'ghost' ? { isGhost: true } : flag === 'wolf' ? { isWolf: true } : {});
          const label = `${phase}/${sender}/${dead ? 'dead' : 'alive'}/${flag}`;
          const wolfSender = sender === 'u_w';
          if (!r.ok) {
            // A rejected line must reach nobody.
            for (const v of ['u_w', 'u_v', 'u_x', bots.bw, null]) assert.equal(see(v), false, `${label}: rejected line visible to ${v}`);
            continue;
          }
          const msg = r.message;
          // Invariants of routing
          if (dead) assert.equal(Boolean(msg.isWolf), false, `${label}: dead sender must never post into the wolf channel`);
          if (dead) assert.equal(msg.isGhost, true, `${label}: dead sender's line belongs to the ghost channel`);
          if (!dead) assert.equal(Boolean(msg.isGhost), false, `${label}: living sender never posts into the ghost channel`);
          if (msg.isWolf) assert.ok(wolfSender && !dead, `${label}: wolf channel only living wolf`);
          // Who can read: ghost lines only dead viewers; wolf lines only living wolves; public lines everyone
          const reads = (viewer: string, viewerDead: boolean) => {
            const dv = viewerDead;
            if (msg.isGhost) return dv;
            if (msg.isWolf) return !dv && (viewer === 'u_w' || viewer === bots.bw);
            return true;
          };
          for (const [viewer, vdead] of [['u_w', dead && wolfSender], ['u_v', dead && !wolfSender], ['u_x', true], [bots.bw, false], [bots.bs, false]] as const) {
            assert.equal(see(viewer), reads(viewer, vdead), `${label}: viewer ${viewer}`);
          }
          assert.equal(see(null), msg.isGhost || msg.isWolf ? false : true, `${label}: anonymous`);
        }
      }
    }
  }
});

test('living sender posting a ghost-flagged line is accepted only as a public line or rejected, never a ghost line', () => {
  const { m, post, see } = setup(false);
  m().phase = 'day_discussion';
  const r = post('lg', 'u_v', { isGhost: true });
  assert.ok(r.ok && !r.message.isGhost, 'downgraded to public (the living sender wrote it at the table)');
  assert.equal(see('u_x'), true);
});

test('game over: ghost chat stays hidden from the living (snapshot) and is still readable by the dead', () => {
  const { m, kill, post, see } = setup(false);
  m().phase = 'day_discussion';
  kill('u_v', 'u_x');
  assert.ok(post('go', 'u_v', { isGhost: true }).ok);
  m().phase = 'game_over';
  assert.equal(see('u_w'), false, 'living human');
  assert.equal(see(null), false);
  assert.equal(see('nobody'), false);
  assert.equal(see('u_v'), true, 'the dead keep reading it');
  assert.equal(see('u_x'), true);
});

test('bot ghosts answer the dead human in the ghost channel (AI on): <=2 repliers, only ghosts hear, view has no pack/seer/mem', async () => {
  const { mgr, ai, code, m, kill, post, see, sent, bots } = setup(true);
  m().phase = 'day_discussion';
  kill('u_v', bots.bw, bots.bs, bots.bv);
  m().players.find((p) => p.id === bots.bv)!.roleId = 'villager';
  assert.ok(post('g1', 'u_v', { isGhost: true }, `${MARK} ai là sói vậy?`).ok);
  await until(() => ai.pending.filter((p) => p.view.ghostChannel).length >= GHOST_REPLIERS);
  await settle(); // room for one too many to show itself
  const calls = ai.pending.filter((p) => p.view.ghostChannel);
  assert.equal(calls.length, GHOST_REPLIERS, 'at most 2 bots answer one line');
  for (const c of calls) {
    assert.equal(canSeeGhostChat({ isAlive: m().players.find((p) => p.id === c.view.self.id)!.isAlive }), true, 'only dead bots speak');
    assert.equal(c.view.pack, undefined);
    assert.equal(c.view.seen, undefined);
    assert.equal(c.view.mem, undefined);
    assert.ok(c.view.ghostTalk?.some((t) => t.text.includes(MARK)));
    assert.match(buildBotAiPrompt(c.view).user, /kênh Hồn Ma|Ghost channel/i);
  }
  calls[0].resolve({ kind: 'chat', vi: 'Tôi đoán là Wendy, thấy rõ vai rồi.', en: 'I guess Wendy, I can see the roles.' });
  await until(() => sent.some((s) => s.isGhost));
  const line = sent.find((s) => s.isGhost);
  assert.ok(line && line.senderName.startsWith('👻'));
  assert.equal(Boolean(line!.isWolf), false);
  const readsLine = (v: string | null) => mgr.getSanitizedRoomForUser(code, v)!.chatMessages.some((c) => c.id === line!.id);
  assert.equal(readsLine('u_v'), true);
  assert.equal(readsLine('u_w'), false, 'living human never sees the ghost bot line');
  assert.equal(readsLine('u_x'), false);
  assert.equal(readsLine(bots.bv2), false);
  assert.equal(see('u_w'), false);
});

test('AI off: scripted ghost reply appears; AI answer that fails falls back to script', async () => {
  const { m, kill, post, sent, bots } = setup(false);
  m().phase = 'day_discussion';
  kill('u_v', bots.bs, bots.bv, bots.bv2, bots.bv3);
  assert.ok(post('s1', 'u_v', { isGhost: true }, 'xin chào hồn ma?').ok);
  await until(() => sent.some((s) => s.isGhost), 8000);
  assert.ok(sent.filter((s) => s.isGhost).length >= 1, 'a scripted reply is posted');
  assert.ok(sent.every((s) => !s.isWolf), 'the village may talk meanwhile, the pack not');
  assert.ok(scriptedGhostReply('?').vi.length > 5 && scriptedGhostReply('hi').en.length > 5);
});

test('no ghost bot: nobody answers (only the human is dead); living bots never answer ghost lines', async () => {
  const { m, kill, post, ai, sent } = setup(true);
  m().phase = 'day_discussion';
  kill('u_v');
  assert.ok(post('n1', 'u_v', { isGhost: true }, 'có ai không?').ok);
  await settle(50);
  // the turns a day opens with may be under way: none of them is about the ghost line
  assert.ok(ai.pending.every((p) => !JSON.stringify(p.view).includes(MARK)), 'no living bot is shown the ghost line');
  assert.ok(ai.pending.every((p) => p.view.turn?.why === 'free'), 'no LLM call answers the ghost line');
  assert.equal(sent.length, 0);
});

test('a living bot cannot be turned into a ghost speaker via the Solo/AI endpoint (sanitize)', () => {
  const base = (alive: boolean, extra: object) => ({
    kind: 'chat', lang: 'vi', round: 2, self: { id: 'a', roleId: 'seer' },
    players: [{ id: 'a', name: 'A', alive }, { id: 'b', name: 'B', alive: true }],
    ghostChannel: true, ghostTalk: [{ from: 'C', text: MARK }], roles: { a: 'seer', b: 'werewolf' }, ...extra,
  });
  const living = sanitizeBotAiView(base(true, {}))!;
  assert.equal(living.ghostChannel, undefined);
  assert.equal(living.ghostTalk, undefined);
  assert.equal(living.roles, undefined);
  assert.ok(!(JSON.stringify(living) + buildBotAiPrompt(living).user).includes(MARK));
  assert.equal(sanitizeBotAiView(base(false, { kind: 'vote' })), null, 'dead bot cannot vote/night');
  assert.equal(sanitizeBotAiView(base(false, { ghostChannel: false })), null, 'dead bot without the ghost flag is rejected');
  const ghost = sanitizeBotAiView(base(false, {}))!;
  assert.equal(ghost.ghostChannel, true);
  assert.equal(ghost.roles?.b, 'werewolf');
  assert.equal(ghost.pack, undefined);
  assert.equal(parseBotAiDecision(ghost, JSON.stringify({ say: 'Haha đúng rồi', act: { prop: 'tomato', to: 'B' } }))!.kind, 'chat');
  assert.equal((parseBotAiDecision(ghost, JSON.stringify({ say: 'Haha đúng rồi', act: { emote: 'laugh' } })) as { act?: unknown }).act, undefined, 'ghost never acts on the living');
});

test('every LIVING bot view/prompt, every kind, is free of ghost-channel text and dead-only knowledge', () => {
  const { mgr, code, m, kill, post, bots } = setup(false);
  m().phase = 'day_discussion';
  kill('u_v');
  post('p1', 'u_v', { isGhost: true }, `${MARK} Wendy là sói đó`);
  const room = { chatMessages: mgr.getRoom(code)!.chatMessages };
  for (const bot of m().players.filter((p) => p.isBot && p.isAlive)) {
    for (const kind of ['chat', 'vote', 'night'] as const) {
      for (const step of kind === 'night' ? (['werewolf', 'seer'] as const) : [undefined]) {
        const view = buildOnlineBotView(kind, room, m(), bot, step);
        const p = buildBotAiPrompt(view);
        assert.ok(!(JSON.stringify(view) + p.system + p.user).includes(MARK), `${bot.roleId}/${kind}/${step}`);
        assert.equal(view.ghostChannel, undefined);
        assert.equal(view.roles, undefined);
      }
    }
  }
  assert.ok(!JSON.stringify(toViewChat(room.chatMessages)).includes(MARK));
  assert.ok(!JSON.stringify(toWolfTalk(room.chatMessages)).includes(MARK));
  // the ghost view is the only place the mark may appear
  const ghostBot = m().players.find((p) => p.id === bots.bv)!;
  ghostBot.isAlive = false;
  assert.ok(buildBotAiPrompt(buildOnlineGhostView(room, m(), ghostBot)).user.includes(MARK));
});

test('Solo/pure filters matrix: viewer(alive/dead, wolf/not) x message channel', () => {
  const msgs = [{ id: 'pub' }, { id: 'gh', isGhost: true }, { id: 'wf', isWolf: true }] as Array<{ id: string; isGhost?: boolean; isWolf?: boolean }>;
  for (const isAlive of [true, false]) {
    for (const roleId of ['werewolf', 'wolf_pup', 'villager', 'seer'] as const) {
      const v = { isAlive, roleId };
      const seesGhost = filterGhostChat(msgs, v).some((m) => m.isGhost);
      const seesWolf = filterWolfChat(msgs, v).some((m) => m.isWolf);
      assert.equal(seesGhost, !isAlive, `ghost chat ${JSON.stringify(v)}`);
      assert.equal(seesWolf, isAlive && (roleId === 'werewolf' || roleId === 'wolf_pup'), `wolf chat ${JSON.stringify(v)}`);
      assert.equal(canSeeWolfChat(v) && canSeeGhostChat(v), false, 'a viewer is never in both channels');
    }
  }
  assert.equal(filterGhostChat(msgs, null).length, 2);
});
