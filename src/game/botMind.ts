// The head each bot keeps for a whole match: whom it suspects and why, its vote and the reason, what it remembers.
// Pure and shared by Solo (App) and Online (server). Every byte here is secret until game_over: it holds what the
// Seer saw, what the wolves did and what each bot really thinks.
import type { Phase } from '../types/game.ts';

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
  /** 1 (coin toss) to 5 (nothing will move it). */
  sure: number;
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
}

/** Stored with the match (Online: match state; Solo: the tab's snapshot). */
export interface BotMinds {
  seq: number;
  minds: Record<string, BotMind>;
  thoughts: BotThought[];
}

export const emptyMinds = (): BotMinds => ({ seq: 0, minds: {}, thoughts: [] });

export const emptyMind = (day = 1): BotMind => ({ day, suspects: [], trusts: [], vote: null, memo: [], hunches: [] });

export function mindOf(store: BotMinds, botId: string): BotMind {
  return (store.minds[botId] ??= emptyMind());
}

const THINK_MAX = 200;
/** A long match cannot grow the saved state without end. */
const THOUGHTS_MAX = 400;

const oneLine = (s: unknown, max = THINK_MAX): string =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export function addThought(store: BotMinds, t: Omit<BotThought, 'at'>): void {
  const think = oneLine(t.think);
  if (!think && !t.said) return;
  store.thoughts.push({ ...t, think, at: ++store.seq });
  if (store.thoughts.length > THOUGHTS_MAX) store.thoughts.splice(0, store.thoughts.length - THOUGHTS_MAX);
}

/** A line said out loud goes next to what the bot was thinking then. */
export function noteSaid(store: BotMinds, botId: string, day: number, when: BotThought['when'], said: string): void {
  const last = [...store.thoughts].reverse().find((t) => t.playerId === botId);
  if (last && last.day === day && !last.said) last.said = oneLine(said);
  else addThought(store, { playerId: botId, day, when, think: store.minds[botId]?.think ?? '', said: oneLine(said) });
}

/** The result screen's data, in both modes: nothing at all before the match is over. */
export function thoughtsForResult(store: BotMinds | null | undefined, phase: Phase): BotThought[] | undefined {
  return phase === 'game_over' && store?.thoughts.length ? store.thoughts : undefined;
}
