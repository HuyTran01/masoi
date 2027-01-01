/**
 * The one rule: a secret only ever picks a person or an intent. Every word that can reach the village comes out of a
 * question that knows nothing a villager does not. Checked on the way in (what is asked), and on whole matches.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { ABSTAIN, buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { emptyMinds, type BotMinds } from '../game/botMind.ts';
import { recordVote, runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { newTable, type TableJob } from '../game/botTable.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { buildSoloView, refreshSoloAi } from '../game/soloAi.ts';
import { buildOnlineBotView, createOnlineBotAi } from './onlineBotAi.ts';
import type { OnlineMatchState } from './onlineMatchEngine.ts';
import { createRealtimeCore } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { startPast } from './testGate.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const MARK = 'ZQMARK';
// the faked clock starts in the past: a line still waiting when it is handed back then fires at once, not in 15 days
const flush = async () => {
  for (let i = 0; i < 20; i++) await null;
};
const names = ['Cyan', 'Bảo Trâm', 'Minh Khôi', 'Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Đức Anh', 'Gia Bảo', 'Thảo Vy', 'Quỳnh Anh'];

/** A question that knows a secret: it names a role that is not Villager, or a love, and nothing made that public. */
function secretEyed(v: BotAiView, user: string): boolean {
  if (v.after) return false;
  // the private question (what was really on its mind) sees with its own eyes, claimed or not; only the result screen reads it
  if (v.aside) return true;
  // sorting what was heard and writing a decided line print no role at all: they must be as clean as a villager's
  if (v.hear || v.say) return false;
  if (v.event?.t === 'mustClaim' || v.pinned?.some((c) => c.by === v.self.id)) return false;
  return !/\(role: Villager\)/.test(user) || /người yêu|your lover/i.test(user);
}

/**
 * A model that leaks all it can: asked anything with a secret in it, every text field it has (and some it should not)
 * carries the mark. Asked as a villager it answers like anybody, and now and then not at all.
 */
function leaky() {
  const seen = { secret: 0, plain: 0, dirty: [] as string[] };
  let n = 0;
  const answer = (view: BotAiView) => {
    const { system, user } = buildBotAiPrompt(view);
    const secret = secretEyed(view, user);
    if (!secret && !view.after && `${system}${user}`.includes(MARK)) seen.dirty.push(`${view.kind}: ${user.split('\n').find((l) => l.includes(MARK))}`);
    const others = view.players.filter((p) => p.alive && p.id !== view.self.id);
    const who = others[++n % others.length]?.name ?? '?';
    const next = others[(n + 1) % others.length]?.name ?? '?';
    seen[secret ? 'secret' : 'plain']++;
    if (!secret && n % 5 === 0) return null;
    const t = (s: string) => (secret ? `${MARK} ${s}` : s);
    const to = (s: string) => (secret ? `${s} ${MARK}` : s);
    const raw = {
      loai: ['ly', 'xin', 'hoi', 'chui', 'lac'][n % 5], trung: [to(who)], y: t('mẩu'),
      say: t(`${who} hơi lạ`), en: t('odd'), vi: t('thấy lạ lạ'), think: t('để coi sao'), think_en: t('we will see'),
      nghi: [{ ai: to(who), muc: 5, vi: t('cấn cấn') }], tin: [to(next)], vote: { ai: to(who), vi: t('linh cảm'), chac: 5 },
      dinh: t('im đã'), tam: t('bình thường'), nho: t('nhớ vậy'), ai: to(who), doi: t('thôi đổi'), nghe: 3, target: to(who),
      targetId: to(who), heal: false, extra: t('thêm'), note: t('ghi chú'),
    };
    return parseBotAiDecision(view, JSON.stringify(raw));
  };
  return { answer, seen };
}

test('a seat with a secret is asked word for word what a villager in it would be asked', async () => {
  // every role swapped in also sits elsewhere, so the public list of roles is the same whoever p1 is
  const deck: RoleId[] = ['villager', 'villager', 'villager', 'villager', 'villager', 'werewolf', 'seer', 'bodyguard', 'witch', 'tanner', 'traitor', 'cursed', 'elder'];
  const seats = deck.map((roleId, i) => ({ id: `p${i}`, name: names[i] ?? `Ghế ${i}`, roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  const wolf = 'p5';
  const run = async (roleId: RoleId) => {
    const players = seats.map((p) => (p.id === 'p1' ? { ...p, roleId } : p));
    const minds = emptyMinds();
    const posted: string[] = [];
    const asked: string[] = [];
    const brain = { dawnDeathHistory: [], voteHistory: [], publicClaims: [], seerChecksByBot: { p1: { [wolf]: 'wolf' } } };
    const messages: ChatMessage[] = [];
    let ballot = 'p2';
    const live: LiveTable = {
      matchKey: 'm3', day: 2, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds, table: newTable(),
      seats: players.map((p) => ({ id: p.id, name: p.name, alive: true, bot: Boolean(p.isBot) })),
      votes: [], chat: [],
      view: (kind, botId) =>
        buildSoloView(kind, { lang: 'vi', round: 2, bot: players.find((p) => p.id === botId)!, players, messages, brain: brain as never, mem: roleId === 'villager' ? undefined : [`${MARK} đêm qua`] }),
      checks: () => (roleId === 'seer' ? [{ id: wolf, wolf: true }] : undefined),
      lean: () => wolf,
      post: (_id, line) => posted.push(line.vi),
      vote: (_id, target) => ((ballot = target), true),
    };
    const room: BotRoom = {
      live: (fn) => fn(live),
      keep: (fn) => fn(minds),
      ask: async (v) => {
        const p = buildBotAiPrompt(v);
        if (!v.aside) asked.push(`${p.system}\n${p.user}`);
        return null;
      },
      typing: () => {},
      sleep: () => Promise.resolve(),
      pace: () => 0,
      now: () => 100_000,
      rng: () => 0.5,
      late: () => {},
    };
    const job = (j: Omit<TableJob, 'at'>) => runTableJob(room, { at: 0, ...j });
    await job({ botId: 'p1', kind: 'think' });
    await job({ botId: 'p1', kind: 'talk', why: { t: 'chat' } });
    await job({ botId: 'p1', kind: 'talk', why: { t: 'answer', from: 'Cyan', text: 'sao nghi vậy?', human: true, toMe: true } });
    live.phase = 'day_voting';
    live.votes = [{ voterId: 'p1', targetId: ballot }];
    recordVote(minds, 'p1', 2, ballot, { secret: roleId !== 'villager', names: (id) => id });
    await job({ botId: 'p1', kind: 'talk', why: { t: 'answer', from: 'Cyan', text: 'sao vote vậy?', human: true, toMe: true } });
    return { asked, mind: minds.minds.p1, posted, live, job, ballot: () => ballot };
  };
  const plain = await run('villager');
  assert.ok(plain.asked.length >= 4, `${plain.asked.length}`);
  for (const roleId of ['seer', 'bodyguard', 'witch', 'tanner', 'traitor', 'cursed', 'elder'] as const) {
    const got = await run(roleId);
    // Kẻ Chán Đời is the one secret allowed to show, and only through which intent the code drew for it
    const less = (all: string[]) => (roleId === 'tanner' ? all.map((p) => p.replace(/chỉ làm một việc này:[^\n]*/, '')) : all);
    assert.deepEqual(less(got.asked), less(plain.asked), roleId);
    assert.ok(got.asked.every((p) => !p.includes(MARK)), roleId);
  }
  // the code's own words: a Seer moving onto its Wolf before claiming gives a reason anybody could give
  const seer = await run('seer');
  await seer.job({ botId: 'p1', kind: 'pile', targets: ['p2', 'p3'] });
  assert.equal(seer.ballot(), wolf, 'the check still moves the ballot');
  assert.doesNotMatch(`${seer.mind.vote!.why} ${seer.mind.memo.join(' ')} ${seer.mind.suspects.map((s) => s.why).join(' ')}`, /soi|checked/i);
  assert.ok(seer.mind.vote!.sure <= 3 && seer.mind.suspects.every((s) => s.level <= 3), JSON.stringify(seer.mind));
  // about to hang somebody else: the code opens the claim
  const late = await run('seer');
  late.live.votes = ['p0', 'p1', 'p2', 'p3'].map((voterId) => ({ voterId, targetId: 'p4' }));
  await late.job({ botId: 'p1', kind: 'pile', targets: ['p4'] });
  assert.ok(late.live.table.jobs.some((j) => j.botId === 'p1' && j.why?.t === 'seed' && j.why.claim === 'seer'), JSON.stringify(late.live.table.jobs));
});

test('Online: give one seat a role and it is asked, word for word, what it was asked as a villager', () => {
  const deck: RoleId[] = ['villager', 'villager', 'villager', 'villager', 'werewolf', 'seer', 'bodyguard', 'witch', 'tanner', 'hunter', 'traitor', 'cursed', 'elder', 'cupid'];
  // the role moves between two seats, so the list of roles in the game is the same
  const ask = (roleId: RoleId, holder: number) => {
    const players = deck.map((r, i) => ({ id: `p${i}`, name: names[i] ?? `Ghế ${i}`, roleId: (r === roleId ? 'villager' : r) as RoleId, isAlive: true, isBot: true, avatar: '' })) as Player[];
    players[holder].roleId = roleId;
    const match = {
      round: 2, mayorId: null, players, wolfPupFrenzy: false, dayVotes: [], phase: 'day_discussion', dayStartedAt: 0, publicLog: { deaths: [], rounds: [] },
      nightActions: { guardTargetId: 'p2', healTargetId: 'p3' }, checkedIdsByBotSeer: ['p4'], knownWolfIdsByBotSeer: ['p4'], botSeerId: 'p1',
    } as unknown as OnlineMatchState;
    const room = { chatMessages: [] };
    return (['chat', 'vote', 'think'] as const).map((kind) => buildBotAiPrompt(buildOnlineBotView(kind, room, match, players[1])).user);
  };
  for (const roleId of ['seer', 'bodyguard', 'witch', 'tanner', 'hunter', 'traitor', 'cursed', 'elder', 'cupid'] as const) assert.deepEqual(ask(roleId, 1), ask(roleId, 2), roleId);
});

test('Online over the wire: no packet before the result carries a private field, to a player, a rejoin or a stranger', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 });
  try {
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, online: true, provider: 'workers_ai', model: 'x', perMatchLimit: 1000, dailyLimit: 10_000, netDailyLimit: 10_000 });
    let n = 0;
    // every private field marked; the words said aloud are plain
    const runWorkersAi = async (_m: string, input: { messages: Array<{ content: string }> }) => {
      const user = input.messages.map((x) => x.content).join('\n');
      const label = /among (P\d+)/.exec(user)?.[1];
      const thought = { think: `${MARK} ${++n}`, think_en: `${MARK} en ${n}` };
      return { response: JSON.stringify({ say: `ờ để coi ${n}`, nghe: 1, ...(label ? { target: label } : {}), ...thought }) };
    };
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true, ai: { runWorkersAi: runWorkersAi as never } } as never);
    await core.ready;
    const socks: string[][] = [];
    const connect = () => {
      const frames: string[] = [];
      socks.push(frames);
      const h = core.onConnection({ readyState: 1, send: (s: string) => void frames.push(s), close() {} } as never, `10.0.0.${socks.length}`);
      return { frames, send: async (msg: object) => (await h.onMessage(JSON.stringify({ code: 'WIRE1', ...msg })), await flush()) };
    };
    const user = (id: string, name: string) => ({ id, name, avatar: 'x', elo: 1500 });
    let host = connect();
    await host.send({ type: 'room:join', user: user('u_host', 'Cyan'), options: { villageSize: 8 } });
    const playerSecret = host.frames.map((f) => JSON.parse(f)).find((f) => f.playerSecret)?.playerSecret;
    await host.send({ type: 'room:fill_bots' });
    await host.send({ type: 'room:start' });
    const state = () => {
      for (let i = host.frames.length - 1; i >= 0; i--) if (host.frames[i].includes('"view":')) return JSON.parse(host.frames[i]).view;
    };
    for (let tick = 0; tick < 2500 && state()?.phase !== 'game_over'; tick++) {
      const m = state();
      if (m?.gate) await host.send({ type: 'room:gate_ready', kind: m.gate.kind, round: m.round });
      if (m?.phase === 'day_discussion' && tick % 9 === 0) await host.send({ type: 'room:chat', text: 'sao vote t' });
      // the same seat on a new socket, and somebody who was never in the match
      if (tick === 40 || tick === 130) {
        host = connect();
        await host.send({ type: 'room:join', user: user('u_host', 'Cyan'), playerSecret });
        await connect().send({ type: 'room:join', user: user(`u_spy${tick}`, 'Spy') });
      }
      await flush();
      mock.timers.tick(1000);
      await flush();
      await core.tick(Date.now());
      await flush();
    }
    assert.equal(state()?.phase, 'game_over');
    for (const frames of socks) {
      for (const f of frames) {
        if (f.includes('"phase":"game_over"')) break;
        assert.doesNotMatch(f, new RegExp(`${MARK}|"botMinds"|"thoughts"|"hunches"|"suspects"|"memo"|"botDayLines"|"botVotePlan"`));
      }
    }
    assert.ok(socks.some((frames) => frames.some((f) => f.includes(MARK))), 'the thoughts do arrive with the result');
    core.closeAll?.();
  } finally {
    mock.timers.reset();
  }
});

const CASTS: RoleId[][] = [
  ['villager', 'seer', 'werewolf', 'villager', 'villager', 'villager', 'werewolf', 'villager', 'bodyguard', 'villager'],
  ['villager', 'traitor', 'werewolf', 'tanner', 'cursed', 'seer', 'werewolf', 'witch', 'villager', 'villager'],
  ['villager', 'cupid', 'werewolf', 'elder', 'hunter', 'seer', 'wolf_pup', 'bodyguard', 'witch', 'villager'],
];

for (const [i, cast] of CASTS.entries()) {
  test(`Online match ${i + 1}: nothing a secret-eyed answer says is read by the village before the end`, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
    try {
      const model = leaky();
      const ai = { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: async (v: BotAiView) => model.answer(v) };
      const mgr = new RealtimeRoomManager();
      const code = `EYES${i}`;
      mgr.createOrJoinRoom(code, { id: 'u_c', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: cast.length, timerConfig: { nightActionSec: 10, dayDiscussSec: 90, dayVoteSec: 60 } });
      mgr.fillBots(code, 'u_c');
      const room = (mgr as unknown as { rooms: Map<string, { participants: Array<{ id: string; name: string }> }> }).rooms.get(code)!;
      room.participants.forEach((p, n) => (p.name = names[n]));
      mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
      assert.ok(startPast(mgr, code, 'u_c', { customRoles: Object.fromEntries(room.participants.map((p, n) => [p.id, cast[n]])) }).ok);
      const m = () => mgr.getMatchState(code)!;
      let n = 0;
      for (let t = 0; t < 4000 && m().phase !== 'game_over'; t++) {
        if (m().gate) mgr.tickRoom(code, Date.now() + 120_000);
        mock.timers.tick(2000);
        await flush();
        mgr.tickRoom(code, Date.now());
        const day = m().phase === 'day_discussion' || m().phase === 'day_voting';
        if (day && t % 7 === 0 && m().players.find((p) => p.id === 'u_c')!.isAlive) {
          const other = m().players.find((p) => p.isAlive && p.isBot && (++n + p.id.length) % 3 === 0);
          if (other) mgr.postChat(code, { id: `h${t}`, senderId: 'u_c', senderName: 'Cyan', text: `${other.name} ơi, sao vote vậy?`, timestamp: Date.now() });
        }
        if (m().phase === 'game_over') break;
        const snap = mgr.getSanitizedRoomForUser(code, 'u_c')!;
        const shown = JSON.stringify({ ...snap, chatMessages: snap.chatMessages.filter((c) => !c.isGhost && !c.isWolf) });
        assert.ok(!shown.includes(MARK), `tick ${t}: ${shown.slice(Math.max(0, shown.indexOf(MARK) - 200), shown.indexOf(MARK) + 80)}`);
      }
      assert.equal(m().phase, 'game_over');
      assert.deepEqual(model.seen.dirty.slice(0, 3), []);
      assert.ok(model.seen.secret > 5 && model.seen.plain > 20, JSON.stringify([model.seen.secret, model.seen.plain]));
      const minds = m().botMinds!;
      // the mark is kept where only the result screen reads it, and there it does show up
      assert.ok(minds.thoughts.some((x) => x.think.includes(MARK)), 'the private question was asked');
      assert.ok(!JSON.stringify(minds.minds).includes(MARK), 'no head holds it');
    } finally {
      mock.timers.reset();
      mock.restoreAll();
    }
  });
}

for (const [i, cast] of CASTS.entries()) {
  test(`Solo match ${i + 1}: the same, through the Solo table`, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
    try {
      const model = leaky();
      // the Solo table only asks when the server says Solo AI is on
      mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ solo: true })));
      assert.equal(await refreshSoloAi(true), true);
      const players = cast.map((roleId, n) => ({ id: `p${n}`, name: names[n], roleId, isAlive: true, isBot: n > 0, avatar: '' })) as Player[];
      if (cast.includes('cupid')) [players[3].loverId, players[4].loverId] = [players[4].id, players[3].id];
      const messages: ChatMessage[] = [];
      let votes: Array<{ voterId: string; targetId: string }> = [];
      let phase: 'night' | 'day_discussion' | 'day_voting' = 'night';
      let round = 0;
      let dayAt = 0;
      let endsAt = 0;
      const minds: BotMinds = emptyMinds();
      const checks: Record<string, Record<string, 'wolf' | 'good'>> = {};
      const brain = { dawnDeathHistory: [] as Array<{ round: number; victimIds: string[] }>, voteHistory: [], publicClaims: [], seerChecksByBot: checks };
      const isWolf = (p: Player) => p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
      const alive = () => players.filter((p) => p.isAlive);
      // what the server rebuilds from the request must ask the very same question as the game built
      const lost: string[] = [];
      const ask = async (v: BotAiView) => {
        const sent = sanitizeBotAiView(JSON.parse(JSON.stringify(v)))!;
        const [mine, theirs] = [v, sent].map((x) => buildBotAiPrompt(x).user.split('\n'));
        const diff = mine.filter((l) => !theirs.includes(l));
        if (diff.length) lost.push(`${v.kind}: ${diff.join(' | ').slice(0, 300)}`);
        return model.answer(sent);
      };
      const table = createSoloTable({
        matchId: () => 1,
        round: () => round,
        lang: () => 'vi',
        phase: () => phase,
        players: () => players,
        messages: () => messages,
        votes: () => votes,
        brain: () => brain as never,
        mayorId: () => null,
        lean: (botId) => alive().find((p) => p.id !== botId && !isWolf(p))?.id,
        mem: (botId) => (players.find((p) => p.id === botId)?.roleId === 'villager' ? undefined : [`${MARK} đêm qua của bạn`]),
        dayStartedAt: () => dayAt,
        endsAt: () => endsAt,
        minds: () => minds,
        post: (msg) => messages.push(msg),
        vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
        ask,
        replyNth: () => 0,
        act: () => {},
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      });
      const ticks = async (ms: number) => {
        for (let at = 0; at < ms; at += 1000) {
          table.tick();
          await flush();
          mock.timers.tick(1000);
          await flush();
        }
      };
      const over = () => !alive().some(isWolf) || alive().filter(isWolf).length * 2 >= alive().length;
      while (!over() && round < 8) {
        round++;
        for (const seer of alive().filter((p) => p.roleId === 'seer')) {
          const look = alive().find((p) => p.id !== seer.id && !checks[seer.id]?.[p.id]);
          if (look) (checks[seer.id] ??= {})[look.id] = isWolf(look) ? 'wolf' : 'good';
        }
        const bitten = alive().find((p) => !isWolf(p) && p.id !== 'p0');
        if (bitten && round > 1) bitten.isAlive = false;
        brain.dawnDeathHistory.push({ round, victimIds: bitten && round > 1 ? [bitten.id] : [] });
        phase = 'day_discussion';
        votes = [];
        dayAt = Date.now();
        endsAt = dayAt + 60_000;
        for (let k = 0; k < 6; k++) {
          const other = alive().filter((p) => p.isBot)[k % Math.max(1, alive().length - 1)];
          if (other) messages.push({ id: `h${round}_${k}`, senderId: 'p0', senderName: 'Cyan', text: `${other.name} ơi, sao vote vậy?`, timestamp: Date.now() });
          await ticks(10_000);
        }
        phase = 'day_voting';
        endsAt = Date.now() + 40_000;
        // the first ballots, cast the way App casts them
        for (const bot of alive().filter((p) => p.isBot)) {
          const view = table.dress(buildSoloView('vote', { lang: 'vi', round, bot, players, messages, brain: brain as never, votes, phase }), bot.id);
          const d = await ask(view);
          const target = d?.kind === 'vote' ? d.target : (alive().find((p) => p.id !== bot.id)!.id);
          recordVote(minds, bot.id, round, target, { ...(d?.kind === 'vote' ? { why: d.why, sure: d.sure, think: d.think } : {}), secret: bot.roleId !== 'villager' || Boolean(bot.loverId), names: (id) => players.find((p) => p.id === id)!.name });
          votes = [...votes, { voterId: bot.id, targetId: target }];
          await ticks(1000);
        }
        const some = alive().find((p) => p.isBot);
        if (some) messages.push({ id: `v${round}`, senderId: 'p0', senderName: 'Cyan', text: `${some.name} ơi, sao vote vậy?`, timestamp: Date.now() });
        await ticks(40_000);
        const tally = new Map<string, number>();
        for (const v of votes) if (v.targetId !== ABSTAIN) tally.set(v.targetId, (tally.get(v.targetId) ?? 0) + 1);
        const out = players.find((p) => p.id === [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]);
        if (out) out.isAlive = false;
      }
      assert.deepEqual(lost.slice(0, 4), []);
      assert.deepEqual(model.seen.dirty.slice(0, 3), []);
      assert.deepEqual(messages.filter((c) => c.text.includes(MARK)).map((c) => c.text), []);
      assert.ok(!JSON.stringify(minds.minds).includes(MARK), 'no head holds it');
      assert.ok(model.seen.secret > 0 && model.seen.plain > 20, JSON.stringify([model.seen.secret, model.seen.plain]));
      assert.ok(minds.thoughts.some((x) => x.think.includes(MARK)), 'the private question was asked');
    } finally {
      mock.timers.reset();
      mock.restoreAll();
    }
  });
}
