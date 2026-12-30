// What the result screen shows of the bots' heads: which line leads, who is read first, night by night.
// Pure. The thoughts are model-written text that crossed the network: everything is checked before it is drawn.
import type { Language, Player, RoleId } from '../types/game.ts';
import { mentionsName, plainName } from './botAi.ts';
import type { BotThought } from './botMind.ts';
import type { MatchStory } from './matchStory.ts';
import { ROLES } from './roles.ts';

const TEXT_MAX = 200;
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
    if (!think && !said) continue;
    const about = typeof t.aboutId === 'string' && seats.has(t.aboutId) ? t.aboutId : undefined;
    out.push({ playerId, day, when, think, at, ...(about ? { aboutId: about } : {}), ...(said ? { said } : {}) });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A Wolf at that moment (the Cursed only after the bite, a Doppelgänger only after inheriting). */
function wolfThen(t: BotThought, { players, story }: MindTable): boolean {
  const seat = players.findIndex((p) => p.id === t.playerId);
  const then = story?.ch?.find((c) => c.k === (t.when === 'night' ? 'night' : 'day') && c.r === t.day)?.roles?.[seat];
  const role: RoleId | undefined = then && then in ROLES ? then : players[seat]?.roleId;
  return Boolean(role && ROLES[role]?.faction === 'werewolf');
}

/** A Wolf's spoken line is an act: beside what it really thought, it is the thing worth seeing. */
export const twoFaced = (t: BotThought, table: MindTable): boolean => Boolean(t.said && t.think && wolfThen(t, table));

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
    const rank = t.aboutId === table.meId && wolfThen(t, table) ? 5 : twoFaced(t, table) ? 4 : pointsElsewhere(t, table) ? 3 : t.aboutId === table.meId ? 2 : 1;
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
export function ballot(items: readonly BotThought[], i: number): 'vote' | 'still' | 'switch' | null {
  const t = items[i];
  if ((t.when !== 'vote' && t.when !== 'revote') || !t.aboutId) return null;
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
