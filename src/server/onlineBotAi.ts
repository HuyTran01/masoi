// Online LLM bots. The engine stays synchronous and rule-based: it applies the classic bot decision first,
// then this director asks the LLM and, if the answer is legal AND the match is still in the same step/phase,
// overrides it. Any failure just leaves the rule-based decision in place (the game never waits on the LLM).
// Each call carries one bot's perspective only (the wolf pack shares one call). See game/botAi.ts.
// Day talk and second thoughts are decided by game/botTable.ts, the same module Solo uses.
import { ASKERS, askers, ballotAsks, dayLimit, isBigTable, rankOf, shortOf } from '../game/bigTable.ts';
import { getDyingWolfVictimsForWitch } from '../game/rules.ts';
import { ROLES } from '../game/roles.ts';
import { buildBaseView, buildPublicFacts, followsPack, hideNewWolves, inferAct, LOW_WAIT_MS, mentionsName, packFor, packVoteWish, plainName, replyFrom, TALK_MAX, toGhostTalk, toViewChat, toPastTalk, toWolfTalk, type BotAct, type BotAiView, type PublicFacts } from '../game/botAi.ts';
import { emptyMinds, mindOf, nightThought, type BotTyping } from '../game/botMind.ts';
import { brainOn, isBrainTurn } from '../game/botBrain.ts';
import { GHOST_LINES, GHOST_QUIET_MS, isGhostTurn, nightDeeds } from '../game/botGhost.ts';
import { breaker } from '../game/breaker.ts';
import { dayByBrain, dayPending, dueTurns, nextTurnAt, runDayTurn } from '../game/botDay.ts';
import { matchBallots, matchHangs, pickReactors, runAfterTalk } from '../game/afterMatch.ts';
import { ballotWords, blindBallot, dressView, lateLine, recordVote, runTableJob, shoutsVote, type AskFor, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics.ts';
import { newTable, tableAsk, tableDue, tableNextAt, tableNote, tablePending, tableSync, stances, type TableJob } from '../game/botTable.ts';
import { personaOf } from '../game/botPersona.ts';
import { inVoice, typingMs } from '../game/botVoice.ts';
import { GHOST_REPLIERS, HOLD_MS, callsForBot, canSeeGhostChat, canSeeWolfChat, channelOfMessage, replyMayUseAi, scriptedAfterMatchReply, scriptedGhostReply, scriptedPackDayReply, scriptedPackOpener, scriptedPackVoted, scriptedWolfReply, type ChatChannel } from '../game/chatChannels.ts';
import { createReplyLane, type ReplyLane } from '../game/replyLane.ts';
import type { Player } from '../types/game.ts';
import {
  applyBotAiNightDecision,
  applyBotPackBite,
  applyBotAiVote,
  asPlayed, botSeerMemory,
  earlyVoteCloseAt,
  getBotOnlyNightStep,
  isAuto,
  speaksFor,
  isInPack,
  packPick,
  packSay,
  scriptedBallot,
  packWishToday,
  type OnlineMatchState,
} from './onlineMatchEngine.ts';
import { extractChatVoteSignals } from '../game/autoGM.ts';
import type { BotAiHooks, RealtimeChatMessage, RealtimeEmoteEvent, RealtimePropEvent, RealtimeRoomManager, RealtimeRoomState } from './realtimeRooms.ts';
import { AFTER_KEPT, type AiService } from './aiService.ts';

/** Past this part of the match's call limit, that kind of asking stops (ballots and night moves run to the limit). */
// the morning's private turn is the one nobody hears: it gives way first, the code writes that head instead

export interface OnlineBotAiOptions {
  ai: AiService;
  rooms: RealtimeRoomManager;
  /** Called after an async result changed a room: chat → broadcast that message, state → broadcast room state. typing = a bot's line is ready and about to appear (nothing to store). */
  onChange: (code: string, what: { chat?: RealtimeChatMessage; state?: boolean; emote?: RealtimeEmoteEvent; prop?: RealtimePropEvent; typing?: BotTyping }) => void;
  /** Bot work that may move the room's next due time ended without onChange: see busy() and the late config in poke. */
  onIdle?: (code: string) => void;
  /**
   * Online players cannot skip a night step, so a bot "thinks" for part of the step like a person would:
   * given the time left in its step, how long to wait before asking the LLM. Default 0 (ask at once).
   */
  nightThinkMs?: (stepRemainingMs: number) => number;
  /** A bot answers once the typist pauses this long, so a burst of lines gets one answer. Default 0 (tests). */
  replyQuietMs?: number;
  /** A bot's typing and hesitating, given how long it would take. Default 0 (tests). */
  paceMs?: (ms: number) => number;
}

/** The pack bot opens the day's pack talk between this long and twice this long after daybreak. */
const OPEN_PACK_MS = 6000;

type AnswerJob = {
  view: BotAiView | null;
  bot: Player;
  humanText: string;
  prey: Player | null;
  players: Player[];
  expect: { matchId: number; round: number };
  id: string;
  opener?: boolean;
  /** The pack wants another name than this bot's ballot, which is already in: 'follow' = it would, if the village gave a reason. */
  stuck?: boolean;
  /** The ballot is in and fits what the pack asks: the canned line agrees. */
  voted?: boolean;
};

/** The AI service caps its own call; this only frees the channel if something before the call hangs. */
const REPLY_DEADLINE_MS = 20_000;

/** Human-like pause: somewhere between a quarter and ~60% of the step, so the choice lands mid-step. */
export const humanNightThinkMs = (stepRemainingMs: number): number => Math.floor(stepRemainingMs * (0.25 + 0.35 * Math.random()));


/** What this bot Seer has really seen. */
function seerChecks(match: OnlineMatchState, botId: string): NonNullable<BotAiView['seen']> {
  const memory = botSeerMemory(match, botId);
  const seen = new Map<string, boolean>(memory.checked.map((id) => [id, memory.wolves.includes(id)]));
  for (const id of memory.wolves) seen.set(id, true);
  return [...seen].map(([id, wolf]) => ({ id, wolf, night: match.nightsByBotSeer?.[id] }));
}

/** The one language every person at the table reads, if they share one. */
function oneLang(room: Pick<RealtimeRoomState, 'chatMessages'> & Partial<Pick<RealtimeRoomState, 'participants'>>): 'vi' | 'en' | undefined {
  const langs = new Set((room.participants ?? []).filter((p) => !p.isBot).map((p) => p.lang));
  return langs.size === 1 ? [...langs][0] : undefined;
}

/** Everything a night/vote/chat view may carry for ONE bot: own role + what that role legitimately knows. */
export function buildOnlineBotView(
  kind: BotAiView['kind'],
  room: Pick<RealtimeRoomState, 'chatMessages'> & Partial<Pick<RealtimeRoomState, 'participants'>>,
  match: OnlineMatchState,
  bot: Player,
  step?: BotAiView['step']
): BotAiView {
  const table = asPlayed(match);
  // a table whose people all read one language is asked for that one only: half the words, a quicker answer
  const only = oneLang(room);
  const chat = toViewChat(room.chatMessages, only);
  const view = buildBaseView(kind, only ?? 'both', match.round, table.find((p) => p.id === bot.id) ?? bot, table, chat, match.mayorId);
  if (step) view.step = step;
  const wolfSince = match.cursedWolfSince?.[bot.id];
  view.pack = packFor(bot, hideNewWolves(match.players, match.cursedWolfSince, match.round), wolfSince, match.round);
  view.pups = view.pack?.filter((id) => match.players.some((p) => p.id === id && p.roleId === 'wolf_pup'));
  // the roles as dealt: a turned Cursed or a Doppelganger's heir would name what happened in the night
  if (match.roleDeck?.length) view.deck = [...match.roleDeck];
  if (!view.pack && wolfSince !== undefined && (bot.roleId === 'werewolf' || bot.roleId === 'wolf_pup')) view.newWolf = true;
  if (bot.loverId) view.lover = bot.loverId;
  if (match.botNightMemory?.[bot.id]?.length) view.mem = match.botNightMemory[bot.id];
  // its notebook, what was claimed out loud and the seconds left: what the brain plays from (botBrain.ts)
  view.book = match.botMinds?.minds[bot.id]?.book;
  view.nights = match.botMinds?.minds[bot.id]?.nights;
  if (brainOn()) {
    view.talk = toViewChat(room.chatMessages.filter((c) => c.timestamp >= (match.dayStartedAt ?? 0)), only, TALK_MAX, TALK_MAX);
    const past = toPastTalk(room.chatMessages, match.dayStartedAt ?? 0, only, match.matchId);
    if (past.length) view.past = past;
    // a Wolf's head keeps hearing its own channel, by day too
    if (view.pack) view.wolfTalk = toWolfTalk(room.chatMessages, only, TALK_MAX);
  }
  view.pinned = match.botMinds?.table?.claims;
  view.sealed = match.botMinds?.table?.sealedDay ?? (match.elderSealActive ? match.round : undefined);
  view.acts = match.botMinds?.table?.acts;
  if (match.phaseEndsAt > Date.now()) view.left = Math.round((match.phaseEndsAt - Date.now()) / 1000);
  if (bot.roleId === 'seer') view.seen = seerChecks(match, bot.id);
  if (bot.roleId === 'elder' && !match.elderSealActive) view.lives = bot.elderLives ?? 2;
  if (step === 'witch') {
    view.witch = {
      healLeft: !bot.hasUsedHeal,
      poisonLeft: !bot.hasUsedPoison,
      victims: bot.hasUsedHeal ? [] : getDyingWolfVictimsForWitch(match.players, match.nightActions, match.wolfPupFrenzy),
    };
  }
  if (step === 'bodyguard') view.banned = match.players.filter((p) => p.protectedLastNight).map((p) => p.id);
  if (match.wolfPupFrenzy) view.frenzy = true;
  // Pack chat feeds only the wolves' own victim choice (never day prompts, never other roles).
  if (kind === 'night' && step === 'werewolf' && view.pack) {
    const wt = toWolfTalk(room.chatMessages, oneLang(room), brainOn() ? TALK_MAX : undefined);
    if (wt.length) view.wolfTalk = wt;
  }
  if (kind === 'vote') view.votes = match.dayVotes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  view.facts = onlineFacts(room, match);
  view.seed = `${match.matchId}`; // each bot reads the seats in an order of its own
  // Own vote while voting is open: public on the board, so the bot never denies or misstates it.
  if (kind !== 'night' && match.phase === 'day_voting') view.myVote = match.dayVotes.find((v) => v.voterId === bot.id && v.targetId)?.targetId ?? null;
  return view;
}

/** A DEAD bot's view for the Ghost channel: what a dead player's screen shows, and its own memory. No wolf channel. */
export function buildOnlineGhostView(room: Pick<RealtimeRoomState, 'chatMessages'> & Partial<Pick<RealtimeRoomState, 'participants'>>, match: OnlineMatchState, bot: Player): BotAiView {
  const view = buildBaseView('chat', oneLang(room) ?? 'both', match.round, bot, match.players, toViewChat(room.chatMessages, oneLang(room)), match.mayorId);
  view.ghostChannel = true;
  view.ghostTalk = toGhostTalk(room.chatMessages, oneLang(room), GHOST_LINES);
  view.roles = Object.fromEntries(match.players.map((p) => [p.id, p.roleId]));
  view.talk = toViewChat(room.chatMessages, oneLang(room), TALK_MAX, TALK_MAX);
  view.facts = onlineFacts(room, match);
  view.pinned = match.botMinds?.table?.claims;
  view.book = match.botMinds?.minds[bot.id]?.book;
  view.nights = match.botMinds?.minds[bot.id]?.nights;
  if (match.phase === 'day_voting') view.votes = match.dayVotes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  const pair = match.players.filter((p) => p.loverId).map((p) => plainName(p.name));
  const tonight = match.phase === 'night' ? nightDeeds(match.players, match.nightActions) : [];
  view.watch = [...(pair.length ? [`Đôi yêu nhau: ${pair.join(' và ')}.`] : []), ...(tonight.length ? [`Đêm nay tới lúc này: ${tonight.join('; ')}.`] : [])];
  return view;
}

/** Public facts for day prompts: deaths + earlier vote rounds from the match log, table-talk counts since the day began. */
export function onlineFacts(room: Pick<RealtimeRoomState, 'chatMessages'>, match: OnlineMatchState): PublicFacts {
  return buildPublicFacts({
    players: match.players,
    phase: match.phase === 'night' || match.phase === 'day_discussion' || match.phase === 'day_voting' ? match.phase : undefined,
    deaths: match.publicLog?.deaths,
    rounds: match.publicLog?.rounds.map((r) => ({ round: r.round, votes: r.votes.map((v) => ({ voter: v.voterId, target: v.targetId })), lynched: r.lynched })),
    chat: room.chatMessages,
    since: match.dayStartedAt ?? 0,
  });
}

export function createOnlineBotAi(o: OnlineBotAiOptions): BotAiHooks {
  const { ai, rooms } = o;
  const started = new Set<string>();
  const matchByRoom = new Map<string, number>();
  const voteInflight = new Map<string, number>();

  /** What is left of a person's night step when a bot Wolf's head picks for the pack. */
  const PACK_BITE_LEFT_MS = LOW_WAIT_MS + 2000;
  /** With nobody on the line (a whole table waiting out its grace) the bots keep to their scripted play: no calls. */
  const decide = (code: string, view: BotAiView, matchId: number) =>
    rooms.getRoom(code)?.participants.some((p) => !p.isBot && p.connected !== false)
      ? ai.decide(view, 'online', budgetOf(code, matchId), down.heard)
      : Promise.resolve(null);

  const forget = (code: string, matchId: number) => {
    // Bound memory: keys of finished matches are useless.
    for (const k of started) if (k.startsWith(`${code}:`) && !k.startsWith(`${code}:${matchId}:`)) started.delete(k);
  };

  /**
   * A person is in the pack: theirs is the bite. Should they still not have picked with ten seconds left, one bot Wolf's
   * own head (it read the pack's channel) picks, not the script.
   */
  function launchPackBite(code: string, match: OnlineMatchState): void {
    const step = match.phase === 'night' && !match.gate ? match.nightSchedule[match.nightStepIndex] : undefined;
    if (step?.key !== 'werewolf' || !ownWords(code)) return;
    const pack = match.players.filter((p) => p.isAlive && isInPack(match, p));
    const bots = pack.filter((p) => isAuto(match, p));
    const key = `${code}:${match.matchId}:${match.round}:h${match.nightStepIndex}`;
    if (!bots.length || bots.length === pack.length || started.has(key)) return;
    started.add(key);
    const expect = { matchId: match.matchId, round: match.round, stepIndex: match.nightStepIndex };
    const botId = bots[(match.round - 1) % bots.length].id;
    setTimeout(() => {
      let view: BotAiView | null = null;
      rooms.withLive(code, (room, m) => {
        const bot = m.players.find((p) => p.id === botId);
        const picked = m.players.some((p) => !isAuto(m, p) && m.wolfPackPicks[p.id]?.primary);
        if (bot && !picked && m.matchId === expect.matchId && m.phase === 'night' && m.nightStepIndex === expect.stepIndex) view = buildOnlineBotView('night', room, m, bot, 'werewolf');
        return false;
      });
      if (!view) return;
      const asked = view as BotAiView;
      void decide(code, asked, expect.matchId)
        .then((d) => d ?? decide(code, asked, expect.matchId))
        .then((d) => {
          if (d?.kind !== 'night') return;
          const changed = rooms.withLive(
            code,
            (_r, m) => {
              if (!applyBotPackBite(m, expect, d)) return false;
              nightThought((m.botMinds ??= emptyMinds()), botId, expect.round, d);
              if (d.book) mindOf(m.botMinds, botId).book = d.book;
              return true;
            },
            { silent: true }
          );
          if (changed) o.onChange(code, {});
        });
    }, Math.max(0, match.phaseEndsAt - Date.now() - PACK_BITE_LEFT_MS));
  }

  /** How long a read of the AI switch is waited for before the table plays as with the AI off. */
  const SWITCH_WAIT_MS = 5000;
  let lastRead: boolean | undefined;
  let gaveUp = false;
  /**
   * The AI switch. Unread (a server just woken, or the cache dropped for any room's new match) is not "off": the last
   * reading stands, and with none there is `undefined`, on which nothing scripted may speak or vote for a bot.
   */
  /** Four calls in a row not getting through: the switch reads off for a minute. */
  const down = breaker();

  function aiOn(): boolean | undefined {
    if (down.open()) return false;
    const now = ai.peek('online');
    if (now !== undefined) {
      gaveUp = false;
      return (lastRead = now);
    }
    return gaveUp ? false : lastRead;
  }
  /** Reads the switch; one that never comes counts as off. */
  function readSwitch(): Promise<void> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<void>((r) => {
      timer = setTimeout(() => {
        gaveUp = true;
        r();
      }, SWITCH_WAIT_MS);
    });
    return Promise.race([ai.warm(), late]).finally(() => clearTimeout(timer));
  }

  /** With the brain playing and calls left, every line under a bot's name is its own. */
  /** Bots play from their own heads here: a ballot cast for one follows what it said (botBrain.ts). */
  const headsPlay = (code: string): boolean => {
    const m = rooms.getMatchState(code);
    // the match's own calls spent reads as switched off too: the table and the ballots go the old way
    return aiOn() === true && brainOn() && (!m || ai.chatAllowed?.(budgetOf(code, m.matchId), 0, 1) !== false);
  };

  function ownWords(code: string): boolean {
    const room = rooms.getRoom(code);
    const match = rooms.getMatchState(code);
    // not read yet: hold the stock words and ballots (the engine asks this between the bots' own turns)
    if (aiOn() === undefined) void readSwitch();
    return Boolean(room && match && brainOn() && aiOn() !== false && ai.chatAllowed?.(budgetOf(code, match.matchId), 0, 1) !== false);
  }

  /** How long a night answer may take: with less left, a failed call is not asked again. */
  const NIGHT_ANSWER_MS = 12_000;

  function launchNight(code: string, match: OnlineMatchState, room: RealtimeRoomState): void {
    const job = getBotOnlyNightStep(match);
    if (!job) return;
    const key = `${code}:${match.matchId}:${match.round}:n${match.nightStepIndex}`;
    if (started.has(key) || match.botAiNightKey === key) return;
    if (aiOn() === undefined) return; // config not loaded yet: retry on the next poke
    started.add(key);
    match.botAiNightKey = key;
    if (!aiOn()) return;
    const expect = { matchId: match.matchId, round: match.round, stepIndex: match.nightStepIndex };
    const stepKey = job.step.key;
    // The wolf pack is one decision; every other role has one actor.
    // which of the pack speaks for it goes round with the nights
    const actors = stepKey === 'werewolf' ? [job.actors[(match.round - 1) % job.actors.length]] : job.actors;
    // the human-like pause never leaves a head less than it needs: the answer must land inside the step
    const left = Math.max(0, match.phaseEndsAt - Date.now());
    const wait = Math.min((o.nightThinkMs ?? (() => 0))(left), Math.max(1000, left - LOW_WAIT_MS));
    const ends = match.phaseEndsAt;
    // a failed call is asked again while the step can still use it, three tries at most
    const ask = (view: BotAiView, tries = 1): void =>
      void decide(code, view, match.matchId).then((d) => {
        if (!d && tries < 3 && isBrainTurn(view) && ends - Date.now() > NIGHT_ANSWER_MS && rooms.getMatchState(code)?.nightStepIndex === expect.stepIndex && ai.chatAllowed?.(budgetOf(code, expect.matchId), 0, 1) !== false)
          return ask(view, tries + 1);
        if (!d || d.kind !== 'night') return;
        // Silent: a version bump mid-step would tell HTTP pollers exactly when a night bot decided.
        const changed = rooms.withLive(
          code,
          (_r, m, bridge) => {
            if (!applyBotAiNightDecision(m, bridge, expect, d)) return false;
            // answered: a restart does not ask for this step again
            m.botAiNightDone = key;
            if (view.self) nightThought((m.botMinds ??= emptyMinds()), view.self.id, expect.round, d);
            if (d.book) mindOf((m.botMinds ??= emptyMinds()), view.self.id).book = d.book;
            return true;
          },
          { silent: true }
        );
        if (changed) o.onChange(code, {}); // hidden from clients; only marks the snapshot dirty
        else ai.noteFallback('online', 'night', 'đã qua bước này / không hợp lệ');
      });
    for (const bot of actors) {
      if (wait <= 0) {
        ask(buildOnlineBotView('night', room, match, bot, stepKey));
        continue;
      }
      // The rule-based pick is already in place; the bot's own reasoning arrives after a human-like pause, with fresh chat.
      setTimeout(() => {
        let view: BotAiView | null = null;
        rooms.withLive(code, (r, m) => {
          if (m.matchId === expect.matchId && m.round === expect.round && m.nightStepIndex === expect.stepIndex) view = buildOnlineBotView('night', r, m, bot, stepKey);
          return false;
        });
        if (view) ask(view);
      }, wait + Math.floor(Math.random() * 1500));
    }
  }

  const voteTimers = new Set<string>();

  /**
   * Staggered day votes: each bot has a slot in match.botVotePlan. At its slot the LLM is asked with the chat as it is THEN
   * (so persuasion before the slot counts); the engine casts the scripted pick if no answer arrives by the fallback time.
   */
  /** Whose AI budget a call of this match spends (see aiRef); a match saved before aiRef keeps its old key. */
  function budgetOf(code: string, matchId: number): { key: string; net?: string } {
    const m = rooms.getMatchState(code);
    return (m?.matchId === matchId && m.aiRef) || { key: `${code}:${matchId}` };
  }

  /** busy() counts these, and an early vote close waits for none of them: the room is told when one ends. */
  function voteDone(code: string): void {
    voteInflight.set(code, Math.max(0, (voteInflight.get(code) ?? 1) - 1));
    o.onIdle?.(code);
  }

  function launchVotes(code: string, match: OnlineMatchState, room: RealtimeRoomState): void {
    if (match.phase !== 'day_voting' || !match.botVotePlan?.length) return;
    const on = aiOn();
    if (on === undefined) return;
    if (!on) {
      // AI off: no waiting for an answer that will never come, the scripted pick lands at the slot itself.
      for (const e of match.botVotePlan) e.at = Math.min(e.at, e.askAt);
      return;
    }
    const expect = { matchId: match.matchId, round: match.round };
    const use = ai.matchUse?.(budgetOf(code, match.matchId));
    const short = Boolean(use && shortOf(use.cap, match.players.length));
    const brain = byBrain(code);
    // a seat that holds its ballot back gets a last turn of its own: the stock pick falls only after that
    if (brain) {
      for (const e of match.botVotePlan) e.at = Math.max(e.at, match.phaseEndsAt - 1500);
      // and every head is asked while its answer can still arrive, in the planned order
      const latest = Math.max(Date.now(), match.phaseEndsAt - LOW_WAIT_MS - 1000);
      const waiting = match.botVotePlan.filter((e) => !e.asked);
      const first = Math.min(...waiting.map((e) => e.askAt));
      const end = Math.max(...waiting.map((e) => e.askAt));
      if (end > latest) for (const e of waiting) e.askAt = Math.round(Math.min(first, latest) + ((e.askAt - first) * (latest - Math.min(first, latest))) / Math.max(1, end - first));
    }
    if (!brain && (isBigTable(match.players.length) || short)) {
      const table = ((match.botMinds ??= emptyMinds()).table ??= newTable());
      const n = use?.cap ? ballotAsks(use.cap - AFTER_KEPT, match.players.length, match.round, use.spent) : ASKERS;
      const asked = askers({ matchKey: `${match.matchId}`, day: match.round, seats: seatsOf(match), votes: match.dayVotes, chat: publicLines(room), table }, 'vote', n);
      // the others vote their own heads, at the moment their slot would have asked
      for (const e of match.botVotePlan) if (!e.asked && !asked.includes(e.botId)) Object.assign(e, { asked: true, head: true, at: e.askAt });
    }
    for (const e of match.botVotePlan) {
      const tk = `${code}:${match.matchId}:${match.round}:${e.botId}`;
      if (e.asked || voteTimers.has(tk)) continue;
      if (voteTimers.size > 300) voteTimers.clear();
      voteTimers.add(tk);
      const delay = Math.max(0, e.askAt - Date.now());
      if (delay === 0) askVote(code, expect, e.botId);
      else setTimeout(() => askVote(code, expect, e.botId), delay);
    }
    void room;
  }

  function askVote(code: string, expect: { matchId: number; round: number }, botId: string): void {
    if (byBrain(code)) return brainVote(code, expect, botId);
    let view: BotAiView | null = null;
    rooms.withLive(code, (r, m) => {
      if (m.phase !== 'day_voting' || m.matchId !== expect.matchId || m.round !== expect.round) return false;
      const ent = m.botVotePlan?.find((x) => x.botId === botId);
      const bot = m.players.find((p) => p.id === botId && isAuto(m, p) && p.isAlive);
      if (!ent || ent.asked || !bot) return false;
      ent.asked = true;
      view = buildOnlineBotView('vote', r, m, bot);
      const minds = (m.botMinds ??= emptyMinds());
      blindBallot(dressView(view, { minds, table: (minds.table ??= newTable()), seats: seatsOf(m), votes: m.dayVotes, matchKey: `${m.matchId}` }, botId));
      return false;
    });
    if (!view) return;
    voteInflight.set(code, (voteInflight.get(code) ?? 0) + 1);
    void decide(code, view, expect.matchId)
      .then((d) => {
        if (!d || d.kind !== 'vote') return;
        // First vote only: if the fallback already voted for this bot, a late answer must not flip it (a re-think does that on purpose).
        const changed = rooms.withLive(code, (r, m, bridge) => {
          const bot = m.players.find((p) => p.id === botId);
          // what the pack asked for moves the ballot by name: its words are in no question
          const to = bot ? packPick(m, bot, d.target, packWishToday(m, r.chatMessages), r.chatMessages) : d.target;
          if (m.dayVotes.some((v) => v.voterId === botId && v.targetId) || !applyBotAiVote(m, bridge, expect, botId, to)) return false;
          const name = (id: string) => plainName(m.players.find((p) => p.id === id)?.name ?? '?');
          const secret = bot?.roleId !== 'villager';
          recordVote((m.botMinds ??= emptyMinds()), botId, m.round, to, { ...ballotWords(d, to), secret, names: name, en: oneLang(r) === 'en' });
          const table = m.botMinds?.table;
          if (table && to !== CAMPFIRE_ABSTAIN_ID && shoutsVote(name(botId), () => rooms.rng())) tableAsk(table, botId, { t: 'voted', at: name(to), id: to }, Date.now());
          return true;
        });
        if (changed) o.onChange(code, { state: true });
        else ai.noteFallback('online', 'vote', 'đã qua bước này / không hợp lệ');
      })
      .finally(() => voteDone(code));
  }

  /** Its slot to vote: the same head as any other turn; what it says goes out, and the ballot is the one it chose. */
  function brainVote(code: string, expect: { matchId: number; round: number }, botId: string): void {
    const asked = rooms.withLive(code, (_r, m) => {
      const ent = m.botVotePlan?.find((x) => x.botId === botId);
      if (m.matchId !== expect.matchId || m.round !== expect.round || m.phase !== 'day_voting' || !ent || ent.asked) return false;
      return (ent.asked = true);
    });
    if (!asked) return;
    voteInflight.set(code, (voteInflight.get(code) ?? 0) + 1);
    void runDayTurn(botRoom(code, expect), { botId, why: 'vote', at: Date.now() })
      .then((to) => {
        // nothing chosen: it held its ballot (hold, below) or the call failed and the stock pick still falls
        if (!to) return;
        const changed = rooms.withLive(code, (r, m, bridge) => {
          if (m.dayVotes.some((v) => v.voterId === botId && v.targetId) || !applyBotAiVote(m, bridge, expect, botId, to)) return false;
          const name = (id: string) => plainName(m.players.find((p) => p.id === id)?.name ?? '?');
          recordVote((m.botMinds ??= emptyMinds()), botId, m.round, to, { secret: true, names: name, en: oneLang(r) === 'en' });
          return true;
        });
        if (changed) o.onChange(code, { state: true });
      })
      .finally(() => voteDone(code));
  }

  const PROP_VI = { tomato: 'ném cà chua', egg: 'ném trứng', water: 'tạt nước', rose: 'tặng hoa' } as const;
  const EMOTE_VI: Record<string, string> = { laugh: 'cười', accuse: 'chỉ tay', panic: 'hoảng', clap: 'vỗ tay', wave: 'vẫy', dance: 'nhảy' };
  /** Keeps what the yard just saw, for the bots to talk about. */
  function noteAct(code: string, from: string, act: { kind: 'emote'; emote: string } | { kind: 'prop'; prop: keyof typeof PROP_VI; to: string }): void {
    const m = rooms.getMatchState(code);
    const table = m?.botMinds?.table;
    const name = (id: string) => plainName(m?.players.find((p) => p.id === id)?.name ?? '?');
    if (table) tableNote(table, act.kind === 'prop' ? `${name(from)} ${PROP_VI[act.prop]} ${name(act.to)}` : `${name(from)} ${EMOTE_VI[act.emote] ?? act.emote}`);
  }

  /** Body language of a bot line: validated, rate-limited (2 per bot per round, 15 s apart), then broadcast like a human's. */
  const actLog = new Map<string, { n: number; at: number }>();
  function doAct(code: string, expect: { matchId: number; round: number }, botId: string, act: BotAct | null | undefined, text: string): void {
    const a = act ?? inferAct(text);
    if (!a) return;
    const key = `${code}:${expect.matchId}:${expect.round}:${botId}`;
    const log = actLog.get(key) ?? { n: 0, at: 0 };
    if (log.n >= 2 || Date.now() - log.at < 15_000) return;
    if (actLog.size > 400) actLog.clear();
    const res = rooms.recordBotAct(code, botId, a);
    if (!res) return;
    actLog.set(key, { n: log.n + 1, at: Date.now() });
    o.onChange(code, { emote: res.emote, prop: res.prop });
    noteAct(code, botId, a);
  }

  // ---------- the day's talk and second thoughts (botTable.ts) ----------

  const tableTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const dayPhase = (m: OnlineMatchState) => !m.gate && (m.phase === 'day_discussion' || m.phase === 'day_voting');

  const seatsOf = (m: OnlineMatchState) => m.players.map((p) => ({ id: p.id, name: plainName(p.name), alive: p.isAlive, bot: speaksFor(m, p) }));
  const publicLines = (room: RealtimeRoomState) =>
    room.chatMessages.filter((c) => !c.isSystem && !c.isGhost && !c.isWolf).map((c) => ({ id: c.id, senderId: c.senderId, text: (oneLang(room) === 'en' && c.textEn) || c.text, at: c.timestamp }));

  /** A person still waits and the day is over (or the speaker is gone): any living bot says something small. */
  function answerLate(code: string, matchId: number): void {
    let posted: RealtimeChatMessage | null = null;
    rooms.withLive(code, (room, m, bridge) => {
      const bots = m.players.filter((p) => p.isAlive && speaksFor(m, p));
      // a word on top of a verdict being read out is noise
      if (m.matchId !== matchId || m.phase === 'game_over' || m.gate || !bots.length) return false;
      const table = m.botMinds?.table;
      const late = lateLine(bots.map((b) => b.name), room.chatMessages.slice(-10).map((c) => c.text), Math.random, table?.used ?? []);
      if (!late) return false;
      const { at, line } = late;
      if (table) table.used = [...(table.used ?? []), (line as { key?: string }).key ?? line.vi];
      posted = { id: `bot_reply_late_${Date.now().toString(36)}_${bots[at].id}`, senderId: bots[at].id, senderName: bots[at].name, text: line.vi, textEn: line.en, timestamp: Date.now(), isSystem: false, isGhost: false };
      bridge.appendChat(posted);
      return true;
    });
    if (posted) o.onChange(code, { chat: posted });
  }

  /**
   * The match's calls are handed out by rank, not by share: night moves and first ballots (never held back), answers
   * to a person and claims, the mornings of day 2 and 3, re-thinking a ballot, idle talk, the private line for the
   * result screen. A rank may only spend what is not needed by those above it for the rest of the match, so a tight
   * cap is cut from the bottom.
   * ponytail: needs are rough counts off the living seats; tune them from the admin's call log if a rank starves.
   */
  function reserve(code: string, what: AskFor): number {
    const m = rooms.getMatchState(code);
    if (!m) return 0;
    const alive = m.players.filter((p) => p.isAlive).length;
    const bots = m.players.filter((p) => p.isAlive && isAuto(m, p)).length;
    const use = ai.matchUse?.(budgetOf(code, m.matchId));
    // bots' own heads: a ballot is never held back, an answer leaves the nights and ballots, talk leaves all three
    if (byBrain(code)) {
      if (what === 'vote') return 0;
      // ponytail: about two seats leave a day and half the bots act at night; a big table looks two days ahead
      const ahead = Math.min(Math.max(1, Math.ceil((alive - 2) / 2)), alive > 12 ? 2 : Infinity);
      const left = Array.from({ length: ahead }, (_, i) => Math.max(0, bots - 2 * i));
      const needed = left.reduce((sum, b) => sum + Math.ceil(b * 1.3) + Math.ceil(b / 2), 0);
      return needed + (what === 'owed' ? 0 : 3 * ahead);
    }
    if (use && shortOf(use.cap, m.players.length))
      return use.cap - dayLimit({ cap: use.cap - AFTER_KEPT, seats: m.players.length, day: m.round, what, ballotsDue: m.phase === 'day_discussion' ? Math.min(ASKERS, bots) : 0 });
    // about two seats leave the table a day. A big table cannot pay for the whole match anyway (its ballots alone pass
    // the usual cap), and planning as if it could leaves a person's question unanswered on day 1: look two days ahead
    const days = Math.min(Math.max(1, Math.ceil((alive - 2) / 2)), alive > 12 ? 2 : Infinity);
    const later = (perDay: (left: number) => number) => Array.from({ length: days }, (_, i) => perDay(Math.max(0, bots - 2 * i))).reduce((a, b) => a + b, 0);
    const ballots = later((b) => Math.ceil(b * 1.3));
    const answers = 3 * days;
    const mornings = m.round < 2 ? Math.max(0, bots - 1) + Math.max(0, bots - 3) : m.round === 2 ? Math.max(0, bots - 2) : 0;
    const rethinks = 3 * days;
    const talk = 4 * days;
    const rank = what === 'think' && m.round > 3 ? 'rethink' : what;
    const base = ballots + answers + mornings;
    // today's mornings are what is being asked for: only the days above come first
    // (the calls after the match are kept by the claim itself)
    return rank === 'owed' ? ballots : rank === 'think' ? ballots + answers : rank === 'rethink' ? base : rank === 'chatter' ? base + rethinks : base + rethinks + talk;
  }

  /** The room as one job of one match and day sees it. */
  function botRoom(code: string, expect: { matchId: number; round: number }): BotRoom {
    return {
      now: () => Date.now(),
      rng: () => rooms.rng(),
      sleep,
      pace: (ms) => o.paceMs?.(ms) ?? 0,
      typing: (typing) => o.onChange(code, { typing }),
      keep: (fn) => {
        let shown = false;
        rooms.withLive(
          code,
          (_r, m) => {
            if (m.matchId !== expect.matchId || !m.botMinds) return false;
            fn(m.botMinds);
            shown = m.phase === 'game_over';
            return true;
          },
          { silent: true }
        );
        // only a finished match shows thoughts: any other change stays on the server
        if (shown) o.onChange(code, { state: true });
      },
      act: (botId, act, text) => doAct(code, expect, botId, act, text),
      hold: (botId) =>
        void rooms.withLive(code, (_r, m) => {
          if (m.matchId === expect.matchId && m.round === expect.round) m.botVotePlan = m.botVotePlan?.filter((e) => e.botId !== botId);
          return false;
        }),
      late: () => answerLate(code, expect.matchId),
      dry: (what) => aiOn() === true && ai.chatAllowed?.(budgetOf(code, expect.matchId), 0, 1, reserve(code, what)) === false,
      ask: async (view, what, person) => {
        // a cold start (DO wake-up): read the settings rather than answer with a canned line
        if (ai.peek('online') === undefined) await readSwitch();
        if (aiOn() !== true) return null;
        // one budget for the whole match: idle talk gives way first, so votes and night moves still have a model
        const m = rooms.getMatchState(code);
        const n = what === 'owed' && m?.botReply?.round === expect.round ? m.botReply.n : 0;
        // short of calls, what waits on a person goes first and what only bots wait on goes last (bigTable.ts)
        const use = ai.matchUse?.(budgetOf(code, expect.matchId));
        const rank = m && use && !byBrain(code) && !isBigTable(m.players.length) && shortOf(use.cap, m.players.length) ? rankOf(what, view, person, new Set(m.players.filter((p) => !isAuto(m, p)).map((p) => plainName(p.name)))) : what;
        if (ai.chatAllowed?.(budgetOf(code, expect.matchId), n, 1, reserve(code, rank)) === false) return null;
        if (m && what === 'owed') m.botReply = { round: expect.round, n: n + 1, lastId: m.botReply?.lastId };
        return decide(code, view, expect.matchId);
      },
      live<T>(fn: (s: LiveTable) => T): T | undefined {
        let out: T | undefined;
        let posted: RealtimeChatMessage | null = null;
        let voted = false;
        rooms.withLive(code, (room, m, bridge) => {
          if (m.matchId !== expect.matchId || m.round !== expect.round || !dayPhase(m)) return false;
          const minds = (m.botMinds ??= emptyMinds());
          // read once however often lean is asked: a long chat costs milliseconds a read
          let said: ReturnType<typeof extractChatVoteSignals> | undefined;
          out = fn({
            matchKey: `${m.matchId}`,
            day: m.round,
            en: oneLang(room) === 'en',
            phase: m.phase as LiveTable['phase'],
            endsAt: m.phaseEndsAt,
            closing: m.phase === 'day_voting' && m.players.some((p) => p.isAlive && !isAuto(m, p)) && earlyVoteCloseAt(m, { ...bridge, aiBusy: undefined }) !== null,
            dayStartedAt: m.dayStartedAt ?? 0,
            minds,
            table: (minds.table ??= newTable()),
            seats: seatsOf(m),
            votes: m.dayVotes,
            chat: publicLines(room),
            checks: (id) => (m.players.find((p) => p.id === id)?.roleId === 'seer' ? seerChecks(m, id) : undefined),
            sealed: m.elderSealActive,
            lean: (id) => scriptedBallot(m, (said ??= extractChatVoteSignals(room.chatMessages, m.players)), id, []),
            view: (kind, botId) => {
              const bot = m.players.find((p) => p.id === botId && speaksFor(m, p) && p.isAlive);
              return bot ? buildOnlineBotView(kind, room, m, bot) : null;
            },
            post: (botId, line, id) => {
              const bot = m.players.find((p) => p.id === botId)!;
              posted = { id, senderId: botId, senderName: bot.name, text: line.vi, textEn: line.en, timestamp: Date.now(), isSystem: false, isGhost: false };
              bridge.appendChat(posted);
            },
            vote: (botId, target) => {
              const done = applyBotAiVote(m, bridge, expect, botId, target);
              voted ||= done;
              return done;
            },
          });
          return Boolean(posted) || voted;
        });
        // (a vote everybody has cast may be waiting for just this line)
        if (posted) (o.onChange(code, { chat: posted }), o.onIdle?.(code));
        if (voted) o.onChange(code, { state: true });
        return out;
      },
    };
  }

  /** The result is out: two or three bots react to it (afterMatch.ts). AI only: nothing canned stands in. */
  function afterTalk(code: string, matchId: number): void {
    let picks: ReturnType<typeof pickReactors> = [];
    rooms.withLive(code, (_room, m) => {
      if (m.matchId !== matchId || m.phase !== 'game_over' || !m.gameResult) return false;
      const trusts = Object.fromEntries(Object.entries(m.botMinds?.minds ?? {}).map(([id, mind]) => [id, mind.trusts]));
      const accused: Record<string, string[]> = {};
      for (const c of _room.chatMessages ?? []) if (!c.isSystem) (accused[c.senderId] ??= []).push(...stances(c.text, seatsOf(m)).against.map((x) => x.id));
      picks = pickReactors({ players: m.players, story: m.story, winner: m.gameResult.winner, trusts, accused }, () => rooms.rng());
      return false;
    });
    if (!picks.length) return;
    const on = <T,>(fn: (room: RealtimeRoomState, m: OnlineMatchState) => T): T | null => {
      let out: T | null = null;
      rooms.withLive(code, (room, m) => {
        if (m.matchId === matchId && m.phase === 'game_over') out = fn(room, m);
        return false;
      });
      return out;
    };
    void runAfterTalk(
      {
        view: (botId) =>
          on((room, m) => {
            const bot = m.players.find((p) => p.id === botId && p.isBot);
            const pick = picks.find((x) => x.botId === botId);
            if (!bot || !pick || !m.gameResult) return null;
            const view = buildOnlineBotView('chat', room, m, bot);
            view.after = { hook: pick.hook, winner: m.gameResult.winner, roles: Object.fromEntries(m.players.map((p) => [p.id, p.roleId])), ballots: matchBallots(m.story, m.players), hangs: matchHangs(m.story, m.players) };
            return view;
          }),
        name: (id) => plainName(rooms.getMatchState(code)?.players.find((p) => p.id === id)?.name ?? ''),
        theirs: () => {
          const bots = new Set(rooms.getMatchState(code)?.players.filter((p) => p.isBot).map((p) => p.id));
          return (rooms.getRoom(code)?.chatMessages ?? []).filter((c) => !c.isSystem && !bots.has(c.senderId)).map((c) => c.text);
        },
        ask: (view) => (aiOn() === true && ai.chatAllowed?.(budgetOf(code, matchId), 0, 1) !== false ? decide(code, view, matchId) : Promise.resolve(null)),
        typing: (playerId, ms) => o.onChange(code, { typing: { playerId, channel: 'main', ms } }),
        post: (botId, line) => {
          let posted: RealtimeChatMessage | null = null;
          rooms.withLive(code, (_room, m, bridge) => {
            const bot = m.players.find((p) => p.id === botId);
            if (m.matchId !== matchId || m.phase !== 'game_over' || !bot) return false;
            posted = { id: `bot_after_${matchId}_${botId}`, senderId: botId, senderName: bot.name, text: line.vi, textEn: line.en, timestamp: Date.now(), isSystem: false, isGhost: false };
            bridge.appendChat(posted);
            return true;
          });
          if (posted) o.onChange(code, { chat: posted });
        },
        sleep: (ms) => sleep(o.paceMs?.(ms) ?? 0),
        now: () => Date.now(),
        rng: () => rooms.rng(),
      },
      picks
    );
  }

  /** Shows the table what has happened, starts what is due, and sets one timer for what comes next. */
  /** The day is played by the bots' own heads (botDay.ts): AI on, and a table this is written for. */
  const byBrain = (code: string): boolean => headsPlay(code) && dayByBrain();

  function runTable(code: string): void {
    clearTimeout(tableTimers.get(code));
    tableTimers.delete(code);
    let jobs: TableJob[] = [];
    let expect = { matchId: 0, round: 0 };
    let nextAt: number | null = null;
    let unanswered = false;
    const brain = byBrain(code);
    rooms.withLive(code, (room, match) => {
      if (match.phase === 'lobby' || match.phase === 'game_over') return false;
      const minds = (match.botMinds ??= emptyMinds());
      const table = (minds.table ??= newTable());
      const now = Date.now();
      expect = { matchId: match.matchId, round: match.round };
      unanswered = tableSync(table, {
        now,
        matchKey: `${match.matchId}`,
        day: match.round,
        en: oneLang(room) === 'en',
        phase: dayPhase(match) ? match.phase : '',
        endsAt: match.phaseEndsAt,
        seats: seatsOf(match),
        chat: publicLines(room),
        dayStartedAt: match.dayStartedAt ?? 0,
        votes: match.dayVotes,
        minds,
        checks: (id) => (match.players.find((p) => p.id === id)?.roleId === 'seer' ? seerChecks(match, id) : undefined),
        sealed: match.elderSealActive,
        rng: () => rooms.rng(),
        pace: (ms) => o.paceMs?.(ms) ?? 0,
      });
      // nothing is left for a head to answer, or a finished vote would wait for it
      if (!brain && minds.talk) minds.talk.queue = [];
      if (brain) {
        // the table is only read for what was claimed out loud and thrown: dueTurns takes those, no prepared line is said
        unanswered = false;
        match.botDayLines = undefined;
        return false;
      }
      if (!dayPhase(match)) return false;
      // what the rule-based bots prepared this morning (a Seer's claim): said at the table's pace, in the bot's own words
      // not the same moment every dawn
      const spread = Math.max(0, Math.min(22_000, (match.phaseEndsAt - now) * 0.45));
      match.botDayLines?.forEach((l, i) => tableAsk(table, l.senderId, { t: 'seed', vi: l.text, en: l.textEn }, now + 3000 + rooms.rng() * spread + i * 4000));
      match.botDayLines = undefined;
      jobs = tableDue(table, now);
      nextAt = tableNextAt(table, now, match.phaseEndsAt);
      return false;
    });
    if (unanswered) answerLate(code, expect.matchId);
    if (brain) {
      const room = botRoom(code, expect);
      const turns = room.live((s) => dueTurns(s, Date.now(), () => rooms.rng())) ?? [];
      for (const turn of turns)
        void runDayTurn(room, turn).finally(() => {
          runTable(code);
          o.onIdle?.(code);
        });
      nextAt = room.live((s) => nextTurnAt(s, Date.now())) ?? null;
    }
    // a finished turn frees its seat: whatever waited for it starts now
    for (const job of jobs) void runTableJob(botRoom(code, expect), job).finally(() => {
      runTable(code);
      o.onIdle?.(code);
    });
    // nobody on the line: the table waits for the next thing that happens
    if (nextAt !== null && rooms.getRoom(code)?.participants.some((p) => !p.isBot && p.connected !== false)) {
      const timer = setTimeout(() => runTable(code), nextAt - Date.now());
      (timer as { unref?: () => void }).unref?.(); // the table alone never keeps a process up
      tableTimers.set(code, timer);
    }
  }

  const lanes = new Map<string, ReplyLane>();
  const COUNTER = { main: 'botReply', wolf: 'botWolfChat', ghost: 'botGhostChat' } as const;

  /** Who may write in this channel right now. */
  const inChannel = (match: OnlineMatchState, channel: ChatChannel, p: Player): boolean =>
    channel === 'wolf' ? canSeeWolfChat(p) && isInPack(match, p) : channel === 'ghost' ? canSeeGhostChat(p) : p.isAlive || match.phase === 'game_over';

  /**
   * The line in this channel a bot owes an answer to, if any. Alone in the channel, a person is owed one for their
   * newest line. With other people there, a bot answers at once only what calls for one, and otherwise `hold`s back.
   */
  function owedLine(room: RealtimeRoomState, match: OnlineMatchState, channel: ChatChannel): { line: RealtimeChatMessage; newest: string; hold: boolean; many: boolean } | undefined {
    // During the match the village channel is the table's (runTable); this lane answers the hidden channels and the reunion.
    if (match.phase === 'lobby' || (match.phase === 'game_over') !== (channel === 'main')) return undefined;
    const done = match[COUNTER[channel]]?.lastId;
    const open: RealtimeChatMessage[] = [];
    for (let i = room.chatMessages.length - 1; i >= 0 && room.chatMessages[i].id !== done; i--) {
      const m = room.chatMessages[i];
      if (m.isSystem || channelOfMessage(m) !== channel) continue;
      const p = match.players.find((x) => x.id === m.senderId);
      if (p && !isAuto(match, p) && inChannel(match, channel, p)) open.push(m);
    }
    if (!open.length) return undefined;
    const here = (id: string) => room.participants.find((x) => x.id === id)?.connected !== false;
    const many = match.players.filter((p) => !isAuto(match, p) && here(p.id) && inChannel(match, channel, p)).length > 1;
    const botNames = match.players.filter((p) => speaksFor(match, p) && inChannel(match, channel, p)).map((p) => p.name);
    const called = many ? open.find((m) => callsForBot(m.text, botNames)) : undefined;
    return { line: called ?? open[0], newest: open[0].id, hold: many && !called, many };
  }

  /** Bots that can answer there, the ones the line names first. One at a time where people are talking to each other. */
  function repliers(match: OnlineMatchState, channel: ChatChannel, text: string, many: boolean): Player[] {
    const bots = match.players.filter((p) => speaksFor(match, p) && inChannel(match, channel, p));
    const table = match.players.map((p) => p.name); // a word two players share calls neither
    const named = bots.filter((b) => mentionsName(text, b.name, table));
    const rest = bots.filter((b) => !named.includes(b)).sort(() => Math.random() - 0.5);
    return [...named, ...rest].slice(0, many || channel === 'main' ? 1 : GHOST_REPLIERS);
  }

  /** A person typed in this channel: queue one answer. */
  function answerChat(code: string, channel: ChatChannel): void {
    let key = '';
    let hold = false;
    rooms.withLive(code, (room, match) => {
      const owed = owedLine(room, match, channel);
      if (owed) {
        key = `${match.matchId}:${owed.line.id}`;
        hold = owed.hold;
      }
      return false;
    });
    if (!key) return;
    const laneId = `${code}:${channel}`;
    let lane = lanes.get(laneId);
    if (!lane) {
      if (lanes.size > 600) lanes.clear();
      lanes.set(laneId, (lane = createReplyLane(o.replyQuietMs ?? 0, (fn, ms) => void setTimeout(fn, ms))));
    }
    // A held line has no longest wait: as long as the people keep talking, the bots keep out.
    if (hold) lane.push(`${key}:hold`, () => replyTurn(code, channel), HOLD_MS, Infinity);
    else lane.push(key, () => replyTurn(code, channel));
  }

  /** Once a day the pack bot speaks first, if a living person can read it and the pack has not spoken yet. */
  function openPack(code: string, match: OnlineMatchState): void {
    if ((match.phase !== 'day_discussion' && match.phase !== 'day_voting') || match.botPackOpened === match.round) return;
    const pack = match.players.filter((p) => canSeeWolfChat(p) && isInPack(match, p));
    if (!pack.some((p) => !isAuto(match, p)) || !pack.some((p) => speaksFor(match, p))) return;
    match.botPackOpened = match.round;
    const expect = { matchId: match.matchId, round: match.round };
    setTimeout(() => {
      let job: AnswerJob | null = null;
      rooms.withLive(code, (room, m) => {
        if (m.matchId !== expect.matchId || m.round !== expect.round || (m.phase !== 'day_discussion' && m.phase !== 'day_voting')) return false;
        if (room.chatMessages.some((c) => c.isWolf && c.timestamp >= (m.dayStartedAt ?? 0))) return false;
        const bot = repliers(m, 'wolf', '', true)[0];
        if (!bot) return false;
        let view: BotAiView | null = null;
        if (aiOn() === true && ai.chatAllowed?.(budgetOf(code, m.matchId), 0, 1, reserve(code, 'chatter')) !== false) {
          view = buildOnlineBotView('chat', room, m, bot);
          view.wolfChannel = true;
        }
        job = { view, bot, humanText: '', prey: null, players: m.players, expect, id: `bot_wolfopen_${m.matchId}_${m.round}_${bot.id}`, opener: true };
        return false;
      });
      if (job) void answer(code, 'wolf', job, 0);
    }, OPEN_PACK_MS + Math.floor(Math.random() * OPEN_PACK_MS));
  }

  const ghostTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The dead person waiting in the channel of a match under way, if the AI may talk to them. */
  const ghostListener = (room: RealtimeRoomState, m: OnlineMatchState): boolean =>
    brainOn() && aiOn() === true && m.phase !== 'lobby' && m.phase !== 'game_over' &&
    m.players.some((p) => !isAuto(m, p) && canSeeGhostChat(p) && room.participants.find((x) => x.id === p.id)?.connected !== false) &&
    m.players.some((p) => speaksFor(m, p) && canSeeGhostChat(p));

  function armGhost(code: string, ms = GHOST_QUIET_MS): void {
    if (ghostTimers.has(code)) return;
    let listening = false;
    rooms.withLive(code, (room, m) => {
      listening = ghostListener(room, m);
      return false;
    });
    if (!listening) return;
    const timer = setTimeout(() => {
      ghostTimers.delete(code);
      openGhost(code);
    }, ms);
    (timer as { unref?: () => void }).unref?.();
    ghostTimers.set(code, timer);
  }

  /** One opening a round, and one more after each stretch of talk with a person in it. */
  function openGhost(code: string): void {
    let job: AnswerJob | null = null;
    let wait = 0;
    rooms.withLive(code, (room, m) => {
      if (!ghostListener(room, m)) return false;
      const lines = room.chatMessages.filter((c) => c.isGhost && !c.isSystem);
      wait = (lines.at(-1)?.timestamp ?? 0) + GHOST_QUIET_MS - Date.now();
      if (wait > 0) return false;
      const key = `${m.matchId}:${m.round}:${[...lines].reverse().find((c) => !c.senderId.startsWith('bot_') && !c.id.startsWith('bot_'))?.id ?? ''}`;
      if (m.botGhostOpened === key) return false;
      const bot = repliers(m, 'ghost', '', true)[0];
      if (!bot || ai.chatAllowed?.(budgetOf(code, m.matchId), 0, 1, reserve(code, 'chatter')) === false) return false;
      m.botGhostOpened = key;
      job = { view: buildOnlineGhostView(room, m, bot), bot, humanText: '', prey: null, players: m.players, expect: { matchId: m.matchId, round: m.round }, id: `bot_ghostopen_${m.matchId}_${m.round}_${Date.now().toString(36)}_${bot.id}`, opener: true };
      return false;
    });
    if (job) void answer(code, 'ghost', job, 0).then(() => armGhost(code));
    else if (wait > 0) armGhost(code, wait);
  }

  async function replyTurn(code: string, channel: ChatChannel): Promise<void> {
    const jobs: AnswerJob[] = [];
    rooms.withLive(code, (room, match) => {
      const owed = owedLine(room, match, channel);
      const field = COUNTER[channel];
      if (!owed) return false;
      const last = owed.line;
      // The count is per round; the last answered line is not, or a new round would answer yesterday's words again.
      const c = match[field]?.round === match.round ? match[field]! : (match[field] = { round: match.round, n: 0 });
      c.lastId = owed.newest;
      // After the match people are all at one table again: with more than one of them there, the bots stay out.
      if (match.phase === 'game_over' && room.participants.filter((x) => !x.isBot && x.connected !== false).length > 1) return true;
      const prey = match.players.filter((p) => p.isAlive && p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup');
      const heads = channel === 'wolf' && ownWords(code);
      const wish = channel === 'wolf' && match.phase === 'day_voting' && !heads ? packWishToday(match, room.chatMessages) : null;
      // each Wolf decides its own ballot, so each one hears what is asked while the vote is open
      const hearing = heads && match.phase === 'day_voting' ? match.players.filter((p) => speaksFor(match, p) && inChannel(match, channel, p)) : repliers(match, channel, last.text, owed.many);
      for (const bot of hearing) {
        // A ballot already in does not move on pack talk, so no model is asked: it might promise to.
        const current = wish ? match.dayVotes.find((v) => v.voterId === bot.id)?.targetId : undefined;
        const stuck = Boolean(wish && current && ((wish.target && wish.target !== current) || wish.spare.includes(current)));
        const useAi = !stuck && aiOn() === true && replyMayUseAi(channel, match.phase) && ai.chatAllowed?.(budgetOf(code, match.matchId), c.n, 1, reserve(code, channel === 'ghost' ? 'chatter' : 'owed')) !== false;
        c.n++;
        let view: BotAiView | null = null;
        if (useAi) {
          view = channel === 'ghost' ? buildOnlineGhostView(room, match, bot) : buildOnlineBotView('chat', room, match, bot);
          if (channel === 'main') view.replyTo = replyFrom(match.players.find((p) => p.id === last.senderId)!.name, last.text, bot.name, match.players.map((p) => p.name));
          if (channel === 'wolf') {
            view.wolfChannel = true;
            view.wolfTalk = toWolfTalk(room.chatMessages, oneLang(room), brainOn() ? TALK_MAX : undefined);
            if (match.phase === 'day_voting') view.votes = match.dayVotes.map((v) => ({ voter: v.voterId, target: v.targetId }));
          }
        }
        jobs.push({
          stuck,
          voted: Boolean(current),
          view,
          bot,
          humanText: last.text,
          prey: prey.length ? prey[Math.floor(Math.random() * prey.length)] : null,
          players: match.players,
          expect: { matchId: match.matchId, round: match.round },
          id: `bot_${channel === 'main' ? 'reply' : channel}_${match.matchId}_${match.round}_${c.n}_${bot.id}`,
        });
      }
      return false;
    });
    await Promise.all(jobs.map((j, i) => answer(code, channel, j, i)));
  }

  /** The canned line of the pack channel: about the bite at night, about the table by day. */
  /** The name this pack bot's ballot is on: null for a blank one, undefined with none in. */
  function castName(m: OnlineMatchState, id: string): string | null | undefined {
    const to = m.dayVotes.find((v) => v.voterId === id)?.targetId;
    return !to ? undefined : to === CAMPFIRE_ABSTAIN_ID ? null : plainName(m.players.find((p) => p.id === to)?.name ?? '?');
  }

  function packLine(j: AnswerJob, bot: Player, phase: OnlineMatchState['phase'], ballot: string | null | undefined, avoid?: string): { vi: string; en: string } {
    if (j.opener) return scriptedPackOpener(avoid);
    if (j.stuck && ballot !== undefined) return scriptedPackVoted(ballot);
    if (phase === 'night') return scriptedWolfReply(j.humanText, j.players, j.prey, Math.random, avoid);
    const wish = packVoteWish([j.humanText], j.players);
    const id = wish.target ?? wish.spare[0];
    const named = j.players.find((p) => p.id === id);
    return scriptedPackDayReply(
      named ? { name: plainName(named.name), spare: !wish.target, agree: j.voted || followsPack(bot.id, j.expect.round, named.id) } : null,
      avoid
    );
  }

  /** The ballot a Wolf moved from the pack's channel, on its own say-so. */
  function castPackVote(code: string, j: AnswerJob, target: string): void {
    const done = rooms.withLive(code, (_r, m, bridge) => {
      // only a ballot already cast moves: a first one here would show the Wolf voting ahead of the village
      // (its own voting turn reads the pack's channel, so it can still follow)
      const cast = m.dayVotes.find((v) => v.voterId === j.bot.id)?.targetId;
      if (!cast || cast === target) return false;
      return applyBotAiVote(m, bridge, j.expect, j.bot.id, target);
    });
    if (done) o.onChange(code, { state: true });
  }

  /** A person waiting in the channel sees the bot typing from the moment it starts to think. */
  async function answer(code: string, channel: ChatChannel, j: AnswerJob, i: number): Promise<void> {
    if (!j.view || !j.humanText) return void (await reply(code, channel, j, i));
    const dots = (ms: number) => o.onChange(code, { typing: { playerId: j.bot.id, channel, ms } });
    dots(LOW_WAIT_MS);
    let posted = false;
    try {
      posted = (await reply(code, channel, j, i)) === j.bot.id;
    } finally {
      if (!posted) dots(0);
    }
  }

  /** The id of the bot whose line landed. */
  async function reply(code: string, channel: ChatChannel, j: AnswerJob, i: number): Promise<string | void> {
    const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    let d: Awaited<ReturnType<AiService['decide']>> = null;
    if (j.view) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      d = await Promise.race([
        decide(code, j.view, j.expect.matchId).catch(() => null),
        new Promise<null>((r) => (timer = setTimeout(() => r(null), REPLY_DEADLINE_MS))),
      ]);
      clearTimeout(timer);
      if (!d && isGhostTurn(j.view)) return;
      // a bot's own head: one more try, then it keeps quiet. A stock line is for a table whose AI is off or spent
      if (!d && isBrainTurn(j.view)) {
        d = await decide(code, j.view, j.expect.matchId).catch(() => null);
        if (!d) return;
      }
    }
    const said = d?.kind === 'chat' && d.vi ? d : null;
    if (d?.kind === 'chat' && d.book) {
      const book = d.book;
      rooms.withLive(code, (_r, m) => {
        if (m.matchId === j.expect.matchId) mindOf((m.botMinds ??= emptyMinds()), j.bot.id).book = book;
        return false;
      });
    }
    if (channel === 'wolf' && d?.kind === 'chat' && d.vote) castPackVote(code, j, d.vote);
    if (d?.kind === 'chat' && d.quiet) return;
    // no ready-made ghost talk while the AI is on: nothing to say, or no calls left, is silence
    if (!said && channel === 'ghost' && brainOn() && aiOn() !== false) return;
    // A canned line arrives after a moment, like somebody typing it.
    // A dropped line is treated exactly like a model that failed: same canned line, same pace, whoever speaks.
    if (!said) await pause((channel === 'main' ? 900 : 1200) + i * 1800);

    // what would be said now, and by whom; null once there is nobody or nothing left to say it in
    const compose = (room: RealtimeRoomState, m: OnlineMatchState) => {
      // The phase may have turned while the bot was thinking: the answer is still owed, within the same match.
      if (m.matchId !== j.expect.matchId) return null;
      const can = (p: Player) => inChannel(m, channel, p);
      if (channel !== 'main' && m.phase === 'game_over') return null; // the channel is gone
      const live = m.players.find((p) => p.id === j.bot.id && can(p)) ?? m.players.find((p) => speaksFor(m, p) && can(p));
      if (!live) return null;
      const lastBot = [...room.chatMessages].reverse().find((c) => c.senderId.startsWith('bot_') && channelOfMessage(c) === channel)?.text;
      const own = said && live.id === j.bot.id ? said : null;
      // a head wrote this turn: nobody else says a stock line in its place
      if (!own && j.view && isBrainTurn(j.view)) return null;
      // calls are left, only kept back for ballots and nights: the pack's channel stays quiet, no stock line
      if (!own && channel === 'wolf' && ownWords(code)) return null;
      // after the match a ready-made line is for a table without AI: with it on, a turn that failed is silence
      if (!own && channel === 'main' && m.phase === 'game_over' && (aiOn() !== false || room.chatMessages.some((c) => c.id.startsWith('bot_after_')))) return null;
      const canned = () => (channel === 'wolf' ? packLine(j, live, m.phase, castName(m, live.id), lastBot) : channel === 'ghost' ? scriptedGhostReply(j.humanText, Math.random, lastBot) : scriptedAfterMatchReply(lastBot));
      const hidden = (l: { vi: string; en: string }) => (channel === 'main' ? l : { ...l, vi: inVoice(l.vi, plainName(live.name)) });
      const line = own ?? hidden(canned());
      return { live, own, line };
    };
    let next: ReturnType<typeof compose> = null;
    rooms.withLive(code, (room, m) => {
      next = compose(room, m);
      return false;
    });
    if (!next) return;
    const ready = next as NonNullable<ReturnType<typeof compose>>;
    const ms = typingMs(ready.line.vi!, personaOf(plainName(ready.live.name)));
    o.onChange(code, { typing: { playerId: ready.live.id, channel, ms } });
    await pause(o.paceMs?.(ms) ?? 0);

    let msg: RealtimeChatMessage | null = null;
    rooms.withLive(
      code,
      (_room, m, bridge) => {
        if (m.matchId !== j.expect.matchId || (channel !== 'main' && m.phase === 'game_over')) return false;
        // read at the moment it is posted: two packmates composing at once must not both take the last place
        // a head's own words stand: nothing rewrites them to follow the pack
        const line = channel === 'wolf' && !(ready.own && j.view && isBrainTurn(j.view)) ? packSay(m, _room.chatMessages, ready.live.id, ready.line as { vi: string; en: string }, () => scriptedPackVoted(castName(m, ready.live.id) ?? null)) : ready.line;
        msg = {
          id: j.id,
          senderId: ready.live.id,
          senderName: channel === 'ghost' ? `👻 ${ready.live.name}` : ready.live.name,
          text: line.vi!,
          textEn: line.en,
          timestamp: Date.now(),
          isSystem: false,
          isGhost: channel === 'ghost',
          ...(channel === 'wolf' ? { isWolf: true } : {}),
        };
        bridge.appendChat(msg);
        return true;
      },
      // Hidden channels: no version bump, see postChat.
      { silent: channel !== 'main' }
    );
    if (!msg) return;
    o.onChange(code, { chat: msg });
    return (msg as RealtimeChatMessage).senderId;
  }

  const hooks: BotAiHooks = {
    // False once the settings are read and AI is off: ballots then fall without waiting for an answer.
    wantsChat: () => aiOn() !== false,
    headsPlay, ownWords,
    busy: (code) => {
      const match = rooms.getMatchState(code);
      const table = match?.botMinds?.table;
      const minds = match?.botMinds;
      // an answer still coming, or a line written and not up yet: a vote everybody has cast waits for both
      const talk = match?.phase === 'day_voting' ? minds?.talk : undefined;
      const writing = Boolean(talk && (talk.typed?.length || Object.values(talk.busy).some((r) => r.asking)));
      return (voteInflight.get(code) ?? 0) > 0 || writing || Boolean(table && tablePending(table)) || Boolean(minds && dayPending({ minds }));
    },
    hear(code) {
      // Deferred like poke; after a DO wake-up the settings are read first, so the answer can still come from the AI.
      const answerHiddenLines = () =>
        queueMicrotask(() => {
          answerChat(code, 'wolf');
          answerChat(code, 'ghost');
          armGhost(code);
        });
      if (aiOn() === undefined) void readSwitch().then(answerHiddenLines);
      else answerHiddenLines();
    },
    poke(code) {
      const self = hooks;
      const matchNow = rooms.getMatchState(code)?.matchId;
      if (matchNow !== undefined && matchByRoom.get(code) !== matchNow) {
        // New match: re-read the admin settings right now instead of trusting a cache from the previous match.
        matchByRoom.set(code, matchNow);
        ai.invalidate();
      }
      // Deferred: poke is called from inside room mutations; never act on a half-updated room.
      queueMicrotask(() => {
        let warming = false;
        let verdict = 0;
        rooms.withLive(code, (room, match) => {
          // a match restored long after it ended gets no reactions
          if (match.phase === 'lobby' || (match.phase === 'game_over' && (match.botAfterTalked || Date.now() - match.phaseStartedAt > 15_000))) return false;
          // stale: a new match, or a cache gone old, is read afresh first; a read that never came is not waited for twice
          const warmed = readSwitch();
          if (ai.peek('online') === undefined && !gaveUp) {
            // Config not loaded yet (cold start / DO wake-up): act as soon as it is, never wait for the next room event.
            warming = true;
            // Nothing else follows this poke: with AI off it moves the bot votes earlier. Reported after it has run.
            void warmed.then(() => {
              self.poke(code);
              queueMicrotask(() => o.onIdle?.(code));
            });
            return false;
          }
          if (match.phase === 'game_over') {
            match.botAfterTalked = true;
            verdict = match.matchId;
            return false;
          }
          forget(code, match.matchId);
          openPack(code, match);
          launchNight(code, match, room);
          launchPackBite(code, match);
          launchVotes(code, match, room);
          return false;
        });
        if (verdict) afterTalk(code, verdict);
        if (!warming) {
          runTable(code);
          answerChat(code, 'main');
          answerChat(code, 'wolf');
          answerChat(code, 'ghost');
          armGhost(code);
        }
      });
    },
    // A bot hit by a person says something back, once a day.
    onProp(code, ev) {
      if (ev.propType !== 'tomato' && ev.propType !== 'egg' && ev.propType !== 'water' && ev.propType !== 'rose') return;
      const prop = ev.propType;
      let asked = false;
      rooms.withLive(code, (_room, match) => {
        if (!dayPhase(match)) return false;
        const human = match.players.find((p) => p.id === ev.fromPlayerId && !isAuto(match, p) && p.isAlive);
        const bot = match.players.find((p) => p.id === ev.targetPlayerId && speaksFor(match, p) && p.isAlive);
        noteAct(code, ev.fromPlayerId, { kind: 'prop', prop, to: ev.targetPlayerId });
        const key = `${code}:${match.matchId}:${match.round}:hit:${bot?.id}`;
        if (!human || !bot || started.has(key)) return false;
        started.add(key);
        const table = match.botMinds?.table;
        if (table?.key !== `${match.matchId}:${match.round}`) return false;
        tableAsk(table, bot.id, { t: 'hit', from: plainName(human.name), prop }, Date.now() + (o.paceMs?.(700) ?? 0));
        asked = true;
        return false;
      });
      if (asked) runTable(code);
    },
  };
  return hooks;
}
