// A table over twelve seats cannot ask the model for everybody: ten a day are asked, chosen by what everybody can see,
// and the match's cap is handed out a day at a time. A smaller table goes the same way when its cap is short of what a
// match asks for. Nothing here reads a role.
import { isPlayerAwakeForNightStep, namedSeats, type NightStepKey } from './autoGM.ts';
import type { BotAiView } from './botAi.ts';
import type { BotMind } from './botMind.ts';
import type { TableState } from './botTable.ts';
import type { AskFor } from './botRun.ts';
import type { Player } from '../types/game.ts';

export const isBigTable = (seats: number): boolean => seats > 12;
/**
 * Whether a match's cap has to be handed out a day at a time. 8 to 12 seats ask for 87 to 240 calls a match (measured
 * on played ones), so from 250 up they are left to the old ranking; smaller tables need less. 0 = no cap.
 */
export const shortOf = (cap: number, seats: number): boolean => cap > 0 && (isBigTable(seats) || cap < Math.min(250, 30 * seats));
/**
 * The rank a call really has when the cap is short. Whoever waits on a person ranks with the person, their arguments
 * included; a bot answering or fending off bots is only sway between bots.
 */
export function rankOf(what: AskFor, view: BotAiView, person: boolean | undefined, people: ReadonlySet<string>): AskFor {
  const mine = (name?: string) => Boolean(name && people.has(name));
  if (person || view.args?.some((a) => mine(a.from)) || mine(view.say?.from) || mine(view.hitBy?.from)) return 'owed';
  if (what !== 'owed') return what;
  const bots = view.replyTo?.bot || (view.defend && !view.defend.by.some(mine)) || (view.event?.t === 'accused' && !mine(view.event.by));
  return bots ? 'rethink' : what;
}
/**
 * Whom a night step shared by several bots asks. On a big table the turn goes round the pack, so every Wolf leaves a
 * thought for the result screen; the answer still moves the whole pack, so nobody outside sees who was asked.
 */
export const nightAsker = <T>(actors: T[], round: number, seats: number): T | undefined => actors[isBigTable(seats) ? (round - 1) % actors.length : 0];
/** The one bot asked for a shared night step. The question asked ahead and the step itself both take it from here. */
export const nightBot = (players: Player[], step: NightStepKey, round: number): Player | undefined => {
  // which of the pack is asked goes round with the nights, at a table of any size
  const actors = players.filter((p) => p.isBot && isPlayerAwakeForNightStep(p, step, round));
  return actors[(round - 1) % actors.length];
};
/** Bots a day that get a ballot from the model. */
export const ASKERS = 10;
/**
 * Bots that get a morning thought from the model (day 1 costs none). The morning is asked while the day's share is
 * still whole, so every thought is a line the day does not get: with ten of them a real table of twenty read 38 to 48%
 * ready-made lines while a third of the cap was never spent.
 */
export const MORNING_ASKERS = 5;
/** About what one day of a big table costs: night moves, ballots, a dozen lines. */
const DAY_CALLS = 24;
/** Kept for a person's question and claims on every day still to come. */
const OWED_A_DAY = 4;

const hash = (s: string): number => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h ^ (h >>> 13)) >>> 0;
};

/**
 * The days a cap is planned over, how many ballots a day the model is asked for, and what is held for days past the
 * plan. A cap that cannot pay for every day the table may last asks for eight ballots, so later days still talk.
 */
function plan(cap: number, seats: number): { days: number; ballots: number; tail: number } {
  // a small table's matches mostly end a day before two seats a day would have emptied it: planned over one day more,
  // a third of a short allowance was still unspent at the result. Everybody is asked while there are calls.
  if (!isBigTable(seats)) return { days: Math.max(1, Math.ceil((seats - 2) / 2) - 1), ballots: seats, tail: 8 };
  // played tables of twenty ended on days 2, 6, 7 and 9: planning further would starve every day to feed days that
  // rarely come
  const full = Math.min(6, Math.ceil((seats - 2) / 2));
  const days = Math.max(1, Math.min(full, Math.floor(cap / DAY_CALLS)));
  // a match can outlast the plan (tied votes, saves): a whole small day is kept for it, less when the cap is tight
  return days < full ? { days, ballots: 8, tail: 6 } : { days, ballots: ASKERS, tail: 24 };
}
/** Calls not to be touched today because later days need them. */
const later = (cap: number, seats: number, day: number): number => {
  const p = plan(cap, seats);
  return day <= p.days ? OWED_A_DAY * (p.days - day) + p.tail : 0;
};

/**
 * How many of the match's calls may be spent by now for a rank. Day 1 is worth a day and a half (it is when a person
 * stays or leaves) and what a day does not spend stays for the next. What gives way first at a small table short of
 * calls: bots talking among themselves, private thought, sway between bots, first ballots, and last a person's answers
 * and claims. A big table drops private thought before talk: the other way round it read far more ready-made lines
 * (20 seats, cap 360: 28% against 17%).
 */
export function dayLimit(o: { cap: number; seats: number; day: number; what: AskFor; ballotsDue: number }): number {
  if (o.what === 'owed') return o.cap - later(o.cap, o.seats, o.day);
  const p = plan(o.cap, o.seats);
  const last = o.day >= p.days;
  const byNow = last ? o.cap - later(o.cap, o.seats, o.day) : Math.floor(((o.cap - p.tail) / (p.days + 0.5)) * (o.day + 0.5));
  const chatter = isBigTable(o.seats) ? (last ? 8 : 5) : 12;
  const above = o.what === 'rethink' ? 2 : o.what === 'chatter' ? chatter : isBigTable(o.seats) ? 14 : 8;
  return byNow - Math.min(o.ballotsDue, p.ballots) - above;
}

/** Ballots the model is asked for today. */
export const ballotAsks = (cap: number, seats: number, day: number, spent: number): number =>
  Math.max(0, Math.min(plan(cap, seats).ballots, cap - spent - later(cap, seats, day) - (isBigTable(seats) ? 0 : OWED_A_DAY)));

export interface Room {
  matchKey: string;
  day: number;
  seats: Array<{ id: string; name: string; alive: boolean; bot: boolean }>;
  votes: Array<{ voterId: string; targetId: string }>;
  chat: Array<{ senderId: string; text: string }>;
  table: TableState;
}

/**
 * Today's askers, fixed at the first look: whoever is being voted, was just named, has talked a lot or claimed a role,
 * and lots for the rest. The lots are drawn from the match, day and seat, so no role can move them.
 */
export function askers(r: Room, kind: 'vote' | 'think', max = ASKERS): string[] {
  const had = r.table.picked?.[kind];
  if (had && had.day === r.day) return had.ids;
  const bots = r.seats.filter((s) => s.bot && s.alive);
  const score = new Map(bots.map((s) => [s.id, 0]));
  const add = (id: string, n: number) => score.has(id) && score.set(id, score.get(id)! + n);
  // today's ballots; in the morning, the ones from before
  if (r.votes.length) for (const v of r.votes) add(v.targetId, 4);
  else for (const [, at] of (r.table.cast ?? []).slice(-r.seats.length)) add(at, 2);
  const names = r.seats.map((s) => s.name);
  for (const line of r.chat.slice(-8)) for (const i of namedSeats(line.text, names).seats) if (r.seats[i].id !== line.senderId) add(r.seats[i].id, 3);
  for (const s of bots) add(s.id, Math.min(3, r.table.today?.[s.id] ?? 0));
  for (const c of r.table.claims) add(c.by, 5);
  const lot = (id: string) => hash(`${r.matchKey}:${r.day}:${kind}:${id}`);
  const ids = bots.map((s) => s.id).sort((a, b) => score.get(b)! - score.get(a)! || lot(a) - lot(b)).slice(0, max);
  (r.table.picked ??= {})[kind] = { day: r.day, ids };
  return ids;
}

/** Whether this bot was left out of today's ballot asks: it then votes its own head and keeps quiet while the vote runs. */
export const leftOut = (table: TableState, day: number, botId: string): boolean => table.picked?.vote?.day === day && !table.picked.vote.ids.includes(botId);

/** The ballot of a bot nobody asks: the name it doubts most. `off`: whom it never votes. */
export function headBallot(mind: BotMind | undefined, me: string, alive: string[], off: string[] = []): string | undefined {
  if (!mind) return;
  // (between two claimed Seers, not the one it believes either)
  const may = (id: string) => id !== me && alive.includes(id) && !off.includes(id) && !mind.holds?.[id] && id !== mind.side?.by;
  return [...[...mind.suspects].sort((a, b) => b.level - a.level), ...mind.hunches].find((x) => may(x.id))?.id;
}
