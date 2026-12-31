// "Người quen": from the second match on, somebody who remembers says so as day 1 opens. Twenty pairs of matches
// per kind of table, with the real saving, picking and Solo table, and a stand-in model that is slow, silent or off
// the subject part of the time.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { matchMemory, memoryLine, MEMORY_CODES, pickOldFriends, recallsPast, rememberMatch, type PastMatch } from '../game/oldFriends.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { didPlayerWin } from '../game/rules.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

const NAMES = ['Đức Huy', 'Thảo My', 'Minh Hoàng', 'Tuấn Kiệt', 'Bảo Châu', 'Quỳnh Anh', 'Hữu Phước', 'Kim Ngân', 'Gia Bảo', 'Phương Linh', 'Hải Đăng'];
const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

let seed = 7;
const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const seats = (size: number): Player[] => {
  const roles = Array.from({ length: size }, (_, i): RoleId => (i < Math.floor(size / 4) ? 'werewolf' : i === size - 1 ? 'seer' : 'villager')).sort(() => rng() - 0.5);
  return Array.from({ length: size }, (_, i) => ({ id: i ? `bot_${i}` : 'me', name: i ? NAMES[i - 1] : 'Cyan', roleId: roles[i], isAlive: true, isBot: i > 0, avatar: '' }));
};

/** A match played out: one hanging with its ballots, a winner. What the player's device keeps of it. */
const played = (size: number, n: number): PastMatch | null => {
  const players = seats(size);
  const out = Math.floor(rng() * size);
  const votes = players.map((_, i): [number, number] => [i, out]).filter(([i]) => i !== out && rng() < 0.6);
  const winner = rng() < 0.5 ? 'villagers' : 'werewolves';
  const story = { v: 1 as const, ch: [{ k: 'day' as const, r: 1, roles: [], votes, ev: [{ t: 'lynch' as const, to: out, votes: votes.length }] }] };
  return matchMemory({ players, meId: 'me', winner, won: didPlayerWin(players[0], winner), story, rounds: 2 + n, day: '2026-12-31' });
};

interface Kind {
  size: number;
  held: boolean;
  claim: boolean;
  /** How long the day is watched, and when the person types, if they do. */
  ms: number;
  typedAt?: number;
  /** The first of the two who remember died in the night. */
  oneDead?: boolean;
}

/** Day 1 of the next match: every bot line with the time it landed. */
async function dayOne(store: PastMatch[], kind: Kind): Promise<{ lines: Array<{ by: string; text: string; at: number }>; friends: string[] }> {
  const players = seats(kind.size);
  const minds = { ...emptyMinds(), friends: pickOldFriends(store, players.filter((p) => p.isBot).map((p) => p.name), rng) };
  if (kind.oneDead) players.find((p) => p.name === minds.friends[0]?.name)!.isAlive = false;
  const messages: ChatMessage[] = [];
  const start = Date.now();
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
    dayStartedAt: () => start,
    endsAt: () => start + 90_000,
    held: () => kind.held,
    minds: () => minds,
    post: (msg) => messages.push(msg),
    vote: () => true,
    ask: (view) => {
      const roll = rng();
      const text = !view.oldFriend ? `ủa ai nói gì đi chứ ${messages.length}` : roll < 0.1 ? 'hôm nay yên quá ha' : `ván bữa hổm vui ghê ha Cyan ${messages.length}`;
      // a fifth of the calls fail, and one may take longer than the line can wait
      return new Promise((r) => setTimeout(() => r(roll > 0.8 ? null : view.kind === 'chat' ? { kind: 'chat', vi: text } : null), 800 + rng() * 11_000));
    },
    replyNth: () => 0,
    act: () => {},
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  });
  if (kind.claim) {
    const seer = players.find((p) => p.isBot && p.roleId === 'seer') ?? players[1];
    table.ask(seer.id, { t: 'seed', vi: '', claim: 'seer' }, 2000);
  }
  for (let t = 0; t < kind.ms; t += 500) {
    if (kind.typedAt === t) messages.push({ id: 'me_1', senderId: 'me', senderName: 'Cyan', text: 'chào cả nhà, đêm qua sao ta', timestamp: Date.now() });
    table.tick();
    await flush();
    mock.timers.tick(500);
  }
  await flush();
  return { lines: messages.filter((m) => m.senderId !== 'me').map((m) => ({ by: m.senderId, text: m.text, at: m.timestamp - start })), friends: minds.friends.map((f) => f.name) };
}

/** The stand-in model is on and the clock is the test's. */
async function withModel(fn: () => Promise<void>): Promise<void> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  try {
    await fn();
  } finally {
    mock.timers.reset();
    globalThis.fetch = realFetch;
  }
}

test('somebody who types first is answered first, and the old match comes after', () =>
  withModel(async () => {
    let told = 0;
    for (let pair = 0; pair < 20; pair++) {
      const { lines } = await dayOne(rememberMatch([], played(8, pair)!), { size: 8, held: true, claim: false, ms: 40_000, typedAt: 500 });
      const first = lines.findIndex((l) => recallsPast(l.text));
      if (first > 0) told++;
    }
    assert.ok(told >= 19, `${told}/20 had another line first and the old match after it`);
  }));

test('from the second match on, the first thing a familiar bot says on day 1 is about the last one, inside 20 s', () =>
  withModel(async () => {
    const table: string[] = [];
    for (const size of [8, 12])
      for (const held of [false, true])
        for (const claim of [false, true]) {
          let told = 0;
          for (let pair = 0; pair < 20; pair++) {
            const first = played(size, pair);
            assert.ok(first, 'a match of this size always leaves something to tell');
            const { lines, friends } = await dayOne(rememberMatch([], first), { size, held, claim, ms: 20_000 });
            const recalls = lines.filter((l) => recallsPast(l.text));
            assert.ok(recalls.length <= 2 && new Set(recalls.map((l) => l.by)).size === recalls.length, `at most two, by two bots: ${JSON.stringify(recalls)}`);
            // nothing else came before it
            if (recalls.length && lines[0] === recalls[0] && friends.length) told++;
          }
          table.push(`${size} seats, chat ${held ? 'open' : 'shut'}, ${claim ? 'claim' : 'no claim'}: ${told}/20`);
          assert.ok(told >= 19, table.at(-1));
        }
    console.log(table.join('\n'));
  }));

test('with one of the two dead in the night, the other one tells it', () =>
  withModel(async () => {
    let told = 0;
    for (let pair = 0; pair < 20; pair++) {
      // six of the seven bots won together, so two always remember
      const store: PastMatch[] = [{ id: `m${pair}`, day: '2026-12-31', role: 'villager', won: true, bots: NAMES.slice(0, 6).map((name) => ({ name, role: 'villager' as const, code: 'won_together' as const })) }];
      const { lines } = await dayOne(store, { size: 8, held: false, claim: false, ms: 20_000, oneDead: true });
      if (lines[0] && recallsPast(lines[0].text)) told++;
    }
    assert.ok(told >= 19, `${told}/20`);
  }));

test('every memory has its ready lines, and they read as a memory', () => {
  for (const code of MEMORY_CODES)
    for (const r of [0, 0.99]) {
      const line = memoryLine({ code }, 'tui', 'Cyan', () => r);
      assert.ok(recallsPast(line.vi) && line.vi.includes('Cyan') && !line.vi.includes('{'), line.vi);
      assert.ok(line.en.includes('Cyan') && !line.en.includes('{'), line.en);
    }
  assert.equal(recallsPast('hôm qua ông vote ai'), false);
});
