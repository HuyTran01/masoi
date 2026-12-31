// "Người quen" (Solo only): what a bot may tease the player about next match. Kept on the player's device: the last
// five matches, only what was public once they ended, as codes and bot names. Never a reason to vote.
import type { Player, RoleId } from '../types/game.ts';
import { plainName } from './botAi.ts';
import type { MatchStory } from './matchStory.ts';
import { ROLES } from './roles.ts';
import { didPlayerWin } from './rules.ts';

/** From the bot's side: "you hanged me", "I voted you out", ... Most memorable first. */
export const MEMORY_CODES = ['player_lynched_me', 'i_lynched_player', 'player_won_as_wolf', 'won_together', 'lost_together'] as const;
export type MemoryCode = (typeof MEMORY_CODES)[number];

export interface PastBot {
  name: string;
  role: RoleId;
  code: MemoryCode;
}
export interface PastMatch {
  /** Stamp of the match, so a reload never writes it twice. */
  id: string;
  /** YYYY-MM-DD on the player's device. */
  day: string;
  role: RoleId;
  won: boolean;
  bots: PastBot[];
}
export type PastMemory = PastBot & { day: string; playerRole: RoleId; playerWon: boolean };
/** A memory on its way into one bot's line: `player` is the person's seat in the running match. */
export type OldFriend = PastMemory & { player: string };

const KEY = 'werewolf_old_friends';
const KEPT = 5;

const isRole = (r: unknown): r is RoleId => typeof r === 'string' && Object.prototype.hasOwnProperty.call(ROLES, r);
// a name is a short single line with nothing that could pose as an instruction to the model
const isName = (n: unknown): n is string => typeof n === 'string' && n.length > 0 && n.length <= 30 && /^[\p{L}\p{M}\p{N} ._#-]+$/u.test(n);

/** A memory as it reaches the model: codes, roles, a date and this table's own ids, never a free word. */
export function cleanOldFriend(raw: unknown, ids: ReadonlySet<string>, self: string): OldFriend | undefined {
  const f = raw as Partial<OldFriend> | null | undefined;
  if (!f || typeof f !== 'object' || f.name !== self || !isRole(f.role) || !isRole(f.playerRole)) return undefined;
  if (!MEMORY_CODES.includes(f.code!) || typeof f.playerWon !== 'boolean' || typeof f.player !== 'string' || !ids.has(f.player)) return undefined;
  if (typeof f.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f.day)) return undefined;
  return { name: f.name, role: f.role, code: f.code!, day: f.day, playerRole: f.playerRole, playerWon: f.playerWon, player: f.player };
}

/** Storage is the player's to edit: whatever does not have the exact shape is left out, without an error. */
export function readOldFriends(raw: string | null | undefined): PastMatch[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? 'null');
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .flatMap((m: any): PastMatch[] => {
      if (!m || typeof m.id !== 'string' || m.id.length > 400 || !/^\d{4}-\d{2}-\d{2}$/.test(m.day) || !isRole(m.role) || typeof m.won !== 'boolean' || !Array.isArray(m.bots)) return [];
      const bots = m.bots
        .slice(0, 20)
        .flatMap((b: any): PastBot[] => (b && isName(b.name) && isRole(b.role) && MEMORY_CODES.includes(b.code) ? [{ name: b.name, role: b.role, code: b.code }] : []));
      return [{ id: m.id, day: m.day, role: m.role, won: m.won, bots }];
    })
    .slice(0, KEPT);
}

/** The match just ended, seen by the player. Null when there is nothing to tell. */
export function matchMemory(m: { players: readonly Player[]; meId: string; winner: string; won: boolean; story?: MatchStory | null; rounds: number; day: string }): PastMatch | null {
  const me = m.players.findIndex((p) => p.id === m.meId);
  if (me < 0) return null;
  const hangings = m.story?.ch?.flatMap((c) => c.ev.flatMap((e) => (e.t === 'lynch' ? [{ to: e.to, votes: c.votes ?? [] }] : []))) ?? [];
  const voted = (by: number, out: number) => hangings.some((h) => h.to === out && h.votes.some(([from, to]) => from === by && to === out));
  const mine = m.players[me];
  const myWolf = ROLES[mine.roleId].faction === 'werewolf';
  const bots = m.players.flatMap((p, seat): PastBot[] => {
    const name = plainName(p.name);
    if (!p.isBot || !isName(name)) return [];
    const together = (ROLES[p.roleId].faction === 'werewolf') === myWolf && didPlayerWin(p, m.winner) === m.won;
    const code: MemoryCode | null = voted(me, seat)
      ? 'player_lynched_me'
      : voted(seat, me)
        ? 'i_lynched_player'
        : m.won && myWolf
          ? 'player_won_as_wolf'
          : together && m.winner !== 'draw'
            ? m.won
              ? 'won_together'
              : 'lost_together'
            : null;
    return code ? [{ name, role: p.roleId, code }] : [];
  });
  if (!bots.length) return null;
  const id = `${m.winner}:${m.rounds}:${m.players.map((p) => `${plainName(p.name)}=${p.roleId}`).join(',')}`.slice(0, 400);
  return { id, day: m.day, role: mine.roleId, won: m.won, bots };
}

export const rememberMatch = (list: PastMatch[], m: PastMatch): PastMatch[] =>
  list.some((x) => x.id === m.id) ? list : [m, ...list].slice(0, KEPT);

/** At most two bots of the new table who have something to say about an old match, one memory each. */
export function pickOldFriends(list: readonly PastMatch[], botNames: readonly string[], rng: () => number = Math.random): PastMemory[] {
  const here = new Set(botNames.map(plainName));
  const best = new Map<string, { score: number; memory: PastMemory }>();
  list.forEach((m, age) => {
    for (const b of m.bots) {
      if (!here.has(b.name)) continue;
      // the memory itself first, a newer match on a tie
      const score = (MEMORY_CODES.length - MEMORY_CODES.indexOf(b.code)) * 10 - age;
      if ((best.get(b.name)?.score ?? -Infinity) < score) best.set(b.name, { score, memory: { ...b, day: m.day, playerRole: m.role, playerWon: m.won } });
    }
  });
  return [...best.values()]
    .map((v) => ({ ...v, roll: v.score + rng() * 10 }))
    .sort((a, b) => b.roll - a.roll)
    .slice(0, 2)
    .map((v) => v.memory);
}

/** The same memory as a ready line, for when the model is slow, off, or talks about something else. */
const READY: Record<MemoryCode, Array<[string, string]>> = {
  player_lynched_me: [
    ['ván trước {p} vote treo {me}, {me} chưa quên đâu nha =))', 'you voted me out last game, {p}, I have not forgotten =))'],
    ['{p} nhớ ván bữa hổm không, phiếu của {p} tiễn {me} đi đó', 'remember last game, {p}? your vote sent me out'],
  ],
  i_lynched_player: [
    ['ván trước {me} vote treo {p}, ván này đừng thù nha =))', 'I voted you out last game, {p}, no hard feelings =))'],
    ['{p} ơi, bữa hổm {me} tiễn {p} đi, hông giận chứ', '{p}, I sent you off last time, we good?'],
  ],
  player_won_as_wolf: [
    ['ván trước {p} làm Sói mà cả làng tin sái cổ, phục thiệt =))', 'last game you were the Wolf and we all bought it, {p} =))'],
    ['bữa hổm {p} làm Sói diễn ngọt ghê, {me} còn nhớ', 'that Wolf act of yours last time, {p}, I still remember it'],
  ],
  won_together: [
    ['ván trước {me} với {p} cùng phe thắng đó, nhớ hông', 'we won on the same side last game, {p}, remember?'],
    ['bữa hổm {me} với {p} thắng đẹp ghê, ván này ráng tiếp nha', 'that win we had together last time, {p}, let us do it again'],
  ],
  lost_together: [
    ['ván trước {me} với {p} thua chung, nay gỡ nha', 'we lost together last game, {p}, time to make it up'],
    ['bữa hổm {me} với {p} thua đau ghê, ráng lên nha {p}', 'that loss we shared last time still hurts, {p}'],
  ],
};

export function memoryLine(m: Pick<PastMemory, 'code'>, me: string, player: string, rng: () => number): { vi: string; en: string } {
  const [vi, en] = READY[m.code][Math.floor(rng() * READY[m.code].length) % READY[m.code].length];
  const fill = (s: string) => s.replace(/\{p\}/g, player).replace(/\{me\}/g, me);
  return { vi: fill(vi), en: fill(en) };
}

// "ván trước" can only be another match; "hôm bữa" may also be an earlier day of this one
const OTHER_MATCH = 'ván (?:trước|rồi|bữa(?! nay)|hổm|hôm(?! nay)|cũ)|(?:last|previous) (?:game|match)';
const OTHER_DAY = 'bữa (?:hổm|trước|nọ)|hổm|hôm trước|hôm bữa|lần trước|kỳ trước|last time';
const bare = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const finds = (words: string) => {
  const typed = new RegExp(`(?<![\\p{L}])(?:${words.normalize('NFC')})(?![\\p{L}])`, 'iu');
  const toneless = new RegExp(`(?<![\\p{L}])(?:${bare(words)})(?![\\p{L}])`, 'iu');
  return (text: string) => {
    const line = text.normalize('NFC');
    // only a line typed without any tone is matched without them
    return typed.test(line) || (bare(line) === line && toneless.test(line));
  };
};
const namesOtherMatch = finds(OTHER_MATCH);
const namesOtherDay = finds(OTHER_DAY);

/** Whether a line really points back to an earlier match ("hôm qua" is yesterday of this one, so it does not count). */
export const recallsPast = (text: string): boolean => namesOtherMatch(text) || namesOtherDay(text);

/**
 * A line about an earlier match holds nothing against anybody today and stands by nobody. `firstDay`: nothing in this
 * match is older than today, so "hôm bữa" can only mean another one.
 * ponytail: the whole line is read as old talk, a charge tacked on after it included.
 */
export const aboutPastMatch = (text: string, firstDay: boolean): boolean => (firstDay ? recallsPast(text) : namesOtherMatch(text));

/** The lines of a match's chat that are old talk, told apart by the game master's later-day announcements. */
export function pastTalk<T extends { text?: string; isSystem?: boolean }>(chat: readonly T[]): Set<T> {
  let firstDay = true;
  const old = new Set<T>();
  for (const m of chat) {
    if (m?.isSystem) firstDay &&= !/(?:ngày|đêm|day|night) (?:[2-9]|\d\d)/i.test(m.text ?? '');
    else if (m && aboutPastMatch(m.text ?? '', firstDay)) old.add(m);
  }
  return old;
}

export function loadOldFriends(): PastMatch[] {
  try {
    return readOldFriends(localStorage.getItem(KEY));
  } catch {
    return []; // storage blocked
  }
}

export function saveOldFriends(m: PastMatch | null): void {
  if (!m) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(rememberMatch(loadOldFriends(), m)));
  } catch {
    // full or blocked: only the teasing is lost
  }
}
