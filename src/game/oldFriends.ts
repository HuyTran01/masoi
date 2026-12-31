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
  /** When it ended, in ms. */
  at?: number;
}
/** `recent`: it ended under an hour before this match began, so "ván nãy" and not "ván bữa hổm". */
export type PastMemory = PastBot & { day: string; playerRole: RoleId; playerWon: boolean; recent?: true };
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
  return { name: f.name, role: f.role, code: f.code!, day: f.day, playerRole: f.playerRole, playerWon: f.playerWon, player: f.player, ...(f.recent === true ? { recent: true as const } : {}) };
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
      return [{ id: m.id, day: m.day, role: m.role, won: m.won, bots, ...(Number.isFinite(m.at) ? { at: m.at as number } : {}) }];
    })
    .slice(0, KEPT);
}

/** The match just ended, seen by the player. Null when there is nothing to tell. */
export function matchMemory(m: { players: readonly Player[]; meId: string; winner: string; won: boolean; story?: MatchStory | null; rounds: number; day: string; at?: number }): PastMatch | null {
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
  return { id, day: m.day, role: mine.roleId, won: m.won, bots, ...(m.at ? { at: m.at } : {}) };
}

export const rememberMatch = (list: PastMatch[], m: PastMatch): PastMatch[] =>
  list.some((x) => x.id === m.id) ? list : [m, ...list].slice(0, KEPT);

/** At most two bots of the new table who have something to say about an old match, one memory each. */
export function pickOldFriends(list: readonly PastMatch[], botNames: readonly string[], rng: () => number = Math.random, now = Date.now()): PastMemory[] {
  const here = new Set(botNames.map(plainName));
  const best = new Map<string, { score: number; memory: PastMemory }>();
  list.forEach((m, age) => {
    for (const b of m.bots) {
      if (!here.has(b.name)) continue;
      // the memory itself first, a newer match on a tie
      const score = (MEMORY_CODES.length - MEMORY_CODES.indexOf(b.code)) * 10 - age;
      if ((best.get(b.name)?.score ?? -Infinity) < score) best.set(b.name, { score, memory: { ...b, day: m.day, playerRole: m.role, playerWon: m.won, ...(m.at && now >= m.at && now - m.at < 3_600_000 ? { recent: true as const } : {}) } });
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
    ['{p} ơi, bữa hổm {me} tiễn {p} đi, hông buồn chứ', '{p}, I sent you off last time, we good?'],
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

export function memoryLine(m: Pick<PastMemory, 'code' | 'recent'>, me: string, player: string, rng: () => number): { vi: string; en: string } {
  const [vi, en] = READY[m.code][Math.floor(rng() * READY[m.code].length) % READY[m.code].length];
  // a match that ended minutes ago is not "the other day"
  const fill = (s: string) => (m.recent ? s.replace(/ván trước|ván bữa hổm|bữa hổm|hôm bữa/g, 'ván nãy') : s).replace(/\{p\}/g, player).replace(/\{me\}/g, me);
  return { vi: fill(vi), en: fill(en) };
}

// "ván trước" can only be another match; "hôm bữa" may also be an earlier day of this one
// "ván nãy giờ" is this one so far
const OTHER_MATCH = 'ván (?:trước|bữa(?! nay)|hổm|hôm(?! nay)|cũ|nãy(?! giờ)|vừa (?:rồi|xong))|(?:last|previous) (?:game|match)';
const OTHER_DAY = 'bữa (?:hổm|trước|nọ)|hổm|hôm trước|hôm bữa|last time(?! i )';
// typed without tones, only what the ready lines say: "hom" is "hôm" far more often than "hổm", "van cu" is "vẫn cứ"
const TONELESS = 'van truoc|van vua (?:roi|xong)|bua hom(?! (?:nay|qua|kia))';
// "ván rồi" is last match where it opens a clause: "gần cuối ván rồi" is this one
const OPENS_WITH = '(?<=(?:^|[,.;:!?…\\n])\\s*(?:(?:ừ|ờ|à|ủa) )?)ván rồi';
const finds = (words: string) => {
  const pattern = new RegExp(`(?:(?<![\\p{L}])(?:${words})|${OPENS_WITH})(?![\\p{L}])`, 'iu');
  return (text: string) => pattern.test(text.normalize('NFC'));
};
const namesOtherMatch = finds(`${OTHER_MATCH}|${TONELESS}`);
const namesOtherDay = finds(OTHER_DAY);

const word = (words: string) => `(?<![\\p{L}])(?:${words})(?![\\p{L}])`;
const literal = (s: string) => s.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whether a line tells the very thing a memory holds, so that the person can tell it was remembered: it points back,
 * names them, and says what happened (for the two ballots, who voted whom). Anything vaguer gives way to the ready line.
 * `me` is how this bot calls itself.
 */
export function tellsStory(text: string, code: MemoryCode, player: string, me: string): boolean {
  const line = text.normalize('NFC');
  const has = (pattern: string) => new RegExp(pattern, 'iu').test(line);
  if (!recallsPast(line) || !has(word(literal(player)))) return false;
  const them = word(`${literal(player)}|ông|bà|bạn|cậu|mày|m|you|your`);
  const self = word(`${literal(me)}|tui|t|tao|mình|tớ|me|i`);
  const out = word('vote(?:d)?(?: treo)?|treo|tiễn|sent');
  const lost = word('thua|lost|loss|lose');
  switch (code) {
    case 'player_lynched_me':
      return has(`${them}.*${out}\\s+${self}`) || has(`bị ${them}.*${out}`);
    case 'i_lynched_player':
      return has(`${self}.*${out}\\s+${them}`);
    case 'player_won_as_wolf':
      return has(word('sói|wolf')) && has(word('lừa|tin|diễn|thắng|fooled|bought|won|act'));
    case 'won_together':
      return has(word('thắng|won|win')) && !has(lost);
    case 'lost_together':
      return has(lost);
  }
}

/** Whether a line really points back to an earlier match ("hôm qua" is yesterday of this one, so it does not count). */
export const recallsPast = (text: string): boolean => namesOtherMatch(text) || namesOtherDay(text);

const pastIn = (text: string, firstDay: boolean): boolean => (firstDay ? recallsPast(text) : namesOtherMatch(text));
// "gian y như ván trước" only compares: the phrase goes, the charge stays
const COMPARED = /(?<![\p{L}])(?:(?:y|cũng) )?(?:như|giống|y chang|y hệt|nhu|giong|like|same as) (?:(?:hồi|đợt) )?(?:(?:ván|van) (?:trước|rồi|bữa|hổm|hôm(?! nay)|nãy(?! giờ)|vừa rồi|truoc|roi|bua)|bữa (?:hổm|trước)|hôm (?:trước|bữa)|lần trước|last (?:game|match|time))(?![\p{L}])/giu;
// where a line turns to today
const TODAY = '(?:ván này|van nay|giờ|gio|nên|nen|(?<!(?:ván|van|hôm|hom|bữa|bua|ngày|ngay|tối|toi|sáng|sang|đêm|dem) )nay|this (?:game|match|time)|now)(?![\\p{L}])';
const CLAUSES = new RegExp(`(?<=[,.;:!?…\\n])\\s*|(?<![\\p{L}])(?=${TODAY})`, 'iu');
const TURNS = new RegExp(`^${TODAY}`, 'iu');
/** "ván trước á," names the time and nothing else: the clause after it tells that story. */
const TIME_ONLY = /^(?:ừ|ờ|à|ủa|hồi|trong|ở|in|remember)?\s*(?:(?:ván|van) (?:trước|rồi|bữa|hổm|hôm|cũ|nãy|vừa rồi|vừa xong|truoc)|bữa (?:hổm|trước|nọ)|bua hom|hôm (?:trước|bữa)|(?:last|previous) (?:game|match|time))\s*(?:á|a|ấy|đó|thì|nha|ha|hả)?\s*[,.;:!?…]*$/iu;

/**
 * What a line says about this match: every clause about an earlier one taken out. A line with none is as typed.
 * ponytail: a clause that goes on with the old story without naming the time ("ván trước nó là sói, t nghi nó luôn")
 * is read as today's.
 */
export function presentPart(text: string, firstDay: boolean): string {
  if (!pastIn(text, firstDay)) return text;
  let story = false;
  return text
    .normalize('NFC')
    .replace(COMPARED, '')
    .split(CLAUSES)
    .filter((clause) => {
      const told = pastIn(clause, firstDay) || (story && !TURNS.test(clause));
      story = TIME_ONLY.test(clause.trim());
      return clause.trim() && !told;
    })
    .join(' ')
    .trim();
}

// words that charge, defend or claim
const A_CASE = /nghi|sói|soi|treo|vote|chốt|chot|gian|đáng ngờ|dang ngo|tin|bênh|dân|oan|tiên tri|im lặng|ít nói|sus|wolf|lynch|suspect|trust|innocent|seer|quiet|silent/iu;
/** A line that is only about an earlier match: nothing left in it charges, defends or claims anything today. */
export const oldTalkOnly = (text: string, firstDay: boolean): boolean => pastIn(text, firstDay) && !A_CASE.test(presentPart(text, firstDay));

/** How each line of a match's chat reads today, the day told apart by the game master's later announcements. */
export function presentChat<T extends { id?: string; text?: string; isSystem?: boolean }>(chat: readonly T[]): Map<T, string> {
  let dawns = 0;
  let later = false;
  const read = new Map<T, string>();
  for (const m of chat) {
    if (!m) continue;
    if (m.isSystem) {
      if (m.id?.startsWith('sys_dawn_')) dawns++;
      later ||= /(?:ngày|đêm|day|night) (?:[2-9]|\d\d)/i.test(m.text ?? '');
    } else read.set(m, presentPart(m.text ?? '', !later && dawns < 2));
  }
  return read;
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
