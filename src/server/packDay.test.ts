// The pack channel stays open by day. Living pack members only: nobody else is sent, or can infer, anything from it.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi, buildOnlineBotView } from './onlineBotAi.ts';
import { earlyVoteCloseAt } from './onlineMatchEngine.ts';
import { ABSTAIN, buildBotAiPrompt, mentionsName, packBallot, packVoteWish, parseBotAiDecision, replyFrom, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { extractChatVoteSignals } from '../game/autoGM.ts';
import { canWriteTo, namedPrey, tabAtPhaseChange } from '../game/chatChannels.ts';
import type { Phase, Player } from '../types/game.ts';
import { startPast } from './testGate.ts';

const MARK = 'PACKMARK';
const BITE = /cắn|giết|\bbite\b|\bkill/i;
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

/** u_w human wolf, u_v human villager, bots: one wolf, seer, two villagers. */
function setup(mode: 'off' | 'ok' = 'off', roles: Partial<Record<'w' | 'v' | 'bw', Player['roleId']>> = {}) {
  const views: BotAiView[] = [];
  let answer: (view: BotAiView) => unknown = () => ({ kind: 'chat', vi: 'ừ nghe rồi', en: 'ok' });
  const ai = {
    invalidate() {},
    noteFallback() {},
    peek: () => mode === 'ok',
    warm: () => Promise.resolve(),
    decide(view: BotAiView) {
      views.push(view);
      return Promise.resolve(answer(view));
    },
  };
  const mgr = new RealtimeRoomManager();
  mgr.rng = () => 0;
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
  const code = 'PACKDAY';
  mgr.createOrJoinRoom(code, { id: 'u_w', name: 'Wendy', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom(code, { id: 'u_v', name: 'Vera', avatar: '🙂', elo: 1500 });
  mgr.fillBots(code, 'u_w');
  const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
  const [bw, bs, bv, bv2] = bots;
  assert.ok(startPast(mgr, code, 'u_w', { customRoles: { u_w: roles.w ?? 'werewolf', u_v: roles.v ?? 'villager', [bw]: roles.bw ?? 'werewolf', [bs]: 'seer', [bv]: 'villager', [bv2]: 'villager' } }).ok);
  const m = () => mgr.getMatchState(code)!;
  const day = (phase: Phase = 'day_discussion') => {
    m().phase = phase;
    m().dayStartedAt = Date.now() - 1;
    m().phaseEndsAt = Date.now() + 600_000; // the day must not time out under the test
  };
  let n = 0;
  const say = (sender: string, text: string, extra: Partial<RealtimeChatMessage> = { isWolf: true }) =>
    mgr.postChat(code, { id: `h${++n}`, senderId: sender, senderName: sender, text, timestamp: Date.now(), ...extra });
  const pack = () => mgr.getRoom(code)!.chatMessages.filter((c) => c.isWolf && c.senderId.startsWith('bot_'));
  const run = async (ms = 8000) => {
    for (let t = 0; t < ms; t += 500) {
      await flush();
      mock.timers.tick(500);
    }
    await flush();
  };
  const bot = (id: string) => m().players.find((p) => p.id === id)!;
  return { mgr, code, m, day, say, pack, run, views, bot, bw, bs, bv, bv2, reply: (fn: typeof answer) => (answer = fn) };
}

const withClock = (name: string, fn: () => Promise<void>) =>
  test(name, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      await fn();
    } finally {
      mock.timers.reset();
    }
  });

test('the pack channel takes living pack members in every phase of a match, and nobody else ever', () => {
  const wolf = { isAlive: true, roleId: 'werewolf' as const };
  for (const phase of ['night', 'day_discussion', 'day_voting', 'hunter_revenge'] as Phase[]) {
    assert.equal(canWriteTo('wolf', wolf, phase), true, phase);
    assert.equal(canWriteTo('wolf', { isAlive: true, roleId: 'wolf_pup' }, phase), true, phase);
    assert.equal(canWriteTo('wolf', { isAlive: false, roleId: 'werewolf' }, phase), false, phase);
    for (const roleId of ['villager', 'seer', 'traitor', 'cursed'] as const) assert.equal(canWriteTo('wolf', { isAlive: true, roleId }, phase), false, `${roleId} ${phase}`);
  }
  for (const phase of ['game_over', 'lobby'] as Phase[]) assert.equal(canWriteTo('wolf', wolf, phase), false, phase);
});

test('dawn turns the box back to the village unless words for the pack are being typed; later phases leave it alone', () => {
  assert.equal(tabAtPhaseChange('wolf', 'night', 'day_discussion', true, false), 'main');
  assert.equal(tabAtPhaseChange('wolf', 'night', 'day_discussion', true, true), 'wolf');
  assert.equal(tabAtPhaseChange('wolf', 'day_discussion', 'day_voting', true, false), 'wolf');
  assert.equal(tabAtPhaseChange('main', 'day_discussion', 'day_voting', true, false), 'main');
  assert.equal(tabAtPhaseChange('main', 'day_voting', 'night', true, true), 'wolf');
  assert.equal(tabAtPhaseChange('main', 'day_voting', 'night', false, false), 'main');
  assert.equal(tabAtPhaseChange('wolf', 'night', 'day_discussion', false, true), 'main', 'a wolf who just died has no pack');
});

test('by day the server takes pack lines from the living pack, and reroutes a dead wolf to the ghosts', () => {
  const t = setup();
  for (const phase of ['day_discussion', 'day_voting', 'hunter_revenge'] as Phase[]) {
    t.day(phase);
    assert.equal(t.say('u_w', `${MARK} ${phase}`).ok, true, phase);
    assert.equal(t.say('u_v', `${MARK} fake`).ok, false, phase);
  }
  for (const id of ['u_v', null, t.bs]) assert.ok(!t.mgr.getSanitizedRoomForUser(t.code, id)!.chatMessages.some((c) => c.text.includes(MARK)), String(id));
  assert.ok(t.mgr.getSanitizedRoomForUser(t.code, 'u_w')!.chatMessages.some((c) => c.text.includes(MARK)));
  t.bot('u_w').isAlive = false;
  t.say('u_w', `${MARK} từ cõi chết`);
  const last = t.mgr.getRoom(t.code)!.chatMessages.at(-1)!;
  assert.equal(last.isWolf, undefined);
  assert.equal(last.isGhost, true);
});

test('a Cursed bitten last night is outside the pack all of that day, and is told so without telling anyone else', () => {
  const t = setup();
  t.day();
  (t.m().cursedWolfSince ??= {})['u_w'] = t.m().round;
  assert.equal(t.say('u_w', MARK).ok, false);
  assert.equal(t.mgr.getMatchViewForUser(t.code, 'u_w')!.packLocked, true);
  for (const id of ['u_v', t.bw, t.bs]) assert.ok(!('packLocked' in t.mgr.getMatchViewForUser(t.code, id)!), id);
  t.m().round++;
  assert.equal(t.say('u_w', MARK).ok, true);
  assert.ok(!('packLocked' in t.mgr.getMatchViewForUser(t.code, 'u_w')!));
});

withClock('pack talk by day moves nothing a villager can read, count or time, bot answers included', async () => {
  for (const phase of ['day_discussion', 'day_voting'] as Phase[]) {
    const t = setup('off');
    t.day(phase);
    t.m().botPackOpened = t.m().round;
    const bridge = { isPlayerConnected: () => true } as never;
    const seen = () => {
      const room = t.mgr.getSanitizedRoomForUser(t.code, 'u_v')!;
      const view = t.mgr.getMatchViewForUser(t.code, 'u_v', 1)!;
      return JSON.stringify([room, view, t.m().voteTalkAt ?? null, t.m().phaseEndsAt, earlyVoteCloseAt(t.m(), bridge)]);
    };
    const before = seen();
    assert.equal(t.say('u_w', 'mình nghe đây').ok, true);
    await t.run();
    assert.ok(t.pack().length >= 1, 'a bot wolf answered');
    assert.equal(seen(), before, phase);
  }
});

withClock('by day a bot wolf answers about the table, never about biting (AI off)', async () => {
  const t = setup('off');
  t.day();
  t.m().botPackOpened = t.m().round;
  const villager = t.bot(t.bv).name.replace(' (Bot)', '');
  for (const text of ['ai đây?', `dồn phiếu ${villager} nhé`, `tha ${villager} đi`, 'ok', 'who do we vote?', 'nghe không', 'chốt đi', 'sao giờ?', 'ừm', 'thế nào']) {
    const before = t.pack().length;
    t.say('u_w', text);
    await t.run();
    assert.ok(t.pack().length > before, text);
  }
  for (const line of t.pack()) {
    assert.doesNotMatch(line.text, BITE);
    assert.doesNotMatch(line.textEn!, BITE);
  }
});

withClock('the pack bot opens the day once, only when a living person can read it and nobody has spoken yet', async () => {
  const t = setup('off');
  t.day();
  t.mgr.botAi!.poke(t.code);
  await t.run(30_000);
  assert.equal(t.pack().length, 1);
  assert.doesNotMatch(t.pack()[0].text, BITE);
  t.mgr.botAi!.poke(t.code);
  t.day('day_voting');
  t.mgr.botAi!.poke(t.code);
  await t.run(30_000);
  assert.equal(t.pack().length, 1, 'once a day');

  const spoke = setup('off');
  spoke.day();
  spoke.say('u_w', 'chào bầy');
  await spoke.run(30_000);
  assert.equal(spoke.pack().length, 1, 'the answer only');

  for (const [why, make] of [
    ['lone human wolf', () => setup('off', { bw: 'villager' })],
    ['no person reads the pack', () => setup('off', { w: 'villager' })],
  ] as const) {
    const alone = make();
    alone.day();
    alone.mgr.botAi!.poke(alone.code);
    await alone.run(30_000);
    assert.equal(alone.pack().length, 0, why);
  }
});

const table = [
  { id: 'p1', name: 'An', isAlive: true },
  { id: 'p2', name: 'Bình', isAlive: true },
  { id: 'p3', name: 'Chi (Bot)', isAlive: true },
  { id: 'p4', name: 'Dũng', isAlive: false },
] as Player[];

test('the pack\'s vote wish: the latest word wins, sparing beats hanging, seats count', () => {
  assert.deepEqual(packVoteWish(['dồn phiếu Bình đi'], table), { target: 'p2', spare: [] });
  assert.deepEqual(packVoteWish(['treo số 3 nhé'], table), { target: 'p3', spare: [] });
  assert.deepEqual(packVoteWish(['treo An', 'đừng treo An, vote Chi'], table), { target: 'p3', spare: ['p1'] });
  assert.deepEqual(packVoteWish(['vote Chi', 'thôi tha Chi đi'], table), { target: null, spare: ['p3'] });
  assert.deepEqual(packVoteWish(["don't vote Bình"], table), { target: null, spare: ['p2'] });
  assert.deepEqual(packVoteWish(['Bình hơi lạ nhỉ', 'vote Dũng'], table), { target: null, spare: [] });
});

test('a bot wolf usually follows the wish and sometimes argues; it never votes itself or outside the candidates', () => {
  const cands = ['p1', 'p2', 'p3'];
  let followed = 0;
  let spared = 0;
  for (let i = 0; i < 300; i++) {
    const t = packBallot(`bot_${i}`, 1, 'p1', { target: 'p2', spare: [] }, cands);
    assert.ok(t === 'p1' || t === 'p2');
    if (t === 'p2') followed++;
    const s = packBallot(`bot_${i}`, 1, 'p1', { target: null, spare: ['p1'] }, cands);
    assert.ok(cands.includes(s));
    if (s !== 'p1') spared++;
  }
  for (const n of [followed, spared]) assert.ok(n > 150 && n < 290, String(n));
  assert.equal(packBallot('bot_1', 1, 'p1', { target: 'p9', spare: [] }, cands), 'p1');
  assert.equal(packBallot('p2', 1, 'p1', { target: 'p2', spare: [] }, cands), 'p1');
});

withClock('a bot wolf\'s first ballot takes the pack wish in (AI off)', async () => {
  let moved = 0;
  for (let i = 0; i < 24; i++) {
    const t = setup('off');
    t.day('day_voting');
    t.m().botPackOpened = t.m().round;
    t.m().round = i + 1;
    t.m().dayVotes = [];
    t.m().botVotePlan = [{ botId: t.bw, askAt: Date.now() + 60_000, at: Date.now() + 60_000 }];
    t.say('u_w', `dồn phiếu ${t.bot(t.bv).name} nhé`);
    await t.run(5000);
    t.mgr.tickRoom(t.code, Date.now() + 60_000);
    if (t.m().dayVotes.find((v) => v.voterId === t.bw)?.targetId === t.bv) moved++;
  }
  assert.ok(moved >= 10, `${moved}/24`);
});

/** Voting is open and the bot wolf has already voted the seer. */
function voted(mode: 'off' | 'ok', round = 1) {
  const t = setup(mode);
  t.day('day_voting');
  t.m().botPackOpened = t.m().round = round;
  t.m().botVotePlan = [];
  t.m().dayVotes = [{ voterId: t.bw, targetId: t.bs }];
  return t;
}

withClock('after a bot wolf has voted, pack talk with a silent village moves nothing, and the pack hears why', async () => {
  for (const mode of ['off', 'ok'] as const) {
    for (let round = 1; round <= 8; round++) {
      const t = voted(mode, round);
      t.mgr.botAi!.poke(t.code);
      await t.run(1000);
      const villageSees = () => JSON.stringify([t.mgr.getSanitizedRoomForUser(t.code, 'u_v'), t.m().dayVotes]);
      const before = villageSees();
      t.say('u_w', `dồn phiếu ${t.bot(t.bv).name} nhé`);
      await t.run(30_000);
      assert.equal(villageSees(), before, `${mode} round ${round}`);
      assert.match(t.pack().at(-1)!.text, /(Mình|Phiếu mình).*(bỏ|giữ)/, `${mode} round ${round}: ${t.pack().at(-1)!.text}`);
      assert.doesNotMatch(t.pack().at(-1)!.text, /hùa|theo/);
    }
  }
});

withClock('a bot wolf that already voted what the pack asks for says yes, never argues against its own ballot', async () => {
  for (let round = 1; round <= 12; round++) {
    const t = voted('off', round);
    t.say('u_w', `dồn phiếu ${t.bot(t.bs).name} nhé`);
    await t.run(8000);
    assert.doesNotMatch(t.pack().at(-1)!.text, /Khoan|Mình ngại|lỡ bỏ|bỏ rồi/, `round ${round}`);
  }
});

// Same moves at the table, with and without pack talk after the first ballot: the villager must see no difference.
// Math.random is pinned, so nothing but the pack talk can tell the two runs apart. The models: one is never moved, one
// always is, and one does whatever the question says has been decided.
const MODELS = {
  keep: (v: BotAiView) => v.revote!.current,
  moves: (v: BotAiView) => v.players.filter((p) => p.alive && p.id !== v.self.id && !v.pack?.includes(p.id) && p.id !== v.revote!.current).at(-1)!.id,
  obeys: (v: BotAiView) => (v.revote as { to?: string }).to ?? v.revote!.current,
};
const TABLE = ['nobody', 'a villager argues', 'the leading bot defends itself', 'the human wolf types a meaningless line'] as const;

withClock('after the first ballot, everything a villager sees is the same with and without pack talk', async () => {
  const random = Math.random;
  const differ = new Set<string>();
  try {
    for (const mode of ['off', 'ok'] as const) {
      for (const [name, model] of Object.entries(MODELS)) {
        if (mode === 'off' && name !== 'keep') continue;
        for (const table of TABLE) {
          for (const pin of [0, 0.4, 0.99]) {
            const seen = async (talk: boolean) => {
              mock.timers.reset();
              mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
              let seed = 7; // the same bot ids, so the same tempers, in both runs
              Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
              const t = setup(mode);
              Math.random = () => pin;
              t.day('day_voting');
              t.m().botPackOpened = t.m().round;
              t.m().botVotePlan = [];
              t.m().phaseEndsAt = Date.now() + 600_000;
              const lead = table === 'the leading bot defends itself' ? t.bv2 : t.bs;
              t.m().dayVotes = [t.bw, t.bv, t.bv2, t.bs].filter((x) => x !== lead).map((voterId) => ({ voterId, targetId: lead }));
              if (table !== 'the leading bot defends itself') t.m().botDefend = { round: t.m().round, ids: [t.bw, t.bs, t.bv, t.bv2] };
              t.reply((view) => (view.kind === 'vote' && view.revote ? { kind: 'vote', target: model(view) } : { kind: 'chat', vi: 'ừ để xem', en: 'let us see' }));
              if (table !== 'the leading bot defends itself') {
                t.mgr.botAi!.poke(t.code);
                await t.run(1000);
              }
              if (talk) t.say('u_w', `dồn phiếu ${t.bot(t.bv).name} nhé`);
              await t.run(4000);
              if (table === 'a villager argues') t.say('u_v', 'hmm', {});
              else if (table === 'the human wolf types a meaningless line') t.say('u_w', '.', {});
              else t.mgr.botAi!.poke(t.code);
              await t.run(30_000);
              const lines = t.mgr.getSanitizedRoomForUser(t.code, 'u_v')!.chatMessages.map((c) => [c.senderId.startsWith('bot_') ? c.id : '', c.senderId, c.text]);
              assert.ok(t.m().dayVotes.length >= 3, `the vote is still open: ${mode} ${name} ${table} ${t.m().phase} ${JSON.stringify(t.m().dayVotes)}`);
              return JSON.stringify({ lines, votes: t.m().dayVotes, phase: t.m().phase });
            };
            if ((await seen(true)) !== (await seen(false))) differ.add(`AI ${mode}, model ${name}, ${table}`);
          }
        }
      }
    }
  } finally {
    Math.random = random;
  }
  assert.deepEqual([...differ], []);
});

test('a spared name sends the wolf to the most voted player outside the pack, ties split between bots', () => {
  const cands = ['p1', 'p2', 'p3', 'p4'];
  const wish = { target: null, spare: ['p1'] };
  const picks = (votes: Array<{ targetId: string }>) =>
    Array.from({ length: 200 }, (_, i) => packBallot(`bot_${i}`, 1, 'p1', wish, cands, votes)).filter((t) => t !== 'p1');
  assert.deepEqual([...new Set(picks([{ targetId: 'p3' }, { targetId: 'p3' }, { targetId: 'p2' }, { targetId: 'p1' }]))], ['p3']);
  assert.deepEqual([...new Set(picks([]))].sort(), ['p2', 'p3', 'p4']);
});

withClock('AI on: the vote prompt carries today\'s pack talk for a wolf only, and nothing said aloud may come from it', async () => {
  const t = setup('ok');
  t.day('day_voting');
  t.m().botPackOpened = t.m().round;
  t.say('u_w', `${MARK} tha Vera nhé`);
  const view = buildOnlineBotView('vote', t.mgr.getRoom(t.code)!, t.m(), t.bot(t.bw));
  assert.ok(view.wolfTalk?.some((w) => w.text.includes(MARK)));
  assert.match(buildBotAiPrompt(view).user, /night or day/);
  const solo = sanitizeBotAiView(view)!;
  assert.equal(solo.wolfTalk?.length, view.wolfTalk!.length, 'the Solo route keeps it');
  const said = parseBotAiDecision({ ...view, revote: { current: t.bv } }, JSON.stringify({ target: 'abstain', vi: `${MARK} bầy bảo tha`, en: 'pack said' }));
  assert.deepEqual(said, { kind: 'vote', target: ABSTAIN });
  for (const id of [t.bs, t.bv]) {
    const v = buildOnlineBotView('vote', t.mgr.getRoom(t.code)!, t.m(), t.bot(id));
    assert.ok(!(JSON.stringify(v) + buildBotAiPrompt(v).user).includes(MARK));
  }
  // the pack bot's village lines never see the pack talk, nor hear that there is one
  const aloud = buildOnlineBotView('chat', t.mgr.getRoom(t.code)!, t.m(), t.bot(t.bw));
  const prompt = buildBotAiPrompt(aloud).user;
  assert.ok(!prompt.includes(MARK));
  assert.doesNotMatch(prompt, /wolf pack|allies|private chat/);
});

withClock('AI on: in the pack channel by day the bot is asked about the vote, not the bite', async () => {
  const t = setup('ok');
  t.day();
  t.m().botPackOpened = t.m().round;
  t.say('u_w', 'hôm nay tính sao?');
  await t.run();
  const view = t.views.find((v) => v.wolfChannel)!;
  const prompt = buildBotAiPrompt(view).user;
  assert.match(prompt, /It is DAY/);
  assert.doesNotMatch(prompt, /It is NIGHT|Possible victims/);
});

test('a Cursed bot bitten last night is not sent the pack talk', () => {
  const t = setup();
  t.day();
  t.say('u_w', MARK);
  (t.m().cursedWolfSince ??= {})[t.bw] = t.m().round;
  const view = buildOnlineBotView('vote', t.mgr.getRoom(t.code)!, t.m(), t.bot(t.bw));
  assert.equal(view.wolfTalk, undefined);
});

withClock('a pack line drives nothing public: no held-back table line moves because of it', async () => {
  const t = setup('off');
  t.day();
  t.m().botPackOpened = t.m().round;
  await flush();
  t.m().botDayLines = [{ id: 'bot_day_1', senderId: t.bv, senderName: 'x', text: 'câu của làng', textEn: 'table line', timestamp: Date.now() }];
  t.say('u_w', 'nghe không?');
  await flush();
  assert.equal(t.m().botDayLines?.length, 1);
});

// ---------- two players sharing a word of their names ----------
const shared = ['Sói Người', 'Lan Anh', 'Đức Anh (Bot)', 'Gia Bảo', 'Bảo Trâm', 'Lan Chi', 'Lan Chi 2'].map((name, i) => ({ id: `p${i + 1}`, name, isAlive: true }));

test('pack wish: a full name claims its words, so it never lands on a player who shares one', () => {
  for (const [line, target, spare] of [
    ['treo Đức Anh đi', 'p3', []],
    ['treo Lan Anh', 'p2', []],
    ['treo Bảo Trâm nhé', 'p5', []],
    ['treo Gia Bảo', 'p4', []],
    ['tha Bảo Trâm', null, ['p5']],
    ['treo Lan Chi 2', 'p7', []],
    ['treo Lan Chi', 'p6', []],
    ['treo Trâm', 'p5', []],
    ['treo số 4', 'p4', []],
    ['treo số 3, tha Lan Anh', 'p3', ['p2']],
    // typed without accents
    ['treo duc anh', 'p3', []],
    ['treo bao tram', 'p5', []],
    ['tha bao tram', null, ['p5']],
    ['dung treo Gia Bao', null, ['p4']],
    ['treo Duc Anh đi', 'p3', []],
    // two players answer to "Anh": nobody is named, the bot chooses as if the pack had said nothing
    ['treo Anh đi', null, []],
    ['tha Anh', null, []],
    ['treo anh ay', null, []],
    // "bao giờ" is not Bảo
    ['bao giờ mới treo đây', null, []],
  ] as Array<[string, string | null, string[]]>) assert.deepEqual(packVoteWish([line], shared), { target, spare }, line);
  // a dead player's full name still claims it
  const gone = shared.map((p) => ({ ...p, isAlive: p.id !== 'p3' }));
  assert.deepEqual(packVoteWish(['treo Đức Anh'], gone), { target: null, spare: [] });
});

test('night prey, a bot called by name and the vote signals read names the same way', () => {
  const table = ['Sói', 'Anh', 'Đức Anh', 'Lan Chi', 'Lan Chi 2', 'An'].map((name, i) => ({ id: `p${i + 1}`, name, isAlive: true, roleId: i ? 'villager' : 'werewolf' })) as never[];
  const prey = (s: string) => (namedPrey(s, table) as { id: string } | null)?.id ?? null;
  assert.equal(prey('cắn Đức Anh'), 'p3');
  assert.equal(prey('can duc anh di'), 'p3');
  assert.equal(prey('cắn Lan Chi 2'), 'p5');
  assert.equal(prey('cắn Anh'), 'p2');
  assert.equal(prey('dung can duc anh'), null);
  assert.equal(prey('khong nen giet Lan Chi'), null);

  const names = ['Lan Anh', 'Đức Anh (Bot)', 'Gia Bảo', 'Bảo Trâm', 'An'];
  const called = (s: string) => names.filter((n) => mentionsName(s, n, names));
  assert.deepEqual(called('Đức Anh ơi, sao im thế?'), ['Đức Anh (Bot)']);
  assert.deepEqual(called('Bảo Trâm nghĩ sao?'), ['Bảo Trâm']);
  assert.deepEqual(called('bao tram noi di'), ['Bảo Trâm']);
  assert.deepEqual(called('Anh ơi, nói đi'), [], 'two answer to it');
  assert.deepEqual(called('bạn nào cũng được'), [], '"An" is not inside "bạn"');
  assert.deepEqual(called('An và Trâm đâu rồi'), ['Bảo Trâm', 'An']);
  assert.equal(replyFrom('Chi', 'Bảo Trâm ơi', 'Gia Bảo', names)!.toMe, false);

  const seats = names.map((name, i) => ({ id: `p${i + 1}`, name, isAlive: true, roleId: 'villager' })) as never[];
  const signals = extractChatVoteSignals([{ senderId: 'p1', text: 'mình vote Đức Anh' }, { senderId: 'p3', text: 'vote Bảo Trâm' }], seats);
  assert.deepEqual([...(signals.suspectsByVoter.p1 ?? [])], ['p2']);
  assert.deepEqual([...(signals.suspectsByVoter.p3 ?? [])], ['p4']);
});

test('the one hanged or bitten is the name after the verb: an everyday word before it is not a player', () => {
  const bots = ['Minh Khôi', 'Thảo Vy', 'Gia Bảo', 'Lan Anh', 'Tuấn Kiệt', 'Bảo Trâm', 'Đức Anh', 'Hải Đăng'].map((name, i) => ({ id: name, name, isAlive: true, seat: i }));
  for (const [line, target] of [
    ['minh bao treo Tuan Kiet', 'Tuấn Kiệt'],
    ['mình bảo treo Tuấn Kiệt', 'Tuấn Kiệt'],
    ['bao nay treo Vy', null],
    ['bảo nãy treo Vy', null],
    ['minh dang tinh treo Kiet', 'Tuấn Kiệt'],
    ['mình đang tính treo Kiệt', 'Tuấn Kiệt'],
    ['mình bảo treo Kiệt đi', 'Tuấn Kiệt'],
    ['minh bao treo Kiet di', 'Tuấn Kiệt'],
    ['treo Kiet di', 'Tuấn Kiệt'],
    ['treo Kiệt đi', 'Tuấn Kiệt'],
    // nothing but particles after the verb: the name stands before it
    ['Kiệt treo đi', 'Tuấn Kiệt'],
    ['Kiet treo di', 'Tuấn Kiệt'],
    ['Kiệt thì treo thôi nhé', 'Tuấn Kiệt'],
    ['Kiệt treo đi mọi người', 'Tuấn Kiệt'],
    ['mình bảo treo nó đi', null],
  ] as Array<[string, string | null]>) assert.equal(packVoteWish([line], bots).target, target, line);
  for (const line of ['mình đang tính tha Kiệt', 'minh dang tinh tha Kiet', 'bao dung treo Kiet', 'Kiệt thì đừng treo']) assert.deepEqual(packVoteWish([line], bots), { target: null, spare: ['Tuấn Kiệt'] }, line);

  const table = ['Sói', 'Tú', 'Nam', 'An'].map((name, i) => ({ id: name, name, isAlive: true, roleId: i ? 'villager' : 'werewolf' })) as never[];
  const prey = (s: string) => (namedPrey(s, table) as { id: string } | null)?.id ?? null;
  for (const [line, who] of [
    ['tu tu da', null],
    ['từ từ đã', null],
    ['tu tu da, cắn Nam', 'Nam'],
    ['cắn Tú', 'Tú'],
    ['can Tu', 'Tú'],
    ['Tú cắn đi', 'Tú'],
    ['Tu can di', 'Tú'],
    ['Tú đi', 'Tú'],
    ['An', 'An'],
    ['tu tu roi can Nam', 'Nam'],
  ] as Array<[string, string | null]>) assert.equal(prey(line), who, line);
});
