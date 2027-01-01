// "Người quen": from the second match on, somebody who remembers says so as day 1 opens. Twenty pairs of matches
// per kind of table, with the real saving, picking and Solo table, and a stand-in model that is slow, silent or off
// the subject part of the time.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { matchMemory, memoryLine, MEMORY_CODES, pickOldFriends, presentPart, recallsPast, tellsStory, rememberMatch, type PastMatch } from '../game/oldFriends.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { didPlayerWin } from '../game/rules.ts';
import { computeSmartBotDayVotes, extractChatVoteSignals } from '../game/autoGM.ts';
import { createAIMatchBrain } from '../game/smartAI.ts';
import { parseClaim, roleClaims } from '../game/claims.ts';
import { botEyes } from '../game/soloAi.ts';
import { buildBotAiPrompt, sanitizeBotAiView } from '../game/botAi.ts';
import { emptyMinds } from '../game/botMind.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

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
  /** What the model writes when asked for the old story. */
  says?: string;
  /** Other bots pick the old story up. */
  echo?: boolean;
  /** No model: ready lines only. */
  off?: boolean;
  /** The first of the two who remember died in the night. */
  oneDead?: boolean;
}

const dawn = (day: number): ChatMessage => ({ id: `sys_dawn_${day}`, senderId: 'sys', senderName: 'GM', text: `☀️ [Sáng Ngày ${day}] Trời đã sáng!`, isSystem: true, timestamp: Date.now() });
/** What the scripted bots make of today's chat: whom they hold anything against, or stand by. */
const readOf = (messages: ChatMessage[], players: Player[]) => {
  const s = extractChatVoteSignals(messages, players);
  return { suspects: s.suspectsByVoter, allies: s.alliesByVoter, claims: s.seerClaims };
};

/** Day 1 of the next match: every bot line with the time it landed. */
async function dayOne(store: PastMatch[], kind: Kind): Promise<{ lines: Array<{ by: string; text: string; at: number }>; friends: string[]; players: Player[]; messages: ChatMessage[]; argued: Array<{ by: string }> }> {
  const players = seats(kind.size);
  const minds = { ...emptyMinds(), friends: pickOldFriends(store, players.filter((p) => p.isBot).map((p) => p.name), rng) };
  if (kind.oneDead) players.find((p) => p.name === minds.friends[0]?.name)!.isAlive = false;
  const start = Date.now();
  const messages: ChatMessage[] = [dawn(1)];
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
      // the old match told in the words that read as a charge today, and picked up by the next speaker
      const echo = kind.echo && messages.some((m) => m.senderId !== 'me' && recallsPast(m.text));
      const text = view.oldFriend && kind.says ? kind.says : !view.oldFriend
        ? echo ? `ừ ván trước Cyan làm Sói ngọt xớt ${messages.length}` : `ủa ai nói gì đi chứ ${messages.length}`
        : roll < 0.1 ? 'hôm nay yên quá ha' : `ván bữa hổm Cyan làm Sói mà cả làng tin sái cổ, phục ghê ${messages.length}`;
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
  return {
    lines: messages.filter((m) => m.senderId !== 'me' && !m.isSystem).map((m) => ({ by: m.senderId, text: m.text, at: m.timestamp - start })),
    friends: minds.friends.map((f) => f.name),
    players,
    messages,
    argued: [...(minds.table?.argued ?? []), ...(minds.table?.backed ?? [])],
  };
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

test('the old story accuses nobody and stands by nobody, told or echoed, with the model on or off', () =>
  withModel(async () => {
    for (const code of MEMORY_CODES)
      for (const on of [true, false]) {
        const realFetch = globalThis.fetch;
        globalThis.fetch = (async () => new Response(JSON.stringify({ solo: on }))) as typeof fetch;
        await refreshSoloAi(true);
        for (let pair = 0; pair < 4; pair++) {
          const store: PastMatch[] = [{ id: `m${pair}`, day: '2026-12-31', role: 'villager', won: true, bots: NAMES.slice(0, 6).map((name) => ({ name, role: 'villager' as const, code })) }];
          const day = await dayOne(store, { size: 8, held: true, claim: false, ms: 40_000, echo: true });
          assert.ok(day.lines.some((l) => recallsPast(l.text)), `${code}, AI ${on}: nothing was told`);
          // the whole day reads as it would with small talk in the place of every old story
          const plain = day.messages.map((m) => (!m.isSystem && recallsPast(m.text) ? { ...m, text: 'để coi đã' } : m));
          assert.deepEqual(readOf(day.messages, day.players), readOf(plain, day.players), `${code}, AI ${on}: ${JSON.stringify(day.lines)}`);
          const onlyOld = new Set(day.lines.map((l) => l.by).filter((by) => day.lines.every((l) => l.by !== by || recallsPast(l.text))));
          assert.deepEqual(day.argued.filter((a) => onlyOld.has(a.by)), [], `${code}, AI ${on}: ${JSON.stringify(day.lines)}`);
        }
        globalThis.fetch = realFetch;
      }
  }));

const OLD_TALK = [
  ...MEMORY_CODES.flatMap((code) => [0, 0.99].flatMap((r) => Object.values(memoryLine({ code }, 'tui', 'Cyan', () => r)))),
  'ván trước Cyan làm Sói mà tin sái cổ luôn',
  'ván rồi Cyan vote treo t đó, chưa quên đâu',
  'ừ ván trước Cyan làm Sói ngọt xớt',
  'ờ đúng, bữa hổm Cyan diễn sói ghê',
  'hôm bữa Cyan là sói chứ đâu, nghi lắm',
  'van truoc Cyan lam soi dinh that',
  'last game Cyan was the wolf and I voted Cyan lol',
  'ván trước t làm Tiên Tri soi Cyan là sói đó nhớ hông',
  'ừ ván trước Cyan làm sói lừa cả làng',
  'van truoc Cyan lam soi ne',
  'last game Cyan was a wolf',
  // the time said on its own, the story after the comma
  'last game, Cyan was the wolf',
  'ván trước á, Cyan là sói chứ đâu',
  'ván trước t là tiên tri',
];
const toneless = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
// the ready lines as somebody retypes them, without tones
OLD_TALK.push(...MEMORY_CODES.flatMap((code) => [0, 0.99].map((r) => toneless(memoryLine({ code }, 'tui', 'Cyan', () => r).vi))));

test('a line about an earlier match reads like small talk: same suspects, same ballots on the person, no claim', () => {
  const players = seats(8);
  const read = (line: string) => readOf([dawn(1), { id: 'a', senderId: 'bot_1', senderName: 'b', text: line, timestamp: 1 }], players);
  const ballots = (line: string) => {
    let n = 0;
    for (let s = 1; s <= 100; s++) {
      let x = s;
      const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
      const real = Math.random;
      Math.random = next;
      const brain = createAIMatchBrain(players, 'random_dramatic', 'me', next);
      const signals = extractChatVoteSignals([dawn(1), { id: 'a', senderId: 'bot_1', senderName: 'b', text: line, timestamp: 1 }], players);
      n += computeSmartBotDayVotes(botEyes(players, 1), [], null, signals, brain, { currentVotes: [], mayorId: null, round: 1 }).filter((v) => v.targetId === 'me').length;
      Math.random = real;
    }
    return n;
  };
  const quiet = [read('để coi đã'), ballots('để coi đã')];
  for (const line of OLD_TALK) {
    assert.deepEqual([read(line), ballots(line)], quiet, line);
    assert.equal(parseClaim(presentPart(line, true), 'bot_1', players).role, undefined, line);
    assert.deepEqual(roleClaims(players, [dawn(1), { senderId: 'bot_1', text: line }]), [], line);
  }
  // talk about this match is read as before, a day of it that is over included
  for (const line of ['nghi Cyan quá, treo đi', 'ván hôm nay Cyan gian quá', 'ván này Cyan là sói']) assert.deepEqual(read(line).suspects.bot_1, ['me'], line);
  const later = readOf([dawn(1), dawn(2), { id: 'a', senderId: 'bot_1', senderName: 'b', text: 'hôm trước Cyan né vote, nghi Cyan', timestamp: 1 }], players);
  assert.deepEqual(later.suspects.bot_1, ['me']);
});

test('what a line says about this match still counts, whatever it says about the last one', () => {
  const players = seats(8).map((p, i) => (i === 1 ? { ...p, name: 'Minh Khôi' } : p));
  const read = (text: string) => readOf([dawn(1), { id: 'a', senderId: 'bot_2', senderName: 'b', text, timestamp: 1 }], players);
  for (const line of [
    'Khôi là sói đó, ván trước nó cũng vậy',
    'ván trước khác, ván này Khôi là sói',
    'ván trước Khôi hiền, ván này nghi Khôi quá',
    'Khôi gian y như ván trước',
    'vote Khôi đi, ván trước bị nó lừa rồi',
    'ván trước á, giờ nghi Khôi',
    'van truoc bi lua nen van nay vote Khôi',
    ...['Khôi là sói đó, ván trước nó cũng vậy', 'ván trước khác, ván này Khôi là sói', 'ván trước Khôi hiền, ván này nghi Khôi quá', 'Khôi gian y như ván trước', 'vote Khôi đi, ván trước bị nó lừa rồi'].map(toneless),
  ])
    assert.deepEqual(read(line).suspects.bot_2, ['bot_1'], line);
  const opened = 'ván trước bị lừa nên ván này t khai luôn: t tiên tri, Khôi sói';
  for (const line of [opened, toneless(opened), 't tiên tri, soi Khôi ra sói, ván trước t bị treo oan']) {
    assert.deepEqual(read(line).claims!.map((c) => [c.by, c.wolves]).at(0), ['bot_2', ['bot_1']], line);
    assert.deepEqual(roleClaims(players, [dawn(1), { senderId: 'bot_2', text: line }]).map((c) => [c.role, c.wolves]), [['seer', ['bot_1']]], line);
  }
});

test('words that only look like an earlier match leave the line as typed, on day 1 and after', () => {
  for (const line of [
    // without tones "hôm" reads as "hổm" and "vẫn cứ" as "ván cũ"
    'hom qua t soi Cyan ra soi, t la tien tri', 'hom nay treo Cyan di', 'Cyan la soi, hom qua no vote t', 'Cyan van cu im, nghi lam', 'toi hom qua t soi Cyan la soi',
    // "ván rồi" here is how far into this one we are
    'gần cuối ván rồi, treo Cyan đi', 'sắp thua ván rồi mà còn bênh, Cyan là sói', 'hết nửa ván rồi, t là tiên tri, soi Cyan ra sói',
    // earlier today
    'lần trước t hỏi Cyan né rồi, nghi Cyan', 'last time I checked, I am the seer and Cyan is a werewolf',
    'nghi Cyan quá, treo đi', 't là tiên tri, soi Cyan ra sói',
  ])
    assert.deepEqual([presentPart(line, true), presentPart(line, false)], [line, line]);
});

test('the vote question says an old story is no reason to vote', () => {
  const view = sanitizeBotAiView({ kind: 'vote', lang: 'vi', round: 1, self: { id: 'bot_1', name: 'Đức Huy', roleId: 'villager' }, players: seats(8).map((p) => ({ id: p.id, name: p.name, alive: true })), chat: [{ from: 'Thảo My', text: 'ván trước Cyan làm Sói ngọt xớt' }, { from: 'Cyan', text: 'nghi Thảo My nha' }, { from: 'Bảo Châu', text: 't tiên tri, soi Huy ra sói, ván trước t bị treo oan' }] })!;
  const { user } = buildBotAiPrompt(view);
  assert.match(user, /ngọt xớt[»"]* \(chuyện ván trước, không phải lý do vote\)/);
  assert.doesNotMatch(user, /(?:nghi Thảo My nha|bị treo oan)[»"]* \(chuyện/);
});

test('a model line that tacks a charge onto the old story gives way to the ready one', () =>
  withModel(async () => {
    const realRandom = Math.random;
    for (let pair = 0; pair < 5; pair++) {
      const store: PastMatch[] = [{ id: `m${pair}`, day: '2026-12-31', role: 'villager', won: true, bots: NAMES.slice(0, 6).map((name) => ({ name, role: 'villager' as const, code: 'player_lynched_me' as const })) }];
      const { lines } = await dayOne(store, { size: 8, held: false, claim: false, ms: 20_000, says: 'ván trước Cyan vote treo tui á, giờ tui nghi Cyan' });
      assert.doesNotMatch(lines[0].text, /nghi/);
    }
    Math.random = realRandom;
  }));

test('the model line stands only when it tells what happened', () => {
  const told: Record<(typeof MEMORY_CODES)[number], string> = {
    player_lynched_me: 'ván bữa hổm Cyan vote treo tui đó nha, nhớ hông',
    i_lynched_player: 'ván trước tui vote treo Cyan, đừng giận tui nha',
    player_won_as_wolf: 'ván trước Cyan làm Sói mà lừa cả làng, ghê thiệt',
    won_together: 'ván bữa hổm tui với Cyan cùng phe thắng đó',
    lost_together: 'ván trước tui với Cyan thua chung, nay gỡ nha',
  };
  // heard from the real model
  assert.ok(tellsStory('ván bữa hổm mày vote treo tao đó Cyan nha, nhớ hông', 'player_lynched_me', 'Cyan', 't'));
  for (const code of MEMORY_CODES) {
    for (const r of [0, 0.99]) {
      const ready = memoryLine({ code }, 'tui', 'Cyan', () => r);
      assert.ok(tellsStory(ready.vi, code, 'Cyan', 'tui') && tellsStory(ready.en, code, 'Cyan', 'tui'), `${ready.vi} / ${ready.en}`);
    }
    // each story told passes for its own kind and no other
    for (const other of MEMORY_CODES) assert.equal(tellsStory(told[other], code, 'Cyan', 'tui'), code === other, `${code}: ${told[other]}`);
    for (const vague of ['ván bữa hổm ông Cyan cũng chơi dai ghê, mà giờ coi lại đi ông', 'ván trước vui ghê á Cyan', 'tui với Cyan thắng đó']) assert.equal(tellsStory(vague, code, 'Cyan', 'tui'), false, `${code}: ${vague}`);
  }
});

test('every memory has its ready lines, and they read as a memory', () => {
  for (const code of MEMORY_CODES)
    for (const r of [0, 0.99]) {
      const line = memoryLine({ code }, 'tui', 'Cyan', () => r);
      assert.ok(recallsPast(line.vi) && line.vi.includes('Cyan') && !line.vi.includes('{'), line.vi);
      assert.ok(line.en.includes('Cyan') && !line.en.includes('{'), line.en);
    }
  assert.equal(recallsPast('hôm qua ông vote ai'), false);
});
