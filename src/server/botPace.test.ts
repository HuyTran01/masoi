// A head that reasons takes 9 s and up: the table, the ballot and the after-match talk are built round that.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildSoloView, refreshSoloAi } from '../game/soloAi.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { buildBaseView, buildBotAiPrompt, parseBotAiDecision, planBotVoteSlots, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { personLines } from '../game/botPersona.ts';
import { dueTurns, readMs, runDayTurn } from '../game/botDay.ts';
import type { BotRoom, LiveTable } from '../game/botRun.ts';
import { addThought, emptyMinds, nightThought, thoughtsForResult } from '../game/botMind.ts';
import { cleanThoughts } from '../game/botStory.ts';
import type { Player } from '../types/game.ts';

const NAMES = ['Cu Tèo', 'Tuấn Kiệt', 'Lan Anh', 'Đức Huy', 'Minh Khôi', 'Bảo Trâm', 'Gia Bảo', 'Thảo Vy', 'Đức Anh', 'Thảo My', 'Quốc Trung', 'Hải Đăng', 'Ngọc Ánh', 'Thanh Trúc', 'Khánh Duy', 'Bích Ngọc', 'Hữu Phước', 'Kim Ngân', 'Nhật Minh', 'Trúc Lam'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const seats = (n: number) => NAMES.slice(0, n).map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 }));

test('after the match a bot is the same person, called by the short name the cards are listed with', () => {
  const players = NAMES.slice(0, 6).map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const view = buildSoloView('chat', { lang: 'vi', round: 2, bot: players[1], players, messages: [] });
  view.after = { hook: { t: 'found_out', who: 'p1' }, winner: 'villagers', roles: Object.fromEntries(players.map((p) => [p.id, p.roleId])) };
  const prompt = buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!).user;
  const life = personLines('Tuấn Kiệt', 'vi', NAMES.slice(0, 6)).replace('Bạn là «Tuấn Kiệt»', 'Bạn là «Kiệt»');
  assert.ok(prompt.replace(/[«»]/g, '').includes(life.replace(/[«»]/g, '')), prompt.slice(0, 300));
});

test('Solo: the after-match view knows who died in the night', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  try {
    const players = NAMES.slice(0, 5).map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 ? 'werewolf' : 'villager', isAlive: i !== 2, isBot: i > 0 })) as unknown as Player[];
    const seen: BotAiView[] = [];
    const table = createSoloTable({
      matchId: () => 1, round: () => 2, lang: () => 'vi', phase: () => 'game_over' as never, players: () => players, messages: () => [],
      votes: () => [], brain: () => ({ dawnDeathHistory: [{ round: 1, victimIds: ['p2'] }], voteHistory: [], seerChecksByBot: {} }) as never, mayorId: () => null, mem: () => undefined,
      dayStartedAt: () => 0, endsAt: () => 0, minds: () => emptyMinds(), post: () => {}, vote: () => true,
      ask: async (v: BotAiView) => (seen.push(v), null), replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    table.after('werewolves', null);
    for (let i = 0; i < 40 && !seen.length; i++) (await flush(), mock.timers.tick(500), await flush());
    assert.deepEqual(seen[0]?.facts?.deaths?.map((d) => [d.id, d.round, d.how]), [['p2', 1, 'night']]);
  } finally {
    mock.timers.reset();
  }
});

test('a person asking a bot by name does not wait for what it is thinking over by itself', () => {
  const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
  const s = { day: 1, phase: 'day_discussion', endsAt: 60_000, dayStartedAt: 0, minds: emptyMinds(), seats: seats(3), votes: [], chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
  dueTurns(s, 1000, () => 0);
  s.minds.talk!.busy['p1:old'] = { bot: 'p1', at: 1000, asking: true, turn: { botId: 'p1', why: 'free', at: 1000 } };
  chat.push({ id: 'q', senderId: 'p0', text: 'Kiệt nghĩ sao', at: 2000 });
  dueTurns(s, 2100, () => 0); // hears the line
  const now = dueTurns(s, 2600, () => 0).filter((t) => t.botId === 'p1');
  assert.equal(now.length, 1);
  assert.equal(s.minds.talk!.busy['p1:old'].taken, true, 'the older thought is dropped: one answer only');
});

test('a person calls a bot whose own line still waits for the floor: the answer goes out alone, the ballot stays', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    const minds = emptyMinds();
    const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    const s = {
      day: 1, phase: 'day_voting', endsAt: Date.now() + 60_000, dayStartedAt: 0, minds, seats: seats(4), chat, table: { claims: [], acts: [] },
      get votes() { return votes; },
      view: () => ({ players: [], self: { id: 'p1' }, chat: [] }),
      post: (by: string, line: { vi: string }, id: string) => void chat.push({ id, senderId: by, text: line.vi, at: Date.now() }),
      vote: (voterId: string, targetId: string) => ((votes = [{ voterId, targetId }]), true),
    } as unknown as LiveTable;
    const heads = [{ kind: 'chat', vi: 'kêu gà mà không chỉ ai, tui vote Tèo nha', en: 'x', vote: 'p0' }, { kind: 'chat', vi: 'tại ông chưa nói ai gà', en: 'y' }];
    const room = {
      live: (fn: (s: LiveTable) => unknown) => fn(s), ask: async () => heads.shift() ?? { kind: 'chat', quiet: true },
      typing: () => {}, keep: () => {}, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now(), rng: () => 0, hold: () => {},
    } as unknown as BotRoom;
    const pass = async (ms: number) => { for (let i = 0; i < ms / 500; i++) (mock.timers.tick(500), await flush()); };
    // somebody's long line has just landed: the next one has nine seconds to wait
    const own = { botId: 'p1', why: 'free' as const, at: Date.now(), key: 'p1:t' };
    minds.talk = { day: 1, seen: [], queue: [], busy: { 'p1:t': { bot: 'p1', at: Date.now(), asking: true, turn: own } }, had: {}, talked: { p1: true }, spoke: Date.now(), said: 'x '.repeat(60), free: 9, last: [] } as never;
    const first = runDayTurn(room, own);
    await pass(2000);
    chat.push({ id: 'q', senderId: 'p0', text: 'Kiệt sao vote t', at: Date.now() });
    const answers: Array<Promise<unknown>> = [];
    for (let i = 0; i < 40; i++) {
      for (const turn of dueTurns(s, Date.now(), () => 0)) if (turn.botId === 'p1') answers.push(runDayTurn(room, turn));
      await pass(500);
    }
    await Promise.all([first, ...answers]);
    assert.deepEqual(chat.filter((c) => c.senderId === 'p1').map((c) => c.text), ['tại ông chưa nói ai gà']);
    assert.deepEqual(votes, [{ voterId: 'p1', targetId: 'p0' }]);
  } finally {
    mock.timers.reset();
  }
});

/** Seats, a chat and a clock: runs the day's turns with the given heads, each `think` ms slow. */
type Floor = { say: (text: string) => void; pass: (ms: number) => Promise<void>; chat: Array<{ id?: string; senderId: string; text: string; at: number }>; run: (botId: string, why?: 'free' | 'vote') => void; talk: () => NonNullable<ReturnType<typeof emptyMinds>['talk']>; asked: Array<{ self: string; say?: boolean; full?: boolean }>; phase: (to: string, left?: number) => void; accuse: (botId: string, how: 'claim' | 'votes') => void };
async function floorOf(heads: Record<string, Array<{ vi?: string; think: number }>>, script: (t: Floor) => Promise<void>) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    // (the two turns a day opens with are left out: these scripts start their own)
    const minds = { ...emptyMinds(), talk: { day: 1, seen: [], queue: [], busy: {}, had: {}, spoke: 0, free: 2, last: [] } } as ReturnType<typeof emptyMinds>;
    const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
    const asked: Floor['asked'] = [];
    const s = {
      day: 1, phase: 'day_discussion', endsAt: Date.now() + 120_000, dayStartedAt: 0, minds, seats: seats(5), chat, table: { claims: [], acts: [] }, votes: [],
      view: (_: string, id: string) => ({ players: [], self: { id }, chat: [] }),
      post: (by: string, line: { vi: string }, id: string) => void chat.push({ id, senderId: by, text: line.vi, at: Date.now() }),
      vote: () => true,
    } as unknown as LiveTable;
    const room = {
      live: (fn: (s: LiveTable) => unknown) => fn(s),
      ask: async (view: { self: { id: string }; turn?: { say?: boolean; full?: boolean } }) => {
        asked.push({ self: view.self.id, say: view.turn?.say, full: (view.turn as { full?: boolean } | undefined)?.full });
        const head = heads[view.self.id]?.shift();
        if (!head) return { kind: 'chat', quiet: true };
        await new Promise((r) => setTimeout(r, head.think));
        return { kind: 'chat', vi: head.vi, en: head.vi };
      },
      typing: () => {}, keep: () => {}, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms))), now: () => Date.now(), rng: () => 0, hold: () => {},
    } as unknown as BotRoom;
    const pass = async (ms: number) => {
      for (let i = 0; i < ms / 250; i++) {
        for (const turn of dueTurns(s, Date.now(), () => 0)) void runDayTurn(room, turn);
        mock.timers.tick(250);
        await flush();
      }
    };
    await script({ say: (text) => void chat.push({ id: `q${chat.length}`, senderId: 'p0', text, at: Date.now() }), pass, chat, phase: (to, left) => void Object.assign(s, { phase: to, ...(left ? { endsAt: Date.now() + left } : {}) }), accuse: (botId, how) => void (how === 'claim' ? s.table.claims.push({ by: 'p0', day: 1, wolves: [botId], goods: [], role: 'seer' } as never) : s.votes.push({ voterId: 'p0', targetId: botId }, { voterId: 'p3', targetId: botId })), run: (botId, why = 'free') => {
      // a voting slot comes bare from the engine; a thought of its own is on the list while it runs, as dueTurns files it
      const turn = { botId, why, at: Date.now(), ...(why === 'free' ? { key: `${botId}:${why}` } : {}) };
      if (turn.key) minds.talk!.busy[turn.key] = { bot: botId, at: turn.at, asking: true, turn };
      void runDayTurn(room, turn);
    }, talk: () => minds.talk!, asked });
    return chat.filter((c) => c.senderId !== 'p0');
  } finally {
    mock.timers.reset();
  }
}

test('two bots answer a person: the second answer waits until the first has been read', async () => {
  const names = seats(5).map((p) => p.name);
  const lines = await floorOf({ p1: [{ vi: 'tui nghi Ngân á, nó hối mọi người chốt từ đầu ngày tới giờ', think: 3000 }], p2: [{ vi: 'tui chưa nghi ai hết', think: 3250 }] }, async (t) => {
    t.say(`${names[1]} với ${names[2]} nghi ai`);
    await t.pass(25_000);
  });
  const mine = lines.filter((c) => c.text.startsWith('tui '));
  assert.equal(mine.length, 2, JSON.stringify(lines));
  // (this clock steps by 250 ms)
  assert.ok(mine[1].at - mine[0].at + 250 >= readMs(mine[0].text), `${mine[1].at - mine[0].at} ms apart`);
});

test('an answer that goes in front of a waiting line is read before that line lands', async () => {
  const names = seats(5).map((p) => p.name);
  // p1 speaks of its own accord and waits for the floor; p2 is called meanwhile and answers first
  const lines = await floorOf({ p1: [{ vi: 'mở hàng một câu cho có không khí nè mấy bà', think: 500 }, { vi: 'câu thứ hai của tui còn chờ', think: 500 }], p3: [{ vi: 'chen vô đợi sàn đó nha cả nhà', think: 500 }], p4: [{ vi: 'tui cũng đợi sàn nè', think: 500 }], p2: [{ vi: 'tui đáp nè, tui nghi người hối chốt phiếu sớm nhất', think: 2000 }] }, async (t) => {
    await t.pass(12_500);
    t.say(`${names[2]} nghi ai`);
    await t.pass(30_000);
  });
  const at = lines.findIndex((c) => c.text.startsWith('tui đáp nè'));
  assert.ok(at >= 0, JSON.stringify(lines));
  const next = lines[at + 1];
  assert.ok(next, JSON.stringify(lines));
  assert.ok(next.at - lines[at].at + 250 >= readMs(lines[at].text), `${next.at - lines[at].at} ms after the answer`);
});

test('a ballot does not wait out a slow thought, and nothing of that thought is said or counted afterwards', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  try {
    const minds = emptyMinds();
    const ends = Date.now() + 25_000;
    let votes: Array<{ voterId: string; targetId: string }> = [];
    const answers = [
      { ms: 18_000, vote: 'p3' },
      { ms: 9_000, vote: 'p2' },
    ];
    let asked = 0;
    const said: string[] = [];
    const kept: unknown[] = [];
    const live = () => ({ day: 1, phase: Date.now() < ends ? 'day_voting' : 'dusk', endsAt: ends, dayStartedAt: 0, minds, seats: seats(4), votes, chat: [], table: { claims: [], acts: [] }, view: () => ({ players: [], self: { id: 'p1' }, chat: [] }), post: (_: string, line: { vi: string }) => void said.push(line.vi), vote: (voterId: string, targetId: string) => ((votes = [{ voterId, targetId }]), true) }) as unknown as LiveTable;
    const room = {
      live: (fn: (s: LiveTable) => unknown) => fn(live()),
      ask: async (v: BotAiView) => {
        turns.push(v.turn);
        const a = answers[asked++];
        await new Promise((r) => setTimeout(r, a.ms));
        // the slow one would name somebody else after the ballot
        return a.vote === 'p3' ? { kind: 'chat', vi: 'thôi tui vote Đức Huy', en: 'no, Huy', vote: a.vote, book: 'Huy', think: 'Huy' } : { kind: 'chat', quiet: true, vote: a.vote };
      },
      typing: () => {}, keep: (fn: unknown) => void kept.push(fn), sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), now: () => Date.now(), rng: () => 0, hold: () => {},
    } as unknown as BotRoom;
    // a turn of its own is running when the slot comes
    const turn = { botId: 'p1', why: 'free' as const, at: Date.now(), key: 'p1:t' };
    minds.talk = { day: 1, seen: [], queue: [], busy: { 'p1:t': { bot: 'p1', at: Date.now(), asking: true, turn } }, had: {}, talked: { p1: true }, spoke: 0, free: 0, last: [] };
    const turns: Array<{ why?: string; say?: boolean } | undefined> = [];
    const talking = runDayTurn(room, turn);
    let slot: string | undefined;
    const voting = runDayTurn(room, { botId: 'p1', why: 'vote', at: Date.now() }).then((to) => {
      slot = to;
      if (to && Date.now() < ends) votes = [{ voterId: 'p1', targetId: to }];
    });
    for (let i = 0; i < 60; i++) (mock.timers.tick(500), await flush());
    await Promise.all([talking, voting]);
    assert.equal(slot, 'p2');
    assert.deepEqual(votes, [{ voterId: 'p1', targetId: 'p2' }]);
    assert.deepEqual([said, kept.length], [[], 0]);
    // the dropped thought never was: a bot not heard today may still send its line with this ballot
    assert.equal(turns[1]?.say, true);
  } finally {
    mock.timers.reset();
  }
});

test('heads are asked for their ballots while the answer can still arrive', () => {
  for (const sec of [25, 45, 120]) for (const n of [6, 19]) for (const s of planBotVoteSlots(n, sec, true, Math.random, true)) assert.ok(s.askAt <= Math.max(2100, sec * 1000 - 20_000), `${s.askAt} ms of ${sec} s`);
});

const lined = (endsAt: number, chat: Array<{ id: string; senderId: string; text: string; at: number }>, votes: Array<{ voterId: string; targetId: string }> = []) =>
  ({ day: 1, phase: 'day_discussion', endsAt, dayStartedAt: 0, minds: emptyMinds(), seats: seats(8), votes, chat, table: { claims: [], acts: [] } }) as unknown as LiveTable;

test('the next bot line lands once the one before it has had time to be read, and never over twelve a minute', () => {
  assert.equal(readMs('ừ'), 4000);
  assert.equal(readMs('một hai ba bốn năm sáu bảy tám chín mười'), 6000);
  assert.equal(readMs('x '.repeat(60)), 9000);
});

test('a bot line calls one bot, the first it names; a person is answered by the ones they name', () => {
  const chat: LiveTable['chat'] = [];
  const s = lined(600_000, chat);
  dueTurns(s, 1000, () => 0);
  s.minds.talk!.floor = 20_000; // no turn of the floor's own in the way
  chat.push({ id: 'b', senderId: 'p2', text: 'Huy với Kiệt sao im vậy', at: 20_000 });
  dueTurns(s, 20_000, () => 0);
  assert.deepEqual(s.minds.talk!.queue.filter((q) => q.why === 'line').map((q) => q.botId), ['p3']);
  s.minds.talk!.queue = [];
  chat.push({ id: 'h', senderId: 'p0', text: 'Kiệt nghĩ sao', at: 30_000 });
  dueTurns(s, 30_000, () => 0);
  assert.deepEqual(s.minds.talk!.queue.filter((q) => q.person).map((q) => q.botId), ['p1']);
});

test('a thought of its own is not begun before there will be room to say it, and two think at once at most', () => {
  const s = lined(600_000, []);
  dueTurns(s, 1000, () => 0);
  s.minds.talk!.busy = {}; // the two turns the day opened with are over
  s.minds.talk!.floor = 1000;
  s.minds.talk!.spoke = 40_000;
  assert.deepEqual(dueTurns(s, 20_000, () => 0), []);
  s.minds.talk!.spoke = 20_000;
  let asked = 0;
  for (let now = 30_000; now <= 90_000; now += 500) asked += dueTurns(s, now, () => 0).length;
  assert.equal(asked, 2);
});

test('the chat of the days before goes with every head, each line under its day, and no private channel', async () => {
  const msg = (id: string, senderId: string, text: string, timestamp: number, extra: object = {}) => ({ id, senderId, senderName: senderId === 'gm' ? 'Quản Trò' : NAMES[Number(senderId.slice(1))], text, timestamp, ...extra });
  const messages = [
    msg('lobby', 'p0', 'vào lẹ đi', 1),
    msg('sys_dawn_1_1', 'gm', 'Đêm 1 ...', 10, { isSystem: true }),
    msg('a', 'p0', 'hôm qua tui nói Huy đáng ngờ', 11),
    msg('w', 'p1', 'cắn Huy', 12, { isWolf: true }),
    msg('g', 'p2', 'chết oan', 13, { isGhost: true }),
    msg('sys_dawn_1_2', 'gm', 'Đêm 2 ...', 20, { isSystem: true }),
    msg('b', 'p3', 'nay tính sao', 21),
  ];
  const players = NAMES.slice(0, 5).map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const view = buildSoloView('chat', { lang: 'vi', round: 2, bot: players[4], players, messages: messages as never, since: 20 });
  assert.deepEqual(view.past, [{ day: 1, from: 'Cu Tèo', text: 'hôm qua tui nói Huy đáng ngờ', by: 'p0' }]);
  view.turn = { why: 'free' };
  const prompt = buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!).user;
  assert.match(prompt, /Chat cả làng các ngày trước[^\n]*\nNgày 1 · [^\n]*hôm qua tui nói Huy đáng ngờ/);
  assert.ok(prompt.indexOf('Ngày 1 ·') < prompt.indexOf('nay tính sao'));
  assert.doesNotMatch(prompt, /cắn Huy|chết oan|vào lẹ/);
});

const CLAIM = 'tui là tiên tri, soi Huy là sói';

test('a claim is not lost to a busy floor, where an ordinary line is', async () => {
  let from = 0;
  const lines = await floorOf({ p1: [{ vi: CLAIM, think: 1000 }], p2: [{ vi: 'tui chưa nghi ai hết', think: 1000 }] }, async (t) => {
    await t.pass(250);
    t.run('p1');
    t.run('p2');
    // while they think, the minute's twelve lines fill up
    from = Date.now();
    Object.assign(t.talk(), { landed: Array(12).fill(from), spoke: from + 1000, said: 'x' });
    await t.pass(20_000);
  });
  assert.deepEqual(lines.map((c) => c.text), [CLAIM]);
  assert.ok(lines[0].at - from >= 1000 + readMs('x') - 250 && lines[0].at - from <= 1000 + readMs('x') + 1000, `${lines[0].at - from} ms`);
});

test('a person calls a bot whose claim still waits: the answer first, then the claim', async () => {
  const lines = await floorOf({ p1: [{ vi: CLAIM, think: 500 }, { vi: 'đây đây, hỏi gì', think: 8000 }] }, async (t) => {
    await t.pass(250);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(60) });
    t.run('p1');
    await t.pass(2000);
    t.say('Kiệt ơi');
    await t.pass(30_000);
  });
  const mine = lines.filter((c) => c.senderId === 'p1');
  assert.deepEqual(mine.map((c) => c.text), ['đây đây, hỏi gì', CLAIM]);
  assert.ok(mine[1].at - mine[0].at + 250 >= readMs(mine[0].text), `${mine[1].at - mine[0].at} ms apart`);
});

test('a line dropped for a busy floor was never said: the ballot turn may still speak, unlike after chosen silence', async () => {
  let asked: Array<{ self: string; say?: boolean }> = [];
  await floorOf({ p1: [{ vi: 'tui chưa nghi ai hết', think: 500 }], p2: [{ think: 500 }] }, async (t) => {
    await t.pass(250);
    t.run('p1');
    t.run('p2');
    Object.assign(t.talk(), { spoke: Date.now() + 60_000 });
    await t.pass(2000);
    t.run('p1', 'vote');
    t.run('p2', 'vote');
    await t.pass(2000);
    asked = t.asked;
  });
  assert.deepEqual(asked.map((a) => [a.self, a.say]), [['p1', undefined], ['p2', undefined], ['p1', true], ['p2', undefined]]);
});

test('A waits for the floor, an answer goes in front, B is queued behind A: all three have time to be read', async () => {
  const [A, B, R] = ['câu của Kiệt đang chờ sàn nè mấy bà ơi', 'câu của Huy xếp ngay sau câu đó nha', 'tui đáp nè, tui nghi người hối chốt phiếu sớm nhất'];
  const lines = await floorOf({ p1: [{ vi: A, think: 500 }], p3: [{ vi: B, think: 500 }], p2: [{ vi: R, think: 2000 }] }, async (t) => {
    await t.pass(250);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(10) });
    t.run('p1');
    t.run('p3');
    await t.pass(2000);
    t.say('Lan Anh nghi ai');
    await t.pass(40_000);
  });
  assert.deepEqual(lines.map((c) => c.text), [R, A, B]);
  for (const i of [1, 2]) assert.ok(lines[i].at - lines[i - 1].at + 250 >= readMs(lines[i - 1].text), `${lines[i].at - lines[i - 1].at} ms before line ${i + 1}`);
});

test('a person typing every three seconds does not hold a waiting line until it is dropped', async () => {
  const lines = await floorOf({ p1: [{ vi: 'câu đang chờ của tui', think: 500 }] }, async (t) => {
    await t.pass(250);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(20) });
    t.run('p1');
    for (let i = 0; i < 12; i++) {
      await t.pass(3000);
      t.say('Huy ơi');
    }
  });
  assert.deepEqual(lines.filter((c) => c.senderId === 'p1').map((c) => c.text), ['câu đang chờ của tui']);
});

test('the result screen keeps a thought as long as it is stored', () => {
  const long = 'n'.repeat(240);
  const [t] = cleanThoughts([{ playerId: 'p1', day: 1, when: 'dawn', think: long, said: long, at: 1 }], [{ id: 'p1' }] as never);
  assert.deepEqual([t.think.length, t.said!.length], [240, 240]);
});

test('a thought of 230 letters gets from the raw answer of a head to the result screen with its last word', () => {
  const players = NAMES.slice(0, 5).map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 ? 'seer' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
  const nghi = `${'còn đang nghĩ '.repeat(20).slice(0, 222)} hết ý.`.replace(/\s+/g, ' ');
  const views: BotAiView[] = [
    { ...buildBaseView('chat', 'vi', 2, players[1], players, []), turn: { why: 'free' } },
    { ...buildBaseView('chat', 'vi', 2, players[1], players, []), turn: { why: 'vote' }, facts: { phase: 'day_voting' } as never },
    { ...buildBaseView('night', 'vi', 2, players[1], players, []), step: 'seer' },
  ];
  for (const [i, view] of views.entries()) {
    const d = parseBotAiDecision(view, JSON.stringify({ nghi, say: 'ừ', vote: 'trắng', target: NAMES[2] }))!;
    const store = emptyMinds();
    if (d.kind === 'night') nightThought(store, 'p1', 2, d);
    else addThought(store, { playerId: 'p1', day: 2, when: 'dawn', think: (d as { think: string }).think });
    const [shown] = cleanThoughts(thoughtsForResult(store, 'game_over'), players);
    assert.ok(shown?.think.endsWith('hết ý.'), `view ${i}: ${shown?.think.length} letters`);
  }
});

test('a claim beside a ballot does not wait for the floor, or the vote closing takes it; an ordinary line stays silent', async () => {
  const lines = await floorOf({ p1: [{ vi: CLAIM, think: 500 }], p2: [{ vi: 'tui chưa nghi ai hết', think: 500 }] }, async (t) => {
    await t.pass(250);
    t.phase('day_voting');
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(20) });
    t.run('p1', 'vote');
    t.run('p2', 'vote');
    await t.pass(5750);
    t.phase('dusk');
    await t.pass(10_000);
  });
  assert.deepEqual(lines.map((c) => c.text), [CLAIM]);
});

// The real match of the live site: accused on day one, its answer was still being thought when the vote's last turn
// asked it again, and that turn was told "only a ballot" because it had spoken that morning.
test('a ballot that overtakes a thought may say the line itself, though the bot spoke that day: one call for both', async () => {
  const REPLY = 'ơ vừa ra đã chỉ t là sói luôn hả, nghe vội quá đấy kkk';
  const NOBODY = 'khoan, chưa ai nhận lại nha, tui chưa tin vội';
  let asked: Array<{ self: string; say?: boolean }> = [];
  let from = 0;
  const lines = await floorOf(
    { p1: [{ vi: 'câu bỏ dở', think: 6000 }, { vi: REPLY, think: 2000 }], p2: [{ vi: 'câu bỏ dở nữa', think: 6000 }, { vi: NOBODY, think: 1000 }] },
    async (t) => {
      from = Date.now();
      t.chat.push({ id: 'o1', senderId: 'p1', text: 'ủa gì vậy', at: from }, { id: 'o2', senderId: 'p2', text: 'từ từ coi', at: from });
      t.phase('day_voting', 19_000);
      t.accuse('p1', 'claim');
      t.accuse('p1', 'votes');
      Object.assign(t.talk(), { talked: { p1: true, p2: true }, last: ['p1', 'p2', 'p3', 'p4'], spoke: Date.now(), said: 'x '.repeat(60) });
      // the Seer names it after its own line (heard already: no turn of the chat's in this script)
      t.chat.push({ id: 'o3', senderId: 'p3', text: 'Kiệt là sói đó', at: Date.now() + 1 });
      t.talk().seen.push('o3');
      await t.pass(250);
      t.run('p1');
      t.run('p2');
      await t.pass(500);
      t.run('p1', 'vote');
      t.run('p2', 'vote');
      await t.pass(16_000);
      asked = t.asked;
    },
  );
  assert.deepEqual(lines.slice(3).map((c) => c.text).sort(), [NOBODY, REPLY].sort());
  // the thought, then the ballot that may say it (no third call for the words)
  assert.deepEqual(asked.slice(0, 4).map((a) => [a.self, a.say]), [['p1', undefined], ['p2', undefined], ['p1', true], ['p2', true]]);
  // the accused one does not wait for the floor; the other takes its place in it
  const at = (text: string) => lines.find((c) => c.text === text)!.at - from;
  assert.ok(at(REPLY) < 7000 && at(NOBODY) >= 9000, `${at(REPLY)} ms, ${at(NOBODY)} ms`);
});

test('a bot two people vote or a claim calls a Wolf gets its answer past a full floor, once for each accusation', async () => {
  const lines = await floorOf(
    { p1: [{ vi: 'tui không phải sói nha', think: 500 }, { vi: 'nói thêm nè', think: 500 }], p2: [{ vi: 'tui chưa nghi ai hết', think: 500 }], p4: [{ vi: 'ủa sao vote tui', think: 500 }] },
    async (t) => {
      t.accuse('p1', 'claim');
      t.accuse('p4', 'votes');
      await t.pass(250);
      Object.assign(t.talk(), { landed: Array(12).fill(Date.now()), spoke: Date.now(), said: 'x' });
      for (const id of ['p1', 'p2', 'p4']) t.run(id);
      await t.pass(20_000);
      t.run('p1');
      await t.pass(5000);
    },
  );
  assert.deepEqual(lines.map((c) => c.text).sort(), ['tui không phải sói nha', 'ủa sao vote tui'].sort());
});

test('the first two turns of a day are asked as it breaks, not after a wait; none in the middle of a vote', () => {
  const s = lined(600_000, []);
  const due = dueTurns(s, 1000, () => 0);
  assert.deepEqual([due.map((t) => t.why), new Set(due.map((t) => t.botId)).size], [['free', 'free'], 2]);
  assert.deepEqual(dueTurns(s, 1500, () => 0), []);
  const voting = { ...lined(600_000, []), phase: 'day_voting' } as LiveTable;
  assert.deepEqual(dueTurns(voting, 1000, () => 0), []);
});

test('in the vote no thought of its own is begun for a bot yet to vote, nor one the closing would take', () => {
  const asks = (endsAt: number, votes: Array<{ voterId: string; targetId: string }>) => {
    const s = { ...lined(endsAt, [], votes), phase: 'day_voting' } as LiveTable;
    s.minds.talk = { day: 1, seen: [], queue: [{ botId: 'p1', why: 'line', at: 1000 }], busy: {}, had: {}, spoke: 0, free: 2, last: [] } as never;
    return dueTurns(s, 1000, () => 0).filter((t) => t.why === 'line').length;
  };
  assert.deepEqual([asks(60_000, []), asks(60_000, [{ voterId: 'p1', targetId: 'p2' }]), asks(3000, [{ voterId: 'p1', targetId: 'p2' }])], [0, 1, 0]);
});

test('a ballot asked while the floor is booked is told the truth; the accused one is not, its answer goes up anyway', async () => {
  let asked: Array<{ self: string; full?: boolean }> = [];
  await floorOf({ p1: [{ think: 500 }], p2: [{ think: 500 }], p4: [{ think: 500 }] }, async (t) => {
    await t.pass(250);
    t.phase('day_voting', 60_000);
    t.accuse('p4', 'votes');
    Object.assign(t.talk(), { spoke: Date.now() - 60_000 });
    t.run('p1', 'vote');
    await t.pass(250);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(20) });
    t.run('p2', 'vote');
    t.run('p4', 'vote');
    await t.pass(5000);
    asked = t.asked;
  });
  assert.deepEqual(asked.slice(0, 3).map((a) => [a.self, Boolean(a.full)]), [['p1', false], ['p2', true], ['p4', false]]);
  const view = (full: boolean): BotAiView => {
    const players = NAMES.slice(0, 5).map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    return sanitizeBotAiView({ ...buildBaseView('chat', 'vi', 2, players[1], players, []), facts: { phase: 'day_voting' }, turn: { why: 'vote', say: true, ...(full ? { full: true } : {}) } })!;
  };
  assert.match(buildBotAiPrompt(view(true)).user, /Chat đang kín chỗ, tin thường giờ không kịp lên nữa\. Có điều cả làng cần biết ngay thì nhắn kèm phiếu, không thì để trống\./);
  assert.doesNotMatch(buildBotAiPrompt(view(true)).user, /Muốn nhắn kèm phiếu/);
  assert.match(buildBotAiPrompt(view(false)).user, /Muốn nhắn kèm phiếu thì nhắn\./);
});

test('the last call for a ballot is not lost to a thought of the bot\'s own, which the vote would hold back', () => {
  const s = { ...lined(60_000, [{ id: 'c1', senderId: 'p2', text: `${NAMES[1]} sao im vậy`, at: 500 }]), phase: 'day_voting' } as LiveTable;
  s.minds.talk = { day: 1, seen: [], queue: [{ botId: 'p1', why: 'last', at: 5000 }], busy: {}, had: {}, spoke: 0, free: 2, last: [] } as never;
  dueTurns(s, 1000, () => 0);
  assert.deepEqual((s.minds as ReturnType<typeof emptyMinds>).talk!.queue.filter((q) => q.botId === 'p1').map((q) => q.why), ['last']);
});

test('a claim on a turn of its own in the vote goes up at once too, before the closing takes it', async () => {
  const lines = await floorOf({ p1: [{ vi: CLAIM, think: 500 }] }, async (t) => {
    await t.pass(250);
    t.phase('day_voting', 60_000);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(20) });
    t.run('p1');
    await t.pass(5000);
  });
  assert.deepEqual(lines.map((c) => c.text), [CLAIM]);
});

test('skipped on: a line still waiting for the floor goes up at once, and no new thought of its own is begun', async () => {
  const lines = await floorOf({ p1: [{ vi: 'câu đang chờ sàn của tui nè', think: 500 }] }, async (t) => {
    t.phase('day_voting'); // the skip is pressed in the vote
    await t.pass(250);
    Object.assign(t.talk(), { spoke: Date.now(), said: 'x '.repeat(20) });
    t.run('p1');
    await t.pass(1000);
    t.talk().hurried = true;
    await t.pass(750);
  });
  assert.deepEqual(lines.map((c) => c.text), ['câu đang chờ sàn của tui nè']);
  const s = lined(600_000, []);
  s.minds.talk = { day: 1, seen: [], queue: [{ botId: 'p1', why: 'free', at: 0 }], busy: {}, had: {}, spoke: 0, free: 0, last: [], hurried: true } as never;
  assert.deepEqual(dueTurns(s, 1000, () => 0), []);
});

test('a vote everybody has cast begins no new thought of the bots\' own', () => {
  const s = { ...lined(60_000, [], [{ voterId: 'p1', targetId: 'p2' }]), phase: 'day_voting', closing: true } as LiveTable;
  s.minds.talk = { day: 1, seen: [], queue: [{ botId: 'p1', why: 'free', at: 0 }], busy: {}, had: {}, spoke: 0, free: 2, last: [] } as never;
  assert.deepEqual(dueTurns(s, 1000, () => 0), []);
});
