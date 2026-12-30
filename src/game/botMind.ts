// The head each bot keeps for a whole match: whom it suspects and why, its vote and the reason, what it remembers.
// Pure and shared by Solo (App) and Online (server). Every byte here is secret until game_over: it holds what the
// Seer saw, what the wolves did and what each bot really thinks.
import { HUNCHES } from './botVoice.ts';
import type { TableState } from './botTable.ts';
import type { Phase, RoleId } from '../types/game.ts';

/** A bot's line is ready and will appear in `ms`. */
export interface BotTyping {
  playerId: string;
  channel: 'main' | 'wolf' | 'ghost';
  ms: number;
}

/** One entry of "what it was thinking", in order, for the result screen. */
export interface BotThought {
  playerId: string;
  day: number;
  when: 'night' | 'dawn' | 'vote' | 'revote';
  think: string; // the bot's own words, one short sentence
  aboutId?: string; // who it is about
  said?: string; // what it said out loud around then
  at: number; // order inside the match
}

export interface BotSuspect {
  id: string;
  /** 1 (a feeling) to 5 (sure). */
  level: number;
  why: string;
}

export interface BotVoteReason {
  /** A player id, or ABSTAIN. */
  target: string;
  why: string;
  /** 1 (coin toss) to 5 (nothing will move it). 4 and 5 come only from the code, off a real event. */
  sure: number;
  /** Lines argued against this ballot that the bot took seriously. */
  pushes?: number;
}

/** A role claimed out loud in the village, pinned for the whole match. It may be a lie. */
export interface Claim {
  by: string;
  role: RoleId;
  day: number;
  /** A claimed Seer's checks. */
  wolves: string[];
  goods: string[];
  /** What the accused said back. */
  replies: Array<{ id: string; text: string }>;
}

type Death = { id: string; round: number; how?: string };

/** A claimed Seer bitten the very night after speaking: as good as proven. */
export const claimProven = (c: Claim, deaths: Death[]): boolean =>
  c.role === 'seer' && deaths.some((d) => d.id === c.by && d.how === 'night' && d.round === c.day + 1);

/**
 * What the pinned claims do to one head, at once and by temperament. Safe to run again: it is run after every new claim
 * and after every new head, so a model that forgot the claim cannot lose it.
 */
export function claimHead(
  mind: BotMind,
  botId: string,
  claims: Claim[],
  o: { living: string[]; deaths: Death[]; stubborn: boolean; name(id: string): string }
): void {
  const seers = claims.filter((c) => c.role === 'seer');
  const bump = (id: string, level: number, why: string) => {
    if (id === botId || !o.living.includes(id)) return;
    const had = mind.suspects.find((s) => s.id === id);
    if (had && had.level > level) return;
    mind.suspects = [{ id, level, why }, ...mind.suspects.filter((s) => s.id !== id)].sort((a, b) => b.level - a.level).slice(0, 3);
  };
  const clear = (id: string) => {
    mind.suspects = mind.suspects.filter((s) => s.id !== id);
  };
  for (const c of seers) {
    const proven = claimProven(c, o.deaths);
    const contested = seers.length > 1 && !proven;
    if (proven) c.goods.forEach(clear);
    for (const x of c.wolves) {
      if (botId === x) {
        bump(c.by, 4, `${o.name(c.by)} chỉ mặt t bậy bạ`);
        mind.mood = 'bị chỉ mặt, phải cãi';
      } else if (botId === c.by) bump(x, 5, 't soi ra');
      else if (proven) {
        mind.trusts = mind.trusts.filter((t) => t !== x);
        bump(x, 5, `${o.name(c.by)} soi ra nó rồi bị cắn luôn`);
      } else if (mind.trusts.includes(x)) bump(c.by, 2, `tự nhiên chỉ ${o.name(x)}`);
      else if (mind.eased?.includes(x)) continue;
      else bump(x, contested || o.stubborn ? 3 : 4, `${o.name(c.by)} nhận tiên tri chỉ mặt`);
    }
  }
}

export interface BotMind {
  day: number;
  suspects: BotSuspect[];
  trusts: string[];
  vote: BotVoteReason | null;
  plan?: string;
  mood?: string;
  /** What this bot wants to remember on later days ("Cyan bênh t ngày 1"). */
  memo: string[];
  /** First impressions drawn by the code at the start of the match: a feeling, never a fact. */
  hunches: Array<{ id: string; why: string }>;
  /** The honest private line that goes with this head (for a Wolf: the truth behind the act). */
  think?: string;
  /** Talked out of suspecting these: a claim alone does not put them back on top. */
  eased?: string[];
}

/** Stored with the match (Online: match state; Solo: the tab's snapshot). */
export interface BotMinds {
  /** Names this match (Solo; Online has its matchId). */
  id?: string;
  seq: number;
  minds: Record<string, BotMind>;
  thoughts: BotThought[];
  /** Who is about to talk or think again (botTable.ts). */
  table?: TableState;
}

const typingSubs = new Set<(e: BotTyping) => void>();
/** Solo: the screen listens for the bots typing (Online sends the same object as room:typing). */
export function onSoloTyping(fn: (e: BotTyping) => void): () => void {
  typingSubs.add(fn);
  return () => void typingSubs.delete(fn);
}
export const emitSoloTyping = (e: BotTyping): void => typingSubs.forEach((fn) => fn(e));

/** A head as a model (or the code) wrote it: every part optional. */
export interface HeadIn {
  suspects?: BotSuspect[];
  trusts?: string[];
  vote?: BotVoteReason | null;
  plan?: string;
  mood?: string;
  memo?: string;
  think?: string;
}

export const emptyMinds = (): BotMinds => ({ seq: 0, minds: {}, thoughts: [] });

export const emptyMind = (day = 1): BotMind => ({ day, suspects: [], trusts: [], vote: null, memo: [], hunches: [] });

export function mindOf(store: BotMinds, botId: string): BotMind {
  return (store.minds[botId] ??= emptyMind());
}

const THINK_MAX = 120;
/** The whole list travels with every room:state after the match, so it stays well under 40 KB. */
const THOUGHT_BYTES = 36_000;

export const oneLine = (s: unknown, max = THINK_MAX): string =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

function fit(store: BotMinds): void {
  let size = bytes(store.thoughts);
  while (size > THOUGHT_BYTES && store.thoughts.length > 1) {
    // second thoughts go first, the oldest of them: what a bot thought at dawn and at its vote tells the story
    let i = store.thoughts.findIndex((t) => t.when === 'revote');
    if (i < 0) i = 0;
    size -= bytes(store.thoughts[i]) + 1;
    store.thoughts.splice(i, 1);
  }
}

export function addThought(store: BotMinds, t: Omit<BotThought, 'at'>): void {
  const think = oneLine(t.think);
  if (!think && !t.said) return;
  store.thoughts.push({ ...t, think, ...(t.said ? { said: oneLine(t.said) } : {}), at: ++store.seq });
  fit(store);
}

/** A line said out loud goes next to what the bot was thinking then. */
export function noteSaid(store: BotMinds, botId: string, day: number, when: BotThought['when'], said: string): void {
  const last = [...store.thoughts].reverse().find((t) => t.playerId === botId);
  if (last && last.day === day && !last.said) {
    last.said = oneLine(said);
    fit(store);
  } else addThought(store, { playerId: botId, day, when, think: store.minds[botId]?.think ?? '', said });
}

/** The result screen's data, in both modes: nothing at all before the match is over. */
export function thoughtsForResult(store: BotMinds | null | undefined, phase: Phase): BotThought[] | undefined {
  return phase === 'game_over' && store?.thoughts.length ? store.thoughts : undefined;
}

/** Takes a new head over the old one, part by part: a missing field keeps what the bot already held. */
export function applyHead(mind: BotMind, day: number, head: HeadIn, living: string[]): void {
  mind.day = day;
  const ok = (id: string) => living.includes(id);
  if (head.suspects?.length) {
    mind.suspects = head.suspects
      .filter((s, i, all) => ok(s.id) && all.findIndex((x) => x.id === s.id) === i)
      .slice(0, 3)
      .map((s) => ({ id: s.id, level: Math.max(1, Math.min(5, Math.round(s.level) || 2)), why: oneLine(s.why, 100) }));
  }
  if (head.trusts) mind.trusts = head.trusts.filter(ok).slice(0, 2);
  if (head.vote !== undefined) mind.vote = head.vote;
  if (head.plan) mind.plan = oneLine(head.plan, 80);
  if (head.mood) mind.mood = oneLine(head.mood, 40);
  if (head.memo) {
    const line = oneLine(head.memo, 80);
    if (line && !mind.memo.includes(line)) mind.memo = [...mind.memo, line].slice(-4);
  }
  if (head.think) mind.think = oneLine(head.think);
}

/**
 * First impressions, drawn by the code: every seat gets about as many as any other, so nobody (the person at seat 1
 * included) is the natural first suspect.
 */
export function drawHunches(store: BotMinds, bots: string[], seats: string[], rng: () => number = Math.random): void {
  const deck: string[] = [];
  const shuffled = <T,>(a: T[]): T[] => {
    const out = [...a];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1)) % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const draw = (self: string, taken: string[]): string | undefined => {
    if (!deck.some((id) => id !== self && !taken.includes(id))) deck.push(...shuffled(seats));
    const i = deck.findIndex((id) => id !== self && !taken.includes(id));
    return i < 0 ? undefined : deck.splice(i, 1)[0];
  };
  for (const bot of shuffled(bots)) {
    const mind = mindOf(store, bot);
    if (mind.hunches.length) continue;
    for (let n = rng() < 0.4 ? 2 : 1; n > 0; n--) {
      const id = draw(bot, mind.hunches.map((h) => h.id));
      if (id) mind.hunches.push({ id, why: HUNCHES[Math.floor(rng() * HUNCHES.length) % HUNCHES.length][0] });
    }
  }
}
