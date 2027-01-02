// The head each bot keeps for a whole match: whom it suspects and why, its vote and the reason, what it remembers.
// Pure and shared by Solo (App) and Online (server). Every byte here is secret until game_over: it holds what the
// Seer saw, what the wolves did and what each bot really thinks.
import { HUNCHES } from './botVoice.ts';
import type { TableState, Why } from './botTable.ts';
import type { DayState } from './botDay.ts';
import type { PastMemory } from './oldFriends.ts';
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
  /** The same two for an English screen, where somebody at the table reads English. */
  thinkEn?: string;
  saidEn?: string;
  at: number; // order inside the match
}

export interface BotSuspect {
  id: string;
  /** 1 (a feeling) to 5 (sure). */
  level: number;
  why: string;
  /** Put there by a role claim alone: worked out again each time, and no ground for choosing between claimers. */
  claim?: true;
}

export interface BotVoteReason {
  /** A player id, or ABSTAIN. */
  target: string;
  why: string;
  /** 1 (coin toss) to 5 (nothing will move it). 4 and 5 come only from the code, off a real event. */
  sure: number;
  /** Lines already heard (the same words again move nobody). */
  lines?: string[];
  /** Who has already pushed it which way this vote ("name:xin"). */
  pushed?: string[];
  /** How far arguments and pleas have shaken it (0-1), and how firm it happens to be: it goes when doubt passes that. */
  doubt?: number;
  hold?: number;
  /** Its reason has been said aloud: it is not read out a second time. */
  told?: boolean;
}

/** A role claimed out loud in the village, pinned for the whole match. It may be a lie. */
export interface Claim {
  by: string;
  role: RoleId;
  day: number;
  /** The last later day the claimer spoke to it again, and the later days of checks reported after `day`. */
  said?: number;
  on?: Record<string, number>;
  /** A claimed Seer's checks. */
  wolves: string[];
  goods: string[];
  /** What the accused said back. */
  replies: Array<{ id: string; text: string }>;
  /** The claimer's own lines that said it, newest last, as typed in the village chat. */
  lines?: string[];
  /** Which night each check was, where it is known: day 1 can only be night 1, later only as the line said. */
  night?: Record<string, number>;
  /** Somebody has spoken of the claimer since; and what it said after that, newest last. */
  asked?: boolean;
  more?: string[];
}

type Death = { id: string; round: number; how?: string };

/** A claimed Seer bitten the very night after speaking: as good as proven. */
export const claimProven = (c: Claim, deaths: Death[]): boolean =>
  c.role === 'seer' && deaths.some((d) => d.id === c.by && d.how === 'night' && d.round === (c.said ?? c.day) + 1);

/** The one unanswered Seer claim this head believes about `target`: a ballot resting on it needs far more than a plea. */
export function nailedBy(claims: Claim[], mind: Pick<BotMind, 'suspects' | 'trusts'>, botId: string, target: string): Claim | undefined {
  const seers = claims.filter((c) => c.role === 'seer');
  if (new Set(seers.map((c) => c.by)).size !== 1) return undefined;
  const claim = seers.find((c) => c.by !== botId && c.wolves.includes(target));
  // a bot that trusts the accused or doubts the claimant keeps its own view
  if (!claim || mind.trusts.includes(target) || mind.suspects.some((x) => x.id === claim.by)) return undefined;
  return (mind.suspects.find((x) => x.id === target)?.level ?? 0) >= 3 ? claim : undefined;
}

/** The chance a ballot is let go on hearing one new line of each kind, by temperament. */
const SWAY = {
  ly: { easy: 0.8, normal: 0.45, stubborn: 0.22 },
  xin: { easy: 0.65, normal: 0.26, stubborn: 0.07 },
} as const;

/** Something did happen behind the ballot: it gives way less than one on a feeling (and less the surer it is). */
const BACKED = 0.8;

/** The same on a clock too short to be worn down: likelier, and still not certain. */
const QUICK_SWAY = {
  ly: { easy: 0.9, normal: 0.7, stubborn: 0.4 },
  xin: { easy: 0.85, normal: 0.6, stubborn: 0.2 },
} as const;

/**
 * Whether what was just heard makes this bot let go. An argument or a plea adds to its doubt; it lets go once the doubt
 * passes how firm it happens to be today, so bots of one temperament leave at different moments. A question, an insult
 * or small talk weighs nothing, and neither do the same words twice. `hit`: the argument knocks down this bot's own
 * reason (unset: it hit nobody's in particular).
 * ponytail: the rates are fitted to the target table (31/12); tune here and measure with cham/ep.sh.
 */
export function sway(vote: BotVoteReason, texts: string[], kind: string | undefined, lay: keyof typeof SWAY.ly, rng: () => number, hit?: boolean, quick?: boolean, from?: string, on?: 'hunch' | 'fact'): boolean {
  const said = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const fresh = [...new Set(texts.map(said))].filter((x) => x && !vote.lines?.includes(x));
  const before = new Set((vote.lines ?? []).flatMap((x) => x.split(' ')));
  vote.lines = [...(vote.lines ?? []), ...fresh].slice(-20);
  if (!fresh.length || (kind !== 'ly' && kind !== 'xin')) return false;
  // pleading again, or saying the same case again, wears thinner; a reason not heard yet counts in full
  const push = from === undefined ? undefined : `${from}:${kind}`;
  const worn = push !== undefined && vote.pushed?.includes(push) && !(kind === 'ly' && fresh.some((x) => x.split(' ').filter((w) => !before.has(w)).length * 2 > x.split(' ').length));
  if (push !== undefined) vote.pushed = [...new Set([...(vote.pushed ?? []), push])];
  // (the model says how sure it is, but a hunch it is sure of is still a hunch)
  const firm = on === 'hunch' ? 0.75 : (vote.sure >= 4 ? 0.4 : vote.sure === 3 ? 0.7 : 1) * (on === 'fact' ? BACKED : 1);
  const aimed = hit === undefined ? 1 : hit ? 1.2 : 0.85;
  vote.doubt = 1 - (1 - (vote.doubt ?? 0)) * (1 - Math.min(0.95, (quick ? QUICK_SWAY : SWAY)[kind][lay] * firm * aimed) * (worn ? 0.5 : 1));
  vote.hold ??= rng();
  return vote.doubt > vote.hold;
}

/** A number under 100 that a seat keeps for one question: drawn without looking at any role. */
const lot = (key: string): number => {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 100;
};

/**
 * A packmate the village is hanging with or without this wolf: it may then vote along and look like anybody. Certain
 * means every ballot still out, this wolf's too, could go to any other pile (the blank included) and it would still
 * lead. Not every time, and never its love.
 */
export function doomedMate(
  o: { me: string; round: number; pack?: string[]; lover?: string | null; votes: Array<{ voterId: string; targetId: string }>; mayorId?: string | null; living: number }
): string | undefined {
  if (!o.pack) return;
  const weight = (id: string) => (id === o.mayorId ? 2 : 1);
  const cast = o.votes.filter((v) => v.voterId !== o.me && v.targetId);
  // a mayor yet to vote brings two
  const out = Math.max(0, o.living - 1 - cast.length) + (o.mayorId && o.mayorId !== o.me && !cast.some((v) => v.voterId === o.mayorId) ? 1 : 0);
  const tally = new Map<string, number>();
  for (const v of cast) tally.set(v.targetId, (tally.get(v.targetId) ?? 0) + weight(v.voterId));
  return o.pack.find((x) => {
    const n = tally.get(x) ?? 0;
    return x !== o.me && x !== o.lover && n > out + weight(o.me) && [...tally].every(([t, m]) => t === x || n > m + out + weight(o.me)) && lot(`bus:${o.me}:${o.round}:${x}`) < 45;
  });
}

/**
 * Not everybody takes a lone claim's word: somebody who trusts the accused, doubts the claimer or is stubborn often
 * will not vote them, and now and then anybody. Decided once a day per name, for every role alike.
 */
function holdsOut(mind: BotMind, key: string, x: string, claimer: string, stubborn: boolean): boolean {
  const wary = stubborn || mind.trusts.includes(x) || mind.suspects.some((s) => s.id === claimer);
  return ((mind.holds ??= {})[x] ??= lot(`${key}:${mind.day}`) < (wary ? 20 : 2));
}

/**
 * Two claim the one Seer and nothing public tells them apart: each head picks whom to believe, or neither (about one
 * in ten), and keeps it until another claim or check is heard. Weighed on what it already held for reasons of its own,
 * its temper, who spoke first and who claimed only after being named. Never on any role.
 * ponytail: the deck is taken to hold one Seer (the standard deals do); a custom deck with two would need the count.
 */
function takeSide(mind: BotMind, botId: string, seers: Claim[], o: { stubborn: boolean; seed?: string }): string | null {
  const by = [...new Set(seers.map((c) => c.by))];
  const key = `${by.join()}:${seers.reduce((n, c) => n + c.wolves.length + c.goods.length, 0)}`;
  if (mind.side?.key === key) return mind.side.by;
  const doubts = (id: string) => mind.suspects.some((s) => s.id === id && !s.claim);
  const named = (who: string) => seers.filter((c) => c.by === who).flatMap((c) => c.wolves);
  const weights = by.map((who, i) => {
    // whoever named this bot is not believed by it
    if (named(who).includes(botId)) return 0;
    let w = 1;
    if (i === 0) w += o.stubborn ? 0.1 : 0.25;
    if (by.slice(0, i).some((earlier) => named(earlier).includes(who))) w -= 0.35;
    if (mind.trusts.includes(who)) w += 0.9;
    if (doubts(who)) w -= 0.45;
    if (named(who).some(doubts)) w += 0.4;
    if (named(who).some((x) => mind.trusts.includes(x))) w -= 0.4;
    return Math.max(0.1, w);
  });
  const who = `${o.seed ?? ''}:${botId}:${by.join()}`;
  let roll = (lot(`side:${who}`) / 100) * weights.reduce((a, b) => a + b, 0);
  const picked = lot(`neither:${who}`) < (o.stubborn ? 18 : 8) ? null : (by.find((_, i) => (roll -= weights[i]) < 0) ?? null);
  mind.side = { key, by: picked };
  return picked;
}

/** One head between two claimed Seers: it doubts the one it does not believe and whom the one it believes named. */
function splitHead(
  mind: BotMind,
  botId: string,
  seers: Claim[],
  o: { stubborn: boolean; name(id: string): string; seed?: string; en?: boolean; bump(id: string, level: number, why: string): void }
): void {
  const by = [...new Set(seers.map((c) => c.by))];
  // what the claims alone had put there is worked out afresh: a lone claim's near certainty does not outlive a second
  const own = mind.suspects.filter((s) => !s.claim || s.level >= 5);
  const picked = by.includes(botId) ? null : takeSide({ ...mind, suspects: own }, botId, seers, o);
  // (a claimer believes itself: its scripted ballot must not be drawn onto the other one's word)
  mind.side = { key: `${by.join()}:${seers.reduce((n, c) => n + c.wolves.length + c.goods.length, 0)}`, by: by.includes(botId) ? botId : picked };
  mind.suspects = own.filter((s) => s.id !== picked || s.level >= 5);
  const say = (key: string, lines: Array<[string, string]>) => lines[lot(`why:${o.seed ?? ''}:${botId}:${key}`) % lines.length][o.en ? 1 : 0];
  for (const c of seers) {
    for (const x of c.wolves) {
      if (botId === x) {
        o.bump(c.by, 4, o.en ? `${o.name(c.by)} made that up about me` : `${o.name(c.by)} chỉ bậy t`);
        mind.mood = o.en ? 'accused, has to fight back' : 'bị chỉ mặt, phải cãi';
      } else if (botId === c.by) o.bump(x, 5, o.en ? 'I checked' : 't soi ra');
    }
    // a claimer knows the other is not who it says: its own word against theirs
    if (by.includes(botId) && c.by !== botId) o.bump(c.by, 4, o.en ? `${o.name(c.by)} claims my role` : `${o.name(c.by)} nhận bậy vai t`);
  }
  if (!picked) return;
  const a = o.name(picked);
  const theirs = () => {
    for (const other of by) {
      if (other === picked || mind.suspects.some((s) => s.id === other && s.level >= 4)) continue;
      const b = o.name(other);
      o.bump(other, mind.trusts.includes(other) ? 2 : 3, say(other, by.indexOf(other) > by.indexOf(picked) ? [
        [`${b} nhảy vô nhận theo ${a}, nghe sai sai`, `${b} only claimed after ${a}, sounds off`],
        [`tin ${a} hơn, nên ${b} nhận bậy`, `I believe ${a}, so ${b} is faking`],
        [`${a} khai trước rồi ${b} mới nhận, thấy xạo`, `${a} claimed first and ${b} jumped in`],
      ] : [
        [`tin ${a} hơn, ${b} chắc nhận bậy`, `I believe ${a} more, ${b} is faking`],
        [`${b} khai nghe không khớp bằng ${a}`, `${b}'s claim adds up less than ${a}'s`],
        [`giữa hai đứa t tin ${a}`, `between the two I go with ${a}`],
      ]));
    }
  };
  const named = () => {
    for (const x of new Set(seers.filter((c) => c.by === picked).flatMap((c) => c.wolves))) {
      if (x === botId || mind.eased?.includes(x)) continue;
      if (mind.trusts.includes(x)) continue;
      const level = holdsOut(mind, `hold:${o.seed}:${botId}:${x}`, x, picked, o.stubborn) ? 2 : 3;
      o.bump(x, level, say(x, [
        [`${a} nhận tiên tri soi ra nó, t tin ${a}`, `${a} claims Seer and named them, I believe ${a}`],
        [`theo ${a} thì nó là sói`, `going by ${a}, they are a Wolf`],
        [`${a} soi nó mà, t nghe ${a}`, `${a} checked them, I am with ${a}`],
      ]));
    }
  };
  // which of the two is uppermost differs from head to head: the last one put in leads among equals
  if (lot(`lead:${o.seed ?? ''}:${botId}`) < 50) (named(), theirs());
  else (theirs(), named());
}

/**
 * What the pinned claims do to one head, at once and by temperament. Safe to run again: it is run after every new claim
 * and after every new head, so a model that forgot the claim cannot lose it.
 */
export function claimHead(
  mind: BotMind,
  botId: string,
  claims: Claim[],
  o: { living: string[]; deaths: Death[]; stubborn: boolean; name(id: string): string; seed?: string; en?: boolean }
): void {
  const seers = claims.filter((c) => c.role === 'seer');
  const bump = (id: string, level: number, why: string) => {
    if (id === botId || !o.living.includes(id)) return;
    const had = mind.suspects.find((s) => s.id === id);
    if (had && had.level > level) return;
    mind.suspects = [{ id, level, why, claim: true as const }, ...mind.suspects.filter((s) => s.id !== id)].sort((a, b) => b.level - a.level).slice(0, 3);
  };
  const clear = (id: string) => {
    mind.suspects = mind.suspects.filter((s) => s.id !== id);
  };
  // one of two claimed Seers bitten for it: whoever else claimed is almost surely lying
  const real = seers.find((c) => claimProven(c, o.deaths));
  const claimers = new Set(seers.map((c) => c.by));
  if (!real && claimers.size > 1) return splitHead(mind, botId, seers, { ...o, bump });
  // one claim alone is no side; one proven among several is everybody's
  mind.side = real && claimers.size > 1 ? { key: 'proven', by: claimers.has(botId) ? botId : real.by } : undefined;
  for (const c of seers) {
    const proven = claimProven(c, o.deaths);
    const contested = seers.length > 1 && !proven;
    if (proven) c.goods.forEach(clear);
    for (const x of c.wolves) {
      if (botId === x) {
        bump(c.by, 4, o.en ? `${o.name(c.by)} made that up about me` : `${o.name(c.by)} chỉ bậy t`);
        mind.mood = o.en ? 'accused, has to fight back' : 'bị chỉ mặt, phải cãi';
      } else if (botId === c.by) bump(x, 5, o.en ? 'I checked' : 't soi ra');
      else if (proven) {
        mind.trusts = mind.trusts.filter((t) => t !== x);
        bump(x, 5, o.en ? `${o.name(c.by)} checked them and was bitten for it` : `${o.name(c.by)} soi ra nó rồi bị cắn luôn`);
      } else if (mind.trusts.includes(x)) bump(c.by, 2, o.en ? `suddenly went for ${o.name(x)}` : `tự nhiên chỉ ${o.name(x)}`);
      else if (mind.eased?.includes(x)) continue;
      else bump(x, o.seed !== undefined && holdsOut(mind, `hold:${o.seed}:${botId}:${x}`, x, c.by, o.stubborn) ? 2 : contested || o.stubborn ? 3 : 4, o.en ? `${o.name(c.by)} claims Seer and named them` : `${o.name(c.by)} soi nó ra sói mà`);
    }
  }
  if (real)
    for (const c of seers)
      if (c !== real) bump(c.by, 4, o.en ? `${o.name(real.by)} claimed Seer and got bitten, so ${o.name(c.by)} is surely lying` : `${o.name(real.by)} khai tiên tri xong bị cắn, ${o.name(c.by)} cũng nhận thì chắc là xạo`);
}

export interface BotMind {
  day: number;
  /** Its own notebook, written by the model and read by nothing but the model (botBrain.ts). */
  book?: string;
  /** What it did or saw each night, dated (botBrain.ts nightLog). */
  nights?: string[];
  /** `day:seat` the scripted pick gave this morning (botRun.ts spreadLean). */
  leant?: string;
  suspects: BotSuspect[];
  trusts: string[];
  vote: BotVoteReason | null;
  plan?: string;
  mood?: string;
  /** What this bot wants to remember on later days ("Cyan bênh t ngày 1"). */
  memo: string[];
  /** Answers already weighed, "day:seat". */
  judged?: string[];
  /** First impressions drawn by the code at the start of the match: a feeling, never a fact. */
  hunches: Array<{ id: string; why: string }>;
  /** The honest private line that goes with this head (for a Wolf: the truth behind the act). */
  think?: string;
  thinkEn?: string;
  /** Talked out of suspecting these: a claim alone does not put them back on top. */
  eased?: string[];
  /** Names a claim pointed at, and whether this head refused to take its word. */
  holds?: Record<string, boolean>;
  /** Between two claimed Seers: whom this head believes (null: neither), and for which state of the claims. */
  side?: { key: string; by: string | null };
  /** Names it was asked to vote and made up its mind about today: the last call does not ask again. */
  weighed?: string[];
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
  /** Whose turn it is on a day played by the bots' own heads (botDay.ts). */
  talk?: DayState;
  /** Solo only: what is still to be put on the table and when (soloTable.ts), so a reload loses none of it. */
  due?: Array<{ round: number; botId: string; why: Why; at: number; /** Waits for this claimer's claim to be on the chat. */ after?: string }>;
  /** Solo only: what some bots may tease the player about from earlier matches, and who already has (oldFriends.ts). */
  friends?: PastMemory[];
  mentioned?: string[];
  /** Online: tonight's steps the machine chose for, until dawn writes them into each seat's record. */
  stood?: string[];
}

/** No bot call survives a reload: a mark left behind would keep a seat, or the whole table, waiting on it. */
export function dropLostCalls({ talk }: Pick<BotMinds, 'talk'>): void {
  if (!talk) return;
  delete talk.hurried; // a reload: the player is reading again
  // an answer a person waits for and a ballot are asked again, ahead of everything; small talk is dropped
  for (const { turn, taken } of Object.values(talk.busy)) {
    const ballot = turn?.why === 'vote' || turn?.why === 'last';
    // `taken`: the answer to a person that took this vote over carries the ballot itself
    if (!turn || taken || !(turn.person || ballot)) continue;
    const held = talk.queue.findIndex((q) => q.botId === turn.botId);
    if (talk.queue[held]?.person) {
      // that bot already has a person's newer word waiting: one turn reads the chat and casts the vote
      if (ballot || turn.takesBallot) talk.queue[held].takesBallot = true;
      continue;
    }
    if (held >= 0) talk.queue.splice(held, 1);
    // nobody is left waiting on a voting slot's answer: asked again as a last turn, which casts by itself
    talk.queue.unshift({ ...turn, why: turn.why === 'vote' ? 'last' : turn.why, at: 0 });
  }
  talk.busy = {};
  delete talk.typed;
  delete talk.answered;
  // the floor is free and nobody is typing: the table goes on at once
  talk.floor = talk.spoke = 0;
}

const typingSubs = new Set<(e: BotTyping) => void>();
/** Solo: the screen listens for the bots typing (Online sends the same object as room:typing). */
export function onSoloTyping(fn: (e: BotTyping) => void): () => void {
  typingSubs.add(fn);
  return () => void typingSubs.delete(fn);
}
export const emitSoloTyping = (e: BotTyping): void => typingSubs.forEach((fn) => fn(e));

const WHEN = /(?<![\p{L}])(?:(đêm qua|tối qua|hồi đêm|last night)|(hôm qua|bữa qua|hôm trước|yesterday)|(?:(?:từ|hồi|lúc) )?nãy(?: giờ)?|sáng nay|hôm nay|this morning|just now|earlier(?: today)?|today)(?![\p{L}])/giu;

/**
 * A reason kept past its day is read again as if said now: "hôm qua vote t" written on day 2 means day 1 for good.
 * `day`: the day these words were written.
 */
export function pinDays(mind: BotMind, day: number): void {
  const pin = (s: string) =>
    s.replace(WHEN, (word, night?: string, before?: string) => {
      const vi = !/^[a-z ]+$/i.test(word);
      if (night) return `${vi ? 'đêm' : 'night'} ${day}`;
      return `${vi ? 'ngày' : 'day'} ${before ? Math.max(1, day - 1) : day}`;
    });
  for (const x of [...mind.suspects, ...mind.hunches]) x.why = pin(x.why);
  mind.memo = mind.memo.map(pin);
  if (mind.plan) mind.plan = pin(mind.plan);
}

/** A head as a model (or the code) wrote it: every part optional. */
export interface HeadIn {
  suspects?: BotSuspect[];
  trusts?: string[];
  vote?: BotVoteReason | null;
  plan?: string;
  mood?: string;
  memo?: string;
  think?: string;
  thinkEn?: string;
}

export const emptyMinds = (): BotMinds => ({ seq: 0, minds: {}, thoughts: [] });

export const emptyMind = (day = 1): BotMind => ({ day, suspects: [], trusts: [], vote: null, memo: [], hunches: [] });

export function mindOf(store: BotMinds, botId: string): BotMind {
  return (store.minds[botId] ??= emptyMind());
}

/** A head's thought runs to some 220 characters: cut shorter, the result screen ends it in the middle of a word. */
export const THINK_MAX = 240;
/** The whole list travels with every room:state after the match, so it stays well under 40 KB. */
const THOUGHT_BYTES = 36_000;

/**
 * How long the texts of a bot's view may be. The Solo server reads the browser's view again with these
 * (sanitizeBotAiView), so whoever builds a view cuts at the same number or less: a shorter limit on one side and a
 * Solo bot remembers less than an Online one. A limit all the same: that door takes whatever a browser sends.
 */
export const VIEW_MAX = {
  /** A display name (apiRouter.ts lets one be this long). */
  name: 40,
  /** A person's line in the chat, the pack's and the ghosts': all the chat box takes (realtimeRooms.ts). */
  line: 400,
  /** Only so many lines back is it kept whole; a long day of them would not fit one request. */
  longLines: 10,
  /** A GM announcement: the dusk one lists every ballot, twenty seats of names. */
  notice: 2000,
  /** Lines a person typed in a row that one answer is written to (botTable.ts joins them with " / "). */
  burst: 5,
  /** What a person typed, kept whole where it is answered or weighed. */
  typed: 500,
  /** A reason in a bot's head, or behind a ballot. */
  why: 200,
  memo: 160,
  reply: 100,
  plea: 120,
  plan: 80,
  mood: 40,
  /** Something the yard saw: two display names and a verb. */
  act: 120,
  intent: 500,
  /** One day of "earlier days": twenty seats of ballots, moves and quarrels. */
  history: 2000,
  /** The brain's whole day: 80 lines said, as many announcements (buildSoloView), and what is still being typed, one a
   * bot (botDay.ts). It is cut at the head only: `fresh` counts from the end. */
  talk: 180,
  /** The Elder's lives, and the last day a power can have been lost. */
  lives: 2,
  day: 99,
  /** The pack's channel, and the dead's, for the scripted prompts (the brain's pack channel is `talk` long or less). */
  wolfTalk: 6,
  ghost: 20,
  /** What a seat did or saw at night, a line each: a Witch can have four a night. */
  nights: 80,
  night: 160,
  /** Claims pinned for the match (botTable.ts), and the answers kept under each. */
  claims: 4,
  replies: 2,
  claimLines: 3,
  past: 40,
  claimLine: 160,
  /** Days of ballots and of "earlier days". */
  days: 3,
  /** A rejected draft, and what it is held against. */
  draft: 200,
  seed: 64,
  /** "bị cắn chết ngay đêm đó" and the like. */
  dead: 30,
  habit: 30,
  worn: 12,
  mems: 4,
  pleas: 3,
  args: 6,
  acts: 4,
  /** Seconds. */
  left: 600,
  /**
   * Bytes the Solo endpoint takes in one request, as much as the Worker lets through (edgeGate.ts). A Wolf's own head
   * late in a twenty-seat match carries the day's talk and the pack's whole channel: past 64 KB at the fullest.
   */
  body: 100_000,
} as const;

export const oneLine = (s: unknown, max = THINK_MAX): string =>
  String(s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    // (a cut that ends on a space would be one shorter when read again)
    .trimEnd();

const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

/** Which entry goes next when the list is full. The screen should keep every seat and every day of a long match. */
function spare(list: BotThought[]): number {
  const key = (t: BotThought) => `${t.playerId}:${t.day}`;
  // 1. a moved ballot that was moved again
  const again = list.findIndex((t, k) => t.when === 'revote' && list.some((u, j) => j > k && u.when === 'revote' && key(u) === key(t)));
  if (again >= 0) return again;
  // never the last ballot of a day, or the screen would show one the bot had left
  const ballot = new Map<string, number>();
  list.forEach((t, k) => isBallot(t) && ballot.set(key(t), k));
  // 2. nothing thought and nothing said
  const bare = list.findIndex((t, k) => !t.think && !t.said && ballot.get(key(t)) !== k);
  if (bare >= 0) return bare;
  // 3. a seat's second thought of a day; the one kept is the thought at the vote, else the day's first
  const kept = new Map<string, number>();
  list.forEach((t, k) => t.think && (isBallot(t) || !kept.has(key(t))) && kept.set(key(t), k));
  const second = list.findIndex((t, k) => t.think && kept.get(key(t)) !== k && ballot.get(key(t)) !== k);
  if (second >= 0) return second;
  // 4. a line with nothing thought under it: the table has read it in the chat already
  const line = list.findIndex((t, k) => !t.think && ballot.get(key(t)) !== k);
  if (line >= 0) return line;
  // 5. the oldest, but never the only thought a seat has left
  const thoughts = new Map<string, number>();
  for (const t of list) if (t.think) thoughts.set(t.playerId, (thoughts.get(t.playerId) ?? 0) + 1);
  return list.findIndex((t) => !t.think || thoughts.get(t.playerId)! > 1);
}

function fit(store: BotMinds): void {
  let size = bytes(store.thoughts);
  while (size > THOUGHT_BYTES && store.thoughts.length > 1) {
    const i = spare(store.thoughts);
    if (i < 0) return;
    size -= bytes(store.thoughts[i]) + 1;
    store.thoughts.splice(i, 1);
  }
}

/** A ballot is filed even with nothing thought or said: the result screen must show where it ended up. */
const isBallot = (t: Pick<BotThought, 'when'>): boolean => t.when === 'vote' || t.when === 'revote';

/** Files one entry. `think` is left empty where the bot had no thought of its own: nothing is made up for it. */
export function addThought(store: BotMinds, t: Omit<BotThought, 'at'>): BotThought | undefined {
  const { thinkEn, saidEn, said, ...rest } = t;
  const think = oneLine(t.think);
  if (!think && !said && !isBallot(t)) return undefined;
  const entry: BotThought = { ...rest, think, ...(said ? { said: oneLine(said) } : {}), ...(think && thinkEn ? { thinkEn: oneLine(thinkEn) } : {}), ...(said && saidEn ? { saidEn: oneLine(saidEn) } : {}), at: ++store.seq };
  store.thoughts.push(entry);
  fit(store);
  return entry;
}

/** A line that has landed in the chat goes under the thought it was written with (`at`). */
export function addSaid(store: BotMinds, at: number | undefined, said: string): void {
  const t = store.thoughts.find((x) => x.at === at);
  if (!t) return;
  t.said = oneLine(t.said ? `${t.said} ${said}` : said);
  fit(store);
}

/** A night move's reason, once per bot and night. */
export function nightThought(store: BotMinds, botId: string, day: number, d: { think?: string; thinkEn?: string; target?: string | null }): void {
  if (!d.think || store.thoughts.some((t) => t.playerId === botId && t.day === day && t.when === 'night')) return;
  addThought(store, { playerId: botId, day, when: 'night', think: d.think, thinkEn: d.thinkEn, ...(d.target ? { aboutId: d.target } : {}) });
}

/** A line said out loud goes next to what the bot was thinking then. */
export function noteSaid(store: BotMinds, botId: string, day: number, when: BotThought['when'], said: string, saidEn?: string): BotThought | undefined {
  const last = [...store.thoughts].reverse().find((t) => t.playerId === botId);
  // the day's words never sit under the night's thought: the two were about different things
  if (last && last.day === day && last.when !== 'night' && !last.said) {
    last.said = oneLine(said);
    if (saidEn) last.saidEn = oneLine(saidEn);
    fit(store);
    return last;
  }
  // the same thought written under every line reads as a stuck record
  const mind = store.minds[botId];
  const think = oneLine(mind?.think);
  const told = store.thoughts.some((t) => t.playerId === botId && t.day === day && t.think === think);
  // filed as day talk even while the vote is open: only a ballot's own entry may read "voted for" (botStory.ballot)
  return addThought(store, { playerId: botId, day, when: when === 'night' ? when : 'dawn', think: told ? '' : think, thinkEn: mind?.thinkEn, said, saidEn });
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
      .map((s) => ({ id: s.id, level: Math.max(1, Math.min(5, Math.round(s.level) || 2)), why: oneLine(s.why, VIEW_MAX.why) }));
  }
  if (head.trusts) mind.trusts = head.trusts.filter(ok).slice(0, 2);
  if (head.vote !== undefined) mind.vote = head.vote;
  if (head.plan) mind.plan = oneLine(head.plan, VIEW_MAX.plan);
  if (head.mood) mind.mood = oneLine(head.mood, VIEW_MAX.mood);
  if (head.memo) {
    const line = oneLine(head.memo, 80);
    if (line && !mind.memo.includes(line)) mind.memo = [...mind.memo, line].slice(-4);
  }
  if (head.think) {
    mind.think = oneLine(head.think);
    mind.thinkEn = head.thinkEn ? oneLine(head.thinkEn) : undefined;
  }
}

/**
 * First impressions, drawn by the code: every seat gets about as many as any other, so nobody (the person at seat 1
 * included) is the natural first suspect.
 */
export function drawHunches(store: BotMinds, bots: string[], seats: string[], rng: () => number = Math.random, en = false): void {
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
  const held = new Set(Object.values(store.minds).flatMap((m) => m.hunches.map((h) => h.why)));
  // one draw as before; a reason somebody already holds moves along to the next free one
  const reason = (): string => {
    const at = Math.floor(rng() * HUNCHES.length) % HUNCHES.length;
    let why = '';
    for (let i = 0; i < HUNCHES.length && (!why || held.has(why)); i++) why = HUNCHES[(at + i) % HUNCHES.length][en ? 1 : 0];
    held.add(why);
    return why;
  };
  for (const bot of shuffled(bots)) {
    const mind = mindOf(store, bot);
    if (mind.hunches.length) continue;
    for (let n = rng() < 0.4 ? 2 : 1; n > 0; n--) {
      const id = draw(bot, mind.hunches.map((h) => h.id));
      if (id) mind.hunches.push({ id, why: reason() });
    }
  }
}
