// The dead bots' own head in the Ghost channel (botGhost.ts): what it is told, when it is asked, and that nothing of
// it reaches anybody alive.
import './testClock.ts';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi, buildOnlineBotView, buildOnlineGhostView } from './onlineBotAi.ts';
import { buildBaseView, buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { runAfterTalk } from '../game/afterMatch.ts';
import { buildSoloGhostView } from '../game/soloAi.ts';
import type { ChatMessage, Player } from '../types/game.ts';
import { GHOST_QUIET_MS, ghostNightLog, isGhostTurn } from '../game/botGhost.ts';
import { startPast } from './testGate.ts';

const MARK = 'GHOSTMARK-9';
const NOW = 1_700_000_000_000;
const flush = () => new Promise<void>((r) => setImmediate(r));

/** Humans: u_w wolf, u_v and u_x villagers. Bots: wolf, seer, 3 villagers. */
function setup(allowed = true) {
  const asked: Array<{ view: BotAiView; resolve: (d: unknown) => void }> = [];
  const ai = {
    invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => allowed,
    decide: (view: BotAiView) => new Promise<unknown>((resolve) => asked.push({ view, resolve })),
  };
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  const sent: RealtimeChatMessage[] = [];
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange: (_c, w) => w.chat && sent.push(w.chat) });
  const code = 'GHO-BR';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 8 });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.createOrJoinRoom(code, { id: 'u_x', name: 'Xavi', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const [bw, bs, bv, bv2, bv3] = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  assert.ok(startPast(mgr, code, 'u_w', { now: NOW, customRoles: { u_w: 'werewolf', u_v: 'villager', u_x: 'villager', [bw]: 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager', [bv3]: 'villager' } }).ok);
  const m = () => mgr.getMatchState(code)!;
  m().phase = 'day_discussion';
  m().phaseEndsAt = NOW + 3_600_000;
  const kill = (...ids: string[]) => ids.forEach((id) => (m().players.find((p) => p.id === id)!.isAlive = false));
  const post = (id: string, sender: string, text: string) => mgr.postChat(code, { id, senderId: sender, senderName: sender, text, isGhost: true, timestamp: Date.now() });
  const ghosts = () => asked.filter((a) => a.view.ghostChannel);
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 1000) {
      mock.timers.tick(Math.min(1000, left));
      await flush();
    }
  };
  return { mgr, code, m, kill, post, ghosts, sent, pass, bots: { bw, bs, bv, bv2, bv3 } };
}

test('a ghost is told what the dead see and what it did, and no task', () => {
  const { mgr, code, m, kill, post, bots } = setup();
  kill('u_v', bots.bs);
  m().botMinds = { minds: { [bots.bs]: { book: 'Wendy hỏi dồn.', nights: ['Đêm 1 bạn soi Wendy: Sói.'] } } } as never;
  post('g1', 'u_v', 'treo oan quá');
  const view = buildOnlineGhostView(mgr.getRoom(code)!, m(), m().players.find((p) => p.id === bots.bs)!);
  assert.ok(isGhostTurn(view));
  const { user, quick } = buildBotAiPrompt(view);
  for (const must of ['Bạn đã chết, không còn tác động', 'Vai của bạn lúc còn sống: Tiên Tri', '«Wendy» là Ma Sói', 'Đêm 1 bạn soi «Wendy»: Sói.', 'Wendy hỏi dồn.', '"treo oan quá"', 'tùy bạn'])
    assert.ok(user.includes(must), `${must}\n${user}`);
  assert.doesNotMatch(user, /cà khịa|đoán tiếp|bình luận|Bạn cầm:|Đồng bọn/);
  assert.equal(quick, 'low');
  assert.equal(view.wolfTalk, undefined);
  // what it wrote alive is marked as a guess made blind, and no ghost turn writes over it
  for (const must of ['Sói ván này: «Wendy», «Minh Khôi».', 'cũng thấy hết vai y như bạn', 'khi chưa biết vai ai', 'Bạn là «Thảo Vy», ', 'Cách bạn gõ: ', 'Cách người ta chat lúc chơi:']) assert.ok(user.includes(must), `${must}\n${user}`);
  assert.doesNotMatch(user, /"book"/);
  assert.deepEqual(parseBotAiDecision(view, '{"nghi":"x","say":"ừ oan thật","book":"y"}'), { kind: 'chat', vi: 'ừ oan thật', en: 'ừ oan thật' });
  assert.deepEqual(parseBotAiDecision(view, '{"say":"","book":"z"}'), { kind: 'chat', quiet: true });
  view.ghostTalk!.push({ from: view.self.name, text: 'tui chết rồi nè', by: view.self.id });
  assert.match(buildBotAiPrompt(view).user, /Bạn: "tui chết rồi nè"/);
  const asked = buildBotAiPrompt(view).user.split('\n');
  const at = (start: string) => asked.findIndex((l) => l.startsWith(start));
  assert.ok(at('Cách người ta chat') > at('Kênh Hồn Ma') && at('Ai trong kênh này cũng thấy') === at('Nhắn thì ngắn') - 1, asked.join('\n'));
  const english = buildBotAiPrompt({ ...view, lang: 'en' }).user;
  for (const must of ['Bàn này nói tiếng Anh', 'How you type: ', '(tiếng Anh: Werewolf)']) assert.ok(english.includes(must), must);
});

test('Solo: the server reads a ghost view as built, and takes from it nothing a living bot alone may hold', () => {
  const players = [
    { id: 'p0', name: 'Mười Ớt', roleId: 'seer', isAlive: false, isBot: true, loverId: 'p1' },
    { id: 'p1', name: 'Bảo Châu', roleId: 'werewolf', isAlive: true, isBot: true, loverId: 'p0' },
    { id: 'p2', name: 'Thảo Vy', roleId: 'villager', isAlive: false, isBot: false },
  ] as unknown as Player[];
  const messages = Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, senderId: 'p2', senderName: 'Thảo Vy', text: `ma ${i}`, timestamp: i + 1, isGhost: i < 25 })) as unknown as ChatMessage[];
  const view: BotAiView = {
    ...buildSoloGhostView({ lang: 'vi', round: 2, bot: players[0], players, messages, mayorId: 'p1', votes: [{ voterId: 'p1', targetId: 'p0' }], phase: 'day_voting', since: 0 }),
    book: 'sổ của hồn ma',
    nights: ['Đêm 1 bạn soi Bảo Châu: Sói.'],
    pinned: [{ by: 'p0', role: 'seer', day: 1, wolves: ['p1'], goods: [], replies: [] }],
  };
  const read = sanitizeBotAiView(JSON.parse(JSON.stringify({ ...view, pack: ['p1'], wolfTalk: [{ from: 'Bảo Châu', text: MARK }], mem: [MARK], seen: [{ id: 'p1', wolf: true }] })))!;
  assert.equal(buildBotAiPrompt(read).user, buildBotAiPrompt(view).user);
  assert.deepEqual([read.pack, read.wolfTalk, read.mem, read.seen], [undefined, undefined, undefined, undefined]);
  assert.match(buildBotAiPrompt(read).user, /Đôi yêu nhau[\s\S]*tự nhận là Tiên Tri[\s\S]*sổ của hồn ma[\s\S]*"ma 5"/);
});

test('the night a ghost watched goes into its memory, and into nobody living', () => {
  const { m, kill, bots } = setup();
  const before = m().players.map((p) => ({ ...p }));
  kill(bots.bv);
  const log = ghostNightLog(before, m().players, { wolfTargetId: bots.bv, guardTargetId: 'u_x', seerTargetId: 'u_w' }, 2);
  assert.deepEqual(Object.keys(log), [bots.bv]);
  assert.match(log[bots.bv][0], /^Đêm 2 .*Sói chọn cắn .*Bảo Vệ che Xavi.*Tiên Tri soi Wendy/);
});

test('asked only with a person in the channel: once when it has been quiet, again only after they talked', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  const { mgr, code, kill, post, ghosts, sent, pass, bots } = setup();
  kill(bots.bs, bots.bv);
  mgr.botAi!.poke(code);
  await pass(GHOST_QUIET_MS * 3);
  assert.equal(ghosts().length, 0, 'only bots are dead: no call at all');
  kill('u_v');
  mgr.botAi!.poke(code);
  await pass(GHOST_QUIET_MS - 2000);
  assert.equal(ghosts().length, 0);
  await pass(3000);
  assert.equal(ghosts().length, 1, 'one ghost has the floor');
  ghosts()[0].resolve({ kind: 'chat', quiet: true });
  await flush();
  mgr.botAi!.poke(code);
  await pass(GHOST_QUIET_MS * 3);
  assert.equal(ghosts().length, 1, 'not again into its own silence');
  assert.equal(sent.filter((s) => s.isGhost).length, 0, 'and no ready-made line');
  post('g2', 'u_v', 'tối nay ăn gì');
  await pass(8000);
  assert.ok(ghosts().length >= 2, 'a line gets its answer');
});

test('AI on and nothing to spend, or nothing back: silence, never a stock line', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  for (const allowed of [false, true]) {
    const { kill, post, ghosts, sent, pass, bots } = setup(allowed);
    kill('u_v', bots.bs, bots.bv);
    post('g1', 'u_v', 'có ai không');
    await pass(8000);
    ghosts().forEach((g) => g.resolve(null));
    await pass(30_000);
    assert.equal(sent.filter((s) => s.isGhost).length, 0, `allowed=${allowed}`);
    if (!allowed) assert.equal(ghosts().length, 0);
  }
});

test('nothing said or noted in the Ghost channel reaches anybody alive', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  t.after(() => mock.timers.reset());
  const { mgr, code, m, kill, post, ghosts, sent, pass, bots } = setup();
  kill('u_v', bots.bs, bots.bv);
  post('g1', 'u_v', `${MARK} tui biết hết rồi`);
  await pass(8000);
  ghosts().forEach((g, i) => g.resolve({ kind: 'chat', vi: `${MARK} nói ${i}`, en: `${MARK} ${i}`, book: `${MARK} sổ` }));
  await pass(15_000);
  assert.ok(sent.some((s) => s.isGhost && s.text.includes(MARK)), 'the ghosts answered');
  const room = mgr.getRoom(code)!;
  for (const bot of m().players.filter((p) => p.isBot && p.isAlive)) {
    for (const [kind, step] of [['chat', undefined], ['vote', undefined], ['night', 'werewolf'], ['night', 'seer']] as const) {
      const view = buildOnlineBotView(kind, room, m(), bot, step);
      view.turn = kind === 'chat' ? { why: 'free' } : undefined;
      view.wolfChannel = kind === 'chat' && bot.id === bots.bw ? true : undefined;
      const p = buildBotAiPrompt(view);
      assert.ok(!(JSON.stringify(view) + p.system + p.user).includes(MARK), `${bot.roleId}/${kind}/${step}`);
    }
  }
  for (const viewer of ['u_w', 'u_x', null]) assert.ok(!JSON.stringify(mgr.getSanitizedRoomForUser(code, viewer)).includes(MARK), `${viewer}`);
});

test('after the match: posted as written, about anybody, and only what the cards deny is held back', async () => {
  const seats = [['p0', 'Cyan', 'werewolf'], ['p1', 'Quỳnh Anh', 'villager'], ['p2', 'Minh Hoàng', 'seer'], ['p3', 'Đức Huy', 'villager']] as const;
  const view: BotAiView = {
    ...buildBaseView('chat', 'vi', 2, { id: 'p1', name: 'Quỳnh Anh', roleId: 'villager', isAlive: true } as Player, seats.map(([id, name, roleId]) => ({ id, name, roleId, isAlive: true })) as unknown as Player[], []),
    book: 'nghi Huy',
    facts: { deaths: [{ id: 'p3', round: 1, how: 'night' }], rounds: [], said: [] },
    after: { hook: { t: 'dogged', who: 'p0', day: 1 }, winner: 'werewolves', roles: Object.fromEntries(seats.map(([id, , r]) => [id, r])), ballots: [[1, 'p1', 'p0']], hangs: [[1, '']] },
  };
  const { user } = buildBotAiPrompt(view);
  for (const must of ['Bài của mọi người: «Cyan» là Ma Sói', 'Đêm 1 chết: «Huy».', 'Phiếu ngày 1: «Quỳnh Anh» → «Cyan». Không ai bị treo.', 'nghi Huy', 'Một chuyện của riêng bạn'])
    assert.ok(user.includes(must), `${must}\n${user}`);
  assert.doesNotMatch(user, /tối đa \d+ chữ/);
  const say = async (text: string) => {
    const posted: string[] = [];
    await runAfterTalk({ view: () => view, name: () => 'Quỳnh Anh', ask: async (v) => parseBotAiDecision(v, JSON.stringify({ say: text })), typing: () => {}, post: (_i, l) => void posted.push(l.vi), sleep: async () => {}, now: () => 0, rng: () => 0 }, [{ botId: 'p1' }]);
    return posted;
  };
  // somebody outside its own story, its own casing and pronoun, a day number
  for (const line of ['Minh Hoàng soi HAY ghê, Quỳnh Anh phục luôn', 'đêm 1 Huy đi sớm quá', 'Sói thắng rồi, chịu']) assert.deepEqual(await say(line), [line], line);
  for (const line of ['làng thắng rồi mấy ông', 'phe Sói thua đậm', 'Cyan là dân mà', 'Cyan là Tiên Tri đó', 't vote Huy từ đầu']) assert.deepEqual(await say(line), [], line);
});
