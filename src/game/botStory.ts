// What the result screen shows of the bots' heads: which line leads, who is read first, night by night.
// Pure. The thoughts are model-written text that crossed the network: everything is checked before it is drawn.
import type { Language, Player, RoleId } from '../types/game.ts';
import { namedSeats } from './autoGM.ts';
import { mentionsName, plainName } from './botAi.ts';
import type { BotThought } from './botMind.ts';
import type { MatchStory } from './matchStory.ts';
import { ROLES } from './roles.ts';

/** As long as a thought is kept (THINK_MAX in botMind.ts): cut shorter here, the sheet ends it in the middle of a word. */
const TEXT_MAX = 240;
const WHEN = new Set<BotThought['when']>(['night', 'dawn', 'vote', 'revote']);

type Seated = Pick<Player, 'id' | 'name' | 'roleId'>;
export interface MindTable {
  thoughts: BotThought[];
  players: readonly Seated[];
  story?: MatchStory | null;
  meId: string;
}

const line = (v: unknown): string =>
  typeof v === 'string'
    ? // eslint-disable-next-line no-control-regex
      v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX)
    : '';

/**
 * Only whole entries about people at this table, oldest first. Anything else is dropped, never repaired into a story.
 * An English screen reads `thinkEn` / `saidEn` where the entry has them.
 */
export function cleanThoughts(raw: unknown, players: readonly Seated[], lang: Language = 'vi'): BotThought[] {
  if (!Array.isArray(raw)) return [];
  const seats = new Set(players.map((p) => p.id));
  const out: BotThought[] = [];
  for (const t of raw as Array<Record<string, unknown> | null>) {
    if (!t || typeof t !== 'object') continue;
    const { playerId, day, when, at } = t as unknown as BotThought;
    if (typeof playerId !== 'string' || !seats.has(playerId) || !WHEN.has(when)) continue;
    if (!Number.isInteger(day) || day < 1 || day > 99 || !Number.isFinite(at)) continue;
    const think = (lang === 'en' && line(t.thinkEn)) || line(t.think);
    const said = (lang === 'en' && line(t.saidEn)) || line(t.said);
    // a ballot with nothing thought or said is filed as an empty string on purpose: broken data is not that
    if (!think && !said && !((when === 'vote' || when === 'revote') && t.think === '')) continue;
    const about = typeof t.aboutId === 'string' && seats.has(t.aboutId) ? t.aboutId : undefined;
    // the stamp is read off the Vietnamese words, whatever language is on screen
    const vi = lang === 'en' ? { vi: { think: line(t.think), said: line(t.said) } } : {};
    out.push({ playerId, day, when, think, at, ...(about ? { aboutId: about } : {}), ...(said ? { said } : {}), ...vi });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The role at that moment (the Cursed only after the bite, a Doppelgänger only after inheriting). */
function roleThen(t: BotThought, { players, story }: MindTable): RoleId | undefined {
  const seat = players.findIndex((p) => p.id === t.playerId);
  const then = story?.ch?.find((c) => c.k === (t.when === 'night' ? 'night' : 'day') && c.r === t.day)?.roles?.[seat];
  return then && then in ROLES ? then : players[seat]?.roleId;
}
function wolfThen(t: BotThought, table: MindTable): boolean {
  const role = roleThen(t, table);
  return Boolean(role && ROLES[role]?.faction === 'werewolf');
}

// What makes a line an act is the thought beside it saying the opposite, not the seat being a Wolf: stamped on every
// Wolf line the mark says nothing. Read off the words, so a miss only means an unstamped line.
const word = (re: string) => new RegExp(`(?<![\\p{L}])(?:${re})(?![\\p{L}])`, 'iu');
const SELF = '(?:t|tui|tớ|mình|tao|em)';
/** Says it is nobody special, did nothing, or saw nothing. */
const DENIES = word(
  `${SELF}\\s+(?:chỉ\\s+)?(?:là\\s+)?dân|${SELF}\\s+(?:có|đã)\\s+(?:làm|nghi|khai|đảo|vote|giấu|nhớ)[^,.?!]*đâu|${SELF}\\s+(?:đâu|chả|chẳng|không|k)\\s+(?:có|phải|giấu|vote|nghi)|đâu phải ${SELF}|sao lại ${SELF}|oan (?:quá|${SELF})|đừng đổ oan|ai (?:thấy|biết) gì đâu`
);
const ACCUSES = word('nghi|sói|treo|dồn|cấn|lạ|gian|đáng ngờ|vote|khó hiểu|né|đa nghi|gắt');
const SPARES = word('đừng (?:treo|nghi|dồn|vote)|ổn|tin được|đáng tin|hiền|có lý(?!\\s+do)|nói đúng|đúng mà|có làm gì đâu|bênh');
const PUSHES = word('đẩy|treo|cắn|dồn|kéo|chĩa|loại|xử|hạ|đổ|lùa|ép|vote');
const GLAD = word('khoái|mừng|sướng|vui|hên|đỡ');
const MOURNS = word('tiếc|thương|tội (?:ghê|quá|nghiệp)|buồn (?:ghê|quá)');
/** The line is there for show, or to take the eyes off somebody else. */
const SHIFTS = word('nhìn đi chỗ khác|thay chỗ|yên thân|khỏi bị|khỏi mình|gánh|chịu thay|đỡ cho|dời nghi|lái (?:qua|sang)|mượn cớ|cho có|cho đẹp|chưa có bằng chứng');
/** The thought calls its own line a performance (at the head of a clause: "Kiệt làm bộ" is about Kiệt). */
const PRETENDS = /(?:^|[,.;:!?]\s*)(?:làm bộ|giả bộ|giả vờ|diễn)(?![\p{L}])/iu;

/** Whether what it said goes against what it thought: a denial, sparing whom it means to push, or a decoy. */
export function contrary(said: string, think: string, others: string[], secret: boolean, pack: string[] = []): boolean {
  if (secret && (DENIES.test(said) || PRETENDS.test(think))) return true;
  const about = (text: string) => new Set(namedSeats(text, others).seats);
  const spoken = about(said);
  // what the thought wants pushed: a name in a clause with a pushing word, or "nó" right after the name
  const pushed = new Set<number>();
  let last: number[] = [];
  for (const clause of think.split(/[,.;:!?]+/)) {
    const named = [...about(clause)];
    if (PUSHES.test(clause) && !/(?<![\p{L}])đừng(?![\p{L}])/iu.test(clause)) for (const s of named.length ? named : /(?<![\p{L}])(?:nó|ổng|bả)(?![\p{L}])/iu.test(clause) ? last : []) pushed.add(s);
    if (named.length) last = named;
  }
  const spares = SPARES.test(said);
  if (spares && [...spoken].some((s) => pushed.has(s))) return true;
  // sorry out loud, pleased or already plotting inside
  if (secret && MOURNS.test(said) && (GLAD.test(think) || SHIFTS.test(think) || pushed.size > 0)) return true;
  if (!secret || !ACCUSES.test(said) || spares || !spoken.size) return false;
  // points at one so that another goes unseen: the line pushes an outsider while the thought minds a packmate
  const mates = new Set(others.flatMap((name, i) => (pack.includes(name) ? [i] : [])));
  const decoy = [...spoken].some((s) => !mates.has(s) && pushed.has(s)) && [...about(think)].some((s) => mates.has(s) && !spoken.has(s));
  return decoy || SHIFTS.test(think);
}

const BITTEN = {
  vi: { dead: 'chết', heal: 'được cứu', turn: 'hóa Sói', elder: 'không chết' },
  en: { dead: 'died', heal: 'saved', turn: 'turned', elder: 'survived' },
} as const;

/**
 * What a night or day came to, in a few words beside its label: whom the pack bit and what came of it, whom the village
 * hanged. `dead`: who else went out of the game then. `own`: whose page it is, never named as hanged on it. Game over
 * only: the story holds every secret.
 */
export function chapterNote(table: MindTable, k: 'night' | 'day', day: number, lang: Language, own?: string): { note: string; dead: string[] } {
  const ev = table.story?.ch?.find((c) => c.k === k && c.r === day)?.ev ?? [];
  const name = (seat: number) => (table.players[seat] ? plainName(table.players[seat].name) : '');
  const told = new Set<number>();
  const parts = ev.flatMap((e) => {
    if (e.t === 'bite' && name(e.to) && (e.out === 'guard' || e.out in BITTEN.vi)) {
      if (e.out === 'dead') told.add(e.to);
      // the bodyguard's save reads as a miss
      if (e.out === 'guard') return [`${lang === 'vi' ? 'cắn hụt' : 'failed to bite'} ${name(e.to)}`];
      return [`${lang === 'vi' ? 'cắn' : 'bit'} ${name(e.to)}, ${BITTEN[lang][e.out]}`];
    }
    if (e.t === 'lynch' && name(e.to)) {
      told.add(e.to);
      if (table.players[e.to].id === own) return [lang === 'vi' ? 'bị treo' : 'hanged'];
      return [`${lang === 'vi' ? 'treo' : 'hanged'} ${name(e.to)}`];
    }
    return e.t === 'spared' ? [lang === 'vi' ? 'không treo ai' : 'nobody hanged'] : [];
  });
  const out = ev.flatMap((e) => (e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : []));
  return { note: parts.join(' · '), dead: [...new Set(out)].filter((s) => !told.has(s)).map(name).filter(Boolean) };
}

/** A spoken line beside a thought that says otherwise: the thing worth seeing. */
export function twoFaced(t: BotThought, table: MindTable): boolean {
  if (!t.said || !t.think) return false;
  const { said, think } = (t as BotThought & { vi?: { said: string; think: string } }).vi ?? t;
  const wolf = wolfThen(t, table);
  const others = table.players.filter((p) => p.id !== t.playerId).map((p) => plainName(p.name));
  const pack = wolf ? table.players.filter((p) => p.id !== t.playerId && ROLES[p.roleId]?.faction === 'werewolf').map((p) => plainName(p.name)) : [];
  return contrary(said!, think, others, roleThen(t, table) !== 'villager', pack);
}

/** Spoke of somebody by name, and not the one it was thinking about. */
const pointsElsewhere = (t: BotThought, { players }: MindTable): boolean =>
  Boolean(
    t.said &&
      t.aboutId &&
      !players.some((p) => p.id === t.aboutId && mentionsName(t.said!, plainName(p.name))) &&
      players.some((p) => p.id !== t.playerId && mentionsName(t.said!, plainName(p.name)))
  );

/** The one thought that leads on the result screen: a Wolf's about me, then words and thought that disagree. */
export function teaserThought(table: MindTable): BotThought | null {
  const score = (t: BotThought) => {
    // a Wolf's act outranks another secret role's
    const rank = t.aboutId === table.meId && wolfThen(t, table) ? 6 : twoFaced(t, table) ? (wolfThen(t, table) ? 5 : 4) : pointsElsewhere(t, table) ? 3 : t.aboutId === table.meId ? 2 : 1;
    // among equals, one that reads whole on a phone
    return rank * 10 + (t.think.length >= 12 && t.think.length <= 70 ? 1 : 0);
  };
  let best: BotThought | null = null;
  for (const t of table.thoughts) if (t.think && t.playerId !== table.meId && (!best || score(t) >= score(best))) best = t;
  return best;
}

/** Bots with something to read, the most worth reading first. */
export function readingOrder(table: MindTable): string[] {
  const { thoughts, players, story, meId } = table;
  const mine = players.findIndex((p) => p.id === meId);
  const votedMe = (id: string) => {
    const seat = players.findIndex((p) => p.id === id);
    return (
      Boolean(story?.ch?.some((c) => c.votes?.some(([from, to]) => from === seat && to === mine && mine >= 0))) ||
      thoughts.some((t) => t.playerId === id && (t.when === 'vote' || t.when === 'revote') && t.aboutId === meId)
    );
  };
  const tier = (id: string) => {
    const own = thoughts.filter((t) => t.playerId === id);
    if (own.some((t) => t.aboutId === meId && wolfThen(t, table))) return 0;
    if (votedMe(id)) return 1;
    if (own.some((t) => wolfThen(t, table))) return 2;
    return own.some((t) => t.aboutId === meId) ? 3 : 4;
  };
  return players
    .map((p, seat) => ({ id: p.id, seat }))
    .filter(({ id }) => id !== meId && thoughts.some((t) => t.playerId === id))
    .map((p) => ({ ...p, tier: tier(p.id) }))
    .sort((a, b) => a.tier - b.tier || a.seat - b.seat)
    .map((p) => p.id);
}

export interface Chapter {
  k: 'night' | 'day';
  day: number;
  items: BotThought[];
}

/** What a ballot entry did, against the ones before it that day: nothing to say for a thought that is no ballot. */
export function ballot(items: readonly BotThought[], i: number): 'vote' | 'still' | 'switch' | 'blank' | null {
  const t = items[i];
  if (t.when !== 'vote' && t.when !== 'revote') return null;
  if (!t.aboutId) return 'blank';
  if (t.when === 'vote') return 'vote';
  // a blank ballot names nobody, and coming back from it is a switch too
  const before = items.slice(0, i).reverse().find((x) => x.when === 'vote' || x.when === 'revote');
  return before?.aboutId === t.aboutId ? 'still' : 'switch';
}

/** One bot's thoughts as night 1, day 1, night 2, ... */
export function chaptersOf(thoughts: readonly BotThought[], playerId: string): Chapter[] {
  const out: Chapter[] = [];
  const order = (t: BotThought) => t.day * 2 + (t.when === 'night' ? 0 : 1);
  for (const t of thoughts.filter((x) => x.playerId === playerId).sort((a, b) => order(a) - order(b) || a.at - b.at)) {
    const k = t.when === 'night' ? 'night' : 'day';
    const last = out[out.length - 1];
    if (last && last.k === k && last.day === t.day) last.items.push(t);
    else out.push({ k, day: t.day, items: [t] });
  }
  return out;
}
