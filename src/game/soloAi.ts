// Browser side of Solo LLM bots. The browser only builds ONE bot's view and asks the server; the server builds
// the prompt, calls the LLM and validates the answer. Every function degrades to null so Solo keeps its rule-based bots.
import {
  TALK_MAX,
  buildBaseView,
  buildPublicFacts,
  packFor,
  plainName,
  hideNewWolves,
  type PublicFacts,
  toGhostTalk,
  toPastTalk,
  toViewChat,
  toWolfTalk,
  type BotAiDecision,
  type BotAiStep,
  type BotAiView,
  LOW_WAIT_MS,
} from './botAi.ts';
import { VIEW_MAX } from './botMind.ts';
import { GHOST_LINES } from './botGhost.ts';
import { getDyingWolfVictimsForWitch } from './rules.ts';
import type { AIMatchBrain } from './smartAI.ts';
import type { ChatMessage, Language, NightActions, Player, RoleId } from '../types/game.ts';
import { brainOn } from './botBrain.ts';
import { breaker } from './breaker.ts';

const STATUS_TTL_MS = 15_000;
// Just above the server-side cap (timeoutMs max 15 s): aborting earlier wastes a call a thinking model already paid for.
const CALL_TIMEOUT_MS = LOW_WAIT_MS + 4000;
let status = { at: 0, on: false };
let inflight: Promise<boolean> | null = null;

/** What this network may still ask today, as the last answer said it: in idle talk, and in all. */
let left: { idle: number; all: number } | undefined;
export const soloLeft = (): typeof left => left;

let down = breaker();

/**
 * Sync read: the server flag (false until the first refresh answers), and a model that can still be had: a network out
 * of calls, or a model gone, counts as switched off.
 */
export const soloAiOn = (): boolean => status.on && left?.all !== 0 && !down.open();

/** Asks the server whether Solo bots may use the LLM (cached 15s; force = a new match, always ask). Any error = off. */
export function refreshSoloAi(force = false): Promise<boolean> {
  if (force) (left = undefined), (down = breaker());
  if (!force && Date.now() - status.at < STATUS_TTL_MS) return Promise.resolve(soloAiOn());
  inflight ??= fetch('/api/ai/status', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => Boolean(j?.solo))
    .catch(() => false)
    .then((on) => {
      status = { at: Date.now(), on };
      inflight = null;
      return soloAiOn();
    });
  return inflight;
}

/** The request has to pass the endpoint's ceiling (VIEW_MAX.body): a day long enough to pass it drops its oldest lines. */
export function fitView(view: BotAiView): BotAiView {
  const big = () => new TextEncoder().encode(JSON.stringify(view)).length > VIEW_MAX.body - 1000;
  for (const key of ['past', 'talk', 'wolfTalk'] as const)
    while (big() && (view[key]?.length ?? 0) > VIEW_MAX.longLines) view = { ...view, [key]: view[key]!.slice(VIEW_MAX.longLines) };
  return view;
}

/**
 * One bot decision from the server; null on any failure (caller keeps the rule-based action).
 * `replyN` marks an answer to the player's chat: how many that channel already had this round, for the server's limit.
 */
export async function askSoloAi(view: BotAiView, replyN?: number): Promise<BotAiDecision | null> {
  if (!soloAiOn()) return null;
  // unreachable, a server error or too slow; an answer in a wrong shape is still an answer
  let up: boolean | undefined;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CALL_TIMEOUT_MS);
  try {
    const res = await fetch('/api/ai/solo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ view: fitView(view), replyN }),
      signal: ctl.signal,
    });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 429) up = false;
      return null;
    }
    const j = await res.json();
    if (j?.left) left = j.left;
    if (j?.ok || j?.code === 'AI_UNAVAILABLE') up = true;
    else if (j?.code === 'AI_DOWN') up = false;
    return j?.ok && j.decision ? (j.decision as BotAiDecision) : null;
  } catch {
    up = false;
    return null;
  } finally {
    if (up !== undefined) down.heard(up);
    clearTimeout(timer);
  }
}

/** A night choice asked again while it can still be used, three tries at most: no stock pick stands in before that. */
export async function askSoloNight(view: BotAiView, step: string, still: () => boolean): Promise<Extract<BotAiDecision, { kind: 'night' }> | null> {
  for (let i = 0; i < 3; i++) {
    const d = await askSoloAi(view);
    if (d?.kind === 'night' && d.step === step) return d;
    // out of calls, switched off, or too late to be used
    if (!soloAiOn() || !still()) break;
  }
  return null;
}

export interface SoloViewInput {
  lang: Language;
  round: number;
  bot: Player;
  players: Player[];
  messages: ChatMessage[];
  brain?: AIMatchBrain | null;
  mayorId?: string | null;
  wolfPupFrenzy?: boolean;
  actions?: NightActions;
  /** The roles as dealt at the start of the match. */
  deck?: RoleId[];
  votes?: Array<{ voterId: string; targetId: string }>;
  /** This bot's own secret night actions (see buildNightMemory). */
  mem?: string[];
  /** Night (round) when this bot, a Cursed, was bitten and turned into a Wolf. */
  wolfSince?: number;
  /** Vote only: the bot's current vote, to let it change its mind after more talk (temper = how easily this bot is swayed). */
  revote?: BotAiView['revote'];
  /** Phase + start of the current day, for the public facts block (table-talk counts). */
  phase?: PublicFacts['phase'];
  since?: number;
  /** Chat only: a player just threw a prop at this bot. */
  hitBy?: BotAiView['hitBy'];
  /** Chat only: this bot leads the lynch vote and must defend itself. */
  defend?: BotAiView['defend'];
}

/**
 * Cursed bot id -> night (round) of the bite that turned it into a Wolf.
 * Exported helpers serialize/restore this map with the Solo resume snapshot so F5 does not leak the pack 1 day early.
 */
export const cursedWolfSince = new Map<string, number>();

/** Solo's players as scripted bots may see them in `round` (see hideNewWolves). */
export const botEyes = (players: Player[], round: number): Player[] => hideNewWolves(players, serializeCursedWolfSince(), round);

export const serializeCursedWolfSince = (): Record<string, number> => Object.fromEntries(cursedWolfSince);

export const restoreCursedWolfSince = (data?: Record<string, number> | null): void => {
  cursedWolfSince.clear();
  if (!data || typeof data !== 'object') return;
  for (const [id, r] of Object.entries(data)) {
    if (typeof r === 'number' && Number.isFinite(r)) cursedWolfSince.set(id, r);
  }
};

/** Call right after a Solo night resolves with the players from before and after it. */
export function noteCursedBites(before: Player[], after: Player[], round: number): void {
  for (const b of before) if (b.roleId === 'cursed' && after.find((p) => p.id === b.id)?.roleId === 'werewolf') cursedWolfSince.set(b.id, round);
}

/** The view of exactly one bot: own role + what that role may know. Never another player's role. */
export function buildSoloView(kind: BotAiView['kind'], i: SoloViewInput, step?: BotAiStep): BotAiView {
  const view = buildBaseView(kind, i.lang, i.round, i.bot, i.players, toViewChat(i.messages, i.lang), i.mayorId);
  if (step) view.step = step;
  // names are drawn anew each match: enough to give each bot its own seat order
  view.seed = i.players.map((p) => p.name).join('|').slice(0, 64);
  // the roles as dealt: a turned Cursed or a Doppelganger's heir would name what happened in the night
  view.deck = i.deck?.length ? [...i.deck] : i.players.map((p) => (p.targetPlayerId && p.roleId !== 'doppelganger' ? 'doppelganger' : cursedWolfSince.has(p.id) ? 'cursed' : p.roleId));
  const wolfSince = i.wolfSince ?? cursedWolfSince.get(i.bot.id);
  view.pack = packFor(i.bot, botEyes(i.players, i.round), wolfSince, i.round);
  view.pups = view.pack?.filter((id) => i.players.some((p) => p.id === id && p.roleId === 'wolf_pup'));
  if (!view.pack && wolfSince !== undefined && (i.bot.roleId === 'werewolf' || i.bot.roleId === 'wolf_pup')) view.newWolf = true;
  if (i.bot.loverId) view.lover = i.bot.loverId;
  const checks = i.brain?.seerChecksByBot[i.bot.id];
  if (i.bot.roleId === 'seer' && checks) {
    view.seen = Object.entries(checks).map(([id, v]) => ({ id, wolf: v === 'wolf', night: i.brain!.seerNights?.[id] }));
  }
  if (step === 'witch') {
    view.witch = {
      healLeft: !i.bot.hasUsedHeal,
      poisonLeft: !i.bot.hasUsedPoison,
      victims: i.bot.hasUsedHeal ? [] : getDyingWolfVictimsForWitch(i.players, i.actions ?? {}, Boolean(i.wolfPupFrenzy)),
    };
  }
  if (i.bot.roleId === 'elder') view.lives = i.bot.elderLives ?? 2;
  if (step === 'bodyguard') view.banned = i.players.filter((p) => p.protectedLastNight).map((p) => p.id);
  if (i.wolfPupFrenzy) view.frenzy = true;
  if (kind === 'vote' && i.votes) view.votes = i.votes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  if (i.mem?.length) view.mem = i.mem;
  if (kind === 'vote' && i.revote) view.revote = i.revote;
  if (kind === 'chat' && i.hitBy) view.hitBy = i.hitBy;
  view.facts = soloFacts(i);
  if (brainOn()) {
    view.talk = toViewChat(i.messages.filter((m) => m.timestamp >= (i.since ?? 0)), i.lang, TALK_MAX, TALK_MAX);
    const past = toPastTalk(i.messages, i.since ?? 0, i.lang);
    if (past.length) view.past = past;
    if (view.pack) view.wolfTalk = toWolfTalk(i.messages, i.lang, TALK_MAX);
  }
  if (kind !== 'night' && i.phase === 'day_voting' && i.votes) view.myVote = i.votes.find((v) => v.voterId === i.bot.id && v.targetId)?.targetId ?? null;
  if (kind === 'chat' && i.defend) view.defend = i.defend;
  return view;
}

/** A DEAD bot's view for the Ghost channel: what a dead player's screen shows. No wolf channel. */
export function buildSoloGhostView(i: SoloViewInput): BotAiView {
  const view = buildBaseView('chat', i.lang, i.round, i.bot, i.players, toViewChat(i.messages, i.lang), i.mayorId);
  view.ghostChannel = true;
  view.ghostTalk = toGhostTalk(i.messages, i.lang, GHOST_LINES);
  view.roles = Object.fromEntries(i.players.map((p) => [p.id, p.roleId]));
  view.talk = toViewChat(i.messages, i.lang, TALK_MAX, TALK_MAX);
  view.facts = soloFacts(i);
  if (i.phase === 'day_voting' && i.votes) view.votes = i.votes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  const pair = i.players.filter((p) => p.loverId).map((p) => plainName(p.name));
  if (pair.length) view.watch = [`Đôi yêu nhau: ${pair.join(' và ')}.`];
  return view;
}

/**
 * The head's answer over the bites already down. With a person in the pack it is not laid over them: soloPackBites has
 * put the head's pick where they left nothing, and theirs stands.
 */
export const headsBites = (
  bites: { wolfTargetId?: string | null; secondWolfTargetId?: string | null },
  ai: { wolfTargetId?: string | null; secondWolfTargetId?: string | null },
  person: boolean,
  frenzy: boolean
): { wolfTargetId: string | null; secondWolfTargetId: string | null } =>
  person ? { wolfTargetId: bites.wolfTargetId ?? null, secondWolfTargetId: bites.secondWolfTargetId ?? null } : aiPackBites(bites, ai, frenzy);

/** Merge an AI wolf answer over the scripted targets; on a frenzy night a collision swaps so the pack still bites two. */
export function aiPackBites(
  scripted: { wolfTargetId?: string | null; secondWolfTargetId?: string | null },
  ai: { wolfTargetId?: string | null; secondWolfTargetId?: string | null },
  frenzy: boolean
): { wolfTargetId: string | null; secondWolfTargetId: string | null } {
  const wolfTargetId = ai.wolfTargetId || scripted.wolfTargetId || null;
  if (!frenzy) return { wolfTargetId, secondWolfTargetId: null };
  let second = ai.secondWolfTargetId || scripted.secondWolfTargetId || null;
  if (second && second === wolfTargetId) {
    second = [scripted.secondWolfTargetId, scripted.wolfTargetId].find((id): id is string => Boolean(id && id !== wolfTargetId)) ?? null;
  }
  return { wolfTargetId, secondWolfTargetId: second };
}

/** Maps a night decision to the NightActions fields it sets (same shape the rule-based bots return). */
export function nightDecisionToActions(d: BotAiDecision): Partial<NightActions> {
  if (d.kind !== 'night') return {};
  switch (d.step) {
    case 'werewolf':
      return { wolfTargetId: d.target ?? undefined, ...(d.second ? { secondWolfTargetId: d.second } : {}) };
    case 'seer':
      return { seerTargetId: d.target ?? undefined };
    case 'bodyguard':
      return { guardTargetId: d.target ?? undefined };
    case 'hunter':
      return { hunterTargetId: d.target ?? null };
    case 'doppelganger':
      return { doppelgangerTargetId: d.target ?? undefined };
    case 'cupid':
      return d.lovers ? { cupidLovers: d.lovers } : {};
    case 'witch':
      return { witchHealTargetId: d.heal ?? undefined, witchPoisonTargetId: d.poison ?? undefined };
  }
}

/** Public facts from the Solo brain's PUBLIC memory (dawn deaths, dusk vote records) plus table-talk counts. Never a role. */
export function soloFacts(i: Pick<SoloViewInput, 'players' | 'messages' | 'brain' | 'phase' | 'since'>): PublicFacts {
  const b = i.brain;
  const deaths: PublicFacts['deaths'] = [];
  for (const d of b?.dawnDeathHistory ?? []) for (const id of d.victimIds) deaths.push({ id, round: d.round, how: 'night' });
  for (const r of b?.voteHistory ?? []) if (r.lynchedId) deaths.push({ id: r.lynchedId, round: r.round, how: 'lynch' });
  return buildPublicFacts({
    players: i.players,
    phase: i.phase,
    deaths,
    rounds: (b?.voteHistory ?? []).map((r) => ({ round: r.round, votes: r.votes.map((v) => ({ voter: v.voterId, target: v.targetId })), lynched: r.lynchedId })),
    chat: i.messages,
    since: i.since ?? 0,
  });
}
