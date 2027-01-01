// The bots' heads and turn-taking through the real code of both modes (Online room, Solo table), no browser.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, type RealtimeChatMessage } from './realtimeRooms.ts';
import { createOnlineBotAi, buildOnlineBotView } from './onlineBotAi.ts';
import { startPast } from './testGate.ts';
import { buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, ABSTAIN, type BotAiDecision, type BotAiView } from '../game/botAi.ts';
import { mindOf, onSoloTyping, type BotMinds } from '../game/botMind.ts';
import { lineFault, scriptedLine } from '../game/botVoice.ts';
import { personaOf } from '../game/botPersona.ts';
import { personaIn } from '../game/botRun.ts';
import { parseClaim } from '../game/claims.ts';
import { newTable, stances, tableAsk, tableDone, tableDue, tableNextAt, tableReload, tableSync, type TableCtx } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { claimHead, claimProven, nailedBy, sway } from '../game/botMind.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { createAIMatchBrain, recordBotSeerInspection } from '../game/smartAI.ts';
import { computeSmartBotDayVotes } from '../game/autoGM.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const run = async (ms: number) => {
  for (let t = 0; t < ms; t += 500) {
    await flush();
    mock.timers.tick(500);
  }
  await flush();
};
const withClock = (name: string, fn: () => Promise<void>) =>
  test(name, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
    try {
      await fn();
    } finally {
      mock.timers.reset();
    }
  });

type Answer = (view: BotAiView) => unknown;

const CAST: Array<[string, RoleId]> = [
  ['Cyan', 'villager'],
  ['Bảo Trâm', 'seer'],
  ['Minh Khôi', 'werewolf'],
  ['Lan Anh', 'villager'],
  ['Hoàng Nam', 'villager'],
  ['Tuấn Kiệt', 'villager'],
  ['Đức Anh', 'werewolf'],
  ['Gia Bảo', 'villager'],
  ['Thảo Vy', 'bodyguard'],
  ['Quỳnh Anh', 'villager'],
];

/** An Online day with one person ("Cyan") and nine bots carrying the cast's names, already at day talk. */
function day(answer: Answer = () => null, on = true, allowed: (reserve: number) => boolean = () => true) {
  const views: BotAiView[] = [];
  const ai = {
    invalidate() {},
    noteFallback() {},
    peek: () => on,
    warm: () => Promise.resolve(),
    chatAllowed: (_match: unknown, _answered: number, _share: number, reserve = 0) => allowed(reserve),
    decide(view: BotAiView) {
      views.push(view);
      return Promise.resolve(answer(view));
    },
  };
  const mgr = new RealtimeRoomManager();
  const code = 'TABLE';
  mgr.createOrJoinRoom(code, { id: 'u_c', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: CAST.length, timerConfig: { nightActionSec: 10, dayDiscussSec: 90, dayVoteSec: 90 } });
  mgr.fillBots(code, 'u_c');
  const room = (mgr as unknown as { rooms: Map<string, { participants: Array<{ id: string; name: string }> }> }).rooms.get(code)!;
  room.participants.forEach((p, i) => (p.name = CAST[i][0]));
  const id = Object.fromEntries(room.participants.map((p) => [p.name, p.id]));
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
  assert.ok(startPast(mgr, code, 'u_c', { customRoles: Object.fromEntries(CAST.map(([n, r]) => [id[n], r])) }).ok);
  const m = () => mgr.getMatchState(code)!;
  Object.assign(m(), { phase: 'day_discussion', gate: undefined, dayStartedAt: Date.now(), phaseEndsAt: Date.now() + 90_000, botDayLines: undefined });
  let n = 0;
  const say = (who: string, text: string) => {
    const msg: RealtimeChatMessage = { id: `${who === 'Cyan' ? 'h' : 'x'}${++n}`, senderId: id[who], senderName: who, text, timestamp: Date.now(), isSystem: false, isGhost: false };
    if (who === 'Cyan') assert.ok(mgr.postChat(code, msg).ok);
    else {
      mgr.withLive(code, (_r, _m, bridge) => (bridge.appendChat(msg), true));
      mgr.botAi!.poke(code);
    }
  };
  const toVote = (voteMs = 90_000) => {
    m().phaseEndsAt = Date.now();
    mgr.tickRoom(code, Date.now());
    assert.equal(m().phase, 'day_voting');
    m().phaseEndsAt = m().dayVotingBaseEndsAt = Date.now() + voteMs;
    mgr.botAi!.poke(code);
  };
  /** Time passes and the room is ticked, as the server's own timer would. */
  const wait = async (ms: number) => {
    for (let t = 0; t < ms; t += 500) {
      await run(500);
      if (m().phase === 'day_voting' && Date.now() < m().phaseEndsAt) mgr.tickRoom(code, Date.now());
    }
  };
  const votes = () => new Map(m().dayVotes.map((v) => [v.voterId, v.targetId]));
  const chat = () => mgr.getRoom(code)!.chatMessages.filter((c) => !c.isSystem);
  return { mgr, ai, code, id, m, say, toVote, votes, chat, views, wait };
}

withClock('twenty seats on the usual cap of 120 calls: a person still gets an answer from the model on day 1', async () => {
  const kept: number[] = [];
  const answered: BotAiView[] = [];
  const ai = {
    invalidate() {},
    noteFallback() {},
    peek: () => true,
    warm: () => Promise.resolve(),
    chatAllowed: (_m: unknown, _n: number, _share: number, reserve = 0) => (kept.push(reserve), reserve < 120),
    decide: (view: BotAiView) => (view.replyTo ? (answered.push(view), Promise.resolve({ kind: 'chat', vi: 'chào nha' })) : Promise.resolve(null)),
  };
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('BIG', { id: 'u_c', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 20, timerConfig: { nightActionSec: 10, dayDiscussSec: 90, dayVoteSec: 90 } });
  mgr.fillBots('BIG', 'u_c');
  mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
  assert.ok(startPast(mgr, 'BIG', 'u_c', {}).ok);
  Object.assign(mgr.getMatchState('BIG')!, { phase: 'day_discussion', gate: undefined, dayStartedAt: Date.now(), phaseEndsAt: Date.now() + 90_000 });
  assert.ok(mgr.postChat('BIG', { id: 'h1', senderId: 'u_c', senderName: 'Cyan', text: 'hello ae', timestamp: Date.now(), isSystem: false, isGhost: false }).ok);
  await run(8000);
  assert.ok(answered.length >= 1, `no answer asked; calls kept back: ${[...new Set(kept)].join(', ')}`);
});

withClock('the morning of day 1: with nothing said, no seat is picked on by more than two bots', async () => {
  const random = Math.random;
  let seed = 7;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  try {
    for (let match = 0; match < 25; match++) {
      const t = day(() => null, false);
      t.mgr.botAi!.poke(t.code);
      await run(20_000);
      const heads = Object.values(t.id).filter((id) => id !== t.id.Cyan).map((id) => t.m().botMinds?.minds[id]?.hunches[0]?.id);
      assert.ok(heads.every(Boolean), 'every bot has had its morning');
      const on = Object.entries(t.id).map(([name, id]) => [name, heads.filter((x) => x === id).length] as const);
      assert.ok(on.every(([, n]) => n <= 2), `match ${match}: ${on.filter(([, n]) => n > 2).join(' ')}`);
    }
  } finally {
    Math.random = random;
  }
});

test('a last call pulls two who are on neither front runner and not sure, to the first name', () => {
  const t = newTable();
  const minds = emptyMinds();
  const seats = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'].map((id) => ({ id, name: id.toUpperCase(), alive: true, bot: true }));
  const ctx = { matchKey: 'm', day: 2, phase: 'day_voting', endsAt: 100_000, dayStartedAt: 0, seats, votes: [] as Array<{ voterId: string; targetId: string }>, chat: [], minds, rng: () => 0.5 };
  tableSync(t, { ...ctx, now: 1000 });
  mindOf(minds, 'b7').vote = { target: 'b6', why: '', sure: 3 };
  const votes = [['b3', 'b1'], ['b4', 'b1'], ['b1', 'b2'], ['b2', 'b3'], ['b5', 'b4'], ['b6', 'b5'], ['b7', 'b6']].map(([voterId, targetId]) => ({ voterId, targetId }));
  tableSync(t, { ...ctx, now: 95_000, votes });
  const piles = t.jobs.filter((j) => j.kind === 'pile');
  const pulled = piles.filter((j) => j.pulled);
  assert.equal(pulled.length, 2, JSON.stringify(piles));
  assert.ok(pulled.every((j) => j.targets?.join() === 'b1' && ['b2', 'b5', 'b6'].includes(j.botId)), JSON.stringify(pulled));
  assert.equal(new Set(piles.map((j) => j.botId)).size, piles.length, 'one job a bot');
});

withClock('Online, day 1: the called name gets the two pulled along even when nobody follows on a whim', async () => {
  const t = day(() => null, false);
  // every draw comes out high: nobody closes ranks by itself
  t.mgr.rng = () => 0.999;
  t.toVote();
  const to = (who: string, names: string[]) => names.map((n) => ({ voterId: t.id[n], targetId: t.id[who] }));
  Object.assign(t.m(), {
    dayBotVotesComputed: true,
    botVotePlan: [],
    dayVotes: [
      ...to('Lan Anh', ['Hoàng Nam', 'Tuấn Kiệt', 'Gia Bảo']),
      ...to('Quỳnh Anh', ['Thảo Vy', 'Lan Anh']),
      ...to('Hoàng Nam', ['Bảo Trâm']),
      ...to('Tuấn Kiệt', ['Minh Khôi']),
      ...to('Gia Bảo', ['Đức Anh']),
      ...to('Thảo Vy', ['Quỳnh Anh']),
    ],
  });
  t.mgr.botAi!.poke(t.code);
  await t.wait(75_000);
  const on = [...t.votes().values()].filter((x) => x === t.id['Lan Anh']).length;
  assert.equal(on, 5, `${on}`);
});

const VILLAGE = ['Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Gia Bảo', 'Thảo Vy', 'Quỳnh Anh'];
const promptOf = (v: BotAiView) => buildBotAiPrompt(v).user;

withClock('Online: a Seer names a Wolf and dies that night: the claim stays in every prompt and the village goes for the Wolf', async () => {
  const t = day();
  const trusted = t.id['Bảo Trâm'];
  Object.assign(t.m(), { botSeerId: trusted, checkedIdsByBotSeer: [t.id['Minh Khôi']], knownWolfIdsByBotSeer: [t.id['Minh Khôi']] });
  await run(2000);
  t.say('Bảo Trâm', 'mọi người nghe này, mình là Tiên Tri. Khôi soi ra Sói, đừng để nó thoát hôm nay');
  await run(20_000);
  const minds = t.m().botMinds!;
  for (const name of VILLAGE) assert.equal(mindOf(minds, t.id[name]).suspects[0]?.id, t.id['Minh Khôi'], `${name} heard the claim at once`);
  // thirty lines of other talk, then the night takes the Seer
  for (let i = 0; i < 30; i++) t.say('Cyan', `chuyện phiếm số ${i}`);
  await run(5000);
  const m = t.m();
  m.players.find((p) => p.id === t.id['Bảo Trâm'])!.isAlive = false;
  (m.publicLog ??= { deaths: [], rounds: [] }).deaths.push({ id: t.id['Bảo Trâm'], round: m.round + 1, how: 'night' });
  Object.assign(m, { round: m.round + 1, phase: 'day_discussion', dayStartedAt: Date.now(), phaseEndsAt: Date.now() + 90_000, dayVotes: [], botDayLines: undefined, botVotePlan: undefined });
  t.views.length = 0;
  t.mgr.botAi!.poke(t.code);
  await run(30_000);
  const prompt = promptOf(t.views.find((v) => v.self.id === t.id['Lan Anh'] || v.self.id === t.id['Hoàng Nam'])!);
  assert.match(prompt, /Trâm» nhận là Tiên Tri, bảo soi ra «?Khôi»? là SÓI/);
  assert.match(prompt, /bị cắn chết ngay đêm đó/);
  t.toVote();
  await t.wait(70_000);
  const on = VILLAGE.filter((name) => t.votes().get(t.id[name]) === t.id['Minh Khôi']);
  assert.ok(on.length >= 5, `only ${on.join(', ')} went for the Wolf the dead Seer named`);
});

withClock('Online: "sao vote t" is answered by one who did, with the reason it really holds', async () => {
  const t = day();
  t.toVote();
  // late voters take until a little past half of the 90 s vote
  await t.wait(60_000);
  const m = t.m();
  // one bot holds a vote on Cyan for a reason of its own; the rest are elsewhere
  assert.ok(m.dayVotes.length >= 9, 'every bot has voted');
  for (const v of m.dayVotes) v.targetId = v.voterId === t.id['Lan Anh'] ? t.id.Cyan : ABSTAIN;
  mindOf(m.botMinds!, t.id['Lan Anh']).vote = { target: t.id.Cyan, why: 'cười đểu từ đầu ván', sure: 2 };
  m.botMinds!.table!.jobs = [];
  m.botMinds!.table!.piled = true;
  t.views.length = 0;
  t.say('Cyan', 'ủa sao vote t v');
  await t.wait(8000);
  const asked = t.views.filter((v) => v.replyTo?.text.includes('sao vote') || v.args?.some((a) => a.text.includes('sao vote')));
  assert.ok(asked.length >= 1);
  assert.deepEqual([...new Set(asked.map((v) => v.self.id))], [t.id['Lan Anh']], 'the one who voted answers');
  assert.match(promptOf(asked[0]), /cười đểu từ đầu ván/);
});

withClock('Online: the 1st, 5th and 10th argument each reach every bot voting the person, asked before or not, and after the room sleeps', async () => {
  const stay: Answer = (v) => (v.revote ? { kind: 'vote', target: v.revote.current, heard: 0 } : null);
  const t = day(stay);
  t.toVote(3_600_000);
  await t.wait(60_000);
  const m = () => t.m();
  const mine = ['Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Gia Bảo', 'Đức Anh'].map((n) => t.id[n]);
  const late = t.id['Thảo Vy'];
  for (const v of m().dayVotes) v.targetId = mine.includes(v.voterId) ? t.id.Cyan : ABSTAIN;
  for (let k = 1; k <= 10; k++) {
    if (k === 5) {
      // the Durable Object slept: a new bot service reads the same match
      t.mgr.botAi = createOnlineBotAi({ ai: t.ai as never, rooms: t.mgr, onChange() {} });
    }
    // a bot that was never asked joins the voters late
    if (k === 10) m().dayVotes.find((v) => v.voterId === late)!.targetId = t.id.Cyan;
    t.views.length = 0;
    t.say('Cyan', `tin t đi mà, lần ${k}`);
    await t.wait(30_000);
    if (![1, 5, 10].includes(k)) continue;
    // sorted once for the table, weighed by each: it is in every voter's ballot as heard
    assert.ok(t.views.some((v) => v.hear && v.args?.some((a) => a.text.includes(`lần ${k}`))), `argument ${k} was never sorted`);
    for (const voter of [...mine, ...(k === 10 ? [late] : [])]) assert.ok(m().botMinds!.minds[voter].vote!.lines?.some((l) => l.includes(`lần ${k}`)), `argument ${k} never reached ${voter}`);
  }
});

withClock('Online: a bot never runs two turns at once, however slow the model and however much is said', async () => {
  const open = new Map<string, number>();
  let worst = 0;
  const release: Array<() => void> = [];
  const t = day((v) => {
    if (v.kind === 'vote' && !v.revote) return null;
    const n = (open.get(v.self.id) ?? 0) + 1;
    open.set(v.self.id, n);
    worst = Math.max(worst, n);
    return new Promise((r) =>
      release.push(() => {
        open.set(v.self.id, open.get(v.self.id)! - 1);
        r(null);
      })
    );
  });
  // inside the answer deadline: past it the turn is over and a late model is ignored
  for (let i = 0; i < 12; i++) {
    t.say('Cyan', `Lan Anh ơi nghe nè ${i}`);
    await run(1000);
  }
  assert.equal(worst, 1);
  release.splice(0).forEach((f) => f());
});

for (const mode of ['off', 'fail', 'hang', 'partial'] as const) {
  withClock(`Online, AI ${mode}: a whole match plays to the end and no bot line is empty`, async () => {
    const t = day((v) => (mode === 'hang' ? new Promise(() => {}) : mode === 'partial' ? { kind: v.kind === 'vote' ? 'vote' : v.kind } : null), mode !== 'off');
    for (let i = 0; i < 3000 && t.m().phase !== 'game_over'; i++) {
      if (t.m().gate) t.mgr.tickRoom(t.code, Date.now() + 120_000);
      mock.timers.tick(2000);
      await flush();
      t.mgr.tickRoom(t.code, Date.now());
    }
    assert.equal(t.m().phase, 'game_over');
    assert.ok(t.chat().every((c) => c.text.trim() && c.textEn !== ''));
  });
}

withClock('each bot reads the seats in its own order, and the person is not always first', async () => {
  const t = day();
  const match = t.m();
  // over many matches, not one random draw: each of eight seats should lead about one time in eight
  const firsts = Array.from({ length: 40 }, (_, seed) =>
    match.players
      .filter((p) => p.id !== t.id.Cyan)
      .map((p) => /Còn sống: «?([^,»(]+)/.exec(promptOf(buildOnlineBotView('chat', { chatMessages: [] }, { ...match, matchId: seed + 1 }, p)))![1].trim())
  ).flat();
  assert.ok(new Set(firsts).size >= 7, [...new Set(firsts)].join(' | '));
  const cyan = firsts.filter((n) => n === 'Cyan').length / firsts.length;
  assert.ok(cyan < 0.25, `${cyan}`);
});

test('a table left silent with no nudge to give does not wake every millisecond', () => {
  const t = { ...newTable(), key: 'k', nudges: 4, lineAt: 1000, nextTalk: 500 };
  assert.ok(tableNextAt(t, 100_000, 200_000)! - 100_000 >= 500);
});

test('every canned Seer claim reads as a claim naming the Wolf, in every voice', () => {
  const players = CAST.map(([name]) => ({ id: name, name }));
  for (const [name] of CAST.slice(1)) {
    for (let i = 0; i < 40; i++) {
      const line = scriptedLine('seerClaim', { persona: personaOf(name), name: 'Khôi', rng: () => i / 40 }).vi;
      const read = parseClaim(line, name, players);
      assert.deepEqual([read.role, read.wolves], ['seer', name === 'Minh Khôi' ? [] : ['Minh Khôi']], `${name}: ${line}`);
    }
  }
});

withClock('Online: a bot Seer claims in its own words, and only its real check is pinned', async () => {
  // a model that writes a muddle: two names, no word the reader knows
  const t = day((v) => (v.event?.t === 'mustClaim' ? { kind: 'chat', vi: 'Kiệt ơi nghe nè, Khôi đó nha, hết giấu' } : null));
  const m = t.m();
  const seer = t.id['Bảo Trâm'];
  Object.assign(m, { botSeerId: seer, checkedIdsByBotSeer: [t.id['Minh Khôi']], knownWolfIdsByBotSeer: [t.id['Minh Khôi']] });
  m.botDayLines = [{ id: 'd1', senderId: seer, senderName: 'Bảo Trâm', text: 'mình là Tiên Tri, Minh Khôi soi ra Sói', timestamp: Date.now() }];
  t.mgr.botAi!.poke(t.code);
  await run(40_000);
  assert.ok(t.chat().some((c) => c.senderId === seer && /hết giấu/i.test(c.text)), 'said in its own words');
  assert.deepEqual(m.botMinds!.table!.claims.map((c) => [c.by, c.role, c.wolves]), [[seer, 'seer', [t.id['Minh Khôi']]]]);
});

/** Six ballots on one seat: whoever holds it is going to the gallows. */
const cornered = async (t: ReturnType<typeof day>, who: string) => {
  t.toVote(60_000);
  t.m().dayVotes = ['Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Gia Bảo', 'Thảo Vy', 'Quỳnh Anh'].map((n) => ({ voterId: t.id[n], targetId: t.id[who] }));
  t.mgr.botAi!.poke(t.code);
  await t.wait(8_000);
  return t.chat().filter((c) => c.senderId === t.id[who]).map((c) => c.text);
};

withClock('Online, AI off: a Seer that caught nobody still claims from the gallows and reads out what it checked', async () => {
  const t = day(() => null, false);
  const seer = t.id['Bảo Trâm'];
  const checked = [t.id['Lan Anh'], t.id['Hoàng Nam']];
  Object.assign(t.m(), { botSeerId: seer, checkedIdsByBotSeer: checked, knownWolfIdsByBotSeer: [] });
  const said = await cornered(t, 'Bảo Trâm');
  assert.ok(said.some((x) => /tiên tri/i.test(x) && /Anh|Nam/.test(x)), `claimed with its book: ${said.join(' | ')}`);
  assert.deepEqual(t.m().botMinds!.table!.claims.map((c) => [c.by, c.role, c.wolves, c.goods]), [[seer, 'seer', [], checked]]);
});

withClock('Online: a claim from the gallows does not wait long for a slow model', async () => {
  const t = day((v) => (v.event?.t === 'mustClaim' ? new Promise(() => {}) : null));
  const seer = t.id['Bảo Trâm'];
  Object.assign(t.m(), { botSeerId: seer, checkedIdsByBotSeer: [t.id['Lan Anh']], knownWolfIdsByBotSeer: [] });
  await cornered(t, 'Bảo Trâm');
  await t.wait(2_000);
  assert.ok(t.chat().some((c) => c.senderId === seer && c.id.startsWith('bot_claim_can') && /tiên tri/i.test(c.text)), 'the ready line is up in under ten seconds');
});

withClock('Online: a Wolf on the gallows now and then claims the Seer the same way', async () => {
  for (const [draw, claims] of [[0.01, 1], [0.95, 0]] as const) {
    const t = day(() => null, false);
    t.mgr.rng = () => draw;
    await cornered(t, 'Minh Khôi');
    const made = t.m().botMinds!.table!.claims.filter((c) => c.by === t.id['Minh Khôi'] && c.role === 'seer');
    assert.equal(made.length, claims, `draw ${draw}`);
    t.mgr.botAi = null;
  }
});

test('the scripted ballot never puts the Seer on somebody it found clean', () => {
  const players = ['seer', 'villager', 'villager', 'werewolf'].map((roleId, i) => ({ id: `p${i}`, name: `P${i}`, avatar: '🙂', roleId: roleId as RoleId, isAlive: true, isBot: true, seatIndex: i }));
  const brain = createAIMatchBrain(players, 'random_dramatic', 'none');
  recordBotSeerInspection(brain, 'p0', 'p1', false);
  for (let n = 0; n < 200; n++) {
    for (const votes of [
      computeSmartBotDayVotes(players, [], null, null, brain, {}),
      computeSmartBotDayVotes(players, [], null, null, null, { cleared: ['p1'] }),
    ]) assert.notEqual(votes.find((v) => v.voterId === 'p0')!.targetId, 'p1');
  }
});

withClock('Online: with every person dead the vote closes once the bots are done; a living one who dropped is waited for', async () => {
  const t = day();
  const me = () => t.m().players.find((p) => p.id === t.id.Cyan)!;
  t.toVote();
  await t.wait(60_000);
  assert.equal(t.m().phase, 'day_voting', 'alive and yet to vote: waited for');
  me().isAlive = false;
  await t.wait(20_000);
  assert.ok(t.m().gate || t.m().phase !== 'day_voting', 'nobody left to wait for');
});

test('somebody who spoke yesterday cannot be told they never said a word', () => {
  assert.equal(lineFault('Cyan chưa nói câu nào luôn', { recent: [], self: 'Lan', spoke: ['Cyan'] }), 'silence');
});

test('no piling onto the dead, no "day one" lines later, no voted-for claim nobody voted', () => {
  const truth = { names: ['Thảo Vy', 'Tuấn Kiệt', 'Lan Anh'], self: 'Lan Anh', voted: [['Tuấn Kiệt', 'Lan Anh']] as Array<[string, string]>, claimed: [], dead: ['Thảo Vy'] };
  const rules = { recent: [], self: 'Lan Anh', spoke: [], truth };
  assert.equal(lineFault('đừng dồn Vy nữa, tội', rules), 'false');
  assert.equal(lineFault('hôm qua treo Vy phí ghê', rules), null);
  assert.equal(lineFault('Kiệt vote t mà', rules), null);
  assert.equal(lineFault('Vy vote t mà', rules), 'false');
  for (let i = 0; i < 60; i++) assert.doesNotMatch(scriptedLine('smalltalk', { persona: personaOf('Lan Anh'), day: 3, rng: () => i / 60 }).vi, /ngày đầu/i);
});

withClock('Solo: the same claim scene: the village moves onto the Wolf a dead Seer named', async () => {
  const players = CAST.map(([name, roleId], i) => ({ id: `p${i}`, name, roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  const id = Object.fromEntries(players.map((p) => [p.name, p.id]));
  const messages: ChatMessage[] = [];
  let votes: Array<{ voterId: string; targetId: string }> = [];
  let phase: 'day_discussion' | 'day_voting' = 'day_discussion';
  let round = 1;
  let minds: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  const brain = { dawnDeathHistory: [] as Array<{ round: number; victimIds: string[] }>, voteHistory: [], seerChecksByBot: { [id['Bảo Trâm']]: { [id['Minh Khôi']]: 'wolf' } } };
  let dayAt = Date.now();
  let voteEnds = 0;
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
    mem: () => undefined,
    dayStartedAt: () => dayAt,
    endsAt: () => voteEnds,
    minds: () => minds,
    post: (msg) => messages.push(msg),
    vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
    ask: () => Promise.resolve(null),
    replyNth: () => 0,
    act: () => {},
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  const ticks = async (ms: number) => {
    for (let at = 0; at < ms; at += 500) {
      table.tick();
      await flush();
      mock.timers.tick(500);
    }
    await flush();
  };
  await ticks(2000);
  messages.push({ id: 'c1', senderId: id['Bảo Trâm'], senderName: 'Bảo Trâm', text: 'mình là Tiên Tri, Khôi soi ra Sói đó', timestamp: Date.now() });
  await ticks(3000);
  players[1].isAlive = false;
  round = 2;
  brain.dawnDeathHistory.push({ round: 2, victimIds: [id['Bảo Trâm']] });
  dayAt = Date.now();
  await ticks(5000);
  phase = 'day_voting';
  voteEnds = Date.now() + 40_000;
  votes = players.filter((p) => p.isBot && p.isAlive).map((p) => ({ voterId: p.id, targetId: ABSTAIN }));
  await ticks(40_000);
  const on = VILLAGE.filter((name) => votes.find((v) => v.voterId === id[name])?.targetId === id['Minh Khôi']);
  assert.ok(on.length >= 5, `only ${on.join(', ')} went for the Wolf`);
});

withClock('Online: once the roles are out two or three bots react within 15 s, by model only, and only once', async () => {
  const t = day((v) => (v.after ? { kind: 'chat', vi: `lật bài rồi ${v.self.name}`, en: 'cards up' } : null));
  await run(2000);
  const over = () => {
    for (const p of t.m().players) if (p.roleId === 'werewolf') p.isAlive = false;
    Object.assign(t.m(), { phase: 'game_over', phaseStartedAt: Date.now(), gameResult: { winner: 'villagers' }, story: { v: 1, ch: [] } });
    t.mgr.botAi!.poke(t.code);
  };
  const before = t.chat().length;
  const at = Date.now();
  over();
  await run(15_000);
  const said = t.chat().slice(before).filter((c) => c.id.startsWith('bot_after_'));
  assert.ok(said.length >= 2 && said.length <= 3, String(said.length));
  assert.ok(said.every((c) => c.timestamp - at <= 15_000 && c.textEn === 'cards up'));
  assert.ok(t.views.some((v) => v.after?.hook.t === 'wolf_caught'));
  t.mgr.botAi!.poke(t.code);
  await run(15_000);
  assert.equal(t.chat().slice(before).filter((c) => c.id.startsWith('bot_after_')).length, said.length);
});

withClock('Online: with the model silent nothing is said after the match', async () => {
  const t = day(() => null);
  await run(2000);
  Object.assign(t.m(), { phase: 'game_over', phaseStartedAt: Date.now(), gameResult: { winner: 'werewolves' } });
  const before = t.chat().length;
  t.mgr.botAi!.poke(t.code);
  await run(20_000);
  assert.equal(t.chat().length, before);
});

test('a bot that never looked at anybody cannot talk itself into being the Seer', () => {
  const truth = { names: ['Gia Bảo', 'Lan Anh'], self: 'Gia Bảo', voted: [], claimed: [], seer: false };
  assert.equal(lineFault('em soi thiệt mà chị Lan Anh, sao đổi vậy', { recent: [], self: 'Gia Bảo', spoke: [], truth }), 'false');
  assert.equal(lineFault('em soi thiệt mà chị Lan Anh, sao đổi vậy', { recent: [], self: 'Gia Bảo', spoke: [], truth: { ...truth, seer: true } }), null);
});

withClock('Online: with chatter out of calls a day still gets a few AI lines, not silence', async () => {
  const asked: string[] = [];
  const t = day((v) => (v.kind === 'chat' ? { kind: 'chat', vi: `câu số ${asked.push('x')} nè` } : null), true, (reserve) => reserve <= 59); // ten seats, day 1: re-thinking still has calls (keeps 59 back), idle talk (71) has none
  await run(70_000);
  assert.ok(asked.length >= 1 && asked.length <= 3, `${asked.length}`);
});

for (const roleId of ['seer'] as const) {
  withClock(`Online, AI off: no ready-made line of a ${roleId} tells its check outside the claim`, async () => {
    for (let seed = 1; seed <= 12; seed++) {
      let x = seed;
      mock.method(Math, 'random', () => (x = (x * 48271) % 2147483647) / 2147483647);
      const t = day(() => null, false);
      Object.assign(t.m(), { botSeerId: t.id['Bảo Trâm'], checkedIdsByBotSeer: [t.id['Minh Khôi']], knownWolfIdsByBotSeer: [t.id['Minh Khôi']] });
      await t.wait(30_000);
      t.say('Cyan', 'Trâm nghĩ sao, sao vậy');
      await t.wait(8_000);
      if (t.m().phase === 'day_discussion') t.toVote(30_000);
      await t.wait(20_000);
      const told = t.chat().filter((c) => c.senderId === t.id['Bảo Trâm'] && /soi/i.test(c.text) && !c.id.startsWith('bot_claim') && !c.id.startsWith('bot_seed'));
      // once it has claimed out loud it may say so again
      const claimedAt = t.chat().find((c) => c.senderId === t.id['Bảo Trâm'] && c.id.startsWith('bot_claim'))?.timestamp ?? Infinity;
      assert.deepEqual(told.filter((c) => c.timestamp < claimedAt).map((c) => `${c.id}: ${c.text}`), [], `seed ${seed}`);
      mock.restoreAll();
    }
  });
}

withClock('Online: the line a moved bot writes may quote the speaker back, and it is the line posted', async () => {
  const bit = 'treo mình là mất một dân đó mọi người';
  const t = day((v) => (v.hear ? { kind: 'hear', loai: 'ly', trung: [], y: 'Cyan bảo treo Cyan là mất một dân' } : v.say ? { kind: 'chat', vi: `treo Cyan là mất một dân ha, thôi ${v.say.act === 'move' ? v.say.to : 'tha'}` } : null));
  // no cornered Wolf may make a Seer's claim up before the scene is set: it can name Cyan, and Lan Anh then holds
  t.mgr.rng = () => 0.5;
  t.toVote(600_000);
  await t.wait(30_000);
  t.mgr.rng = () => 0;
  for (const v of t.m().dayVotes) v.targetId = v.voterId === t.id['Lan Anh'] ? t.id.Cyan : ABSTAIN;
  t.say('Cyan', bit);
  await t.wait(30_000);
  assert.notEqual(t.votes().get(t.id['Lan Anh']), t.id.Cyan);
  assert.ok(t.chat().some((c) => c.senderId === t.id['Lan Anh'] && c.id.startsWith('bot_rv_') && c.text.toLowerCase().includes('mất một dân')), t.chat().map((c) => c.text).join(' | '));
});

test('a waiting claim is never pushed out by later talk for the same bot', () => {
  const t = newTable();
  tableAsk(t, 'b1', { t: 'seed', vi: 'x' }, 1000);
  tableAsk(t, 'b1', { t: 'chat' }, 2000);
  tableAsk(t, 'b1', { t: 'defend', votes: 2, by: [] }, 3000);
  tableAsk(t, 'b1', { t: 'open' }, 4000);
  assert.deepEqual(t.jobs.map((j) => j.why?.t).sort(), ['defend', 'seed']);
});

withClock('Online: a ballot is told in the model\'s words; "bỏ <name>" and an empty purse fall back to a canned line', async () => {
  for (const [vi, spent, mine] of [['nghi Khôi nhất, chốt', false, true], ['t bỏ Khôi', false, false], ['nghi Khôi nhất, chốt', true, false]] as const) {
    const t = day(
      (v) => (v.event?.t === 'voted' ? { kind: 'chat', vi } : v.kind === 'vote' ? { kind: 'vote', target: v.players.find((p) => p.alive && p.id !== v.self.id)!.id } : null),
      true,
      () => !spent
    );
    t.mgr.rng = () => 0.99; // everybody announces
    t.toVote();
    await t.wait(80_000);
    const told = t.chat().filter((c) => c.id.startsWith('bot_rv_shout'));
    assert.ok(told.length > 0, `${vi} ${spent}`);
    assert.equal(told.some((c) => !c.id.startsWith('bot_rv_shout_can')), mine, `${vi} ${spent}: ${told.map((c) => c.text)}`);
    assert.ok(!told.some((c) => /(^|\s)bỏ (?!phiếu|trắng)/i.test(c.text)), told.map((c) => c.text).join());
  }
});

withClock('Online: a line nobody asked for carries one drawn intent, and the night is talked about twice at most', async () => {
  const seen: string[] = [];
  const t = day((v) => {
    if (v.kind !== 'chat' || !v.intent) return null;
    seen.push(v.intent.vi);
    return { kind: 'chat', vi: `đêm qua lạ ghê ${seen.length}` };
  });
  await run(80_000);
  assert.ok(seen.length >= 4, `${seen.length}`);
  assert.ok(t.chat().filter((c) => /đêm qua lạ/.test(c.text)).length <= 2, t.chat().map((c) => c.text).join(' | '));
  const table = t.m().botMinds!.table!;
  assert.ok(table.intents.drawn.length > 0 && !('topics' in table));
});

test('a tie at the last call is drawn: an account, whose id sorts before every bot, is not always the name called', () => {
  // three seats level on two ballots each; whichever the draw favours, not the one whose id comes first
  const called = (draws: number[]) => {
    const t = newTable();
    const minds = emptyMinds();
    const seats = ['acc_3f9c', 'bot_1', 'bot_2', 'bot_3', 'bot_4', 'bot_5', 'bot_6'].map((id) => ({ id, name: id.toUpperCase(), alive: true, bot: id !== 'acc_3f9c' }));
    let n = 0;
    const ctx = { matchKey: 'm', day: 2, phase: 'day_voting', endsAt: 100_000, dayStartedAt: 0, seats, votes: [] as Array<{ voterId: string; targetId: string }>, chat: [], minds, rng: () => draws[n++ % draws.length] };
    tableSync(t, { ...ctx, now: 1000 });
    const votes = [['bot_1', 'acc_3f9c'], ['bot_2', 'acc_3f9c'], ['bot_3', 'bot_1'], ['bot_4', 'bot_1'], ['bot_5', 'bot_2'], ['bot_6', 'bot_2']].map(([voterId, targetId]) => ({ voterId, targetId }));
    tableSync(t, { ...ctx, now: 95_000, votes });
    return t.jobs.find((j) => j.kind === 'pile' && j.targets!.length === 2)!.targets!;
  };
  const seen = new Set<string>();
  let x = 7;
  for (let i = 0; i < 60; i++) called(Array.from({ length: 50 }, () => (x = (x * 48271) % 2147483647) / 2147483647)).forEach((id) => seen.add(id));
  assert.deepEqual([...seen].sort(), ['acc_3f9c', 'bot_1', 'bot_2']);
});

test('a ballot that lands after the last call is still moved onto what its bot holds as proof', () => {
  const t = newTable();
  const minds = emptyMinds();
  const seats = [{ id: 'b1', name: 'Lan Anh', alive: true, bot: true }, { id: 'b2', name: 'Minh Khôi', alive: true, bot: true }, { id: 'b3', name: 'Gia Bảo', alive: true, bot: true }];
  const ctx = { matchKey: 'm', day: 2, phase: 'day_voting', endsAt: 100_000, dayStartedAt: 0, seats, votes: [] as Array<{ voterId: string; targetId: string }>, chat: [], minds, rng: () => 0.5 };
  tableSync(t, { ...ctx, now: 1000 });
  t.piled = true;
  t.jobs = [];
  mindOf(minds, 'b1').suspects = [{ id: 'b2', level: 5, why: 'Tiên Tri chỉ' }];
  tableSync(t, { ...ctx, now: 60_000, votes: [{ voterId: 'b1', targetId: 'b3' }] });
  assert.deepEqual(t.jobs.filter((j) => j.kind === 'pile').map((j) => [j.botId, j.targets]), [['b1', ['b2']]]);
});

test('after three new lines each temperament lets go about as often as asked; nothing else moves anybody', () => {
  let x = 7;
  const rng = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const rate = (kind: string, lay: 'easy' | 'normal' | 'stubborn', lines: string[], sure = 2) => {
    let n = 0;
    for (let i = 0; i < 4000; i++) {
      const vote = { target: 'x', why: '', sure };
      let gone = false;
      for (const line of lines) gone ||= sway(vote, [line], kind, lay, rng);
      if (gone) n++;
    }
    return n / 4000;
  };
  const three = ['một', 'hai', 'ba'];
  const between = (v: number, lo: number, hi: number, what: string) => assert.ok(v >= lo && v <= hi, `${what}: ${v}`);
  between(rate('xin', 'easy', three), 0.9, 1, 'xin mềm');
  between(rate('xin', 'normal', three), 0.5, 0.7, 'xin thường');
  between(rate('xin', 'stubborn', three), 0.1, 0.3, 'xin lì');
  // the opening line of an argument is usually a question, which moves nobody: two arguments are what lands
  between(rate('ly', 'easy', three.slice(1)), 0.9, 1, 'lý mềm');
  between(rate('ly', 'normal', three.slice(1)), 0.6, 0.8, 'lý thường');
  between(rate('ly', 'stubborn', three.slice(1)), 0.3, 0.5, 'lý lì');
  for (const kind of ['hoi', 'chui', 'lac']) assert.equal(rate(kind, 'easy', three), 0, kind);
  assert.equal(rate('xin', 'normal', ['tha t đi', 'Tha t đi!', 'tha t đi']) < 0.33, true, 'the same words again add nothing');
  assert.ok(rate('xin', 'normal', three, 4) < rate('xin', 'normal', three) / 1.5, 'a firm ballot is harder to shake');
});

test('a ballot resting on the only Seer claim is let go for nothing short of a 3, a second claim, or distrust of the claimant', () => {
  const claim = (by: string) => ({ by, role: 'seer' as const, wolves: ['w'], goods: [], day: 1, replies: [] });
  const mind = (suspects: string[], trusts: string[] = []) => ({ suspects: suspects.map((id) => ({ id, level: 4, why: '' })), trusts });
  assert.ok(nailedBy([claim('s')], mind(['w']), 'b', 'w'));
  assert.equal(nailedBy([claim('s'), claim('t')], mind(['w']), 'b', 'w'), undefined);
  assert.equal(nailedBy([claim('s')], mind(['w'], ['w']), 'b', 'w'), undefined);
  assert.equal(nailedBy([claim('s')], mind(['w', 's']), 'b', 'w'), undefined);
  assert.equal(nailedBy([claim('s')], mind(['w']), 'b', 'x'), undefined);
});

test('a bot keeps its own temper and voice at a table that calls it by its short name', () => {
  const seats = [{ id: 'a', name: 'Tuấn Kiệt (Bot)' }, { id: 'b', name: 'Kim Ngân' }, { id: 'c', name: 'Thảo My' }];
  const table = { seats: seats.map((s) => ({ ...s, alive: true, bot: true })) };
  for (const s of seats) assert.equal(personaIn(table, s.id), personaOf(s.name), s.name);
});

withClock('Online: whoever a line is about, what they really did today stands above the task', async () => {
  const asked: BotAiView[] = [];
  const t = day((v) => (v.kind === 'chat' ? (asked.push(v), { kind: 'chat', vi: `ờ ${asked.length}` }) : null));
  t.say('Cyan', 'Khôi nghĩ sao');
  await t.wait(30_000);
  const mine = asked.find((v) => v.self.id === t.id['Minh Khôi'] && v.replyTo)!;
  const u = promptOf(mine);
  assert.match(u, /Hôm nay chưa ai vote/);
  assert.match(u, /Hôm nay tới giờ[^\n]*\n- «?Cyan»?: chưa vote ai;[^\n]*nhắn 1 câu, mới nhất: "Khôi nghĩ sao"/);
});

withClock('Solo with the chat left open: the day stands still but the table goes on talking, never quiet for 25 s', async () => {
  const players = CAST.slice(0, 7).map(([name, roleId], i) => ({ id: `p${i}`, name, roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  const messages: ChatMessage[] = [];
  const minds: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  let said = 0;
  const WORDS = ['khoan', 'ủa', 'mà', 'thôi', 'ê', 'nè', 'trời', 'hmm'];
  const ABOUT = ['tối qua', 'phiếu kia', 'ghế bên', 'chuyện đó', 'cái vụ soi', 'đám im', 'câu vừa rồi', 'lá phiếu đầu', 'người chết', 'ông trưởng làng'];
  const HOW = ['nghe lạ ghê', 'tính sao giờ', 'để coi đã', 'ai giải thích đi', 'tui chưa tin', 'có vấn đề à', 'căng rồi đó', 'kỳ thiệt chứ', 'đừng vội nha', 'nói tiếp đi'];
  const dayAt = Date.now();
  const table = createSoloTable({
    matchId: () => 1,
    round: () => 1,
    lang: () => 'vi',
    phase: () => 'day_discussion',
    players: () => players,
    messages: () => messages,
    votes: () => [],
    brain: () => null,
    mayorId: () => null,
    mem: () => undefined,
    dayStartedAt: () => dayAt,
    // the held clock: the same seconds left, however long the chat stays open
    endsAt: () => Date.now() + 35_000,
    held: () => true,
    minds: () => minds,
    post: (msg) => messages.push(msg),
    vote: () => true,
    // a model that answers, with words that differ as a real one's do
    ask: (view) => Promise.resolve(view.kind === 'chat' ? { kind: 'chat' as const, vi: `${WORDS[said % 8]} ${ABOUT[(said * 3) % 10]} ${HOW[(said++ * 7) % 10]}` } : null),
    replyNth: () => 0,
    act: () => {},
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  const ticks = async (ms: number) => {
    for (let at = 0; at < ms; at += 500) {
      table.tick();
      await flush();
      mock.timers.tick(500);
    }
    await flush();
  };
  const gaps = (from: number) => {
    const marks = [from, ...messages.map((m) => m.timestamp).filter((at) => at >= from), Date.now()];
    return marks.slice(1).map((at, i) => at - marks[i]);
  };
  await ticks(240_000);
  assert.ok(Math.max(...gaps(dayAt)) <= 25_000, `quiet for ${Math.max(...gaps(dayAt))} ms`);
  assert.ok(messages.length <= 40, `${messages.length} lines in four minutes`);
  // somebody who walked away: it stops in the end
  await ticks(600_000);
  const n = messages.length;
  await ticks(120_000);
  assert.equal(messages.length, n);
});

withClock('Solo: a line still being typed when the verdict is read is never posted', async () => {
  const players = CAST.slice(0, 7).map(([name, roleId], i) => ({ id: `p${i}`, name, roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  const messages: ChatMessage[] = [];
  const minds: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  let closed = false;
  let typed = 0;
  const offline = onSoloTyping(() => typed++);
  const table = createSoloTable({
    matchId: () => 1,
    round: () => 1,
    lang: () => 'vi',
    phase: () => 'day_voting',
    players: () => players,
    messages: () => messages,
    votes: () => [],
    brain: () => null,
    mayorId: () => null,
    mem: () => undefined,
    dayStartedAt: () => 0,
    endsAt: () => Date.now() + 35_000,
    closed: () => closed,
    minds: () => minds,
    post: (msg) => messages.push(msg),
    vote: () => true,
    ask: (view) => Promise.resolve(view.kind === 'chat' ? { kind: 'chat' as const, vi: 'khoan đã, để tui nghĩ coi' } : null),
    replyNth: () => 0,
    act: () => {},
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  for (let i = 0; i < 200 && !typed; i++) {
    table.tick();
    await flush();
    mock.timers.tick(100);
    await flush();
  }
  offline();
  assert.ok(typed, 'somebody is typing');
  closed = true;
  const before = messages.length;
  for (let i = 0; i < 100; i++) {
    mock.timers.tick(500);
    await flush();
  }
  assert.equal(messages.length, before);
});

test('a quiet table never wakes more than 120 times a minute, spent or not', () => {
  const seats = CAST.slice(0, 7).map(([name], i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const worst: string[] = [];
  for (const phase of ['day_discussion', 'day_voting'])
    for (const spent of ['', 'nudges', 'share', 'both'])
      for (const clock of [true, false])
        for (const held of [false, true])
          for (const answerMs of [0, 5000]) {
            const t = newTable();
            let now = 1_000_000;
            const ctx = (): TableCtx => ({ now, matchKey: 'm', day: 1, phase, endsAt: clock ? 2_000_000 : 0, held, seats, chat: [], dayStartedAt: 1_000_000, votes: [], minds: { seq: 0, minds: {}, thoughts: [] }, rng: seededRng });
            tableSync(t, ctx());
            now += 60_000; // past the opening: every "think" is done, the table is quiet
            tableSync(t, ctx());
            for (const j of tableDue(t, now)) tableDone(t, j.botId);
            if (spent === 'nudges' || spent === 'both') t.nudges = 4;
            if (spent === 'share' || spent === 'both') t.own = 99;
            const from = now;
            const busyUntil = new Map<string, number>();
            let wakes = 0;
            while (now < from + 60_000 && wakes <= 1000) {
              for (const [id, until] of busyUntil) if (now >= until) (tableDone(t, id), busyUntil.delete(id));
              tableSync(t, ctx());
              for (const j of tableDue(t, now)) {
                if (answerMs) busyUntil.set(j.botId, now + answerMs);
                else tableDone(t, j.botId);
              }
              // the room also wakes it when a turn comes back
              now = Math.min(tableNextAt(t, now, ctx().endsAt)!, ...busyUntil.values());
              wakes++;
            }
            if (wakes > 120) worst.push(`${phase} spent=${spent || 'nothing'} clock=${clock} held=${held} answer=${answerMs}: ${wakes}`);
          }
  assert.deepEqual(worst, []);
});

/** The same numbers every run, without touching Math.random. */
let seedAt = 7;
const seededRng = () => (seedAt = (seedAt * 48271) % 2147483647) / 2147483647;

const morning = async (dead: number[], o: { cut?: number } = {}) => {
  const players = CAST.slice(0, 7).map(([name, roleId], i) => ({ id: `p${i}`, name, roleId, isAlive: !dead.includes(i), isBot: i > 0, avatar: '' })) as Player[];
  const brain = createAIMatchBrain(players, 'classic_deduction', 'p0', () => 0.5);
  brain.dawnDeathHistory = [{ round: 2, victimIds: dead.map((i) => `p${i}`) }] as never;
  const messages: ChatMessage[] = [];
  const minds: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  const dayAt = Date.now();
  let said = 0;
  // the person's line lands while a bot is typing, the first `cut` times before anybody has named the dead
  let cut = o.cut ?? 0;
  const off = onSoloTyping(() => {
    if (cut <= 0 || messages.some((m) => m.senderId !== 'p0' && m.text.includes(players[dead[0]].name))) return;
    cut--;
    messages.push({ id: `h${cut}_${Date.now()}`, senderId: 'p0', senderName: players[0].name, text: 'mạng lag ghê', timestamp: Date.now() });
  });
  const table = createSoloTable({
    matchId: () => 1,
    round: () => 2,
    lang: () => 'vi',
    phase: () => 'day_discussion',
    players: () => players,
    messages: () => messages,
    votes: () => [],
    brain: () => brain,
    mayorId: () => null,
    mem: () => undefined,
    dayStartedAt: () => dayAt,
    endsAt: () => dayAt + 90_000,
    minds: () => minds,
    post: (msg) => messages.push(msg),
    vote: () => true,
    // a model that never names the dead, whatever it is asked
    ask: (view) => Promise.resolve(view.kind === 'chat' ? { kind: 'chat' as const, vi: ['buồn ngủ quá trời', 'ván này rối ghê', 'mạng lag thật chứ', 'đói bụng rồi nha', 'chờ coi sao đã'][said++ % 5] } : null),
    replyNth: () => 0,
    act: () => {},
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  for (let at = 0; at < 60_000; at += 500) {
    table.tick();
    await flush();
    mock.timers.tick(500);
  }
  off();
  return { players, lines: messages.map((m) => m.text), messages };
};

withClock('the first thing the table says on a morning with a death is about the dead, by name', async () => {
  for (const dead of [[3], [2, 0]]) {
    const { players, lines } = await morning(dead);
    // the person first, where the person is among the dead
    const name = players[dead.includes(0) ? 0 : dead[0]].name;
    assert.ok(lines.length > 1, 'the table talks');
    assert.ok(lines[0].includes(name), `${name}: ${lines.join(' | ')}`);
    assert.ok(lines.filter((l) => l.includes(name)).length <= 2, lines.join(' | '));
  }
});

withClock('a word on a death cut off by a person typing is said later, not lost', async () => {
  // refused twice, it used to use up both night turns and never come back
  for (let seed = 1; seed <= 8; seed++) {
    let x = seed * 7919 + 1;
    const real = Math.random;
    Math.random = () => (x = (x * 48271) % 2147483647) / 2147483647;
    try {
      const { players, messages } = await morning([3], { cut: 12 });
      const bots = messages.filter((m) => m.senderId !== 'p0');
      assert.ok(bots.some((m) => m.text.includes(players[3].name)), `seed ${seed}: ` + bots.map((m) => `${m.id.slice(0, 16)}: ${m.text}`).join(' | '));
    } finally {
      Math.random = real;
    }
  }
});

withClock('a quiet morning opens however the table likes', async () => {
  const { lines } = await morning([]);
  assert.ok(lines[0] && !/(đi rồi à|chết rồi|cắn)/.test(lines[0]), lines[0]);
});

// claims over several days: what was said when, and what a bite proves about it
function claimTable() {
  const names = ['Tùng', 'Thảo Vy', 'Tuấn Kiệt', 'Gia Bảo', 'Lan Anh'];
  const seats = names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const t = newTable();
  const minds = emptyMinds();
  const chat: TableCtx['chat'] = [];
  let at = 1_000_000;
  let n = 0;
  const sync = (day: number) => tableSync(t, { now: at, matchKey: 'm', day, phase: 'day_discussion', endsAt: at + 90_000, seats, chat, dayStartedAt: at - 1000, votes: [], minds, rng: () => 0.5 });
  sync(1);
  return {
    claims: () => t.claims,
    reactions: () => t.jobs.filter((j) => j.why?.t === 'claim'),
    say(day: number, who: number, text: string) {
      sync(day);
      at += 1000;
      chat.push({ id: `h${n++}`, senderId: `p${who}`, text, at });
      sync(day);
    },
    seats,
  };
}

test('a Seer who reports again and is bitten that night is proven, and each check stands under its own day', () => {
  const g = claimTable();
  g.say(1, 0, 't là tiên tri, đêm qua soi Vy ra sói');
  g.say(2, 0, 'đêm qua t soi Kiệt ra dân nha');
  const [c] = g.claims();
  assert.deepEqual([c.day, c.said, c.on], [1, 2, { p2: 2 }]);
  const bitten = [{ id: 'p0', how: 'night', round: 3 }];
  assert.ok(claimProven(c, bitten));
  assert.ok(!claimProven(c, [{ id: 'p0', how: 'night', round: 5 }]), 'bitten long after speaking proves nothing');
  const view = { kind: 'chat', lang: 'vi', round: 3, seed: '1', self: { id: 'p4', name: 'Lan Anh', roleId: 'villager' }, players: g.seats.map((p) => ({ id: p.id, name: p.name, alive: p.id !== 'p0' })), chat: [], pinned: [{ ...c, dead: 'bị cắn chết ngay đêm đó' }] } as unknown as BotAiView;
  const line = buildBotAiPrompt(view).user.split('\n').find((l) => l.startsWith('- Ngày 1:'))!;
  assert.match(line, /^- Ngày 1: «Tùng» nhận là Tiên Tri, bảo soi ra «(Thảo )?Vy» là SÓI\. Ngày 2 «Tùng» báo thêm, bảo «(Tuấn )?Kiệt» là dân\./);
  // Solo sends the view over the wire: the days must survive it
  const again = buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!).user.split('\n').find((l) => l.startsWith('- Ngày 1:'));
  assert.equal(again, line);
});

test('two claimed Seers, one bitten that night: the other is all but surely lying', () => {
  const g = claimTable();
  g.say(1, 3, 't là tiên tri, soi Kiệt ra sói');
  g.say(1, 0, 't mới là tiên tri, t soi Vy ra sói');
  const head = () => ({ day: 2, suspects: [], trusts: [], vote: null, memo: [], hunches: [] }) as Parameters<typeof claimHead>[0];
  const read = (deaths: Array<{ id: string; round: number; how: string }>) => {
    const mind = head();
    claimHead(mind, 'p4', g.claims(), { living: ['p1', 'p2', 'p3', 'p4'], deaths, stubborn: false, name: (id) => g.seats.find((p) => p.id === id)!.name });
    return mind.suspects.find((x) => x.id === 'p3');
  };
  // nothing is proven yet: a head may side against him, never near-surely
  assert.ok((read([])?.level ?? 0) <= 3, String(read([])?.level));
  assert.deepEqual(read([{ id: 'p0', how: 'night', round: 2 }]), { id: 'p3', level: 4, why: 'Tùng khai tiên tri xong bị cắn, Gia Bảo cũng nhận thì chắc là xạo', claim: true });
});

test('who a line goes at and who it stands by: typed without tones, a check that hit, an English report', () => {
  const seats = ['Sún', 'Bống', 'Gia Bảo', 'Bảo Trâm', 'Thảo Vy', 'Minh Khôi', 'Tuấn Kiệt'].map((name, i) => ({ id: `p${i}`, name, bot: true, alive: true }));
  for (const [line, against, backed] of [
    ['soi khoi ra dan nha, vy soi do', 'Thảo Vy', 'Minh Khôi'],
    ['ê Bống t tin ông, ông soi Trâm trúng mà', '', 'Bống'],
    ['i checked Khôi, he is a villager. Vy is the wolf', 'Thảo Vy', 'Minh Khôi'],
    ['kiet la soi', 'Tuấn Kiệt', ''],
    ['soi Kiệt đi', '', ''],
    ['Kiệt không phải dân đâu', '', ''],
    ["Khôi isn't a villager", '', ''],
  ]) {
    const s = stances(line, seats);
    assert.deepEqual([s.against.map((x) => x.name).join(), s.backed.map((x) => x.name).join()], [against, backed], line);
  }
});

let fromAnotherTest: ReturnType<typeof setTimeout>;
withClock('a timer left pending by one test', async () => void (fromAnotherTest = setTimeout(() => {}, 1000)));
withClock('... cannot cancel a timer of the next one', async () => {
  let ran = false;
  setTimeout(() => (ran = true), 100);
  clearTimeout(fromAnotherTest);
  mock.timers.tick(500);
  assert.ok(ran, 'own timer ran');
});

// A reload (Solo) and a restarted server (Online) keep the saved table and lose every call that was running for it.
function reloadable(ask: (view: BotAiView, reloaded: boolean) => Promise<BotAiDecision | null>) {
  const players = CAST.map(([name, roleId], i) => ({ id: `p${i}`, name, roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  const id = Object.fromEntries(players.map((p) => [p.name, p.id]));
  const messages: ChatMessage[] = [];
  let minds: BotMinds = { seq: 0, minds: {}, thoughts: [] };
  let reloaded = false;
  let page = 0;
  const dayAt = Date.now();
  const brain = { dawnDeathHistory: [], voteHistory: [], publicClaims: [], spokenCounts: {}, seerChecksByBot: { [id['Bảo Trâm']]: { [id['Minh Khôi']]: 'wolf' } } };
  const open = () => {
    const mine = ++page;
    const own = () => minds;
    let kept = own();
    return createSoloTable({
      matchId: () => 1,
      round: () => 2,
      lang: () => 'vi',
      phase: () => 'day_discussion',
      players: () => players,
      messages: () => messages,
      votes: () => [],
      brain: () => brain as never,
      mayorId: () => null,
      mem: () => undefined,
      dayStartedAt: () => dayAt,
      endsAt: () => 0,
      // a page that is gone writes nowhere
      minds: () => (mine === page ? (kept = own()) : kept),
      post: (msg) => void (mine === page && messages.push(msg)),
      vote: () => true,
      ask: (view) => ask(view, reloaded),
      replyNth: () => 0,
      act: () => {},
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
  };
  let table = open();
  return {
    claim: (delayMs: number) => table.seeds([{ delayMs, speakerId: id['Bảo Trâm'], speakerName: 'Bảo Trâm', text: '', claimedRole: 'seer', targetId: id['Minh Khôi'], checkResult: 'wolf' }], 0),
    claims: () => messages.filter((m) => m.senderId === id['Bảo Trâm'] && m.id.startsWith('bot_claim')),
    async ticks(ms: number) {
      for (let at = 0; at < ms; at += 500) {
        table.tick();
        await flush();
        mock.timers.tick(500);
      }
      await flush();
    },
    /** As App resumes a saved match: the minds come back as JSON, the table of the tab is new. */
    reload() {
      minds = JSON.parse(JSON.stringify(minds));
      if (minds.table) tableReload(minds.table);
      table = open();
      reloaded = true;
    },
  };
}
const never = new Promise<null>(() => {});

for (const [when, hang, delayMs] of [
  ['not yet due', () => false, 20_000],
  ['queued behind a bot still busy thinking', () => true, 500],
  ['being written', (v: BotAiView) => v.kind === 'chat', 500],
] as Array<[string, (v: BotAiView) => boolean, number]>) {
  withClock(`Solo: a Seer's claim ${when} at a reload is still said, once`, async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => ({ ok: true, json: async () => ({ solo: true }) })) as never;
    await refreshSoloAi(true);
    globalThis.fetch = real;
    const t = reloadable((v, reloaded) => (!reloaded && hang(v) ? never : Promise.resolve(null)));
    t.claim(delayMs);
    await t.ticks(3000);
    assert.equal(t.claims().length, 0);
    t.reload();
    await t.ticks(40_000);
    assert.equal(t.claims().length, 1);
    assert.match(t.claims()[0].text, /Khôi/);
    t.reload();
    await t.ticks(20_000);
    assert.equal(t.claims().length, 1);
    globalThis.fetch = (async () => ({ ok: false })) as never;
    await refreshSoloAi(true);
    globalThis.fetch = real;
  });
}

test('Online: a room read back after a restart has no bot left marked as writing', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('COLD', { id: 'u1', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 8 });
  mgr.fillBots('COLD', 'u1');
  assert.ok(startPast(mgr, 'COLD', 'u1').ok);
  const table = { ...newTable(), busy: { bot_a: Date.now() }, owed: { bot_a: 'talk' as const }, musing: { bot_b: Date.now() } };
  mgr.getMatchState('COLD')!.botMinds = { seq: 0, minds: {}, thoughts: [], table };
  const cold = new RealtimeRoomManager();
  assert.equal(cold.importAllSnapshots(mgr.exportAllSnapshots()), 1);
  const back = cold.getMatchState('COLD')!.botMinds!.table!;
  assert.deepEqual([back.busy, back.owed, back.musing], [{}, {}, undefined]);
});

test('a reply is told what to say about a vote only when it was asked about one', () => {
  const players = ['Đức Anh', 'Lan Anh', 'Thảo Vy'].map((name, i) => ({ id: `p${i}`, name, alive: true }));
  const task = (text: string, toMe: boolean, lang: 'vi' | 'en' = 'vi') =>
    buildBotAiPrompt({ kind: 'chat', lang, round: 1, self: { id: 'p0', name: 'Đức Anh', roleId: 'villager' }, players, chat: [], replyTo: { from: 'Lan Anh', text, toMe } }).user.split(/(?:Việc|Task) \[CHAT\]/)[1];
  for (const [text, toMe] of [['ủa sao Sói lại cắn Vy v trời', false], ['chưa chắc đâu ông', true], ['ông ăn gì chưa?', true]] as const) assert.doesNotMatch(task(text, toMe), /sao vote|vote bừa/);
  for (const text of ['sao ông nghi t v', 'ông bỏ phiếu cho ai?', 'Kiệt hôm qua vote ai đó']) {
    assert.match(task(text, true), /sao vote\/sao nghi/);
    // "say it was a blind vote" made a bot that had voted nobody announce one
    assert.doesNotMatch(task(text, true), /vote bừa/);
  }
  assert.match(task('why did you vote me?', true, 'en'), /asked why you vote/);
});

withClock('Online: a bot saying it never did that gets no second bot denying something back', async () => {
  const t = day();
  t.mgr.rng = () => 0.6; // a passing mention is answered: half of them are let go by otherwise, and every 0 below would prove nothing
  await run(2000);
  const after = async (text: string) => {
    t.m().botMinds!.table!.jobs = [];
    t.m().botMinds!.table!.thread = undefined;
    t.views.length = 0;
    t.say('Lan Anh', text);
    await run(12_000);
    return t.views.filter((v) => v.replyTo?.text === text).length;
  };
  assert.equal(await after('Đức Anh nói nghe sai sai á'), 1);
  for (const text of ['ủa Huy, t có giả ngơ đâu', 'ơ tui có nghi Đức Anh đâu, tui chỉ thấy ông Huy lạ thôi', 'mình có nghi ông đâu. ông thấy mình vote ai đâu?', 'ủa em loạn hồi nào đâu ta', 'em đâu có nói gì v đâu'])
    assert.equal(await after(text), 0, text);
});

withClock('Online: a line about somebody who died in the night is no charge against them and no defence of them', async () => {
  const t = day();
  await run(2000);
  t.m().players.find((p) => p.id === t.id['Hoàng Nam'])!.isAlive = false;
  const table = () => t.m().botMinds!.table!;
  for (const text of ['Nam chết rồi, chắc Sói thấy nó lên tiếng nhiều quá, nghi Nam', 'mình bênh Nam nha', 'mình nghi Lan Anh']) {
    t.say('Minh Khôi', text);
    await run(500);
  }
  assert.deepEqual(table().argued.map((a) => a.at), [t.id['Lan Anh']]);
  assert.deepEqual((table().backed ?? []).filter((a) => a.at === t.id['Hoàng Nam']), []);
});

withClock('Online: what a person types straight after an answer, naming nobody, is that same bot\'s to answer', async () => {
  const random = Math.random;
  let seed = 3;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  try {
    let same = 0;
    const other = new Set<string>();
    const words = ['khói bếp', 'trăng non', 'mưa rào', 'gió lạnh', 'cỏ dại', 'đá cuội', 'mây trôi', 'lá khô', 'sóng ngầm', 'đèn dầu'];
    let n = 0;
    for (let match = 0; match < 10; match++) {
      const t = day((v) => (v.replyTo ? { kind: 'chat', vi: `tui thấy ${words[n++ % words.length]} thôi` } : null));
      await run(3000);
      const asked = async (text: string) => {
        t.views.length = 0;
        t.say('Cyan', text);
        await run(12_000);
        return t.views.filter((v) => v.replyTo?.text.includes(text)).map((v) => v.self.id);
      };
      assert.deepEqual(await asked('Đức Anh sao nghi Kiệt?'), [t.id['Đức Anh']]);
      const next = await asked(match % 2 ? 'xạo, nói thật đi' : 'linh cảm thôi á? nói thật đi');
      if (next.length === 1 && next[0] === t.id['Đức Anh']) same++;
      // a question to the whole table goes round as before
      (await asked('vậy ai nghi t?')).forEach((id) => other.add(id));
    }
    assert.ok(same >= 9, `the same bot went on ${same}/10 times`);
    assert.ok(other.size >= 3, `"ai nghi t" was answered by ${other.size} seats`);
  } finally {
    Math.random = random;
  }
});

withClock('Online: asked why over and over, a bot gives its words at most twice', async () => {
  const line = 'tui thấy chuyện này lạ lắm';
  const t = day((v) => (v.replyTo && v.self.name.startsWith('Tuấn Kiệt') ? { kind: 'chat', vi: line } : null));
  await run(3000);
  for (let i = 0; i < 8; i++) {
    t.say('Cyan', 'Tuấn Kiệt hôm qua sao bỏ người đó?');
    await run(6000);
  }
  const own = t.mgr.getRoom(t.code)!.chatMessages.filter((c) => c.senderName.startsWith('Tuấn Kiệt'));
  assert.equal(own.filter((c) => c.text === line).length, 2);
  // the person is still answered, with something else
  assert.ok(own.length >= 6, `${own.length} lines`);
});

withClock('Online: "ý là sao?" after an answer goes on with who answered, not with who asked before that', async () => {
  const random = Math.random;
  let seed = 3;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  try {
    let onAnswerer = 0;
    let onAsker = 0;
    const words = ['khói bếp', 'trăng non', 'mưa rào', 'gió lạnh', 'cỏ dại', 'đá cuội', 'mây trôi', 'lá khô', 'sóng ngầm', 'đèn dầu'];
    let n = 0;
    for (let match = 0; match < 20; match++) {
      // Minh Khôi answers the person and asks them something back
      const t = day((v) => (!v.replyTo ? null : { kind: 'chat', vi: v.replyTo.text.startsWith('Minh Khôi') ? 'Cyan nói gì đi' : `tui thấy ${words[n++ % words.length]} thôi` }));
      await run(3000);
      const said = async (text: string) => {
        t.views.length = 0;
        t.say('Cyan', text);
        await run(8000);
        return t.views.filter((v) => v.replyTo?.text.includes(text)).map((v) => v.self.id);
      };
      await said('Minh Khôi nghĩ sao?');
      // nobody has answered since that question: the next line is still its answer
      if (match % 2) {
        if ((await said('ý là sao?')).includes(t.id['Minh Khôi'])) onAsker++;
        continue;
      }
      assert.deepEqual(await said('Đức Anh sao nghi Kiệt?'), [t.id['Đức Anh']]);
      const next = await said('ý là sao?');
      if (next.length === 1 && next[0] === t.id['Đức Anh']) onAnswerer++;
    }
    assert.ok(onAnswerer >= 9, `who answered went on ${onAnswerer}/10 times`);
    assert.ok(onAsker >= 4, `who asked followed up ${onAsker}/10 times`);
  } finally {
    Math.random = random;
  }
});

withClock('Online: "sao vote t" goes to who is voting, whatever another bot had asked', async () => {
  const random = Math.random;
  let seed = 3;
  Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  try {
    for (let match = 0; match < 12; match++) {
      const t = day((v) => (v.replyTo ? { kind: 'chat', vi: 'để tui nói' } : null));
      await run(3000);
      t.toVote();
      await run(3000);
      const me = t.id['Cyan'];
      const votes = t.m().dayVotes;
      for (let i = votes.length - 1; i >= 0; i--) if (votes[i].targetId === me || votes[i].voterId === t.id['Thảo Vy']) votes.splice(i, 1);
      votes.push({ voterId: t.id['Thảo Vy'], targetId: me });
      t.say('Tuấn Kiệt', 'Cyan thấy sao?');
      await run(1000);
      t.views.length = 0;
      // every other match an answer comes first, and the asker's follow-up is still waiting when the question lands
      if (match % 2) t.say('Cyan', 't chưa biết nữa');
      t.say('Cyan', 'sao vote t');
      await run(8000);
      const heard = t.views.filter((v) => v.replyTo?.text.includes('sao vote t')).map((v) => v.self.id);
      assert.ok(heard.includes(t.id['Thảo Vy']), `match ${match}: the voter was not asked`);
    }
    // nor whoever an earlier line of theirs asked and still owes
    const t = day((v) => (v.replyTo ? { kind: 'chat', vi: 'để tui nói' } : null));
    await run(3000);
    t.toVote();
    await run(3000);
    const me = t.id['Cyan'];
    const votes = t.m().dayVotes;
    for (let i = votes.length - 1; i >= 0; i--) if (votes[i].targetId === me || votes[i].voterId === t.id['Thảo Vy']) votes.splice(i, 1);
    votes.push({ voterId: t.id['Thảo Vy'], targetId: me });
    t.views.length = 0;
    t.say('Cyan', 'Tuấn Kiệt nghĩ sao?');
    t.say('Cyan', 'sao vote t');
    await run(8000);
    assert.ok(t.views.some((v) => v.self.id === t.id['Thảo Vy'] && v.replyTo?.text.includes('sao vote t')), 'the voter was not asked after an earlier question');
  } finally {
    Math.random = random;
  }
});

// what the village is told about a Seer's words depends on what they were
const seerPrompts = (c: { wolves: string[]; goods: string[]; dead?: string }, o: { lang?: 'vi' | 'en' } = {}) => {
  const players = ['Minh Hoàng', 'Ngọc Ánh', 'Tùng', 'Hải Đăng', 'Lan Anh'].map((name, i) => ({ id: `p${i}`, name, alive: i > 0 }));
  const view = { kind: 'vote', lang: o.lang ?? 'vi', round: 3, seed: '1', self: { id: 'p1', name: 'Ngọc Ánh', roleId: 'villager' }, players, chat: [], pinned: [{ by: 'p0', role: 'seer', day: 2, replies: [], ...c }] } as unknown as BotAiView;
  const user = buildBotAiPrompt(view).user;
  return { user, pick: user.slice(user.indexOf('[VOTE]')).split(/ hoặc | or \\?"/)[0] };
};
const BITTEN = 'bị cắn chết ngay đêm đó';

test('a Seer who only cleared people names nobody as suspect, and a proven one takes them off the ballot', () => {
  const proven = seerPrompts({ wolves: [], goods: ['p2', 'p3'], dead: BITTEN });
  assert.doesNotMatch(proven.user, /chỉ mặt|người bị họ chỉ/);
  assert.match(proven.user, /«Tùng», «(Hải )?Đăng» được soi ra dân[^.]*gần như chắc là dân, đừng nghi, đừng vote họ/);
  assert.ok(!proven.pick.includes('«Tùng»') && !proven.pick.includes('Đăng»') && /Anh»/.test(proven.pick), proven.pick);
  // its own eyes beat the claim: a Seer that saw a Wolf there is asked like a villager, and its ballot is moved back
  const own = { kind: 'vote', lang: 'vi', round: 3, seed: '1', self: { id: 'p1', name: 'Ngọc Ánh', roleId: 'seer' }, seen: [{ id: 'p2', wolf: true }], players: ['Minh Hoàng', 'Ngọc Ánh', 'Tùng', 'Hải Đăng'].map((name, i) => ({ id: `p${i}`, name, alive: i > 0 })), chat: [], pinned: [{ by: 'p0', role: 'seer', day: 2, replies: [], wolves: [], goods: ['p2'], dead: BITTEN }] } as unknown as BotAiView;
  assert.equal((parseBotAiDecision(own, '{"ai":"Đăng","vi":"x"}') as { target?: string }).target, 'p2');
  // not proven: told, still on the ballot
  const open = seerPrompts({ wolves: [], goods: ['p2'] });
  assert.match(open.user, /«Tùng» được soi ra dân\./);
  assert.doesNotMatch(open.user, /đừng vote họ|chỉ mặt/);
  assert.ok(open.pick.includes('«Tùng»'), open.pick);
  const en = seerPrompts({ wolves: [], goods: ['p2'], dead: BITTEN }, { lang: 'en' });
  assert.match(en.user, /«Tùng» was checked and is a villager[^.]*do not suspect or vote them/);
  assert.doesNotMatch(en.user, /naming somebody|whoever they named/);
});

test('a Seer who named a Wolf is still the biggest thing at the table, and the name is said', () => {
  const p = seerPrompts({ wolves: ['p4'], goods: ['p2'], dead: BITTEN });
  assert.match(p.user, /bị Tiên Tri chỉ mặt \(«(Lan )?Anh»\) là chuyện lớn nhất bàn/);
  assert.match(p.user, /người bị họ chỉ \(«(Lan )?Anh»\) rất đáng nghi/);
  assert.match(p.user, /«Tùng» được soi ra dân/);
  // the reader is the one named
  assert.match(seerPrompts({ wolves: ['p1'], goods: [], dead: BITTEN }).user, /người bị họ chỉ \(bạn\) rất đáng nghi/);
});

test('the first word of a Seer claim gets one answer even when it accuses nobody, and later reports none', () => {
  for (const [line, at] of [['t là tiên tri, đêm qua soi Vy ra dân', 'Thảo Vy'], ['t là tiên tri nha', 'Tùng']] as const) {
    const g = claimTable();
    g.say(1, 0, line);
    assert.deepEqual(g.reactions().map((j) => j.why), [{ t: 'claim', by: 'Tùng', at, clean: true }], line);
    g.say(1, 0, 't soi Kiệt ra dân nữa');
    assert.ok(g.reactions().length <= 1, line);
  }
});

// a poisoned liar dies at night too: its clearing proves nothing against another Seer's finding
test('a cleared seat another claimed Seer calls Wolf stays on the ballot and is still named', () => {
  const players = ['Minh Hoàng', 'Ngọc Ánh', 'Tùng', 'Hải Đăng'].map((name, i) => ({ id: `p${i}`, name, alive: i > 0 }));
  const claim = (by: string, o: object) => ({ by, role: 'seer', day: 2, replies: [], wolves: [], goods: [], ...o });
  const view = { kind: 'vote', lang: 'vi', round: 3, seed: '1', self: { id: 'p1', name: 'Ngọc Ánh', roleId: 'villager' }, players, chat: [], pinned: [claim('p0', { goods: ['p2'], dead: 'bị cắn chết ngay đêm đó' }), claim('p3', { wolves: ['p2'] })] } as unknown as BotAiView;
  const user = buildBotAiPrompt(view).user;
  assert.ok(user.slice(user.indexOf('[VOTE]')).split(' hoặc ')[0].includes('«Tùng»'), user);
  assert.match(user, /bị Tiên Tri chỉ mặt \(«Tùng»\)/);
  assert.match(user, /«Tùng» được soi ra dân\./);
  assert.doesNotMatch(user, /đừng vote họ/);
});
