// A whole match of bots' own heads with a fake model, up to day 3: each prompt holds what its seat knows, and what one
// head wrote for itself reaches no other head, no chat and no player's screen.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createRealtimeCore, WS_OPEN } from './realtimeCore.ts';
import { MemoryStateStore } from './stateStore.ts';
import { DEFAULT_AI_SETTINGS } from './aiService.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { askSoloAi, refreshSoloAi } from '../game/soloAi.ts';
import { buildBaseView, buildBotAiPrompt, parseBotAiDecision, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import { tallyVotesWithMayor } from '../game/agrouMechanics.ts';
import { dayPending, dueTurns, fillBallots, runDayTurn } from '../game/botDay.ts';
import type { BotRoom } from '../game/botRun.ts';
import type { LiveTable } from '../game/botRun.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

const ROLES: RoleId[] = ['werewolf', 'werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', 'hunter', 'cupid', 'villager', 'villager', 'villager'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const plain = (n: string) => n.replace(/ \(Bot\)$/, '');
const leaks = (text: string, own?: string) => [...text.matchAll(/(NGHI|SO)_\[([^\]]+)\]/g)].filter((m) => m[1] === 'NGHI' || m[2] !== own).map((m) => m[0]);

test('Online: twelve heads to day 3', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const realFetch = globalThis.fetch;
  try {
    const prompts: Array<{ who: string; user: string }> = [];
    const who = new Map<string, RoleId>();
    const names = (role: RoleId) => [...who].filter(([, r]) => r === role).map(([n]) => n);
    let claimed = false;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const user = JSON.parse(String(init?.body)).messages.at(-1).content as string;
      const me = /^Bạn là «([^»]+)»/.exec(user)?.[1] ?? '?';
      prompts.push({ who: me, user });
      const [v1, v2, v3] = names('villager');
      const round = Number(/Đang là đêm (\d)/.exec(user)?.[1] ?? 0);
      const night = /Tới lượt bạn: (bầy Sói|soi|chọn người để che|ghim|ghép|Sói đang cắn)?/.exec(user)?.[1] ?? (user.includes('Sói đang cắn:') ? 'witch' : '');
      const pick: Record<string, unknown> = {};
      if (user.includes('bầy Sói chọn người để cắn')) pick.target = [v1, v2, v3][round - 1];
      else if (user.includes('soi một người')) pick.target = names('werewolf')[round - 1];
      // night 2 the guard stands before the bite: nobody dies
      else if (night === 'chọn người để che') pick.target = round === 2 ? v2 : round === 1 ? v3 : v1;
      else if (night === 'ghim') pick.target = null;
      else if (night === 'ghép') pick.lovers = [names('werewolf')[0], names('seer')[0]];
      else if (user.includes('Sói đang cắn:')) Object.assign(pick, { heal: null, poison: null });
      let say = '';
      if (names('seer').includes(me) && !claimed && user.includes('"say"')) {
        claimed = true;
        say = `tôi là tiên tri, ${names('werewolf')[0]} là ma sói`;
      }
      const out = { think: `NGHI_[${me}]`, say, vote: 'trắng', book: `SO_[${me}]`, ...pick };
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', dailyLimit: 100000, netDailyLimit: 100000, perMatchLimit: 2000 });
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true });
    await core.ready;
    const rm = core.roomManager as any;
    const screen: string[] = [];
    const code = 'NAO';
    const h = core.onConnection({ readyState: WS_OPEN, close() {}, send: (d: string) => void screen.push(d) } as any, '10.0.0.1');
    const send = async (o: object) => {
      await h.onMessage(JSON.stringify({ code, ...o }));
      await flush();
    };
    await send({ type: 'room:join', user: { id: 'me', name: 'Cu Tèo' }, villageSize: 12 });
    await send({ type: 'room:fill_bots' });
    const bots: Array<{ id: string; name: string }> = rm.getRoom(code).participants.filter((p: any) => p.id !== 'me');
    bots.forEach((b, i) => who.set(plain(b.name), ROLES[i]));
    const res = rm.startMatch(code, 'me', { now: Date.now(), customRoles: { me: 'villager', ...Object.fromEntries(bots.map((b, i) => [b.id, ROLES[i]])) }, timerConfig: { nightActionSec: 10, dayDiscussSec: 120, dayVoteSec: 30 } });
    assert.ok(res.ok, res.error);
    const m = () => rm.getMatchState(code);
    for (let t = 0; t < 6000; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
      const st = m();
      if (st.phase === 'game_over' || st.round === 4) break;
      const me = st.players.find((p: any) => p.id === 'me');
      me.isAlive = true;
      if (st.gate && t % 4 === 0) await send({ type: 'room:gate_ready', gate: st.gate.kind, round: st.round });
    }
    assert.deepEqual([m().round, m().phase], [4, 'night']);
    // let day 3 be played a little
    for (let t = 0; t < 60; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
    }

    for (const p of prompts) {
      assert.deepEqual(leaks(p.user, p.who), [], p.who);
      assert.match(p.user, /- 3 Ma Sói:/, p.who);
      assert.match(p.user, /- 1 Tiên Tri:/, p.who);
    }
    const room = core.roomManager.getRoom(code) as any;
    assert.deepEqual(leaks(JSON.stringify(room.chatMessages)), []);
    assert.deepEqual(leaks(screen.join('\n')), []);

    const day3 = (name: string) => prompts.filter((p) => p.who === name && p.user.includes('Đang là ngày 3')).at(-1)?.user;
    const alive = new Set(m().players.filter((p: any) => p.isAlive).map((p: any) => plain(p.name)));
    const must: Partial<Record<RoleId, RegExp[]>> = {
      bodyguard: [/Đêm 1: bạn che «/, /Đêm 2: bạn che «/],
      werewolf: [/Đêm 1: bầy Sói cắn «[^»]+», sáng ra «[^»]+» đã chết\./, /Đêm 2: bầy Sói cắn «[^»]+», sáng ra «[^»]+» không chết\./],
      // on night 2 the guard stood before the bite: the Witch is shown nobody
      witch: [/Đêm 1: bạn thấy Sói cắn «/],
      hunter: [/Đêm 1: bạn không ghim ai\./],
      cupid: [/Đêm 1: bạn ghép đôi «/],
      seer: [/Đêm 1 bạn soi «[^»]+»: là Sói\./],
    };
    const seen = new Set<string>();
    for (const [name, role] of who) {
      if (!alive.has(name)) continue;
      const user = day3(name);
      assert.ok(user, `${role} ${name} had no turn on day 3`);
      seen.add(role);
      assert.match(user, /Đêm 2 không ai chết\./, role);
      // the claimer reads its own claim as its own; everybody else as the claimer's
      assert.match(user, role === 'seer' ? /Bạn đã nói với cả làng \(ngày [12]\): tự nhận Tiên Tri, đêm [12] soi «[^»]+» ra Sói\./ : /Ngày [12]: «[^»]+» tự nhận là Tiên Tri, đêm [12] soi «[^»]+» ra Sói\./, role);
      assert.match(user, /Đôi yêu nhau khác phe/, role);
      for (const re of must[role] ?? []) assert.match(user, re, `${role}: ${re}`);
      if (role !== 'werewolf') assert.doesNotMatch(user, /Đồng bọn Sói|Chat của bầy Sói|bầy Sói cắn «/, role);
      if (role !== 'seer') assert.doesNotMatch(user, /bạn soi «/, role);
      if (role !== 'bodyguard') assert.doesNotMatch(user, /bạn che «/, role);
      if (role !== 'witch') assert.doesNotMatch(user, /bạn thấy Sói cắn/, role);
    }
    for (const role of ['werewolf', 'seer', 'bodyguard', 'witch', 'villager']) assert.ok(seen.has(role), `no living ${role} on day 3`);
    core.closeAll();
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
});

test('Solo: the day heads share nothing they wrote for themselves', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const NAMES = 'Cu Tèo|Lan Anh|Đức Huy|Minh Khôi|Bảo Trâm|Gia Bảo|Thảo My|Quốc Trung|Hải Đăng|Ngọc Ánh|Tuấn Kiệt|Thanh Trúc'.split('|');
    const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i ? ROLES[i - 1] : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase = 'day_discussion';
    const prompts: Array<{ who: string; user: string }> = [];
    const started = Date.now();
    let ends = started + 40_000;
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => ends, minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      // what the server does with a Solo view: bound it, word it, read the answer
      ask: async (raw: BotAiView) => {
        const view = sanitizeBotAiView(JSON.parse(JSON.stringify(raw)))!;
        const me = view.self.name;
        prompts.push({ who: me, user: buildBotAiPrompt(view).user });
        return parseBotAiDecision(view, JSON.stringify({ think: `NGHI_[${me}]`, say: `chào ${prompts.length}`, vote: 'trắng', book: `SO_[${me}]` }));
      },
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (let t = 0; t < 280; t++) {
      if (t === 160) (phase = 'day_voting'), (ends = Date.now() + 30_000);
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
    }
    assert.ok(new Set(prompts.map((p) => p.who)).size >= 8, `${prompts.length} turns`);
    for (const p of prompts) assert.deepEqual(leaks(p.user, p.who), [], p.who);
    assert.deepEqual(leaks(JSON.stringify(messages)), []);
    assert.ok(messages.length, 'nobody spoke');
  } finally {
    mock.timers.reset();
  }
});

// A person's words reach every bot they may concern: none of them is left out because the code guessed another was meant.
test('a person asking "sao vote t" always reaches the bot voting them', () => {
  const seats = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const votes = [{ voterId: 'p1', targetId: 'p0' }];
  const scenes: Array<[string, Array<[string, string]>, string]> = [
    ['another bot has just asked them something', [['p2', 'Cu Tèo nghi ai v?']], 'sao vote t'],
    ['another bot is about to go on', [['p2', 'Cu Tèo nói đi']], 'sao vote t'],
    ['they have just asked somebody else', [['p0', 'Đức Huy sao im v']], 'ủa sao vote t'],
    ['they name somebody else in the same breath', [], 'sao vote t, t thấy Đức Huy mới lạ'],
    ['three others are named and the voter is not', [], 'Đức Huy Minh Khôi Bảo Trâm nói xem, sao vote t'],
  ];
  for (const [scene, earlier, said] of scenes)
    for (let seed = 0; seed < 20; seed++) {
      const chat = [...earlier, ['p0', said] as [string, string]].map(([senderId, text], i) => ({ id: `c${i}`, senderId, text, at: 1000 + i }));
      const s = { day: 1, phase: 'day_voting', endsAt: 90_000, dayStartedAt: 0, minds: emptyMinds(), seats, votes, chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
      const due = [2000, 9000].flatMap((now) => dueTurns(s, now, () => (seed % 7) / 7));
      assert.ok(due.some((t) => t.botId === 'p1' && t.person), `${scene}: ${due.map((t) => t.botId)}`);
      // one line of a person does not set the whole table thinking at once
      assert.ok(due.filter((t) => t.person).length <= 3, scene);
    }
});

/** An eight-seat Online match, all bots but an idle person, with `model` standing in for the AI. */
async function onlineMatch(model: (user: string) => Response, perMatchLimit = 2000, days = 3, table?: { seats: number; roles: RoleId[] }): Promise<any> {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => model(JSON.parse(String(init?.body)).messages.at(-1).content)) as typeof fetch;
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', dailyLimit: 100000, netDailyLimit: 100000, perMatchLimit });
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true });
    await core.ready;
    const rm = core.roomManager as any;
    const h = core.onConnection({ readyState: WS_OPEN, close() {}, send: () => {} } as any, '10.0.0.1');
    const send = async (o: object) => {
      await h.onMessage(JSON.stringify({ code: 'HONG', ...o }));
      await flush();
    };
    await send({ type: 'room:join', user: { id: 'me', name: 'Cu Tèo' }, villageSize: table?.seats ?? 8 });
    await send({ type: 'room:fill_bots' });
    const bots: Array<{ id: string }> = rm.getRoom('HONG').participants.filter((p: any) => p.id !== 'me');
    const roles: RoleId[] = table?.roles ?? ['werewolf', 'werewolf', 'seer', 'bodyguard', 'villager', 'villager', 'villager'];
    const res = rm.startMatch('HONG', 'me', { now: Date.now(), customRoles: { me: 'villager', ...Object.fromEntries(bots.map((b, i) => [b.id, roles[i]])) }, timerConfig: { nightActionSec: 10, dayDiscussSec: 30, dayVoteSec: 30 } });
    assert.ok(res.ok, res.error);
    const m = () => rm.getMatchState('HONG');
    for (let t = 0; t < 8000 * Math.min(days, 8) && m().phase !== 'game_over' && (m().publicLog?.rounds.length ?? 0) < days; t++) {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
      const st = m();
      if (st.gate && t % 4 === 0) await send({ type: 'room:gate_ready', gate: st.gate.kind, round: st.round });
    }
    const out = { ...m(), chat: rm.getRoom('HONG').chatMessages.map((c: any) => ({ ...c })) };
    core.closeAll();
    return out;
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
}
const answer = (o: object) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200, headers: { 'content-type': 'application/json' } });
const botBallots = (st: any) => st.publicLog.rounds.map((r: any) => r.votes.filter((v: any) => v.voterId !== 'me' && !v.auto).length);

// a legal night move and, by day, silence with the ballot held back
const held = (user: string) => answer({ nghi: 'x', say: '', vote: 'giữ', book: 'x', target: /trong: «([^»]+)»/.exec(user)?.[1] ?? null, heal: null, poison: null });

test('Online: AI on but out of calls, the stock ballots still fall', async () => {
  // the first call of the match is the only one it may have
  const st = await onlineMatch(held, 1);
  assert.ok(botBallots(st)[0] >= 5, `ballots ${botBallots(st)}`);
});

test('Online: every day call failing, the stock ballots still fall', async () => {
  const st = await onlineMatch((user) => (user.includes('Đang là ngày') ? new Response('down', { status: 500 }) : held(user)));
  assert.ok(botBallots(st)[0] >= 5, `ballots ${botBallots(st)}`);
});

test('Online: a ballot a bot holds back itself is cast by nobody', async () => {
  const st = await onlineMatch(held);
  assert.deepEqual(botBallots(st).slice(0, 2), [0, 0]);
});

test('Solo: a ballot a bot cast itself is counted, whatever the stock tally would have picked', () => {
  const own = [{ voterId: 'p1', targetId: 'p2' }];
  const picks = [{ voterId: 'p1', targetId: 'p3' }, { voterId: 'p4', targetId: 'p3' }];
  assert.deepEqual(fillBallots(own, new Set(['p1', 'p4']), picks), [...own, picks[1]]);
  // five ballots on the screen, every voter still down as pending: the count is five, not none
  const shown = [1, 2, 3, 4, 5].map((i) => ({ voterId: `p${i}`, targetId: 'p0' }));
  const other = shown.map((v) => ({ ...v, targetId: 'p6' }));
  assert.deepEqual(tallyVotesWithMayor(fillBallots(shown, new Set(shown.map((v) => v.voterId)), other), null).counts, { p0: 5 });
});

test('Solo: a head holds its ballot back only by answering; a failed call leaves the stock pick on', async () => {
  const run = async (reply: object | null) => {
    const held: string[] = [];
    const room = {
      live: (fn: (s: LiveTable) => unknown) => fn({ day: 1, phase: 'day_voting', endsAt: 60_000, minds: emptyMinds(), seats: [], votes: [], chat: [], table: { claims: [], acts: [] }, view: () => ({ chat: [] }) } as unknown as LiveTable),
      ask: async () => reply, typing: () => {}, keep: () => {}, sleep: async () => {}, now: () => 0, rng: () => 0, hold: (id: string) => held.push(id),
    } as unknown as BotRoom;
    const ballot = await runDayTurn(room, { botId: 'p1', why: 'vote', at: 0 });
    return { ballot, held };
  };
  assert.deepEqual(await run(null), { ballot: undefined, held: [] });
  assert.deepEqual(await run({ kind: 'chat', vi: '' }), { ballot: undefined, held: ['p1'] });
  assert.deepEqual(await run({ kind: 'chat', vi: '', vote: 'p2' }), { ballot: 'p2', held: [] });
});

test('Online: the AI failing from the second day on, the match still reaches a result', async () => {
  let down = false;
  const st = await onlineMatch((user) => {
    down ||= user.includes('Đang là ngày 2');
    return down ? new Response('down', { status: 500 }) : held(user);
  }, 2000, 99);
  assert.equal(st.phase, 'game_over', `round ${st.round}`);
  // and the village went on voting once the AI was gone (the second day on)
  assert.ok(botBallots(st).slice(1).some((n: number) => n > 0), `ballots ${botBallots(st)}`);
});

for (const seats of [12, 20])
  test(`Online: at a cap of 120, every ballot of the first two days is asked of the model (${seats} seats)`, async () => {
    const asked = new Map<string, Set<string>>();
    const roles: RoleId[] = ['werewolf', 'werewolf', 'werewolf', 'seer', 'bodyguard', 'witch', ...(seats === 20 ? (['werewolf', 'werewolf'] as RoleId[]) : [])];
    const st = await onlineMatch(
      (user) => {
        const day = /Đang là ngày (\d+), cả làng đang bỏ phiếu/.exec(user)?.[1];
        // a bot that already voted on a talking turn gets no slot: any turn of the vote asks for its ballot
        if (day) (asked.get(day) ?? asked.set(day, new Set()).get(day)!).add(/^Bạn là «([^»]+)»/.exec(user)![1]);
        // it keeps talking, so the talk has every chance to eat the calls
        const pick = /trong: «([^»]+)»/.exec(user)?.[1] ?? null;
        return answer({ nghi: 'x', say: `ừ ${Math.random().toString(36).slice(2, 8)}`, vote: 'trắng', book: 'x', target: pick, heal: null, poison: null });
      },
      120,
      2,
      { seats, roles: [...roles, ...Array(seats - 1 - roles.length).fill('villager')] }
    );
    for (const round of st.publicLog.rounds.slice(0, 2)) {
      const voters = round.votes.filter((v: any) => v.voterId !== 'me').length;
      assert.equal(asked.get(String(round.round))?.size, voters, `day ${round.round}: ${asked.get(String(round.round))?.size} asked of ${voters}`);
    }
  });

test('Solo: ten lines typed while being voted: no bot answers twice at once, and the vote waits for every answer', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const players = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    const votes = [{ voterId: 'p1', targetId: 'p0' }];
    const started = Date.now();
    const inflight: Record<string, number> = {};
    let twice = 0;
    let owed = 0;
    let n = 0;
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => 'day_voting' as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 90_000, minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: () => true,
      ask: async (raw: BotAiView) => {
        const id = raw.self.id;
        if ((inflight[id] = (inflight[id] ?? 0) + 1) > 1) twice++;
        const answering = raw.turn?.why !== 'free';
        if (answering) owed++;
        await new Promise((r) => setTimeout(r, 4000));
        inflight[id]--;
        if (answering) owed--;
        return { kind: 'chat', vi: `câu số ${++n} của tui nè, dài dài một chút cho gõ lâu hơn chút xíu nha`, en: 'x' };
      },
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    const early: number[] = [];
    for (let t = 0; t < 240; t++) {
      if (t >= 8 && t < 88 && t % 8 === 0) messages.push({ id: `h${t}`, senderId: 'p0', senderName: 'Cu Tèo', text: `sao vote t hoài v ${t}`, timestamp: Date.now(), isSystem: false, isGhost: false });
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
      if (owed > 0 && !table.pending()) early.push(t);
    }
    assert.equal(twice, 0, 'one bot was asked twice at once');
    assert.deepEqual(early, [], 'the table said it was done while an answer was still being written');
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
});

test('a person telling something, naming nobody and asking nothing, gets one head at once and no more', () => {
  const seats = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const chat = [{ id: 'c0', senderId: 'p0', text: 't nghĩ bỏ trắng đi ngủ đi', at: 1000 }];
  const s = { day: 1, phase: 'day_discussion', endsAt: 90_000, dayStartedAt: 0, minds: emptyMinds(), seats, votes: [], chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
  assert.equal(dueTurns(s, 2000).filter((t) => t.person).length + dueTurns(s, 2500).length, 1);
});

test('a person talking back and forth with one bot does not silence the table: the others still get the floor', () => {
  const seats = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo Vy'].map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
  const s = { day: 1, phase: 'day_discussion', endsAt: 300_000, dayStartedAt: 0, minds: emptyMinds(), seats, votes: [], chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
  const others = new Set<string>();
  let seed = 1;
  for (let now = 1000; now <= 61_000; now += 500) {
    if (now % 5000 === 1000) chat.push({ id: `c${now}`, senderId: 'p0', text: 'Lan Anh sao m nói vậy', at: now });
    for (const t of dueTurns(s, now, () => (seed = (seed * 48271) % 2147483647) / 2147483647)) {
      if (t.botId !== 'p1') others.add(`${now}:${t.botId}`);
      // the turn ends at once, as runDayTurn would leave it
      const state = s.minds.talk!;
      delete state.busy[t.key!];
    }
  }
  assert.ok(others.size >= 6, `${others.size} turns for the others in a minute`);
  assert.ok(new Set([...others].map((x) => x.split(':')[1])).size >= 4, [...others].join());
});

test('bots chattering among themselves never hold a finished vote open; a person waiting does', () => {
  const talk = (person?: boolean) => ({ minds: { ...emptyMinds(), talk: { day: 1, seen: [], queue: [], had: {}, spoke: 0, free: 0, last: [], busy: { 'p1:1': { bot: 'p1', at: 0, ...(person ? { person } : {}) } } } } });
  assert.equal(dayPending(talk()), false);
  assert.equal(dayPending(talk(true)), true);
});

// A bot answers after `think` ms; what it was asked and when is kept, so two thoughts at once show.
const TABLE8 = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo Vy', 'Đức Anh'];
for (const size of [8, 20])
test(`three bots calling each other without end: who gets a turn before the vote (${size} seats)`, () => {
  const seats = [...TABLE8, ...'Thảo My|Quốc Trung|Hải Đăng|Ngọc Ánh|Tuấn Kiệt|Thanh Trúc|Khánh Duy|Bích Ngọc|Hữu Phước|Kim Ngân|Nhật Minh|Trúc Lam'.split('|')].slice(0, size).map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));
  const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
  const s = { day: 1, phase: 'day_discussion', endsAt: 60_000, dayStartedAt: 0, minds: emptyMinds(), seats, votes: [], chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
  const running: Array<{ done: number; key: string; bot: string }> = [];
  const had = new Set<string>();
  let seed = 7;
  const next: Record<string, string> = { p1: 'Đức Huy', p2: 'Minh Khôi', p3: 'Lan Anh' };
  chat.push({ id: 'c0', senderId: 'p1', text: 'Đức Huy nghĩ sao', at: 500 });
  for (let now = 1000; now <= 60_000; now += 500) {
    for (const r of [...running].filter((r) => r.done <= now)) {
      running.splice(running.indexOf(r), 1);
      const state = s.minds.talk!;
      delete state.busy[r.key];
      // the three always answer by naming the next of them
      if (next[r.bot]) chat.push({ id: `c${now}${r.bot}`, senderId: r.bot, text: `${next[r.bot]} nghĩ sao`, at: now });
    }
    for (const t of dueTurns(s, now, () => (seed = (seed * 48271) % 2147483647) / 2147483647)) {
      had.add(t.botId);
      running.push({ done: now + 4000, key: t.key!, bot: t.botId });
    }
  }
  // a small table: everybody; a big one cannot in a minute, so the count is only shown
  if (size === 8) assert.deepEqual(seats.filter((p) => p.bot && !had.has(p.id)).map((p) => p.name), []);
  else console.log(`20 seats, 60 s: ${had.size}/19 bots had a turn`);
});

test('one bot, one thought at a time: a voting slot waits for the turn already running and the later decision counts', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    const minds = emptyMinds();
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let inflight = 0;
    let twice = 0;
    let asked = 0;
    const answers = ['p2', 'p3'];
    const room = (choose: boolean[]) =>
      ({
        live: (fn: (s: LiveTable) => unknown) =>
          fn({ day: 1, phase: 'day_voting', endsAt: Date.now() + 60_000, dayStartedAt: 0, minds, seats: [{ id: 'p1', name: 'Lan Anh', alive: true, bot: true }], votes, chat: [], table: { claims: [], acts: [] }, view: () => ({ chat: [] }), vote: (voterId: string, targetId: string) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true) } as unknown as LiveTable),
        ask: async () => {
          if (++inflight > 1) twice++;
          const n = asked++;
          await new Promise((r) => setTimeout(r, 3000));
          inflight--;
          return { kind: 'chat', vi: '', ...(choose[n] ? { vote: answers[n] } : {}) };
        },
        typing: () => {}, keep: () => {}, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now(), rng: () => 0, hold: () => {},
      }) as unknown as BotRoom;
    const run = async (choose: boolean[]) => {
      votes = [];
      minds.talk = undefined;
      inflight = twice = asked = 0;
      // a talking turn is handed out, then the engine calls the bot's voting slot while it is still thinking
      const s = room(choose).live((x) => x)!;
      s.chat.push({ id: 'c', senderId: 'p0', text: 'Lan Anh m vote ai', at: Date.now() } as never);
      const table = { ...s, seats: [{ id: 'p0', name: 'Cu Tèo', alive: true, bot: false }, ...s.seats] } as LiveTable;
      const [turn] = [...dueTurns(table, Date.now()), ...dueTurns(table, Date.now() + 500)];
      const own = room(choose);
      const talking = runDayTurn(own, turn);
      let slot: string | undefined;
      const voting = runDayTurn(own, { botId: 'p1', why: 'vote', at: Date.now() }).then((to) => (slot = to));
      for (let i = 0; i < 40; i++) {
        mock.timers.tick(500);
        await flush();
      }
      await Promise.all([talking, voting]);
      // the caller casts the slot's ballot
      return { twice, asked, ballot: slot ?? votes.find((v) => v.voterId === 'p1')?.targetId };
    };
    // the running turn votes: the slot is not asked again
    assert.deepEqual(await run([true, true]), { twice: 0, asked: 1, ballot: 'p2' });
    // the running turn casts nothing: the slot is asked after it, and its answer is the one counted
    assert.deepEqual(await run([false, true]), { twice: 0, asked: 2, ballot: 'p3' });
  } finally {
    mock.timers.reset();
  }
});

/** One bot at a table: what it posts, and what its model is asked and when. */
function lone(answer: (n: number, view: BotAiView) => { ms: number; say?: string; vote?: string } | null) {
  const players = ['Cu Tèo', 'Lan Anh', 'Đức Huy'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const minds = emptyMinds();
  const s = { day: 1, phase: 'day_voting', votes: [] as Array<{ voterId: string; targetId: string }>, posted: [] as string[], held: [] as string[], asked: 0, chat: [] as Array<{ id: string; senderId: string; text: string; at: number }> };
  const live = () =>
    ({
      day: s.day, phase: s.phase, endsAt: Date.now() + 60_000, dayStartedAt: 0, minds, votes: s.votes, chat: s.chat, table: { claims: [], acts: [] }, matchKey: '1',
      seats: [{ id: 'p0', name: 'Cu Tèo', alive: true, bot: false }, { id: 'p1', name: 'Lan Anh', alive: true, bot: true }],
      view: () => ({ chat: [] }),
      post: (_id: string, line: { vi: string }) => void s.posted.push(line.vi),
      vote: (voterId: string, targetId: string) => ((s.votes = [...s.votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
    }) as unknown as LiveTable;
  const room = {
    live: (fn: (x: LiveTable) => unknown) => fn(live()),
    ask: async (view: BotAiView) => {
      const a = answer(s.asked++, view);
      if (!a) return null;
      await new Promise((r) => setTimeout(r, a.ms));
      const turnView = { ...buildBaseView('chat', 'vi', 1, players[1], players, []), turn: view.turn, facts: { phase: 'day_voting', deaths: [], rounds: [], said: [] } } as unknown as BotAiView;
      return parseBotAiDecision(turnView, `{"nghi":"x","say":"${a.say ?? ''}","vote":"${a.vote ?? 'giữ nguyên'}","book":"x"}`);
    },
    typing: () => {}, keep: () => {}, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now(), rng: () => 0, hold: (id: string) => void s.held.push(id),
  } as unknown as BotRoom;
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 250) {
      await flush();
      mock.timers.tick(250);
      await flush();
    }
  };
  return { s, room, live, run };
}

test('one turn may send several short messages, each on its own, and the rest is dropped when the phase ends', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    // the model writes real line breaks inside the string, as it does
    const say = 'ơ??\nem á\nem dân mà anh Kiệt\nthiệt luôn';
    const t = lone(() => ({ ms: 500, say }));
    t.s.phase = 'day_discussion';
    const done = runDayTurn(t.room, { botId: 'p1', why: 'free', at: Date.now() });
    await t.run(30_000);
    await done;
    assert.deepEqual(t.s.posted, ['ơ??', 'em á', 'em dân mà anh Kiệt']);
    const u = lone(() => ({ ms: 500, say }));
    u.s.phase = 'day_discussion';
    const cut = runDayTurn(u.room, { botId: 'p1', why: 'free', at: Date.now() });
    for (let i = 0; i < 80 && !u.s.posted.length; i++) await u.run(250);
    u.s.phase = 'day_voting';
    await u.run(30_000);
    await cut;
    assert.deepEqual(u.s.posted, ['ơ??']);
  } finally {
    mock.timers.reset();
  }
});

test('a person asking while the ballot is being thought about takes it over: answered at once, one ballot', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    // the voting slot takes 6 s and would say p2; the answer takes 2 s and says p3
    const t = lone((n) => (n === 0 ? { ms: 6000, vote: 'Lan Anh' } : { ms: 2000, say: 't vote nè', vote: 'Đức Huy' }));
    let slot: string | undefined = 'unset';
    const voting = runDayTurn(t.room, { botId: 'p1', why: 'vote', at: Date.now() }).then((to) => (slot = to));
    await t.run(1000);
    t.s.chat.push({ id: 'c', senderId: 'p0', text: 'Lan Anh m vote ai', at: Date.now() });
    const due = () => dueTurns(t.live(), Date.now());
    due();
    await t.run(500);
    const [turn] = due();
    assert.ok(turn?.person, 'the answer waited for the ballot');
    const talking = runDayTurn(t.room, turn);
    await t.run(4000);
    assert.deepEqual(t.s.posted, ['t vote nè']);
    await t.run(20_000);
    await Promise.all([voting, talking]);
    assert.equal(slot, undefined);
    assert.deepEqual(t.s.votes.map((v) => v.voterId), ['p1']);
    assert.deepEqual(t.s.held, []);
    assert.equal(t.s.asked, 2);
  } finally {
    mock.timers.reset();
  }
});

test('the time the model took counts as typing time when a person is waiting', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    const t = lone(() => ({ ms: 6000, say: 'mình bỏ trắng, chưa thấy ai lạ hết trơn á nha' }));
    t.s.phase = 'day_discussion';
    const done = runDayTurn(t.room, { botId: 'p1', why: 'line', from: 'Cu Tèo', text: 'Lan Anh sao', person: true, at: Date.now() });
    await t.run(6750);
    assert.equal(t.s.posted.length, 1, 'still typing after the model had already taken six seconds');
    await t.run(5000);
    await done;
  } finally {
    mock.timers.reset();
  }
});

test('Solo, 20 seats on the default clock: every bot is offered a line and votes by itself, for no more calls, and the lines can be read', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const names = 'Cu Tèo|Lan Anh|Đức Huy|Minh Khôi|Bảo Trâm|Gia Bảo|Thảo My|Quốc Trung|Hải Đăng|Ngọc Ánh|Tuấn Kiệt|Thanh Trúc|Khánh Duy|Bích Ngọc|Hữu Phước|Kim Ngân|Nhật Minh|Trúc Lam|Thảo Vy|Đức Anh'.split('|');
    const players = names.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    const posted: number[] = [];
    const started = Date.now();
    let phase = 'day_discussion';
    let ends = started + 35_000;
    const speakers = new Set<string>();
    const votes: Array<{ voterId: string; targetId: string }> = [];
    let ballotCalls = 0;
    const answered = new Map<string, number>();
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => phase as never, players: () => players, messages: () => messages,
      votes: () => votes, brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => ends, minds: () => minds,
      post: (msg) => {
        messages.push(msg);
        if (phase === 'day_voting') posted.push(Date.now());
      },
      vote: (voterId, targetId) => (votes.push({ voterId, targetId }), true),
      ask: async (raw: BotAiView) => {
        const view = sanitizeBotAiView(JSON.parse(JSON.stringify(raw)))!;
        const canSpeak = buildBotAiPrompt(view).user.includes('"say":');
        if (view.turn?.why === 'vote' || view.turn?.why === 'last') ballotCalls++;
        if (canSpeak) speakers.add(view.self.id);
        await new Promise((r) => setTimeout(r, 3000));
        if (view.turn?.why === 'vote' || view.turn?.why === 'last') answered.set(view.self.id, Date.now());
        return { kind: 'chat', ...(canSpeak ? { vi: `câu của ${view.self.name}`, en: 'x' } : { vi: '' }), ...(view.turn?.why === 'vote' || view.turn?.why === 'last' ? { vote: 'p0' } : {}) };
      },
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 250) {
        table.tick();
        await flush();
        mock.timers.tick(250);
        await flush();
      }
    };
    await run(35_000);
    phase = 'day_voting';
    ends = Date.now() + 25_000;
    const spoken = speakers.size;
    const cast = new Map<string, number>();
    // the slots App hands out: one a second or so through the vote
    const slot = new Map<string, number>();
    for (let i = 1; i < 20; i++) {
      slot.set(`p${i}`, Date.now());
      void table.ballot(`p${i}`).then((to) => (cast.set(`p${i}`, Date.now()), to && votes.push({ voterId: `p${i}`, targetId: to })));
      await run(1000);
    }
    await run(20_000);
    assert.ok(spoken < 19, `${spoken}: the discussion alone is meant to be too short`);
    assert.deepEqual(players.slice(1).filter((p) => !speakers.has(p.id)).map((p) => p.name), []);
    assert.equal(ballotCalls, 19);
    assert.equal(cast.size, 19);
    // a big table hears each bot less often: never over twelve lines a minute, and a line beside a ballot only onto a
    // free floor. Every bot still votes with its own head
    assert.ok(messages.length >= 5 && messages.length <= 16, `${messages.length} lines in 80 s`);
    for (const [i, m] of messages.entries()) if (i) assert.ok(m.timestamp - messages[i - 1].timestamp >= 4000, `${m.timestamp - messages[i - 1].timestamp} ms apart`);
    // a ballot never waits for its line to be typed (1.5 s at least): it is cast as soon as the model answers. Counted
    // from the answer, as a slot falling while the bot answers a talking turn rightly waits for that one first
    for (const [id, at] of cast) {
      // (a bot that voted on an earlier turn is done the moment its slot falls)
      const waited = at - Math.max(slot.get(id)!, answered.get(id) ?? 0);
      assert.ok(waited < 1500, `${id} waited ${waited} ms to vote`);
    }
    const inTime = posted.filter((at) => at <= ends).length;
    console.log(`${inTime} of ${posted.length} lines of the vote landed inside its 25 s`);
    const gaps = posted.slice(1).map((at, i) => at - posted[i]);
    assert.ok(Math.min(...gaps) >= 1500, `lines of the vote ${Math.min(...gaps)} ms apart`);
  } finally {
    mock.timers.reset();
  }
});

test('Online: a night call that keeps failing is tried three times, and the seat is told the machine chose', async () => {
  const tries = new Map<string, number>();
  const st = await onlineMatch((user) => {
    if (user.includes('Đang là ngày') || !user.includes('soi một người')) return held(user);
    const who = /^Bạn là «[^»]+»/.exec(user)![0];
    tries.set(who, (tries.get(who) ?? 0) + 1);
    return new Response('down', { status: 500 });
  }, 2000, 1);
  assert.equal(Math.max(...tries.values()), 3, `${[...tries.values()]}`);
  const nights = Object.values(st.botMinds.minds).flatMap((m: any) => m.nights ?? []);
  assert.ok(nights.some((l: string) => /^Đêm 1: bạn chưa kịp chọn, hệ thống chọn thay: bạn soi /.test(l)), nights.join(' | '));
  assert.ok(!nights.some((l: string) => /hệ thống chọn thay: bạn che/.test(l)), 'the guard answered');
});

test('Online: a ballot the machine casts after one bot\'s calls failed follows what it said, and the seat is told', async () => {
  let spoke = '';
  const st = await onlineMatch((user) => {
    // nobody bites the one the speaker will name: a ballot for the dead is blank
    if (!user.includes('Đang là ngày')) return held(user.replace(/«Cu Tèo»,? ?/g, ''));
    const me = /^Bạn là «([^»]+)»/.exec(user)![1];
    // answers nobody can read: the model is there (calls that fail in a row switch it off), the speaker has no ballot
    if (me === spoke && user.includes('đang bỏ phiếu')) return new Response(JSON.stringify({ choices: [{ message: { content: 'ờ' } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    spoke ||= me;
    return answer({ nghi: 'x', say: me === spoke ? 't vote Cu Tèo' : '', vote: 'giữ', book: 'x' });
  }, 2000, 1);
  const votes = st.publicLog.rounds[0].votes.filter((v: any) => v.voterId !== 'me' && !v.auto);
  assert.deepEqual(votes.map((v: any) => v.targetId), ['me']);
  const notes = Object.values(st.botMinds.minds).flatMap((m: any) => m.nights ?? []).filter((l: string) => l.includes('bỏ thay'));
  assert.ok(notes.includes('Ngày 1: bạn chưa kịp bỏ phiếu, hệ thống bỏ thay: bạn vote Cu Tèo.'), notes.join(' | '));
});

test('a ballot answer that comes too late leaves no notebook and no thought behind, in either mode', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    const t = lone(() => ({ ms: 5000, vote: 'Đức Huy' }));
    const kept: string[] = [];
    (t.room as any).keep = () => void kept.push('kept');
    const done = runDayTurn(t.room, { botId: 'p1', why: 'vote', at: Date.now() });
    await t.run(1000);
    t.s.phase = 'dusk';
    await t.run(6000);
    assert.equal(await done, undefined);
    assert.deepEqual(kept, []);
  } finally {
    mock.timers.reset();
  }
});

const botLines = (st: any, since = 0) => st.chat.filter((c: any) => c.senderId !== 'me' && !c.isSystem && !c.isWolf && !c.isGhost && c.timestamp >= since);

test('Online: the model gone from the start, day 1 is played as with AI off', async () => {
  const st = await onlineMatch(() => new Response('down', { status: 500 }), 2000, 1);
  assert.ok(botLines(st).length > 0, 'no bot said anything');
  assert.ok(botBallots(st)[0] >= 5, `ballots ${botBallots(st)}`);
  assert.deepEqual(Object.values(st.botMinds.minds).flatMap((m: any) => m.nights ?? []).filter((l: string) => l.includes('bỏ thay')), []);
});

test('Online: the model gone in the middle of day 2, the table talks and votes on', async () => {
  let downAt = 0;
  const st = await onlineMatch((user) => {
    downAt ||= user.includes('Đang là ngày 2') ? Date.now() : 0;
    return downAt ? new Response('down', { status: 500 }) : held(user);
  }, 2000, 2);
  assert.ok(downAt, 'day 2 was never asked');
  assert.ok(botLines(st, downAt).length > 0, 'silent once the model was gone');
  assert.ok(botBallots(st)[1] >= 2, `ballots ${botBallots(st)}`);
});

test('Online: the model back, the bots think for themselves again the next day', async () => {
  let n = 0;
  const st = await onlineMatch((user) => (user.includes('Đang là ngày 2') || user.includes('Đang là ngày 3') ? answer({ nghi: 'x', say: `não đây ${++n}`, vote: 'giữ', book: 'x' }) : new Response('down', { status: 500 })), 2000, 2);
  assert.ok(botLines(st).some((c: any) => c.text.startsWith('não đây')), 'no line of a head after the model came back');
});

test('Online: out of calls for the match, the table still hangs somebody', async () => {
  const st = await onlineMatch(held, 1);
  assert.ok(st.publicLog.deaths.some((d: any) => d.how === 'lynch'), `nobody was hanged: ${botBallots(st)}`);
});

test('Solo: every call failing, the scripted table takes over', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => (String(url).includes('status') ? new Response(JSON.stringify({ solo: true })) : new Response('', { status: 502 }))) as typeof fetch;
  await refreshSoloAi(true);
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const players = ['Cu Tèo', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm'].map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    const started = Date.now();
    const table = createSoloTable({
      matchId: () => 1, round: () => 1, lang: () => 'vi', phase: () => 'day_discussion' as never, players: () => players, messages: () => messages,
      votes: () => [], brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 120_000, minds: () => minds,
      post: (msg) => void messages.push(msg), vote: () => true,
      ask: (view: BotAiView) => askSoloAi(view),
      replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (let t = 0; t < 400; t++) {
      if (t === 120) messages.push({ id: 'h', senderId: 'p0', senderName: 'Cu Tèo', text: 'Lan Anh nghĩ sao', timestamp: Date.now(), isSystem: false, isGhost: false });
      table.tick();
      await flush();
      mock.timers.tick(250);
      await flush();
    }
    assert.ok(messages.some((m) => m.senderId !== 'p0'), 'silent with the model gone');
    assert.equal(table.pending(), false, 'something is left waiting');
  } finally {
    globalThis.fetch = realFetch;
    mock.timers.reset();
  }
});

// Everybody who can vote has voted: the vote may close early, but not over a line a head has already written.
test('Online: a vote closed early waits for the lines the heads have written', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const realFetch = globalThis.fetch;
  // which bot is asked when is drawn: pin the draw, so that ballots are still out when the vote is settled
  let seed = 7;
  mock.method(Math, 'random', () => (seed = (seed * 48271) % 2147483647) / 2147483647);
  try {
    const written: string[] = [];
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      const user = JSON.parse(String(init?.body)).messages.at(-1).content as string;
      const ballot = user.includes('cả làng đang bỏ phiếu') && user.includes('"say"');
      const say = ballot ? `tui chốt theo cách của tui số ${written.length + 1}` : '';
      if (say) written.push(say);
      const out = { nghi: 'x', say, vote: 'trắng', book: 'x' };
      await new Promise((r) => setTimeout(r, 9000));
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const store = new MemoryStateStore();
    await store.setJSON('admin/ai', { ...DEFAULT_AI_SETTINGS, enabled: true, provider: 'openai', baseUrl: 'http://ai.gia/v1', model: 'gia', dailyLimit: 100000, netDailyLimit: 100000, perMatchLimit: 2000 });
    const core = createRealtimeCore({ store, disableRateLimits: true, noSnapshotTimer: true });
    await core.ready;
    const rm = core.roomManager as any;
    const code = 'SKP';
    const h = core.onConnection({ readyState: WS_OPEN, close() {}, send() {} } as any, '10.0.0.2');
    const send = async (o: object) => {
      await h.onMessage(JSON.stringify({ code, ...o }));
      await flush();
    };
    await send({ type: 'room:join', user: { id: 'me', name: 'Cu Tèo' }, villageSize: 8 });
    await send({ type: 'room:fill_bots' });
    const bots: any[] = rm.getRoom(code).participants.filter((p: any) => p.id !== 'me');
    const res = rm.startMatch(code, 'me', { now: Date.now(), customRoles: Object.fromEntries([['me', 'villager'], ...bots.map((b, i) => [b.id, i ? 'villager' : 'werewolf'])]), timerConfig: { nightActionSec: 10, dayDiscussSec: 5, dayVoteSec: 90 } });
    assert.ok(res.ok, res.error);
    const m = () => rm.getMatchState(code);
    const step = async () => {
      mock.timers.tick(250);
      await flush();
      await core.tick(Date.now());
      await flush();
    };
    for (let t = 0; t < 2000 && m().phase !== 'day_voting'; t++) {
      await step();
      m().players.find((p: any) => p.id === 'me').isAlive = true;
      if (m().gate && t % 4 === 0) await send({ type: 'room:gate_ready', gate: m().gate.kind, round: m().round });
    }
    for (let t = 0; t < 80 && m().gate; t++) {
      if (t % 4 === 0) await send({ type: 'room:gate_ready', gate: m().gate.kind, round: m().round });
      await step();
    }
    await send({ type: 'room:vote', targetId: '__CAMPFIRE_ABSTAIN__' });
    const opened = Date.now();
    // closed: the verdict is held for the person to read before the night
    const closed = () => m().phase !== 'day_voting' || Boolean(m().gate);
    for (let t = 0; t < 400 && !closed(); t++) await step();
    const closedAt = Date.now();
    for (let t = 0; t < 60; t++) await step();
    assert.ok(closedAt - opened < 85_000, 'it did not close early');
    const up = rm.getRoom(code).chatMessages.map((c: any) => c.text);
    assert.ok(written.length >= 1, `${written.length} lines written`);
    assert.deepEqual(written.filter((w) => !up.includes(w)), []);
  } finally {
    globalThis.fetch = realFetch;
    mock.reset();
    mock.timers.reset();
  }
});
