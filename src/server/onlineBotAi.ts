// Online LLM bots. The engine stays synchronous and rule-based: it applies the classic bot decision first,
// then this director asks the LLM and, if the answer is legal AND the match is still in the same step/phase,
// overrides it. Any failure just leaves the rule-based decision in place (the game never waits on the LLM).
// Each call carries one bot's perspective only (the wolf pack shares one call). See game/botAi.ts.
import { getDyingWolfVictimsForWitch } from '../game/rules.ts';
import { ABSTAIN, JOKE_RE, REVOTE_COOLDOWN_MS, followsPack, packVoteWish, voteSayFor, buildBaseView, buildPublicFacts, hideNewWolves, inferAct, mentionsName, packFor, plainName, pickGrillTarget, pickRevoters, replyFrom, temperOf, toGhostTalk, toViewChat, toWolfTalk, type BotAct, type BotAiView, type PublicFacts } from '../game/botAi.ts';
import { GHOST_REPLIERS, HOLD_MS, callsForBot, canSeeGhostChat, canSeeWolfChat, channelOfMessage, replyMayUseAi, scriptedAfterMatchReply, scriptedDefence, scriptedGhostReply, scriptedPackDayReply, scriptedPackOpener, scriptedPackVoted, scriptedTableReply, scriptedWolfReply, type ChatChannel } from '../game/chatChannels.ts';
import { createReplyLane, type ReplyLane } from '../game/replyLane.ts';
import type { Player } from '../types/game.ts';
import {
  applyBotAiNightDecision,
  applyBotAiVote,
  asPlayed, botSeerMemory,
  getBotOnlyNightStep,
  isAuto,
  speaksFor,
  isInPack,
  packWishToday,
  type OnlineMatchState,
} from './onlineMatchEngine.ts';
import type { BotAiHooks, RealtimeChatMessage, RealtimeEmoteEvent, RealtimePropEvent, RealtimeRoomManager, RealtimeRoomState } from './realtimeRooms.ts';
import type { AiService } from './aiService.ts';

export interface OnlineBotAiOptions {
  ai: AiService;
  rooms: RealtimeRoomManager;
  /** Called after an async result changed a room: chat → broadcast that message, state → broadcast room state. */
  onChange: (code: string, what: { chat?: RealtimeChatMessage; state?: boolean; emote?: RealtimeEmoteEvent; prop?: RealtimePropEvent }) => void;
  /** Bot work that may move the room's next due time ended without onChange: see busy() and the late config in poke. */
  onIdle?: (code: string) => void;
  /**
   * Online players cannot skip a night step, so a bot "thinks" for part of the step like a person would:
   * given the time left in its step, how long to wait before asking the LLM. Default 0 (ask at once).
   */
  nightThinkMs?: (stepRemainingMs: number) => number;
  /** Human pacing: pause (ms) between two consecutive bot lines / re-think answers, so bots never speak in a burst. Default 0 (tests). */
  paceMs?: () => number;
  /** A bot answers once the typist pauses this long, so a burst of lines gets one answer. Default 0 (tests). */
  replyQuietMs?: number;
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
/** 1.5-3.5 s of "typing" between bot lines. */
export const humanPaceMs = (): number => 1500 + Math.floor(Math.random() * 2000);
export const humanNightThinkMs = (stepRemainingMs: number): number => Math.floor(stepRemainingMs * (0.25 + 0.35 * Math.random()));


/** Everything a night/vote/chat view may carry for ONE bot: own role + what that role legitimately knows. */
export function buildOnlineBotView(
  kind: BotAiView['kind'],
  room: Pick<RealtimeRoomState, 'chatMessages'>,
  match: OnlineMatchState,
  bot: Player,
  step?: BotAiView['step']
): BotAiView {
  const chat = toViewChat(room.chatMessages);
  const table = asPlayed(match);
  const view = buildBaseView(kind, 'both', match.round, table.find((p) => p.id === bot.id) ?? bot, table, chat, match.mayorId);
  if (step) view.step = step;
  const wolfSince = match.cursedWolfSince?.[bot.id];
  view.pack = packFor(bot, hideNewWolves(match.players, match.cursedWolfSince, match.round), wolfSince, match.round);
  // the roles as dealt: a turned Cursed or a Doppelganger's heir would name what happened in the night
  if (match.roleDeck?.length) view.deck = [...new Set(match.roleDeck)];
  if (!view.pack && wolfSince !== undefined && (bot.roleId === 'werewolf' || bot.roleId === 'wolf_pup')) view.newWolf = true;
  if (bot.loverId) view.lover = bot.loverId;
  if (kind !== 'night' && match.botNightMemory?.[bot.id]?.length) view.mem = match.botNightMemory[bot.id];
  if (bot.roleId === 'seer') {
    const memory = botSeerMemory(match, bot.id);
    const wolves = new Set(memory.wolves);
    const seen = new Map<string, boolean>();
    for (const id of memory.checked) seen.set(id, wolves.has(id));
    for (const id of wolves) seen.set(id, true);
    view.seen = [...seen].map(([id, wolf]) => ({ id, wolf }));
  }
  if (step === 'witch') {
    view.witch = {
      healLeft: !bot.hasUsedHeal,
      poisonLeft: !bot.hasUsedPoison,
      victims: getDyingWolfVictimsForWitch(match.players, match.nightActions, match.wolfPupFrenzy),
    };
  }
  if (step === 'bodyguard') view.banned = match.players.filter((p) => p.protectedLastNight).map((p) => p.id);
  if (match.wolfPupFrenzy) view.frenzy = true;
  // Pack chat feeds only the wolves' own victim choice (never day prompts, never other roles).
  if (kind === 'night' && step === 'werewolf' && view.pack) {
    const wt = toWolfTalk(room.chatMessages);
    if (wt.length) view.wolfTalk = wt;
  }
  if (kind === 'vote') view.votes = match.dayVotes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  // At the vote a pack bot weighs what its pack said today. Its village lines never see the channel.
  if (kind === 'vote' && view.pack) {
    const wt = toWolfTalk(room.chatMessages.filter((m) => m.timestamp >= (match.dayStartedAt ?? 0)));
    if (wt.length) view.wolfTalk = wt;
  }
  if (kind !== 'night') view.facts = onlineFacts(room, match);
  // Own vote while voting is open: public on the board, so the bot never denies or misstates it.
  if (kind !== 'night' && match.phase === 'day_voting') view.myVote = match.dayVotes.find((v) => v.voterId === bot.id && v.targetId)?.targetId ?? null;
  return view;
}

/** A DEAD bot's view for the Ghost channel: all roles + the ghost chat, none of the living bots' private knowledge. */
export function buildOnlineGhostView(room: Pick<RealtimeRoomState, 'chatMessages'>, match: OnlineMatchState, bot: Player): BotAiView {
  const view = buildBaseView('chat', 'both', match.round, bot, match.players, toViewChat(room.chatMessages), match.mayorId);
  view.ghostChannel = true;
  view.ghostTalk = toGhostTalk(room.chatMessages);
  view.roles = Object.fromEntries(match.players.map((p) => [p.id, p.roleId]));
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
  const chatInflight = new Set<string>();

  /** With nobody on the line (a whole table waiting out its grace) the bots keep to their scripted play: no calls. */
  const decide = (code: string, view: BotAiView, matchId: number) =>
    rooms.getRoom(code)?.participants.some((p) => !p.isBot && p.connected !== false)
      ? ai.decide(view, 'online', budgetOf(code, matchId))
      : Promise.resolve(null);

  const forget = (code: string, matchId: number) => {
    // Bound memory: keys of finished matches are useless.
    for (const k of started) if (k.startsWith(`${code}:`) && !k.startsWith(`${code}:${matchId}:`)) started.delete(k);
  };

  function launchNight(code: string, match: OnlineMatchState, room: RealtimeRoomState): void {
    const job = getBotOnlyNightStep(match);
    if (!job) return;
    const key = `${code}:${match.matchId}:${match.round}:n${match.nightStepIndex}`;
    if (started.has(key) || match.botAiNightKey === key) return;
    if (ai.peek('online') === undefined) return; // config not loaded yet: retry on the next poke
    started.add(key);
    match.botAiNightKey = key;
    if (!ai.peek('online')) return;
    const expect = { matchId: match.matchId, round: match.round, stepIndex: match.nightStepIndex };
    const stepKey = job.step.key;
    // The wolf pack is one decision; every other role has one actor.
    const actors = stepKey === 'werewolf' ? job.actors.slice(0, 1) : job.actors;
    const wait = (o.nightThinkMs ?? (() => 0))(Math.max(0, match.phaseEndsAt - Date.now()));
    const ask = (view: BotAiView) =>
      void decide(code, view, match.matchId).then((d) => {
        if (!d || d.kind !== 'night') return;
        // Silent: a version bump mid-step would tell HTTP pollers exactly when a night bot decided.
        const changed = rooms.withLive(code, (_r, m, bridge) => applyBotAiNightDecision(m, bridge, expect, d), { silent: true });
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
    const on = ai.peek('online');
    if (on === undefined) return;
    if (!on) {
      // AI off: no waiting for an answer that will never come, the scripted pick lands at the slot itself.
      for (const e of match.botVotePlan) if (!e.asked) e.at = Math.min(e.at, e.askAt);
      return;
    }
    const expect = { matchId: match.matchId, round: match.round };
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
    let view: BotAiView | null = null;
    rooms.withLive(code, (r, m) => {
      if (m.phase !== 'day_voting' || m.matchId !== expect.matchId || m.round !== expect.round) return false;
      const ent = m.botVotePlan?.find((x) => x.botId === botId);
      const bot = m.players.find((p) => p.id === botId && isAuto(m, p) && p.isAlive);
      if (!ent || ent.asked || !bot) return false;
      ent.asked = true;
      view = buildOnlineBotView('vote', r, m, bot);
      return false;
    });
    if (!view) return;
    voteInflight.set(code, (voteInflight.get(code) ?? 0) + 1);
    void decide(code, view, expect.matchId)
      .then((d) => {
        if (!d || d.kind !== 'vote') return;
        // First vote only: if the fallback already voted for this bot, a late answer must not flip it (a re-think does that on purpose).
        const changed = rooms.withLive(code, (_r, m, bridge) => !m.dayVotes.some((v) => v.voterId === botId && v.targetId) && applyBotAiVote(m, bridge, expect, botId, d.target));
        if (changed) o.onChange(code, { state: true });
        else ai.noteFallback('online', 'vote', 'đã qua bước này / không hợp lệ');
      })
      .finally(() => voteDone(code));
  }

  type Speaker = { id: string; senderId: string; senderName: string };

  /** Appends one bot line if the day discussion of that match/round is still running. queued = also drops it from the held-back list. */
  function postLine(code: string, expect: { matchId: number; round: number }, line: Speaker, vi: string, en: string | undefined, queued: boolean): void {
    let msg: RealtimeChatMessage | null = null;
    rooms.withLive(code, (_r, m, bridge) => {
      if (m.matchId !== expect.matchId || m.round !== expect.round) return false;
      if (queued ? m.phase !== 'day_discussion' : m.phase !== 'day_discussion' && m.phase !== 'day_voting') return false;
      if (queued) {
        const idx = m.botDayLines?.findIndex((l) => l.id === line.id) ?? -1;
        if (idx < 0) return false;
        m.botDayLines!.splice(idx, 1);
      }
      msg = {
        id: line.id,
        senderId: line.senderId,
        senderName: line.senderName,
        text: vi,
        textEn: en,
        timestamp: Date.now(),
        isSystem: false,
        isGhost: false,
      };
      bridge.appendChat(msg);
      return true;
    });
    if (msg) o.onChange(code, { chat: msg });
    else if (!queued) ai.noteFallback('online', 'chat', 'hết giờ thảo luận, bỏ câu trả lời');
  }

  /** Cold-start safety for prop reactions: they share the round's answer count but stay rare. */
  const PROP_REACTIONS_PER_ROUND = 6;
  const replyState = new Map<string, { busy: boolean }>();
  const actLog = new Map<string, { n: number; at: number }>();
  const propReply = new Map<string, Set<string>>();
  const revoteState = new Map<string, { key: string; lastId?: string; total: number; per: Map<string, number> }>();

  /** Body language of a bot line: validated, rate-limited (2 per bot per round, 15 s apart), then broadcast like a human's. */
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
    if (match.phase === 'lobby' || (match.phase === 'game_over' && channel !== 'main')) return undefined;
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
        if (ai.peek('online') === true && ai.chatAllowed?.(budgetOf(code, m.matchId)) !== false) {
          view = buildOnlineBotView('chat', room, m, bot);
          view.wolfChannel = true;
        }
        job = { view, bot, humanText: '', prey: null, players: m.players, expect, id: `bot_wolfopen_${m.matchId}_${m.round}_${bot.id}`, opener: true };
        return false;
      });
      if (job) void answer(code, 'wolf', job, 0);
    }, OPEN_PACK_MS + Math.floor(Math.random() * OPEN_PACK_MS));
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
      const human = match.players.find((p) => p.id === last.senderId)!;
      const prey = match.players.filter((p) => p.isAlive && p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup');
      const wish = channel === 'wolf' && match.phase === 'day_voting' ? packWishToday(match, room.chatMessages) : null;
      for (const bot of repliers(match, channel, last.text, owed.many)) {
        // A ballot already in does not move on pack talk, so no model is asked: it might promise to.
        const current = wish ? match.dayVotes.find((v) => v.voterId === bot.id)?.targetId : undefined;
        const stuck = Boolean(wish && current && ((wish.target && wish.target !== current) || wish.spare.includes(current)));
        const useAi = !stuck && ai.peek('online') === true && replyMayUseAi(channel, match.phase) && ai.chatAllowed?.(budgetOf(code, match.matchId), c.n) !== false;
        c.n++;
        let view: BotAiView | null = null;
        if (useAi) {
          view = channel === 'ghost' ? buildOnlineGhostView(room, match, bot) : buildOnlineBotView('chat', room, match, bot);
          if (channel === 'main') view.replyTo = replyFrom(human.name, last.text, bot.name, match.players.map((p) => p.name));
          if (channel === 'wolf') {
            view.wolfChannel = true;
            view.wolfTalk = toWolfTalk(room.chatMessages);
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
    if (!jobs.length) return;
    const main = replyState.get(code) ?? { busy: false };
    if (channel === 'main') {
      replyState.set(code, main);
      main.busy = true; // bot-to-bot questions wait while a person is being answered
    }
    try {
      await Promise.all(jobs.map((j, i) => answer(code, channel, j, i)));
    } finally {
      if (channel === 'main') main.busy = false;
    }
  }

  /** The canned line of the pack channel: about the bite at night, about the table by day. */
  function packLine(j: AnswerJob, bot: Player, phase: OnlineMatchState['phase'], avoid?: string): { vi: string; en: string } {
    if (j.opener) return scriptedPackOpener(avoid);
    if (j.stuck) return scriptedPackVoted(avoid);
    if (phase === 'night') return scriptedWolfReply(j.humanText, j.players, j.prey, Math.random, avoid);
    const wish = packVoteWish([j.humanText], j.players);
    const id = wish.target ?? wish.spare[0];
    const named = j.players.find((p) => p.id === id);
    return scriptedPackDayReply(
      named ? { name: plainName(named.name), spare: !wish.target, agree: j.voted || followsPack(bot.id, j.expect.round, named.id) } : null,
      avoid
    );
  }

  async function answer(code: string, channel: ChatChannel, j: AnswerJob, i: number): Promise<void> {
    const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    let d: Awaited<ReturnType<AiService['decide']>> = null;
    if (j.view) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      d = await Promise.race([
        decide(code, j.view, j.expect.matchId).catch(() => null),
        new Promise<null>((r) => (timer = setTimeout(() => r(null), REPLY_DEADLINE_MS))),
      ]);
      clearTimeout(timer);
    }
    const said = d?.kind === 'chat' && d.vi ? d : null;
    // A canned line arrives after a moment, like somebody typing it.
    // A dropped line is treated exactly like a model that failed: same canned line, same pace, whoever speaks.
    if (!said) await pause((channel === 'main' ? 900 : 1200) + i * 1800);

    let msg: RealtimeChatMessage | null = null;
    let speaker = j.bot;
    let act: BotAct | null | undefined;
    rooms.withLive(
      code,
      (room, m, bridge) => {
        // The phase may have turned while the bot was thinking: the answer is still owed, within the same match.
        if (m.matchId !== j.expect.matchId) return false;
        const can = (p: Player) => inChannel(m, channel, p);
        if (channel !== 'main' && m.phase === 'game_over') return false; // the channel is gone
        const live = m.players.find((p) => p.id === j.bot.id && can(p)) ?? m.players.find((p) => speaksFor(m, p) && can(p));
        if (!live) return false;
        const lastBot = [...room.chatMessages].reverse().find((c) => c.senderId.startsWith('bot_') && channelOfMessage(c) === channel)?.text;
        const own = said && live.id === j.bot.id ? said : null;
        const line =
          own ??
          (m.phase === 'game_over'
            ? scriptedAfterMatchReply(lastBot)
            : channel === 'wolf'
              ? packLine(j, live, m.phase, lastBot)
              : channel === 'ghost'
                ? scriptedGhostReply(j.humanText, Math.random, lastBot)
                : scriptedTableReply(j.humanText, lastBot));
        speaker = live;
        act = own?.act;
        msg = {
          id: j.id,
          senderId: live.id,
          senderName: channel === 'ghost' ? `👻 ${live.name}` : live.name,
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
    const posted = msg as RealtimeChatMessage;
    if (channel === 'main' && said) doAct(code, j.expect, speaker.id, act, posted.text);
  }

  /**
   * While voting is open a living human argued: up to 3 bots (named ones first) with a vote on record may reconsider it
   * (keep, switch target, or abstain). Max 2 reconsiderations per bot and 8 calls per round.
   */
  function maybeRevote(code: string, only?: { voterIds: string[] }): void {
    if (ai.peek('online') !== true) return;
    const jobs: Array<{ view: BotAiView; bot: Player; current: string; expect: { matchId: number; round: number }; arguer: string }> = [];
    rooms.withLive(code, (room, match) => {
      if (match.phase !== 'day_voting' || match.gate) return false;
      const key = `${match.matchId}:${match.round}`;
      const last = [...room.chatMessages].reverse().find((m) => !m.isSystem && !m.isGhost && !m.isWolf);
      let st = revoteState.get(code);
      // First look at this vote round: whatever was said during the discussion is old news and must not trigger a re-think.
      if (!st || st.key !== key) revoteState.set(code, (st = { key, total: 0, per: new Map(), lastId: last?.id }));
      if (!only) {
        if (!last || last.id === st.lastId) return false;
        st.lastId = last.id;
        if (!match.players.some((p) => p.id === last.senderId && !isAuto(match, p) && p.isAlive)) return false;
      }
      const voters = match.players.filter(
        (p) =>
          isAuto(match, p) && p.isAlive && (st!.per.get(p.id) ?? 0) < 2 && match.dayVotes.some((v) => v.voterId === p.id) && (!only || only.voterIds.includes(p.id)) &&
          // a bot that just changed its vote holds it for a while (no flip-flopping within seconds)
          !(match.botVoteSwitch?.[p.id]?.round === match.round && Date.now() - match.botVoteSwitch[p.id].at < REVOTE_COOLDOWN_MS)
      );
      // Bots currently voting the arguing human are the ones the plea is aimed at: they reconsider first (as in Solo).
      const named = voters.filter((b) => !only && last && (mentionsName(last.text, b.name, match.players.map((p) => p.name)) || match.dayVotes.some((v) => v.voterId === b.id && v.targetId === last.senderId)));
      const pool = pickRevoters(voters, named, 3);
      for (const bot of pool) {
        if (st.total >= 10) break;
        st.total++;
        st.per.set(bot.id, (st.per.get(bot.id) ?? 0) + 1);
        const current = match.dayVotes.find((v) => v.voterId === bot.id)!.targetId;
        const view = buildOnlineBotView('vote', room, match, bot);
        // A pack bot reconsiders exactly like a villager bot: from the table alone. Its pack's wish was for the first
        // ballot only, since a vote that moves only when the pack talked names the Wolf.
        delete view.wolfTalk;
        const spokeLast = last ? match.players.find((p) => p.id === last.senderId) : undefined;
        const lastSw = match.botVoteSwitch?.[bot.id];
        view.revote = {
          current,
          temper: temperOf(bot.id),
          ...(lastSw && lastSw.round === match.round ? { switched: { from: lastSw.from, to: lastSw.to, agoSec: Math.round((Date.now() - lastSw.at) / 1000) } } : {}),
        };
        jobs.push({ view, bot, current, expect: { matchId: match.matchId, round: match.round }, arguer: spokeLast ? plainName(spokeLast.name) : '' });
      }
      return false;
    });
    jobs.forEach((j, i) => {
      // Each bot "thinks" on its own: the re-think calls start a few seconds apart instead of all at once.
      const gap = (o.paceMs?.() ?? 0) * (i + (i > 0 ? 0.5 : 0));
      voteInflight.set(code, (voteInflight.get(code) ?? 0) + 1);
      const go = () => void decide(code, j.view, j.expect.matchId)
        .then((d) => {
          if (!d || d.kind !== 'vote' || d.target === j.current) return;
          let hadVote = true;
          const changed = rooms.withLive(code, (_r, m, bridge) => {
            const prev = m.dayVotes.find((v) => v.voterId === j.bot.id && v.targetId)?.targetId;
            hadVote = Boolean(prev);
            const done = applyBotAiVote(m, bridge, j.expect, j.bot.id, d.target);
            if (done && prev) (m.botVoteSwitch ??= {})[j.bot.id] = { round: m.round, at: Date.now(), from: prev, to: d.target };
            return done;
          });
          if (!changed) return;
          o.onChange(code, { state: true });
          // A bot that changes its mind says why in one short line; the sentence is checked against the vote that was really cast.
          const say = voteSayFor(j.view, d, { hadVote, arguer: j.arguer });
          const n = (revoteState.get(code)?.per.get(j.bot.id) ?? 1);
          postLine(code, j.expect, { id: `bot_rv_${j.expect.matchId}_${j.expect.round}_${j.bot.id}_${n}`, senderId: j.bot.id, senderName: j.bot.name }, say.vi, say.en, false);
        })
        .finally(() => voteDone(code));
      if (gap > 0) setTimeout(go, gap);
      else go();
    });
  }

  /**
   * A BOT leads the lynch vote (>= 2 votes): it defends itself once per round with an LLM line, then the bots that
   * voted it reconsider (same budget/rules as when a human argues). Only public facts (who voted whom) go in the view.
   */
  function maybeDefend(code: string): void {
    if (ai.peek('online') !== true) return;
    let job: { view: BotAiView; speaker: Speaker; expect: { matchId: number; round: number }; voters: string[] } | null = null;
    rooms.withLive(code, (room, match) => {
      if (match.phase !== 'day_voting' || match.gate) return false;
      const st = replyState.get(code) ?? { busy: false };
      replyState.set(code, st);
      if (st.busy) return false;
      const done = match.botDefend?.round === match.round ? match.botDefend.ids : [];
      if (done.length >= 2) return false;
      const tally = new Map<string, string[]>();
      for (const v of match.dayVotes) if (v.targetId !== ABSTAIN) tally.set(v.targetId, [...(tally.get(v.targetId) ?? []), v.voterId]);
      const lead = [...tally.entries()]
        .filter(([id, by]) => by.length >= 2 && !done.includes(id) && match.players.some((p) => p.id === id && isAuto(match, p) && p.isAlive))
        .sort((a, b) => b[1].length - a[1].length)[0];
      if (!lead) return false;
      const bot = match.players.find((p) => p.id === lead[0])!;
      match.botDefend = { round: match.round, ids: [...done, bot.id] };
      const view = buildOnlineBotView('chat', room, match, bot);
      view.defend = { votes: lead[1].length, by: lead[1].filter((x) => x !== bot.id) };
      st.busy = true;
      job = {
        view,
        voters: lead[1],
        speaker: { id: `bot_defend_${match.matchId}_${match.round}_${bot.id}`, senderId: bot.id, senderName: bot.name },
        expect: { matchId: match.matchId, round: match.round },
      };
      return false;
    });
    if (!job) return;
    const j = job as { view: BotAiView; speaker: Speaker; expect: { matchId: number; round: number }; voters: string[] };
    void decide(code, j.view, j.expect.matchId)
      .then((d) => {
        // No words from the model (failed, or dropped): the defence is still made, the same way for any bot.
        const own = d?.kind === 'chat' && d.vi ? d : null;
        const say = own ?? scriptedDefence();
        postLine(code, j.expect, j.speaker, say.vi!, say.en, false);
        if (own) doAct(code, j.expect, j.speaker.senderId, own.act, say.vi!);
        // The voters hear the defence and may change their vote or abstain.
        maybeRevote(code, { voterIds: j.voters });
      })
      .finally(() => {
        const st = replyState.get(code);
        if (st) st.busy = false;
      });
  }

  const GRILL_THREADS = 2; // bot-to-bot cross-examinations per day round (each = question + answer + maybe a reaction = 2-3 calls)
  const grillSched = new Map<string, string>();
  const grillBusy = new Set<string>();

  /** Schedules this day's bot-to-bot questions at scattered moments (RAM timers; the per-round cap itself is persisted on the match). */
  function scheduleGrills(code: string, match: OnlineMatchState): void {
    if (match.phase !== 'day_discussion' || match.gate || ai.peek('online') !== true) return;
    const key = `${match.matchId}:${match.round}`;
    if (grillSched.get(code) === key) return;
    if (grillSched.size > 200) grillSched.clear();
    grillSched.set(code, key);
    const done = match.botGrill?.round === match.round ? match.botGrill.threads : 0;
    const expect = { matchId: match.matchId, round: match.round };
    const left = match.phaseEndsAt - Date.now();
    for (let i = done; i < GRILL_THREADS; i++) {
      const at = (i === 0 ? 9000 : 28_000) + Math.floor(Math.random() * 8000);
      if (at > left - 9000) break; // not enough discussion left for a question + answer
      setTimeout(() => runGrill(code, expect, 0), at);
    }
  }

  /** One short thread: bot A questions someone, a bot target answers from its own role, A may react. Humans keep priority. */
  function runGrill(code: string, expect: { matchId: number; round: number }, tries: number): void {
    if (ai.peek('online') !== true) return;
    type Job = { view: BotAiView; asker: Player; target: Player; n: number; targetSpeaks: boolean };
    let job: Job | null = null;
    let retry = false;
    rooms.withLive(code, (room, match) => {
      if (match.phase !== 'day_discussion' || match.matchId !== expect.matchId || match.round !== expect.round) return false;
      const g = match.botGrill?.round === match.round ? match.botGrill : (match.botGrill = { round: match.round, threads: 0, calls: 0 });
      if (g.threads >= GRILL_THREADS) return false;
      const lastHuman = [...room.chatMessages].reverse().find((m) => !m.isSystem && !m.isGhost && !m.isWolf && match.players.some((p) => p.id === m.senderId && !isAuto(match, p)));
      // Humans first: while someone is being answered or just spoke, wait a little (max 3 tries, then skip this thread).
      if (grillBusy.has(code) || replyState.get(code)?.busy || (lastHuman && Date.now() - lastHuman.timestamp < 8000)) {
        retry = tries < 3;
        return false;
      }
      const facts = onlineFacts(room, match);
      const bots = match.players.filter((p) => speaksFor(match, p) && p.isAlive);
      if (bots.length === 0) return false;
      // The asker is a bot that has said little so far.
      const said = new Map(facts.said.map((x) => [x.id, x.n]));
      const asker = [...bots].sort((a, b) => (said.get(a.id) ?? 0) - (said.get(b.id) ?? 0) + (Math.random() - 0.5))[0];
      const view0 = buildOnlineBotView('chat', room, match, asker);
      const grill = pickGrillTarget(asker.id, view0.players, facts, view0.pack ?? [], Math.random, g.asked ?? []);
      const target = grill && match.players.find((p) => p.id === grill.to);
      if (!grill || !target) return false;
      const askedTexts = (g.asked ?? []).map((a) => a.text).filter((t): t is string => Boolean(t));
      view0.grill = askedTexts.length ? { ...grill, asked: askedTexts.slice(-4) } : grill;
      (g.asked ??= []).push({ to: grill.to, why: grill.why });
      g.threads++;
      g.calls++;
      grillBusy.add(code);
      job = { view: view0, asker, target, n: g.threads, targetSpeaks: speaksFor(match, target) };
      return false;
    });
    if (retry) return void setTimeout(() => runGrill(code, expect, tries + 1), 6000 + Math.floor(Math.random() * 3000));
    if (!job) return;
    const { view, asker, target, n, targetSpeaks } = job as Job;
    const done = () => grillBusy.delete(code);
    const mk = (tag: string, bot: Player) => ({ id: `bot_${tag}_${expect.matchId}_${expect.round}_${n}_${bot.id}`, senderId: bot.id, senderName: bot.name });
    void decide(code, view, expect.matchId)
      .then((q) => {
        if (!q || q.kind !== 'chat' || !q.vi) return done();
        postLine(code, expect, mk('q', asker), q.vi, q.en, false);
        rooms.withLive(code, (_r, m) => {
          const ent = m.botGrill?.round === expect.round ? m.botGrill.asked?.[n - 1] : undefined;
          if (ent) ent.text = q.vi;
          return false;
        });
        doAct(code, expect, asker.id, q.act, q.vi);
        if (!targetSpeaks) return done(); // a human answers for themselves (and bots reply to humans through answerChat)
        // The questioned bot answers from its own role, a few seconds later.
        setTimeout(() => {
          let ansView: BotAiView | null = null;
          rooms.withLive(code, (room, match) => {
            const t = match.players.find((p) => p.id === target.id && p.isAlive);
            if (!t || (match.phase !== 'day_discussion' && match.phase !== 'day_voting') || match.matchId !== expect.matchId || match.round !== expect.round) return false;
            if (match.botGrill) match.botGrill.calls++;
            ansView = buildOnlineBotView('chat', room, match, t);
            ansView.replyTo = { from: plainName(asker.name), text: q.vi!.slice(0, 200), toMe: true };
            return false;
          });
          if (!ansView) return done();
          void decide(code, ansView, expect.matchId)
            .then((a) => {
              if (!a || a.kind !== 'chat' || !a.vi) return;
              postLine(code, expect, mk('a', target), a.vi, a.en, false);
              doAct(code, expect, target.id, a.act, a.vi);
              if (Math.random() < 0.5) return;
              // The asker reacts to the answer (accepts or pushes back).
              setTimeout(() => {
                let reactView: BotAiView | null = null;
                rooms.withLive(code, (room, match) => {
                  const t = match.players.find((p) => p.id === asker.id && p.isAlive);
                  if (!t || match.phase !== 'day_discussion' || match.matchId !== expect.matchId || match.round !== expect.round) return false;
                  if (match.botGrill) match.botGrill.calls++;
                  reactView = buildOnlineBotView('chat', room, match, t);
                  reactView.replyTo = { from: plainName(target.name), text: a.vi!, toMe: true, followUp: true };
                  return false;
                });
                if (!reactView) return;
                void decide(code, reactView, expect.matchId).then((r) => {
                  if (r && r.kind === 'chat' && r.vi) {
                    postLine(code, expect, mk('r', asker), r.vi, r.en, false);
                    doAct(code, expect, asker.id, r.act, r.vi);
                  }
                });
              }, 3500 + Math.floor(Math.random() * 3000));
            })
            .finally(done);
        }, 3000 + Math.floor(Math.random() * 3000));
      })
      .catch(done);
  }

  /** Posts held-back scripted day lines one at a time: LLM line if available, else the scripted one. */
  function pumpChat(code: string): void {
    if (chatInflight.has(code)) return;
    let next: NonNullable<OnlineMatchState['botDayLines']>[number] | undefined;
    let view: BotAiView | null = null;
    let expect = { matchId: 0, round: 0 };
    rooms.withLive(code, (room, match) => {
      // A held line of a seat whose owner is back is theirs to say, or not.
      match.botDayLines = match.botDayLines?.filter((l) => match.players.some((p) => p.id === l.senderId && isAuto(match, p)));
      const line = match.phase === 'day_discussion' ? match.botDayLines?.[0] : undefined;
      if (!line) {
        match.botDayLines = undefined;
        return false;
      }
      next = line;
      expect = { matchId: match.matchId, round: match.round };
      const bot = match.players.find((p) => p.id === line.senderId && p.isAlive);
      if (bot && ai.peek('online')) view = buildOnlineBotView('chat', room, match, bot);
      return false;
    });
    if (!next) return;
    const line = next;
    const post = (vi: string, en: string | undefined) => postLine(code, expect, line, vi, en, true);
    if (!view) {
      post(line.text, line.textEn); // AI off/unavailable for this speaker: classic line, same moment as before
      pumpChat(code);
      return;
    }
    chatInflight.add(code);
    void decide(code, view, expect.matchId)
      .then((d) => {
        if (d && d.kind === 'chat' && d.vi) {
          post(d.vi, d.en);
          doAct(code, expect, line.senderId, d.act, d.vi);
        } else post(line.text, line.textEn);
      })
      .finally(() => {
        chatInflight.delete(code);
        const gap = o.paceMs?.() ?? 0;
        if (gap > 0) setTimeout(() => pumpChat(code), gap);
        else pumpChat(code);
      });
  }

  const hooks: BotAiHooks = {
    // Hold scripted lines while config is still loading (undefined after DO hibernation); if AI turns out to be off, pumpChat posts them immediately.
    wantsChat: () => ai.peek('online') !== false,
    busy: (code) => (voteInflight.get(code) ?? 0) > 0,
    hear(code) {
      // Deferred like poke; after a DO wake-up the settings are read first, so the answer can still come from the AI.
      const answerHiddenLines = () =>
        queueMicrotask(() => {
          answerChat(code, 'wolf');
          answerChat(code, 'ghost');
        });
      if (ai.peek('online') === undefined) void ai.warm().then(answerHiddenLines);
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
        rooms.withLive(code, (room, match) => {
          if (match.phase === 'game_over' || match.phase === 'lobby') return false;
          const warmed = ai.warm();
          if (ai.peek('online') === undefined) {
            // Config not loaded yet (cold start / DO wake-up): act as soon as it is, never wait for the next room event.
            warming = true;
            // Nothing else follows this poke: with AI off it moves the bot votes earlier. Reported after it has run.
            void warmed.then(() => {
              self.poke(code);
              queueMicrotask(() => o.onIdle?.(code));
            });
            return false;
          }
          forget(code, match.matchId);
          openPack(code, match);
          launchNight(code, match, room);
          launchVotes(code, match, room);
          scheduleGrills(code, match);
          return false;
        });
        if (!warming) {
          pumpChat(code);
          answerChat(code, 'main');
          answerChat(code, 'wolf');
          answerChat(code, 'ghost');
          maybeRevote(code);
          maybeDefend(code);
        }
      });
    },
    onProp(code, ev, warmed = false) {
      // Cold start (DO just woke up): the AI config is not loaded yet, so load it once and then handle the throw.
      if (ai.peek('online') === undefined && !warmed) {
        void ai.warm().then(() => hooks.onProp?.(code, ev, true));
        return;
      }
      if (ai.peek('online') !== true) return;
      if (ev.propType !== 'tomato' && ev.propType !== 'egg' && ev.propType !== 'water' && ev.propType !== 'rose') return;
      let job: { view: BotAiView; speaker: Speaker; expect: { matchId: number; round: number } } | null = null;
      rooms.withLive(code, (room, match) => {
        if (match.phase !== 'day_discussion' && match.phase !== 'day_voting') return false;
        const human = match.players.find((p) => p.id === ev.fromPlayerId && !isAuto(match, p) && p.isAlive);
        const bot = match.players.find((p) => p.id === ev.targetPlayerId && speaksFor(match, p) && p.isAlive);
          if (!human || !bot) return false;
        const st = replyState.get(code) ?? { busy: false };
        replyState.set(code, st);
        if (match.botReply?.round !== match.round) match.botReply = { round: match.round, n: 0, lastId: match.botReply?.lastId };
        const br = match.botReply;
        if (st.busy || br.n >= PROP_REACTIONS_PER_ROUND) return false;
        const pk = `${code}:${match.matchId}:${match.round}`;
        let seen = propReply.get(pk);
        if (!seen) {
          if (propReply.size > 200) propReply.clear();
          propReply.set(pk, (seen = new Set()));
        }
          if (seen.has(bot.id)) return false;
        seen.add(bot.id);
        const view = buildOnlineBotView('chat', room, match, bot);
        view.hitBy = { from: human.name.replace(/\s*\((?:bot|Bot)\)\s*$/, '').trim(), prop: ev.propType };
        st.busy = true;
        br.n++;
        job = {
          view,
          speaker: { id: `bot_prop_${match.matchId}_${match.round}_${br.n}_${bot.id}`, senderId: bot.id, senderName: bot.name },
          expect: { matchId: match.matchId, round: match.round },
        };
        return false;
      });
      if (!job) return;
      const j = job as { view: BotAiView; speaker: Speaker; expect: { matchId: number; round: number } };
      void decide(code, j.view, j.expect.matchId)
        .then((d) => {
          if (d && d.kind === 'chat' && d.vi) {
            postLine(code, j.expect, j.speaker, d.vi, d.en, false);
            doAct(code, j.expect, j.speaker.senderId, d.act, d.vi);
          }
        })
        .finally(() => {
          const st = replyState.get(code);
          if (st) st.busy = false;
        });
    },
  };
  return hooks;
}
