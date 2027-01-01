// Tables over twelve seats: ten bots a day are asked, chosen by public things only, and the calls last the match.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { MORNING_ASKERS, askers, ballotAsks, dayLimit, headBallot, leftOut, nightAsker, nightBot, type Room } from '../game/bigTable.ts';
import { newTable } from '../game/botTable.ts';
import { addThought, emptyMinds, type BotThought } from '../game/botMind.ts';
import { readFileSync } from 'node:fs';
import { createSoloTable, PERSON_CAP, SOLO_CAP } from '../game/soloTable.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { askSoloAi, refreshSoloAi } from '../game/soloAi.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { startPast } from './testGate.ts';
import type { BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Phase, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const names = Array.from({ length: 20 }, (_, i) => `Người${i}`);
const room = (over: Partial<Room> = {}): Room => ({
  matchKey: 'm',
  day: 2,
  seats: names.map((name, i) => ({ id: `p${i}`, name, alive: true, bot: i > 0 })),
  votes: [],
  chat: [],
  table: newTable(),
  ...over,
});

test('ten askers: whoever is voted, named or claimed, lots for the rest, the same all day', () => {
  const votes = [{ voterId: 'p1', targetId: 'p17' }, { voterId: 'p2', targetId: 'p17' }];
  const r = room({ votes, chat: [{ senderId: 'p0', text: 'Người18 nói đi' }] });
  r.table.claims = [{ by: 'p19', role: 'seer', wolves: [], goods: [], day: 1, replies: [] }];
  const ids = askers(r, 'vote');
  assert.equal(ids.length, 10);
  for (const want of ['p17', 'p18', 'p19']) assert.ok(ids.includes(want), want);
  assert.deepEqual(askers({ ...r, votes: [] }, 'vote'), ids);
  assert.equal(leftOut(r.table, 2, ids[0]), false);
  assert.equal(leftOut(r.table, 2, names.map((_, i) => `p${i}`).find((id) => !ids.includes(id) && id !== 'p0')!), true);
  // the lots move with the day; no role is an input at all
  assert.notDeepEqual(askers(room({ day: 3 }), 'vote'), askers(room({ day: 4 }), 'vote'));
});

test('a night step the pack shares asks each Wolf in turn on a big table, and the same one on a small table', () => {
  const pack = ['a', 'b', 'c'];
  assert.deepEqual([1, 2, 3, 4].map((round) => nightAsker(pack, round, 20)), ['a', 'b', 'c', 'a']);
  assert.deepEqual([1, 2, 3, 4].map((round) => nightAsker(pack, round, 12)), ['a', 'a', 'a', 'a']);
});

test('the bot asked ahead of the night is the one the step asks, with a dead Wolf or a person among the Wolves', () => {
  const table = (o: { dead?: number; person?: number }) => names.map((name, i) => ({ id: `p${i}`, name, isAlive: i !== o.dead, isBot: i !== (o.person ?? 0), roleId: i >= 1 && i <= 3 ? 'werewolf' : 'villager' })) as unknown as Player[];
  const asked = (players: Player[]) => [1, 2, 3, 4].map((round) => nightBot(players, 'werewolf', round)?.id);
  assert.deepEqual(asked(table({ dead: 2 })), ['p1', 'p3', 'p1', 'p3']);
  assert.deepEqual(asked(table({ person: 1 })), ['p2', 'p3', 'p2', 'p3']);
});

test('on a big table a Wolf gets its first two private thoughts above idle talk, later ones from what is left', async () => {
  const wanted = async (seats: number) => {
    const minds = emptyMinds();
    const players = names.slice(0, seats).map((name, i) => ({ id: `p${i}`, name, alive: true, roleId: i === 1 ? 'werewolf' : 'villager' }));
    const ranks: string[] = [];
    let said = 0;
    const live = {
      matchKey: 'm', day: 1, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds, table: newTable(),
      seats: players.map((p) => ({ ...p, bot: p.id !== 'p0' })), votes: [], chat: [] as LiveTable['chat'],
      view: (kind: 'chat' | 'think') => ({ kind, lang: 'vi', round: 1, self: { id: 'p1', name: names[1], roleId: 'werewolf' }, players, chat: [] }),
      post: (botId: string, line: { vi: string }, id: string) => void live.chat.push({ id, senderId: botId, text: line.vi, at: 1 }),
    } as unknown as LiveTable & { chat: LiveTable['chat'] };
    const room = {
      live: (fn: (s: LiveTable) => unknown) => fn(live),
      keep: (fn: (m: typeof minds) => void) => fn(minds),
      ask: async (view: BotAiView, what: string) => {
        if (!view.aside) return { kind: 'chat', vi: [`t để ý ${names[3]} từ sáng`, `${names[5]} giải thích phiếu đi`, 'làng mình đừng dồn vội'][said++] };
        ranks.push(what);
        return { kind: 'think', head: { think: `tính chuyện ${ranks.length}` } };
      },
      typing: () => {}, sleep: () => new Promise(() => {}), pace: () => 0, now: () => 100_000, rng: () => 0.5, late: () => {},
    } as unknown as BotRoom;
    for (let i = 0; i < 3; i++) {
      // each line as if the first of its day, so that nothing but the rank differs
      live.chat.length = 0;
      live.table = newTable();
      live.table.asides = i ? { p1: i } : {};
      await runTableJob(room, { at: 0, botId: 'p1', kind: 'talk', why: { t: 'chat' } });
      await new Promise((r) => setImmediate(r));
    }
    return ranks;
  };
  assert.deepEqual(await wanted(20), ['rethink', 'rethink', 'aside']);
  assert.deepEqual(await wanted(12), ['aside', 'aside', 'aside']);
});

test('a full thought list of a long match keeps every seat and every day', () => {
  // vn20d, a real ten-day match of twenty: [seat, day, when, bytes of think, said, thinkEn, saidEn, has aboutId]
  const rows = JSON.parse(readFileSync(new URL('./fixtures-vn20d-thoughts.json', import.meta.url), 'utf8')) as Array<[number, number, string, number, number, number, number, number]>;
  const text = (bytes: number) => 'ệ'.repeat(Math.floor(bytes / 3)) + 'a'.repeat(bytes % 3);
  const minds = emptyMinds();
  for (const [seat, day, w, think, said, thinkEn, saidEn, about] of rows) {
    const when = ({ n: 'night', d: 'dawn', v: 'vote', r: 'revote' } as const)[w as 'n' | 'd' | 'v' | 'r'];
    addThought(minds, { playerId: `bot_${seat}`, day, when, think: text(think), ...(said ? { said: text(said) } : {}), ...(thinkEn ? { thinkEn: text(thinkEn) } : {}), ...(saidEn ? { saidEn: text(saidEn) } : {}), ...(about ? { aboutId: 'bot_0' } : {}) });
  }
  assert.ok(new TextEncoder().encode(JSON.stringify(minds.thoughts)).length <= 36_000);
  const thought = minds.thoughts.filter((t) => t.think);
  assert.equal(new Set(thought.map((t) => t.playerId)).size, new Set(rows.filter((r) => r[3]).map((r) => r[0])).size);
  assert.deepEqual([...new Set(thought.map((t) => t.day))].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const on = (day: number) => thought.filter((t) => t.day === day).length;
  assert.ok(on(1) >= 12 && on(2) >= 14, `day 1: ${on(1)}, day 2: ${on(2)}`);
});

test('the thought list drops what tells least first', () => {
  const minds = emptyMinds();
  const add = (playerId: string, day: number, when: BotThought['when'], think: string, said?: string) => addThought(minds, { playerId, day, when, think, said });
  const long = 'x'.repeat(120);
  add('a', 1, 'revote', `moved ${long}`);
  add('a', 1, 'revote', `moved again ${long}`);
  add('b', 1, 'dawn', '', undefined); // nothing at all: not even filed
  add('b', 1, 'vote', ''); // the day's last ballot stays
  add('c', 1, 'dawn', `early ${long}`);
  add('c', 1, 'vote', `at the vote ${long}`);
  add('d', 1, 'night', `only ${long}`);
  let n = 0;
  const full = () => minds.thoughts.some((t) => t.playerId === 'c' && t.think.startsWith('early'));
  while (full() && n < 500) add(`f${n++}`, 2, 'vote', long);
  assert.ok(!minds.thoughts.some((t) => t.think.startsWith('moved x')), 'the superseded move went before');
  for (const [id, start] of [['a', 'moved again'], ['c', 'at the vote'], ['d', 'only']]) assert.ok(minds.thoughts.some((t) => t.playerId === id && t.think.startsWith(start)), `${id} ${start}`);
  assert.ok(minds.thoughts.some((t) => t.playerId === 'b'), 'the last ballot stays');
});

test('the cap is handed out by day and rank', () => {
  for (const cap of [120, 240])
    for (const seats of [16, 20]) {
      const at = (day: number, what: 'owed' | 'rethink' | 'chatter' | 'think') => dayLimit({ cap, seats, day, what, ballotsDue: 8 });
      for (let day = 1; day <= 12; day++) {
        assert.ok(at(day, 'owed') <= cap && at(day, 'owed') >= at(day, 'rethink'), `${cap}/${seats}/${day}`);
        assert.ok(at(day, 'rethink') >= at(day, 'chatter') && at(day, 'chatter') >= at(day, 'think'));
        if (day > 1) assert.ok(at(day, 'chatter') >= at(day - 1, 'chatter'));
      }
      assert.ok(ballotAsks(cap, seats, 1, 4) >= 8);
      assert.equal(ballotAsks(cap, seats, 3, cap), 0);
    }
});

test('a head ballot follows the strongest doubt it may act on', () => {
  const mind = { suspects: [{ id: 'a', level: 2, why: '' }, { id: 'b', level: 4, why: '' }], hunches: [{ id: 'c', why: '' }], trusts: [], memo: [] } as never;
  assert.equal(headBallot(mind, 'me', ['a', 'b', 'c']), 'b');
  assert.equal(headBallot(mind, 'me', ['a', 'b', 'c'], ['b']), 'a');
  assert.equal(headBallot(mind, 'me', ['c']), 'c');
  assert.equal(headBallot(undefined, 'me', ['a']), undefined);
});

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

test('twenty seats Online: ten ballots are asked, the rest vote on time and keep quiet', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    const asked: BotAiView[] = [];
    const ai = {
      invalidate() {},
      noteFallback() {},
      peek: () => true,
      warm: () => Promise.resolve(),
      chatAllowed: () => true,
      matchUse: () => ({ cap: 240, spent: 4 }),
      decide: (view: BotAiView) => (asked.push(view), Promise.resolve(null)),
    };
    const mgr = new RealtimeRoomManager();
    mgr.createOrJoinRoom('BIG', { id: 'u_c', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 20, timerConfig: { nightActionSec: 10, dayDiscussSec: 90, dayVoteSec: 45 } });
    mgr.fillBots('BIG', 'u_c');
    mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
    assert.ok(startPast(mgr, 'BIG', 'u_c', {}).ok);
    const m = () => mgr.getMatchState('BIG')!;
    Object.assign(m(), { phase: 'day_discussion', gate: undefined, dayStartedAt: Date.now(), phaseEndsAt: Date.now() });
    mgr.tickRoom('BIG', Date.now());
    assert.equal(m().phase, 'day_voting');
    const before = mgr.getRoom('BIG')!.chatMessages.length;
    for (let t = 0; t < 44_000; t += 500) {
      await flush();
      mock.timers.tick(500);
      await flush();
      mgr.tickRoom('BIG', Date.now());
    }
    const ballots = new Set(asked.filter((v) => v.kind === 'vote').map((v) => v.self.id));
    assert.ok(ballots.size <= 10 && ballots.size >= 8, `${ballots.size} asked`);
    const bots = m().players.filter((p) => p.isBot && p.isAlive);
    assert.ok(m().dayVotes.filter((v) => v.targetId).length >= bots.length - 1, 'everybody voted before the bell');
    const chosen = new Set(m().botMinds!.table!.picked!.vote!.ids);
    const said = mgr.getRoom('BIG')!.chatMessages.slice(before).filter((c) => !c.isSystem && !c.isWolf && !c.isGhost && !chosen.has(c.senderId) && c.senderId !== 'u_c' && !/^bot_(claim|reply|defend|accused|seed)/.test(c.id));
    assert.deepEqual(said.map((c) => `${c.id}: ${c.text}`), []);
  } finally {
    mock.timers.reset();
  }
});

test('twenty seats in Solo: a person who asks a lot on the first two days leaves the later days their table talk', async () => {
  const { own } = await soloTalk({ days: 5, quietFrom: 3 });
  // lines nobody was waiting for, each later day
  for (let day = 3; day <= 5; day++) assert.ok(own[day] >= 8, `day ${day}: ${own[day]} of ${own.slice(1).join(' ')}`);
});

test('twenty seats in Solo: the table and the person have a purse each, and an empty one does not empty the other', async () => {
  // the table has talked its own cap away: a person is still answered
  const talkedOut = await soloTalk({ days: 2, quietFrom: 3, at2: { spent: 2000, waited: 0 } });
  assert.ok(talkedOut.person[2] >= 4 && talkedOut.own[2] === 0, `person ${talkedOut.person[2]}, table ${talkedOut.own[2]}`);
  // the person has asked theirs away: the table goes on talking
  const askedOut = await soloTalk({ days: 2, quietFrom: 3, at2: { spent: 2000, waited: 2000 } });
  assert.ok(askedOut.person[2] === 0 && askedOut.own[2] >= 8, `person ${askedOut.person[2]}, table ${askedOut.own[2]}`);
});

test('twenty seats: from day 2 five bots think of a morning, so the day is left for talking', async () => {
  const { thoughts, morning, asides } = await soloTalk({ days: 3, quietFrom: 3 });
  assert.ok(thoughts[2] >= 5 && thoughts[3] >= 1, thoughts.slice(1).join(' '));
  // two kinds, each under its own cap: the morning's five (ten a morning read 14 and 10 here), and the own thought a
  // Wolf has beside a line of its own, three a day a head
  for (const day of [2, 3]) {
    assert.ok(morning[day] <= MORNING_ASKERS, `day ${day}: ${morning[day]} thought of the morning`);
    for (const [who, n] of Object.entries(asides[day])) assert.ok((who === 'p1' || who === 'p5') && n <= 3, `day ${day}: ${who} had ${n} asides`);
    assert.equal(thoughts[day], morning[day] + Object.values(asides[day]).reduce((a, b) => a + b, 0));
  }
  assert.ok(morning[2] >= 1);
});

test('a big table is planned over six days: what day 6 may spend no longer waits for a seventh', () => {
  assert.equal(dayLimit({ cap: SOLO_CAP, seats: 20, day: 6, what: 'owed', ballotsDue: 0 }), SOLO_CAP - 24);
  assert.equal(dayLimit({ cap: SOLO_CAP, seats: 20, day: 1, what: 'owed', ballotsDue: 0 }), SOLO_CAP - 4 * 5 - 24);
});

test('twenty seats in Solo: a network nearly at its ceiling keeps what is left for the person', async () => {
  const low = await soloTalk({ days: 2, quietFrom: 3, left: { idle: 0, all: 60 } });
  assert.ok(low.own[2] === 0 && low.person[2] >= 4, `table ${low.own[2]}, person ${low.person[2]}`);
});

async function soloTalk(o: { days: number; quietFrom: number; at2?: { spent: number; waited: number }; left?: { idle: number; all: number } }): Promise<{ own: number[]; person: number[]; thoughts: number[]; morning: number[]; asides: Record<string, number>[] }> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  if (o.left) {
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, left: o.left }))) as typeof fetch;
    await askSoloAi({} as never);
  }
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  try {
    const players = names.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 || i === 5 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase: Phase = 'day_discussion';
    let ends = 0;
    let started = 0;
    let round = 0;
    let said = 0;
    const own: number[] = [];
    const person: number[] = [];
    const thoughts: number[] = [];
    const morning: number[] = [];
    const asides: Record<string, number>[] = [];
    const table = createSoloTable({
      matchId: () => 1,
      round: () => round,
      lang: () => 'vi',
      phase: () => phase,
      players: () => players,
      messages: () => messages,
      votes: () => votes,
      brain: () => null,
      mayorId: () => null,
      mem: () => undefined,
      dayStartedAt: () => started,
      endsAt: () => ends,
      minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      ask: async (view) => {
        if (view.kind === 'think') {
          thoughts[round]++;
          if (view.aside === undefined) morning[round]++;
          else asides[round][view.self.id] = (asides[round][view.self.id] ?? 0) + 1;
        }
        if (view.kind !== 'chat') return null;
        if (view.replyTo?.from === names[0]) person[round]++;
        else if (!view.defend) own[round]++;
        const who = names[1 + (++said % 19)];
        const vi = `${who} ơi câu ${said} nghĩ sao`;
        return { kind: 'chat' as const, vi, en: vi };
      },
      replyNth: () => 0,
      act: () => {},
      sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (round = 1; round <= o.days; round++) {
      own[round] = person[round] = thoughts[round] = morning[round] = 0;
      asides[round] = {};
      if (round === 2 && o.at2) Object.assign(minds.table!, o.at2);
      started = Date.now();
      votes = [];
      for (const [next, secs] of [['day_discussion', 75], ['day_voting', 45]] as const) {
        phase = next;
        ends = Date.now() + secs * 1000;
        if (next === 'day_voting') for (const p of players.filter((x) => x.isBot && x.isAlive)) table.turn(p.id);
        for (let t = 0; t < secs * 2; t++) {
          if (round < o.quietFrom && t % 28 === 3) messages.push({ id: `h_${round}_${next}_${t}`, senderId: 'p0', senderName: names[0], text: `${names[1 + (t % 19)]} với ${names[1 + ((t + 7) % 19)]} nghĩ sao?`, timestamp: Date.now() });
          table.tick();
          await flush();
          mock.timers.tick(500);
        }
      }
      phase = 'night' as Phase;
      table.tick();
      players[20 - round].isAlive = false;
    }
    return { own, person, thoughts, morning, asides };
  } finally {
    mock.timers.reset();
  }
}

test('twenty seats in Solo: a ten-day match stays under its two caps, night moves and reunion included', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  try {
    const roles: RoleId[] = names.map((_, i) => (i === 1 || i === 5 || i === 9 ? 'werewolf' : i === 2 ? 'seer' : 'villager'));
    const players = names.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: roles[i], isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const minds = emptyMinds();
    const messages: ChatMessage[] = [];
    let votes: Array<{ voterId: string; targetId: string }> = [];
    let phase: Phase = 'day_discussion';
    let ends = 0;
    let started = 0;
    let round = 0;
    let calls = 0;
    const ballotsByDay: number[] = [];
    const table = createSoloTable({
      matchId: () => 1,
      round: () => round,
      lang: () => 'vi',
      phase: () => phase,
      players: () => players,
      messages: () => messages,
      votes: () => votes,
      brain: () => null,
      mayorId: () => null,
      mem: () => undefined,
      dayStartedAt: () => started,
      endsAt: () => ends,
      minds: () => minds,
      post: (msg) => void messages.push(msg),
      vote: (voterId, targetId) => ((votes = [...votes.filter((v) => v.voterId !== voterId), { voterId, targetId }]), true),
      ask: async () => (calls++, null),
      replyNth: () => 0,
      act: () => {},
      sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
    });
    for (round = 1; round <= 10; round++) {
      started = Date.now();
      votes = [];
      for (const [next, secs] of [['day_discussion', 60], ['day_voting', 40]] as const) {
        phase = next;
        ends = Date.now() + secs * 1000;
        if (next === 'day_voting') {
          let n = 0;
          for (const p of players.filter((x) => x.isBot && x.isAlive)) if (table.turn(p.id).ask) (n++, calls++);
          ballotsByDay.push(n);
        }
        for (let t = 0; t < secs * 2; t++) {
          if (t % 20 === 3) messages.push({ id: `h_${round}_${t}`, senderId: 'p0', senderName: names[0], text: `${names[3 + (t % 9)]} nghĩ sao`, timestamp: Date.now() });
          table.tick();
          await flush();
          mock.timers.tick(500);
        }
      }
      phase = 'night' as Phase;
      table.tick();
      if (round < 9) players[20 - round].isAlive = false;
    }
    assert.ok(calls + 4 * 10 + 3 <= SOLO_CAP + PERSON_CAP, `${calls} calls outside the nights`);
    assert.ok(ballotsByDay.every((n) => n <= 10) && ballotsByDay[0] >= 8 && ballotsByDay[4] >= 8, ballotsByDay.join());
  } finally {
    mock.timers.reset();
  }
});
