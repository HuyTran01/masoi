import { headBallot } from '../game/bigTable.ts';
import { doomedMate } from '../game/botMind.ts';
import { hideNewWolves } from '../game/botAi.ts';
import { apartLine, bareAgreement, breaksWord, buildNightMemory, followsPack, keepsApart, packBallot, packDayWish, packHeld, plainName, planBotVoteSlots, takeBackLine, type PackLine, type PackWish } from '../game/botAi.ts';
import type {
  GhostNightSpectatorView,
  HunterShotRecord,
  Language,
  NightActions,
  NightDeathCinematicState,
  NightResult,
  NightSkillCutsceneEvent,
  Phase,
  Player,
  RoleId,
  VoteRecord,
} from '../types/game.ts';
import { ROLES } from '../game/roles.ts';
import { canSeeWolfChat, packBiteWish, scriptedPackDayReply } from '../game/chatChannels.ts';
import { inVoice } from '../game/botVoice.ts';
import { emptyStory, type MatchStory, recordDay, recordNight } from '../game/matchStory.ts';
import type { MatchHistoryRecord } from './socialStore.ts';
import { emptyMinds, mindOf, thoughtsForResult, type BotMinds, type BotThought } from '../game/botMind.ts';
import { nightLog, saidBallot, standInNote } from '../game/botBrain.ts';
import { ghostNightLog } from '../game/botGhost.ts';
import {
  drewThePair,
  applyDayLynch,
  buildVoteTallyEntries,
  castSingleDayVote,
  checkWinCondition,
  didPlayerWin,
  generateBalancedRoster,
  witchCanPoison,
  getDyingWolfVictimsForWitch,
  resolveNightActions,
} from '../game/rules.ts';
import {
  type AutoGMNightStep,
  buildAutoGMNightSchedule,
  buildBotDayDiscussionLines,
  buildDawnGMAnnouncement,
  buildDuskGMAnnouncement,
  buildPrivateHumanNightNotice,
  computeAutoGMBotNightStepAction,
  computeSmartBotDayVotes,
  type CustomTimerConfig,
  DEFAULT_TIMER_CONFIG,
  determineEndOfNightCinematic,
  extractChatVoteSignals,
  type GMAnnouncementData,
  isPlayerAwakeForNightStep,
  type NightStepKey,
} from '../game/autoGM.ts';
import {
  CAMPFIRE_ABSTAIN_ID,
  electMayorForVillage,
  getBotCosmetics,
  resolveNextMayorIfNeeded,
  tallyVotesWithMayor,
  doubleVoterId,
} from '../game/agrouMechanics.ts';
import type {
  RealtimeChatMessage,
  RealtimeParticipant,
  RealtimeTimerConfig,
} from './realtimeRooms.ts';

export type OnlineNightActionType =
  | 'wolf_bite'
  | 'wolf_second_bite'
  | 'guard'
  | 'hunter_mark'
  | 'seer_inspect'
  | 'witch_heal'
  | 'witch_poison'
  | 'cupid_link'
  | 'doppelganger_pick'
  | 'confirm_done';

export interface OnlineNightActionPayload {
  actionType: OnlineNightActionType;
  targetId?: string | null;
  secondTargetId?: string | null;
}

export interface OnlineSeerInspection {
  playerId: string;
  roleId: RoleId;
  isWerewolf: boolean;
  round: number;
}

export interface OnlineNightSelection {
  targetId?: string | null;
  secondTargetId?: string | null;
  witchHealTargetId?: string | null;
  witchPoisonTargetId?: string | null;
  cupidLovers?: [string, string] | null;
  doppelgangerTargetId?: string | null;
}

/** A wait for the real players to press on: match start, after the lynch board, after the morning board. */
export type GateKind = 'start' | 'night' | 'talk';
export const GATE_MS: Record<GateKind, number> = { start: 30_000, night: 60_000, talk: 30_000 };
/**
 * A day gate whose news is read longer on some screens than on others (the Wolves' bite film at dawn: 3.3 s; the
 * Doppelganger's private line at dusk) says nothing about who has pressed, and stays shut, for this long. It covers the
 * film and then the board (ANNOUNCEMENT_GRACE_MS), and is the same every time, whatever happened.
 */
export const GATE_HUSH_MS = 12_000;

/** left = for good; offline = dropped, seat not yet covered; away = dropped, a bot plays for them meanwhile. */
export type OutKind = 'left' | 'offline' | 'away';
export const OUT_SHOWN_MS = 15_000;
export const STAND_IN_MS = 60_000;

/** Who acts for this seat: a bot, or the server for a person who is out. Ratings and records still ask `isBot`. */
export const isAuto = (match: Pick<OnlineMatchState, 'standIn'>, p: Player): boolean => Boolean(p.isBot || match.standIn?.[p.id]);
/** May a bot talk as this seat? Only once the village knows a bot is there. */
export const speaksFor = (match: Pick<OnlineMatchState, 'standIn' | 'shownOut'>, p: Player): boolean =>
  Boolean(p.isBot || (p.isAlive && match.standIn?.[p.id] && match.shownOut?.[p.id]));
/** The table as the bot code reads it: covered seats look like bots. */
export const asPlayed = (match: Pick<OnlineMatchState, 'standIn' | 'players'>): Player[] =>
  match.standIn ? match.players.map((p) => (match.standIn![p.id] ? { ...p, isBot: true } : p)) : match.players;

export interface OnlineGateView {
  kind: GateKind;
  /** Both absent while the gate is hushed (see GATE_HUSH_MS). */
  ready?: number;
  total?: number;
  /** false = the viewer still owes a press, true = pressed, null = the viewer is not waited for. */
  mine: boolean | null;
  /** Who is still reading: the night gate only (seats would name the Wolves after a bite film). */
  waitingIds?: string[];
}

export interface OnlineGameResult {
  winner: 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw';
  reason: string;
  rounds: number;
  survivors: number;
  /** Cursed who turned wolf, for the final board. Part of the result, so it only leaves the server at game over. */
  turnedCursedIds?: string[];
}

/**
 * Authoritative server-only match state stored inside a room.
 * INVARIANT: NEVER serialized directly to clients; always project via `buildPlayerMatchView`.
 */
export interface OwedRating {
  key: string;
  entries: EloUpdateEntry[];
  records: Array<Omit<MatchHistoryRecord, 'id'>>;
  attempts: number;
  nextAt: number;
}

export interface OnlineMatchState {
  matchId: number;
  /** When the cards were dealt (absent in a match saved by an earlier server). */
  startedAt?: number;
  phase: Phase;
  round: number;
  phaseStartedAt: number;
  phaseEndsAt: number;
  mayorId: string | null;
  elderSealActive: boolean;
  wolfPupFrenzy: boolean;
  players: Player[];
  /** Role composition dealt at match start (sorted by role, never by seat): public info, carries no playerId -> role. */
  roleDeck?: RoleId[];
  nightSchedule: AutoGMNightStep[];
  nightStepIndex: number;
  nightActions: NightActions;
  nightSkillEvents: NightSkillCutsceneEvent[];
  wolfPackPicks: Record<string, { primary?: string; secondary?: string }>;
  stepConfirmedBy: Record<string, boolean>;
  /** Each seat's latest look; seerLogByPlayer keeps them all, for an owner who comes back after several nights. */
  seerInspectionsByPlayer: Record<string, OnlineSeerInspection>;
  seerLogByPlayer?: Record<string, OnlineSeerInspection[]>;
  botWitchActedTonight: boolean;
  botComputedStepKey?: string | null;
  knownWolfIdsByBotSeer: string[];
  /** Whose memory the two Seer lists are: see botSeerMemory. */
  botSeerId?: string;
  /** Cursed player id -> night (round) of the bite that turned them into a Wolf (server-only, used for bot prompts). */
  cursedWolfSince?: Record<string, number>;
  checkedIdsByBotSeer?: string[];
  /** The night each of those looks was taken. */
  nightsByBotSeer?: Record<string, number>;
  pendingDawnBeforePlayers?: Player[];
  pendingDawnKilledIds?: string[];
  pendingDawnNightResult?: NightResult;
  pendingDawnHunterShots?: HunterShotRecord[];
  pendingDuskBeforePlayers?: Player[];
  pendingLynchedVictimId?: string | null;
  pendingDuskVoteCounts?: Record<string, number>;
  pendingDuskVotes?: VoteRecord[];
  pendingDuskIsTie?: boolean;
  pendingDuskElderPenalty?: boolean;
  pendingDuskHunterShots?: HunterShotRecord[];
  dawnAnnouncement: GMAnnouncementData | null;
  dawnAnnouncementByLang?: Partial<Record<Language, GMAnnouncementData>>;
  duskAnnouncement: GMAnnouncementData | null;
  duskAnnouncementByLang?: Partial<Record<Language, GMAnnouncementData>>;
  /** Per dead person, the board that told of their death as they would have read it. */
  deathNews?: Record<string, Record<'vi' | 'en', GMAnnouncementData>>;
  announcementDismissedAt?: number;
  deathCinematicByPlayer: Record<string, NightDeathCinematicState | null>;
  deathCinematicByPlayerByLang?: Partial<Record<Language, Record<string, NightDeathCinematicState | null>>>;
  dayReadyByPlayer: Record<string, boolean>;
  /** Seats the server plays for a person who left, or has been offline for STAND_IN_MS. `isBot` never changes. */
  standIn?: Record<string, 'left' | 'away'>;
  /** What the village has been told about them. Changes by day only: at night it would show whose phone went dark. */
  shownOut?: Record<string, OutKind>;
  /** The room as it stood before someone dropped, left or came back tonight: what everybody else is sent until morning. */
  face?: { hostId: string; participants: RealtimeParticipant[] };
  /** The night step a person had already played when they dropped out of it: nobody plays it again. */
  humanStepKey?: string | null;
  /** Open gate, if any; its deadline is phaseEndsAt (so alarms and restart clock shifts cover it). */
  gate?: { kind: GateKind; ready: Record<string, boolean>; hushUntil?: number } | null;
  /** Let a gate run out while connected: nobody waits for them until something of theirs reaches the server. */
  idle?: Record<string, boolean>;
  dayVotingBaseEndsAt?: number;
  dayVotes: VoteRecord[];
  dayBotVotesComputed?: boolean;
  /** Scripted bot day lines held back while the LLM director decides whether to replace them (server-only). */
  botDayLines?: Array<{
    id: string;
    senderId: string;
    senderName: string;
    text: string;
    textEn?: string;
    timestamp: number;
    claim?: boolean;
  }>;
  /** Public record for bot prompts: who died how, earlier vote rounds (nothing private). */
  publicLog?: { deaths: Array<{ id: string; round: number; how?: 'night' | 'lynch' | 'day' }>; rounds: Array<{ round: number; votes: VoteRecord[]; lynched: string | null }> };
  /** When the current day's discussion began (counts table-talk lines for the facts block). */
  dayStartedAt?: number;
  /** When tonight began: the pack's wishes are read from here, not from the running step. */
  nightStartedAt?: number;
  /**
   * Staggered bot votes of the open vote phase. askAt = when the LLM is asked, at = scripted fallback moment.
   * Persisted so a hibernating DO keeps the schedule; an entry is removed once that bot has voted.
   */
  botVotePlan?: Array<{ botId: string; askAt: number; at: number; asked?: boolean; head?: boolean }>;
  /** Last human vote / table talk while voting is open (early end waits for a quiet moment) and how often the vote was extended for talk. */
  voteTalkAt?: number;
  voteExtensions?: number;
  /** Last night/vote keys already sent to the LLM (persisted in snapshot so DO hibernation never re-triggers them). */
  botAiNightKey?: string;
  botAiNightDone?: string;
  botAiVoteKey?: string;
  /** What each living bot secretly did in the night that just ended (own actions only; see buildNightMemory). */
  botNightMemory?: Record<string, string[]>;
  /** Chat-reply budget of the LLM bots for the current round (persisted so DO hibernation cannot reset the cap). */
  botReply?: { round: number; n: number; lastId?: string };
  /** Server only: whose AI budget this match spends (a key of its own, and a hash of its starter's network). */
  aiRef?: { key: string; net?: string };
  /** Wolf-channel replies by bots this night (persisted: DO hibernation must not reset the per-night cap). */
  botWolfChat?: { round: number; n: number; lastId?: string };
  /** Bot lines posted in the ghost channel this round (bounded AI quota) + last human ghost line already answered. */
  botGhostChat?: { round: number; n: number; lastId?: string };
  /** The last opening a ghost was handed: match, round and the newest line a person typed to the ghosts. */
  botGhostOpened?: string;
  /** Round whose day the pack bot has already opened the pack channel. */
  botPackOpened?: number;
  gameResult: OnlineGameResult | null;
  /** The match as told afterwards. Every secret is in it: sent to clients only at game_over. Absent on rooms saved by an older build. */
  story?: MatchStory;
  /** What each bot holds in its head and thought along the way (see game/botMind.ts): sent only at game_over. */
  botMinds?: BotMinds;
  /** The bots have had their word on this result (afterMatch.ts). */
  botAfterTalked?: boolean;
  /** Which transition ended the match; the final dawn/dusk announcement and death film stay in the game_over view so clients play them before the result. */
  gameOverAfter?: 'dawn' | 'dusk';
  eloDeltasByPlayer?: Record<string, number>;
  /** Real result per player (faction won and the human did not leave); independent of whether ELO was counted. */
  wonByPlayer?: Record<string, boolean>;
  eloApplied?: boolean;
  /** Rating writes of this room's finished matches still to be made, carried into the next match. Server-only. */
  owedRatings?: OwedRating[];
  /** How many different networks the human seats were on at the start. A count only, never sent to anybody. */
  humanNetworks?: number;
  /** Entries to send to the Hub; fixed at game over so retries/ticks reuse exactly the same payload. */
  eloEntries?: EloUpdateEntry[];
}

/**
 * Strictly sanitized per-viewer projection sent over WebSocket & HTTP.
 */
export interface OnlinePlayerMatchView {
  matchId: number;
  phase: Phase;
  round: number;
  serverNow: number;
  phaseEndsAt: number;
  /** When this phase began (server time): a client that arrives late skips the dawn's film and poster. */
  phaseStartedAt: number;
  mayorId: string | null;
  elderSealActive: boolean;
  wolfPupFrenzy: boolean;
  /** Public role composition of this match (see OnlineMatchState.roleDeck). Never reduced when players die. */
  roleDeck: RoleId[];
  players: Player[];
  currentNightStep: AutoGMNightStep | null;
  nightScheduleSummary: Array<{
    key: NightStepKey;
    roleId: RoleId;
    stepIndex: number;
    totalSteps: number;
    isMyTurn: boolean;
  }>;
  nightStepIndex: number;
  isMyNightTurn: boolean;
  hasConfirmedNightStep: boolean;
  myNightSelection: OnlineNightSelection;
  wolfPackPicks: Record<string, { primary?: string; secondary?: string }> | null;
  dyingWolfVictimIds: string[];
  mySeerInspection: OnlineSeerInspection | null;
  /** Every look made from the viewer's own seat, by them or by the bot covering it. Only that seat gets the key. */
  mySeerLog?: OnlineSeerInspection[];
  votes: VoteRecord[];
  dayReadyUserIds: string[];
  dayReadyRequiredCount: number;
  /** Seats of people who are out, as last told to the village (see shownOut). */
  outs?: Record<string, OutKind>;
  dayVotedHumanCount: number;
  announcement: GMAnnouncementData | null;
  /** Dead viewers only, while the match runs: for the page that was away when it was posted. */
  myDeathNews?: GMAnnouncementData;
  deathCinematic: NightDeathCinematicState | null;
  ghostNightState: GhostNightSpectatorView | null;
  gameResult: {
    winner: 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw';
    reason: string;
    rounds: number;
    survivors: number;
    turnedCursedIds?: string[];
    /** null = this match awards no ELO to the viewer (too few humans or networks, or they left): the UI must not show a number. */
    myEloDelta: number | null;
    myCounted?: boolean;
    myWon: boolean;
    /** The viewer's side won, but their seat was covered to the end: not counted as their win. */
    myCovered?: boolean;
    /** Server time the match ended. */
    endedAt: number;
  } | null;
  /** Only to its owner, while the table is not waiting for them: their next touch sends `room:here`. */
  idle?: true;
  /** The key exists only while a gate is waiting. */
  gate?: OnlineGateView;
  /** The key exists only at game_over, and only on rooms that recorded a story. */
  story?: MatchStory;
  /** What the bots said and really thought; the key exists only at game_over. */
  thoughts?: BotThought[];
  /** The key exists only for a Wolf that has not met its pack yet (a Cursed bitten last night): no pack channel today. */
  packLocked?: true;
}

export interface MatchRoomBridge {
  hostId: string;
  timerConfig: RealtimeTimerConfig;
  chatMessages: RealtimeChatMessage[];
  votes: Record<string, string>;
  appendChat: (msg: RealtimeChatMessage) => void;
  isPlayerConnected?: (userId: string) => boolean;
  /** When a currently disconnected human dropped. */
  disconnectedAt?: (userId: string) => number | undefined;
  /** False once a human left the room for good (not just a dropped connection). */
  isPlayerPresent?: (userId: string) => boolean;
  /** Deterministic RNG for tests (mayor succession). */
  rng?: () => number;
  clearLivingPoses?: () => void;
  /** LLM bots: true = hold scripted bot day lines in match.botDayLines for the director (see onlineBotAi.ts). */
  /** The AI answers ballots and lines: the vote gives it time. */
  deferBotDayLines?: () => boolean;
  /** Somebody speaks for the bots at the table's pace (botTable.ts). */
  tableSpeaks?: () => boolean;
  /** AI bots write their own lines: nothing is said for them. */
  ownWords?: () => boolean;
  /** Bots play from their own heads: a ballot cast for one follows what it said, and it is told (botBrain.ts). */
  headsPlay?: () => boolean;
  /** LLM bots: true while an AI vote is still in flight, so voting is not closed early under it. */
  aiBusy?: () => boolean;
}

/** Online ELO only counts with this many real people on different networks: fewer, or one machine, is farmable. */
export const ELO_MIN_HUMAN_PLAYERS = 4;

export interface EloUpdateEntry {
  userId: string;
  delta: number;
  won: boolean;
  /** A draw leaves the win streak standing. */
  draw?: boolean;
}

function toCustomTimerConfig(cfg: RealtimeTimerConfig): CustomTimerConfig {
  const nightActionSec = Math.max(
    15,
    Math.min(180, cfg.nightActionSec || DEFAULT_TIMER_CONFIG.nightActionSec)
  );
  return {
    nightActionSec,
    botStepSec: nightActionSec,
    dayDiscussSec: Math.max(20, Math.min(600, cfg.dayDiscussSec || DEFAULT_TIMER_CONFIG.dayDiscussSec)),
    dayVoteSec: Math.max(15, Math.min(300, cfg.dayVoteSec || DEFAULT_TIMER_CONFIG.dayVoteSec)),
  };
}

/** A Cursed bitten last night is a Wolf already but meets (and is known to) the pack only from the next night. */
export function isInPack(match: Pick<OnlineMatchState, 'round' | 'cursedWolfSince'>, p: Player | undefined): boolean {
  return Boolean(p && isWolfRole(p.roleId) && !((match.cursedWolfSince?.[p.id] ?? 0) >= match.round));
}

function syncVotesMap(match: OnlineMatchState, ctx: MatchRoomBridge): void {
  for (const key of Object.keys(ctx.votes)) {
    delete ctx.votes[key];
  }
  for (const v of match.dayVotes) {
    if (v.voterId && v.targetId) ctx.votes[v.voterId] = v.targetId;
  }
  takeBackPackWords(match, ctx);
}

function getLivingActorsForStep(
  match: OnlineMatchState,
  step: AutoGMNightStep | null
): Player[] {
  if (!step) return [];
  return match.players.filter((p) => isPlayerAwakeForNightStep(p, step.key, match.round));
}

function getLivingHumanActorsForStep(
  match: OnlineMatchState,
  step: AutoGMNightStep | null
): Player[] {
  if (!step) return [];
  return match.players.filter(
    (p) => !isAuto(match, p) && isPlayerAwakeForNightStep(p, step.key, match.round)
  );
}

function getLivingBotActorsForStep(
  match: OnlineMatchState,
  step: AutoGMNightStep | null
): Player[] {
  if (!step) return [];
  return match.players.filter(
    (p) => isAuto(match, p) && isPlayerAwakeForNightStep(p, step.key, match.round)
  );
}

function isWolfRole(roleId: RoleId): boolean {
  return roleId === 'werewolf' || roleId === 'wolf_pup';
}

function appendNightSkillCutscene(
  match: OnlineMatchState,
  stepKey: string,
  event: Omit<NightSkillCutsceneEvent, 'id'>
): NightSkillCutsceneEvent {
  if (!Array.isArray(match.nightSkillEvents)) {
    match.nightSkillEvents = [];
  }
  const actorKey = [...event.actorIds].sort().join(',');
  const id = `nsc_${match.matchId}_r${match.round}_${stepKey}_${event.kind}_${actorKey}_${event.primaryTargetId ?? 'none'}_${event.secondaryTargetId ?? 'none'}`;
  const existing = match.nightSkillEvents.find((e) => e.id === id);
  if (existing) return existing;

  const fullEvent: NightSkillCutsceneEvent = {
    id,
    ...event,
    actorIds: [...event.actorIds],
  };
  match.nightSkillEvents.push(fullEvent);
  return fullEvent;
}

/**
 * Records pure visual NightSkillCutsceneEvents for confirmed/executed night steps.
 * INVARIANT: Never mutates player liveness or resolveNightActions outcomes.
 */
function recordStepSkillCutscenes(
  match: OnlineMatchState,
  step: AutoGMNightStep | null
): void {
  if (!step) return;
  const actorIds = getLivingActorsForStep(match, step).map((p) => p.id);
  if (actorIds.length === 0) return;

  switch (step.key) {
    case 'doppelganger': {
      const targetId = match.nightActions.doppelgangerTargetId ?? null;
      if (targetId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'doppelganger',
          actorIds,
          primaryTargetId: targetId,
          secondaryTargetId: null,
        });
      }
      break;
    }
    case 'cupid': {
      const lovers = match.nightActions.cupidLovers;
      if (lovers && lovers.length === 2 && lovers[0] && lovers[1]) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'cupid',
          actorIds,
          primaryTargetId: lovers[0],
          secondaryTargetId: lovers[1],
        });
      }
      break;
    }
    case 'bodyguard': {
      const targetId = match.nightActions.guardTargetId ?? null;
      if (targetId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'bodyguard',
          actorIds,
          primaryTargetId: targetId,
          secondaryTargetId: null,
        });
      }
      break;
    }
    case 'hunter': {
      const targetId = match.nightActions.hunterTargetId ?? null;
      if (targetId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'hunter_shot',
          actorIds,
          primaryTargetId: targetId,
          secondaryTargetId: null,
        });
      }
      break;
    }
    case 'werewolf': {
      const primaryId = match.nightActions.wolfTargetId ?? null;
      const secondaryId = match.wolfPupFrenzy
        ? (match.nightActions.secondWolfTargetId ?? null)
        : null;
      if (primaryId || secondaryId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'werewolf',
          actorIds,
          primaryTargetId: primaryId,
          secondaryTargetId: secondaryId,
        });
      }
      break;
    }
    case 'witch': {
      const healId = match.nightActions.witchHealTargetId ?? null;
      const poisonId = match.nightActions.witchPoisonTargetId ?? null;
      if (healId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'witch_heal',
          actorIds,
          primaryTargetId: healId,
          secondaryTargetId: null,
        });
      }
      if (poisonId) {
        appendNightSkillCutscene(match, step.key, {
          kind: 'witch_poison',
          actorIds,
          primaryTargetId: poisonId,
          secondaryTargetId: null,
        });
      }
      break;
    }
    case 'seer': {
      const targetId = match.nightActions.seerTargetId ?? null;
      if (targetId) {
        const target = match.players.find((p) => p.id === targetId);
        if (target) {
          appendNightSkillCutscene(match, step.key, {
            kind: 'seer',
            actorIds,
            primaryTargetId: target.id,
            secondaryTargetId: null,
            seerIsWolf: isWolfRole(target.roleId),
          });
        }
      }
      break;
    }
  }
}

function computeWolfConsensus(
  match: OnlineMatchState,
  tieBreakerPrimary?: string | null,
  tieBreakerSecondary?: string | null
): { primary: string | null; secondary: string | null } {
  const livingWolfIds = new Set(
    match.players.filter((p) => p.isAlive && isWolfRole(p.roleId)).map((p) => p.id)
  );

  const tallyPick = (field: 'primary' | 'secondary', tieBreaker?: string | null, exclude?: string | null): string | null => {
    const counts = new Map<string, number>();
    for (const [wolfId, pick] of Object.entries(match.wolfPackPicks)) {
      if (!livingWolfIds.has(wolfId)) continue;
      const targetId = pick[field];
      if (!targetId || targetId === exclude) continue;
      const target = match.players.find((p) => p.id === targetId && p.isAlive);
      if (!target) continue;
      counts.set(targetId, (counts.get(targetId) || 0) + 1);
    }
    const seatIndexById = new Map<string, number>();
    match.players.forEach((p, idx) => seatIndexById.set(p.id, idx));

    let bestId: string | null = null;
    let bestCount = 0;
    for (const [id, count] of counts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        bestId = id;
      } else if (count === bestCount && bestId !== null) {
        if (tieBreaker && id === tieBreaker) {
          bestId = id;
        } else if (!tieBreaker || bestId !== tieBreaker) {
          const curIdx = seatIndexById.get(id) ?? Number.MAX_SAFE_INTEGER;
          const bestIdx = seatIndexById.get(bestId) ?? Number.MAX_SAFE_INTEGER;
          if (curIdx < bestIdx) {
            bestId = id;
          }
        }
      }
    }
    return bestId;
  };

  const primary = tallyPick('primary', tieBreakerPrimary);
  const secondary = match.wolfPupFrenzy ? tallyPick('secondary', tieBreakerSecondary, primary) : null;
  return { primary, secondary };
}

/** Whom living HUMAN wolves asked in the pack channel to bite tonight, and to leave alone. */
export function humanWolfWish(match: OnlineMatchState, chat: RealtimeChatMessage[]): PackWish {
  // the whole night: a line typed while the Guard was being called still counts when the pack wakes
  const since = match.nightStartedAt ?? match.phaseStartedAt;
  const lines = chat.filter((m) => {
    const sender = m.isWolf && m.timestamp >= since && match.players.find((p) => p.id === m.senderId);
    return sender && !isAuto(match, sender) && canSeeWolfChat(sender);
  });
  return packBiteWish(lines.map((m) => m.text), match.players);
}

function runBotActionsForCurrentNightStep(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  options?: { wolfTimeoutFallbackOnly?: boolean }
): void {
  const step = match.nightSchedule[match.nightStepIndex] ?? null;
  if (!step) return;

  const livingHumans = getLivingHumanActorsForStep(match, step);
  const livingBots = getLivingBotActorsForStep(match, step);
  if (livingBots.length === 0) return;

  const stepGuardKey = `${match.round}:${match.nightStepIndex}:${step.key}`;

  if (options?.wolfTimeoutFallbackOnly) {
    if (step.key !== 'werewolf') return;
    if (match.nightActions.wolfTargetId && (!match.wolfPupFrenzy || match.nightActions.secondWolfTargetId)) {
      return;
    }
  } else {
    if (livingHumans.length > 0) return;
    if (match.botComputedStepKey === stepGuardKey) return;
    match.botComputedStepKey = stepGuardKey;
  }

  if (step.key === 'witch' && match.botWitchActedTonight) return;

  const chatSignals = extractChatVoteSignals(ctx.chatMessages, match.players);
  const suspectedIds = Array.from(
    new Set(Object.values(chatSignals.suspectsByVoter).flat())
  );

  // whom a living human wolf asked to spare is nobody's prey tonight; a pick already on the board stands
  const wish = step.key === 'werewolf' ? humanWolfWish(match, ctx.chatMessages) : null;
  const seen = wish?.spare.length ? match.players.filter((p) => !wish.spare.includes(p.id)) : match.players;

  const botUpdates = computeAutoGMBotNightStepAction(step.key, seen, match.nightActions, {
    round: match.round,
    wolfPupFrenzy: match.wolfPupFrenzy,
    humanPlayerId: '__SERVER_NO_HUMAN__',
    knownWolfIdsByBotSeer: botSeerMemory(match, livingBotSeerId(match)).wolves,
    checkedIdsByBotSeer: botSeerMemory(match, livingBotSeerId(match)).checked,
    suspectedIds,
    seerClaimerIds: chatSignals.seerClaims?.map((c) => c.by),
  });

  if (step.key === 'witch') {
    match.botWitchActedTonight = true;
  }

  Object.assign(match.nightActions, botUpdates);
  // The turn of a covered seat is played: its owner coming back does not play it again.
  for (const actor of livingBots) if (match.standIn?.[actor.id]) match.stepConfirmedBy[actor.id] = true;

  // A living human wolf named a victim in the pack channel tonight: the bots follow their teammate.
  // ...unless a human wolf already picked on the board: that explicit choice wins over chat.
  if (wish?.target && !livingHumans.some((h) => match.wolfPackPicks[h.id]?.primary)) {
    // already the second bite of an enraged pack: trade places, or only one bite is left
    if (match.nightActions.secondWolfTargetId === wish.target) match.nightActions.secondWolfTargetId = match.nightActions.wolfTargetId ?? null;
    match.nightActions.wolfTargetId = wish.target;
  }

  if (
    step.key === 'werewolf' &&
    (match.nightActions.wolfTargetId || match.nightActions.secondWolfTargetId)
  ) {
    for (const botWolf of livingBots) {
      if (!match.wolfPackPicks[botWolf.id]) {
        match.wolfPackPicks[botWolf.id] = {
          primary: match.nightActions.wolfTargetId ?? undefined,
          secondary: match.nightActions.secondWolfTargetId ?? undefined,
        };
      }
    }
  }

  recordStepSkillCutscenes(match, step);
}

function setupCurrentNightStep(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): void {
  const step = match.nightSchedule[match.nightStepIndex] ?? null;
  match.stepConfirmedBy = {};
  if (!step) return;

  const livingHumans = getLivingHumanActorsForStep(match, step);
  // Uniform night step duration regardless of whether role is human/bot or alive/dead (anti-leak).
  const durationSec = step.humanDurationSec;

  match.phaseStartedAt = now;
  match.phaseEndsAt = now + durationSec * 1000;

  if (livingHumans.length === 0) {
    runBotActionsForCurrentNightStep(match, ctx);
  }
}

export function beginNewNight(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  round: number,
  now: number,
  options?: { keepDuskAnnouncement?: boolean }
): void {
  const timers = toCustomTimerConfig(ctx.timerConfig);
  match.phase = 'night';
  match.round = round;
  match.nightStartedAt = now;
  match.nightSchedule = buildAutoGMNightSchedule(match.players, round, timers);
  match.nightStepIndex = 0;
  match.nightActions = {};
  match.nightSkillEvents = [];
  match.wolfPackPicks = {};
  match.stepConfirmedBy = {};
  match.botWitchActedTonight = false;
  match.botComputedStepKey = null;
  match.dayReadyByPlayer = {};
  match.dayVotingBaseEndsAt = undefined;
  match.dayVotes = [];
  match.dayBotVotesComputed = false;
  match.botDayLines = undefined;
  match.dawnAnnouncement = null;
  match.dawnAnnouncementByLang = undefined;
  if (!options?.keepDuskAnnouncement) {
    match.duskAnnouncement = null;
    match.duskAnnouncementByLang = undefined;
  }
  match.deathCinematicByPlayer = {};
  match.deathCinematicByPlayerByLang = undefined;
  ctx.clearLivingPoses?.();
  syncVotesMap(match, ctx);

  setupCurrentNightStep(match, ctx, now);
}

/**
 * Creates a fresh server-authoritative OnlineMatchState from room participants.
 */
/** Seat-independent ordering so the deck can't leak which seat holds which role. */
export function sortRoleDeck(ids: RoleId[]): RoleId[] {
  const order = Object.keys(ROLES);
  return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

export function createOnlineMatchState(
  participants: RealtimeParticipant[],
  ctx: MatchRoomBridge,
  options?: {
    matchId?: number;
    now?: number;
    customRoles?: Record<string, RoleId>;
    rolePool?: RoleId[];
    rng?: () => number;
  }
): { matchState: OnlineMatchState; matchRoles: Record<string, RoleId> } {
  const now = options?.now ?? Date.now();
  const deck = generateBalancedRoster(participants.length, undefined, Math.random, options?.rolePool);
  const matchRoles: Record<string, RoleId> = {};

  const players: Player[] = participants.map((p, idx) => {
    const roleId = options?.customRoles?.[p.id] ?? deck[idx] ?? 'villager';
    matchRoles[p.id] = roleId;
    const cosmetics = getBotCosmetics(idx);
    const useCustomCosmetics =
      !p.isBot && (typeof p.hat === 'string' || typeof p.cloakColor === 'number');
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      roleId,
      isAlive: true,
      isHost: p.isHost,
      isBot: Boolean(p.isBot),
      elderLives: roleId === 'elder' ? 2 : undefined,
      hat: useCustomCosmetics && typeof p.hat === 'string' ? (p.hat as Player['hat']) : cosmetics.hat,
      cloakColor:
        useCustomCosmetics && typeof p.cloakColor === 'number'
          ? p.cloakColor
          : cosmetics.cloakColor,
      isMayor: false,
    };
  });

  const mayorId = electMayorForVillage(players, null, options?.rng ?? ctx.rng);
  for (const p of players) {
    p.isMayor = p.id === mayorId;
  }

  const matchState: OnlineMatchState = {
    matchId: options?.matchId ?? 1,
    startedAt: now,
    phase: 'night',
    round: 1,
    phaseStartedAt: now,
    nightStartedAt: now,
    phaseEndsAt: now,
    mayorId,
    elderSealActive: false,
    wolfPupFrenzy: false,
    players,
    roleDeck: sortRoleDeck(players.map((p) => p.roleId)),
    nightSchedule: [],
    nightStepIndex: 0,
    nightActions: {},
    nightSkillEvents: [],
    wolfPackPicks: {},
    stepConfirmedBy: {},
    seerInspectionsByPlayer: {},
    botWitchActedTonight: false,
    botComputedStepKey: null,
    knownWolfIdsByBotSeer: [],
    dawnAnnouncement: null,
    duskAnnouncement: null,
    deathCinematicByPlayer: {},
    dayReadyByPlayer: {},
    dayVotes: [],
    dayBotVotesComputed: false,
    gameResult: null,
    eloApplied: false,
    story: emptyStory(),
    botMinds: emptyMinds(),
  };

  // Every client opens its role card now: night 1 is not called until they have all closed it.
  matchState.nightSchedule = buildAutoGMNightSchedule(players, 1, toCustomTimerConfig(ctx.timerConfig));
  enterGate(matchState, ctx, 'start', now);
  return { matchState, matchRoles };
}

/** Server-authoritative history rows for a finished online match (clients can no longer self-report online games). */
export function buildOnlineMatchRecords(
  match: OnlineMatchState,
  roomCode: string,
  entries: EloUpdateEntry[],
  /** The match end by default, so a client can tell its own copy of the game from this record. */
  now = match.phaseStartedAt,
  biome: MatchHistoryRecord['biome'] = 'san_dinh'
): Array<Omit<MatchHistoryRecord, 'id'>> {
  const byId = new Map(entries.map((e) => [e.userId, e]));
  const humans = match.players.filter((p) => !p.isBot);
  return humans.flatMap((p) => {
    const e = byId.get(p.id);
    if (!e) return [];
    const f = ROLES[p.roleId].faction;
    return [
      {
        ownerId: p.id,
        roomCode,
        mode: 'online' as const,
        biome,
        roleId: p.roleId,
        faction: f === 'villager' ? ('villagers' as const) : f === 'werewolf' ? ('werewolves' as const) : ('third_party' as const),
        won: e.won,
        eloDelta: e.delta,
        ...(isRated(match) ? {} : { unrated: true }),
        ...(match.gameResult?.winner === 'draw' ? { draw: true } : {}),
        rounds: match.gameResult?.rounds ?? match.round,
        playerCount: match.players.length,
        createdAt: now,
      },
    ];
  });
}

/** ELO points move only when enough people on different networks played. */
function isRated(match: OnlineMatchState): boolean {
  const humans = match.players.filter((p) => !p.isBot).length;
  return Math.min(humans, match.humanNetworks ?? humans) >= ELO_MIN_HUMAN_PLAYERS;
}

function enterGameOver(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  winner: OnlineGameResult['winner'],
  reason: string,
  now: number
): EloUpdateEntry[] {
  const survivors = match.players.filter((p) => p.isAlive).length;
  match.phase = 'game_over';
  match.phaseStartedAt = now;
  match.phaseEndsAt = now;
  const held = match.standIn; // read before it is cleared
  delete match.standIn;
  delete match.shownOut;
  delete match.face;
  match.gameResult = {
    winner,
    reason,
    rounds: match.round,
    survivors,
    turnedCursedIds: Object.keys(match.cursedWolfSince ?? {}),
  };

  const eloDeltasByPlayer: Record<string, number> = {};
  const wonByPlayer: Record<string, boolean> = {};
  const eloUpdates: EloUpdateEntry[] = [];
  // Enough people: the match is counted and kept. Only the points also need them on different networks.
  const counted = match.players.filter((p) => !p.isBot).length >= ELO_MIN_HUMAN_PLAYERS;
  const rated = isRated(match);
  for (const p of match.players) {
    const won = didPlayerWin(p, winner);
    let delta = winner === 'draw' ? 0 : won ? (p.isAlive ? 24 : 16) : -14;
    // A human who left mid-match, or whose seat the server still holds (and so was playing), must not collect the
    // faction's win: otherwise closing the app lets a bot earn points. Back before the end is a normal player (every game over runs on a tick, after syncStandIns).
    const left = !p.isBot && (Boolean(held?.[p.id]) || (ctx.isPlayerPresent ? !ctx.isPlayerPresent(p.id) : false));
    if (!rated || (left && won)) delta = 0;
    eloDeltasByPlayer[p.id] = delta;
    wonByPlayer[p.id] = won && !left;
    if (!p.isBot && counted && !(left && won)) {
      eloUpdates.push({ userId: p.id, delta, won, ...(winner === 'draw' ? { draw: true } : {}) });
    }
  }
  match.eloDeltasByPlayer = eloDeltasByPlayer;
  match.wonByPlayer = wonByPlayer;
  match.eloEntries = eloUpdates;

  ctx.appendChat({
    id: `sys_gameover_${match.matchId}`,
    senderId: 'sys',
    senderName: 'Quản Trò',
    text: `🏆 [KẾT THÚC VÁN ĐẤU] ${reason}`,
    textEn: `🏆 [GAME OVER] ${GAME_OVER_EN[endKey(match.gameResult)] ?? winner}`,
    timestamp: now,
    isSystem: true,
    isGhost: false,
  });

  return eloUpdates;
}

function updateMayorAfterDeaths(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  tag: 'dawn' | 'dusk',
  now: number
): void {
  const res = resolveNextMayorIfNeeded(match.players, match.mayorId, ctx.rng, ctx.isPlayerConnected);
  const changed = res.nextMayorId !== match.mayorId;
  match.mayorId = res.nextMayorId;
  for (const p of match.players) {
    p.isMayor = p.id === match.mayorId;
  }
  if (changed && res.transferredToName) {
    ctx.appendChat({
      id: `sys_mayor_${match.matchId}_${match.round}_${tag}`,
      senderId: 'sys',
      senderName: 'Quản Trò',
      text: `👑 Quyền Thị Trưởng đã được trao lại cho ${res.transferredToName}!`,
      textEn: `👑 Mayor's power passed to ${res.transferredToName}!`,
      timestamp: now,
      isSystem: true,
      isGhost: false,
    });
  }
}

/** Only deaths the whole village saw: a turned Cursed, a guard or a heal never enter `publicLog`. */
function lastPublicDeathRound(match: OnlineMatchState): number {
  return Math.max(0, ...(match.publicLog?.deaths ?? []).map((d) => d.round));
}

function finalizeDawn(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): EloUpdateEntry[] | undefined {
  const beforePlayers = match.pendingDawnBeforePlayers || match.players;
  const nightKilledIds = match.pendingDawnKilledIds || [];
  const nightResult: NightResult = match.pendingDawnNightResult || {
    killedPlayerIds: nightKilledIds,
    savedPlayerIds: [],
    summary: [],
    killedDetails: [],
  };
  const hunterShots = match.pendingDawnHunterShots ?? [];

  updateMayorAfterDeaths(match, ctx, 'dawn', now);
  {
    const log = (match.publicLog ??= { deaths: [], rounds: [] });
    for (const bp of beforePlayers) {
      if (bp.isAlive && !match.players.find((p) => p.id === bp.id)?.isAlive && !log.deaths.some((d) => d.id === bp.id)) log.deaths.push({ id: bp.id, round: match.round, how: 'night' });
    }
  }

  // Build base public Dawn announcements for both vi & en (privateNotice is recomputed per-viewer in projection)
  const buildBaseDawn = (lang: Language): GMAnnouncementData => {
    const ann = buildDawnGMAnnouncement({
      round: match.round,
      beforePlayers,
      afterPlayers: match.players,
      nightKilledIds,
      hunterShots,
      humanPlayerId: '__PUBLIC__',
      lang,
      lastDeathRound: lastPublicDeathRound(match),
    });
    ann.privateNotice = null;
    ann.isHumanDead = false;
    return ann;
  };
  const dawnAnn = buildBaseDawn('vi');
  const dawnAnnEn = buildBaseDawn('en');
  match.dawnAnnouncement = dawnAnn;
  match.dawnAnnouncementByLang = { vi: dawnAnn, en: dawnAnnEn };
  match.duskAnnouncement = null;
  match.duskAnnouncementByLang = undefined;

  // Compute zero-leak end-of-night cinematic individually per human participant in both vi & en
  const cinematicsVi: Record<string, NightDeathCinematicState | null> = {};
  const cinematicsEn: Record<string, NightDeathCinematicState | null> = {};
  for (const bp of beforePlayers) {
    if (bp.isBot) continue;
    cinematicsVi[bp.id] = determineEndOfNightCinematic({
      beforeHuman: bp,
      beforePlayers,
      afterPlayers: match.players,
      nightResult,
      lang: 'vi',
    });
    cinematicsEn[bp.id] = determineEndOfNightCinematic({
      beforeHuman: bp,
      beforePlayers,
      afterPlayers: match.players,
      nightResult,
      lang: 'en',
    });
  }
  match.deathCinematicByPlayer = cinematicsVi;
  match.deathCinematicByPlayerByLang = { vi: cinematicsVi, en: cinematicsEn };

  // Single authoritative Dawn system chat line
  ctx.appendChat({
    id: `sys_dawn_${match.matchId}_${match.round}`,
    senderId: 'sys',
    senderName: 'Quản Trò',
    text: dawnAnn.chatMessageText,
    textEn: dawnAnnEn.chatMessageText,
    timestamp: now,
    isSystem: true,
    isGhost: false,
  });

  // Check win condition AFTER all dawn Hunter cascades completed
  const win = checkWinCondition(match.players);
  if (win.isOver && win.winner) {
    match.gameOverAfter = 'dawn';
    return enterGameOver(match, ctx, win.winner, win.reason, now);
  }

  // Generate AI Bot discussion lines once on server
  // A covered seat talks only once the village has been told (speaksFor): a line in the name of somebody who just
  // dropped in the night would name them before publishOuts may.
  const botSeerAlive = match.players.some(
    (p) =>
      speaksFor(match, p) && p.isAlive && p.roleId === 'seer' && !p.hasUsedPower &&
      match.pendingDawnBeforePlayers?.find((b) => b.id === p.id)?.roleId === 'seer'
  );
  const botArgs = [
    match.players.map((p) => (!p.isBot && speaksFor(match, p) ? { ...p, isBot: true } : p)),
    dawnAnn.victims.map((v) => v.name),
  ] as const;
  const botSeerClue = botSeerAlive ? nightResult.seerInspection ?? null : null;
  // Same seed => same speakers/order in both languages, so each line pairs with its English twin.
  const botLines = withSeededRandom(match.round * 7919 + now, () =>
    buildBotDayDiscussionLines(hideNewWolves(botArgs[0], match.cursedWolfSince, match.round), botArgs[1], 'vi', botSeerClue, match.round, botSeerMemory(match, livingBotSeerId(match)).wolves)
  );
  const botLinesEn = withSeededRandom(match.round * 7919 + now, () =>
    buildBotDayDiscussionLines(hideNewWolves(botArgs[0], match.cursedWolfSince, match.round), botArgs[1], 'en', botSeerClue, match.round, botSeerMemory(match, livingBotSeerId(match)).wolves)
  );
  const dayLines = botLines.map((line, idx) => {
    const en = botLinesEn[idx];
    return {
      id: `bot_day_${match.matchId}_${match.round}_${idx}`,
      senderId: line.senderId,
      senderName: line.senderName,
      text: line.text,
      textEn: en && en.senderId === line.senderId ? en.text : undefined,
      timestamp: now + (idx + 1) * 10,
      claim: line.claim,
    };
  });
  if (ctx.tableSpeaks?.()) {
    // the bots' table does the talking (botTable.ts): only what the Seer says, and the answer to it, is kept
    match.botDayLines = dayLines.filter((l) => l.claim);
  } else {
    for (const { claim, ...l } of dayLines) ctx.appendChat({ ...l, isSystem: false, isGhost: false });
  }

  match.phase = 'day_discussion';
  match.phaseStartedAt = now;
  match.dayStartedAt = now;
  match.dayReadyByPlayer = {};
  match.dayVotingBaseEndsAt = undefined;
  match.dayVotes = [];
  match.dayBotVotesComputed = false;
  ctx.clearLivingPoses?.();
  syncVotesMap(match, ctx);
  enterGate(match, ctx, 'talk', now);
  keepDeathNews(match, beforePlayers);
  return undefined;
}

const GAME_OVER_EN: Record<string, string> = {
  villagers: 'All werewolves are dead. The Villagers win!',
  werewolves: 'The Werewolves have taken over the village. Werewolves win!',
  lovers: 'The cross-faction Lovers win!',
  tanner: 'The Tanner tricked the village into lynching them and wins!',
  draw: 'No one is left alive. It is a draw!',
  quiet: 'Draw: three days and nights in a row without a death',
};

function withSeededRandom<T>(seed: number, fn: () => T): T {
  const orig = Math.random;
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

function finalizeDusk(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): EloUpdateEntry[] | undefined {
  const beforePlayers = match.pendingDuskBeforePlayers || match.players;
  const lynchedId = match.pendingLynchedVictimId ?? null;
  const lynchedVictim = lynchedId
    ? beforePlayers.find((p) => p.id === lynchedId) ?? null
    : null;

  const allDuskVotes = match.pendingDuskVotes || [];
  const playerTargetVotes = allDuskVotes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID);
  const votingMayorId = beforePlayers.find((p) => p.isMayor)?.id ?? null;
  const duskTally = tallyVotesWithMayor(allDuskVotes, votingMayorId);
  const doubled = doubleVoterId(allDuskVotes, votingMayorId);

  updateMayorAfterDeaths(match, ctx, 'dusk', now);
  {
    const log = (match.publicLog ??= { deaths: [], rounds: [] });
    log.rounds.push({ round: match.round, votes: allDuskVotes.map((v) => ({ ...v })), lynched: lynchedId });
    for (const bp of beforePlayers) {
      if (bp.isAlive && !match.players.find((p) => p.id === bp.id)?.isAlive && !log.deaths.some((d) => d.id === bp.id)) log.deaths.push({ id: bp.id, round: match.round, how: bp.id === lynchedId ? 'lynch' : 'day' });
    }
  }

  const buildBaseDusk = (lang: Language): GMAnnouncementData => {
    const ann = buildDuskGMAnnouncement({
      round: match.round,
      beforePlayers,
      afterPlayers: match.players,
      lynchedVictim,
      voteCounts: match.pendingDuskVoteCounts || {},
      votes: playerTargetVotes,
      isTie: Boolean(match.pendingDuskIsTie),
      blankWins: duskTally.abstainCount > 0 && !duskTally.targetId && !duskTally.isTie,
      elderLynchedPenalty: Boolean(match.pendingDuskElderPenalty),
      humanPlayerId: '__PUBLIC__',
      lang,
      lastDeathRound: lastPublicDeathRound(match),
    });
    // Align Dusk voteBreakdown with Mayor x2 weighting & preserve Campfire Abstain row (BUG-08 Online Parity)
    const weightedBreakdown = buildVoteTallyEntries(beforePlayers, playerTargetVotes).map((entry) => ({
      ...entry,
      votes: duskTally.counts[entry.playerId] ?? entry.votes,
    }));
    if (duskTally.abstainCount > 0) {
      const abstainVoters = duskTally.abstainerIds
        .map((id) => {
          const idx = beforePlayers.findIndex((p) => p.id === id);
          if (idx < 0) return null;
          return {
            id: beforePlayers[idx].id,
            name: beforePlayers[idx].name,
            avatar: beforePlayers[idx].avatar,
            seatNumber: idx + 1,
          };
        })
        .filter(
          (v): v is { id: string; name: string; avatar: string; seatNumber: number } => Boolean(v)
        );
      weightedBreakdown.push({
        playerId: CAMPFIRE_ABSTAIN_ID,
        name: lang === 'vi' ? 'Lửa Trại (Phiếu Trắng)' : 'Campfire (Abstain)',
        avatar: '🔥',
        seatNumber: 0,
        votes: duskTally.abstainCount,
        voters: abstainVoters,
      });
    }
    weightedBreakdown.sort((a, b) => b.votes - a.votes || a.seatNumber - b.seatNumber);
    ann.voteBreakdown = weightedBreakdown;
    ann.votingMayorId = doubled;
    let chatMsg: string;
    if (!lynchedVictim) {
      // the sentence only: the ballot detail (with the blank row) and then the events are appended below
      chatMsg = ann.chatMessageText.split(' 🗳️')[0].replace(` ${ann.publicEvents.join(' ')}`, '');
    } else {
      const lynchedSeat = beforePlayers.findIndex((p) => p.id === lynchedVictim.id) + 1;
      const lynchedVotes =
        duskTally.counts[lynchedVictim.id] ?? match.pendingDuskVoteCounts?.[lynchedVictim.id] ?? 0;
      chatMsg =
        lang === 'vi'
          ? `⚖️ [Hoàng Hôn Ngày ${match.round}] ${lynchedVictim.name} (#${lynchedSeat}) nhận nhiều phiếu nhất (${lynchedVotes} phiếu) và bị treo cổ!`
          : `⚖️ [Day ${match.round} Dusk] ${lynchedVictim.name} (#${lynchedSeat}) received the most votes (${lynchedVotes}) and was executed!`;
    }
    if (weightedBreakdown.some((entry) => (entry.voters && entry.voters.length > 0) || entry.votes > 0)) {
      const voterSummaryText = weightedBreakdown
        .map((entry) => {
          const voterNames = (entry.voters || [])
            .map((v) => `#${v.seatNumber} ${v.name}${v.id === doubled ? ' (👑 x2)' : ''}`)
            .join(', ');
          return voterNames
            ? `${entry.name} (${entry.votes}: ${voterNames})`
            : `${entry.name} (${entry.votes})`;
        })
        .join(' | ');
      chatMsg = `${chatMsg} ${lang === 'vi' ? '🗳️ Chi tiết phiếu:' : '🗳️ Votes:'} ${voterSummaryText}.`;
    }
    if (ann.publicEvents.length > 0) {
      chatMsg = `${chatMsg} ${ann.publicEvents.join(' ')}`;
    }
    ann.chatMessageText = chatMsg;
    ann.privateNotice = null;
    ann.isHumanDead = false;
    return ann;
  };
  const duskAnn = buildBaseDusk('vi');
  const duskAnnEn = buildBaseDusk('en');
  match.duskAnnouncement = duskAnn;
  match.duskAnnouncementByLang = { vi: duskAnn, en: duskAnnEn };

  ctx.appendChat({
    id: `sys_dusk_${match.matchId}_${match.round}`,
    senderId: 'sys',
    senderName: 'Quản Trò',
    text: duskAnn.chatMessageText,
    textEn: duskAnnEn.chatMessageText,
    timestamp: now,
    isSystem: true,
    isGhost: false,
  });

  // The quiet draw is settled here, after the lynch and everything it dragged down (round not yet moved on).
  const win = checkWinCondition(match.players, lynchedId ?? undefined, { quietRounds: match.round - lastPublicDeathRound(match) });
  if (win.isOver && win.winner) {
    match.gameOverAfter = 'dusk';
    return enterGameOver(match, ctx, win.winner, win.reason, now);
  }

  // Still day: the village reads the verdict and talks, the ballots are closed.
  match.botVotePlan = [];
  match.botDayLines = undefined;
  enterGate(match, ctx, 'night', now);
  keepDeathNews(match, beforePlayers);
  return undefined;
}

/** Called once the board is up: whoever it has just declared dead keeps their copy after the day moves on. */
function keepDeathNews(match: OnlineMatchState, beforePlayers: Player[]): void {
  for (const p of match.players) {
    if (p.isBot || p.isAlive || !beforePlayers.find((b) => b.id === p.id)?.isAlive) continue;
    const vi = buildPersonalizedAnnouncement(match, p.id, p, 'vi');
    const en = buildPersonalizedAnnouncement(match, p.id, p, 'en');
    if (vi && en) (match.deathNews ??= {})[p.id] = { vi, en };
  }
}

/**
 * Real people a gate waits for: every one of them at the deal, the living ones later. A seat covered in the night still
 * counts until the village is told a bot is there.
 */
function gateWaiters(match: OnlineMatchState): Player[] {
  return match.players.filter((p) => p.isAlive && !p.isBot && match.standIn?.[p.id] !== 'left' && !speaksFor(match, p));
}

/** When the open gate should open: now if nobody is left to wait for, never later than its deadline. */
export function gateOpenAt(match: OnlineMatchState, ctx: Pick<MatchRoomBridge, 'isPlayerConnected' | 'disconnectedAt'>): number {
  if (match.gate?.hushUntil !== undefined) return match.gate.hushUntil; // nothing happens before this
  let hold = 0; // someone who just dropped is still waited for a little
  let onlyAbsent = false; // a connected seat nobody waits for
  for (const p of gateWaiters(match)) {
    if (match.gate?.ready[p.id]) continue;
    const here = ctx.isPlayerConnected ? ctx.isPlayerConnected(p.id) : true;
    if (match.idle?.[p.id]) {
      onlyAbsent ||= here;
      continue;
    }
    if (here) return match.phaseEndsAt;
    const since = ctx.disconnectedAt?.(p.id);
    // Dropped in the night: a gate opening on the others before the village is told would tell it.
    if (since !== undefined) hold = Math.max(hold, unseenDrop(match, p.id, since) ? outShownAt(match, since) : since + VOTE_DROP_GRACE_MS);
  }
  // Nobody pressed and the rest are away: the gate runs its full time, or an empty table would race through the
  // match. A ghost who is connected is somebody watching: they do not sit out the time of the absent.
  const watched = () => match.players.some((p) => !p.isAlive && !isAuto(match, p) && (ctx.isPlayerConnected?.(p.id) ?? true));
  if (onlyAbsent && !Object.keys(match.gate?.ready ?? {}).length && !watched()) return match.phaseEndsAt;
  return Math.min(hold, match.phaseEndsAt);
}

/**
 * Anything a person does by day or at a gate says they are back; the gate or vote that is open waits for them again.
 * Never in the night itself: only a night role has anything to do there, so a count that changed by morning would
 * name one.
 */
export function noteHere(match: OnlineMatchState, ctx: MatchRoomBridge, userId: string): boolean {
  if (!match.idle?.[userId] || (match.phase === 'night' && !match.gate)) return false;
  delete match.idle[userId];
  // An all-human vote may already be on its short close.
  if (match.phase === 'day_voting' && !match.gate && match.dayVotingBaseEndsAt && earlyVoteCloseAt(match, ctx) === null) {
    match.phaseEndsAt = Math.max(match.phaseEndsAt, match.dayVotingBaseEndsAt);
  }
  return true;
}

function enterGate(match: OnlineMatchState, ctx: MatchRoomBridge, kind: GateKind, now: number): void {
  // roleDeck is public, so hushing a dusk only when a Doppelganger was dealt tells nothing.
  const hush = kind === 'talk' || (kind === 'night' && match.roleDeck?.includes('doppelganger'));
  match.gate = { kind, ready: {}, ...(hush ? { hushUntil: now + GATE_HUSH_MS } : {}) };
  match.phaseStartedAt = now;
  match.phaseEndsAt = now + GATE_MS[kind];
  if (now >= gateOpenAt(match, ctx)) openGate(match, ctx, now);
}

/** The hush is over: from here the counts show and the gate may open. True when this call ended it. */
function endGateHush(match: OnlineMatchState, now: number): boolean {
  if (match.gate?.hushUntil === undefined || now < match.gate.hushUntil) return false;
  delete match.gate.hushUntil;
  return true;
}

export function openGate(match: OnlineMatchState, ctx: MatchRoomBridge, now: number): void {
  const kind = match.gate?.kind;
  if (!kind) return;
  // Run out, not pressed through: whoever is on the line and said nothing is not waited for again. Same for every role.
  if (now >= match.phaseEndsAt) {
    for (const p of gateWaiters(match)) {
      if (!match.gate!.ready[p.id] && (ctx.isPlayerConnected ? ctx.isPlayerConnected(p.id) : true)) (match.idle ??= {})[p.id] = true;
    }
  }
  match.gate = null;
  if (kind === 'start') {
    match.phaseStartedAt = now;
    setupCurrentNightStep(match, ctx, now);
  } else if (kind === 'night') {
    beginNewNight(match, ctx, match.round + 1, now, { keepDuskAnnouncement: true });
  } else {
    // phaseStartedAt stays the dawn: clients judge a late film by it.
    match.phaseEndsAt = now + toCustomTimerConfig(ctx.timerConfig).dayDiscussSec * 1000;
  }
}

/** A player is done reading. Anything stale, repeated or from someone not waited for changes nothing. */
export function applyOnlineGateReady(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  userId: string,
  kind: string,
  round: number,
  now: number
): { changed: boolean; opened: boolean; hushed?: boolean } {
  endGateHush(match, now);
  const gate = match.gate;
  if (!gate || gate.kind !== kind || match.round !== round || gate.ready[userId] || !gateWaiters(match).some((p) => p.id === userId)) {
    return { changed: false, opened: false };
  }
  gate.ready[userId] = true;
  if (gate.hushUntil !== undefined) return { changed: true, opened: false, hushed: true };
  if (now < gateOpenAt(match, ctx)) return { changed: true, opened: false };
  openGate(match, ctx, now);
  return { changed: true, opened: true };
}

function advanceNightStepOrResolveDawn(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): EloUpdateEntry[] | undefined {
  const finishingStep = match.nightSchedule[match.nightStepIndex] ?? null;

  // If a human Hunter's step finishes without receiving hunter_mark, set explicit null ("Không ghim")
  if (
    finishingStep?.key === 'hunter' &&
    getLivingHumanActorsForStep(match, finishingStep).length > 0 &&
    match.nightActions.hunterTargetId === undefined
  ) {
    match.nightActions.hunterTargetId = null;
  }

  // what the machine is about to choose for, before the fallback fills it
  const botOnly = getBotOnlyNightStep(match);
  const noPrey = finishingStep?.key === 'werewolf' && !match.nightActions.wolfTargetId;

  // Ensure any living bot wolf fills missing prey if human wolves timed out without picking
  runBotActionsForCurrentNightStep(match, ctx, { wolfTimeoutFallbackOnly: true });

  const answered = match.botAiNightDone?.endsWith(`:${match.matchId}:${match.round}:n${match.nightStepIndex}`);
  // kept in the heads' own record, which no screen is sent: which steps were a bot's alone tells who holds what
  if (finishingStep && !answered && (botOnly || (noPrey && match.nightActions.wolfTargetId))) ((match.botMinds ??= emptyMinds()).stood ??= []).push(finishingStep.key);

  // Record finalized visual skill cutscenes for the finishing step (never alters resolveNightActions!)
  recordStepSkillCutscenes(match, finishingStep);

  if (match.nightStepIndex + 1 < match.nightSchedule.length) {
    match.nightStepIndex += 1;
    setupCurrentNightStep(match, ctx, now);
    return undefined;
  }

  // Last night step finished -> Resolve Dawn authoritatively via rules.ts (including Night-Aim Hunter shots)
  match.botNightMemory = buildNightMemory(match.players, match.nightActions);
  const beforePlayers = match.players.map((p) => ({ ...p }));
  const { updatedPlayers, result } = resolveNightActions(match.players, match.nightActions, {
    wolfPupTriggered: match.wolfPupFrenzy,
    roundNumber: match.round,
    elderSealActive: match.elderSealActive,
  });

  match.players = updatedPlayers;
  // each seat's own record of the night, for its head (never another's)
  const minds = (match.botMinds ??= emptyMinds());
  for (const [id, saw] of Object.entries(ghostNightLog(beforePlayers, updatedPlayers, match.nightActions, match.round))) (mindOf(minds, id).nights ??= []).push(...saw);
  for (const [id, did] of Object.entries(nightLog(beforePlayers, updatedPlayers, match.nightActions, match.round, match.wolfPupFrenzy, match.elderSealActive, new Set(minds.stood)))) (mindOf(minds, id).nights ??= []).push(...did);
  delete minds.stood;
  if (match.story) {
    match.story = recordNight(match.story, { round: match.round, before: beforePlayers, after: updatedPlayers, actions: match.nightActions, result, frenzy: match.wolfPupFrenzy });
  }
  // Bot privacy: remember which Cursed were bitten tonight (they meet the pack only from the next night).
  for (const b of beforePlayers) {
    if (b.roleId === 'cursed' && updatedPlayers.find((p) => p.id === b.id)?.roleId === 'werewolf') (match.cursedWolfSince ??= {})[b.id] = match.round;
  }
  match.wolfPupFrenzy = Boolean(result.wolfPupTriggeredNextNight);

  // A covered Seer's look belongs to the seat: its owner reads it on coming back.
  if (result.seerInspection) {
    for (const p of beforePlayers) {
      if (p.roleId === 'seer' && match.standIn?.[p.id]) recordSeerLook(match, p.id, { ...result.seerInspection, round: match.round });
    }
  }
  const botSeer = keepBotSeerKnowledge(match, beforePlayers);
  if (botSeer) claimBotSeerMemory(match, botSeer.id);
  if (botSeer && result.seerInspection) {
    (match.checkedIdsByBotSeer ??= []).push(result.seerInspection.playerId);
    (match.nightsByBotSeer ??= {})[result.seerInspection.playerId] = match.round;
    const found = result.seerInspection.playerId;
    if (result.seerInspection.isWerewolf && !botSeer.hasUsedPower && !match.knownWolfIdsByBotSeer.includes(found)) {
      match.knownWolfIdsByBotSeer.push(found);
    }
  }

  match.pendingDawnBeforePlayers = beforePlayers;
  match.pendingDawnKilledIds = [...result.killedPlayerIds];
  match.pendingDawnNightResult = result;
  match.pendingDawnHunterShots = [...(result.hunterShots || [])];

  return finalizeDawn(match, ctx, now);
}

/** One look per night and seat; a later write for the same night replaces it. */
function recordSeerLook(match: OnlineMatchState, seatId: string, look: OnlineSeerInspection): void {
  match.seerInspectionsByPlayer[seatId] = look;
  const logs = (match.seerLogByPlayer ??= {});
  logs[seatId] = [...(logs[seatId] ?? []).filter((l) => l.round !== look.round), look];
}

/** The bot Seer's private results die with it: an heir (Doppelganger) starts from nothing. */
function keepBotSeerKnowledge(match: OnlineMatchState, before: Player[]): Player | undefined {
  const seer = match.players.find((p) => isAuto(match, p) && p.isAlive && p.roleId === 'seer');
  if (seer && before.find((b) => b.id === seer.id)?.roleId === 'seer') return seer;
  match.knownWolfIdsByBotSeer = [];
  match.checkedIdsByBotSeer = [];
  match.nightsByBotSeer = {};
  return undefined;
}

export function getConnectedLivingHumans(match: OnlineMatchState, ctx: MatchRoomBridge): Player[] {
  return match.players.filter(
    (p) =>
      p.isAlive &&
      !isAuto(match, p) &&
      (ctx.isPlayerConnected ? ctx.isPlayerConnected(p.id) : true)
  );
}

/** Everyone still waited for has asked for the vote, and somebody has. */
export function talkIsDone(match: OnlineMatchState, ctx: MatchRoomBridge): boolean {
  const here = getConnectedLivingHumans(match, ctx);
  const ready = match.dayReadyByPlayer ?? {};
  return here.some((h) => ready[h.id]) && here.every((h) => ready[h.id] || match.idle?.[h.id]);
}

function transitionToDayVoting(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): void {
  const timers = toCustomTimerConfig(ctx.timerConfig);
  match.botDayLines = undefined;
  match.phase = 'day_voting';
  match.phaseStartedAt = now;
  match.phaseEndsAt = now + timers.dayVoteSec * 1000;
  match.dayVotingBaseEndsAt = match.phaseEndsAt;
  match.dayReadyByPlayer = {};
  match.dawnAnnouncement = null;
  match.dawnAnnouncementByLang = undefined;
  match.deathCinematicByPlayer = {};
  match.deathCinematicByPlayerByLang = undefined;

  if (!match.dayBotVotesComputed) {
    // Bots do NOT vote at phase start: each gets its own slot (LLM asked at askAt, scripted pick at `at` if no answer).
    const aiOn = Boolean(ctx.deferBotDayLines?.());
    const bots = match.players.filter((p) => isAuto(match, p) && p.isAlive);
    const slots = planBotVoteSlots(bots.length, timers.dayVoteSec, aiOn, ctx.rng ?? Math.random);
    match.botVotePlan = bots.map((b, i) => ({ botId: b.id, askAt: now + slots[i].askAt, at: now + slots[i].castAt }));
    match.dayBotVotesComputed = true;
    match.voteTalkAt = now;
    match.voteExtensions = 0;
    syncVotesMap(match, ctx);
  }

  ctx.appendChat({
    id: `sys_vote_open_${match.matchId}_${match.round}`,
    senderId: 'sys',
    senderName: 'Quản Trò',
    text: `⚖️ [Ngày ${match.round}] Bắt đầu Bỏ Phiếu! Mọi người hãy chọn kẻ khả nghi hoặc bỏ phiếu trắng vào Lửa Trại.`,
    textEn: `⚖️ [Day ${match.round}] Voting begins! Pick a suspect or abstain at the Campfire.`,
    timestamp: now,
    isSystem: true,
    isGhost: false,
  });
}

function resolveDayVotingToDusk(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): EloUpdateEntry[] | undefined {
  // Auto-abstain any living human who did not cast a vote before voting closed (BUG-15)
  const votedIds = new Set(match.dayVotes.map((v) => v.voterId));
  for (const p of match.players) {
    if (p.isAlive && !votedIds.has(p.id)) {
      match.dayVotes = castSingleDayVote(match.dayVotes, p.id, CAMPFIRE_ABSTAIN_ID, true);
    }
  }
  syncVotesMap(match, ctx);

  const beforePlayers = match.players.map((p) => ({ ...p }));
  const tally = tallyVotesWithMayor(match.dayVotes, match.mayorId);

  match.pendingDuskBeforePlayers = beforePlayers;
  match.pendingLynchedVictimId = tally.targetId;
  match.pendingDuskVoteCounts = { ...tally.counts };
  match.pendingDuskVotes = [...match.dayVotes];
  match.pendingDuskIsTie = tally.isTie;
  match.pendingDuskElderPenalty = false;
  match.pendingDuskHunterShots = [];

  if (tally.targetId) {
    const lynchRes = applyDayLynch(match.players, tally.targetId, {
      elderSealActive: match.elderSealActive,
    });
    match.players = lynchRes.updatedPlayers;
    if (lynchRes.elderLynchedPenalty) {
      match.elderSealActive = true;
      match.pendingDuskElderPenalty = true;
    }
    if (lynchRes.wolfPupTriggeredNextNight) {
      match.wolfPupFrenzy = true;
    }
  }
  if (match.story) {
    match.story = recordDay(match.story, {
      round: match.round,
      before: beforePlayers,
      after: match.players,
      votes: match.dayVotes,
      lynchedId: tally.targetId,
      counts: tally.counts,
      isTie: tally.isTie,
      elderPenalty: match.pendingDuskElderPenalty,
      mayorId: match.mayorId,
    });
  }

  return finalizeDusk(match, ctx, now);
}

// ---------- People who are out ----------

/** A person who just dropped out of the running night step: play what they had not played. */
function takeOverNightStep(match: OnlineMatchState, ctx: MatchRoomBridge, userId: string): void {
  const step = match.nightSchedule[match.nightStepIndex] ?? null;
  const p = match.players.find((x) => x.id === userId);
  if (!step || !p || !isPlayerAwakeForNightStep(p, step.key, match.round) || getLivingHumanActorsForStep(match, step).length > 0) return;
  const a = match.nightActions;
  const picks: Record<string, unknown[]> = {
    werewolf: [match.wolfPackPicks[userId]?.primary],
    seer: [a.seerTargetId],
    bodyguard: [a.guardTargetId],
    hunter: [a.hunterTargetId],
    witch: [a.witchHealTargetId, a.witchPoisonTargetId],
    cupid: [a.cupidLovers],
    doppelganger: [a.doppelgangerTargetId],
  };
  if (!match.stepConfirmedBy[userId] && !(picks[step.key] ?? []).some((v) => v !== undefined)) return runBotActionsForCurrentNightStep(match, ctx);
  match.humanStepKey = match.botComputedStepKey = `${match.round}:${match.nightStepIndex}:${step.key}`;
  if (step.key === 'witch') match.botWitchActedTonight = true;
  match.stepConfirmedBy[userId] = true;
}

/** The server-played Seer's memory belongs to one seat: an heir (Doppelganger) reads none of it. */
export function botSeerMemory(match: OnlineMatchState, seatId: string | undefined): { wolves: string[]; checked: string[] } {
  if (!seatId || match.botSeerId !== seatId) return { wolves: [], checked: [] };
  return { wolves: match.knownWolfIdsByBotSeer, checked: match.checkedIdsByBotSeer ?? [] };
}

/** Call before writing: another seat's memory is dropped first. */
function claimBotSeerMemory(match: OnlineMatchState, seatId: string): void {
  if (match.botSeerId === seatId) return;
  match.botSeerId = seatId;
  match.knownWolfIdsByBotSeer = [];
  match.checkedIdsByBotSeer = [];
  match.nightsByBotSeer = {};
}

const livingBotSeerId = (match: OnlineMatchState): string | undefined =>
  match.players.find((p) => isAuto(match, p) && p.isAlive && p.roleId === 'seer')?.id;

/** Put the server on a living person's seat. */
export function standInFor(match: OnlineMatchState, ctx: MatchRoomBridge, userId: string, why: 'left' | 'away', now: number): boolean {
  const p = match.players.find((x) => x.id === userId);
  const was = match.standIn?.[userId];
  if (!p || p.isBot || !p.isAlive || match.phase === 'game_over' || match.phase === 'lobby' || was === why || was === 'left') return false;
  (match.standIn ??= {})[userId] = why;
  if (was) return true;
  delete match.dayReadyByPlayer[userId];
  // The bot knows what this seat was told, no more.
  const latest = match.seerInspectionsByPlayer[userId];
  const seen = p.roleId === 'seer' ? (match.seerLogByPlayer?.[userId] ?? (latest ? [latest] : [])) : [];
  if (p.roleId === 'seer') claimBotSeerMemory(match, userId);
  for (const look of seen) {
    if ((match.checkedIdsByBotSeer ?? []).includes(look.playerId)) continue;
    (match.checkedIdsByBotSeer ??= []).push(look.playerId);
    (match.nightsByBotSeer ??= {})[look.playerId] = look.round;
    if (look.isWerewolf && !match.knownWolfIdsByBotSeer.includes(look.playerId)) match.knownWolfIdsByBotSeer.push(look.playerId);
  }
  if (match.phase === 'night' && !match.gate) takeOverNightStep(match, ctx, userId);
  if (match.phase === 'day_voting' && !match.gate && !match.dayVotes.some((v) => v.voterId === userId && v.targetId)) {
    const [slot] = planBotVoteSlots(1, Math.max(1, (match.phaseEndsAt - now) / 1000), Boolean(ctx.deferBotDayLines?.()), ctx.rng ?? Math.random);
    match.botVotePlan = [...(match.botVotePlan ?? []), { botId: userId, askAt: now + slot.askAt, at: now + slot.castAt }];
  }
  return true;
}

/** Cover those gone too long, and hand the seat back to whoever returned. */
export function syncStandIns(match: OnlineMatchState, ctx: MatchRoomBridge, now: number): boolean {
  if (match.phase === 'game_over' || match.phase === 'lobby') return false;
  let changed = false;
  for (const p of match.players) {
    if (p.isBot || match.standIn?.[p.id] === 'left') continue;
    if (ctx.isPlayerConnected ? ctx.isPlayerConnected(p.id) : true) {
      if (!match.standIn?.[p.id]) continue;
      delete match.standIn[p.id];
      match.botVotePlan = match.botVotePlan?.filter((e) => e.botId !== p.id);
      changed = true;
    } else {
      const since = ctx.disconnectedAt?.(p.id);
      if (since !== undefined && now - since >= STAND_IN_MS) changed = standInFor(match, ctx, p.id, 'away', now) || changed;
    }
  }
  return changed;
}

/** When a dropped player may be shown to the village: OUT_SHOWN_MS past dawn if they dropped at night. */
export const outShownAt = (match: Pick<OnlineMatchState, 'dayStartedAt'>, disconnectedAt: number): number =>
  Math.max(disconnectedAt, match.dayStartedAt ?? 0) + OUT_SHOWN_MS;

/**
 * A drop in the night the village has not been told of. Until outShownAt such a seat is here to the seat list, the
 * counts and the gate alike.
 */
export const unseenDrop = (match: Pick<OnlineMatchState, 'phase' | 'dayStartedAt' | 'shownOut'>, userId: string, since: number | undefined): since is number =>
  match.phase !== 'night' && match.phase !== 'game_over' && match.phase !== 'lobby' &&
  since !== undefined && since < (match.dayStartedAt ?? 0) && !match.shownOut?.[userId];

/** Tell the village, one line each in seat order, who went and who is back. Never at night. */
export function publishOuts(match: OnlineMatchState, ctx: MatchRoomBridge, now: number): boolean {
  if (match.phase === 'night' || match.phase === 'game_over' || match.phase === 'lobby') return false;
  let changed = Boolean(match.face);
  delete match.face;
  for (const p of match.players) {
    if (p.isBot) continue;
    const was = match.shownOut?.[p.id];
    let out: OutKind | undefined;
    if (match.standIn?.[p.id] === 'left') out = 'left';
    else if (!(ctx.isPlayerConnected ? ctx.isPlayerConnected(p.id) : true)) {
      // Walked out dead: no seat left to mark, and no bot to speak of.
      if (ctx.isPlayerPresent && !ctx.isPlayerPresent(p.id)) {
        if (was) {
          delete match.shownOut![p.id];
          changed = true;
        }
        continue;
      }
      // A reload is not worth a line. Drops during the night also wait OUT_SHOWN_MS past dawn, so a dark screen at
      // night does not name who had nothing to press.
      const since = ctx.disconnectedAt?.(p.id);
      if (since === undefined || now < outShownAt(match, since) || !(p.isAlive || was)) continue;
      out = match.standIn?.[p.id] ? 'away' : 'offline';
    }
    if (out === was) continue;
    changed = true;
    if (out) (match.shownOut ??= {})[p.id] = out;
    else delete match.shownOut![p.id];
    const line =
      out === 'left' ? [`${p.name} đã rời ván, máy chơi hộ.`, `${p.name} left, a bot plays their seat.`]
      : out && !was ? [`${p.name} rớt mạng.`, `${p.name} lost connection.`]
      : !out ? [`${p.name} đã vào lại.`, `${p.name} is back.`]
      : null;
    if (line) {
      ctx.appendChat({ id: `sys_out_${match.matchId}_${p.id}_${out ?? 'back'}_${now}`, senderId: 'sys', senderName: 'Quản Trò', text: line[0], textEn: line[1], timestamp: now, isSystem: true, isNotice: true, isGhost: false });
    }
  }
  return changed;
}

// ---------- LLM bot hooks (see onlineBotAi.ts) ----------

/** The current night step when only bots wake for it (humans keep full control of their own step). */
export function getBotOnlyNightStep(match: OnlineMatchState): { step: AutoGMNightStep; actors: Player[] } | null {
  if (match.phase !== 'night' || match.gate) return null;
  const step = match.nightSchedule[match.nightStepIndex] ?? null;
  if (!step || getLivingHumanActorsForStep(match, step).length > 0) return null;
  if (match.humanStepKey === `${match.round}:${match.nightStepIndex}:${step.key}`) return null;
  const actors = getLivingBotActorsForStep(match, step);
  return actors.length > 0 ? { step, actors } : null;
}

/** A bot Wolf's bite while a person of the pack has not picked. It leaves no pack pick behind: theirs still wins. */
export function applyBotPackBite(match: OnlineMatchState, expect: { matchId: number; round: number; stepIndex: number }, d: { step: string; target?: string | null; second?: string | null }): boolean {
  if (match.matchId !== expect.matchId || match.round !== expect.round || match.phase !== 'night' || match.nightStepIndex !== expect.stepIndex || d.step !== 'werewolf') return false;
  const humans = match.players.filter((p) => p.isAlive && isInPack(match, p) && !isAuto(match, p));
  let done = false;
  if (d.target && !humans.some((h) => match.wolfPackPicks[h.id]?.primary)) done = Boolean((match.nightActions.wolfTargetId = d.target));
  if (match.wolfPupFrenzy && d.second && d.second !== match.nightActions.wolfTargetId && !humans.some((h) => match.wolfPackPicks[h.id]?.secondary)) done = Boolean((match.nightActions.secondWolfTargetId = d.second));
  return done;
}

/**
 * Overrides the rule-based pick of the current bot-only night step with a validated LLM decision.
 * Returns false (and changes nothing) when the match moved on, so a late answer can never leak into a later step.
 */
export function applyBotAiNightDecision(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  expect: { matchId: number; round: number; stepIndex: number },
  d: { step: NightStepKey; target?: string | null; second?: string | null; lovers?: [string, string]; heal?: string | null; poison?: string | null }
): boolean {
  if (match.matchId !== expect.matchId || match.round !== expect.round || match.nightStepIndex !== expect.stepIndex) return false;
  const job = getBotOnlyNightStep(match);
  if (!job || job.step.key !== d.step) return false;
  const a = match.nightActions;
  switch (d.step) {
    case 'werewolf': {
      if (!d.target) return false;
      const previous = a.wolfTargetId;
      a.wolfTargetId = d.target;
      if (match.wolfPupFrenzy) {
        if (d.second) a.secondWolfTargetId = d.second;
        // The new first victim may equal the scripted second one: swap so frenzy still bites two.
        if (a.secondWolfTargetId === d.target) a.secondWolfTargetId = previous !== d.target ? previous : null;
      }
      for (const w of job.actors) {
        match.wolfPackPicks[w.id] = { primary: a.wolfTargetId ?? undefined, secondary: a.secondWolfTargetId ?? undefined };
      }
      break;
    }
    case 'seer':
      if (!d.target) return false;
      a.seerTargetId = d.target;
      break;
    case 'bodyguard':
      if (!d.target) return false;
      a.guardTargetId = d.target;
      break;
    case 'hunter':
      a.hunterTargetId = d.target ?? null;
      break;
    case 'doppelganger':
      if (!d.target) return false;
      a.doppelgangerTargetId = d.target;
      break;
    case 'cupid':
      if (!d.lovers) return false;
      a.cupidLovers = d.lovers;
      break;
    case 'witch':
      a.witchHealTargetId = d.heal ?? undefined;
      a.witchPoisonTargetId = d.poison ?? undefined;
      break;
  }
  // Replace the cutscene recorded for the rule-based pick (ids embed the target).
  const prefix = `nsc_${match.matchId}_r${match.round}_${d.step}_`;
  match.nightSkillEvents = (match.nightSkillEvents ?? []).filter((e) => !e.id.startsWith(prefix));
  recordStepSkillCutscenes(match, job.step);
  return true;
}

/** Replaces one living bot's vote with a validated LLM vote while voting is open. */
export function applyBotAiVote(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  expect: { matchId: number; round: number },
  botId: string,
  targetId: string
): boolean {
  if (match.phase !== 'day_voting' || match.gate || match.matchId !== expect.matchId || match.round !== expect.round) return false;
  const bot = match.players.find((p) => p.id === botId);
  if (!bot || !isAuto(match, bot) || !bot.isAlive) return false;
  if (targetId !== CAMPFIRE_ABSTAIN_ID && !match.players.some((p) => p.id === targetId && p.isAlive && p.id !== botId)) return false;
  match.dayVotes = castSingleDayVote(match.dayVotes, botId, targetId);
  match.botVotePlan = match.botVotePlan?.filter((e) => e.botId !== botId);
  match.voteTalkAt = Date.now(); // a vote just changed: let the table see it before the phase may close
  syncVotesMap(match, ctx);
  return true;
}

const VOTE_DROP_GRACE_MS = 10_000;
type VoteCtx = Pick<MatchRoomBridge, 'isPlayerConnected' | 'disconnectedAt' | 'aiBusy'>;

/** Quiet time after the last vote / table talk before an all-humans-voted vote may close (bots + humans still arguing). */
export const VOTE_QUIET_MS = 7000;
const VOTE_TALK_MIN_LEFT_MS = 10_000;
const VOTE_MAX_EXTENSIONS = 2;

/** A living human talked while voting is open: remember it, and give the table a little more time to be persuaded (max 2 times). */
export function noteVotingTalk(match: OnlineMatchState, now: number): void {
  if (match.phase !== 'day_voting' || match.gate) return;
  match.voteTalkAt = now;
  if (match.phaseEndsAt - now < VOTE_TALK_MIN_LEFT_MS && (match.voteExtensions ?? 0) < VOTE_MAX_EXTENSIONS) {
    match.voteExtensions = (match.voteExtensions ?? 0) + 1;
    match.phaseEndsAt = now + VOTE_TALK_MIN_LEFT_MS;
  }
}

/** When may an open vote close early? Every connected living human voted, every bot voted, no LLM call in flight, and (with bots) a quiet moment passed. */
export function earlyVoteCloseAt(match: OnlineMatchState, ctx: VoteCtx): number | null {
  const humans = match.players.filter((p) => p.isAlive && !isAuto(match, p));
  const voted = new Set(match.dayVotes.filter((v) => Boolean(v.targetId)).map((v) => v.voterId));
  let connected = 0;
  let holdUntil = 0; // a voter who just dropped still counts until the grace runs out
  for (const h of humans) {
    const here = ctx.isPlayerConnected ? ctx.isPlayerConnected(h.id) : true;
    // Not waited for: their ballot is the blank one of a clock that ran out.
    if (match.idle?.[h.id] && !voted.has(h.id)) continue;
    if (here) connected++;
    if (voted.has(h.id)) continue;
    if (here) return null;
    const since = ctx.disconnectedAt?.(h.id);
    if (since !== undefined) holdUntil = Math.max(holdUntil, since + VOTE_DROP_GRACE_MS);
  }
  // nobody to wait for when every person is dead; living people who all dropped are waited for as before
  if (connected === 0 && humans.length > 0) return null;
  if (ctx.aiBusy?.()) return null;
  const botsAlive = match.players.some((p) => isAuto(match, p) && p.isAlive);
  if (!botsAlive) return Math.max(holdUntil, (match.voteTalkAt ?? 0) + 1500); // all-human table: close right after the last vote, as before
  if ((match.botVotePlan?.length ?? 0) > 0) return null;
  // an empty village (bots only) still gets its moment from the start of the vote
  return Math.max(holdUntil, (humans.length ? (match.voteTalkAt ?? 0) : Math.max(match.voteTalkAt ?? 0, match.phaseStartedAt ?? 0)) + VOTE_QUIET_MS);
}

/** Earliest moment the voting phase needs a tick: next bot slot, early close, or the deadline. */
export function nextVotingEventAt(match: OnlineMatchState, ctx: VoteCtx): number {
  let t = match.phaseEndsAt;
  for (const e of match.botVotePlan ?? []) t = Math.min(t, e.at);
  const early = earlyVoteCloseAt(match, ctx);
  if (early !== null) t = Math.min(t, early);
  return t;
}

/** Pack lines that may speak of today's ballot (last night's included), of the senders `by` picks. */
function packLines(match: OnlineMatchState, chat: RealtimeChatMessage[], by: (p: Player) => boolean): Array<PackLine & { from: string }> {
  const since = match.nightStartedAt ?? match.dayStartedAt ?? 0;
  const dawn = match.phase === 'night' ? Infinity : (match.dayStartedAt ?? 0);
  return chat
    .filter((m) => m.isWolf && m.timestamp >= since && match.players.some((p) => p.id === m.senderId && p.isAlive && isInPack(match, p) && by(p)))
    .map((m) => ({ text: m.text, night: m.timestamp < dawn, from: m.senderId }));
}

/** What the living human wolves asked the pack to do with its ballots today. */
export function packWishToday(match: OnlineMatchState, chat: RealtimeChatMessage[]): PackWish {
  return packDayWish(packLines(match, chat, (p) => !isAuto(match, p)), match.players);
}

/** What one packmate has itself said it will do with its ballot today, less what a person's later order overrules. */
export function packWordOf(match: OnlineMatchState, chat: RealtimeChatMessage[], id: string): PackWish {
  const lines = packLines(match, chat, (p) => p.id === id || !isAuto(match, p));
  return packHeld(lines.map((l) => ({ ...l, mine: l.from === id })), match.players);
}

/** Packmates other than `botId` who have promised `targetId` or are voting for it. */
export function packStanding(match: OnlineMatchState, chat: RealtimeChatMessage[], botId: string, targetId: string): number {
  return match.players.filter(
    (p) => p.id !== botId && p.isAlive && isInPack(match, p) && (match.dayVotes.some((v) => v.voterId === p.id && v.targetId === targetId) || packWordOf(match, chat, p.id).target === targetId)
  ).length;
}

/**
 * A bot's line for the pack as it may be said: never a promise its cast ballot denies (`kept` then), and not as the
 * third wolf standing on one name (see keepsApart).
 */
export function packSay(match: OnlineMatchState, chat: RealtimeChatMessage[], botId: string, line: { vi: string; en: string }, kept: () => { vi: string; en: string }): { vi: string; en: string } {
  let said = packDayWish([{ text: line.vi, night: match.phase === 'night' }], match.players, true);
  const me = plainName(match.players.find((p) => p.id === botId)?.name ?? '');
  const voiced = (l: { vi: string; en: string }) => ({ ...l, vi: inVoice(l.vi, me) });
  const ballot = match.phase === 'day_voting' ? match.dayVotes.find((v) => v.voterId === botId)?.targetId : undefined;
  if (ballot) return breaksWord(said, ballot) ? voiced(kept()) : line;
  const order = match.phase === 'night' || !bareAgreement(line.vi, said) ? null : packWishToday(match, chat);
  const asked = order && match.players.find((p) => p.id === (order.target ?? order.spare[0]));
  if (asked) {
    line = voiced(scriptedPackDayReply({ name: plainName(asked.name), spare: !order.target, agree: followsPack(botId, match.round, asked.id) }));
    said = packDayWish([{ text: line.vi, night: false }], match.players, true);
  }
  const t = said.target;
  const named = match.players.find((p) => p.id === t);
  return named && keepsApart(botId, match.round, named.id, packStanding(match, chat, botId, named.id)) ? voiced(apartLine(plainName(named.name))) : line;
}

/** A bot wolf whose ballot went against its word says so in the pack channel, once: the new line is its word. */
function takeBackPackWords(match: OnlineMatchState, ctx: MatchRoomBridge): void {
  if (match.phase !== 'day_voting' || ctx.ownWords?.()) return;
  for (const v of match.dayVotes) {
    const bot = match.players.find((p) => p.id === v.voterId);
    // a seat covered for a person who left says nothing in their name
    if (!bot || !v.targetId || !bot.isAlive || !speaksFor(match, bot) || !isInPack(match, bot)) continue;
    // everything it said counts here: only doing what the person asked needs no word about it
    const said = packDayWish(packLines(match, ctx.chatMessages, (p) => p.id === bot.id), match.players, true);
    if (!breaksWord(said, v.targetId) || v.targetId === packWishToday(match, ctx.chatMessages).target) continue;
    const id = `bot_wolf_back_${match.matchId}_${match.round}_${bot.id}_`;
    // never the same take-back twice in a row, should a line ever fail to read back
    if ([...ctx.chatMessages].reverse().find((c) => c.id.startsWith(id))?.id.startsWith(`${id}${v.targetId}_`)) continue;
    const line = takeBackLine(v.targetId === CAMPFIRE_ABSTAIN_ID ? null : plainName(match.players.find((p) => p.id === v.targetId)?.name ?? '?'));
    ctx.appendChat({ id: `${id}${v.targetId}_${Date.now().toString(36)}`, senderId: bot.id, senderName: bot.name, text: inVoice(line.vi, plainName(bot.name)), textEn: line.en, timestamp: Date.now(), isSystem: false, isGhost: false, isWolf: true });
  }
}

/** A bot's scripted ballot; a wolf bot takes the pack's wish into account. */
export function packPick(match: OnlineMatchState, bot: Player, pick: string, wish: PackWish, chat: RealtimeChatMessage[] = []): string {
  if (!isInPack(match, bot)) return pick;
  // its own word first, then what the pack's person asked for; else a packmate going down anyway may get this vote too
  const alive = match.players.filter((p) => p.isAlive);
  const own = packWordOf(match, chat, bot.id);
  const bus = !wish.target && !own.target && !own.spare.length && doomedMate({ me: bot.id, round: match.round, pack: alive.filter((p) => isInPack(match, p)).map((p) => p.id), lover: bot.loverId, votes: match.dayVotes, mayorId: match.mayorId, living: alive.length });
  if (bus && !wish.spare.includes(bus)) return bus;
  return packBallot(bot.id, match.round, pick, wish, alive.filter((p) => !isInPack(match, p)).map((p) => p.id), match.dayVotes, own, alive.map((p) => p.id));
}

/** Whom the rule-based vote would have this bot pick, seen the way the board stands. */
export function scriptedBallot(match: OnlineMatchState, chatSignals: ReturnType<typeof extractChatVoteSignals>, botId: string, currentVotes: VoteRecord[]): string | undefined {
  const seen = botSeerMemory(match, livingBotSeerId(match));
  return computeSmartBotDayVotes(
    hideNewWolves(asPlayed(match), match.cursedWolfSince, match.round),
    seen.wolves,
    null,
    chatSignals,
    null,
    { currentVotes, mayorId: match.mayorId, cleared: seen.checked.filter((id) => !seen.wolves.includes(id)), sideOf: (id) => match.botMinds?.minds[id]?.side?.by }
  ).find((v) => v.voterId === botId)?.targetId;
}

/** A big table's bot that no model is asked for votes its own head; a Seer's checks still rule its ballot. */
function headPick(match: OnlineMatchState, bot: Player): string | undefined {
  const seen = botSeerMemory(match, bot.id);
  if (seen.wolves.some((id) => match.players.some((p) => p.id === id && p.isAlive))) return;
  const off = [bot.loverId ?? '', ...(isInPack(match, bot) ? match.players.filter((p) => isInPack(match, p)).map((p) => p.id) : []), ...seen.checked];
  return headBallot(match.botMinds?.minds[bot.id], bot.id, match.players.filter((p) => p.isAlive).map((p) => p.id), off);
}

/** Scripted fallback votes whose moment has come (bots the LLM did not answer for, or AI off). */
function castDueBotVotes(match: OnlineMatchState, ctx: MatchRoomBridge, now: number): boolean {
  const plan = match.botVotePlan;
  if (!plan?.length) return false;
  // a head of its own still has its say: no stock ballot before the last moment (a match just loaded has its slot times back)
  const heads = Boolean(ctx.headsPlay?.());
  if (heads || ctx.ownWords?.()) for (const e of plan) e.at = Math.max(e.at, match.phaseEndsAt - 1500);
  const due = plan.filter((e) => e.at <= now);
  if (!due.length) return false;
  match.botVotePlan = plan.filter((e) => e.at > now);
  const chatSignals = extractChatVoteSignals(ctx.chatMessages, match.players);
  let changed = false;
  for (const e of due) {
    const bot = match.players.find((p) => p.id === e.botId);
    if (!bot || !bot.isAlive || match.dayVotes.some((v) => v.voterId === e.botId && v.targetId)) continue;
    // asked per slot: two bots due on the same tick must see each other's ballot
    const pick = heads
      ? saidBallot(ctx.chatMessages, match.players, e.botId, match.dayStartedAt ?? 0)
      : (e.head && headPick(match, bot)) || scriptedBallot(match, chatSignals, e.botId, match.dayVotes);
    if (!pick) continue;
    match.dayVotes = castSingleDayVote(match.dayVotes, e.botId, heads ? pick : packPick(match, bot, pick, packWishToday(match, ctx.chatMessages), ctx.chatMessages));
    if (heads) (mindOf((match.botMinds ??= emptyMinds()), e.botId).nights ??= []).push(standInNote(match.round, pick, match.players));
    changed = true;
  }
  if (changed) {
    match.voteTalkAt = now;
    syncVotesMap(match, ctx);
  }
  return true;
}

/**
 * Lazy deadline tick — works identically on 1s setInterval (Node) or per-request HTTP poll (Netlify).
 */
export function tickOnlineMatchIfDue(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): { changed: boolean; eloUpdates?: EloUpdateEntry[]; quiet?: boolean } {
  // `quiet`: a seat was covered or handed back. Worth saving, not worth telling anybody.
  const quiet = syncStandIns(match, ctx, now);
  const res = tickPhase(match, ctx, now);
  const told = publishOuts(match, ctx, now);
  return { ...res, changed: res.changed || told, ...(quiet ? { quiet } : {}) };
}

function tickPhase(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  now: number
): { changed: boolean; eloUpdates?: EloUpdateEntry[] } {
  if (match.phase === 'game_over' || match.phase === 'lobby') {
    return { changed: false };
  }

  if (match.gate) {
    const revealed = endGateHush(match, now);
    if (now < gateOpenAt(match, ctx)) return { changed: revealed };
    openGate(match, ctx, now);
    return { changed: true };
  }

  if (match.phase === 'day_discussion') {
    if (talkIsDone(match, ctx)) {
      transitionToDayVoting(match, ctx, now);
      return { changed: true };
    }
  }

  if (match.phase === 'day_voting') {
    const castNow = castDueBotVotes(match, ctx, now);
    const early = earlyVoteCloseAt(match, ctx);
    if (early !== null && now >= early && now < match.phaseEndsAt) match.phaseEndsAt = now; // falls through to the dusk resolution below
    if (castNow && now < match.phaseEndsAt) return { changed: true };
  }

  if (now < match.phaseEndsAt) {
    return { changed: false };
  }

  if (match.phase === 'night') {
    const eloUpdates = advanceNightStepOrResolveDawn(match, ctx, now);
    return { changed: true, eloUpdates };
  }

  if (match.phase === 'day_discussion') {
    transitionToDayVoting(match, ctx, now);
    return { changed: true };
  }

  if (match.phase === 'day_voting') {
    const eloUpdates = resolveDayVotingToDusk(match, ctx, now);
    return { changed: true, eloUpdates };
  }

  return { changed: false };
}

/**
 * Validates and applies a human player's night action.
 * Auto-advances the night step immediately once all living human actors confirm.
 */
export function applyOnlineNightAction(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  userId: string,
  action: OnlineNightActionPayload,
  now: number
): { ok: true; eloUpdates?: EloUpdateEntry[] } | { ok: false; error: string } {
  if (match.phase !== 'night' || match.gate) {
    return { ok: false, error: 'Hiện không phải pha Ban Đêm.' };
  }
  const currentStep = match.nightSchedule[match.nightStepIndex] ?? null;
  if (!currentStep) {
    return { ok: false, error: 'Không có lượt đêm nào đang hoạt động.' };
  }
  const actor = match.players.find((p) => p.id === userId);
  if (!actor || !actor.isAlive) {
    return { ok: false, error: 'Bạn đã tử trận và không thể hành động ban đêm.' };
  }
  if (!isPlayerAwakeForNightStep(actor, currentStep.key, match.round)) {
    return { ok: false, error: 'Hiện chưa đến lượt vai trò của bạn.' };
  }
  if (match.stepConfirmedBy[userId]) {
    if (action.actionType === 'confirm_done') {
      return { ok: true };
    }
    return { ok: false, error: 'Bạn đã xác nhận lượt đêm này rồi.' };
  }

  const targetId = action.targetId ?? null;
  const secondTargetId = action.secondTargetId ?? null;

  switch (action.actionType) {
    case 'wolf_bite': {
      if (currentStep.key !== 'werewolf') {
        return { ok: false, error: 'Không phải lượt Ma Sói.' };
      }
      if (targetId !== null) {
        const target = match.players.find((p) => p.id === targetId && p.isAlive);
        if (!target) return { ok: false, error: 'Mục tiêu cắn không hợp lệ.' };
      }
      const prev = match.wolfPackPicks[userId] || {};
      match.wolfPackPicks[userId] = {
        ...prev,
        primary: targetId ?? undefined,
        secondary: prev.secondary === targetId ? undefined : prev.secondary,
      };
      const consensus = computeWolfConsensus(match, targetId, null);
      match.nightActions.wolfTargetId = consensus.primary;
      match.nightActions.secondWolfTargetId = consensus.secondary;
      return { ok: true };
    }

    case 'wolf_second_bite': {
      if (currentStep.key !== 'werewolf' || !match.wolfPupFrenzy) {
        return { ok: false, error: 'Đàn Sói không ở trạng thái Cuồng Nộ 2 mục tiêu.' };
      }
      if (targetId !== null) {
        const target = match.players.find((p) => p.id === targetId && p.isAlive);
        if (!target) return { ok: false, error: 'Mục tiêu cắn thứ 2 không hợp lệ.' };
        if (targetId === match.wolfPackPicks[userId]?.primary) {
          return { ok: false, error: 'Hai mục tiêu cắn của Đàn Sói phải khác nhau.' };
        }
      }
      const prev = match.wolfPackPicks[userId] || {};
      match.wolfPackPicks[userId] = { ...prev, secondary: targetId ?? undefined };
      // Keep the current primary on ties: choosing a second target must not flip the first.
      const consensus = computeWolfConsensus(match, match.nightActions.wolfTargetId, targetId);
      match.nightActions.wolfTargetId = consensus.primary;
      match.nightActions.secondWolfTargetId = consensus.secondary;
      return { ok: true };
    }

    case 'guard': {
      if (currentStep.key !== 'bodyguard') {
        return { ok: false, error: 'Không phải lượt Bảo Vệ.' };
      }
      if (targetId !== null) {
        const target = match.players.find((p) => p.id === targetId && p.isAlive);
        if (!target) return { ok: false, error: 'Mục tiêu bảo vệ không hợp lệ.' };
        if (target.protectedLastNight) {
          return { ok: false, error: 'Không thể bảo vệ cùng một người 2 đêm liên tiếp!' };
        }
      }
      match.nightActions.guardTargetId = targetId;
      return { ok: true };
    }

    case 'hunter_mark': {
      if (currentStep.key !== 'hunter') {
        return { ok: false, error: 'Không phải lượt Thợ Săn.' };
      }
      if (actor.hasUsedPower) {
        return { ok: false, error: 'Quyền năng Thợ Săn đã bị phong ấn.' };
      }
      if (targetId !== null) {
        if (targetId === userId) {
          return { ok: false, error: 'Thợ Săn không thể tự ghim chính mình.' };
        }
        const target = match.players.find((p) => p.id === targetId && p.isAlive);
        if (!target) {
          return { ok: false, error: 'Mục tiêu ghim đạn không hợp lệ.' };
        }
      }
      match.nightActions.hunterTargetId = targetId;
      return { ok: true };
    }

    case 'seer_inspect': {
      if (currentStep.key !== 'seer') {
        return { ok: false, error: 'Không phải lượt Tiên Tri.' };
      }
      const existing = match.seerInspectionsByPlayer[userId];
      if (existing && existing.round === match.round) {
        return { ok: false, error: 'Bạn đã soi 1 người trong đêm nay rồi.' };
      }
      if (!targetId || targetId === userId) {
        return { ok: false, error: 'Hãy chọn 1 người chơi khác còn sống để soi.' };
      }
      const target = match.players.find((p) => p.id === targetId && p.isAlive);
      if (!target) {
        return { ok: false, error: 'Mục tiêu Tiên Tri không hợp lệ.' };
      }
      match.nightActions.seerTargetId = target.id;
      const isWerewolf = isWolfRole(target.roleId);
      recordSeerLook(match, userId, { playerId: target.id, roleId: target.roleId, isWerewolf, round: match.round });
      recordStepSkillCutscenes(match, currentStep);
      return { ok: true };
    }

    case 'witch_heal': {
      if (currentStep.key !== 'witch') {
        return { ok: false, error: 'Không phải lượt Phù Thủy.' };
      }
      if (actor.hasUsedHeal || actor.hasUsedPower) {
        return { ok: false, error: 'Bạn đã dùng Bình Cứu hoặc quyền năng đã bị phong ấn.' };
      }
      if (targetId === null) {
        match.nightActions.witchHealTargetId = null;
        return { ok: true };
      }
      const dying = getDyingWolfVictimsForWitch(
        match.players,
        match.nightActions,
        match.wolfPupFrenzy
      );
      if (!dying.includes(targetId)) {
        return { ok: false, error: 'Người này không phải nạn nhân sắp tử vong vì Ma Sói đêm nay.' };
      }
      if (targetId === match.nightActions.witchPoisonTargetId) {
        return { ok: false, error: 'Không thể vừa Cứu vừa Độc cùng một người trong đêm.' };
      }
      match.nightActions.witchHealTargetId = targetId;
      return { ok: true };
    }

    case 'witch_poison': {
      if (currentStep.key !== 'witch') {
        return { ok: false, error: 'Không phải lượt Phù Thủy.' };
      }
      if (actor.hasUsedPoison || actor.hasUsedPower) {
        return { ok: false, error: 'Bạn đã dùng Bình Độc hoặc quyền năng đã bị phong ấn.' };
      }
      if (targetId !== null) {
        if (!witchCanPoison(match.round, match.players.length)) {
          return { ok: false, error: 'Đêm đầu chưa dùng được bình độc.' };
        }
        if (targetId === userId) {
          return { ok: false, error: 'Phù Thủy không thể tự đầu độc chính mình.' };
        }
        if (targetId === match.nightActions.witchHealTargetId) {
          return { ok: false, error: 'Không thể vừa Cứu vừa Độc cùng một người trong đêm.' };
        }
        const target = match.players.find((p) => p.id === targetId && p.isAlive);
        if (!target) return { ok: false, error: 'Mục tiêu đầu độc không hợp lệ.' };
      }
      match.nightActions.witchPoisonTargetId = targetId;
      return { ok: true };
    }

    case 'cupid_link': {
      if (currentStep.key !== 'cupid' || match.round !== 1) {
        return { ok: false, error: 'Cupid chỉ ghép đôi vào Đêm 1.' };
      }
      if (!targetId || !secondTargetId || targetId === secondTargetId) {
        return { ok: false, error: 'Hãy chọn 2 người chơi khác nhau để ghép đôi.' };
      }
      const p1 = match.players.find((p) => p.id === targetId && p.isAlive);
      const p2 = match.players.find((p) => p.id === secondTargetId && p.isAlive);
      if (!p1 || !p2) {
        return { ok: false, error: 'Cả 2 Tình Nhân phải là người chơi còn sống.' };
      }
      match.nightActions.cupidLovers = [p1.id, p2.id];
      return { ok: true };
    }

    case 'doppelganger_pick': {
      if (currentStep.key !== 'doppelganger' || match.round !== 1) {
        return { ok: false, error: 'Nhân Bản chỉ chọn hình mẫu vào Đêm 1.' };
      }
      if (!targetId || targetId === userId) {
        return { ok: false, error: 'Hãy chọn 1 người chơi khác làm hình mẫu.' };
      }
      const target = match.players.find((p) => p.id === targetId && p.isAlive);
      if (!target) {
        return { ok: false, error: 'Hình mẫu không hợp lệ.' };
      }
      match.nightActions.doppelgangerTargetId = target.id;
      return { ok: true };
    }

    case 'confirm_done': {
      // Uniform anti-timing-leak policy (2B): lock actor's step without jumping phase early; tickOnlineMatchIfDue advances at phaseEndsAt.
      match.stepConfirmedBy[userId] = true;
      return { ok: true };
    }

    default:
      return { ok: false, error: 'Hành động đêm không được hỗ trợ.' };
  }
}

export function applyOnlineDayReady(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  userId: string,
  ready: boolean,
  now: number = Date.now()
): { ok: true; transitioned: boolean } | { ok: false; error: string } {
  if (match.phase !== 'day_discussion') {
    return {
      ok: false,
      error: 'Chỉ có thể xác nhận sẵn sàng bỏ phiếu trong pha Thảo Luận ban ngày.',
    };
  }
  const player = match.players.find((p) => p.id === userId);
  if (!player || !player.isAlive || player.isBot) {
    return {
      ok: false,
      error: 'Chỉ người chơi còn sống mới có thể xác nhận sẵn sàng bỏ phiếu.',
    };
  }
  // The talk has not started yet (a client without the gate button may still send this): nothing to record.
  if (match.gate) return { ok: true, transitioned: false };
  match.dayReadyByPlayer ??= {};
  if (ready) {
    match.dayReadyByPlayer[userId] = true;
  } else {
    delete match.dayReadyByPlayer[userId];
  }
  if (talkIsDone(match, ctx)) {
    transitionToDayVoting(match, ctx, now);
    return { ok: true, transitioned: true };
  }
  return { ok: true, transitioned: false };
}

export function applyOnlineDayVote(
  match: OnlineMatchState,
  ctx: MatchRoomBridge,
  voterId: string,
  targetId: string,
  now: number = Date.now()
): { ok: true; votes: Record<string, string> } | { ok: false; error: string } {
  if (match.phase !== 'day_voting') {
    return { ok: false, error: 'Hiện chưa đến pha Bỏ Phiếu ban ngày.' };
  }
  if (match.gate) {
    return { ok: false, error: 'Phiếu đã khóa.' };
  }
  const voter = match.players.find((p) => p.id === voterId);
  if (!voter || !voter.isAlive) {
    return { ok: false, error: 'Chỉ người chơi còn sống mới có thể bỏ phiếu.' };
  }
  if (targetId && targetId === voterId) {
    return { ok: false, error: 'Không thể tự bỏ phiếu cho chính mình.' };
  }
  if (targetId && targetId !== CAMPFIRE_ABSTAIN_ID) {
    const target = match.players.find((p) => p.id === targetId && p.isAlive);
    if (!target) {
      return { ok: false, error: 'Mục tiêu bỏ phiếu không hợp lệ.' };
    }
  }

  match.dayVotes = castSingleDayVote(match.dayVotes, voterId, targetId || null);
  syncVotesMap(match, ctx);

  // With bots at the table the vote does NOT close the moment the last human voted: bots still decide and people may still persuade
  // (see earlyVoteCloseAt, applied by the tick). An all-human table keeps the quick close.
  match.voteTalkAt = now;
  if (!match.players.some((p) => isAuto(match, p) && p.isAlive)) {
    const early = earlyVoteCloseAt(match, ctx);
    const baseEndsAt = match.dayVotingBaseEndsAt ?? match.phaseEndsAt;
    // Someone who just dropped keeps the clock as is; the tick closes the vote when their grace ends.
    if (early !== null && early <= now + 1500) match.phaseEndsAt = Math.min(baseEndsAt, now + 1500);
    else match.phaseEndsAt = Math.max(match.phaseEndsAt, baseEndsAt);
  }

  return { ok: true, votes: { ...ctx.votes } };
}

export function applyHostAdvancePhase(
  _match: OnlineMatchState,
  _ctx: MatchRoomBridge,
  _requesterId: string,
  _now: number,
  _expectedStepIndex?: number
): { ok: true; eloUpdates?: EloUpdateEntry[] } | { ok: false; error: string } {
  return {
    ok: false,
    error: 'Chế độ Online không cho phép Chủ phòng bỏ qua pha của người chơi khác.',
  };
}

function buildPersonalizedAnnouncement(
  match: OnlineMatchState,
  viewerId: string,
  viewer: Player | undefined,
  viewerLang: Language = 'vi'
): GMAnnouncementData | null {
  const lang: Language = viewerLang === 'en' ? 'en' : 'vi';
  const isViewerDead = Boolean(viewer && !viewer.isAlive);

  const baseDawn = match.dawnAnnouncementByLang?.[lang] ?? match.dawnAnnouncement;
  if ((match.phase === 'day_discussion' || (match.phase === 'game_over' && match.gameOverAfter === 'dawn')) && baseDawn) {
    let privateNotice: string | null = null;
    if (match.pendingDawnBeforePlayers && viewer) {
      const beforeMe = match.pendingDawnBeforePlayers.find((p) => p.id === viewerId);
      const diedTonight = Boolean(beforeMe?.isAlive && !viewer.isAlive);
      if (diedTonight) {
        const cin =
          match.deathCinematicByPlayerByLang?.[lang]?.[viewerId] ??
          match.deathCinematicByPlayer[viewerId];
        privateNotice = [
          cin?.reasonText || null,
          lang === 'vi'
            ? '👻 Bạn đã thành Hồn Ma — toàn bộ vai trò trong làng đã được mở khóa để bạn theo dõi (Chat chính bị khóa, chỉ nhắn ở chat Hồn Ma).'
            : '👻 You are now a Ghost — all village roles are unlocked for spectating (Main chat locked, use the Ghost chat only).',
        ]
          .filter(Boolean)
          .join('\n');
      } else if (viewer.isAlive) {
        privateNotice = buildPrivateHumanNightNotice({
          beforePlayers: match.pendingDawnBeforePlayers,
          afterPlayers: match.players,
          humanPlayerId: viewerId,
          round: match.round,
          lang,
        });
      }
    }
    return {
      ...baseDawn,
      victims: baseDawn.victims.map((v) => ({ ...v })),
      publicEvents: [...baseDawn.publicEvents],
      privateNotice,
      isHumanDead: isViewerDead,
    };
  }

  const baseDusk = match.duskAnnouncementByLang?.[lang] ?? match.duskAnnouncement;
  if (
    ((match.phase === 'night' && match.round > 1) || match.gate?.kind === 'night' || (match.phase === 'game_over' && match.gameOverAfter === 'dusk')) &&
    baseDusk
  ) {
    let privateNotice: string | null = null;
    if (match.pendingDuskBeforePlayers && viewer) {
      const beforeMe = match.pendingDuskBeforePlayers.find((p) => p.id === viewerId);
      if (beforeMe?.isAlive && !viewer.isAlive && viewerId !== match.pendingLynchedVictimId) {
        // only the Lover link drags a second person down by day
        privateNotice =
          lang === 'vi'
            ? '👻 Tình nhân của bạn bị treo cổ, bạn chết theo. Từ giờ bạn là Hồn Ma — hãy giữ im lặng ở kênh chung và quan sát cuộc chơi.'
            : '👻 Your Lover was executed and you died with them. You are now a Ghost — stay silent in public chat and spectate the match.';
      } else if (beforeMe?.isAlive && !viewer.isAlive) {
        privateNotice =
          lang === 'vi'
            ? '👻 Bạn đã bị loại tại pháp trường! Từ giờ bạn là Hồn Ma — hãy giữ im lặng ở kênh chung và quan sát cuộc chơi.'
            : '👻 You were executed at the gallows! You are now a Ghost — stay silent in public chat and spectate the match.';
      } else if (
        beforeMe?.roleId === 'doppelganger' &&
        viewer.roleId !== 'doppelganger' &&
        viewer.isAlive
      ) {
        const newRoleName = ROLES[viewer.roleId].name[lang] || ROLES[viewer.roleId].name.en;
        privateNotice =
          lang === 'vi'
            ? `🪞 Mật báo Quản Trò: Hình mẫu của bạn vừa qua đời — bạn chính thức kế thừa thân phận ${newRoleName}!`
            : `🪞 Secret GM note: Your role model just died — you have inherited the ${newRoleName} role!`;
      }
    }
    return {
      ...baseDusk,
      victims: baseDusk.victims.map((v) => ({ ...v })),
      publicEvents: [...baseDusk.publicEvents],
      voteBreakdown: baseDusk.voteBreakdown?.map((e) => ({
        ...e,
        voters: e.voters?.map((v) => ({ ...v })),
      })),
      privateNotice,
      isHumanDead: isViewerDead,
    };
  }

  return null;
}

function buildGhostNightSpectatorView(
  match: OnlineMatchState,
  rawStep: AutoGMNightStep | null
): GhostNightSpectatorView {
  const wakingActorIds = getLivingActorsForStep(match, rawStep).map((p) => p.id);

  const liveActions: NightActions = {
    ...match.nightActions,
    ...(match.nightActions.cupidLovers
      ? {
          cupidLovers: [
            match.nightActions.cupidLovers[0],
            match.nightActions.cupidLovers[1],
          ] as [string, string],
        }
      : {}),
  };

  const wolfPackPicks: GhostNightSpectatorView['wolfPackPicks'] = Object.fromEntries(
    Object.entries(match.wolfPackPicks).map(([wolfId, pick]) => [
      wolfId,
      {
        targetId: pick.primary ?? null,
        secondTargetId: pick.secondary ?? null,
      },
    ])
  );

  const playersForLethality = match.players;
  const dyingWolfVictimIds = getDyingWolfVictimsForWitch(
    playersForLethality,
    match.nightActions,
    match.wolfPupFrenzy
  );

  let seerInspectionTonight: GhostNightSpectatorView['seerInspectionTonight'] = null;
  if (match.nightActions.seerTargetId) {
    const roundInspectionEntry = Object.entries(match.seerInspectionsByPlayer).find(
      ([, insp]) => insp.round === match.round && insp.playerId === match.nightActions.seerTargetId
    );
    const seerId =
      roundInspectionEntry?.[0] ??
      match.players.find((p) => isPlayerAwakeForNightStep(p, 'seer', match.round))?.id ??
      playersForLethality.find((p) => p.isAlive && p.roleId === 'seer')?.id ??
      playersForLethality.find((p) => p.roleId === 'seer')?.id ??
      null;
    const target = playersForLethality.find((p) => p.id === match.nightActions.seerTargetId);
    if (seerId && target) {
      seerInspectionTonight = {
        seerId,
        targetId: target.id,
        roleId: roundInspectionEntry ? roundInspectionEntry[1].roleId : target.roleId,
        isWerewolf: roundInspectionEntry
          ? roundInspectionEntry[1].isWerewolf
          : isWolfRole(target.roleId),
      };
    }
  }

  const skillCutscenes = (match.nightSkillEvents || []).map((ev) => ({
    ...ev,
    actorIds: [...ev.actorIds],
  }));

  return {
    wakingActorIds,
    liveActions,
    wolfPackPicks,
    dyingWolfVictimIds,
    seerInspectionTonight,
    skillCutscenes,
  };
}

const WIN_REASON_EN: Record<string, string> = {
  villagers: 'All Werewolves have been eliminated. The Village wins!',
  werewolves: 'The Werewolves have taken over the village!',
  lovers: 'The cross-faction Lovers survived together and win!',
  tanner: 'The Tanner fooled the village into hanging them and wins alone!',
  draw: 'Nobody survived. The match is a draw!',
  quiet: 'Draw: three days and nights in a row without a death',
};

/** A draw with someone still standing is the quiet one. */
const endKey = (r: { winner: string; survivors: number }) => (r.winner === 'draw' && r.survivors > 0 ? 'quiet' : r.winner);

/**
 * Projects full authoritative server OnlineMatchState into a strictly zero-leak
 * OnlinePlayerMatchView tailored to `viewerId`.
 */
export function buildPlayerMatchView(
  match: OnlineMatchState,
  viewerId: string,
  serverNow: number = Date.now(),
  viewerLang: Language = 'vi',
  connectedUserIds?: ReadonlySet<string>
): OnlinePlayerMatchView {
  const lang: Language = viewerLang === 'en' ? 'en' : 'vi';
  const viewer = match.players.find((p) => p.id === viewerId);
  const canSeeAll = match.phase === 'game_over' || Boolean(viewer && !viewer.isAlive);
  const viewerIsWolf = isInPack(match, viewer);
  const viewerIsCupid = drewThePair(viewer);
  const viewerIsGuard = Boolean(viewer && viewer.isAlive && viewer.roleId === 'bodyguard');

  const sanitizedPlayers: Player[] = match.players.map((p) => {
    const isSelf = p.id === viewerId;
    const revealRole = canSeeAll || isSelf || (viewerIsWolf && isInPack(match, p));
    const revealLover =
      canSeeAll ||
      viewerIsCupid ||
      isSelf ||
      Boolean(viewer?.loverId && (p.id === viewer.loverId || p.loverId === viewerId));
    const revealTargetPlayer = canSeeAll || isSelf;
    const revealPrivateFlags = canSeeAll || isSelf;

    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      roleId: revealRole ? p.roleId : 'villager',
      isAlive: p.isAlive,
      lynched: p.lynched,
      isHost: p.isHost,
      isBot: p.isBot,
      isSpeaking: p.isSpeaking,
      isMuted: p.isMuted,
      hat: p.hat,
      cloakColor: p.cloakColor,
      isMayor: p.isMayor,
      hasUsedHeal: revealPrivateFlags ? p.hasUsedHeal : undefined,
      hasUsedPoison: revealPrivateFlags ? p.hasUsedPoison : undefined,
      hasUsedPower: revealPrivateFlags ? p.hasUsedPower : undefined,
      elderLives: revealPrivateFlags ? p.elderLives : undefined,
      hunterMarkId: revealPrivateFlags ? p.hunterMarkId : undefined,
      protectedLastNight:
        canSeeAll || viewerIsGuard ? p.protectedLastNight : undefined,
      loverId: revealLover ? p.loverId : undefined,
      targetPlayerId: revealTargetPlayer ? p.targetPlayerId : undefined,
      targetRoleId: canSeeAll ? p.targetRoleId : undefined,
    };
  });

  // Behind the start gate no role has been called yet.
  const rawStep =
    match.phase === 'night' && !match.gate ? (match.nightSchedule[match.nightStepIndex] ?? null) : null;
  const isMyNightTurn = Boolean(
    match.phase === 'night' &&
      rawStep &&
      isPlayerAwakeForNightStep(viewer, rawStep.key, match.round)
  );

  const currentNightStep: AutoGMNightStep | null = rawStep
    ? {
        ...rawStep,
        hasLivingActor: isMyNightTurn || canSeeAll,
        isHumanTurn: isMyNightTurn,
      }
    : null;

  const nightScheduleSummary = match.nightSchedule.map((s) => ({
    key: s.key,
    roleId: s.roleId,
    stepIndex: s.stepIndex,
    totalSteps: s.totalSteps,
    isMyTurn: Boolean(isPlayerAwakeForNightStep(viewer, s.key, match.round)),
  }));

  let myNightSelection: OnlineNightSelection = {};
  if (match.phase === 'night' && viewer && viewer.isAlive) {
    if (isWolfRole(viewer.roleId)) {
      const myPick = match.wolfPackPicks[viewerId];
      myNightSelection = {
        targetId: myPick?.primary ?? match.nightActions.wolfTargetId ?? null,
        secondTargetId: myPick?.secondary ?? match.nightActions.secondWolfTargetId ?? null,
      };
    } else if (viewer.roleId === 'bodyguard') {
      myNightSelection = { targetId: match.nightActions.guardTargetId ?? null };
    } else if (viewer.roleId === 'hunter') {
      myNightSelection = { targetId: match.nightActions.hunterTargetId ?? null };
    } else if (viewer.roleId === 'seer') {
      myNightSelection = { targetId: match.nightActions.seerTargetId ?? null };
    } else if (viewer.roleId === 'witch') {
      myNightSelection = {
        witchHealTargetId: match.nightActions.witchHealTargetId ?? null,
        witchPoisonTargetId: match.nightActions.witchPoisonTargetId ?? null,
      };
    } else if (viewer.roleId === 'cupid' && match.round === 1) {
      myNightSelection = {
        cupidLovers: match.nightActions.cupidLovers
          ? [match.nightActions.cupidLovers[0], match.nightActions.cupidLovers[1]]
          : null,
      };
    } else if (viewer.roleId === 'doppelganger' && match.round === 1) {
      myNightSelection = {
        doppelgangerTargetId: match.nightActions.doppelgangerTargetId ?? null,
      };
    }
  }

  const showWolfPicks = Boolean(
    match.phase === 'night' && rawStep?.key === 'werewolf' && viewer?.isAlive && viewerIsWolf
  );
  const wolfPackPicks = showWolfPicks
    ? Object.fromEntries(
        Object.entries(match.wolfPackPicks).map(([k, v]) => [k, { ...v }])
      )
    : null;

  const canSeeDyingVictims = Boolean(
    match.phase === 'night' &&
      rawStep?.key === 'witch' &&
      viewer?.isAlive &&
      viewer.roleId === 'witch' &&
      !viewer.hasUsedHeal &&
      !viewer.hasUsedPower
  );
  const dyingWolfVictimIds = canSeeDyingVictims
    ? getDyingWolfVictimsForWitch(match.players, match.nightActions, match.wolfPupFrenzy)
    : [];

  // Mask exact hidden villager/traitor role while Seer is alive — Seer only learns alignment!
  const asTold = (l: OnlineSeerInspection): OnlineSeerInspection => ({
    playerId: l.playerId,
    roleId: canSeeAll ? l.roleId : l.isWerewolf ? 'werewolf' : 'villager',
    isWerewolf: l.isWerewolf,
    round: l.round,
  });
  const rawSeer = match.seerInspectionsByPlayer[viewerId];
  const mySeerInspection = rawSeer ? asTold(rawSeer) : null;
  const mySeerLog = match.seerLogByPlayer?.[viewerId]?.map(asTold);

  const announcement = buildPersonalizedAnnouncement(match, viewerId, viewer, lang);
  const deathCinematic =
    match.phase === 'day_discussion' || (match.phase === 'game_over' && match.gameOverAfter === 'dawn')
      ? (match.deathCinematicByPlayerByLang?.[lang]?.[viewerId] ??
          match.deathCinematicByPlayer[viewerId] ??
          null)
      : null;

  // STRICT ZERO-LEAK GATE: only verified dead Ghosts see night omniscience
  const ghostNightState: GhostNightSpectatorView | null =
    viewer && !viewer.isAlive && match.phase === 'night'
      ? buildGhostNightSpectatorView(match, rawStep)
      : null;

  const readyMap = match.dayReadyByPlayer || {};
  // By night the count ignores who is connected: it must not move when a phone goes dark.
  const connectedLivingHumans = match.players.filter(
    (p) => p.isAlive && !p.isBot && (match.phase === 'night' || !connectedUserIds || connectedUserIds.has(p.id))
  );
  const dayReadyUserIds = match.players
    .filter((p) => p.isAlive && !p.isBot && Boolean(readyMap[p.id]))
    .map((p) => p.id);
  // Away seats are not asked for by day. By night the mark is ignored: a night actor coming back must move nothing.
  const asked = match.phase === 'night' ? connectedLivingHumans : connectedLivingHumans.filter((p) => !match.idle?.[p.id] || readyMap[p.id]);
  const dayReadyRequiredCount = (asked.length ? asked : connectedLivingHumans).length;
  const votedSet = new Set(
    match.dayVotes.filter((v) => Boolean(v.targetId)).map((v) => v.voterId)
  );
  const dayVotedHumanCount = connectedLivingHumans.filter((h) => votedSet.has(h.id)).length;

  let gate: OnlineGateView | undefined;
  if (match.gate) {
    const { kind, ready } = match.gate;
    const online = gateWaiters(match).filter((p) => ready[p.id] || (connectedUserIds ? connectedUserIds.has(p.id) : true));
    const asked = online.filter((p) => ready[p.id] || !match.idle?.[p.id]);
    const waiters = asked.length ? asked : online;
    gate = {
      kind,
      mine: gateWaiters(match).some((p) => p.id === viewerId) ? Boolean(ready[viewerId]) : null,
      ...(match.gate.hushUntil !== undefined ? {} : { ready: waiters.filter((p) => ready[p.id]).length, total: waiters.length }),
      // Seats are named only after the lynch board, and not even there when somebody may be reading a private line.
      ...(kind === 'night' && !match.roleDeck?.includes('doppelganger') ? { waitingIds: waiters.filter((p) => !ready[p.id]).map((p) => p.id) } : {}),
    };
  }

  return {
    ...(gate ? { gate } : {}),
    ...(match.idle?.[viewerId] && viewer?.isAlive ? { idle: true as const } : {}),
    ...(match.shownOut && Object.keys(match.shownOut).length ? { outs: { ...match.shownOut } } : {}),
    matchId: match.matchId,
    phase: match.phase,
    round: match.round,
    serverNow,
    phaseEndsAt: match.phaseEndsAt,
    phaseStartedAt: match.phaseStartedAt,
    mayorId: match.mayorId,
    elderSealActive: match.elderSealActive,
    wolfPupFrenzy: canSeeAll || viewerIsWolf ? match.wolfPupFrenzy : false,
    players: sanitizedPlayers,
    currentNightStep,
    nightScheduleSummary,
    nightStepIndex: match.nightStepIndex,
    isMyNightTurn,
    hasConfirmedNightStep: Boolean(match.stepConfirmedBy[viewerId]),
    myNightSelection,
    wolfPackPicks,
    dyingWolfVictimIds,
    mySeerInspection,
    ...(mySeerLog ? { mySeerLog } : {}),
    votes: match.dayVotes.map((v) => ({ ...v })),
    dayReadyUserIds,
    dayReadyRequiredCount,
    dayVotedHumanCount,
    announcement,
    ...(viewer && !viewer.isAlive && match.phase !== 'game_over' && match.deathNews?.[viewerId]
      ? { myDeathNews: match.deathNews[viewerId][lang === 'en' ? 'en' : 'vi'] }
      : {}),
    deathCinematic: deathCinematic ? { ...deathCinematic } : null,
    ghostNightState,
    roleDeck: [...(match.roleDeck ?? [])],
    gameResult: match.gameResult
      ? {
          ...match.gameResult,
          ...(lang === 'en' && match.gameResult.winner ? { reason: WIN_REASON_EN[endKey(match.gameResult)] } : {}),
          myEloDelta: isRated(match) && match.eloEntries?.some((e) => e.userId === viewerId)
            ? match.eloDeltasByPlayer?.[viewerId] ?? 0
            : null,
          myCounted: Boolean(match.eloEntries?.some((e) => e.userId === viewerId)),
          myWon: match.wonByPlayer?.[viewerId] ?? false,
          // Their side won but the win was withheld: the screens must say why.
          ...(viewer && match.wonByPlayer?.[viewerId] === false && didPlayerWin(viewer, match.gameResult.winner) ? { myCovered: true } : {}),
          endedAt: match.phaseStartedAt,
        }
      : null,
    // ANTI-LEAK: keyed on the phase alone. Ghosts see roles early, but not this.
    // It holds every secret of the match: not even sent as an empty key before the end.
    ...(match.phase === 'game_over' && match.story ? { story: match.story } : {}),
    ...(thoughtsForResult(match.botMinds, match.phase) ? { thoughts: match.botMinds!.thoughts } : {}),
    ...(viewer?.isAlive && isWolfRole(viewer.roleId) && !viewerIsWolf && match.phase !== 'game_over' ? { packLocked: true as const } : {}),
  };
}
