// Tables over twelve seats: ten bots a day are asked, chosen by public things only, and the calls last the match.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { askers, ballotAsks, dayLimit, headBallot, leftOut, type Room } from '../game/bigTable.ts';
import { newTable } from '../game/botTable.ts';
import { emptyMinds } from '../game/botMind.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { startPast } from './testGate.ts';
import type { BotAiView } from '../game/botAi.ts';
import type { ChatMessage, Phase, Player, RoleId } from '../types/game.ts';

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

test('twenty seats in Solo: a ten-day match stays under 200 calls, night moves and reunion included', async () => {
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
    assert.ok(calls + 4 * 10 + 3 <= 200, `${calls} calls outside the nights`);
    assert.ok(ballotsByDay.every((n) => n <= 10) && ballotsByDay[0] >= 8 && ballotsByDay[4] >= 8, ballotsByDay.join());
  } finally {
    mock.timers.reset();
  }
});
