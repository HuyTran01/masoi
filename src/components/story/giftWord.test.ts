// The word each player is given: one case per word, everyone gets one in thousands of played matches,
// and no sentence speaks of anything that did not happen to that player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { giftFor, LINES, WORDS, type GiftKey } from './giftWord.ts';
import { emptyStory, recordDay, recordNight, type MatchStory, type StoryChapter, type StoryEvent } from '../../game/matchStory.ts';
import { applyDayLynch, checkWinCondition, resolveNightActions, tallyVotes } from '../../game/rules.ts';
import { ROLES } from '../../game/roles.ts';
import type { NightActions, Player, RoleId } from '../../types/game.ts';

// CASES-BEGIN
const NAMES = ['Tí Sún', 'Cu Tèo', 'Bà Tám', 'Bờm', 'Ba Gai', 'Cả Đẫn', 'Nguyễn Hoàng Phương Uyên'];
const ROSTER: RoleId[] = ['werewolf', 'seer', 'bodyguard', 'witch', 'hunter', 'villager', 'villager'];
interface Case { key: GiftKey; seat: number; winner: string; ch: Array<[k: 'night' | 'day', r: number, ev: StoryEvent[], votes?: Array<[number, number]>]>; roles?: Partial<Record<number, RoleId>>; now?: Partial<Record<number, RoleId>>; dead?: number[] }
const CASES: Case[] = [
  { key: 'TOAI', seat: 5, winner: 'tanner', roles: { 5: 'tanner' }, ch: [['day', 2, [{ t: 'lynch', to: 5, votes: 4 }]]], dead: [5] },
  { key: 'HOA', seat: 5, winner: 'werewolves', roles: { 5: 'cursed' }, now: { 5: 'werewolf' }, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'turn' }]]] },
  { key: 'TINH_YEU', seat: 5, winner: 'villagers', ch: [['night', 1, [{ t: 'cupid', a: 2, b: 5 }]], ['day', 2, [{ t: 'lynch', to: 2, votes: 4 }, { t: 'grief', to: 5, with: 2 }]]], dead: [2, 5] },
  { key: 'OAN', seat: 3, winner: 'werewolves', roles: { 3: 'villager' }, ch: [['day', 1, [{ t: 'lynch', to: 3, votes: 4 }]]], dead: [3] },
  { key: 'TRAT', seat: 4, winner: 'werewolves', ch: [['night', 2, [{ t: 'bite', to: 4, out: 'dead' }, { t: 'shot', by: 4, to: 5 }]]], dead: [4, 5] },
  { key: 'DOC', seat: 3, winner: 'villagers', ch: [['night', 2, [{ t: 'poison', by: 3, to: 0 }]]], dead: [0] },
  { key: 'CUU', seat: 3, winner: 'villagers', ch: [['night', 1, [{ t: 'bite', to: 5, out: 'heal', by: 3 }]]] },
  { key: 'KHIEN', seat: 2, winner: 'villagers', ch: [['night', 2, [{ t: 'bite', to: 1, out: 'guard', by: 2 }]]] },
  { key: 'LUON', seat: 0, winner: 'werewolves', ch: [['night', 1, []]] },
  { key: 'PHAN', seat: 5, winner: 'werewolves', roles: { 5: 'traitor' }, ch: [['night', 1, []]] },
  { key: 'KHO', seat: 6, winner: 'villagers', ch: [['night', 1, [{ t: 'bite', to: 6, out: 'dead' }]]], dead: [6] },
  { key: 'TRUNG', seat: 4, winner: 'villagers', ch: [['night', 2, [{ t: 'bite', to: 4, out: 'dead' }, { t: 'shot', by: 4, to: 0 }]]], dead: [4, 0] },
  { key: 'LI', seat: 5, winner: 'villagers', roles: { 5: 'elder' }, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'elder' }]]] },
  { key: 'DUYEN', seat: 5, winner: 'villagers', roles: { 5: 'cupid' }, ch: [['night', 1, [{ t: 'cupid', by: 5, a: 1, b: 2 }]]] },
  { key: 'TINH', seat: 1, winner: 'villagers', ch: [['night', 2, [{ t: 'seer', by: 1, to: 0, wolf: true }]]] },
  { key: 'PHUC', seat: 6, winner: 'villagers', ch: [['night', 2, [{ t: 'bite', to: 6, out: 'guard', by: 2 }]]] },
  { key: 'LO', seat: 0, winner: 'villagers', ch: [['day', 2, [{ t: 'lynch', to: 0, votes: 5 }]]], dead: [0] },
  { key: 'HUT', seat: 5, winner: 'villagers', roles: { 5: 'tanner' }, ch: [['night', 1, []]] },
  { key: 'HUE', seat: 5, winner: 'draw', ch: [['night', 2, [{ t: 'bite', to: 5, out: 'dead' }]]], dead: [0, 1, 2, 3, 4, 5, 6] },
  { key: 'THO', seat: 5, winner: 'villagers', ch: [['night', 1, []]] },
  { key: 'NHO', seat: 6, winner: 'villagers', ch: [['night', 3, [{ t: 'bite', to: 6, out: 'dead' }]]], dead: [6] },
  { key: 'VUI', seat: 5, winner: 'villagers', roles: { 5: 'doppelganger' }, ch: [['night', 1, []]] },
];

function build(c: Case) {
  const dealt = ROSTER.map((r, i) => c.roles?.[i] ?? r);
  const players = dealt.map((r, i) => ({ name: NAMES[i], roleId: c.now?.[i] ?? r, isAlive: !c.dead?.includes(i) }));
  const story: MatchStory = { v: 1, ch: c.ch.map(([k, r, ev, votes]): StoryChapter => ({ k, r, ev, roles: dealt, ...(votes ? { votes } : {}) })) };
  return { story, players };
}
// CASES-END

test('one case per word, and every word has a case', () => {
  assert.deepEqual([...CASES.map((c) => c.key)].sort(), Object.keys(WORDS).sort());
  for (const c of CASES) {
    const { story, players } = build(c);
    for (const lang of ['vi', 'en'] as const) {
      const gift = giftFor(story, players, c.winner, c.seat, lang)!;
      assert.equal(gift.key, c.key, `${c.key}: got ${gift.key}`);
      assert.ok(gift.line.replace(/\u00a0/g, ' ').includes(NAMES[c.seat]), `${c.key}: ${gift.line}`);
      assert.doesNotMatch(gift.line, /[{}]|undefined|\s{2}/, c.key);
    }
  }
});

test('the number of the night or day never wraps away from its word', () => {
  for (const c of CASES) {
    for (let r = 1; r <= 20; r++) {
      const { story, players } = build(c);
      for (const lang of ['vi', 'en'] as const) {
        const { line } = giftFor({ v: 1, ch: story.ch.map((x) => ({ ...x, r })) }, players, c.winner, c.seat, lang)!;
        assert.doesNotMatch(line, /(ngày|đêm|day|night) \d/i, `${c.key}: ${line}`);
      }
    }
  }
});

test('the same match always reads the same; another match may word it differently', () => {
  const { story, players } = build(CASES.find((c) => c.key === 'OAN')!);
  assert.deepEqual(giftFor(story, players, 'werewolves', 3, 'vi'), giftFor(structuredClone(story), structuredClone(players), 'werewolves', 3, 'vi'));
  const seen = new Set<string>();
  for (let r = 1; r <= 20; r++) {
    const other: MatchStory = { v: 1, ch: story.ch.map((c) => ({ ...c, r })) };
    seen.add(giftFor(other, players, 'werewolves', 3, 'vi')!.line.replace(/\d+/g, '#'));
  }
  assert.equal(seen.size, 3);
});

test('each wording only asks for what its word knows', () => {
  const needs: Record<string, string> = {
    TOAI: 'nd', HOA: 'nd', TRUNG: 'nod', LI: 'nd', DUYEN: 'nopd', DUYEN_SELF: 'nod', HUE_ALIVE: 'n', HUE_QUIET: 'n', TINH_YEU_GRIEF: 'notd', TINH_YEU_WIN: 'no', OAN: 'nd', OAN_VOTES: 'ndc', TRAT: 'notd', DOC: 'nod', CUU: 'nod', CUU_SELF: 'nd',
    KHIEN: 'nod', KHIEN_SELF: 'nd', LUON: 'n', PHAN: 'n', KHO: 'n', TINH_SEER: 'nod', TINH_VOTES: 'nc', PHUC_GUARD: 'nd', PHUC_HEAL: 'nd', LO: 'ntd',
    HUT: 'n', HUE: 'n', THO: 'n', NHO: 'ntd', VUI: 'n',
  };
  assert.deepEqual(Object.keys(LINES).sort(), Object.keys(needs).sort());
  for (const [pool, lines] of Object.entries(LINES)) {
    assert.ok(lines.length >= 3, `${pool} needs several wordings`);
    for (const line of lines.flat()) {
      for (const [, k] of line.matchAll(/\{(\w)\}/g)) assert.ok(needs[pool].includes(k), `${pool} has no {${k}}: ${line}`);
    }
  }
});

test('a record without everyone\'s role gives no paper instead of breaking the result screen', () => {
  const { story, players } = build(CASES.find((c) => c.key === 'THO')!);
  for (const roles of [[], story.ch[0].roles.slice(0, -1)]) {
    assert.equal(giftFor({ v: 1, ch: [{ ...story.ch[0], roles }] }, players, 'villagers', 5, 'vi'), null);
  }
});

test('a hit is told before a miss', () => {
  const both = (ev: StoryEvent[]) => build({ key: 'TRAT', seat: 3, winner: 'villagers', ch: [['night', 2, ev]] });
  for (const [t, key] of [['shot', 'TRUNG'], ['poison', 'DOC']] as const) {
    const { story, players } = both([{ t, by: 3, to: 5 }, { t, by: 3, to: 0 }]);
    assert.equal(giftFor(story, players, 'villagers', 3, 'vi')!.key, key);
  }
});

test('a draw: the sentence knows whether anyone is left, and whether it really was three quiet days', () => {
  const draw = (rounds: number[], dead: number[]) => {
    const { story, players } = build({ key: 'HUE', seat: 5, winner: 'draw', ch: rounds.map((r) => ['night', r, []]), dead });
    return giftFor(story, players, 'draw', 5, 'vi')!;
  };
  assert.equal(draw([1, 2, 3], []).fact.how, 'QUIET');
  assert.match(draw([1, 2, 3], []).line, /Ba (ngày|đêm)/);
  assert.equal(draw([1, 2], []).fact.how, 'ALIVE');
  assert.doesNotMatch(draw([1, 2], []).line, /Ba (ngày|đêm)|vắng|cùng nằm/);
  assert.equal(draw([1, 2], [0, 1, 2, 3, 4, 5, 6]).fact.how, undefined);
});

test('the alive check: a surviving villager is long-lived only if they really are alive', () => {
  const { story, players } = build(CASES.find((c) => c.key === 'THO')!);
  players[5].isAlive = false;
  assert.notEqual(giftFor(story, players, 'villagers', 5, 'vi')!.key, 'THO');
});

// ---------------------------------------------------------------- played matches

const POOL: RoleId[] = ['seer', 'bodyguard', 'witch', 'hunter', 'cupid', 'elder', 'cursed', 'doppelganger', 'tanner', 'traitor', 'wolf_pup'];

/** A whole match on the real rules with random moves; `ballots` false is a moderator's table. */
function playMatch(seed: number) {
  let v = seed * 7919 + 1;
  const rnd = () => (v = (v * 48271) % 2147483647) / 2147483647;
  const one = <T,>(list: T[]): T | undefined => list[Math.floor(rnd() * list.length)];
  const n = 5 + Math.floor(rnd() * 10);
  const extras = [...POOL].sort(() => rnd() - 0.5);
  const roles: RoleId[] = ['werewolf', ...extras.slice(0, Math.floor(rnd() * (n - 2)))];
  while (roles.length < n) roles.push(rnd() < 0.15 ? 'werewolf' : 'villager');
  roles.sort(() => rnd() - 0.5);
  let players: Player[] = roles.map((roleId, i) => ({ id: `p${i}`, name: `N${i}`, avatar: '', roleId, isAlive: true, elderLives: roleId === 'elder' ? 2 : undefined }));
  let story = emptyStory();
  let winner = 'draw';
  const ballots = seed % 3 !== 0;
  const living = () => players.filter((p) => p.isAlive);
  const id = () => one(living())?.id;
  for (let round = 1; round <= 12; round++) {
    const actions: NightActions = {
      wolfTargetId: id(), guardTargetId: rnd() < 0.7 ? id() : undefined, seerTargetId: id(),
      witchHealTargetId: undefined, witchPoisonTargetId: rnd() < 0.25 ? id() : undefined, hunterTargetId: id(),
      ...(round === 1 ? { cupidLovers: [`p${Math.floor(rnd() * n)}`, `p${Math.floor(rnd() * n)}`] as [string, string], doppelgangerTargetId: id() } : {}),
    } as NightActions;
    if (rnd() < 0.4) actions.witchHealTargetId = actions.wolfTargetId;
    const before = players;
    const night = resolveNightActions(before, actions, { roundNumber: round });
    story = recordNight(story, { round, before, after: night.updatedPlayers, actions, result: night.result });
    players = night.updatedPlayers;
    let end = checkWinCondition(players);
    if (end.isOver) { winner = end.winner!; break; }
    const voters = living();
    const favourite = one(voters)!.id;
    const records = voters.map((p) => ({ voterId: p.id, targetId: rnd() < 0.6 ? favourite : one(voters)!.id }));
    const tally = tallyVotes(records);
    const dayBefore = players;
    const lynch = tally.targetId && rnd() < 0.9 ? applyDayLynch(dayBefore, tally.targetId) : null;
    players = lynch?.updatedPlayers ?? dayBefore;
    story = recordDay(story, {
      round, before: dayBefore, after: players, votes: ballots ? records : [], lynchedId: lynch ? tally.targetId! : null,
      counts: ballots ? tally.counts : {}, isTie: tally.isTie, elderPenalty: lynch?.elderLynchedPenalty,
    });
    end = checkWinCondition(players, lynch ? tally.targetId! : undefined);
    if (end.isOver) { winner = end.winner!; break; }
  }
  return { story, players, winner, over: winner !== 'draw' || living().length === 0 };
}

/** Says why the word or its sentence is not backed by the record, or null. Reads the story independently. */
function lie(story: MatchStory, players: Player[], winner: string, seat: number): string | null {
  const gift = giftFor(story, players, winner, seat, 'vi')!;
  const { key, fact } = gift;
  const line = gift.line.replace(/\u00a0/g, ' ');
  const me = players[seat];
  const all = story.ch.flatMap((c) => c.ev.map((e) => ({ c, e })));
  const then = all.filter(({ c }) => c.k === fact.k && c.r === fact.r);
  const has = (test: (e: StoryEvent, c: StoryChapter) => boolean, where = then) => where.some(({ c, e }) => test(e, c));
  const dies = (e: StoryEvent) => ((e.t === 'bite' && e.out === 'dead') || e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell') && e.to === seat;
  const wolf = (s: number, c: StoryChapter) => ROLES[c.roles[s]].faction === 'werewolf';
  const o = fact.other;
  const ok: Record<GiftKey, () => boolean> = {
    TOAI: () => winner === 'tanner' && has((e, c) => e.t === 'lynch' && e.to === seat && c.roles[seat] === 'tanner'),
    HOA: () => has((e) => e.t === 'bite' && e.out === 'turn' && e.to === seat),
    TINH_YEU: () => (fact.how === 'WIN' ? winner === 'lovers' && me.isAlive && players[o!].isAlive && has((e) => e.t === 'cupid' && [e.a, e.b].sort().join() === [seat, o].sort().join(), all) : has((e) => e.t === 'grief' && e.to === seat && e.with === o)),
    OAN: () => has((e, c) => e.t === 'lynch' && e.to === seat && !wolf(seat, c) && (!fact.how || e.votes === fact.count)),
    TRAT: () => has((e, c) => (e.t === 'shot' || e.t === 'poison') && e.by === seat && e.to === o && ROLES[c.roles[e.to]].faction === 'villager'),
    DOC: () => has((e, c) => e.t === 'poison' && e.by === seat && e.to === o && wolf(e.to, c)),
    TRUNG: () => has((e, c) => e.t === 'shot' && e.by === seat && e.to === o && wolf(e.to, c)),
    LI: () => has((e) => e.t === 'bite' && e.out === 'elder' && e.to === seat),
    DUYEN: () => has((e) => e.t === 'cupid' && e.by === seat && [e.a, e.b].sort().join() === [fact.how === 'SELF' ? seat : fact.third, o].sort().join()),
    CUU: () => has((e) => e.t === 'bite' && e.out === 'heal' && e.by === seat && e.to === o),
    KHIEN: () => has((e) => e.t === 'bite' && e.out === 'guard' && e.by === seat && e.to === o),
    LUON: () => winner === 'werewolves' && me.isAlive && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup'),
    PHAN: () => winner === 'werewolves' && me.roleId === 'traitor',
    KHO: () => fact.k === 'night' && fact.r === 1 && has(dies),
    TINH: () => (fact.how === 'SEER' ? has((e) => e.t === 'seer' && e.by === seat && e.to === o && e.wolf) : story.ch.flatMap((c) => (c.votes ?? []).filter(([who, t]) => who === seat && t >= 0 && wolf(t, c))).length >= fact.count!),
    PHUC: () => has((e) => e.t === 'bite' && e.out === (fact.how === 'GUARD' ? 'guard' : 'heal') && e.to === seat),
    LO: () => ROLES[me.roleId].faction === 'werewolf' && has(dies),
    HUT: () => me.roleId === 'tanner' && !has((e) => e.t === 'lynch' && e.to === seat, all),
    HUE: () => winner === 'draw' && (fact.how ? players.some((p) => p.isAlive) : players.every((p) => !p.isAlive)),
    THO: () => me.isAlive,
    NHO: () => !me.isAlive && has(dies),
    VUI: () => me.isAlive,
  };
  if (!ok[key]()) return `${key} is not on record for seat ${seat}: ${line}`;
  // Only the two of them are named, and only the night, day or count of that moment is printed.
  const named = line.match(/N\d+/g) ?? [];
  if (named.some((x) => x !== `N${seat}` && x !== `N${o}` && x !== `N${fact.third}`)) return `${key} names someone else: ${line}`;
  const numbers = line.replace(/N\d+/g, '').match(/\d+/g) ?? [];
  if (numbers.some((x) => +x !== fact.r && +x !== fact.count)) return `${key} prints a number from nowhere: ${line}`;
  if (/[{}]|undefined|\s{2}/.test(line)) return `${key} is unfilled: ${line}`;
  if (/(^|[.!?] )(đêm|ngày|night|day)\b/.test(line)) return `${key} starts a sentence in lower case: ${line}`;
  return null;
}

test('thousands of played matches: everyone gets a word and no sentence says what did not happen', () => {
  const seen = new Map<GiftKey, number>();
  const lies: string[] = [];
  let seats = 0;
  for (let seed = 1; seed <= 4000; seed++) {
    const { story, players, winner, over } = playMatch(seed);
    if (!over) continue;
    players.forEach((_, seat) => {
      seats++;
      const gift = giftFor(story, players, winner, seat, seed % 2 ? 'vi' : 'en');
      assert.ok(gift?.word && gift.line, `seed ${seed} seat ${seat} got nothing`);
      seen.set(gift.key, (seen.get(gift.key) ?? 0) + 1);
      const why = lie(story, players, winner, seat);
      if (why) lies.push(`seed ${seed}: ${why}`);
    });
  }
  assert.ok(seats > 20_000, `only ${seats} seats`);
  assert.deepEqual(lies.slice(0, 8), [], `${lies.length} false sentences`);
  // The random table reaches nearly every word; the rest have their own case above.
  assert.ok(seen.size >= Object.keys(WORDS).length - 2, `reached ${[...seen.keys()].join(' ')}`);
});

test('a word about living through a night is never given to somebody that night killed', () => {
  const key = (c: Omit<Case, 'key' | 'winner'>) => {
    const { story, players } = build(c as Case);
    return giftFor(story, players, 'villagers', c.seat, 'vi')!.key;
  };
  const poison: StoryEvent = { t: 'poison', by: 3, to: 5 };
  // turned, but poisoned the same night
  assert.notEqual(key({ seat: 5, roles: { 5: 'cursed' }, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'turn' }, poison]]], dead: [5] }), 'HOA');
  // the Elder's first life is gone and so is the Elder
  assert.notEqual(key({ seat: 5, roles: { 5: 'elder' }, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'elder' }, poison]]], dead: [5] }), 'LI');
  // guarded from the wolves and killed all the same: neither a blessing for them nor a save for the guard
  const guarded: Case['ch'] = [['night', 2, [{ t: 'bite', to: 5, out: 'guard', by: 2 }, poison]]];
  assert.notEqual(key({ seat: 5, ch: guarded, dead: [5] }), 'PHUC');
  assert.notEqual(key({ seat: 2, ch: guarded, dead: [5] }), 'KHIEN');
  assert.notEqual(key({ seat: 3, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'heal', by: 3 }, { t: 'shot', by: 4, to: 5 }]]], dead: [5] }), 'CUU');
  // the Traitor has no tail to hide
  assert.notEqual(key({ seat: 5, roles: { 5: 'traitor' }, ch: [['night', 2, [{ t: 'bite', to: 5, out: 'dead' }]]], dead: [5] }), 'LO');
});

test('whoever did not live to the end never gets the word for having played the whole match', () => {
  const deaths: StoryEvent[] = [
    { t: 'bite', to: 5, out: 'dead' }, { t: 'poison', by: 3, to: 5 }, { t: 'shot', by: 4, to: 5 },
    { t: 'grief', to: 5, with: 6 }, { t: 'lynch', to: 5, votes: 3 }, { t: 'fell', to: 5 },
  ];
  const wrong: string[] = [];
  for (const role of Object.keys(ROLES) as RoleId[]) {
    for (const e of deaths) {
      for (const winner of ['villagers', 'werewolves', 'lovers', 'tanner', 'draw']) {
        const k: Case['ch'][number] = e.t === 'lynch' ? ['day', 2, [e]] : ['night', 2, [e]];
        const { story, players } = build({ seat: 5, roles: { 5: role }, ch: [k], dead: [5] } as unknown as Case);
        const key = giftFor(story, players, winner, 5, 'vi')!.key;
        if (key === 'VUI' || key === 'THO') wrong.push(`${role} ${e.t} ${winner}: ${key}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});
