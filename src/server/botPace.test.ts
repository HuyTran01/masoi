// A head that reasons takes 9 s and up: the table, the ballot and the after-match talk are built round that.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { buildSoloView, refreshSoloAi } from '../game/soloAi.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { buildBotAiPrompt, planBotVoteSlots, sanitizeBotAiView, type BotAiView } from '../game/botAi.ts';
import { personLines } from '../game/botPersona.ts';
import { dueTurns, runDayTurn } from '../game/botDay.ts';
import type { BotRoom, LiveTable } from '../game/botRun.ts';
import { emptyMinds } from '../game/botMind.ts';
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

test('slow answers: every bot of a 20-seat table still gets a turn inside a day of talk and vote', () => {
  const chat: Array<{ id: string; senderId: string; text: string; at: number }> = [];
  const s = { day: 1, phase: 'day_discussion', endsAt: 60_000, dayStartedAt: 0, minds: emptyMinds(), seats: seats(20), votes: [], chat, table: { claims: [], acts: [] } } as unknown as LiveTable;
  const running: Array<{ done: number; key: string }> = [];
  const had = new Set<string>();
  let seed = 7;
  for (let now = 1000; now <= 60_000; now += 500) {
    for (const r of running.filter((r) => r.done === now)) delete s.minds.talk!.busy[r.key];
    for (const t of dueTurns(s, now, () => (seed = (seed * 48271) % 2147483647) / 2147483647)) {
      had.add(t.botId);
      running.push({ done: now + 9000, key: t.key! });
    }
  }
  assert.equal(had.size, 19);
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
