import React, { type SetStateAction, useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore, useLayoutEffect } from 'react';
import { createCountdown } from './components/ui/countdown';
import type { GraphicsQuality } from './components/TitleScreenOverlay';
import { tr } from './utils/tr';
import { reserveSeat } from './utils/reserveSeat';
import { heldGMTable } from './utils/gmTable';
import { ResumeMatchBanner } from './components/menu/ResumeMatchBanner';
import { holdInvite, IncomingInviteToast } from './components/menu/IncomingInviteToast';
import { HudFrame, ActionColumn, HudBottom } from './components/hud/HudFrame';
import { MicLiveButton } from './components/hud/MicLiveButton';
import { useNetDown } from './components/hud/useNetDown';
import { setTutorialTips, tutorialTipsOn } from './components/hud/HudBoard';
import { replaceUrl, useBack } from './hooks/useBack';
import { useJoinLink, type SeatedAsk } from './hooks/useJoinLink';
import { isOldMachineName, isVillageName, rollVillageName } from './game/villageNames';
import { openedFromLink } from './utils/joinLink';
import { lazyPanel } from './components/lazyPanel';
import { HUD } from './utils/i18nHud';
import { Subtitle } from './components/hud/Subtitle';
import { usePhaseFocus } from './components/hud/usePhaseFocus';
import { HudToasts } from './components/hud/HudToasts';
import { NightBlindfold } from './components/hud/NightBlindfold';
import { FpvCrosshair } from './components/hud/FpvCrosshair';
import { SkillCutscenePill } from './components/hud/SkillCutscenePill';
import { RoomNotices } from './components/hud/RoomNotices';
import { BottomSeatDock } from './components/BottomSeatDock';
import { ChatDrawerModal } from './components/ChatDrawerModal';
import { PauseModal } from './components/PauseModal';
import { GameOverModal } from './components/GameOverModal';
import { useFarewell } from './hooks/useFarewell';
import { useWakeLock } from './hooks/useWakeLock';
import { midTyping } from './utils/midTyping';
import { emptyStory, type MatchStory, recordDay, recordNight } from './game/matchStory';
import { emitSoloTyping, emptyMinds, mindOf, nightThought, thoughtsForResult, type BotMinds } from './game/botMind';
import { brainOn, isBrainTurn, nightLog, saidBallot, standInNote, standInSteps } from './game/botBrain';
import { GHOST_QUIET_MS, ghostNightLog, isGhostTurn } from './game/botGhost';
import { loadOldFriends, matchMemory, pickOldFriends, saveOldFriends } from './game/oldFriends';
import { useTypingFeed } from './utils/botTyping';
import { ballotWords, recordVote, shoutsVote } from './game/botRun';
import { createSoloTable } from './game/soloTable';
import { fillBallots } from './game/botDay.ts';
import { tableReload } from './game/botTable';
import { nightBot } from './game/bigTable';
import { doomedMate, dropLostCalls } from './game/botMind';
import { readFinishedSolo, writeFinishedSolo } from './components/story/finishedSolo';

// Only Game Masters open these screens (GMAssistantView, gm/*, the player card).
const GmShell = lazyPanel(() => import('./components/menu/GmShell').then((m) => m.GmShell));

// Landing/lobby/GM screens must not download Three.js (~640 kB) before a match scene is needed.
const WerewolfVillage3D = lazyPanel(() => import('./components/WerewolfVillage3D').then((m) => m.WerewolfVillage3D));

const GRAPHICS_QUALITY_KEY = 'werewolf_graphics_quality';
function readGraphicsQuality(): GraphicsQuality {
  try {
    const v = localStorage.getItem(GRAPHICS_QUALITY_KEY);
    return v === 'low' || v === 'high' ? v : 'auto';
  } catch {
    return 'auto';
  }
}
import {
  CAMERA_VIEWS,
  CameraViewPreset,
  getContextualInteractionPrompt,
  getNextCameraPreset,
  isDirectLookCameraPreset,
} from './game/fpvCamera';
import { RoleListModal } from './components/RoleListModal';
import { RoleCardModal } from './components/RoleCardModal';
import {
  SocialLoginModal,
  UserProfileData,
  AccountModalTab,
} from './components/SocialLoginModal';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { RoomLobbyModal, LobbyParticipant } from './components/RoomLobbyModal';
import { TitleScreenOverlay } from './components/TitleScreenOverlay';
import { GameTopHud } from './components/GameTopHud';
import { VirtualThumbstick } from './components/VirtualThumbstick';
import { NightActionConsole } from './components/NightActionConsole';
import { DayActionBar, GateButton } from './components/DayActionBar';
import { GMAnnouncementModal } from './components/GMAnnouncementModal';
import { FLIGHT, verdictHoldMs } from './components/village3d/deathTimeline';
const AgrouAvatarLockerModal = lazyPanel(() => import('./components/AgrouAvatarLockerModal').then((m) => m.AgrouAvatarLockerModal));
import { AgrouNotebookDrawer } from './components/AgrouNotebookDrawer';
import { NightDeathCinematicOverlay } from './components/NightDeathCinematicOverlay';
import { VICTORY_CONFETTI } from './components/RoleRevealRoster';
import { FriendsModal } from './components/FriendsModal';
import { realtimeClient } from './utils/realtimeClient';
import { EMPTY_SEAT, seatLobby, titleCast } from './components/village3d/characters/lobbySeat';
import type { RealtimeRoomState } from './server/realtimeRooms';
import { useOnlineVoice } from './utils/useOnlineVoice';
import type {
  RealtimeChatMessage,
  RealtimePlayerPose,
  RealtimeTimerConfig,
} from './server/realtimeRooms';
import type { OnlinePlayerMatchView } from './server/onlineMatchEngine';
import type { GMDeckMode } from './server/gmRooms';
import type { SocialOverviewResponse } from './server/socialStore';
import QuickFriendButton from './components/QuickFriendButton';
import {
  Player,
  RoleId,
  Language,
  DrawerTool,
  ChatMessage,
  VoteRecord,
  Phase,
  NightActions,
  GameMode,
  PropType,
  ThrownPropEvent,
  NightDeathCinematicState,
  NightSkillCutsceneEvent,
  GhostNightSpectatorView,
  StorylineId,
} from './types/game';
import { ROLES } from './game/roles';
import {
  generateBalancedRoster,
  assignPreferredRoleToDeck,
  witchCanPoison,
  sanitizeRolePool,
  ALL_ROLE_IDS,
  getDyingWolfVictimsForWitch,
  resolveNightActions,
  applyDayLynch,
  castSingleDayVote,
  buildVoteTallyEntries,
  checkWinCondition,
  didPlayerWin,
  drewThePair,
} from './game/rules';
import {
  foldVerdict,
  dawnGraceMs,
  AgrouAvatarConfig,
  AgrouEmoteEvent,
  AgrouEmoteId,
  AgrouMapBiome,
  AgrouNotebookState,
  isValidMapBiome,
  CAMPFIRE_ABSTAIN_ID,
  PlayerNotebookNote,
  appendNotebookTimelineEvent,
  lastDeathRound,
  announcementTimelineEvent,
  createInitialNotebook,
  electMayorForVillage,
  formatNotebookShareSummary,
  getBotCosmetics,
  isVoiceMicLockedAtNight,
  loadAgrouAvatarConfig,
  localizeAutoGuestName,
  keepsMic,
  micSessionKey,
  voicePlan,
  resolveClientVoiceChannel,
  resolveNextMayorIfNeeded,
  saveAgrouAvatarConfig,
  tallyVotesWithMayor,
  updateNotebookPlayerEntry,
} from './game/agrouMechanics';
import {
  buildAutoGMNightSchedule,
  isPlayerAwakeForNightStep,
  findHumanNightStepIndex,
  getHumanRoleWakeGuidance,
  computeAutoGMBotNightStepAction,
  computeSmartBotDayVotes,
  extractChatVoteSignals,
  getStepInitialTimerSeconds,
  prepareNightStartForHuman,
  fillPackBites,
  buildNightSkillCutsceneForStep,
  shouldAutoAdvanceOnTimerZero,
  resolveHunterTimeoutTarget,
  buildDawnGMAnnouncement,
  buildDuskGMAnnouncement,
  determineEndOfNightCinematic,
  withoutToldReason,
  GMAnnouncementData,
  CustomTimerConfig,
  DEFAULT_TIMER_CONFIG,
  enrichDuskAnnouncementVotes,
} from './game/autoGM';
import {
  AIMatchBrain,
  STORYLINE_CATALOG,
  createAIMatchBrain,
  recordBotSeerInspection,
  recordRoundPublicOutcome,
  generateScheduledDiscussionBeats,
  generateGallowsDefenseBeat,
  generateHumanChatResponses,
  suggestWolfPackTargets,
} from './game/smartAI';
import { botEyes } from './game/soloAi';
import { dealSoloDeck } from './game/soloDeal';
import { buildNightMemory, packFor, inferAct, plainName, planBotVoteSlots, CHOT_AI_WAIT_MS, FAST_FORWARD_MS, LOW_WAIT_MS, REVOTE_COOLDOWN_MS, toWolfTalk, TALK_MAX, followsPack, apartLine, bareAgreement, breaksWord, keepsApart, packBallot, packDayWish, packHeld, packSwitchLine, packVoteWish, takeBackLine, type PackLine, type BotAct, type BotAiDecision, type BotAiView } from './game/botAi';
import { matchNote } from './utils/serverText';
import { GHOST_REPLIERS, isTalk, canSeeGhostChat, canSeeWolfChat, replyMayUseAi, scriptedAfterMatchReply, scriptedGhostReply, scriptedPackDayReply, scriptedPackOpener, scriptedPackVoted, tabAtPhaseChange, scriptedWolfReply, canWriteTo, channelOfMessage, NO_DRAFTS, openChannel, readDraft, returnRefused, joinChat, writeDraft, carryDraft, type ChatChannel, type ChatDrafts, lastPackLine } from './game/chatChannels';
import { createReplyLane, REPLY_QUIET_MS, type ReplyLane } from './game/replyLane';
import { isPackRole, packBiteWish, soloSpeakers, tabSpeakers } from './game/chatChannels';
import { inVoice } from './game/botVoice';
import { aiPackBites, askSoloAi, askSoloNight, headsBites, buildSoloGhostView, buildSoloView, cursedWolfSince, noteCursedBites, nightDecisionToActions, refreshSoloAi, restoreCursedWolfSince, serializeCursedWolfSince, soloAiOn, soloFacts, soloLeft } from './game/soloAi';
import { UI_TEXT } from './utils/i18n';
import { MENU_TEXT } from './utils/i18nMenu';
import { sound } from './utils/sound';
import { addMatchHistory } from './utils/storage';
import { appliedResultKey, isResultApplied, countOnlineResult, holdTabToken, isOwnSignIn, otherOwner, tokenUserId, saveOutfitToAccount, syncOutfit, UNAUTHORIZED_EVENT, passwordChange } from './utils/account';
import { ACTIVE_ONLINE_ROOM_KEY, CLAIMED_KEY, dropClaimedTabGuest, keepsGuestCookie, newGuestId, rememberGuestName } from './utils/guestIdentity';
import { pausableTimeout } from './utils/pausableTimeout';
import confetti from 'canvas-confetti';

// Keyboard-shortcut hints ([E]/[T]) are meaningless on touch screens.

// shortcut: only the Netlify host shows its free-tier badge (~64px, bottom-right) on phones; other hosts dock flush to the bottom.
const RESERVE_NETLIFY_BADGE =
  typeof window !== 'undefined' && window.location.hostname.endsWith('netlify.app');

const ACTIVE_MATCH_SNAPSHOT_KEY = 'werewolf_active_match_v1';
const AUTH_TOKEN_STORAGE_KEY = 'werewolf_auth_token';
// An Online change older than this when it reaches the screen makes no sound.
const LATE_SOUND_MS = 4000;
// The password changed under this device and it has not signed in since: "<account id> <room it was put out of>".
const SESSION_CUT_KEY = 'werewolf_session_cut';
/** The server ended the session: the password changed, or (`!` in the stored line) too many wrong ones. */
const cut = (code?: string) => code === 'SESSION_REVOKED' || code === 'SESSION_CLOSED' || code === 'ACCOUNT_LOCKED';
/** First letter of the stored line, when the reason is not a changed password. */
const CUT_MARK: Record<string, string> = { SESSION_CLOSED: '!', ACCOUNT_LOCKED: '#' };
// With all cookies blocked every touch of localStorage throws: then memory is all this visit has.
const storedItem = (key: string, blocked: string | null = null) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return blocked;
  }
};
const forgetSessionCut = () => {
  try {
    localStorage.removeItem(SESSION_CUT_KEY);
  } catch {
    // nothing was kept
  }
};
const readSessionCut = () => (storedItem(SESSION_CUT_KEY) || '-').replace(/^[!#]/, '').split(' ');

interface SavedAIMatchSnapshot {
  savedAt: number;
  /** When today's talk began (older snapshots: the morning's own message tells). */
  dayStartedAt?: number;
  players: Player[];
  phase: Phase;
  round: number;
  nightStepIndex: number;
  timerSeconds: number;
  mayorId: string | null;
  wolfPupFrenzy: boolean;
  elderSealActive?: boolean;
  votes: VoteRecord[];
  hasVoted: boolean;
  voteLocked?: boolean;
  messages: ChatMessage[];
  notebook: AgrouNotebookState;
  suspectTags: Record<string, 'wolf_suspect' | 'trusted' | undefined>;
  doppelgangerTargetId: string | null;
  cupidLovers: [string, string] | null;
  tonightWolfVictimId: string | null;
  secondWolfTargetId?: string | null;
  guardTargetTonightId: string | null;
  hunterTargetTonightId?: string | null;
  witchHealTargetTonightId?: string | null;
  witchSaveUsedTonight?: boolean;
  witchPoisonTargetId: string | null;
  hasInspectedTonight?: boolean;
  /** My turn tonight is confirmed (its film may still be playing): a resume moves on, it does not ask again. */
  nightConfirmed?: boolean;
  seerInspectResult?: string | null;
  knownWolfIds?: string[];
  villageSize: number;
  preferredRole: RoleId | 'random';
  preferredStoryline?: StorylineId;
  aiBrain?: AIMatchBrain | null;
  cursedWolfSince?: Record<string, number>;
  /** The roles as dealt: a turned Cursed or a Doppelganger's heir must not show after a reload. */
  roleDeck?: RoleId[];
  seerTargetTonightId?: string | null;
  botWitchActed?: boolean;
  dawnKilledNames?: string[];
  dawnKilledIds?: string[];
  /** Last morning's board: the voting button re-reads it, and the next save keeps the names above. */
  lastDawn?: GMAnnouncementData;
  /** The card dealt at the start was never put away: a reload deals it face down again. */
  roleCardUnread?: boolean;
  /** The morning board (or the one behind the death film) not yet read: a reload puts it up again. */
  dawnBoard?: GMAnnouncementData;
  eventBanner: string;
  /** A guided match: its tips come back after a reload. */
  tutorial?: boolean;
  /** The vote is decided and its board is up: a reload shows the board again, never the vote. */
  pendingNight?: { nextPlayers: Player[]; nextRound: number; nextFrenzy: boolean };
  verdict?: GMAnnouncementData;
  /** The match is decided and its last board is up: a reload records it and opens the result. */
  finished?: { winner: string; reason: string; players: Player[]; round: number };
  story?: MatchStory | null;
  botMinds?: BotMinds;
  roomId?: string;
}

function loadSavedAIMatchSnapshot(): SavedAIMatchSnapshot | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_MATCH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedAIMatchSnapshot>;
    if (
      !parsed ||
      !Array.isArray(parsed.players) ||
      parsed.players.length < 4 ||
      !parsed.players.every((p) => p && typeof p.id === 'string' && p.roleId in ROLES) ||
      !parsed.phase ||
      parsed.phase === 'game_over' ||
      parsed.phase === 'lobby'
    ) {
      return null;
    }
    // Legacy snapshots saved mid Hunter-revenge now resume as day discussion (Night-Aim has no live shot phase)
    if (parsed.phase === 'hunter_revenge') {
      parsed.phase = 'day_discussion';
    }
    // Older builds did not store every list.
    parsed.votes = Array.isArray(parsed.votes) ? parsed.votes.filter(Boolean) : [];
    parsed.messages = Array.isArray(parsed.messages) ? parsed.messages.filter(Boolean) : [];
    return parsed as SavedAIMatchSnapshot;
  } catch {
    return null;
  }
}

// A GM host who reloads mid-game must land back in the SAME room (GMAssistantView restores its state by room code).
const ACTIVE_GM_HOST_KEY = 'werewolf_active_gm_host';
// `home` marks a table left through the Home button: a reload then stays on the title screen.
function readActiveGmHost(): { code: string; deckMode: GMDeckMode; size: number; home: boolean } | null {
  try {
    if (new URLSearchParams(window.location.search).get('gm')) return null;
    const raw = sessionStorage.getItem(ACTIVE_GM_HOST_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { code?: string; deckMode?: GMDeckMode; size?: number; home?: boolean };
    if (!v.code || !/^GM-\d{3,}$/.test(v.code)) return null;
    return { code: v.code, deckMode: v.deckMode === 'physical_cards' ? 'physical_cards' : 'virtual_deck', size: Number(v.size) || 8, home: v.home === true };
  } catch {
    return null;
  }
}

function readActiveOnlineRoomCode(): string | null {
  try {
    return sessionStorage.getItem(ACTIVE_ONLINE_ROOM_KEY);
  } catch {
    return null;
  }
}

function clearSavedAIMatchSnapshot(): void {
  try {
    sessionStorage.removeItem(ACTIVE_MATCH_SNAPSHOT_KEY);
  } catch {
    // ignore
  }
}

const BOT_NAMES = [
  'Đức Huy',
  'Thảo My',
  'Minh Hoàng',
  'Tuấn Kiệt',
  'Bảo Châu',
  'Quỳnh Anh',
  'Hữu Phước',
  'Kim Ngân',
  'Gia Bảo',
  'Phương Linh',
  'Hải Đăng',
  'Thanh Trúc',
  'Khánh Duy',
  'Ngọc Ánh',
  'Hoàng Nam',
  'Trúc Lam',
  'Nhật Minh',
  'Thiên Kim',
  'Anh Tuấn',
  'Bích Ngọc',
];

const BOT_AVATARS = [
  '🦊',
  '🦉',
  '🐻',
  '🐱',
  '🐰',
  '🐼',
  '🦁',
  '🐸',
  '🐯',
  '🐨',
  '🦄',
  '🐧',
  '🦝',
  '🦌',
  '🐿️',
  '🦔',
  '🦩',
  '🐙',
  '🐝',
  '🦋',
];


/** `leavingAccount`: signing out or an expired sign-in, where a guest id an account took must not be handed back. */
function getOrCreateTabGuestIdentity(leavingAccount = false): { id: string; defaultName: string } {
  try {
    if (leavingAccount) dropClaimedTabGuest();
    let uid = sessionStorage.getItem('werewolf_client_uid');
    if (!uid || uid === 'usr_me') {
      uid = newGuestId();
      sessionStorage.setItem('werewolf_client_uid', uid);
    }
    let guestName = sessionStorage.getItem('werewolf_guest_name');
    if (!guestName || isOldMachineName(guestName)) {
      guestName = rollVillageName();
      sessionStorage.setItem('werewolf_guest_name', guestName);
    }
    rememberGuestName(uid, guestName);
    return { id: uid, defaultName: guestName };
  } catch {
    return { id: newGuestId(), defaultName: rollVillageName() };
  }
}

/** Grace before a night step is reading time, not action time: never show more than the step length (cap 0 = no cap). */
function capOnlineCountdown(remaining: number, capSec: number): number {
  return capSec > 0 ? Math.min(remaining, capSec) : remaining;
}

/** Solo calls left at which the ghosts stop opening talk of their own. */
const GHOST_SPARE = 20;

export default function App() {
  // Game Shell State ('title' | 'playing' | 'paused' | 'gameover' | 'gm_host' | 'gm_player')
  const [finishedSolo] = useState(() => (readActiveGmHost() || readActiveOnlineRoomCode() ? null : readFinishedSolo()));
  const [shellState, setShellState] = useState<
    'title' | 'playing' | 'paused' | 'gameover' | 'gm_host' | 'gm_player'
  >(() => {
    if (finishedSolo) return 'gameover';
    const params = new URLSearchParams(window.location.search);
    if (params.get('gm') || params.get('gmroom') || params.get('room')) return 'gm_player';
    if (params.get('autostart') === '1') return 'playing';
    if (readActiveGmHost()?.home === false) return 'gm_host';
    return 'title';
  });
  const { farewell, held, startResult } = useFarewell(shellState === 'gameover');
  useWakeLock(shellState === 'playing' || shellState === 'paused' || shellState === 'gameover');

  const [gameMode, setGameMode] = useState<GameMode>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('gm') || params.get('gmroom') || params.get('room')) return 'gm';
    if (readActiveGmHost()?.home === false) return 'gm';
    return 'ai_practice';
  });
  const [gmDeckMode, setGmDeckMode] = useState<GMDeckMode>(() => readActiveGmHost()?.deckMode ?? 'virtual_deck');
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('werewolf_lang');
      if (saved === 'vi') return 'vi';
      if (saved === 'en') return 'en';
      if (saved) {
        try {
          localStorage.setItem('werewolf_lang', 'en');
        } catch {
          // ignore
        }
        return 'en';
      }
    } catch {
      // ignore
    }
    return 'vi';
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => sound.getMuted());
  const [isBgmMuted, setIsBgmMuted] = useState<boolean>(() => sound.getBgmMuted());
  const [isSfxMuted, setIsSfxMuted] = useState<boolean>(() => sound.getSfxMuted());
  const [onlineMatchView, setOnlineMatchView] = useState<OnlinePlayerMatchView | null>(null);
  // An open gate: `phase` still says the one before, so anything that would act it out reads this first.
  const gateKind = gameMode === 'online' ? onlineMatchView?.gate?.kind : undefined;
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [initialAccountTab, setInitialAccountTab] = useState<AccountModalTab | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  holdTabToken(authToken);
  const [activeToolPopover, setActiveToolPopover] = useState<'none' | 'props'>('none');
  const [virtualCardRoomId, setVirtualCardRoomId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('gm') || params.get('gmroom') || params.get('room') || readActiveGmHost()?.code || '').toUpperCase();
  });
  const [savedMatchSnapshot, setSavedMatchSnapshot] = useState<SavedAIMatchSnapshot | null>(() =>
    loadSavedAIMatchSnapshot()
  );
  const [activeDrawer, setActiveDrawer] = useState<DrawerTool>('none');
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  const [isTitleMenuMinimized, setIsTitleMenuMinimized] = useState<boolean>(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(readGraphicsQuality);
  const handleChangeGraphicsQuality = useCallback((q: GraphicsQuality) => {
    setGraphicsQuality(q);
    try {
      localStorage.setItem(GRAPHICS_QUALITY_KEY, q);
    } catch {
      // ignore storage failure
    }
  }, []);
  const [cameraPreset, setCameraPreset] = useState<CameraViewPreset>('campfire');
  const [cameraPicks, setCameraPicks] = useState(0); // the lit view picked again goes back to its frame
  const [cameraModeToast, setCameraModeToast] = useState<string | null>(null);
  const cameraToastTimerRef = useRef<number | null>(null);
  const [freeLook360, setFreeLook360] = useState<boolean>(false); // the mouse is locked for looking around
  const [flatVillage, setFlatVillage] = useState<boolean>(false); // no WebGL: the 2D village has no camera
  const [aimedPlayerId, setAimedPlayerId] = useState<string | null>(null);
  const [aimedOwnSeat, setAimedOwnSeat] = useState<boolean>(false);
  const [isUserRoaming, setIsUserRoaming] = useState<boolean>(false);
  const [returnToSeatTrigger, setReturnToSeatTrigger] = useState<number>(0);
  const [returnToSeatSeq, setReturnToSeatSeq] = useState<number>(0);
  const [jumpTriggerSeq, setJumpTriggerSeq] = useState<number>(0);
  const [fpvLookTurnRate, setFpvLookTurnRate] = useState<number>(0);
  const [ghostVerticalRate, setGhostVerticalRate] = useState<-1 | 0 | 1>(0);
  const isResolvingVoteRef = useRef<boolean>(false);

  // Room Creation / Join Lobby Modal State
  const [lobbyModalState, setLobbyModalState] = useState<{
    isOpen: boolean;
    mode: 'online' | 'gm';
  }>(() => ({ isOpen: Boolean(readActiveOnlineRoomCode()), mode: 'online' }));

  // Code of the Online lobby the user currently sits in (reported by RoomLobbyModal), advertised so friends can join.
  const [lobbyRoomCode, setLobbyRoomCode] = useState<string | null>(null);
  const [lobbySeats, setLobbySeats] = useState<string | undefined>(undefined);

  // Interactive Spotlight Onboarding Guide ("Guild hướng dẫn")
  const [showOnboardingTour, setShowOnboardingTour] = useState<boolean>(false);

  // Mobile / Open-World Virtual D-Pad Vector
  const [moveVector, setMoveVector] = useState<{ x: number; z: number }>({ x: 0, z: 0 });

  // Fun Day Discussion Props (Tomatoes, Rotten Eggs, Roses, Water) & Agrou 3D Emotes
  const [activePropTool, setActivePropTool] = useState<PropType | null>(null);
  const [thrownProps, setThrownProps] = useState<ThrownPropEvent[]>([]);
  // Online: the room's server-side map wins over this device's Title-screen pick (host and guests must see the same map).
  const [roomBiome, setRoomBiome] = useState<AgrouMapBiome | null>(null);
  const [roomRolePool, setRoomRolePool] = useState<RoleId[] | undefined>(undefined);
  const applyRoomConfig = useCallback((biome: AgrouMapBiome, pool: RoleId[] | undefined) => {
    setRoomBiome(biome);
    setRoomRolePool(pool);
  }, []);
  const [avatarConfig, setAvatarConfig] = useState<AgrouAvatarConfig>(() =>
    loadAgrouAvatarConfig()
  );
  const [showAvatarLocker, setShowAvatarLocker] = useState<boolean>(false);
  const [isNotebookOpen, setIsNotebookOpen] = useState<boolean>(false);
  const [notebook, setNotebook] = useState<AgrouNotebookState>(() => ({ ...createInitialNotebook(), ...(finishedSolo && { timeline: finishedSolo.timeline }) }));
  const [emoteEvents, setEmoteEvents] = useState<AgrouEmoteEvent[]>([]);

  // Non-Blocking Action Warning Toast
  const [actionWarningToast, setActionWarningToast] = useState<string | null>(null);
  const [isSeerInspectPending, setIsSeerInspectPending] = useState<boolean>(false);
  const [isRoleCardInitialOpen, setIsRoleCardInitialOpen] = useState<boolean>(false);

  const [lobbyResetKey, setLobbyResetKey] = useState<number>(0);

  // Authentic Real-Life Auto-GM Dawn/Dusk Announcements & Night Death Cinematic
  const [gmAnnouncement, setGmAnnouncement] = useState<GMAnnouncementData | null>(null);
  const [lastDawnAnnouncement, setLastDawnAnnouncement] = useState<GMAnnouncementData | null>(null);
  const [aimedCampfire, setAimedCampfire] = useState<boolean>(false);
  const [nightDeathCinematic, setNightDeathCinematic] =
    useState<NightDeathCinematicState | null>(null);
  const [pendingDawnAfterDeath, setPendingDawnAfterDeath] =
    useState<GMAnnouncementData | null>(null);
  const [pendingNightTransition, setPendingNightTransition] = useState<{
    nextPlayers: Player[];
    nextRound: number;
    nextFrenzy: boolean;
  } | null>(null);

  // User Profile (Database Account & Unique Per-Tab Guest Identity)
  const [currentUser, setCurrentUser] = useState<UserProfileData>(() => {
    const tabGuest = getOrCreateTabGuestIdentity();
    const fallback: UserProfileData = {
      id: tabGuest.id,
      name: tabGuest.defaultName,
      avatar: '🐺',
      elo: 1620,
      provider: 'guest',
      handle: '',
      region: 'VN',
      matchesPlayed: 0,
      wins: 0,
    };
    try {
      const saved = localStorage.getItem('werewolf_user');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const isSignedInAccount =
            parsed.provider &&
            parsed.provider !== 'guest' &&
            typeof parsed.handle === 'string' &&
            parsed.handle.trim().length > 0;
          const resolvedId = isSignedInAccount
            ? typeof parsed.id === 'string' &&
              parsed.id.trim().length > 0 &&
              !parsed.id.startsWith('usr_')
              ? parsed.id.trim()
              : `acc_${parsed.handle.trim().toLowerCase()}`
            : tabGuest.id;
          // A name the app made up: this tab's own stands in, so two tabs stay two people.
          const isAutoGuestName = typeof parsed.name === 'string' && (isOldMachineName(parsed.name) || isVillageName(parsed.name));
          const resolvedName =
            typeof parsed.name === 'string' &&
            parsed.name.trim() &&
            (isSignedInAccount || !isAutoGuestName)
              ? parsed.name
              : fallback.name;
          const owner = otherOwner(resolvedId, authToken);
          return {
            ...fallback,
            ...parsed,
            id: resolvedId,
            // `/me` fills in the rest; asking about the other account with this token would end a good sign-in.
            ...(owner ? { id: owner, provider: 'account' } : {}),
            name: resolvedName,
            avatar:
              typeof parsed.avatar === 'string' && parsed.avatar
                ? parsed.avatar
                : fallback.avatar,
            elo:
              typeof parsed.elo === 'number' && !Number.isNaN(parsed.elo)
                ? parsed.elo
                : fallback.elo,
          };
        }
      }
    } catch {
      // ignore corrupted localStorage
    }
    return fallback;
  });

  // Match & Room State
  const [roomId, setRoomId] = useState<string>(
    () => 'ONL-' + Math.floor(1000 + Math.random() * 9000)
  );
  const [villageSize, setVillageSize] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('werewolf_pref_village_size'));
      if (Number.isInteger(saved) && saved >= 4 && saved <= 20) return saved;
    } catch {
      // ignore
    }
    return 8;
  });
  const [preferredRole, setPreferredRole] = useState<RoleId | 'random'>(() => {
    try {
      const saved = localStorage.getItem('werewolf_pref_role');
      if (saved === 'random' || (saved && saved in ROLES)) {
        return saved as RoleId | 'random';
      }
    } catch {
      // ignore
    }
    return 'random';
  });
  const [rolePool, setRolePool] = useState<RoleId[] | undefined>(() => {
    try {
      return sanitizeRolePool(JSON.parse(localStorage.getItem('werewolf_pref_role_pool') || 'null'));
    } catch {
      return undefined;
    }
  });
  const [preferredStoryline, setPreferredStoryline] = useState<StorylineId>(() => {
    try {
      const saved = localStorage.getItem('werewolf_pref_storyline') as StorylineId | null;
      if (saved && saved in STORYLINE_CATALOG) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'random_dramatic';
  });
  const [skillCutsceneQueue, setSkillCutsceneQueue] = useState<NightSkillCutsceneEvent[]>([]);
  const activeNightScene = skillCutsceneQueue[0] ?? null;
  const [onlineGhostNightState, setOnlineGhostNightState] =
    useState<GhostNightSpectatorView | null>(null);
  const pendingNightAdvanceRef = useRef<'resolve_night' | 'advance_night_step' | null>(null);
  const processedOnlineCutscenesRef = useRef<Set<string>>(new Set());
  const playedLocalCutscenesRef = useRef<Set<string>>(new Set());
  const aiBrainRef = useRef<AIMatchBrain | null>(null);
  const botChatTimeoutsRef = useRef<number[]>([]);
  const gallowsDefenseScheduledRoundRef = useRef<number>(-1);
  const [timerConfig, setTimerConfig] = useState<CustomTimerConfig>(() => {
    try {
      const saved = localStorage.getItem('werewolf_timer_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return {
            nightActionSec: Math.max(5, Math.min(180, Number(parsed.nightActionSec) || 20)),
            botStepSec: Math.max(2, Math.min(20, Number(parsed.botStepSec) || 4)),
            dayDiscussSec: Math.max(10, Math.min(600, Number(parsed.dayDiscussSec) || 35)),
            dayVoteSec: Math.max(10, Math.min(300, Number(parsed.dayVoteSec) || 25)),
          };
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_TIMER_CONFIG;
  });
  const [phase, setPhase] = useState<Phase>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const p = params.get('phase');
      if (p === 'day_discussion' || p === 'day_voting' || p === 'night') return p;
    }
    return finishedSolo ? 'game_over' : 'night';
  });
  const [round, setRound] = useState<number>(1);
  // Seconds left live outside React state: only the widgets that show them redraw each tick, not all of App.
  const [countdown] = useState(() => createCountdown(20));
  const setTimerSeconds = countdown.set;
  const timeUp = useSyncExternalStore(countdown.subscribe, () => countdown.get() <= 0);
  const [wolfPupFrenzy, setWolfPupFrenzy] = useState<boolean>(false);
  const [elderSealActive, setElderSealActive] = useState<boolean>(false);
  const elderSealRef = useRef(false);
  elderSealRef.current = elderSealActive;
  const [matchInstanceId, setMatchInstanceId] = useState<number>(1);
  const lastAutoAdvancedKeyRef = useRef<string>('');
  const botVoteTimeoutRef = useRef<number | null>(null);
  const botPropTimeoutRef = useRef<number | null>(null);
  // A death film or an announcement is up (set during render): bots keep still behind it.
  const coveredRef = useRef(false);
  const phaseRef = useRef<Phase>(phase);
  const shellStateRef = useRef(shellState);
  shellStateRef.current = shellState;
  const matchInstanceIdRef = useRef<number>(matchInstanceId);
  const onlineClockOffsetRef = useRef<number>(0);
  const onlinePhaseEndsAtRef = useRef<number>(0);
  // Night step length: server phaseEndsAt includes reading grace, but players must never see more than the step itself.
  const onlineStepCapSecRef = useRef<number>(0);
  const activeOnlineRoomCodeRef = useRef<string | null>(null);
  /** The room of the match just left: its late packets must not pull us back. */
  const leftRoomCodeRef = useRef<string | null>(null);
  // Persisted per tab so an F5 mid-match can rejoin the same room/seat (server keeps playerSecret).
  const setActiveOnlineRoomCode = (code: string | null) => {
    activeOnlineRoomCodeRef.current = code;
    try {
      if (code) sessionStorage.setItem(ACTIVE_ONLINE_ROOM_KEY, code);
      else sessionStorage.removeItem(ACTIVE_ONLINE_ROOM_KEY);
    } catch {
      // storage unavailable (private mode): reload simply lands on title
    }
    if (!code) window.setTimeout(() => swapClaimedGuestRef.current(), 0); // after the room has heard us leave
  };
  const lastReceivedMatchStateRef = useRef<{
    code: string;
    view: OnlinePlayerMatchView;
    serverNow: number;
  } | null>(null);
  const lastOnlineMatchIdRef = useRef<number>(0);
  const lastRoleCardMatchIdRef = useRef<number>(0);
  const lastOnlinePhaseRef = useRef<Phase | null>(null);
  /** The gate of the latest server view (null: none is waiting). */
  const onlineGateRef = useRef<{ kind: 'start' | 'night' | 'talk'; mine: boolean | null; round: number } | null>(null);
  const lastOnlineStepKeyRef = useRef<string>('');
  const lastSeenAnnouncementKeyRef = useRef<string>('');
  /** The death board brought back for a player who was away: the phase moving on does not fold it. */
  const deathNewsIdRef = useRef('');
  const lastSeenCinematicKeyRef = useRef<string>('');
  /** Online: server time by which the dawn's film and poster should be over (0: no dawn on screen). */
  const dawnReadUntilRef = useRef(0);
  const lastSeenGameOverMatchIdRef = useRef<number>(0);
  /** Match whose last dawn/dusk film + announcement already played, so its result screen may open. */
  const gameOverFilmDoneRef = useRef<number>(0);
  const [deferredGameOver, setDeferredGameOver] = useState<{ view: OnlinePlayerMatchView; serverNow?: number } | null>(null);
  // night pick just clicked: ignore stale room:match_state selections until it lands (ms timestamp)
  const pendingNightPickUntilRef = useRef(0);
  const notedSeerLooksRef = useRef(new Set<string>()); // `matchId:round:targetId` already in the notebook
  const avatarConfigRef = useRef<AgrouAvatarConfig>(avatarConfig);
  const currentUserRef = useRef<UserProfileData>(currentUser);
  const langRef = useRef<Language>(lang);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    document.title =
      lang === 'vi'
        ? 'Ma Sói Huyền Thoại - Werewolf Online & Trợ Lý Quản Trò'
        : 'Werewolf Legends - Online & Game Master Assistant';
  }, [lang]);
  useEffect(() => {
    matchInstanceIdRef.current = matchInstanceId;
  }, [matchInstanceId]);
  useEffect(() => {
    avatarConfigRef.current = avatarConfig;
  }, [avatarConfig]);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // Players in the 3D Village Circle (Initialized with an active night role for the human player)
  const [initialBootState] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const autostartGhostsCount =
      params.get('autostart') === '1'
        ? Math.max(0, Math.min(6, Number(params.get('ghosts')) || 0))
        : 0;
    const initialCount = 8;
    const savedCosmetics = loadAgrouAvatarConfig();
    const roles = assignPreferredRoleToDeck(generateBalancedRoster(initialCount, undefined, Math.random, rolePool), 'random');
    const basePlayers: Player[] = [
      {
        id: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        roleId: roles[0],
        isAlive: autostartGhostsCount < 1,
        isHost: true,
        hat: savedCosmetics.hat,
        cloakColor: savedCosmetics.cloakColor,
        elderLives: roles[0] === 'elder' ? 2 : undefined,
      },
      ...BOT_NAMES.slice(0, initialCount - 1).map((name, i) => {
        const botLook = getBotCosmetics(i);
        return {
          id: `bot_${i + 1}`,
          name,
          avatar: BOT_AVATARS[i % BOT_AVATARS.length],
          roleId: roles[i + 1],
          isAlive: i + 1 >= autostartGhostsCount,
          isBot: true,
          hat: botLook.hat,
          cloakColor: botLook.cloakColor,
          elderLives: roles[i + 1] === 'elder' ? 2 : undefined,
        };
      }),
    ];
    const prepared = prepareNightStartForHuman(
      basePlayers,
      1,
      DEFAULT_TIMER_CONFIG,
      currentUser.id
    );
    let readyPlayers = basePlayers;
    if (prepared.preSimulatedActions.cupidLovers) {
      const [l1, l2] = prepared.preSimulatedActions.cupidLovers;
      readyPlayers = basePlayers.map((p) => {
        if (p.id === l1) return { ...p, loverId: l2 };
        if (p.id === l2) return { ...p, loverId: l1 };
        return p;
      });
    }
    const initialMayorId = electMayorForVillage(readyPlayers);
    readyPlayers = readyPlayers.map((p) => ({
      ...p,
      isMayor: Boolean(initialMayorId && p.id === initialMayorId),
    }));
    return { readyPlayers, prepared, initialMayorId };
  });

  const [players, setPlayers] = useState<Player[]>(() => finishedSolo?.players ?? initialBootState.readyPlayers);
  const [mayorId, setMayorId] = useState<string | null>(() => initialBootState.initialMayorId);
  const playersRef = useRef<Player[]>(players);
  // Solo's count for the quiet draw: the public deaths already in the notebook (saved and restored with it).
  const lastDeathRoundRef = useRef(0);
  lastDeathRoundRef.current = lastDeathRound(notebook.timeline);
  if (!aiBrainRef.current) {
    aiBrainRef.current = createAIMatchBrain(
      initialBootState.readyPlayers,
      preferredStoryline,
      currentUser.id
    );
  }
  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  // Active 3D Selection & Role Power State
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [secondWolfTargetId, setSecondWolfTargetId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.secondWolfTargetId || null
  );
  const [cupidLovers, setCupidLovers] = useState<[string, string] | null>(
    () => initialBootState.prepared.preSimulatedActions.cupidLovers || null
  );
  const [witchHealTargetTonightId, setWitchHealTargetTonightId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.witchHealTargetId || null
  );
  const botWitchActedTonightRef = useRef<boolean>(
    initialBootState.prepared.completedBotRoleIds.includes('witch')
  );
  const resumingNightRef = useRef<boolean>(false);
  const [nightConfirmedRound, setNightConfirmedRound] = useState(0); // Solo: the round whose turn I confirmed
  const lastNightStepRunRef = useRef<string>('');
  const [witchPoisonTargetId, setWitchPoisonTargetId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.witchPoisonTargetId || null
  );
  const [tonightWolfVictimId, setTonightWolfVictimId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.wolfTargetId || null
  );
  const [seerInspectResult, setSeerInspectResult] = useState<string | null>(null);
  const [showMyRoleModal, setShowMyRoleModal] = useState<boolean>(false);
  const [showRoleList, setShowRoleList] = useState<boolean>(false);
  /** The night turn (match, round, step) the player has hidden from whoever sits beside them. */
  const [shutEyesKey, setShutEyesKey] = useState<string | null>(null);
  // Solo/AI deck captured at match start (Online uses the server's roleDeck instead).
  const [soloRoleDeck, setSoloRoleDeck] = useState<RoleId[]>([]);
  // The role-card modal must not cover the game_over result screen (Solo and Online).
  useEffect(() => {
    if (phase === 'game_over') setShowMyRoleModal(false);
  }, [phase]);
  // However the card was put away (button, Back, Esc, C), it has been read: one place, not one line per key.
  useEffect(() => {
    if (!showMyRoleModal) setIsRoleCardInitialOpen(false);
  }, [showMyRoleModal]);

  // Automated Game Master ("Quản Trò Máy") Sequential Night & Rule State
  const [nightStepIndex, setNightStepIndex] = useState<number>(
    () => initialBootState.prepared.initialStepIndex
  );
  const [hasInspectedTonight, setHasInspectedTonight] = useState<boolean>(false);
  const [doppelgangerTargetId, setDoppelgangerTargetId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.doppelgangerTargetId || null
  );
  const [guardTargetTonightId, setGuardTargetTonightId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.guardTargetId || null
  );
  // undefined = Hunter has not decided yet (bots fill in); null = explicit "Không ghim"
  const [hunterTargetTonightId, setHunterTargetTonightId] = useState<string | null | undefined>(
    () => initialBootState.prepared.preSimulatedActions.hunterTargetId
  );
  const [seerTargetTonightId, setSeerTargetTonightId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.seerTargetId || null
  );
  const [knownWolfIds, setKnownWolfIds] = useState<string[]>([]);
  // The bot Seer's results belong to one seat: a Doppelganger who inherited the role starts from nothing.
  // ponytail: a reload also forgets the heir's own looks; key the list by seat if that ever matters.
  const seerIsHeir = players.some((p) => p.isAlive && p.roleId === 'seer' && p.targetPlayerId);
  useEffect(() => {
    if (seerIsHeir) setKnownWolfIds([]);
  }, [seerIsHeir]);

  // Player Deduction Notebook Tags ('wolf_suspect' | 'trusted') synced from Seer & Notebook
  const [suspectTags, setSuspectTags] = useState<
    Record<string, 'wolf_suspect' | 'trusted' | undefined>
  >({});

  // Voting & Voice State
  const [votes, setVotes] = useState<VoteRecord[]>([]);
  const votesRef = useRef<VoteRecord[]>(votes);
  useEffect(() => {
    votesRef.current = votes;
  }, [votes]);
  const [hasVoted, setHasVoted] = useState<boolean>(false);
  // Which Solo vote round the player has already locked in ("Chốt phiếu"): no more changes after it.
  const [voteLockKey, setVoteLockKey] = useState('');
  // Online only: while the connection is down the HUD says so and nothing that reaches the server can be pressed.
  const netDown = useNetDown(gameMode === 'online' && shellState !== 'title');
  const [isMicOn, setIsMicOn] = useState<boolean>(false);
  // Whether the server knows the second voice link; assumed until it says otherwise (nothing is sent on it unconfirmed).
  const [voiceLinked, setVoiceLinked] = useState<boolean>(true);
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);

  // Real-time Multiplayer 3D Poses, Friends & Presence, and Room Lifecycle Notices
  const remotePlayerPosesRef = useRef<Record<string, RealtimePlayerPose>>({});
  const [showFriendsModal, setShowFriendsModal] = useState<boolean>(false);
  const [friendsOverview, setFriendsOverview] = useState<SocialOverviewResponse | null>(null);
  const lastFriendsFetchedUserIdRef = useRef<string | null>(null);
  const [lobbyJoinCode, setLobbyJoinCode] = useState<string | null>(() => readActiveOnlineRoomCode());
  /** The seat a password change took this device off: Home offers it again, to that account only. */
  const [rejoin, setRejoin] = useState<{ id: string; code: string } | null>(null);
  /** The room this tab was in when it loaded, until `/api/accounts/me` says the session is good. */
  const bootRoomRef = useRef(readActiveOnlineRoomCode());
  // The room this tab sat in before a reload (match or waiting room), taken back once on load.
  const [restoreRoomCode, setRestoreRoomCode] = useState<string | null>(() => readActiveOnlineRoomCode());
  const [incomingRoomInvite, setIncomingRoomInvite] = useState<{
    fromUserId: string;
    fromName: string;
    fromAvatar: string;
    roomCode: string;
    sentAt: number;
  } | null>(null);
  // Solo: a game-ending night/lynch first plays its death film + announcement, then the result screen (same as Online).
  const [pendingSoloFinish, setPendingSoloFinish] = useState<{
    winner: string;
    reason: string;
    players: Player[];
    round: number;
  } | null>(null);
  // Set when a newer tab of the same user took this room over (server event room:superseded).
  const [roomSuperseded, setRoomSuperseded] = useState(false);
  useEffect(
    () =>
      realtimeClient.subscribe((evt) => {
        if (evt.type === 'room:state') return setRoomSuperseded(false); // this tab holds a chair again, however it got it
        if (evt.type !== 'room:superseded') return;
        setRoomSuperseded(true);
        setIsMicOn(false); // taking the seat back never reopens the mic by itself
      }),
    []
  );
  useEffect(() => {
    // With a room still held (folded) the notice is true; "leave room" drops the code without leaving Home.
    if (shellState === 'title' && !lobbyRoomCode) setRoomSuperseded(false);
  }, [shellState, lobbyRoomCode]);
  type RoomNotice = {
    tone: 'host' | 'closed';
    text: string;
    /** A notice that asks for something: it has a button and stays until answered or closed. */
    action?: { label: string; run: () => void };
    /** "Your sign-in expired": a "room closed" caused by that same expiry must not replace it. */
    expired?: boolean;
    /** A server limit: the Online lobby says it in its own panel, so it does not float over that. */
    limit?: boolean;
    /** News of the room the player sits in (who hosts it now): it leaves with them. */
    ofRoom?: boolean;
    /** An invite link met a held seat: the wording for a room that is only waiting. */
    ask?: SeatedAsk;
  };
  const [roomStatusNotice, setNotice] = useState<RoomNotice | null>(null);
  const setRoomStatusNotice = useCallback((next: React.SetStateAction<RoomNotice | null>) => {
    setNotice((prev) => {
      const n = typeof next === 'function' ? next(prev) : next;
      return prev?.expired && n?.tone === 'closed' && !n.expired ? prev : n;
    });
  }, []);

  // Mic trouble is told beside the mic button (and in the chat), not in the middle of the screen.
  const [micNote, setMicNote] = useState('');
  useEffect(() => {
    if (!micNote) return;
    const tid = window.setTimeout(() => setMicNote(''), 6500);
    return () => window.clearTimeout(tid);
  }, [micNote]);
  // A line said in the night does not outlive it: carried into the day, it would show who had night work.
  const notePhaseRef = useRef(phase);
  useEffect(() => {
    if (notePhaseRef.current === 'night') setMicNote('');
    notePhaseRef.current = phase;
  }, [phase]);

  const t = UI_TEXT[lang];

  // Chat & Anti-cheat Ghost Channel
  const [chatTab, setChatTab] = useState<'main' | 'ghost' | 'wolf'>('main');
  const [chatDrafts, setChatDrafts] = useState<ChatDrafts>(NO_DRAFTS);
  // Set during render below: the room event handler must see the match, seat and phase of now, not of its subscription.
  const refusedChatRef = useRef<(lost: ChatMessage) => void>(() => undefined);
  const landedChatRef = useRef<(m: ChatMessage) => void>(() => {});
  // Lines sent with "send again": a second refusal must not push their words into the box.
  const resentChatIdsRef = useRef(new Set<string>());
  const [chatNotice, setChatNotice] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'msg_0',
      senderId: 'sys',
      senderName: '🤖 Quản Trò Máy',
      text: UI_TEXT[lang].bottomControlHint,
      timestamp: Date.now(),
      isSystem: true,
    },
  ]);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // Bots' "typing" marks (chat list and puppets): Online from the server, Solo through showTyping.
  useTypingFeed(messages, phase, `${roomId}:${matchInstanceId}:${shellState === 'title'}`, shellState === 'paused');

  const enqueueSkillCutscenes = useCallback((events: NightSkillCutsceneEvent[]) => {
    if (!Array.isArray(events) || events.length === 0) return;
    setSkillCutsceneQueue((prev) => {
      const seen = new Set(prev.map((e) => e.id));
      const fresh = events.filter((e) => e && e.id && !seen.has(e.id));
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);

  const skipActiveSkillCutscene = useCallback(() => {
    setSkillCutsceneQueue((prev) => (prev.length > 0 ? prev.slice(1) : prev));
  }, []);

  const clearSkillCutscenes = useCallback(() => {
    pendingNightAdvanceRef.current = null;
    setSkillCutsceneQueue([]);
  }, []);

  // Solo pause and leave. Match timers go through `pausableTimeout` and LLM answers through `askBot`, so nothing moves under
  // the pause menu; leaving bumps the match stamp (resetMatchUiState), which every late callback already checks.
  const isPaused = () => shellStateRef.current === 'paused';
  const whenResumed = () => new Promise<void>((r) => pausableTimeout(r, 0, isPaused, () => {}));
  const askBot: typeof askSoloAi = async (view, replyN) => {
    const d = await askSoloAi(view, replyN);
    if (isPaused()) await whenResumed();
    return d;
  };
  const botLater = (fn: () => void, ms: number) => pausableTimeout(fn, ms, isPaused, (id) => botChatTimeoutsRef.current.push(id));
  // Answers to the player: one turn per channel. They survive phase changes (the answer is still owed), so every job
  // checks its own match instead of being cancelled with the table talk.
  const replyLater = (fn: () => void, ms: number) => pausableTimeout(fn, ms, isPaused, () => {});
  const replyLanesRef = useRef<Partial<Record<ChatChannel, ReplyLane>>>({});
  const replyLane = (c: ChatChannel) => (replyLanesRef.current[c] ??= createReplyLane(REPLY_QUIET_MS, replyLater));
  const replyCountRef = useRef(new Map<string, number>());
  /** How many answers this channel had this round before this one: the server holds the limit. */
  const replyNth = (channel: ChatChannel) => {
    const key = `${channel}:${matchInstanceIdRef.current}:${aiCtxRef.current.round}`;
    const n = replyCountRef.current.get(key) ?? 0;
    replyCountRef.current.set(key, n + 1);
    return n;
  };

  const clearScheduledBotChats = useCallback(() => {
    for (const id of botChatTimeoutsRef.current) {
      window.clearTimeout(id);
    }
    botChatTimeoutsRef.current = [];
  }, []);

  // LLM bots (Solo): latest values for async callbacks, plus per-step/round bookkeeping.
  const aiCtxRef = useRef({ lang, round, mayorId, deck: soloRoleDeck });
  aiCtxRef.current = { lang, round, mayorId, deck: soloRoleDeck };
  const nightAiTokenRef = useRef('');
  /** `match:round` once the human witch has been shown the wolves' victim: a late LLM answer must not move the bite elsewhere. */
  const wolfVictimLockRef = useRef('');
  // LLM bots: own secret night actions of the night that just ended, body-language throttle, vote re-think budget.
  const botNightMemRef = useRef<{ round: number; byBot: Record<string, string[]> }>({ round: 0, byBot: {} });
  const botActLogRef = useRef(new Map<string, { n: number; at: number }>());
  const botPropReplyRef = useRef(new Map<string, Set<string>>());
  const revoteCountRef = useRef(new Map<string, number>());
  const revoteLastRef = useRef(new Map<string, { at: number; from: string; to: string }>());
  const botActRef = useRef<(botId: string, act: BotAct) => void>(() => undefined);
  const aiVotesRef = useRef<{ key: string; byBot: Map<string, string> }>({ key: '', byBot: new Map() });
  // Human-like day votes: each bot has its own slot; `pending` = bots that have not voted yet (a fast-forward fills them with the scripted pick).
  const botVoteSlotsRef = useRef<{ key: string; pending: Set<string> }>({ key: '', pending: new Set() });
  const botVoteTimersRef = useRef<number[]>([]);
  // Set by scheduleBotDayVotes for the current vote: lets a "Chốt" (lock + end the vote) hurry the bots that have not voted yet.
  const botVoteCtrlRef = useRef<{ fastForward: () => Promise<void> } | null>(null);
  const voteFastForwardingRef = useRef(false);
  const voteExtendRef = useRef({ key: '', n: 0 });
  const dayStartedAtRef = useRef(0);
  const clockHeldRef = useRef(false);
  const dayKeyRef = useRef('');
  // Night LLM decisions, requested up front (all bot steps in parallel) so a skipped / fast-forwarded night still uses them.
  const nightAiRef = useRef<{ key: string; calls: Map<string, Promise<BotAiDecision | null>>; done: Map<string, BotAiDecision>; settled: Set<string>; /** Step -> the bot asked for it; the step a reloaded night was resumed at. */ who: Map<string, string>; from: number }>({ key: '', calls: new Map(), done: new Map(), settled: new Set(), who: new Map(), from: 0 });
  const nightAiWaitedRef = useRef(false);
  const nightAiWaitingRef = useRef(false);
  const [nightAiWaiting, setNightAiWaiting] = useState(false); // same as the ref, for the night buttons
  // This night turn is decided and nothing may move under it: confirmed (the Online server says so; Solo counts the
  // round), or a Solo table waiting on its bots' heads — the Witch has already been told whom the person bit.
  const nightDecided = gameMode === 'online' ? Boolean(onlineMatchView?.hasConfirmedNightStep) : nightConfirmedRound === round;
  const nightLocked = nightDecided || (gameMode !== 'online' && nightAiWaiting);
  const nightAiWaitIdRef = useRef(0); // bumped to drop a wait whose jump must not run any more
  const factCtx = () => ({ phase: phaseRef.current === 'night' || phaseRef.current === 'day_discussion' || phaseRef.current === 'day_voting' ? phaseRef.current : undefined, since: dayStartedAtRef.current, votes: votesRef.current, deck: aiCtxRef.current.deck });

  /** Body language of a bot line: 2 per bot per round, 15 s apart. */
  const soloAct = (botId: string, act: BotAct | null | undefined, text: string) => {
    const a = act ?? inferAct(text);
    if (!a) return;
    const k = `${matchInstanceIdRef.current}:${aiCtxRef.current.round}:${botId}`;
    const lg = botActLogRef.current.get(k) ?? { n: 0, at: 0 };
    if (lg.n >= 2 || Date.now() - lg.at < 15_000) return;
    botActLogRef.current.set(k, { n: lg.n + 1, at: Date.now() });
    botActRef.current(botId, a);
  };

  // Solo bots' turn-taking and second thoughts: the same table as Online (game/botTable.ts), fed from this tab.
  /** The same table, for callbacks declared before it. */
  const soloTableRef = useRef<ReturnType<typeof createSoloTable> | null>(null);
  const soloHeard = useRef<{ chat: ChatMessage[]; players: Player[]; signals: ReturnType<typeof extractChatVoteSignals> } | null>(null);
  /** The chat read once however often a morning asks whom a bot leans to. */
  /** Between two claimed Seers, whom a bot's head believes: its scripted ballot follows that, never the other way. */
  const sideOf = (botId: string) => botMindsRef.current.minds[botId]?.side?.by;
  const soloSignals = () => {
    const chat = messagesRef.current;
    const players = playersRef.current;
    if (soloHeard.current?.chat !== chat || soloHeard.current.players !== players) soloHeard.current = { chat, players, signals: extractChatVoteSignals(chat, players) };
    return soloHeard.current.signals;
  };
  const [soloTable] = useState(() =>
    createSoloTable({
      hold: (botId) => void botVoteSlotsRef.current.pending.delete(botId),
      matchId: () => matchInstanceIdRef.current,
      round: () => aiCtxRef.current.round,
      lang: () => aiCtxRef.current.lang,
      phase: () => phaseRef.current,
      players: () => playersRef.current,
      messages: () => messagesRef.current,
      votes: () => votesRef.current,
      brain: () => aiBrainRef.current,
      mayorId: () => aiCtxRef.current.mayorId,
      deck: () => aiCtxRef.current.deck,
      lean: (botId) =>
        computeSmartBotDayVotes(botEyes(playersRef.current, aiCtxRef.current.round), [], null, soloSignals(), aiBrainRef.current, {
          currentVotes: [],
          mayorId: aiCtxRef.current.mayorId,
          round: aiCtxRef.current.round,
          sideOf,
        }).find((v) => v.voterId === botId)?.targetId,
      mem: (botId) => (botNightMemRef.current.round === aiCtxRef.current.round ? botNightMemRef.current.byBot[botId] : undefined),
      dayStartedAt: () => dayStartedAtRef.current,
      endsAt: () => (countdown.get() > 0 ? Date.now() + countdown.get() * 1000 : 0),
      held: () => clockHeldRef.current,
      sealed: () => elderSealRef.current,
      closed: () => phaseRef.current === 'day_voting' && isResolvingVoteRef.current,
      minds: () => botMindsRef.current,
      post: (msg) => {
        messagesRef.current = [...messagesRef.current, msg];
        setMessages((prev) => [...prev, msg]);
      },
      vote: (botId, targetId) => {
        if (phaseRef.current !== 'day_voting' || isResolvingVoteRef.current) return false;
        aiVotesRef.current.byBot.set(botId, targetId);
        votesRef.current = [...votesRef.current.filter((v) => v.voterId !== botId), { voterId: botId, targetId }];
        setVotes((prev) => [...prev.filter((v) => v.voterId !== botId), { voterId: botId, targetId }]);
        return true;
      },
      ask: (view, replyN) => askBot(view, replyN),
      replyNth: () => replyNth('main'),
      act: soloAct,
      sleep: (ms) => new Promise<void>((r) => pausableTimeout(r, ms, isPaused, () => {})),
    })
  );
  soloTableRef.current = soloTable;
  useEffect(() => {
    if (gameMode === 'online' || shellState !== 'playing') return;
    if (phase !== 'day_discussion' && phase !== 'day_voting') return soloTable.tick(); // closes the day's table
    const t = window.setInterval(() => {
      // nothing is said over the verdict
      if (!(phaseRef.current === 'day_voting' && isResolvingVoteRef.current)) soloTable.tick();
    }, 400);
    return () => window.clearInterval(t);
  }, [gameMode, shellState, phase, soloTable]);

  useEffect(() => {
    try {
      localStorage.setItem('werewolf_pref_village_size', String(villageSize));
      localStorage.setItem('werewolf_pref_role', preferredRole);
      localStorage.setItem('werewolf_pref_storyline', preferredStoryline);
      if (rolePool) localStorage.setItem('werewolf_pref_role_pool', JSON.stringify(rolePool));
      else localStorage.removeItem('werewolf_pref_role_pool');
    } catch {
      // ignore
    }
  }, [villageSize, preferredRole, preferredStoryline, rolePool]);

  const me = players.find((p) => p.id === currentUser.id) || players[0];
  // As the chat sees me: a Cursed bitten last night has not met the pack, so it has no pack channel that day.
  const packLocked = gameMode === 'online' ? Boolean(onlineMatchView?.packLocked) : phase !== 'game_over' && (cursedWolfSince.get(me.id) ?? 0) >= round;
  const chatMe = packLocked ? { ...me, roleId: 'cursed' as RoleId } : me;

  // Somebody else's public vote lands as a quiet seal.
  const seenVotersRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (phase !== 'day_voting') {
      seenVotersRef.current = null;
      return;
    }
    const seen = seenVotersRef.current;
    if (seen && votes.some((v) => v.voterId !== me?.id && !seen.has(v.voterId))) sound.playSealStamp(0.12);
    seenVotersRef.current = new Set(votes.map((v) => v.voterId));
  }, [votes, phase, me?.id]);

  // Last 5 seconds of a day phase: server deadline online, local timer in Solo. Never at night.
  useEffect(() => {
    if (gateKind || (phase !== 'day_discussion' && phase !== 'day_voting') || (shellState !== 'playing' && shellState !== 'paused')) return;
    if (gameMode !== 'online') {
      // Follow the countdown store directly: App no longer redraws every second.
      const key = `solo:${matchInstanceId}:${round}:${phase}`;
      // Whole seconds: no booking ahead, or a paused clock or an early vote would leave a stray strike.
      const tick = () => sound.tickLastSeconds(key, countdown.get() * 1000, 0);
      tick();
      return countdown.subscribe(tick);
    }
    const endsAt = onlineMatchView?.phase === phase ? onlineMatchView.phaseEndsAt : 0;
    if (!endsAt) return;
    const key = `${onlineMatchView!.matchId}:${round}:${phase}:${endsAt}`;
    const id = window.setInterval(
      () => sound.tickLastSeconds(key, endsAt - (Date.now() + onlineClockOffsetRef.current)),
      100
    );
    return () => window.clearInterval(id);
  }, [phase, round, shellState, gameMode, matchInstanceId, countdown, onlineMatchView]);
  const myRole = (me && ROLES[me.roleId]) || ROLES.villager;

  const handleUpdateTimerConfig = useCallback((next: CustomTimerConfig) => {
    setTimerConfig(next);
    try {
      localStorage.setItem('werewolf_timer_config', JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  // Build sequential Night Call Schedule moderated by Quản Trò Máy (or consume server schedule in Online mode)
  const localNightSchedule = buildAutoGMNightSchedule(players, round, timerConfig, me?.id);
  const nightSchedule = localNightSchedule;
  const currentNightStep =
    gameMode === 'online' && onlineMatchView
      ? onlineMatchView.currentNightStep
      : phase === 'night'
      ? localNightSchedule[Math.min(nightStepIndex, Math.max(0, localNightSchedule.length - 1))] ||
        null
      : null;
  const myNightStepIdx =
    gameMode === 'online' && onlineMatchView
      ? onlineMatchView.nightScheduleSummary.findIndex((s) => s.isMyTurn)
      : findHumanNightStepIndex(localNightSchedule, me, round);
  const myWakeGuidance = getHumanRoleWakeGuidance(me, round, lang);

  // Status Banner & End-of-Run Snapshot
  const [eventBanner, setEventBanner] = useState<string>(() => {
    if (phase === 'day_discussion') {
      return `${UI_TEXT[lang].dayDiscussTitle(1)} · ${UI_TEXT[lang].funPropsLabel}`;
    }
    if (phase === 'day_voting') {
      return UI_TEXT[lang].dayVoteTitle(1);
    }
    return `${UI_TEXT[lang].nightPhaseTitle(1)} · ${myRole.name[lang]}: ${myRole.instructions[lang]}`;
  });
  const [pauseTimerDraft, setPauseTimerDraft] = useState<{
    nightActionSec: string;
    dayDiscussSec: string;
    dayVoteSec: string;
  }>(() => ({
    nightActionSec: String(timerConfig.nightActionSec),
    dayDiscussSec: String(timerConfig.dayDiscussSec),
    dayVoteSec: String(timerConfig.dayVoteSec),
  }));

  useEffect(() => {
    if (shellState === 'paused') {
      setPauseTimerDraft({
        nightActionSec: String(timerConfig.nightActionSec),
        dayDiscussSec: String(timerConfig.dayDiscussSec),
        dayVoteSec: String(timerConfig.dayVoteSec),
      });
    }
  }, [shellState, timerConfig.nightActionSec, timerConfig.dayDiscussSec, timerConfig.dayVoteSec]);

  const commitPauseTimerField = useCallback(
    (field: 'nightActionSec' | 'dayDiscussSec' | 'dayVoteSec', min: number, max: number) => {
      const parsed = parseInt(pauseTimerDraft[field].trim(), 10);
      const clamped = Number.isNaN(parsed)
        ? timerConfig[field]
        : Math.max(min, Math.min(max, parsed));
      if (clamped !== timerConfig[field]) {
        handleUpdateTimerConfig({ ...timerConfig, [field]: clamped });
      }
      setPauseTimerDraft((prev) => ({ ...prev, [field]: String(clamped) }));
    },
    [pauseTimerDraft, timerConfig, handleUpdateTimerConfig]
  );
  const [gameResult, setGameResult] = useState<{
    winner: string;
    reason: string;
    rounds: number;
    /** null = no ELO awarded for this match (the UI shows an info icon instead of a number). */
    eloDelta: number | null;
    eloNote?: 'online' | 'solo';
    won: boolean;
    survivors: number;
    covered?: boolean;
  } | null>(() => finishedSolo?.gameResult ?? null);
  /** Solo match told as a scroll; null when the match began on a build without it. */
  const storyRef = useRef<MatchStory | null>(finishedSolo ? finishedSolo.story : emptyStory());
  /** Solo: the bots' heads (botMind.ts). Secret until game_over, like the story. */
  const botMindsRef = useRef<BotMinds>(finishedSolo?.botMinds ?? emptyMinds());
  useState(() => finishedSolo && restoreCursedWolfSince(finishedSolo.cursed));
  // the table still talks over the result (not after a reload onto an old one)
  useEffect(() => {
    if (gameMode === 'ai_practice' && phase === 'game_over' && gameResult && gameResult !== finishedSolo?.gameResult) soloTableRef.current?.after(gameResult.winner, storyRef.current);
  }, [phase, gameResult]);
  useEffect(() => {
    if (shellState === 'title' || shellState === 'playing') writeFinishedSolo(null);
    else if (shellState === 'gameover' && gameMode === 'ai_practice' && gameResult) {
      writeFinishedSolo({ players, gameResult, story: storyRef.current, botMinds: botMindsRef.current, cursed: serializeCursedWolfSince(), timeline: notebook.timeline });
      saveOldFriends(matchMemory({ players, meId: me.id, winner: gameResult.winner, won: gameResult.won, story: storyRef.current, rounds: gameResult.rounds, day: new Date().toLocaleDateString('sv-SE'), at: Date.now() }));
    }
  }, [shellState, gameMode, gameResult, players, notebook.timeline]);

  // Change language handler (persists to localStorage & updates banner immediately)
  const handleChangeLanguage = useCallback(
    (nextLang: Language) => {
      setLang(nextLang);
      try {
        localStorage.setItem('werewolf_lang', nextLang);
      } catch {
        // ignore
      }
      if (shellState === 'title' && currentUser.provider === 'guest') {
        const nextGuestName = localizeAutoGuestName(currentUser.name, nextLang);
        if (nextGuestName !== currentUser.name) {
          setCurrentUser((prev) => ({ ...prev, name: nextGuestName }));
          try {
            sessionStorage.setItem('werewolf_guest_name', nextGuestName);
            const rawSaved = localStorage.getItem('werewolf_user');
            if (rawSaved) {
              const parsed = JSON.parse(rawSaved);
              if (
                parsed &&
                typeof parsed === 'object' &&
                (!parsed.provider || parsed.provider === 'guest')
              ) {
                parsed.name = localizeAutoGuestName(String(parsed.name || ''), nextLang);
                localStorage.setItem('werewolf_user', JSON.stringify(parsed));
              }
            }
          } catch {
            // ignore
          }
        }
      }
      if (gameMode === 'online' && roomId) {
        realtimeClient.setLanguage(roomId, nextLang);
      }
      const nextT = UI_TEXT[nextLang];
      const roleDef = ROLES[me.roleId];
      if (phase === 'night') {
        if (currentNightStep) {
          const awakeNow = isPlayerAwakeForNightStep(me, currentNightStep.key, round);
          setEventBanner(
            awakeNow
              ? `${currentNightStep.gmNarration[nextLang]} · ${currentNightStep.playerInstruction[nextLang]}`
              : currentNightStep.gmNarration[nextLang]
          );
        } else {
          setEventBanner(
            `${nextT.nightPhaseTitle(round)} · ${roleDef.name[nextLang]}: ${roleDef.instructions[nextLang]}`
          );
        }
      } else if (phase === 'day_voting') {
        setEventBanner(nextT.dayVoteTitle(round));
      } else if (phase === 'day_discussion') {
        setEventBanner(`${nextT.dayDiscussTitle(round)} · ${nextT.funPropsLabel}`);
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === 'msg_0' ? { ...m, text: nextT.bottomControlHint } : m))
      );
    },
    [
      me,
      currentNightStep,
      phase,
      round,
      gameMode,
      roomId,
      shellState,
      currentUser.provider,
      currentUser.name,
    ]
  );

  // Determine whether the human player is allowed to open their eyes and roam/act right now at night
  // Strictly governed by Quản Trò Máy's current role step (or server-authoritative view in Online mode)!
  const isMyTurnInNightStep =
    gameMode === 'online' && onlineMatchView
      ? onlineMatchView.isMyNightTurn
      : isPlayerAwakeForNightStep(me, currentNightStep?.key || null, round);
  const isPlayerAwakeAtNight =
    phase === 'night' && me.isAlive && isMyTurnInNightStep;

  // Mirror shellState to document.body.dataset.state & keep <html lang> synced
  useEffect(() => {
    document.body.dataset.state = shellState;
  }, [shellState]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Persist authToken in localStorage & validate on mount via GET /api/accounts/me
  useEffect(() => {
    try {
      // Removing is left to whoever ends the session: the stored one may be another tab's account.
      if (authToken) localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, authToken);
    } catch {
      // ignore storage errors
    }
  }, [authToken]);

  /** Bumped when the server says our profile changed (the owner renamed the account). */
  const [profileTick, setProfileTick] = useState(0);
  useEffect(() => {
    const token = authToken;
    if (!token) return;
    let cancelled = false;
    fetch('/api/accounts/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        // Signed out (or switched account) while this was in flight: the answer is about an old session.
        if (cancelled || storedItem(AUTH_TOKEN_STORAGE_KEY, token) !== token) return;
        if (res.status === 401 || res.status === 404) {
          expireSessionRef.current(token, (await res.json().catch(() => null))?.code);
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.ok || !data?.account) return;
        bootRoomRef.current = null;
        // Renewed session (the server slides it): the next run of this effect gets no token, so it ends there.
        if (typeof data.token === 'string') setAuthToken(data.token);
        const acc = data.account as {
          id: string;
          username: string;
          displayName: string;
          avatar: string;
          region?: string;
          elo?: number;
          matchesPlayed?: number;
          wins?: number;
          avatarConfig?: AgrouAvatarConfig;
        };
        const outfit = syncOutfit(avatarConfigRef.current, acc.avatarConfig);
        if (outfit.apply) handleUpdateAvatarConfig(outfit.apply);
        if (outfit.push) saveOutfitToAccount(avatarConfigRef.current);
        setCurrentUser((prev) => {
          const prevId = prev.id;
          const nextUser: UserProfileData = {
            ...prev,
            id: acc.id || prev.id,
            name: acc.displayName || prev.name,
            avatar: acc.avatar || prev.avatar,
            handle: acc.username || prev.handle,
            provider: prev.provider && prev.provider !== 'guest' ? prev.provider : 'account',
            region: acc.region || prev.region || 'VN',
            elo: typeof acc.elo === 'number' ? acc.elo : prev.elo,
            matchesPlayed:
              typeof acc.matchesPlayed === 'number'
                ? acc.matchesPlayed
                : prev.matchesPlayed ?? 0,
            wins: typeof acc.wins === 'number' ? acc.wins : prev.wins ?? 0,
          };
          try {
            localStorage.setItem('werewolf_user', JSON.stringify(nextUser));
          } catch {
            // ignore
          }
          setPlayers((prevPlayers) =>
            prevPlayers.map((p) =>
              p.id === prevId
                ? { ...p, id: nextUser.id, name: nextUser.name, avatar: nextUser.avatar }
                : p
            )
          );
          return nextUser;
        });
      })
      .catch(() => {
        // offline or server unavailable — keep cached local profile
      });
    return () => {
      cancelled = true;
    };
    // On every sign-in too, not only on load: the account's outfit comes with it.
  }, [authToken, profileTick]);

  // A held seat carries the name it was taken under; reconnects and the next match must use the new one.
  useEffect(() => realtimeClient.updateName(currentUser.id, currentUser.name), [currentUser.id, currentUser.name]);

  // Ensure living players can never view the dead-only Ghost chat tab
  useEffect(() => {
    if (me.isAlive && chatTab === 'ghost') {
      setChatTab('main');
    }
    // The wolf pack channel exists only for living wolves.
    if (chatTab === 'wolf' && !canSeeWolfChat(chatMe)) {
      setChatTab('main');
    }
  }, [me, chatTab, packLocked]);

  // Living wolves land in the pack channel when night falls; dawn turns the box back to the village (see tabAtPhaseChange).
  const tabPhaseRef = useRef(phase);
  useEffect(() => {
    if (shellState !== 'playing') return;
    const from = tabPhaseRef.current;
    tabPhaseRef.current = phase;
    // Read before anything re-renders: words half typed for the pack, or a cursor in its box, keep the box where it is.
    const typing = Boolean(readDraft(chatDrafts, chatMatch, 'wolf').trim()) || document.activeElement?.getAttribute('data-channel') === 'wolf';
    setChatTab((t) => tabAtPhaseChange(t, from, phase, canSeeWolfChat(chatMe), typing));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, shellState, me.isAlive, me.roleId]);

  // Cancel pending delayed bot vote / prop / chat timers & cutscenes whenever phase, match, or shell changes
  useEffect(() => {
    if (phase !== 'day_voting' && botVoteTimeoutRef.current !== null) {
      window.clearTimeout(botVoteTimeoutRef.current);
      botVoteTimeoutRef.current = null;
    }
    if (phase !== 'day_voting') {
      voteFastForwardingRef.current = false;
      botVoteCtrlRef.current = null;
    }
    if (phase !== 'day_voting' && botVoteTimersRef.current.length > 0) {
      for (const t of botVoteTimersRef.current) window.clearTimeout(t);
      botVoteTimersRef.current = [];
      botVoteSlotsRef.current.pending.clear();
    }
    if (phase === 'day_discussion' && dayKeyRef.current !== `${matchInstanceId}:${round}`) {
      dayKeyRef.current = `${matchInstanceId}:${round}`;
      dayStartedAtRef.current = Date.now();
    }
    if (phase !== 'day_discussion' && botPropTimeoutRef.current !== null) {
      window.clearTimeout(botPropTimeoutRef.current);
      botPropTimeoutRef.current = null;
    }
    // Opening the pause menu must not cancel the day's bot lines: nothing would schedule them again.
    if ((shellState !== 'playing' && shellState !== 'paused') || (phase !== 'day_discussion' && phase !== 'day_voting')) {
      clearScheduledBotChats();
    }
    if ((shellState !== 'playing' && shellState !== 'paused') || phase !== 'night') {
      clearSkillCutscenes();
      setOnlineGhostNightState(null);
    }
  }, [phase, matchInstanceId, shellState, clearScheduledBotChats, clearSkillCutscenes]);

  // Auto-pop active 3D night skill cutscene after its durationMs (default 2200ms)
  useEffect(() => {
    if (!activeNightScene) return;
    const activeId = activeNightScene.id;
    const duration = Math.max(400, activeNightScene.durationMs ?? 2200);
    const tid = window.setTimeout(() => {
      setSkillCutsceneQueue((prev) => (prev[0]?.id === activeId ? prev.slice(1) : prev));
    }, duration);
    return () => window.clearTimeout(tid);
  }, [activeNightScene]);

  useEffect(() => {
    return () => {
      if (botVoteTimeoutRef.current !== null) {
        window.clearTimeout(botVoteTimeoutRef.current);
        botVoteTimeoutRef.current = null;
      }
      if (botPropTimeoutRef.current !== null) {
        window.clearTimeout(botPropTimeoutRef.current);
        botPropTimeoutRef.current = null;
      }
      clearScheduledBotChats();
    };
  }, [clearScheduledBotChats]);

  // The recorded narrator: every device at a table fetches the lines of every seat, the same files for all.
  const tableNames = players.map((p) => p.name).join('\n');
  useEffect(() => {
    if (lang === 'vi' && (shellState === 'playing' || shellState === 'paused')) sound.setTable(tableNames.split('\n'));
  }, [shellState, lang, tableNames]);

  // Sync Ambient BGM with current phase (strictly ONLY during 3D 'playing' mode)
  useEffect(() => {
    // GM views set their own night flag.
    sound.setOnlineRoom(gameMode === 'online');
    if (shellState !== 'gm_host' && shellState !== 'gm_player') {
      sound.setNight(phase === 'night' && (shellState === 'playing' || shellState === 'paused'), {
        solo: gameMode === 'ai_practice',
      });
    }
    if (shellState === 'playing') {
      sound.setBGMMode(phase === 'night' ? 'night' : phase === 'day_voting' && !gateKind ? 'voting' : 'day');
    } else {
      sound.stopBGM();
    }
  }, [shellState, phase, gameMode, gateKind]);

  // Sync spatial biome audio soundscape whenever mapBiome changes (Title, Locker, live matches)
  const activeBiome: AgrouMapBiome =
    gameMode === 'online' && shellState !== 'title' && roomBiome ? roomBiome : avatarConfig.mapBiome;
  // Public role composition shown in the "roles in this game" list: server deck online, dealt deck solo, enabled pool as fallback. Never per-player, never reduced by deaths.
  const matchRoleDeck: RoleId[] =
    (gameMode === 'online' ? onlineMatchView?.roleDeck : soloRoleDeck)?.length
      ? ((gameMode === 'online' ? onlineMatchView?.roleDeck : soloRoleDeck) as RoleId[])
      : gameMode === 'online'
      ? roomRolePool ?? ALL_ROLE_IDS
      : [];
  useEffect(() => {
    sound.setBiome(activeBiome);
  }, [activeBiome]);

  // Check URL query parameters on mount (?gm=GM-XXXX, ?gmroom=GM-XXXX, or ?room=GM-XXXX opens standalone GM Player Card view)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('gm') || params.get('gmroom') || params.get('room');
    if (roomParam) {
      setGameMode('gm');
      setVirtualCardRoomId(roomParam.trim().toUpperCase());
      setShellState('gm_player');
      setActiveDrawer('none');
    }
  }, []);

  // Role callout sound and voice when Quản Trò Máy calls a role
  const triggerNightRoleCallout = useCallback(
    (roleId: RoleId) => {
      const callRole = ROLES[roleId].wakeOrder > 0 ? roleId : 'werewolf';
      sound.playRoleCallout(callRole, lang);
    },
    [lang]
  );

  // Auto-dismiss actionWarningToast after 3.5s
  useEffect(() => {
    if (!actionWarningToast) return;
    const timer = window.setTimeout(() => {
      setActionWarningToast(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [actionWarningToast]);

  const showActionWarning = useCallback((msg: string) => {
    setEventBanner(msg);
    setActionWarningToast(msg);
  }, []);

  // Clear stale night callouts when entering daytime phases (BUG-33)
  useEffect(() => {
    if (phase !== 'night') {
      setIsSeerInspectPending(false);
    }
  }, [phase]);

  // Close tool popovers when collapsing dock or when player becomes a dead ghost (BUG-01, BUG-13)
  useEffect(() => {
    if (isDockCollapsed) {
      setActiveToolPopover('none');
    }
  }, [isDockCollapsed]);

  useEffect(() => {
    if (!me.isAlive) {
      setActivePropTool(null);
      setActiveToolPopover((p) => (p === 'props' ? 'none' : p));
    }
  }, [me.isAlive]);

  // Extract publicly accused suspect IDs from daytime chat for fair Bot Witch targeting
  const getPublicSuspectedIds = useCallback((targetPlayers: Player[]) => {
    const signals = extractChatVoteSignals(messagesRef.current, targetPlayers);
    const unique = new Set<string>();
    for (const list of Object.values(signals.suspectsByVoter)) {
      for (const id of list) unique.add(id);
    }
    return Array.from(unique);
  }, []);

  // Unified helper to start any Night (Round 1 or Round 2+) directly at the human player's turn
  const beginNewNight = useCallback(
    (
      targetPlayers: Player[],
      targetRound: number,
      targetFrenzy: boolean,
      knownWolves: string[] = knownWolfIds
    ) => {
      if (botVoteTimeoutRef.current !== null) {
        window.clearTimeout(botVoteTimeoutRef.current);
        botVoteTimeoutRef.current = null;
      }
      if (botPropTimeoutRef.current !== null) {
        window.clearTimeout(botPropTimeoutRef.current);
        botPropTimeoutRef.current = null;
      }
      clearScheduledBotChats();
      clearSkillCutscenes();
      playedLocalCutscenesRef.current.clear();
      processedOnlineCutscenesRef.current.clear();
      setOnlineGhostNightState(null);

      const human = targetPlayers.find((p) => p.id === currentUser.id) || targetPlayers[0];
      const prepared = prepareNightStartForHuman(
        targetPlayers,
        targetRound,
        timerConfig,
        human?.id,
        {
          wolfPupFrenzy: targetFrenzy,
          knownWolfIdsByBotSeer: knownWolves,
          suspectedIds: getPublicSuspectedIds(targetPlayers),
          brain: aiBrainRef.current,
        }
      );

      let nextPlayers = targetPlayers;
      if (prepared.preSimulatedActions.cupidLovers) {
        const [l1, l2] = prepared.preSimulatedActions.cupidLovers;
        nextPlayers = targetPlayers.map((p) => {
          if (p.id === l1) return { ...p, loverId: l2 };
          if (p.id === l2) return { ...p, loverId: l1 };
          return p;
        });
      }

      lastAutoAdvancedKeyRef.current = '';
      isResolvingVoteRef.current = false;
      botWitchActedTonightRef.current = prepared.completedBotRoleIds.includes('witch');
      setMatchInstanceId((m) => m + 1);
      setPlayers(nextPlayers);
      setRound(targetRound);
      setPhase('night');
      setVotes([]);
      setHasVoted(false);
      setGmAnnouncement(null);
      setPendingNightTransition(null);
      setNightStepIndex(prepared.initialStepIndex);
      setTimerSeconds(prepared.initialTimerSec);
      setHasInspectedTonight(false);
      setIsSeerInspectPending(false);
      setActivePropTool(null);
      setActiveToolPopover('none');
      setSelectedTargetId(null);
      setSeerInspectResult(null);
      setIsUserRoaming(false);
      setAimedOwnSeat(false);
      setNightConfirmedRound(0);

      setDoppelgangerTargetId(prepared.preSimulatedActions.doppelgangerTargetId || null);
      if (targetRound === 1) {
        setCupidLovers(prepared.preSimulatedActions.cupidLovers || null);
      }
      setTonightWolfVictimId(prepared.preSimulatedActions.wolfTargetId || null);
      setSecondWolfTargetId(prepared.preSimulatedActions.secondWolfTargetId || null);
      setWitchHealTargetTonightId(prepared.preSimulatedActions.witchHealTargetId || null);
      setWitchPoisonTargetId(prepared.preSimulatedActions.witchPoisonTargetId || null);
      setSeerTargetTonightId(prepared.preSimulatedActions.seerTargetId || null);
      setGuardTargetTonightId(prepared.preSimulatedActions.guardTargetId || null);
      setHunterTargetTonightId(prepared.preSimulatedActions.hunterTargetId);

      return prepared;
    },
    [
      currentUser.id,
      timerConfig,
      knownWolfIds,
      getPublicSuspectedIds,
      clearScheduledBotChats,
      clearSkillCutscenes,
    ]
  );

  // Warm the Solo-AI flag while the player is still on the title screen, so night 1 already knows it.
  useEffect(() => {
    void refreshSoloAi();
  }, []);

  // Ask the server once per phase whether Solo bots may use the LLM (cached 60s; off on any error).
  useEffect(() => {
    if (shellState === 'playing' && gameMode !== 'online') void refreshSoloAi();
  }, [shellState, gameMode, phase]);

  // ---- Solo night LLM decisions: asked up front, used even when the player skips / fast-forwards the night ----
  /** Skipped or fast-forwarded: the player wants it over, what has not answered by then is the machine's to pick. */
  const NIGHT_AI_SKIP_WAIT_MS = FAST_FORWARD_MS;
  /** Decided by the player's own turn, or run out by itself: the heads are waited for. */
  const NIGHT_AI_WAIT_MS = LOW_WAIT_MS + 2000;
  /** A bot's reason for its night move, as it answers: only while that night is still the one being played. */
  /** A view with what its bot's head plays from (botBrain.ts): its notebook, its night notes and what was claimed. */
  const withHead = (view: BotAiView): BotAiView => {
    const head = botMindsRef.current.minds[view.self.id];
    return { ...view, book: head?.book, nights: head?.nights, pinned: botMindsRef.current.table?.claims, sealed: botMindsRef.current.table?.sealedDay, acts: botMindsRef.current.table?.acts };
  };
  /** Whether this night of this match still waits for answers. */
  const nightStill = (ref: typeof nightAiRef.current) => () => nightAiRef.current === ref && phaseRef.current === 'night';
  const requestNightAi = (stepKey: string, view: BotAiView): Promise<BotAiDecision | null> => {
    const key = `${matchInstanceIdRef.current}:${round}`;
    if (nightAiRef.current.key !== key) nightAiRef.current = { key, calls: new Map(), done: new Map(), settled: new Set(), who: new Map(), from: 0 };
    const ref = nightAiRef.current;
    ref.who.set(stepKey, view.self.id);
    const pr = askSoloNight(withHead(view), stepKey, nightStill(ref)).then((d) => {
      ref.settled.add(stepKey);
      if (d) ref.done.set(stepKey, d);
      return d;
    });
    ref.calls.set(stepKey, pr);
    return pr;
  };
  /**
   * At night start: one call per bot step, in parallel (the witch waits for the wolves' victim). No extra calls vs. asking step by step.
   * `from`: a night resumed after a reload asks only for the step on screen and those to come; the earlier ones are played.
   */
  const prefetchNightAi = (from = 0) => {
    const key = `${matchInstanceIdRef.current}:${round}`;
    if (nightAiRef.current.key === key) return;
    nightAiRef.current = { key, calls: new Map(), done: new Map(), settled: new Set(), who: new Map(), from };
    nightAiWaitedRef.current = false;
    nightAiWaitingRef.current = false;
    setNightAiWaiting(false);
    const base = { ...factCtx(), lang, round, players, messages: messagesRef.current, brain: aiBrainRef.current, mayorId, wolfPupFrenzy };
    const ahead = nightSchedule.slice(from);
    for (const st of ahead) {
      if (st.key === 'witch' || isPlayerAwakeForNightStep(me, st.key, round)) continue; // the human plays that step
      const bot = nightBot(players, st.key, round);
      if (bot) void requestNightAi(st.key, buildSoloView('night', { ...base, bot, actions: {} }, st.key));
    }
    const witch = players.find((p) => p.isBot && isPlayerAwakeForNightStep(p, 'witch', round));
    const wolfCall =
      nightAiRef.current.calls.get('werewolf') ??
      (ahead.some((st) => st.key === 'werewolf') ? undefined : Promise.resolve<BotAiDecision>({ kind: 'night', step: 'werewolf', target: tonightWolfVictimId, second: secondWolfTargetId }));
    if (witch && wolfCall && ahead.some((st) => st.key === 'witch')) {
      const ref = nightAiRef.current;
      ref.who.set('witch', witch.id);
      const pr = wolfCall
        .then((wd) =>
          wd?.kind === 'night'
            ? askSoloNight(withHead(buildSoloView('night', { ...base, bot: witch, actions: { wolfTargetId: wd.target ?? undefined, secondWolfTargetId: wd.second ?? undefined } }, 'witch')), 'witch', nightStill(ref))
            : null
        )
        .then((d) => {
          ref.settled.add('witch');
          if (d) ref.done.set('witch', d);
          return d;
        });
      ref.calls.set('witch', pr);
    }
  };
  /**
   * Called when the night is about to move on: if LLM answers are still on their way, wait a bounded time (`waitMs`)
   * for them, then run `resume`. Returns true when it is waiting (the caller must stop); a second call after the wait goes straight through.
   */
  const waitForNightAi = (resume: () => void, waitMs: number): boolean => {
    if (!soloAiOn() || gameMode === 'online') return false;
    if (nightAiWaitingRef.current) return true; // already waiting (the player pressed skip again): ignore until the wait is over
    if (nightAiWaitedRef.current) return false;
    const mid = matchInstanceIdRef.current;
    if (nightAiRef.current.key !== `${mid}:${round}`) return false;
    const ref = nightAiRef.current;
    // Human wolf + bot witch (or any step not prefetched): ask now with what is known, so the witch still reasons by AI.
    if (!ref.calls.has('witch') && tonightWolfVictimId && !isPlayerAwakeForNightStep(me, 'witch', round)) {
      const witch = players.find((p) => p.isBot && isPlayerAwakeForNightStep(p, 'witch', round));
      if (witch && nightSchedule.some((st) => st.key === 'witch')) {
        void requestNightAi('witch', buildSoloView('night', { ...factCtx(), lang, round, players, messages: messagesRef.current, brain: aiBrainRef.current, mayorId, wolfPupFrenzy, bot: witch, actions: { wolfTargetId: tonightWolfVictimId, secondWolfTargetId: secondWolfTargetId ?? undefined } }, 'witch'));
      }
    }
    const pending = [...ref.calls].filter(([k]) => !ref.settled.has(k)).map(([, pr]) => pr);
    if (pending.length === 0) return false;
    nightAiWaitingRef.current = true;
    setNightAiWaiting(true);
    const waitId = ++nightAiWaitIdRef.current;
    void Promise.race([Promise.allSettled(pending), new Promise((r) => window.setTimeout(r, waitMs))]).then(async () => {
      if (isPaused()) await whenResumed();
      if (waitId !== nightAiWaitIdRef.current) return;
      nightAiWaitingRef.current = false;
      setNightAiWaiting(false);
      nightAiWaitedRef.current = true;
      if (phaseRef.current === 'night' && matchInstanceIdRef.current === mid) resume();
    });
    return true;
  };
  // My turn came round by itself while a jump waited for the bots: free the buttons and drop the jump.
  useEffect(() => {
    if (phase !== 'night' || !isPlayerAwakeAtNight || !nightAiWaitingRef.current) return;
    nightAiWaitIdRef.current += 1;
    nightAiWaitingRef.current = false;
    setNightAiWaiting(false);
  }, [nightStepIndex, round]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new step: a wait begun on my own confirm stays
  const handleResolveNightRef = useRef<(o?: { hunterTargetId?: string | null; skip?: boolean }) => void>(() => undefined);
  const handleJumpToMyNightTurnRef = useRef<() => void>(() => undefined);

  // Automated Game Master ("Quản Trò Máy") sequential night step orchestrator
  // STRICTLY ONLY runs when shellState === 'playing' in local modes (NEVER in server-authoritative Online mode!)
  useEffect(() => {
    if (gameMode === 'online') return;
    if (shellState !== 'playing' || phase !== 'night' || !currentNightStep) return;
    const nightStepRunKey = `${matchInstanceId}:${round}:${nightStepIndex}`;
    if (resumingNightRef.current) {
      resumingNightRef.current = false;
      lastNightStepRunRef.current = nightStepRunKey;
      // the reload threw away what the bots had answered for tonight
      if (soloAiOn()) prefetchNightAi(nightStepIndex);
      return;
    }
    // Pause/resume or tour close re-runs this effect; run each night step only once
    if (lastNightStepRunRef.current === nightStepRunKey) return;
    lastNightStepRunRef.current = nightStepRunKey;

    const awakeNow = isPlayerAwakeForNightStep(me, currentNightStep.key, round);
    setSelectedTargetId(null); // a previous step's dock selection must not stay [pressed]
    setTimerSeconds(
      getStepInitialTimerSeconds(currentNightStep, myNightStepIdx, nightStepIndex, !me.isAlive)
    );

    setEventBanner(
      awakeNow
        ? `${currentNightStep.gmNarration[lang]} · ${currentNightStep.playerInstruction[lang]}`
        : currentNightStep.gmNarration[lang]
    );

    if (shellState === 'playing') {
      if (nightStepIndex > 0) sound.playNightStepEnd();
      else if (round === 1) sound.playNightBell();
      triggerNightRoleCallout(currentNightStep.roleId);
    }

    if (awakeNow && currentNightStep.key === 'witch') wolfVictimLockRef.current = `${matchInstanceIdRef.current}:${round}`;
    if (soloAiOn()) prefetchNightAi();

    // Only execute AI Bot actions when the current step is a Bot step (never overwrite human turn)
    if (!awakeNow) {
      if (currentNightStep.key === 'witch') {
        botWitchActedTonightRef.current = true;
      }
      const currentActions: NightActions = {
        wolfTargetId: tonightWolfVictimId,
        secondWolfTargetId,
        guardTargetId: guardTargetTonightId,
        hunterTargetId: hunterTargetTonightId,
        witchHealTargetId: witchHealTargetTonightId,
        witchPoisonTargetId,
        seerTargetId: seerTargetTonightId,
        cupidLovers,
        doppelgangerTargetId,
      };
      const botUpdates = computeAutoGMBotNightStepAction(
        currentNightStep.key,
        players,
        currentActions,
        {
          round,
          wolfPupFrenzy,
          humanPlayerId: me.id,
          knownWolfIdsByBotSeer: knownWolfIds,
          suspectedIds: getPublicSuspectedIds(players),
          brain: aiBrainRef.current,
        }
      );

      if (botUpdates.doppelgangerTargetId) {
        setDoppelgangerTargetId(botUpdates.doppelgangerTargetId);
      }
      // with the AI on the scripted pair waits: shown first, it could put me in it and shut the head's choice out
      // (a head that never answers still gets the scripted pair when the night resolves)
      if (botUpdates.cupidLovers && !soloAiOn()) {
        const [l1, l2] = botUpdates.cupidLovers;
        setCupidLovers([l1, l2]);
        setPlayers((prev) =>
          prev.map((p) => {
            if (p.id === l1) return { ...p, loverId: l2 };
            if (p.id === l2) return { ...p, loverId: l1 };
            return p.loverId ? { ...p, loverId: undefined } : p;
          })
        );
      }
      if (botUpdates.wolfTargetId) {
        setTonightWolfVictimId(botUpdates.wolfTargetId);
      }
      if (botUpdates.secondWolfTargetId) {
        setSecondWolfTargetId(botUpdates.secondWolfTargetId);
      }
      if (botUpdates.witchHealTargetId) {
        setWitchHealTargetTonightId(botUpdates.witchHealTargetId);
      }
      if (botUpdates.witchPoisonTargetId) {
        setWitchPoisonTargetId(botUpdates.witchPoisonTargetId);
      }
      if (botUpdates.seerTargetId) {
        // Defer adding Bot Seer's inspection to knownWolfIds until POST-death check in handleResolveNight!
        setSeerTargetTonightId(botUpdates.seerTargetId);
      }
      if (botUpdates.guardTargetId) {
        setGuardTargetTonightId(botUpdates.guardTargetId);
      }
      if (botUpdates.hunterTargetId !== undefined) {
        setHunterTargetTonightId(botUpdates.hunterTargetId);
      }

      // LLM bots: the rule-based pick above is the fallback. The LLM answers were requested when the night began (prefetchNightAi),
      // so they are usually ready; they are applied after a human-like think pause while this night is still running, and a skipped
      // or fast-forwarded night still uses them (see handleResolveNight / handleJumpToMyNightTurn).
      if (soloAiOn()) {
        const stepKey = currentNightStep.key;
        const aiToken = `${matchInstanceIdRef.current}:${round}`;
        nightAiTokenRef.current = aiToken;
        const actors = players.filter((p) => p.isBot && isPlayerAwakeForNightStep(p, stepKey, round));
        for (const bot of stepKey === 'werewolf' && actors.length ? [nightBot(players, stepKey, round)!] : actors) {
          const pre = nightAiRef.current.key === aiToken ? nightAiRef.current.calls.get(stepKey) : undefined;
          const call =
            pre ??
            requestNightAi(
              stepKey,
              buildSoloView(
                'night',
                { ...factCtx(), lang, round, bot, players, messages: messagesRef.current, brain: aiBrainRef.current, mayorId, wolfPupFrenzy, actions: { ...currentActions, ...botUpdates } },
                stepKey
              )
            );
          const stepSec = getStepInitialTimerSeconds(currentNightStep, myNightStepIdx, nightStepIndex, !me.isAlive);
          const thinkMs = Math.floor(Math.min(stepSec * 0.5, 8) * 1000 * (0.4 + 0.5 * Math.random()));
          const asked = Date.now();
          void call.then((d0) => {
            if (!d0) return;
            window.setTimeout(() => {
            const d = d0;
            if (d.kind !== 'night' || nightAiTokenRef.current !== aiToken || phaseRef.current !== 'night') return;
            const u = nightDecisionToActions(d);
            if (u.doppelgangerTargetId) setDoppelgangerTargetId(u.doppelgangerTargetId);
            if (u.cupidLovers && !currentActions.cupidLovers?.includes(me.id)) {
              const [l1, l2] = u.cupidLovers;
              setCupidLovers([l1, l2]);
              setPlayers((prev) =>
                prev.map((p) => (p.id === l1 ? { ...p, loverId: l2 } : p.id === l2 ? { ...p, loverId: l1 } : p.loverId ? { ...p, loverId: undefined } : p))
              );
            }
            const victimShown = wolfVictimLockRef.current === aiToken;
            if (d.step === 'werewolf' && !victimShown) {
              const bites = aiPackBites({ wolfTargetId: botUpdates.wolfTargetId ?? currentActions.wolfTargetId, secondWolfTargetId: botUpdates.secondWolfTargetId ?? currentActions.secondWolfTargetId }, u, wolfPupFrenzy);
              if (bites.wolfTargetId) setTonightWolfVictimId(bites.wolfTargetId);
              if (wolfPupFrenzy) setSecondWolfTargetId(bites.secondWolfTargetId);
            }
            if (d.step === 'witch') {
              setWitchHealTargetTonightId(u.witchHealTargetId ?? null);
              setWitchPoisonTargetId(u.witchPoisonTargetId ?? null);
            }
            if (u.seerTargetId) setSeerTargetTonightId(u.seerTargetId);
            if (u.guardTargetId && !victimShown) setGuardTargetTonightId(u.guardTargetId);
            if (u.hunterTargetId !== undefined) setHunterTargetTonightId(u.hunterTargetId);
            }, Math.max(0, thinkMs - (Date.now() - asked)));
          });
        }
      }

      // Omniscient Ghost Spectator: enqueue every AI role's 3D skill cast cutscene!
      if (!me.isAlive) {
        const mergedActions: NightActions = {
          wolfTargetId: botUpdates.wolfTargetId ?? currentActions.wolfTargetId,
          secondWolfTargetId: botUpdates.secondWolfTargetId ?? currentActions.secondWolfTargetId,
          guardTargetId: botUpdates.guardTargetId ?? currentActions.guardTargetId,
          hunterTargetId:
            botUpdates.hunterTargetId !== undefined
              ? botUpdates.hunterTargetId
              : currentActions.hunterTargetId,
          witchHealTargetId: botUpdates.witchHealTargetId ?? currentActions.witchHealTargetId,
          witchPoisonTargetId: botUpdates.witchPoisonTargetId ?? currentActions.witchPoisonTargetId,
          seerTargetId: botUpdates.seerTargetId ?? currentActions.seerTargetId,
          cupidLovers: botUpdates.cupidLovers ?? currentActions.cupidLovers,
          doppelgangerTargetId:
            botUpdates.doppelgangerTargetId ?? currentActions.doppelgangerTargetId,
        };
        const ghostEvents = buildNightSkillCutsceneForStep({
          stepKey: currentNightStep.key,
          players,
          actions: mergedActions,
          round,
          wolfPupFrenzy,
          includeSeerAlignment: true,
          lang,
        }).filter((ev) => !playedLocalCutscenesRef.current.has(ev.id));
        if (ghostEvents.length > 0) {
          ghostEvents.forEach((ev) => playedLocalCutscenesRef.current.add(ev.id));
          enqueueSkillCutscenes(ghostEvents);
        }
      }
    }
  }, [gameMode, phase, round, nightStepIndex, shellState, matchInstanceId]);

  // Solo: the speaking light follows real messages (Online uses the voice session: see after useOnlineVoice).
  useEffect(() => {
    if (shellState !== 'playing' || gameMode === 'online') return;
    const update = () => {
      const micOn = isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId);
      const next = soloSpeakers(messages, players, me, phase, micOn, Date.now());
      setActiveSpeakers((prev) => (prev.join('\n') === next.join('\n') ? prev : next));
    };
    update();
    const interval = setInterval(update, 500);
    return () => clearInterval(interval);
  }, [shellState, gameMode, phase, players, messages, isMicOn, me]);

  // Leaving the match, switching room, starting a rematch, changing voice channel (incl. death) or being locked
  // for the night must not carry a live mic over.
  // Who the mic speaks to. Only a press on the pack's tab moves an open mic from the village to the pack
  // (see keepsMic): the chat turning its tabs by itself at dusk, dawn or death switches the mic off.
  const voice = voicePlan({
    isAlive: me.isAlive,
    phase,
    inPack: canSeeWolfChat(chatMe),
    packTab: activeDrawer === 'chat' && openChannel(chatTab, chatMe, phase) === 'wolf',
    linked: gameMode !== 'online' || voiceLinked,
  });
  // The lobby after a match keeps the table's voice; people who join it there get it too.
  const [talkRoom, setTalkRoom] = useState<string | null>(null);
  const lobbyTalk = shellState === 'title' ? talkRoom : null;
  const [micSession, setMicSession] = useState('');
  const nextMicSession = micSessionKey(
    micSession,
    shellState,
    roomId,
    onlineMatchView?.matchId,
    voice.session,
    lobbyTalk
  );
  // Settled during render: no frame shows, and the voice hook never sees, the old choice for the new session.
  if (nextMicSession !== micSession) {
    setMicSession(nextMicSession);
    if (!keepsMic(micSession, nextMicSession)) setIsMicOn(false);
  }

  const handleMicFailed = (reason: 'denied' | 'unavailable' | 'link' | 'http') => {
    setIsMicOn(false);
    const text =
      reason === 'http'
        ? UI_TEXT[lang].voiceHttpUnavailable
        : reason === 'link'
        ? lang === 'vi'
          ? '🎙️ Chưa nối được mic riêng của Bầy Sói, mic đã tắt.'
          : '🎙️ The pack mic could not connect, so it is off.'
        : reason === 'denied'
        ? lang === 'vi'
          ? '🎙️ Chưa được cấp quyền micro — hãy cho phép micro trong trình duyệt rồi bật lại.'
          : '🎙️ Microphone permission denied — allow it in your browser, then turn the mic on again.'
        : lang === 'vi'
        ? '🎙️ Không mở được micro (đang bận hoặc không có thiết bị). Thử bật lại.'
        : '🎙️ Could not open the microphone (busy or missing). Try again.';
    // The result screen and the lobby have no tool row to stand beside.
    if (shellState === 'gameover' || lobbyTalk) setRoomStatusNotice({ tone: 'host', text });
    else setMicNote(text);
  };
  // The pack tab on a server with no pack link: the mic has nowhere to go (never the village instead).
  const micNowhere = !lobbyTalk && isMicOn && voice.audience === 'wolf' && voice.mic === null;
  useEffect(() => {
    if (micNowhere) handleMicFailed('link');
  }, [micNowhere]);

  const onlineVoice = useOnlineVoice({
    // An online match keeps running under the pause menu, and on the result screen people want to talk it over.
    enabled: shellState === 'playing' || shellState === 'paused' || shellState === 'gameover' || Boolean(lobbyTalk),
    onlineRoomCode: lobbyTalk ?? (gameMode === 'online' ? roomId : null),
    userPlayerId: lobbyTalk ? currentUser.id : me.id,
    // Back in the lobby everyone is one table again: the village link, no second link, nobody a ghost.
    channel: lobbyTalk ? 'living' : voice.main,
    sideChannel: lobbyTalk ? null : voice.side,
    micLink: lobbyTalk ? 'main' : voice.mic,
    matchKey: onlineMatchView?.matchId,
    isMicOn,
    onLinked: setVoiceLinked,
    onMicFailed: handleMicFailed,
  });

  // Online speakers come from the voice session: this player's live mic plus whoever is heard.
  // The server only lets us pull channels we may hear, so no night or ghost talk leaks through.
  const onlineSpeakerKey =
    gameMode === 'online' && shellState === 'playing'
      ? [
          ...onlineVoice.speakers.flatMap((id) => players.find((p) => p.id === id)?.name ?? []),
          ...(isMicOn && voice.audience !== 'locked' && !onlineVoice.isMicConnecting && onlineVoice.micLevel > 22 ? [me.name] : []),
        ].join('\n')
      : '';
  useEffect(() => {
    if (gameMode !== 'online') return;
    setActiveSpeakers(onlineSpeakerKey ? onlineSpeakerKey.split('\n') : []);
  }, [gameMode, shellState, onlineSpeakerKey]);
  // Packmates heard on the pack's link (only a Wolf has one): their light takes the pack's colour, so nobody takes it
  // for talk the village hears.
  const packSpeakers = useMemo(
    () => (gameMode === 'online' ? onlineVoice.packSpeakers.flatMap((id) => players.find((p) => p.id === id)?.name ?? []) : []),
    [gameMode, players, onlineVoice.packSpeakers]
  );

  const handleToggleMicSafe = useCallback(() => {
    onlineVoice.unlockAudio();
    // Another tab holds the seat: a press here must not arm a mic that opens by itself on taking it back.
    if (roomSuperseded) return;
    // Turning the mic off always works; only a second turn-on waits for the connection.
    if (onlineVoice.isMicConnecting && !isMicOn) {
      return;
    }
    if (isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)) {
      return;
    }
    // No live voice over HTTP: say so beside the button, and do not even ask for the microphone.
    if (!isMicOn && gameMode === 'online' && realtimeClient.getTransportMode() === 'http') {
      setMicNote(UI_TEXT[lang].voiceHttpUnavailable);
      return;
    }
    // No toast otherwise: the mic button itself names the state and the channel.
    setIsMicOn((prev) => !prev);
  }, [me.isAlive, phase, me.roleId, onlineVoice.unlockAudio, onlineVoice.isMicConnecting, isMicOn, gameMode, lang, roomSuperseded]);

  // Emit local 3D movement / crouch / jump / ghost-flight pose to online room peers
  const handleLocalPlayerPose = useCallback(
    (pose: Omit<RealtimePlayerPose, 'userId' | 'updatedAt'>) => {
      if (gameMode !== 'online' || shellState !== 'playing') return;
      const targetCode = activeOnlineRoomCodeRef.current || roomId;
      if (!targetCode) return;
      realtimeClient.sendPlayerPose(targetCode, pose);
    },
    [gameMode, shellState, roomId]
  );

  // Friends & Online Presence Overview Sync
  const refreshFriendsOverview = useCallback(async () => {
    if (!currentUser.id) return;
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.authorization = `Bearer ${authToken}`;
      const res = await fetch(
        `/api/social/overview?userId=${encodeURIComponent(currentUser.id)}${keepsGuestCookie(currentUser.id) ? '&keep=1' : ''}`,
        { headers }
      );
      if (res.status === 401 && authToken) checkSessionRef.current(authToken);
      const data = await res.json();
      if (data?.ok) {
        setFriendsOverview({
          friends: Array.isArray(data.friends) ? data.friends : [],
          incomingRequests: Array.isArray(data.incomingRequests) ? data.incomingRequests : [],
          outgoingRequests: Array.isArray(data.outgoingRequests) ? data.outgoingRequests : [],
          onlineFriendCount: Number(data.onlineFriendCount || 0),
          totalOnlineCount: Number(data.totalOnlineCount || 0),
        });
      }
      return Boolean(data?.ok);
    } catch {
      return false; // background refreshes stay quiet; only the Refresh button reports it
    }
  }, [currentUser.id, authToken]);

  // The waiting room survives a reload the same way a match does (same key, same rejoin). Only a code this effect
  // stored is ever removed, so the empty first render after a reload cannot wipe the saved one.
  // Another tab moved this tab's guest into an account: a game played on under that id would be written there.
  // Become a new guest at once, or when the seat in hand is given up.
  const swapClaimedGuestRef = useRef(() => {});
  swapClaimedGuestRef.current = () => {
    try {
      if (!currentUser.id.startsWith('usr_') || sessionStorage.getItem(ACTIVE_ONLINE_ROOM_KEY) || !dropClaimedTabGuest()) return;
    } catch {
      return; // storage unavailable: the id was never shared
    }
    const guest = getOrCreateTabGuestIdentity();
    setCurrentUser((prev) => ({ ...prev, id: guest.id, name: guest.defaultName, elo: 1620, matchesPlayed: 0, wins: 0 }));
  };
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === CLAIMED_KEY) swapClaimedGuestRef.current();
      if (e.key === AUTH_TOKEN_STORAGE_KEY) {
        signInMovedRef.current = true;
        followSignInRef.current();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const storedLobbyCodeRef = useRef(false);
  useEffect(() => {
    if (activeOnlineRoomCodeRef.current) return; // a match owns the key
    const code = lobbyModalState.mode === 'online' ? lobbyRoomCode : null; // folded counts: the seat is ours
    try {
      if (code) sessionStorage.setItem(ACTIVE_ONLINE_ROOM_KEY, code);
      else if (storedLobbyCodeRef.current) {
        sessionStorage.removeItem(ACTIVE_ONLINE_ROOM_KEY);
        window.setTimeout(() => swapClaimedGuestRef.current(), 0);
      }
    } catch {
      return; // storage unavailable: a reload simply lands on the title
    }
    storedLobbyCodeRef.current = Boolean(code);
  }, [lobbyModalState.isOpen, lobbyModalState.mode, lobbyRoomCode]);

  const showSessionNotice = (why: 'changed' | 'closed' | 'locked' | 'expired') =>
    setRoomStatusNotice({
      tone: 'closed',
      expired: true,
      // No name: a display name such as "Sói …" in the middle of a match reads as a role being told.
      text: {
        changed: lang === 'vi' ? 'Tài khoản này vừa đổi mật khẩu hoặc đăng xuất mọi thiết bị. Đăng nhập lại để chơi tiếp.' : 'This account changed its password or signed out everywhere. Sign in again to keep playing.',
        closed: lang === 'vi' ? 'Nhập sai mật khẩu quá nhiều lần nên đã đăng xuất. Đăng nhập lại để chơi tiếp.' : 'Signed out after too many wrong passwords. Sign in again to keep playing.',
        locked: lang === 'vi' ? 'Tài khoản đang bị khóa.' : 'This account is locked.',
        expired: lang === 'vi' ? 'Phiên đăng nhập đã hết hạn.' : 'Your sign-in has expired.',
      }[why],
      action: {
        label: lang === 'vi' ? 'Đăng nhập' : 'Sign in',
        run: () => {
          setRoomStatusNotice(null);
          setInitialAccountTab('login');
          setShowProfileModal(true);
        },
      },
    });

  /** The account was taken back from this device: drop the room, the table and the seat it would rejoin. */
  const dropOnlineSeat = () => {
    leftRoomCodeRef.current = activeOnlineRoomCodeRef.current || roomId;
    realtimeClient.forgetSeat();
    setActiveOnlineRoomCode(null);
    setRestoreRoomCode(null);
    setLobbyJoinCode(null);
    setLobbyRoomCode(null);
    setLobbyModalState((s) => (s.mode === 'online' ? { ...s, isOpen: false } : s));
    setLobbyResetKey((k) => k + 1);
    setRoomSuperseded(false); // no chair left to say "open in another tab" about, nor to keep the mic shut over
    if (gameMode !== 'online' || shellState === 'title') return;
    lastRoleCardMatchIdRef.current = 0;
    remotePlayerPosesRef.current = {};
    setOnlineMatchView(null);
    setActiveDrawer('none');
    resetMatchUiState();
    setShellState('title');
  };

  /** Without a token the server rejects the account id, so this tab carries on as its own guest, from zero. */
  const carryOnAsGuest = () => {
    const guest = getOrCreateTabGuestIdentity(true);
    setCurrentUser((prev) => {
      if (prev.provider === 'guest' || !prev.provider) return prev;
      const nextUser: UserProfileData = { ...prev, id: guest.id, name: guest.defaultName, avatar: '🐺', provider: 'guest', handle: '', elo: 1620, matchesPlayed: 0, wins: 0 };
      try {
        localStorage.setItem('werewolf_user', JSON.stringify(nextUser));
      } catch {
        // ignore
      }
      setPlayers((list) => list.map((p) => (p.id === prev.id ? { ...p, id: nextUser.id, name: nextUser.name } : p)));
      return nextUser;
    });
  };

  // Another tab of this browser signed in, out, or as somebody else: follow, once no table is held under this one.
  const signInMovedRef = useRef(false);
  const followSignInRef = useRef(() => {});
  followSignInRef.current = () => {
    // A lobby that is opening (back from a result, or by a code) holds a seat before it can say which.
    const atTable = lobbyRoomCode || (lobbyModalState.isOpen && lobbyModalState.mode === 'online') || activeOnlineRoomCodeRef.current || (authToken && bootRoomRef.current && bootRoomRef.current === readActiveOnlineRoomCode());
    if (!signInMovedRef.current || shellState !== 'title' || atTable) return;
    signInMovedRef.current = false;
    let stored: string | null;
    try {
      stored = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      return; // storage blocked: nothing is shared
    }
    if (stored === authToken) return;
    // Signed out, or somebody else: a guest first, so nothing asks about the old id with the new token (that 401
    // would end the new sign-in in every tab).
    if (!stored || tokenUserId(stored) !== currentUser.id) {
      carryOnAsGuest();
      setShowProfileModal(false); // its form still holds the old name and face
    }
    setAuthToken(stored);
    if (stored) return;
    // Not a plain sign-out over there: this tab says why, like the one that was told.
    const cutBy = localStorage.getItem(SESSION_CUT_KEY);
    if (cutBy) showSessionNotice(cutBy.startsWith('!') ? 'closed' : cutBy.startsWith('#') ? 'locked' : 'changed');
  };
  useEffect(() => followSignInRef.current(), [shellState, lobbyRoomCode, lobbyModalState.isOpen]);

  /**
   * The sign-in is over: say so, and carry on as this tab's guest, from zero. `code` is why, from `/api/accounts/me`:
   * a changed password or a deleted account also ends whatever this device holds online.
   */
  const currentRoom = () => activeOnlineRoomCodeRef.current || lobbyRoomCode || bootRoomRef.current || '';
  const expireSessionRef = useRef((_token: string, _code?: string, _room?: string) => {});
  expireSessionRef.current = (token: string, code?: string, room = currentRoom()) => {
    if (passwordChange.busy) return;
    try {
      const stored = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      // Somebody else's sign-in is not ours to take: this one still ends.
      if (stored && stored !== token && tokenUserId(stored) === tokenUserId(token)) {
        setAuthToken(stored); // renewed or signed in again in another tab: carry on with that one
        return;
      }
      // Kept until signed in or dismissed: a reload must not turn the owner into a guest without a word.
      if (cut(code)) {
        // Several hints may arrive: a later one, with the room already dropped, must not erase it.
        const [id, had] = readSessionCut();
        const owner = currentUser.id.startsWith('acc_') ? currentUser.id : id;
        const line = [owner, room || (owner === id ? had : '')].filter(Boolean).join(' ');
        localStorage.setItem(SESSION_CUT_KEY, (CUT_MARK[code!] ?? '') + line);
      }
    } catch {
      // blocked or full: nothing is remembered, still try to clear the revoked token below
    }
    try {
      // After the reason: another tab reads it the moment the token goes; leave another account's token alone.
      if (isOwnSignIn(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY), token)) localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // blocked: the sign-in is over in memory all the same
    }
    if (cut(code) || code === 'ACCOUNT_NOT_FOUND') dropOnlineSeat();
    else if (lobbyRoomCode) {
      giveUpLobbySeat();
      setLobbyModalState((s) => ({ ...s, isOpen: false })); // left open, it would seat the guest as a new host
    }
    setAuthToken(null);
    carryOnAsGuest();
    showSessionNotice(!cut(code) ? 'expired' : code === 'SESSION_CLOSED' ? 'closed' : code === 'ACCOUNT_LOCKED' ? 'locked' : 'changed');
  };

  /**
   * `refused`: the token a request got 401 for, which ends the session whatever else is true. Without it the server
   * only hinted (our own password change hints too), so nothing ends unless `/api/accounts/me` agrees.
   */
  const checkSessionRef = useRef((_refused?: string) => {});
  checkSessionRef.current = (refused?: string) => {
    const held = refused ?? authToken;
    if (!held || passwordChange.busy) return;
    const room = currentRoom(); // read now: a refused re-join clears it before the answer is back
    const stored = storedItem(AUTH_TOKEN_STORAGE_KEY);
    // Renewed elsewhere: take that one. Somebody else's is not ours to take while we are being asked about ours.
    if (stored && stored !== held && tokenUserId(stored) === tokenUserId(held)) return setAuthToken(stored);
    fetch('/api/accounts/me', { headers: { Authorization: `Bearer ${held}` } })
      .then(async (res) => {
        const gone = res.status === 401 || res.status === 404;
        if (gone || refused) expireSessionRef.current(held, gone ? (await res.json().catch(() => null))?.code : undefined, room);
      })
      .catch(() => refused && expireSessionRef.current(held, undefined, room));
  };

  useEffect(() => {
    try {
      const held = localStorage.getItem(SESSION_CUT_KEY);
      if (!authToken && held) showSessionNotice(held.startsWith('!') ? 'closed' : held.startsWith('#') ? 'locked' : 'changed');
    } catch {
      // ignore storage errors
    }
  }, []);

  /** Playing anything else gives the waiting-room chair back first, or its host could deal us into a match. */
  const giveUpLobbySeat = () => {
    // Folded before the server answered, the lobby has no code yet but the chair is held, or already taken over.
    const code = lobbyRoomCode || (shellState === 'title' ? realtimeClient.heldRoomCode() : null);
    if (!code && !roomSuperseded) return;
    // Taken over by another tab: the chair is that tab's now, so nothing is left to give back or to report.
    if (roomSuperseded) {
      setRoomSuperseded(false);
      realtimeClient.forgetSeat();
    } else if (code) {
      realtimeClient.leaveRoom(code, currentUser.id);
      // Only asked for, perhaps never seated: nothing to report having left.
      if (lobbyRoomCode) setRoomStatusNotice({ tone: 'host', text: MENU_TEXT[lang].leftRoom(code) });
    }
    setLobbyRoomCode(null);
    setRestoreRoomCode(null);
    setLobbyResetKey((k) => k + 1);
  };

  // Signed in again, by whichever button: the expiry line has done its job.
  useEffect(() => {
    if (authToken) setRoomStatusNotice((n) => (n?.expired ? null : n));
    if (authToken) {
      const [id, code] = readSessionCut();
      forgetSessionCut();
      // ponytail: held in memory, so a reload after signing in forgets the offer; the room code still works.
      if (id && id !== '-') setRejoin(code && id === currentUser.id ? { id, code } : null);
      realtimeClient.refreshAuthToken(authToken);
    }
  }, [authToken]);

  // In another room or match: the old seat is no longer the offer.
  useEffect(() => {
    if (lobbyRoomCode || shellState !== 'title') setRejoin(null);
  }, [lobbyRoomCode, shellState]);
  const rejoinCode = authToken && rejoin?.id === currentUser.id ? rejoin.code : null;

  // A screen that gets 401 for the stored token (see useApi) ends the session the same way the friends list does.
  useEffect(() => {
    const onUnauthorized = (e: Event) => checkSessionRef.current((e as CustomEvent<string>).detail);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  // Auto-dismiss room lifecycle notices (Host Migration / Room Cancelled)
  useEffect(() => {
    if (!roomStatusNotice || roomStatusNotice.action) return;
    const tid = window.setTimeout(() => setRoomStatusNotice(null), 6500);
    return () => window.clearTimeout(tid);
  }, [roomStatusNotice]);

  const showServerLimitNotice = useCallback((message: string) => {
    const text = `⚠️ ${message}`;
    setRoomStatusNotice((prev) =>
      prev?.tone === 'closed' && prev.text === text ? prev : { tone: 'closed', text, limit: true }
    );
  }, []);

  const renderQuickFriend = useCallback(
    (userId: string, big?: boolean) => (
      <QuickFriendButton
        targetId={userId}
        big={big}
        ctx={{
          overview: friendsOverview,
          currentUser,
          authToken,
          lang,
          onChanged: refreshFriendsOverview,
          onNotice: (text) => {
            setRoomStatusNotice({ tone: 'host', text });
          },
        }}
      />
    ),
    [friendsOverview, currentUser, authToken, lang, refreshFriendsOverview]
  );

  // Identify live presence to server via WS + periodic HTTP heartbeat fallback
  useEffect(() => {
    if (!currentUser.id) return;
    const status: 'online' | 'in_lobby' | 'in_match' =
      shellState === 'playing' || shellState === 'paused' || shellState === 'gameover'
        ? gameMode === 'online'
          ? 'in_match'
          : 'online'
        : lobbyRoomCode && lobbyModalState.mode === 'online' // a folded waiting room keeps the seat
        ? 'in_lobby'
        : 'online';
    const activeCode =
      gameMode === 'online' &&
      (shellState === 'playing' || shellState === 'paused' || shellState === 'gameover')
        ? activeOnlineRoomCodeRef.current || roomId
        : status === 'in_lobby'
        ? lobbyRoomCode ?? undefined
        : undefined;

    const identity = {
      userId: currentUser.id,
      displayName: currentUser.name,
      avatar: currentUser.avatar,
      elo: currentUser.elo,
      status,
      roomCode: activeCode,
      authToken: authToken || undefined,
    };

    realtimeClient.identifyPresence(identity);
    // Overview is pushed by friend:updated / loaded on modal open; refetch only on login or user switch.
    if (lastFriendsFetchedUserIdRef.current !== currentUser.id) {
      lastFriendsFetchedUserIdRef.current = currentUser.id;
      void refreshFriendsOverview();
    }

    const isWsConnected = () =>
      realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected';

    const sendHttpHeartbeat = async () => {
      if (isWsConnected()) return;
      try {
        await fetch(`/api/presence/heartbeat${keepsGuestCookie(identity.userId) ? '?keep=1' : ''}`, {
          method: 'POST',
          // acc_ ids must prove ownership, otherwise the server answers 401
          headers: {
            'content-type': 'application/json',
            ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            userId: identity.userId,
            displayName: identity.displayName,
            avatar: identity.avatar,
            elo: identity.elo,
            status: identity.status,
            roomCode: identity.roomCode,
          }),
        });
      } catch {
        // ignore transient network errors
      }
    };
    // Give the Hub WS time to connect first; a heartbeat sent now would just be wasted quota.
    const initialHbTimer = window.setTimeout(() => void sendHttpHeartbeat(), 3500);

    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isWsConnected()) return;
      void sendHttpHeartbeat();
      void refreshFriendsOverview();
    }, 25_000);

    return () => {
      window.clearTimeout(initialHbTimer);
      window.clearInterval(interval);
    };
  }, [
    currentUser.id,
    currentUser.handle,
    currentUser.name,
    currentUser.avatar,
    currentUser.elo,
    shellState,
    gameMode,
    roomId,
    lobbyModalState.isOpen,
    lobbyModalState.mode,
    lobbyRoomCode,
    authToken,
    refreshFriendsOverview,
  ]);

  // Already in the room it asks to: the invite has been answered, however the player got there.
  useEffect(() => {
    if (lobbyRoomCode && incomingRoomInvite?.roomCode === lobbyRoomCode) setIncomingRoomInvite(null);
  }, [lobbyRoomCode, incomingRoomInvite]);

  // Global subscription for live friend presence updates, friend requests & room invitations
  useEffect(() => {
    let refreshDebounce: number | null = null;
    const scheduleRefresh = () => {
      if (refreshDebounce !== null) window.clearTimeout(refreshDebounce);
      refreshDebounce = window.setTimeout(() => {
        refreshDebounce = null;
        void refreshFriendsOverview();
      }, 350);
    };

    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'session:revoked') {
        checkSessionRef.current();
      } else if (evt.type === 'presence:update' || evt.type === 'friend:updated') {
        scheduleRefresh();
        if (evt.type === 'friend:updated' && evt.reason === 'profile') setProfileTick((n) => n + 1);
      } else if (evt.type === 'friend:invite') {
        sound.playCardFlip();
        setIncomingRoomInvite({
          fromUserId: evt.fromUserId,
          fromName: evt.fromName,
          fromAvatar: evt.fromAvatar,
          roomCode: evt.roomCode,
          sentAt: evt.sentAt,
        });
      } else if (
        evt.type === 'error' &&
        (evt.code === 'SERVER_FULL' || evt.code === 'QUOTA_EXCEEDED')
      ) {
        showServerLimitNotice(evt.message);
      }
    });

    return () => {
      if (refreshDebounce !== null) window.clearTimeout(refreshDebounce);
      unsub();
    };
  }, [refreshFriendsOverview, showServerLimitNotice]);

  // Throw a Tomato / Rotten Egg / Rose / Water Prop in 3D (Purely visual & audio fun teasing — NO chat message spam)
  const handleThrowProp = useCallback(
    (fromId: string, toId: string, propType: PropType, skipBroadcast = false) => {
      sound.playThrowWhoosh(propType);
      const newEv: ThrownPropEvent = {
        id: `prop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId,
        toId,
        propType,
        timestamp: Date.now(),
      };
      setThrownProps((prev) => [...prev.slice(-15), newEv]);
      if (
        !skipBroadcast &&
        gameMode === 'online' &&
        (propType === 'tomato' || propType === 'rose' || propType === 'egg' || propType === 'water')
      ) {
        realtimeClient.sendProp(roomId, {
          id: newEv.id,
          propType,
          fromPlayerId: fromId,
          targetPlayerId: toId,
          timestamp: newEv.timestamp,
        });
      }
      if (gameMode !== 'online') {
        const who = (id: string) => plainName(playersRef.current.find((p) => p.id === id)?.name ?? '?');
        const verb = { tomato: 'ném cà chua', egg: 'ném trứng', water: 'tạt nước', rose: 'tặng hoa' }[propType as 'tomato'];
        if (verb) soloTableRef.current?.note(`${who(fromId)} ${verb} ${who(toId)}`);
      }
      if (
        gameMode !== 'online' &&
        fromId === currentUser.id &&
        (phaseRef.current === 'day_discussion' || phaseRef.current === 'day_voting') &&
        (propType === 'tomato' || propType === 'egg' || propType === 'water' || propType === 'rose')
      ) {
        const bot = playersRef.current.find((p) => p.id === toId && p.isBot && p.isAlive);
        const human = playersRef.current.find((p) => p.id === fromId && p.isAlive);
        const pk = `${matchInstanceIdRef.current}:${aiCtxRef.current.round}`;
        let seen = botPropReplyRef.current.get(pk);
        if (!seen) {
          if (botPropReplyRef.current.size > 30) botPropReplyRef.current.clear();
          botPropReplyRef.current.set(pk, (seen = new Set()));
        }
        if (bot && human && seen.size < 3 && !seen.has(bot.id)) {
          seen.add(bot.id);
          soloTable.ask(bot.id, { t: 'hit', from: plainName(human.name), prop: propType }, 700);
        }
      }
    },
    [gameMode, roomId, currentUser.id]
  );

  // Agrou Cosmetic Locker & Map Biome Persistence + Live 3D Avatar Sync
  const handleUpdateAvatarConfig = useCallback(
    (next: AgrouAvatarConfig) => {
      setAvatarConfig(next);
      saveAgrouAvatarConfig(next);
      realtimeClient.updateAvatarConfig({ hat: next.hat, cloakColor: next.cloakColor });
      setPlayers((prev) =>
        prev.map((p) =>
          p.id === currentUser.id
            ? { ...p, hat: next.hat, cloakColor: next.cloakColor }
            : p
        )
      );
    },
    [currentUser.id]
  );

  const handleChangeBiome = useCallback(
    (mapBiome: AgrouMapBiome) => {
      sound.playCardFlip();
      const next: AgrouAvatarConfig = { ...avatarConfig, mapBiome };
      setAvatarConfig(next);
      saveAgrouAvatarConfig(next);
    },
    [avatarConfig]
  );

  const handleTriggerEmote = useCallback(
    (emote: AgrouEmoteId, actorId?: string, remoteEvent?: AgrouEmoteEvent) => {
      // Own emotes only: incoming ones carry remoteEvent.
      if (netDown && !remoteEvent) return;
      const targetActor = actorId || currentUser.id;
      const ev: AgrouEmoteEvent = remoteEvent ?? {
        id: `emote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        playerId: targetActor,
        emote,
        timestamp: Date.now(),
      };
      const isMineOnline = !remoteEvent && gameMode === 'online' && targetActor === currentUser.id;
      // Mirror the server's anti-leak rule: no emotes at night or as a ghost (the server would reject them anyway).
      if (isMineOnline && shellState === 'playing' && (phase === 'night' || !me.isAlive)) return;
      setEmoteEvents((prev) => (prev.some((e) => e.id === ev.id) ? prev : [...prev.slice(-12), ev]));
      if (isMineOnline && roomId) {
        realtimeClient.sendEmote(roomId, ev);
      }
    },
    [currentUser.id, gameMode, roomId, shellState, phase, me.isAlive, netDown]
  );

  // Solo LLM bots: body language chosen with their chat line (day only; bots never act at night or when dead).
  botActRef.current = (botId, act) => {
    if (gameMode === 'online' || (phaseRef.current !== 'day_discussion' && phaseRef.current !== 'day_voting')) return;
    if (coveredRef.current) return; // no body language over a film or a poster
    if (!playersRef.current.find((p) => p.id === botId)?.isAlive) return;
    if (act.kind === 'emote') handleTriggerEmote(act.emote, botId);
    else handleThrowProp(botId, act.to, act.prop);
  };

  const handleUpdateNotebookPlayer = useCallback(
    (playerId: string, patch: Partial<PlayerNotebookNote>) => {
      setNotebook((prev) => updateNotebookPlayerEntry(prev, playerId, patch));
      if (patch.trust !== undefined) {
        setSuspectTags((prev) => ({
          ...prev,
          [playerId]:
            patch.trust === 'trusted'
              ? 'trusted'
              : patch.trust === 'suspicious' || patch.trust === 'wolf_lock'
              ? 'wolf_suspect'
              : undefined,
        }));
      }
    },
    []
  );

  /** After the match everybody is at one table again: any bot banters back. */
  const answerAfterMatch = (mid: number) =>
    new Promise<void>((done) =>
      replyLater(() => {
        const bots = playersRef.current.filter((p) => p.isBot);
        const bot = bots[Math.floor(Math.random() * bots.length)];
        // with AI on the reunion is the model's: nothing ready-made follows, said or not
        if (bot && matchInstanceIdRef.current === mid && !soloAiOn() && !messagesRef.current.some((m) => m.id.startsWith(`bot_after_${mid}_`))) {
          const avoid = [...messagesRef.current].reverse().find((m) => !m.isSystem && m.senderId !== me.id && !m.isWolf && !m.isGhost)?.text;
          const text = scriptedAfterMatchReply(avoid)[aiCtxRef.current.lang];
          setMessages((prev) => [...prev, { id: `bot_after_${Date.now()}`, senderId: bot.id, senderName: bot.name, text, timestamp: Date.now() }]);
        }
        done();
      }, 900)
    );

  const triggerSmartBotRepliesToHuman = useCallback(
    (text: string) => {
      if (gameMode === 'online') return;
      const mid = matchInstanceIdRef.current;
      const key = `${mid}:${Date.now()}:${text}`;
      if (phaseRef.current === 'game_over') return void replyLane('main').push(key, () => answerAfterMatch(mid));
      if (!me.isAlive || phaseRef.current === 'night' || phaseRef.current === 'lobby') return;
      // Every line goes into the rule bots' memory; who answers, and who thinks again, is the table's business.
      if (aiBrainRef.current) generateHumanChatResponses(aiBrainRef.current, text, botEyes(playersRef.current, round), round, lang);
      // The human argues while votes are open: the table gets a little more time to be persuaded.
      if (phaseRef.current === 'day_voting' && soloAiOn()) {
        const ek = `${mid}:${round}`;
        if (voteExtendRef.current.key !== ek) voteExtendRef.current = { key: ek, n: 0 };
        if (voteExtendRef.current.n < 2) {
          voteExtendRef.current.n++;
          setTimerSeconds((prev) => (prev > 0 && prev < 12 ? 12 : prev));
        }
      }
    },
    [gameMode, me.isAlive, me.name, round, lang]
  );

  /** A canned line of the pack or the dead, as this bot types it (the English one is nobody's in particular). */
  const asTyped = (botId: string, text: string): string =>
    aiCtxRef.current.lang === 'vi' ? inVoice(text, plainName(playersRef.current.find((p) => p.id === botId)?.name ?? '')) : text;

  /** With the brain playing and calls left, every line under a bot's name is its own and its ballot its own choice. */
  const ownWords = () => soloAiOn() && brainOn() && soloLeft()?.all !== 0;

  /** One bot answer in a hidden channel: the AI's words, or a canned line unlike the channel's last one. */
  const answerHidden = (channel: 'wolf' | 'ghost', text: string, mid: number) => {
    const can = (p: Player) => p.isBot && (channel === 'wolf' ? soloPack().some((w) => w.id === p.id) : canSeeGhostChat(p));
    // while the vote is open each Wolf decides its own ballot, so each one hears what is asked
    const everyWolf = channel === 'wolf' && ownWords() && phaseRef.current === 'day_voting';
    const bots = playersRef.current.filter(can).sort(() => Math.random() - 0.5).slice(0, everyWolf ? undefined : GHOST_REPLIERS);
    return Promise.all(bots.map((bot, i) => new Promise<void>((done) => {
      const stale = () => matchInstanceIdRef.current !== mid || !playersRef.current.some((p) => p.id === bot.id && can(p));
      replyLater(async () => {
        try {
          if (stale()) return;
          const c = aiCtxRef.current;
          // ready-made lines are for a table without AI: with it on, a failed call or a spent budget is silence
          if (soloAiOn()) {
            // a person is waiting: the dots go up as the bot starts to think
            emitSoloTyping({ playerId: bot.id, channel, ms: LOW_WAIT_MS });
            const own = await askHidden(channel, bot, replyNth(channel));
            if (own && !stale()) sayHidden(channel, bot, own, `bot_${channel}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, true);
            else emitSoloTyping({ playerId: bot.id, channel, ms: 0 });
            return;
          }
          let line: string;
          const avoid = lastBotLine(channel);
          if (channel === 'ghost') line = scriptedGhostReply(text, Math.random, avoid)[c.lang];
          else if (phaseRef.current === 'night') {
            const preyPool = playersRef.current.filter((p) => p.isAlive && !canSeeWolfChat(p));
            const prey = preyPool.length ? preyPool[Math.floor(Math.random() * preyPool.length)] : null;
            line = scriptedWolfReply(text, playersRef.current, prey, Math.random, avoid)[c.lang];
          } else {
            const wish = packVoteWish([text], playersRef.current);
            const named = playersRef.current.find((p) => p.id === (wish.target ?? wish.spare[0]));
            line = scriptedPackDayReply(
              named ? { name: plainName(named.name), spare: !wish.target, agree: followsPack(bot.id, c.round, named.id) } : null,
              avoid
            )[c.lang];
          }
          sayHidden(channel, bot, asTyped(bot.id, line), `bot_${channel}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        } finally {
          done();
        }
      }, 700 + i * 1800);
    })));
  };

  /** Solo's living pack: a Cursed bitten last night has not met it yet. */
  const soloPack = () => playersRef.current.filter((p) => canSeeWolfChat(p) && (cursedWolfSince.get(p.id) ?? 0) < aiCtxRef.current.round);
  /** Pack lines of `senderId` that may speak of today's ballot: everything since the last verdict, last night's too. */
  const soloPackLines = (...senderIds: string[]): Array<PackLine & { from: string }> => {
    const msgs = messagesRef.current;
    let from = msgs.length;
    while (from > 0 && !/^(lynch|tie)_/.test(msgs[from - 1].id)) from--;
    return msgs
      .slice(from)
      .filter((m) => m.isWolf && senderIds.includes(m.senderId))
      .map((m) => ({ text: m.text, night: phaseRef.current === 'night' || m.timestamp < dayStartedAtRef.current, from: m.senderId }));
  };
  /** What I asked the pack to do with its ballots today. */
  const soloWish = () => packDayWish(soloPackLines(me.id), playersRef.current);
  /** What one packmate has itself said it will do today, less what my later order overrules. */
  const soloWord = (botId: string) =>
    packHeld(soloPackLines(botId, me.id).map((l) => ({ ...l, mine: l.from === botId })), playersRef.current);
  const soloLiving = () => playersRef.current.filter((p) => p.isAlive).map((p) => p.id);
  const soloPrey = () => {
    const pack = soloPack();
    return playersRef.current.filter((p) => p.isAlive && !pack.some((w) => w.id === p.id)).map((p) => p.id);
  };
  const lastBotLine = (channel: ChatChannel) =>
    [...messagesRef.current].reverse().find((m) => !m.isSystem && m.senderId !== me.id && channelOfMessage(m) === channel)?.text;
  /** A bot's pack line as it may be said: never a promise its cast ballot denies, not a third wolf on one name. */
  const soloPackSay = (botId: string, text: string): string => {
    const c = aiCtxRef.current;
    let said = packDayWish([{ text, night: phaseRef.current === 'night' }], playersRef.current, true);
    const ballot = phaseRef.current === 'day_voting' ? votesRef.current.find((v) => v.voterId === botId)?.targetId : undefined;
    if (ballot) return breaksWord(said, ballot) ? asTyped(botId, scriptedPackVoted(ballot === CAMPFIRE_ABSTAIN_ID ? null : plainName(playersRef.current.find((p) => p.id === ballot)?.name ?? '?'))[c.lang]) : text;
    // a bare "ok" to my order is said with the name, or as the refusal it is
    const order = phaseRef.current === 'night' || !bareAgreement(text, said) ? null : soloWish();
    const asked = order && playersRef.current.find((p) => p.id === (order.target ?? order.spare[0]));
    if (asked) {
      text = asTyped(botId, scriptedPackDayReply({ name: plainName(asked.name), spare: !order.target, agree: followsPack(botId, c.round, asked.id) })[c.lang]);
      said = packDayWish([{ text, night: false }], playersRef.current, true);
    }
    const named = playersRef.current.find((p) => p.id === said.target);
    if (!named) return text;
    const standing = soloPack().filter((p) => p.id !== botId && (votesRef.current.some((v) => v.voterId === p.id && v.targetId === named.id) || soloWord(p.id).target === named.id)).length;
    return keepsApart(botId, c.round, named.id, standing) ? asTyped(botId, apartLine(plainName(named.name))[c.lang]) : text;
  };
  const sayHidden = (channel: 'wolf' | 'ghost', bot: Player, line: string, id: string, own = false) => {
    // the brain's own words stand: nothing rewrites them to follow the pack
    const text = channel === 'wolf' && !(own && brainOn()) ? soloPackSay(bot.id, line) : line;
    const msg = {
      id,
      senderId: bot.id,
      senderName: channel === 'ghost' ? `👻 ${bot.name}` : bot.name,
      text,
      timestamp: Date.now(),
      ...(channel === 'ghost' ? { isGhost: true } : { isWolf: true }),
    };
    // the ref too: the next packmate's line is checked against this one before the next render
    messagesRef.current = [...messagesRef.current, msg];
    setMessages((prev) => [...prev, msg]);
  };
  // A pack bot whose ballot went against its word says so in the channel, once: the new line is its word.
  useEffect(() => {
    if (gameMode === 'online' || phase !== 'day_voting' || soloAiOn()) return;
    for (const bot of soloPack().filter((p) => p.isBot)) {
      const ballot = votes.find((v) => v.voterId === bot.id)?.targetId;
      const all = packDayWish(soloPackLines(bot.id), playersRef.current, true);
      if (!ballot || !breaksWord(all, ballot) || ballot === soloWish().target) continue;
      const named = playersRef.current.find((p) => p.id === ballot);
      sayHidden('wolf', bot, asTyped(bot.id, takeBackLine(named ? plainName(named.name) : null)[aiCtxRef.current.lang]), `bot_wolf_back_${round}_${bot.id}_${Date.now().toString(36)}`);
    }
  }, [votes, phase, gameMode]);
  const askHidden = async (channel: 'wolf' | 'ghost', bot: Player, replyN: number): Promise<string | undefined> => {
    const c = aiCtxRef.current;
    let view: BotAiView;
    if (channel === 'ghost') view = withHead(buildSoloGhostView({ ...factCtx(), lang: c.lang, round: c.round, bot, players: playersRef.current, messages: messagesRef.current, brain: aiBrainRef.current, mayorId: c.mayorId }));
    else {
      view = buildSoloView('chat', { ...factCtx(), lang: c.lang, round: c.round, bot, players: playersRef.current, messages: messagesRef.current, brain: aiBrainRef.current, mayorId: c.mayorId, phase: phaseRef.current === 'day_voting' || phaseRef.current === 'day_discussion' || phaseRef.current === 'night' ? phaseRef.current : undefined, votes: votesRef.current });
      if (phaseRef.current === 'day_voting') view.votes = votesRef.current.map((v) => ({ voter: v.voterId, target: v.targetId }));
      view.wolfChannel = true;
      // (a bot's own head reads the whole channel, as Online; the scripted prompts its last lines)
      view.wolfTalk = toWolfTalk(messagesRef.current, c.lang, brainOn() ? TALK_MAX : undefined);
      view = withHead(view);
    }
    let d = await askBot(view, replyN);
    // a bot's own head: one more try, then it keeps quiet. A stock line is for a table whose AI is off or spent
    if (!d && isBrainTurn(view) && soloAiOn()) d = await askBot(view, replyN);
    if (!d && isBrainTurn(view) && soloAiOn() && soloLeft()?.all !== 0) return '';
    if (d?.kind === 'chat' && d.book) mindOf(botMindsRef.current, bot.id).book = d.book;
    // a ballot it moved from the pack's channel, on its own say-so: only one already cast, a first one here would show
    // the Wolf voting ahead of the village (its own slot reads the pack's channel)
    if (channel === 'wolf' && d?.kind === 'chat' && d.vote && phaseRef.current === 'day_voting' && !isResolvingVoteRef.current && aiCtxRef.current.round === c.round && votesRef.current.some((v) => v.voterId === bot.id && v.targetId)) {
      const targetId = d.vote;
      botVoteSlotsRef.current.pending.delete(bot.id);
      aiVotesRef.current.byBot.set(bot.id, targetId);
      votesRef.current = [...votesRef.current.filter((v) => v.voterId !== bot.id), { voterId: bot.id, targetId }];
      setVotes((prev) => [...prev.filter((v) => v.voterId !== bot.id), { voterId: bot.id, targetId }]);
    }
    // no ready-made ghost talk while the AI is on
    if (!d && isGhostTurn(view) && soloAiOn()) return '';
    // '' is its own choice to say nothing, undefined a turn that failed
    return d?.kind === 'chat' ? (d.quiet ? '' : d[c.lang]) : undefined;
  };

  /** I spoke to the pack while the vote is open: pack bots that already voted against it think again. */
  const soloPackRethink = async (mid: number) => {
    // with the brain, the pack's own channel turn moves the ballot (askHidden)
    const live = () => matchInstanceIdRef.current === mid && phaseRef.current === 'day_voting' && !ownWords();
    for (const bot of soloPack().filter((p) => p.isBot)) {
      if (!live()) return;
      const c = aiCtxRef.current;
      const current = votesRef.current.find((v) => v.voterId === bot.id)?.targetId;
      if (!current) continue; // not voted yet: its own slot sees the wish
      const want = packBallot(bot.id, c.round, current, soloWish(), soloPrey(), votesRef.current, soloWord(bot.id), soloLiving());
      const rk = `${mid}:${c.round}:${bot.id}`;
      const last = revoteLastRef.current.get(rk);
      const tries = revoteCountRef.current.get(rk) ?? 0;
      if (want === current || tries >= 2 || (last && Date.now() - last.at < REVOTE_COOLDOWN_MS)) continue;
      revoteCountRef.current.set(rk, tries + 1);
      const target = want;
      if (!live()) return;
      const named = playersRef.current.find((p) => p.id === target && p.isAlive && p.id !== bot.id);
      if (target === current || (!named && target !== CAMPFIRE_ABSTAIN_ID)) continue;
      revoteLastRef.current.set(rk, { at: Date.now(), from: current, to: target });
      aiVotesRef.current.byBot.set(bot.id, target);
      setVotes((prev) => [...prev.filter((v) => v.voterId !== bot.id), { voterId: bot.id, targetId: target }]);
      if (soloAiOn()) continue; // the ballot moves, no ready-made word with it
      const say = asTyped(bot.id, packSwitchLine(named ? plainName(named.name) : null)[c.lang]);
      setMessages((prev) => [...prev, { id: `bot_pv_${Date.now()}_${bot.id}`, senderId: bot.id, senderName: bot.name, text: say, timestamp: Date.now() }]);
    }
  };

  // Solo: once a day a pack bot speaks first, when I can read it and the pack has not spoken yet.
  const packOpenedRef = useRef('');
  useEffect(() => {
    if (gameMode === 'online' || shellState !== 'playing' || (phase !== 'day_discussion' && phase !== 'day_voting')) return;
    const mid = matchInstanceIdRef.current;
    const key = `${mid}:${round}`;
    if (packOpenedRef.current === key || !canSeeWolfChat(chatMe)) return;
    packOpenedRef.current = key;
    replyLater(async () => {
      const id = `bot_wolfopen_${round}_`;
      const stale = () => matchInstanceIdRef.current !== mid || aiCtxRef.current.round !== round || (phaseRef.current !== 'day_discussion' && phaseRef.current !== 'day_voting');
      // Not twice (a resumed match keeps its lines), and not over words already said today.
      const spoken = () => messagesRef.current.some((m) => m.isWolf && (m.id.startsWith(id) || m.timestamp >= dayStartedAtRef.current));
      const bots = soloPack().filter((p) => p.isBot);
      if (stale() || spoken() || !bots.length || !soloPack().some((p) => p.id === me.id)) return;
      const bot = bots[Math.floor(Math.random() * bots.length)];
      const line = soloAiOn() ? await askHidden('wolf', bot, replyNth('wolf')) : asTyped(bot.id, scriptedPackOpener(lastBotLine('wolf'))[aiCtxRef.current.lang]);
      if (line && !stale() && !spoken()) sayHidden('wolf', bot, line, `${id}${bot.id}`);
    }, 6000 + Math.random() * 6000);
  }, [phase, round, shellState, gameMode]);

  // Solo: a living bot wolf or two answer the human wolf inside the pack channel.
  const triggerWolfPackReplies = useCallback(
    (text: string) => {
      if (gameMode === 'online' || phaseRef.current === 'game_over' || !canSeeWolfChat(chatMe)) return;
      const mid = matchInstanceIdRef.current;
      replyLane('wolf').push(`${mid}:${Date.now()}:${text}`, () => Promise.all([answerHidden('wolf', text, mid), soloPackRethink(mid)]));
    },
    [gameMode, me, packLocked]
  );

  // Solo: a Ghost channel quiet for a while hands one ghost the floor, once a round and again after I have talked.
  const ghostOpenedRef = useRef('');
  const lastGhostId = messages.reduce((id, m) => (m.isGhost ? m.id : id), '');
  useEffect(() => {
    if (gameMode === 'online' || shellState !== 'playing' || phase === 'game_over' || !canSeeGhostChat(chatMe)) return;
    const mid = matchInstanceIdRef.current;
    const mine = messagesRef.current.reduce((id, m) => (m.isGhost && m.senderId === chatMe.id ? m.id : id), '');
    const key = `${mid}:${round}:${mine}`;
    if (ghostOpenedRef.current === key) return;
    const timer = setTimeout(() => {
      const bots = playersRef.current.filter((p) => p.isBot && canSeeGhostChat(p));
      // ranks below everything: nearly spent, the ghosts say nothing of their own accord
      if (!soloAiOn() || !bots.length || (soloLeft()?.all ?? GHOST_SPARE + 1) <= GHOST_SPARE || matchInstanceIdRef.current !== mid) return;
      ghostOpenedRef.current = key;
      replyLane('ghost').push(key, async () => {
        const bot = bots[Math.floor(Math.random() * bots.length)];
        const line = await askHidden('ghost', bot, replyNth('ghost'));
        if (line && matchInstanceIdRef.current === mid) sayHidden('ghost', bot, line, `bot_ghostopen_${Date.now()}_${bot.id}`);
      });
    }, GHOST_QUIET_MS);
    return () => clearTimeout(timer);
  }, [lastGhostId, round, phase, gameMode, shellState, chatMe?.isAlive]);

  // Solo: dead bots (ghosts) answer the dead human inside the Ghost channel only.
  const triggerGhostReplies = useCallback(
    (text: string) => {
      if (gameMode === 'online' || !canSeeGhostChat(me)) return;
      const mid = matchInstanceIdRef.current;
      replyLane('ghost').push(`${mid}:${Date.now()}:${text}`, () => answerHidden('ghost', text, mid));
    },
    [gameMode, me]
  );

  const handleShareNotebookToChat = useCallback(() => {
    if (!me.isAlive && phase !== 'game_over') {
      setEventBanner(
        lang === 'vi'
          ? '🔒 Bạn đã chết thành Hồn Ma — Không thể gửi tin nhắn vào khung chat!'
          : '🔒 You are dead (Ghost) — Chat sending is locked!'
      );
      return;
    }
    const summaryText = formatNotebookShareSummary(notebook, players, lang);
    // A living wolf shares into the pack channel at night, and by day while the chat is on that tab.
    // At night the main room is closed for everyone else.
    const toPack = canSeeWolfChat(chatMe) && phase !== 'game_over' && (phase === 'night' || openChannel(chatTab, chatMe, phase) === 'wolf');
    if (phase === 'night' && !toPack) {
      setEventBanner(
        lang === 'vi'
          ? '🌙 Ban đêm không thể chia sẻ vào chat công khai.'
          : '🌙 You cannot share to public chat at night.'
      );
      return;
    }
    const nextMsg: ChatMessage = {
      id: `nb_share_${Date.now()}`,
      senderId: me.id,
      senderName: me.name,
      text: summaryText,
      timestamp: Date.now(),
      isGhost: false,
      ...(toPack ? { isWolf: true } : {}),
    };
    setMessages((prev) => [...prev, nextMsg]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, nextMsg);
    } else if (toPack) {
      triggerWolfPackReplies(summaryText);
    } else {
      triggerSmartBotRepliesToHuman(summaryText);
    }
    // Nothing on screen says a line went to the pack: people play side by side.
    if (!toPack) {
      setEventBanner(
        lang === 'vi'
          ? '📒 Đã gửi tóm tắt Nhật ký vào chat làng!'
          : '📒 Shared your Log summary to village chat!'
      );
    }
    setIsNotebookOpen(false);
    setActiveDrawer('chat');
  }, [
    phase,
    triggerWolfPackReplies,
    notebook,
    players,
    lang,
    me.id,
    me.name,
    me.isAlive,
    gameMode,
    roomId,
    triggerSmartBotRepliesToHuman,
  ]);

  const mergeOnlineChatMessages = useCallback(
    (incoming: RealtimeChatMessage[] | undefined, replaceExisting = false) => {
      if (!Array.isArray(incoming)) return;
      const lines: ChatMessage[] = incoming.filter((m) => m && m.id);
      setMessages((prev) => {
        const next = joinChat(prev, lines, (m) => landedChatRef.current(m));
        if (replaceExisting) return lines.slice().sort((a, b) => a.timestamp - b.timestamp);
        return next === prev ? prev : next.slice().sort((a, b) => a.timestamp - b.timestamp);
      });
    },
    []
  );

  /** "Done reading" for the open gate of this kind and day; a card or a sheet of another one says nothing. */
  const pressGate = (kind: 'start' | 'night' | 'talk', ofRound = onlineGateRef.current?.round) => {
    const g = onlineGateRef.current;
    if (g?.kind === kind && g.round === ofRound && g.mine === false) realtimeClient.sendGateReady(activeOnlineRoomCodeRef.current || roomId, kind, g.round);
  };

  const appliedKeyOf = (view: OnlinePlayerMatchView) =>
    appliedResultKey(activeOnlineRoomCodeRef.current || roomId, view.matchId, view.gameResult?.endedAt, currentUserRef.current.id);

  // Authoritatively reconcile client 3D state from a server-sanitized OnlinePlayerMatchView
  const applyOnlineMatchView = useCallback(
    (view: OnlinePlayerMatchView, serverNow?: number) => {
      const effectiveServerNow = typeof serverNow === 'number' ? serverNow : view.serverNow;
      // Each sample is true offset minus that message's latency, so the largest is the closest. This keeps every
      // machine's countdown on the same beat. ponytail: never decays; a mid-match device clock change needs a rejoin.
      const offsetSample = effectiveServerNow - Date.now();
      onlineClockOffsetRef.current = onlineClockOffsetRef.current
        ? Math.max(onlineClockOffsetRef.current, offsetSample)
        : offsetSample;
      // A device that comes back late (locked screen, dropped link, reload) says nothing: alone in the room, its voice
      // would tell whose turn it was. Judged by the server's clock, the same for every role.
      const late = Date.now() + onlineClockOffsetRef.current - view.phaseStartedAt > LATE_SOUND_MS;
      onlinePhaseEndsAtRef.current = view.phaseEndsAt;
      onlineStepCapSecRef.current =
        view.phase === 'night' && typeof view.currentNightStep?.humanDurationSec === 'number'
          ? view.currentNightStep.humanDurationSec
          : 0;

      const isRematch =
        lastOnlineMatchIdRef.current !== 0 && view.matchId !== lastOnlineMatchIdRef.current;
      if (isRematch) {
        // Whatever was open on the result screen would sit over the new role card. Unsent words for the village
        // (public) come along; words typed to the pack or the ghosts stay with their match.
        setIsNotebookOpen(false);
        setActiveDrawer('none');
        setShowRoleList(false);
        setChatDrafts((d) => carryDraft(d, d.match.replace(/[^:]*$/, String(view.matchId))));
        lastSeenAnnouncementKeyRef.current = '';
        lastSeenCinematicKeyRef.current = '';
        lastSeenGameOverMatchIdRef.current = 0;
        lastOnlineStepKeyRef.current = '';
        lastOnlinePhaseRef.current = null;
        onlineGateRef.current = null;
        notedSeerLooksRef.current.clear();
        processedOnlineCutscenesRef.current.clear();
        playedLocalCutscenesRef.current.clear();
        clearSkillCutscenes();
        setOnlineGhostNightState(null);
        setGmAnnouncement(null);
        setLastDawnAnnouncement(null);
        setNightDeathCinematic(null);
        setPendingDawnAfterDeath(null);
        setGameResult(null);
        setDeferredGameOver(null); // the previous match's result must not open over the new one
        setSuspectTags({});
        setNotebook(createInitialNotebook());
        setActivePropTool(null);
        setEmoteEvents([]);
        setThrownProps([]);
        setSeerInspectResult(null);
        setHasInspectedTonight(false);
        setSelectedTargetId(null);
        setSecondWolfTargetId(null);
        setGuardTargetTonightId(null);
        setHunterTargetTonightId(undefined);
        setSeerTargetTonightId(null);
        setWitchHealTargetTonightId(null);
        setWitchPoisonTargetId(null);
        setCupidLovers(null);
        setDoppelgangerTargetId(null);
        setShellState('playing');
        // No bell here: night 1 rings it when its first step is called, as in any match.
      }
      lastOnlineMatchIdRef.current = view.matchId;

      setOnlineMatchView(view);
      setTimerSeconds(
        view.phaseEndsAt
          ? capOnlineCountdown(
              Math.max(0, Math.ceil((view.phaseEndsAt - effectiveServerNow) / 1000)),
              onlineStepCapSecRef.current
            )
          : 0
      );

      // Public sounds play a fixed beat after the server's send time, so a slower delivery does not shift them.
      const beatMs = Math.min(450, Math.max(0, effectiveServerNow + 450 - (Date.now() + onlineClockOffsetRef.current)));
      const onBeat = (play: () => void) => void (late || window.setTimeout(play, beatMs));

      const myId = currentUserRef.current.id;
      const myCosmetics = avatarConfigRef.current;
      const syncedPlayers: Player[] = view.players.map((p) =>
        p.id === myId ? { ...p, hat: myCosmetics.hat, cloakColor: myCosmetics.cloakColor } : p
      );
      setPlayers(syncedPlayers);
      const viewer = syncedPlayers.find((p) => p.id === myId) || syncedPlayers[0];

      const prevGate = onlineGateRef.current;
      onlineGateRef.current = view.gate ? { kind: view.gate.kind, mine: view.gate.mine, round: view.round } : null;
      // The gate opened: whatever it was holding folds away, read or not.
      if (prevGate && !view.gate) {
        if (prevGate.kind !== 'talk') {
          // The night began.
          setGmAnnouncement((a) => (a?.kind === 'dusk' && a.id !== deathNewsIdRef.current ? null : a));
          setShowMyRoleModal(false);
          setIsRoleCardInitialOpen(false);
        } else if (prevGate.mine !== null) {
          // The talk began: the morning news too, also one still waiting behind a death film.
          setGmAnnouncement((a) => (a?.kind === 'dawn' && a.id !== deathNewsIdRef.current ? null : a));
          setPendingDawnAfterDeath(null);
        }
      }

      // Reliably open Role Card once per authoritative Online match start or rematch
      if (
        view.phase !== 'game_over' &&
        viewer?.roleId &&
        view.matchId !== lastRoleCardMatchIdRef.current &&
        (isRematch || (view.round === 1 && view.phase === 'night' && lastRoleCardMatchIdRef.current === 0))
      ) {
        lastRoleCardMatchIdRef.current = view.matchId;
        // Reloaded after pressing on: the card was read, the waiting screen is the right one.
        if (view.gate?.mine !== true) {
          setIsRoleCardInitialOpen(true);
          setShowMyRoleModal(true);
        }
      }

      const prevPhase = lastOnlinePhaseRef.current;
      const phaseChanged = prevPhase !== null && prevPhase !== view.phase;
      lastOnlinePhaseRef.current = view.phase;
      // As the server does (clearLivingPoses): a walker of yesterday is back on their stool, with no pose to say so.
      if (phaseChanged && (view.phase === 'night' || view.phase === 'day_discussion')) {
        for (const p of view.players) if (p.isAlive) delete remotePlayerPosesRef.current[p.id];
      }
      if (phaseChanged && view.phase === 'night') {
        processedOnlineCutscenesRef.current.clear();
        playedLocalCutscenesRef.current.clear();
      }

      const nextGhostNightState =
        !viewer?.isAlive && view.phase === 'night'
          ? view.ghostNightState ?? null
          : null;
      setOnlineGhostNightState(nextGhostNightState);
      if (nextGhostNightState?.skillCutscenes && nextGhostNightState.skillCutscenes.length > 0) {
        const unseen = nextGhostNightState.skillCutscenes.filter(
          (ev) => ev && ev.id && !processedOnlineCutscenesRef.current.has(ev.id)
        );
        if (unseen.length > 0) {
          unseen.forEach((ev) => processedOnlineCutscenesRef.current.add(ev.id));
          enqueueSkillCutscenes(unseen);
        }
      }

      setPhase(view.phase);
      setRound(view.round);
      setMayorId(view.mayorId);
      setElderSealActive(view.elderSealActive);
      setWolfPupFrenzy(view.wolfPupFrenzy);
      setNightStepIndex(view.nightStepIndex);
      setVotes(view.votes);
      const myVote = view.votes.find((v) => v.voterId === myId);
      setHasVoted(Boolean(myVote));

      const onlineStepKey = `${view.matchId}:${view.round}:${view.phase}:${view.nightStepIndex}:${
        view.currentNightStep?.key ?? ''
      }`;
      const stepChanged = lastOnlineStepKeyRef.current !== onlineStepKey;
      lastOnlineStepKeyRef.current = onlineStepKey;

      if (stepChanged) {
        setIsSeerInspectPending(false);
        if (view.phase !== 'night') {
          setTonightWolfVictimId(null);
          setSecondWolfTargetId(null);
          setGuardTargetTonightId(null);
          setHunterTargetTonightId(undefined);
          setWitchHealTargetTonightId(null);
          setWitchPoisonTargetId(null);
          setSeerTargetTonightId(null);
          setDoppelgangerTargetId(null);
        }
        if (view.phase === 'night' || view.phase === 'day_voting') {
          setActivePropTool(null);
          setActiveToolPopover('none');
        }
      }

      const sel = view.myNightSelection || {};
      if (view.phase === 'night' && !stepChanged && Date.now() < pendingNightPickUntilRef.current) {
        // keep the local pick; a stale view must not overwrite it
      } else if (view.phase === 'night') {
        if (viewer?.roleId === 'werewolf' || viewer?.roleId === 'wolf_pup') {
          setTonightWolfVictimId(sel.targetId ?? null);
          setSecondWolfTargetId(sel.secondTargetId ?? null);
          setSelectedTargetId(sel.targetId ?? null);
        } else if (viewer?.roleId === 'bodyguard') {
          setGuardTargetTonightId(sel.targetId ?? null);
          setSelectedTargetId(sel.targetId ?? null);
        } else if (viewer?.roleId === 'hunter') {
          setHunterTargetTonightId(sel.targetId ?? null);
          setSelectedTargetId(sel.targetId ?? null);
        } else if (viewer?.roleId === 'witch') {
          setWitchHealTargetTonightId(sel.witchHealTargetId ?? null);
          setWitchPoisonTargetId(sel.witchPoisonTargetId ?? null);
          setSelectedTargetId(sel.witchPoisonTargetId ?? null);
        } else if (viewer?.roleId === 'doppelganger') {
          setDoppelgangerTargetId(sel.doppelgangerTargetId ?? null);
          setSelectedTargetId(sel.doppelgangerTargetId ?? null);
        } else if (viewer?.roleId === 'cupid') {
          if (sel.cupidLovers) {
            setCupidLovers(sel.cupidLovers);
            setSelectedTargetId(sel.cupidLovers[0]);
          } else if (stepChanged || view.round > 1) {
            setCupidLovers(null);
            setSelectedTargetId(null);
          }
        } else if (viewer?.roleId === 'seer') {
          if (view.mySeerInspection && view.mySeerInspection.round === view.round) {
            setHasInspectedTonight(true);
            setIsSeerInspectPending(false);
            setSeerTargetTonightId(view.mySeerInspection.playerId);
            setSelectedTargetId(view.mySeerInspection.playerId);
          } else {
            setHasInspectedTonight(false);
            // A view without the look (a failed send, a refusal): the server does not have it, so let them press again.
            setIsSeerInspectPending(false);
            if (sel.targetId) {
              setSeerTargetTonightId(sel.targetId);
              setSelectedTargetId(sel.targetId);
            } else if (stepChanged) {
              setSeerTargetTonightId(null);
              setSelectedTargetId(null);
            }
          }
        } else if (stepChanged) {
          setSelectedTargetId(null);
        }
      } else if (view.phase === 'day_voting') {
        setSelectedTargetId(myVote ? myVote.targetId : null);
      } else if (stepChanged) {
        setSelectedTargetId(null);
      }

      if (view.phase !== 'night' || view.round > 1) {
        const loverPlayer = syncedPlayers.find((p) => Boolean(p.loverId));
        if (loverPlayer && loverPlayer.loverId) {
          setCupidLovers([loverPlayer.id, loverPlayer.loverId]);
        } else if (view.round === 1 && !sel.cupidLovers) {
          setCupidLovers(null);
        }
      }

      const curLang = langRef.current;
      const curT = UI_TEXT[curLang];

      const lookNow = view.mySeerInspection?.round === view.round ? view.mySeerInspection : null;
      const seerText = (name: string, isWolf: boolean) =>
        `${name}: ${isWolf ? `🐺 ${ROLES.werewolf.name[curLang]}` : `🛡️ ${ROLES.villager.name[curLang]}`}`;
      const tagSeen = (id: string, isWolf: boolean) =>
        setSuspectTags((prev) => {
          const nextTag = isWolf ? 'wolf_suspect' : 'trusted';
          return prev[id] === nextTag ? prev : { ...prev, [id]: nextTag };
        });
      // All looks of this seat, so that coming back after nights away shows what the bot saw on each of them.
      for (const look of view.mySeerLog ?? (lookNow ? [lookNow] : [])) {
        const inspected = syncedPlayers.find((p) => p.id === look.playerId);
        const seerNbKey = `${view.matchId}:${look.round}:${look.playerId}`;
        if (!inspected || notedSeerLooksRef.current.has(seerNbKey)) continue;
        notedSeerLooksRef.current.add(seerNbKey);
        const isWolf = look.isWerewolf;
        tagSeen(inspected.id, isWolf);
        setNotebook((prevNb) => {
          const withEntry = updateNotebookPlayerEntry(prevNb, inspected.id, {
            trust: isWolf ? 'wolf_lock' : 'trusted',
            // "not a wolf" is all a look says: no role is guessed for them
            guessedRole: isWolf ? 'werewolf' : 'unknown',
          });
          return appendNotebookTimelineEvent(withEntry, {
            round: look.round,
            phaseLabel: curLang === 'vi' ? `Đêm ${look.round}` : `Night ${look.round}`,
            text: `🔮 ${isWolf ? seerText(inspected.name, true) : HUD[curLang].notWolf(inspected.name)}`,
            tone: 'clue',
          });
        });
        const seerCutsceneKey = `online_seer_${seerNbKey}`;
        if (look.round === view.round && viewer?.isAlive && !processedOnlineCutscenesRef.current.has(seerCutsceneKey)) {
          processedOnlineCutscenesRef.current.add(seerCutsceneKey);
          enqueueSkillCutscenes([
            {
              id: seerCutsceneKey,
              kind: 'seer',
              actorIds: [viewer.id],
              primaryTargetId: inspected.id,
              seerIsWolf: isWolf,
              durationMs: 2200,
              label: curLang === 'vi' ? '🔮 Tiên Tri Soi Bài' : '🔮 Seer Divination',
            },
          ]);
        }
      }

      if (lookNow) {
        const inspected = syncedPlayers.find((p) => p.id === lookNow.playerId);
        if (inspected) {
          setSeerInspectResult(seerText(inspected.name, lookNow.isWerewolf));
          tagSeen(inspected.id, lookNow.isWerewolf);
        }
      } else if (stepChanged || view.phase !== 'night') {
        setSeerInspectResult(null);
      }

      if (stepChanged) {
        if (view.phase === 'night' && view.currentNightStep) {
          // Step 0 opens every night, also for a device that reloaded or was away all day; later steps knock.
          const nightFalls = view.nightStepIndex === 0;
          const calledRole = view.currentNightStep.roleId;
          onBeat(() => {
            if (nightFalls) sound.playNightBell();
            else sound.playNightStepEnd();
            triggerNightRoleCallout(calledRole);
          });
          setEventBanner(
            view.isMyNightTurn
              ? `${view.currentNightStep.gmNarration[curLang]} · ${view.currentNightStep.playerInstruction[curLang]}`
              : view.currentNightStep.gmNarration[curLang]
          );
        } else if (view.phase === 'day_discussion') {
          setEventBanner(
            view.announcement?.dayBarSummary
              ? `☀️ ${curT.dayDiscussTitle(view.round)}: ${view.announcement.dayBarSummary}`
              : `${curT.dayDiscussTitle(view.round)} · ${curT.funPropsLabel}`
          );
        } else if (view.phase === 'hunter_revenge') {
          if (phaseChanged) onBeat(() => sound.playPhaseMo());
        } else if (view.phase === 'day_voting') {
          if (phaseChanged) {
            onBeat(() => sound.playVoteDrum());
          }
          setEventBanner(
            curLang === 'vi'
              ? `⚖️ ${curT.dayVoteTitle(view.round)} — Chọn 1 người hoặc bấm Lửa Trại để bỏ phiếu trắng!`
              : `⚖️ ${curT.dayVoteTitle(view.round)}`
          );
        }
      }

      // Back too late for the dawn (background tab, reload): the day is running, so no film and no poster. Judged by the
      // server's clock and the same on every machine, whatever its role. The news stays in the notebook and chat.
      const dawn = view.announcement?.kind === 'dawn' ? view.announcement : null;
      // Not late while the talk gate still waits for this player, however long ago the dawn was.
      const owed = view.gate?.mine === false;
      const readUntil = dawn && view.phase !== 'day_voting' && !owed ? view.phaseStartedAt + dawnGraceMs(dawn.victims.length) : 0;
      const lateDawn = Boolean(dawn) && !owed && (view.phase === 'day_voting' || Date.now() + onlineClockOffsetRef.current > readUntil);
      dawnReadUntilRef.current = readUntil;

      // A match that ended at dawn/dusk keeps its final film + announcement; the result screen waits for them.
      let gameOverAlreadyShown = false;
      try {
        gameOverAlreadyShown = isResultApplied((k) => localStorage.getItem(k), activeOnlineRoomCodeRef.current || roomId, view.matchId, view.gameResult?.endedAt, currentUserRef.current.id);
      } catch {
        // ignore
      }
      const keepEndFilm =
        view.phase === 'game_over' &&
        Boolean(view.announcement || view.deathCinematic) &&
        !lateDawn &&
        !gameOverAlreadyShown &&
        gameOverFilmDoneRef.current !== view.matchId;
      if (view.phase !== 'day_discussion' && !keepEndFilm) {
        setNightDeathCinematic(null);
        setPendingDawnAfterDeath(null);
      }
      setGmAnnouncement((prev) => {
        if (!prev) return null;
        if (keepEndFilm || prev.id === deathNewsIdRef.current) return prev;
        if (prev.kind === 'dawn' && view.phase !== 'day_discussion') return null;
        if (prev.kind === 'dusk' && view.gate?.kind !== 'night' && (view.phase === 'day_discussion' || view.phase === 'day_voting')) {
          return null;
        }
        return prev;
      });

      const annKey = view.announcement
        ? `${view.matchId}:${view.announcement.round}:${view.announcement.kind}:${view.announcement.headline}`
        : '';
      const cinKey = view.deathCinematic
        ? `${view.matchId}:${view.round}:${view.deathCinematic.causeType}:${view.deathCinematic.victimName}`
        : '';
      const isNewCinematic = Boolean(cinKey && cinKey !== lastSeenCinematicKeyRef.current);
      const isNewAnnouncement = Boolean(annKey && annKey !== lastSeenAnnouncementKeyRef.current);
      // A page that has just loaded into the night saw this verdict before the reload: no poster, falling puppet or
      // sound over its turn, only the notebook line. By day and at the end the poster still opens.
      const oldVerdict = prevPhase === null && view.phase === 'night' && view.announcement?.kind === 'dusk';
      // The table heard the dusk at the night gate, before step 0: whoever first meets it in the night was away, and only
      // gets the poster. A ghost at step 0 still hears it: with nobody alive to wait for, news and night come together.
      const toldBefore = view.phase === 'night' && (view.nightStepIndex > 0 || Boolean(viewer?.isAlive));
      // Reloaded behind a gate after pressing on: the news was read, only the waiting button comes back.
      const readAlready = prevPhase === null && view.gate?.mine === true;

      if (view.announcement?.kind === 'dawn') {
        setLastDawnAnnouncement(view.announcement);
      }

      const appendAnnouncementToNotebook = (ann: NonNullable<typeof view.announcement>) => {
        setNotebook((prevNb) => appendNotebookTimelineEvent(prevNb, announcementTimelineEvent(ann, curLang)));
        // A poster can close by itself or be skipped: what it told only me stays readable.
        const note = ann.privateNotice;
        if (note) {
          setNotebook((prevNb) => appendNotebookTimelineEvent(prevNb, { ...announcementTimelineEvent(ann, curLang), text: note, tone: 'info', detail: undefined }));
        }
      };

      if (isNewCinematic && view.deathCinematic) {
        lastSeenCinematicKeyRef.current = cinKey;
        if (!lateDawn && !readAlready) setNightDeathCinematic(view.deathCinematic);
        if (isNewAnnouncement && view.announcement) {
          lastSeenAnnouncementKeyRef.current = annKey;
          // Same moment as machines without a film; the cause of death is never audible.
          const ann = view.announcement;
          if (!lateDawn && !readAlready) {
            setPendingDawnAfterDeath(ann);
            if (!toldBefore) onBeat(() =>
              sound.playGMAnnouncement(ann.kind, ann.victims.length > 0, ann.spokenNarration, curLang, ann.victims)
            );
            if (view.deathCinematic.mode === 'victim_death' && !late && !toldBefore) sound.playGhostWail(7.6);
          }
          appendAnnouncementToNotebook(ann);
        }
      } else if (isNewAnnouncement && view.announcement) {
        lastSeenAnnouncementKeyRef.current = annKey;
        const ann = view.announcement;
        if (!oldVerdict && !lateDawn && !readAlready) {
          setGmAnnouncement(ann);
          if (!toldBefore) onBeat(() =>
            sound.playGMAnnouncement(ann.kind, ann.victims.length > 0, ann.spokenNarration, curLang, ann.victims)
          );
        }
        appendAnnouncementToNotebook(ann);
      }

      if (
        view.phase === 'game_over' &&
        view.gameResult &&
        lastSeenGameOverMatchIdRef.current !== view.matchId &&
        keepEndFilm
      ) {
        setDeferredGameOver({ view, serverNow });
      } else if (
        view.phase === 'game_over' &&
        view.gameResult &&
        lastSeenGameOverMatchIdRef.current !== view.matchId
      ) {
        lastSeenGameOverMatchIdRef.current = view.matchId;
        // once per match+room, persisted so a reload on game-over cannot re-apply ELO/history
        const appliedKey = appliedKeyOf(view);
        let alreadyApplied = false;
        try {
          alreadyApplied = isResultApplied((k) => localStorage.getItem(k), activeOnlineRoomCodeRef.current || roomId, view.matchId, view.gameResult?.endedAt, currentUserRef.current.id);
          localStorage.setItem(appliedKey, '1');
        } catch {
          // ignore
        }
        const { winner, myWon } = view.gameResult;
        // a reloaded result screen neither replays the farewell nor the fanfare's wait
        startResult(!alreadyApplied && syncedPlayers.some((p) => !p.isAlive), () => {
          if (winner === 'draw' || view.gameResult!.myCovered) sound.playGavel(); // nobody's win or loss
          else if (myWon) sound.playVictory();
          else sound.playDefeat();
          if (myWon) confetti(VICTORY_CONFETTI);
        });

        const eloDelta = view.gameResult.myEloDelta;
        const userNow = currentUserRef.current;
        const updatedUser: UserProfileData = alreadyApplied ? userNow : countOnlineResult(userNow, view.gameResult);
        if (!alreadyApplied) {
          setCurrentUser(updatedUser);
          try {
            localStorage.setItem('werewolf_user', JSON.stringify(updatedUser));
          } catch {
            // ignore
          }
        }

        // Server already applied authoritative ELO updates — do not double-POST /api/accounts/update
        setGmAnnouncement(null);
        setNightDeathCinematic(null);
        setPendingDawnAfterDeath(null);
        setGameResult({
          winner: view.gameResult.winner,
          reason: view.gameResult.reason,
          rounds: view.gameResult.rounds,
          eloDelta,
          eloNote: 'online',
          won: view.gameResult.myWon,
          covered: view.gameResult.myCovered,
          survivors: view.gameResult.survivors,
        });
        setEventBanner(view.gameResult.reason);
        setShellState('gameover');

        if (!alreadyApplied) addMatchHistory({
          id: `match_onl_${view.matchId}_${Date.now()}`,
          roomId: activeOnlineRoomCodeRef.current || roomId,
          date: new Date().toISOString(),
          winner: view.gameResult.winner as any,
          rounds: view.gameResult.rounds,
          playersCount: syncedPlayers.length,
          mvp: userNow.name,
          ownerId: userNow.id,
          endedAt: view.gameResult.endedAt,
          ...(view.gameResult.myCovered ? { covered: true } : {}),
          roster: syncedPlayers.map((p) => ({
            name: p.name,
            roleId: p.roleId,
            isAlive: p.isAlive,
          })),
        });
      }
    },
    [roomId, triggerNightRoleCallout, clearSkillCutscenes, enqueueSkillCutscenes]
  );

  // Online: open the result screen once the last night's death film / announcement has been dismissed.
  useEffect(() => {
    if (!deferredGameOver || gmAnnouncement || nightDeathCinematic || pendingDawnAfterDeath) return;
    const { view, serverNow } = deferredGameOver;
    gameOverFilmDoneRef.current = view.matchId;
    setDeferredGameOver(null);
    applyOnlineMatchView(view, serverNow);
  }, [deferredGameOver, gmAnnouncement, nightDeathCinematic, pendingDawnAfterDeath, applyOnlineMatchView]);

  // The result must be seen: a chat or notebook left open would cover it. A half-typed line stays in `chatInput`.
  useEffect(() => {
    if (shellState !== 'gameover') return;
    setActiveDrawer('none');
    setIsNotebookOpen(false);
  }, [shellState]);

  // The table stopped waiting for this player: the first touch or key says they are back.
  // Not in the night itself: the server ignores it there.
  const awayHeard = Boolean(onlineMatchView?.idle && (onlineMatchView.phase !== 'night' || onlineMatchView.gate));
  useEffect(() => {
    if (!awayHeard) return;
    let sent = 0;
    const back = () => {
      if (Date.now() - sent < 1000) return;
      sent = Date.now();
      realtimeClient.sendHere(activeOnlineRoomCodeRef.current || roomId);
    };
    window.addEventListener('pointerdown', back, true);
    window.addEventListener('keydown', back, true);
    return () => {
      window.removeEventListener('pointerdown', back, true);
      window.removeEventListener('keydown', back, true);
    };
  }, [awayHeard, roomId]);

  // Dead, and the board that said how never reached this player (away, reload, hidden page): put it up, once, as
  // soon as they look and nothing else is up. `looking` is state so this runs after the dawn's late check below.
  // ponytail: once per device; another phone or cleared storage shows it again.
  const [looking, setLooking] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setLooking(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  const deathNews = gameMode === 'online' && shellState !== 'title' ? onlineMatchView?.myDeathNews : undefined;
  useEffect(() => {
    if (!deathNews || !looking || nightDeathCinematic || pendingDawnAfterDeath) return;
    // Another board is up: it waits its turn. This very one, from the normal flow, counts as told.
    const sameBoard = gmAnnouncement?.kind === deathNews.kind && gmAnnouncement.round === deathNews.round;
    if (gmAnnouncement && !sameBoard) return;
    const seenKey = `werewolf_death_news_${onlineMatchView!.matchId}_${currentUser.id}`;
    try {
      if (localStorage.getItem(seenKey) === '1') return;
      localStorage.setItem(seenKey, '1');
    } catch {
      // ignore
    }
    if (sameBoard) return;
    deathNewsIdRef.current = deathNews.id;
    setGmAnnouncement(deathNews);
  }, [deathNews?.id, looking, gmAnnouncement, nightDeathCinematic, pendingDawnAfterDeath]);

  // Back from a background tab after the dawn's reading time: the same as arriving late (see applyOnlineMatchView).
  useEffect(() => {
    const onBack = () => {
      if (document.hidden || !dawnReadUntilRef.current || Date.now() + onlineClockOffsetRef.current <= dawnReadUntilRef.current) return;
      setNightDeathCinematic(null);
      setPendingDawnAfterDeath(null);
      setGmAnnouncement((a) => (a?.kind === 'dawn' && a.id !== deathNewsIdRef.current ? null : a));
    };
    document.addEventListener('visibilitychange', onBack);
    return () => document.removeEventListener('visibilitychange', onBack);
  }, []);

  // Clean reset of match-scoped UI overlays, popovers, pointer lock & movement (BUG-19)
  const resetMatchUiState = useCallback((rematch = false) => {
    setShowRoleList(false);
    setShowOnboardingTour(false);
    setIsNotebookOpen(false);
    setShowMyRoleModal(false);
    setIsRoleCardInitialOpen(false);
    setActiveDrawer('none');
    setActiveToolPopover('none');
    setActivePropTool(null);
    setFreeLook360(false);
    if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    setChatDrafts((d) => (rematch ? carryDraft(d, d.match) : NO_DRAFTS));
    setGmAnnouncement(null);
    setNightDeathCinematic(null);
    setPendingDawnAfterDeath(null);
    dawnReadUntilRef.current = 0;
    onlineGateRef.current = null;
    setDeferredGameOver(null);
    setActionWarningToast(null);
    setIsSeerInspectPending(false);
    isResolvingVoteRef.current = false;
    setPendingSoloFinish(null);
    // Stamp first, then state: a callback firing before the next render must already see the old match as gone.
    matchInstanceIdRef.current += 1;
    setMatchInstanceId((m) => m + 1);
    nightAiTokenRef.current = '';
    sound.dropMatchSounds();
    clearScheduledBotChats();
    replyLanesRef.current = {}; // an answer still owed to the old match must not hold up the new one
    replyCountRef.current.clear();
    clearSkillCutscenes();
    processedOnlineCutscenesRef.current.clear();
    playedLocalCutscenesRef.current.clear();
    setOnlineGhostNightState(null);
    remotePlayerPosesRef.current = {};
    setMoveVector({ x: 0, z: 0 });
    setFpvLookTurnRate(0);
    setGhostVerticalRate(0);
  }, [clearScheduledBotChats, clearSkillCutscenes]);

  const dropRoomNews = () => setRoomStatusNotice((n) => (n?.ofRoom ? null : n));

  /** Everything "Leave match" does. A Solo match keeps its snapshot, so Home still offers to resume it. */
  const leaveMatch = () => {
    if (gameMode === 'online' && roomId) {
      leftRoomCodeRef.current = activeOnlineRoomCodeRef.current || roomId;
      realtimeClient.leaveRoom(roomId, currentUser.id);
      setActiveOnlineRoomCode(null);
      setOnlineMatchView(null);
      dropRoomNews();
    }
    resetMatchUiState();
    setLobbyResetKey((k) => k + 1);
    setShellState('title');
  };

  /** From an invite or the friends list: get into that room, giving up the match on screen only once it takes us. */
  const joinRoomByCode = async (code: string) => {
    if (shellState !== 'title') {
      if (gameMode === 'online' && code === (activeOnlineRoomCodeRef.current || roomId)) return;
      const refused = await reserveSeat(
        {
          code,
          user: { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar, elo: currentUser.elo },
          createIfMissing: false,
          authToken: authToken || undefined,
          avatarConfig: { hat: avatarConfig.hat, cloakColor: avatarConfig.cloakColor },
          lang,
        },
        tr(lang, { vi: 'Không vào được phòng, bạn vẫn ở ván này.', en: 'Could not join the room, you are still in this match.' })
      );
      if (refused) return setRoomStatusNotice({ tone: 'closed', text: refused });
      leaveMatch();
      if (gameMode === 'ai_practice') setSavedMatchSnapshot(loadSavedAIMatchSnapshot());
    }
    // These sheets sit above the lobby: left open, the room just joined is hidden behind them.
    setShowFriendsModal(false);
    setShowProfileModal(false);
    setShowAvatarLocker(false);
    setIsMicOn(false); // joining that room leaves this one before roomId changes
    setLobbyJoinCode(code);
    setLobbyModalState({ isOpen: true, mode: 'online' });
  };

  const joinLinkFlow = useJoinLink({
    lang,
    roomHere: () => activeOnlineRoomCodeRef.current || lobbyRoomCode,
    restoring: restoreRoomCode,
    join: (code) => void joinRoomByCode(code),
    say: (text, action, ask) => setRoomStatusNotice(text === null ? null : { tone: 'host', text, action, ask }),
  });

  // Ensure Cupid & pre-simulated human lovers get accurate Dawn private notices (BUG-07)
  const enrichDawnCupidNotices = useCallback(
    (
      announcement: GMAnnouncementData,
      effectivePlayers: Player[],
      humanId: string,
      resolvedLovers: [string, string] | null,
      curRound: number,
      curLang: Language
    ): GMAnnouncementData => {
      if (curRound !== 1) return announcement;
      const afterMe = effectivePlayers.find((p) => p.id === humanId);
      if (!afterMe || !afterMe.isAlive) return announcement;
      const extraNotices: string[] = [];
      if (drewThePair(afterMe) && resolvedLovers && resolvedLovers[0] && resolvedLovers[1]) {
        const idx1 = effectivePlayers.findIndex((p) => p.id === resolvedLovers[0]);
        const idx2 = effectivePlayers.findIndex((p) => p.id === resolvedLovers[1]);
        if (idx1 >= 0 && idx2 >= 0) {
          const p1 = effectivePlayers[idx1];
          const p2 = effectivePlayers[idx2];
          extraNotices.push(
            tr(curLang, {
              vi: `💘 Mật báo Quản Trò: Bạn đã ghép đôi ${p1.name} (#${idx1 + 1}) và ${p2.name} (#${idx2 + 1}) thành Tình Nhân sinh tử!`,
              en: `💘 Secret GM note: You linked ${p1.name} (#${idx1 + 1}) and ${p2.name} (#${idx2 + 1}) as star-crossed Lovers!`,
            })
          );
        }
      } else if (
        !drewThePair(afterMe) &&
        afterMe.loverId &&
        !(announcement.privateNotice || '').includes('💘')
      ) {
        const partnerIdx = effectivePlayers.findIndex((p) => p.id === afterMe.loverId);
        if (partnerIdx >= 0) {
          const partner = effectivePlayers[partnerIdx];
          extraNotices.push(
            tr(curLang, {
              vi: `💘 Mật báo Quản Trò: Đêm qua mũi tên Cupid đã ghép đôi bạn với ${partner.name} (#${partnerIdx + 1}). Hai bạn cùng sống, cùng chết!`,
              en: `💘 Secret GM note: Cupid bound you as Lovers with ${partner.name} (#${partnerIdx + 1}). You live and die together!`,
            })
          );
        }
      }
      if (extraNotices.length === 0) return announcement;
      const merged = announcement.privateNotice
        ? `${announcement.privateNotice}\n${extraNotices.join('\n')}`
        : extraNotices.join('\n');
      return { ...announcement, privateNotice: merged };
    },
    []
  );

  // Start / Restart a 3D Match (Supports Online Room with exact participants & server-assigned roles, or AI Practice)
  const handleStartMatch = useCallback(
    (
      customCount?: number,
      forcedRole?: RoleId | 'random',
      modeOverride?: GameMode,
      customRoomId?: string,
      customParticipants?: LobbyParticipant[],
      serverMatchRoles?: Record<string, RoleId>,
      serverTimerConfig?: RealtimeTimerConfig,
      autoOpenRoleCard = false,
      initialMatchView?: OnlinePlayerMatchView,
      initialServerNow?: number,
      initialChatMessages?: RealtimeChatMessage[],
      // The tutorial deals from its own small role set (the saved role pool is left alone).
      tutorialRoles?: readonly RoleId[]
    ) => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      const nextMode = modeOverride || gameMode;
      setGameMode(nextMode);
      // A new Solo match always re-reads the admin switch (never a cached answer from the title screen).
      if (nextMode !== 'online') void refreshSoloAi(true);
      const count =
        customParticipants && customParticipants.length >= 4
          ? customParticipants.length
          : customCount || villageSize || 8;
      // An online room's head count is not the Solo preference the title screen keeps.
      if (nextMode !== 'online') setVillageSize(count);
      const effectiveRoomCode = customRoomId || roomId;
      if (customRoomId) setRoomId(customRoomId);

      if (serverTimerConfig) {
        setTimerConfig((prev) => ({
          ...prev,
          nightActionSec: serverTimerConfig.nightActionSec,
          dayDiscussSec: serverTimerConfig.dayDiscussSec,
          dayVoteSec: serverTimerConfig.dayVoteSec,
        }));
      }

      if (nextMode === 'online') {
        leftRoomCodeRef.current = null;
        setRestoreRoomCode(null); // answered: a lobby opened later must not treat it as still being fetched back
        setActiveOnlineRoomCode(effectiveRoomCode);
        onlineClockOffsetRef.current = 0;
        onlinePhaseEndsAtRef.current = 0;
        lastOnlineMatchIdRef.current = 0;
        // matchId restarts at 1 in every room, so per-match markers from the previous room would swallow this one's ending.
        gameOverFilmDoneRef.current = 0;
        lastSeenGameOverMatchIdRef.current = 0;
        lastRoleCardMatchIdRef.current = 0;
        lastOnlinePhaseRef.current = null;
        lastOnlineStepKeyRef.current = '';
        lastSeenAnnouncementKeyRef.current = '';
        lastSeenCinematicKeyRef.current = '';
        lastSeenGameOverMatchIdRef.current = 0;
        notedSeerLooksRef.current.clear();
        setOnlineMatchView(null);
        // The match can start while the waiting room is folded: close whatever was opened on Home.
        setShowFriendsModal(false);
        setShowProfileModal(false);
        setShowOnboardingTour(false);
        setShowAvatarLocker(false);
        setShowRoleList(false);
        setIsNotebookOpen(false);
        setActiveDrawer('none');
      } else {
        setActiveOnlineRoomCode(null);
        lastReceivedMatchStateRef.current = null;
        setOnlineMatchView(null);
      }

      const roleChoice = forcedRole ?? preferredRole;
      // shortcut: preferredRole/storyline may add a role outside rolePool (explicit choice wins)
      setTutorialTips(Boolean(tutorialRoles));
      const deck =
        nextMode === 'online' || tutorialRoles
          ? assignPreferredRoleToDeck(generateBalancedRoster(count, undefined, Math.random, tutorialRoles ?? rolePool), roleChoice)
          : dealSoloDeck(count, roleChoice, preferredStoryline, rolePool);

      const rawPlayers: Player[] =
        customParticipants && customParticipants.length >= 4
          ? customParticipants.map((part, idx) => {
              const botLook = getBotCosmetics(idx);
              const isSelf = part.id === currentUser.id;
              const assignedRole =
                nextMode === 'online'
                  ? serverMatchRoles?.[part.id] || 'villager'
                  : serverMatchRoles?.[part.id] || deck[idx] || 'villager';
              return {
                id: part.id,
                name: isSelf ? currentUser.name : part.name,
                avatar: isSelf ? currentUser.avatar : part.avatar,
                roleId: assignedRole,
                isAlive: true,
                isHost: Boolean(part.isHost),
                isBot: Boolean(part.isBot),
                hat: isSelf ? avatarConfig.hat : botLook.hat,
                cloakColor: isSelf ? avatarConfig.cloakColor : botLook.cloakColor,
                elderLives: assignedRole === 'elder' ? 2 : undefined,
              };
            })
          : [
              {
                id: currentUser.id,
                name: currentUser.name,
                avatar: currentUser.avatar,
                roleId: deck[0],
                isAlive: true,
                isHost: true,
                hat: avatarConfig.hat,
                cloakColor: avatarConfig.cloakColor,
                elderLives: deck[0] === 'elder' ? 2 : undefined,
              },
              ...Array.from({ length: count - 1 }).map((_, i) => {
                const botLook = getBotCosmetics(i);
                return {
                  id: `bot_${i + 1}`,
                  name: BOT_NAMES[i % BOT_NAMES.length],
                  avatar: BOT_AVATARS[i % BOT_AVATARS.length],
                  roleId: deck[i + 1],
                  isAlive: true,
                  isBot: true,
                  hat: botLook.hat,
                  cloakColor: botLook.cloakColor,
                  elderLives: deck[i + 1] === 'elder' ? 2 : undefined,
                };
              }),
            ];

      const initialMayorId = electMayorForVillage(rawPlayers);
      const freshPlayers: Player[] = rawPlayers.map((p) => ({
        ...p,
        isMayor: Boolean(initialMayorId && p.id === initialMayorId),
      }));

      resetMatchUiState(shellStateRef.current === 'gameover');
      cursedWolfSince.clear();
      storyRef.current = emptyStory();
      botMindsRef.current = { ...emptyMinds(), friends: pickOldFriends(loadOldFriends(), freshPlayers.filter((p) => p.isBot).map((p) => p.name)) };
      setSoloRoleDeck(freshPlayers.map((p) => p.roleId));
      setMayorId(initialMayorId);
      setKnownWolfIds([]);
      setWolfPupFrenzy(false);
      setElderSealActive(false);
      setVotes([]);
      setHasVoted(false);
      setGameResult(null);
      setLastDawnAnnouncement(null);
      setPendingNightTransition(null);
      setSuspectTags({});
      setShowAvatarLocker(false);
      setIsRoleCardInitialOpen(autoOpenRoleCard);
      setShowMyRoleModal(autoOpenRoleCard);
      setEmoteEvents([]);
      setIsUserRoaming(false);
      setAimedOwnSeat(false);
      setNotebook(createInitialNotebook());
      setLobbyModalState({ isOpen: false, mode: 'online' });
      // Going Online only sets a Solo match aside: Home offers to resume it afterwards.
      if (nextMode !== 'online') {
        clearSavedAIMatchSnapshot();
        setSavedMatchSnapshot(null);
      }

      if (nextMode === 'online') {
        aiBrainRef.current = null;
        gallowsDefenseScheduledRoundRef.current = -1;
        setPlayers(freshPlayers);
        setRound(1);
        setPhase('night');
        setNightStepIndex(0);
        setTimerSeconds(serverTimerConfig?.nightActionSec ?? timerConfig.nightActionSec);
        setHasInspectedTonight(false);
        setActivePropTool(null);
        setSelectedTargetId(null);
        setSecondWolfTargetId(null);
        setTonightWolfVictimId(null);
        setGuardTargetTonightId(null);
        setHunterTargetTonightId(undefined);
        setWitchHealTargetTonightId(null);
        setWitchPoisonTargetId(null);
        setSeerTargetTonightId(null);
        setSeerInspectResult(null);
        setCupidLovers(null);
        setDoppelgangerTargetId(null);
        setShellState('playing');
      } else {
        aiBrainRef.current = createAIMatchBrain(freshPlayers, preferredStoryline, currentUser.id);
        gallowsDefenseScheduledRoundRef.current = -1;
        beginNewNight(freshPlayers, 1, false, []);
        setShellState('playing');
      }

      const myAssignedPlayer =
        freshPlayers.find((p) => p.id === currentUser.id) || freshPlayers[0];
      const assignedDef = ROLES[myAssignedPlayer.roleId];
      const introMsg: ChatMessage = {
        id: `gm_start_${Date.now()}`,
        senderId: 'sys',
        senderName: tr(lang, { vi: '🤖 Quản Trò Máy', en: '🤖 Auto-GM' }),
        text: tr(lang, {
          vi: `🤖 Quản Trò Máy: Ván đấu ${count} người bắt đầu!`,
          en: `🤖 Auto-GM: ${count}-player match started!`,
        }),
        timestamp: Date.now(),
        isSystem: true,
      };
      if (nextMode === 'online' && initialChatMessages && initialChatMessages.length > 0) {
        setMessages(
          [...initialChatMessages, introMsg].sort((a, b) => a.timestamp - b.timestamp)
        );
      } else {
        setMessages([introMsg]);
      }
      setEventBanner(
        `${t.nightPhaseTitle(1)} · ${assignedDef.name[lang]}: ${assignedDef.instructions[lang]}`
      );

      if (nextMode === 'online') {
        const cached =
          lastReceivedMatchStateRef.current?.code === effectiveRoomCode
            ? lastReceivedMatchStateRef.current
            : null;
        if (initialMatchView) {
          applyOnlineMatchView(initialMatchView, initialServerNow);
        } else if (cached) {
          applyOnlineMatchView(cached.view, cached.serverNow);
        }
      }
    },
    [
      currentUser,
      avatarConfig,
      gameMode,
      roomId,
      villageSize,
      preferredRole,
      preferredStoryline,
      rolePool,
      timerConfig.nightActionSec,
      beginNewNight,
      applyOnlineMatchView,
      resetMatchUiState,
      t,
      lang,
    ]
  );

  // Finish Game & Freeze Snapshot
  const finishGame = useCallback(
    (winner: string, reason: string, finalPlayers: Player[], currentRound: number) => {
      const finalMe = finalPlayers.find((p) => p.id === currentUser.id) || me;
      const didUserWin = didPlayerWin(finalMe, winner);
      startResult(finalPlayers.some((p) => !p.isAlive), () => {
        // No confetti over a defeat.
        if (didUserWin) confetti(VICTORY_CONFETTI);
        if (winner === 'draw') sound.playGavel();
        else if (didUserWin) sound.playVictory();
        else sound.playDefeat();
      });

      // ELO, matches and wins move in Online rooms only (the server computes them); numbers already on this device stay.
      clearSavedAIMatchSnapshot();
      setSavedMatchSnapshot(null);
      // The mark Online writes too: chat dividers read "after the match" instead of one more night.
      setMessages((prev) => [...prev, { id: `sys_gameover_${matchInstanceIdRef.current}`, senderId: 'sys', senderName: '🤖 Quản Trò Máy', text: `🏆 [${lang === 'vi' ? 'KẾT THÚC VÁN ĐẤU' : 'GAME OVER'}] ${reason}`, timestamp: Date.now(), isSystem: true }]);
      setPhase('game_over');
      setShellState('gameover');
      setGameResult({
        winner,
        reason,
        rounds: currentRound,
        eloDelta: null,
        eloNote: 'solo',
        won: didUserWin,
        survivors: finalPlayers.filter((p) => p.isAlive).length,
      });
      setEventBanner(reason);

      addMatchHistory({
        id: 'match_' + Date.now(),
        roomId,
        date: new Date().toISOString(),
        winner: winner as any,
        rounds: currentRound,
        playersCount: finalPlayers.length,
        mvp: currentUser.name,
        roster: finalPlayers.map((p) => ({
          name: p.name,
          roleId: p.roleId,
          isAlive: p.isAlive,
        })),
      });
    },
    [currentUser, me, roomId, authToken, lang]
  );

  useEffect(() => {
    if (!pendingSoloFinish || gmAnnouncement || nightDeathCinematic || pendingDawnAfterDeath) return;
    const f = pendingSoloFinish;
    setPendingSoloFinish(null);
    finishGame(f.winner, f.reason, f.players, f.round);
  }, [pendingSoloFinish, gmAnnouncement, nightDeathCinematic, pendingDawnAfterDeath, finishGame]);

  /** What the bot pack bites next to the human Wolf; a victim he named in the pack channel since the last verdict counts. */
  const soloPackBites = (primary: string | null, second: string | null) => {
    // a bot Wolf's own pick, asked for while I had not chosen: it stands in for the script, never for my choice
    const head = nightAiRef.current.key === `${matchInstanceIdRef.current}:${round}` ? nightAiRef.current.done.get('werewolf') : undefined;
    const own = head?.kind === 'night' && head.target ? head : undefined;
    primary ??= own?.target ?? null;
    if (wolfPupFrenzy && own?.second && own.second !== primary) second ??= own.second;
    const msgs = messagesRef.current;
    let from = msgs.length;
    while (from > 0 && !/^(lynch|tie)_/.test(msgs[from - 1].id)) from--;
    const said = msgs.slice(from).filter((m) => m.isWolf && m.senderId === me.id);
    const wish = packBiteWish(said.map((m) => m.text), players);
    return fillPackBites(players, me.id, { wolfTargetId: primary, secondWolfTargetId: second }, { frenzy: wolfPupFrenzy, wishId: own ? undefined : wish.target, spare: own ? [] : wish.spare, claimerIds: extractChatVoteSignals(msgs, players).seerClaims?.map((c) => c.by), claims: aiBrainRef.current?.publicClaims });
  };

  // I am in the pack and have not picked with ten seconds left: one bot Wolf's own head picks, not the script
  const askPackBiteRef = useRef<() => void>(() => {});
  askPackBiteRef.current = () => {
    if (gameMode === 'online' || phase !== 'night' || nightSchedule[nightStepIndex]?.key !== 'werewolf' || !me.isAlive || !isPackRole(me.roleId)) return;
    if (tonightWolfVictimId || countdown.get() > 10 || !ownWords() || nightAiRef.current.calls.has('werewolf') && nightAiRef.current.key === `${matchInstanceIdRef.current}:${round}`) return;
    const bot = nightBot(players, 'werewolf', round);
    if (bot) void requestNightAi('werewolf', buildSoloView('night', { ...factCtx(), lang, round, bot, players, messages: messagesRef.current, brain: aiBrainRef.current, mayorId, wolfPupFrenzy, actions: {} }, 'werewolf'));
  };
  useEffect(() => countdown.subscribe(() => askPackBiteRef.current()), [countdown]);

  // Resolve Night Actions -> Transition to Day with Authentic Real-Life GM Morning Briefing
  const handleResolveNight = useCallback((overrides?: { hunterTargetId?: string | null; skip?: boolean }) => {
    if (waitForNightAi(() => handleResolveNightRef.current(overrides), overrides?.skip ? NIGHT_AI_SKIP_WAIT_MS : NIGHT_AI_WAIT_MS)) return;
    const beforeNightPlayers = players;
    const livingWitches = players.filter(
      (p) => p.roleId === 'witch' && p.isAlive && !p.hasUsedPower
    );

    // Ensure every remaining non-human bot step runs via rule-compliant Auto-GM logic
    let wolfTarget =
      me.roleId === 'werewolf' || me.roleId === 'wolf_pup'
        ? tonightWolfVictimId || selectedTargetId
        : tonightWolfVictimId;
    let secondTarget = secondWolfTargetId;
    let guardTarget =
      me.roleId === 'bodyguard' && !me.hasUsedPower
        ? guardTargetTonightId || selectedTargetId
        : guardTargetTonightId;
    let hunterTarget: string | null | undefined =
      overrides?.hunterTargetId !== undefined
        ? overrides.hunterTargetId
        : me.roleId === 'hunter' && me.isAlive && !me.hasUsedPower
        ? hunterTargetTonightId !== undefined
          ? hunterTargetTonightId
          : selectedTargetId
        : hunterTargetTonightId;
    let resolvedCupidLovers: [string, string] | null =
      round === 1 && cupidLovers && cupidLovers[0] && cupidLovers[1]
        ? cupidLovers
        : null;
    let resolvedDoppelTarget: string | null =
      round === 1
        ? doppelgangerTargetId || (me.roleId === 'doppelganger' ? selectedTargetId : null)
        : null;
    let resolvedSeerTarget =
      seerTargetTonightId || (me.roleId === 'seer' && !me.hasUsedPower ? selectedTargetId : null);

    let witchHeal =
      livingWitches.length > 0 && !livingWitches[0].hasUsedHeal && witchHealTargetTonightId
        ? witchHealTargetTonightId
        : null;
    let witchPoison =
      livingWitches.length > 0 && !livingWitches[0].hasUsedPoison
        ? witchPoisonTargetId
        : null;

    const botStepOpts = {
      round,
      wolfPupFrenzy,
      humanPlayerId: me.id,
      knownWolfIdsByBotSeer: knownWolfIds,
      suspectedIds: getPublicSuspectedIds(players),
      brain: aiBrainRef.current,
    };

    if (round === 1 && !resolvedDoppelTarget && me.roleId !== 'doppelganger') {
      const act = computeAutoGMBotNightStepAction('doppelganger', players, {}, botStepOpts);
      if (act.doppelgangerTargetId) resolvedDoppelTarget = act.doppelgangerTargetId;
    }
    if (round === 1 && !resolvedCupidLovers && me.roleId !== 'cupid') {
      const act = computeAutoGMBotNightStepAction('cupid', players, {}, botStepOpts);
      if (act.cupidLovers) resolvedCupidLovers = act.cupidLovers;
    }
    // Canonical #15 Bodyguard runs before #20 Werewolves & #30 Witch so Witch sees accurate dying victims
    if (!guardTarget && !(me.isAlive && me.roleId === 'bodyguard')) {
      const act = computeAutoGMBotNightStepAction('bodyguard', players, {}, botStepOpts);
      if (act.guardTargetId) guardTarget = act.guardTargetId;
    }
    if (hunterTarget === undefined && !(me.isAlive && me.roleId === 'hunter')) {
      const act = computeAutoGMBotNightStepAction('hunter', players, {}, botStepOpts);
      if (act.hunterTargetId !== undefined) hunterTarget = act.hunterTargetId;
    }
    const isHumanLivingWolf =
      me.isAlive && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup');
    if (isHumanLivingWolf) {
      const bites = soloPackBites(wolfTarget, secondTarget);
      wolfTarget = bites.wolfTargetId;
      secondTarget = bites.secondWolfTargetId;
    } else if (!wolfTarget || (wolfPupFrenzy && !secondTarget)) {
      const act = computeAutoGMBotNightStepAction(
        'werewolf',
        players,
        { wolfTargetId: wolfTarget, secondWolfTargetId: secondTarget },
        botStepOpts
      );
      if (!wolfTarget && act.wolfTargetId) wolfTarget = act.wolfTargetId;
      if (wolfPupFrenzy && !secondTarget && act.secondWolfTargetId) {
        secondTarget = act.secondWolfTargetId;
      }
      if (!wolfTarget) {
        const suggested = aiBrainRef.current && suggestWolfPackTargets(aiBrainRef.current, players, false).primaryTargetId;
        if (suggested) wolfTarget = suggested;
      }
    }
    if (
      !(me.isAlive && me.roleId === 'witch') &&
      !botWitchActedTonightRef.current &&
      livingWitches.length > 0 &&
      !livingWitches[0].hasUsedPower &&
      !witchHeal &&
      !witchPoison
    ) {
      botWitchActedTonightRef.current = true;
      const act = computeAutoGMBotNightStepAction(
        'witch',
        players,
        {
          wolfTargetId: wolfTarget,
          secondWolfTargetId: secondTarget,
          guardTargetId: guardTarget,
        },
        botStepOpts
      );
      if (act.witchHealTargetId) witchHeal = act.witchHealTargetId;
      if (act.witchPoisonTargetId) witchPoison = act.witchPoisonTargetId;
    }
    if (!resolvedSeerTarget && !(me.isAlive && me.roleId === 'seer')) {
      const act = computeAutoGMBotNightStepAction('seer', players, {}, botStepOpts);
      if (act.seerTargetId) resolvedSeerTarget = act.seerTargetId;
    }

    // LLM decisions (Solo) win over the scripted fills above for every bot step they cover; the human's own choices are never touched.
    const aiDone = nightAiRef.current.key === `${matchInstanceIdRef.current}:${round}` ? nightAiRef.current.done : new Map<string, BotAiDecision>();
    const aiSteps: string[] = [];
    const aiOf = (k: string) => {
      const d = aiDone.get(k);
      if (!d) return null;
      aiSteps.push(k);
      return nightDecisionToActions(d);
    };
    const humanIs = (r: RoleId) => me.isAlive && me.roleId === r;
    const personInPack = me.isAlive && isPlayerAwakeForNightStep(me, 'werewolf', round);
    if (round === 1 && !humanIs('doppelganger')) {
      const a = aiOf('doppelganger');
      if (a?.doppelgangerTargetId) resolvedDoppelTarget = a.doppelgangerTargetId;
    }
    if (round === 1 && !humanIs('cupid') && !cupidLovers?.includes(me.id)) {
      const a = aiOf('cupid');
      if (a?.cupidLovers) resolvedCupidLovers = a.cupidLovers;
    }
    if (!humanIs('bodyguard') && !(humanIs('witch') && tonightWolfVictimId)) {
      const a = aiOf('bodyguard');
      if (a?.guardTargetId) guardTarget = a.guardTargetId;
    }
    if (overrides?.hunterTargetId === undefined && !humanIs('hunter')) {
      const a = aiOf('hunter');
      if (a && a.hunterTargetId !== undefined) hunterTarget = a.hunterTargetId;
    }
    {
      // The human witch already decided about the victim on screen: keep it.
      const a = humanIs('witch') && tonightWolfVictimId ? null : aiOf('werewolf');
      if (a) ({ wolfTargetId: wolfTarget, secondWolfTargetId: secondTarget } = headsBites({ wolfTargetId: wolfTarget, secondWolfTargetId: secondTarget }, a, personInPack, wolfPupFrenzy));
    }
    if (!humanIs('witch') && livingWitches.length > 0) {
      const a = aiOf('witch');
      // its answer is the whole choice, "nothing" included: no scripted potion stands beside it
      if (a) witchHeal = witchPoison = null;
      // the heal only counts if it covers the victim the wolves actually end up with
      if (a?.witchHealTargetId && !livingWitches[0].hasUsedHeal && (a.witchHealTargetId === wolfTarget || a.witchHealTargetId === secondTarget)) witchHeal = a.witchHealTargetId;
      if (a?.witchPoisonTargetId && !livingWitches[0].hasUsedPoison) witchPoison = a.witchPoisonTargetId;
    }
    if (!humanIs('seer')) {
      const a = aiOf('seer');
      if (a?.seerTargetId) resolvedSeerTarget = a.seerTargetId;
    }
    // Which bot night steps came from the LLM (dev builds also trace it for QA: it reveals which roles still act).
    const botSteps = nightSchedule.filter((st) => !(me.isAlive && isPlayerAwakeForNightStep(me, st.key, round)) && players.some((p) => p.isBot && p.isAlive && isPlayerAwakeForNightStep(p, st.key, round))).map((st) => st.key);
    if (import.meta.env?.DEV) {
      const w = window as unknown as { __nightAi?: Array<{ round: number; ai: string[]; script: string[] }> };
      (w.__nightAi ??= []).push({ round, ai: aiSteps, script: botSteps.filter((k) => !aiSteps.includes(k)) });
    }

    const actions: NightActions = {
      wolfTargetId: wolfTarget,
      secondWolfTargetId: secondTarget,
      guardTargetId: guardTarget,
      hunterTargetId: hunterTarget ?? null,
      witchHealTargetId: witchHeal,
      witchPoisonTargetId: witchPoison,
      seerTargetId: resolvedSeerTarget,
      cupidLovers: resolvedCupidLovers,
      doppelgangerTargetId: resolvedDoppelTarget,
    };

    // What every bot actually did tonight (own actions only): feeds their day talk, also when the human skipped the night.
    botNightMemRef.current = { round, byBot: buildNightMemory(players, actions) };

    const { updatedPlayers, result } = resolveNightActions(players, actions, {
      wolfPupTriggered: wolfPupFrenzy,
      roundNumber: round,
      elderSealActive,
      lang,
    });
    noteCursedBites(players, updatedPlayers, round);
    for (const [id, saw] of Object.entries(ghostNightLog(players, updatedPlayers, actions, round))) (mindOf(botMindsRef.current, id).nights ??= []).push(...saw);
    // a head keeps the notebook and thought of a choice that was used; where the machine chose, it is told so
    const heads = soloAiOn() && brainOn();
    const night = nightAiRef.current.key === `${matchInstanceIdRef.current}:${round}` ? nightAiRef.current : null;
    // (steps played before a reload have no answer left to compare with)
    const stood = heads ? standInSteps(botSteps.filter((k) => nightSchedule.findIndex((st) => st.key === k) >= (night?.from ?? 0)), actions, aiDone) : new Set<string>();
    // the pack's head is not heard over a person in the pack: then its notebook speaks of a bite that may not be
    const outvoted = heads && personInPack && standInSteps(['werewolf'], actions, aiDone).size > 0;
    for (const [k, d] of aiDone) {
      const who = night?.who.get(k);
      if (!who || stood.has(k) || (k === 'werewolf' && outvoted) || d.kind !== 'night') continue;
      nightThought(botMindsRef.current, who, round, d);
      if (d.book) mindOf(botMindsRef.current, who).book = d.book;
    }
    for (const [id, did] of Object.entries(nightLog(players, updatedPlayers, actions, round, wolfPupFrenzy, elderSealActive, stood))) (mindOf(botMindsRef.current, id).nights ??= []).push(...did);

    // Only track bot Seer's inspections AFTER night deaths — dead Bot Seer NEVER leaks telepathy!
    // Only a bot that was the Seer BEFORE tonight: a Doppelganger who just inherited the role did no inspecting.
    const livingBotSeer = updatedPlayers.find(
      (p) => p.roleId === 'seer' && Boolean(p.isBot) && p.isAlive && players.some((o) => o.id === p.id && o.roleId === 'seer')
    );
    const isBotSeerAlive = Boolean(livingBotSeer);
    if (livingBotSeer && result.seerInspection) {
      if (aiBrainRef.current) {
        recordBotSeerInspection(
          aiBrainRef.current,
          livingBotSeer.id,
          result.seerInspection.playerId,
          result.seerInspection.isWerewolf,
          round
        );
      }
      if (
        result.seerInspection.isWerewolf &&
        !knownWolfIds.includes(result.seerInspection.playerId)
      ) {
        setKnownWolfIds((prev) =>
          prev.includes(result.seerInspection!.playerId)
            ? prev
            : [...prev, result.seerInspection!.playerId]
        );
      }
    }

    let effectivePlayers = updatedPlayers;
    let nextFrenzy = Boolean(result.wolfPupTriggeredNextNight);
    setSelectedTargetId(null);
    setSecondWolfTargetId(null);
    setGuardTargetTonightId(null);
    setHunterTargetTonightId(undefined);
    setSeerTargetTonightId(null);
    setSeerInspectResult(null);
    setWitchHealTargetTonightId(null);
    setWitchPoisonTargetId(null);
    if (round === 1 && resolvedCupidLovers) {
      setCupidLovers(resolvedCupidLovers);
    }

    const mayorCheck = mayorId
      ? resolveNextMayorIfNeeded(effectivePlayers, mayorId)
      : { nextMayorId: null };
    if (mayorCheck.nextMayorId !== mayorId) {
      setMayorId(mayorCheck.nextMayorId);
      effectivePlayers = effectivePlayers.map((p) => ({
        ...p,
        isMayor: Boolean(mayorCheck.nextMayorId && p.id === mayorCheck.nextMayorId),
      }));
    }

    setPlayers(effectivePlayers);
    setWolfPupFrenzy(nextFrenzy);
    if (storyRef.current) storyRef.current = recordNight(storyRef.current, { round, before: beforeNightPlayers, after: effectivePlayers, actions, result, frenzy: wolfPupFrenzy });

    const updatedMe = effectivePlayers.find((p) => p.id === me.id);
    const humanDiedTonight = Boolean(me.isAlive && updatedMe && !updatedMe.isAlive);
    if (humanDiedTonight) {
      setIsMicOn(false);
      setActivePropTool(null);
      setIsUserRoaming(false);
    }

    // End-of-night short film activates strictly AFTER all night saves/shields/heals/elder/cursed resolve.
    // Living players get zero leaks; dead Ghost players (Chat/Mic locked) see exact cause & killer!
    const deathRevealState = determineEndOfNightCinematic({
      beforeHuman: me,
      beforePlayers: beforeNightPlayers,
      afterPlayers: effectivePlayers,
      nightResult: result,
      lang,
    });

    // Build authentic, ZERO-LEAK real-life Game Master Dawn Announcement (public text stays neutral; privateNotice tells dead Ghost why they died)
    const dawnAnnouncement = enrichDawnCupidNotices(
      buildDawnGMAnnouncement({
        round,
        beforePlayers: beforeNightPlayers,
        afterPlayers: effectivePlayers,
        nightKilledIds: result.killedPlayerIds,
        hunterShots: result.hunterShots,
        humanDeathReason: humanDiedTonight ? deathRevealState?.reasonText ?? null : null,
        humanPlayerId: me.id,
        lang,
        lastDeathRound: lastDeathRoundRef.current,
      }),
      effectivePlayers,
      me.id,
      resolvedCupidLovers,
      round,
      lang
    );

    // Auto-record Dawn casualties & Mayor succession into the Agrou Deduction Notebook
    setNotebook((prevNb) => {
      let nextNb = appendNotebookTimelineEvent(prevNb, {
        round,
        phaseLabel: lang === 'vi' ? `Đêm ${round}` : `Night ${round}`,
        text: dawnAnnouncement.dayBarSummary,
        tone: dawnAnnouncement.victims.length > 0 ? 'death' : 'info',
      });
      if (mayorCheck.transferredToName) {
        nextNb = appendNotebookTimelineEvent(nextNb, {
          round,
          phaseLabel: lang === 'vi' ? 'Thị Trưởng' : 'Mayor',
          text:
            lang === 'vi'
              ? `👑 Vương miện chuyển sang ${mayorCheck.transferredToName} (x2 phiếu).`
              : `👑 Mayor crown passed to ${mayorCheck.transferredToName} (x2 vote).`,
          tone: 'mayor',
        });
      }
      return nextNb;
    });

    const gmChatMessage: ChatMessage = {
      id: `sys_dawn_${Date.now()}_${round}`,
      senderId: 'sys',
      senderName: lang === 'vi' ? '🎙️ Quản Trò Máy' : '🎙️ Auto-GM',
      text: mayorCheck.transferredToName
        ? `${dawnAnnouncement.chatMessageText}\n👑 ${
            lang === 'vi'
              ? `Thị Trưởng mới: ${mayorCheck.transferredToName} (phiếu bầu x2).`
              : `New Mayor: ${mayorCheck.transferredToName} (x2 vote).`
          }`
        : dawnAnnouncement.chatMessageText,
      timestamp: Date.now(),
      isSystem: true,
    };
    setMessages((prev) => [...prev, gmChatMessage]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, gmChatMessage);
    }

    // Sound goes out now, not after the death film, and is the same whatever the cause.
    sound.playGMAnnouncement('dawn', dawnAnnouncement.victims.length > 0, dawnAnnouncement.spokenNarration, lang, dawnAnnouncement.victims);
    if (humanDiedTonight) sound.playGhostWail(7.6);

    const winCheck = checkWinCondition(effectivePlayers, undefined, { lang });
    if (winCheck.isOver) {
      // Night functions are fully resolved: play the last night's death film / dawn announcement, then show the result.
      setPhase('day_discussion');
      if (deathRevealState) {
        setNightDeathCinematic(deathRevealState);
        setPendingDawnAfterDeath(dawnAnnouncement);
      } else {
        setGmAnnouncement(dawnAnnouncement);
      }
      setPendingSoloFinish({
        winner: winCheck.winner || 'villagers',
        reason: winCheck.reason,
        players: effectivePlayers,
        round,
      });
      return;
    }

    setPhase('day_discussion');
    setTimerSeconds(timerConfig.dayDiscussSec);
    setEventBanner(`☀️ ${t.dayDiscussTitle(round)}: ${dawnAnnouncement.dayBarSummary}`);
    setLastDawnAnnouncement(dawnAnnouncement);

    if (deathRevealState) {
      // Show dramatic 3D Night Death Killer Reveal first, then Dawn announcement on continue!
      setNightDeathCinematic(deathRevealState);
      setPendingDawnAfterDeath(dawnAnnouncement);
    } else {
      setGmAnnouncement(dawnAnnouncement);
    }

    // Smart AI Bots discuss clues & suspects in staggered beats across Day Discussion using strictly public Dawn facts + private Seer memory
    const dawnVictimIds = dawnAnnouncement.victims.map((v) => v.id);
    const publicKilledNames = dawnAnnouncement.victims.map((v) => v.name);
    if (gameMode !== 'online' && aiBrainRef.current) {
      recordRoundPublicOutcome(aiBrainRef.current, {
        round,
        dawnDeaths: dawnVictimIds,
        mayorTransferredToId: mayorCheck.transferredToName ? mayorCheck.nextMayorId : null,
      });
      const scheduledBeats = generateScheduledDiscussionBeats(aiBrainRef.current, {
        players: botEyes(effectivePlayers, round),
        round,
        lang,
        killedNames: publicKilledNames,
        killedIds: dawnVictimIds,
        dayDiscussSec: timerConfig.dayDiscussSec,
        mayorId: mayorCheck.nextMayorId ?? mayorId,
        mayorTransferredFromName: mayorCheck.transferredFromName ?? null,
        mayorTransferredToName: mayorCheck.transferredToName ?? null,
        seerInspection: isBotSeerAlive ? result.seerInspection : null,
      });
      // only who claims what is taken from the script; the table's bots say it in their own words
      soloTable.seeds(scheduledBeats, timerConfig.dayDiscussSec * 450);
    }

    // Visual 3D prop teasing & expressive Agrou campfire emote between bots
    const aliveBots = effectivePlayers.filter((p) => p.isBot && p.isAlive);
    // a head throws what it chooses on its own turn (its act): nothing is thrown for it
    if (aliveBots.length >= 2 && !soloTable.byBrain()) {
      const botPick = aliveBots[Math.floor(Math.random() * aliveBots.length)];
      const otherBot = aliveBots.find((b) => b.id !== botPick.id) || aliveBots[0];
      const scheduledMatchId = matchInstanceIdRef.current;
      if (botPropTimeoutRef.current !== null) {
        window.clearTimeout(botPropTimeoutRef.current);
      }
      const tease = () => {
        botPropTimeoutRef.current = null;
        if (
          phaseRef.current !== 'day_discussion' ||
          matchInstanceIdRef.current !== scheduledMatchId
        ) {
          return;
        }
        // Not over the bite film or the dawn poster: look again once they are gone.
        if (coveredRef.current || isPaused()) {
          botPropTimeoutRef.current = window.setTimeout(tease, 900);
          return;
        }
        handleThrowProp(botPick.id, otherBot.id, round % 2 === 0 ? 'egg' : 'tomato');
        handleTriggerEmote(dawnAnnouncement.victims.length > 0 ? 'panic' : 'wave', otherBot.id);
      };
      botPropTimeoutRef.current = window.setTimeout(tease, 900);
    }
  }, [
    players,
    me,
    mayorId,
    selectedTargetId,
    secondWolfTargetId,
    tonightWolfVictimId,
    guardTargetTonightId,
    hunterTargetTonightId,
    seerTargetTonightId,
    doppelgangerTargetId,
    knownWolfIds,
    wolfPupFrenzy,
    elderSealActive,
    witchHealTargetTonightId,
    witchPoisonTargetId,
    cupidLovers,
    round,
    gameMode,
    roomId,
    finishGame,
    triggerNightRoleCallout,
    handleThrowProp,
    handleTriggerEmote,
    getPublicSuspectedIds,
    enrichDawnCupidNotices,
    timerConfig,
    t,
    lang,
  ]);

  // Step-by-step Night Progression moderated by Quản Trò Máy (Online mode is server-paced; no Host skip)
  const handleAdvanceNightStep = useCallback((overrides?: { hunterTargetId?: string | null; skip?: boolean }) => {
    if (phase !== 'night') return;
    if (gameMode === 'online') return;
    if (nightSchedule[nightStepIndex]?.key === 'werewolf' && me.isAlive && isPackRole(me.roleId)) {
      const bites = soloPackBites(tonightWolfVictimId, secondWolfTargetId);
      setTonightWolfVictimId(bites.wolfTargetId);
      setSecondWolfTargetId(bites.secondWolfTargetId);
    }
    const nextIdx = nightStepIndex + 1;
    if (nextIdx < nightSchedule.length) {
      const nextStep = nightSchedule[nextIdx] || null;
      const nextTimer = getStepInitialTimerSeconds(nextStep, myNightStepIdx, nextIdx, !me.isAlive);
      setSelectedTargetId(null);
      setTimerSeconds(nextTimer);
      setNightStepIndex(nextIdx);
    } else {
      handleResolveNight(overrides);
    }
  }, [
    phase,
    gameMode,
    me.isHost,
    me.isAlive,
    roomId,
    nightStepIndex,
    nightSchedule,
    myNightStepIdx,
    handleResolveNight,
    players,
    tonightWolfVictimId,
    secondWolfTargetId,
    wolfPupFrenzy,
  ]);

  // Confirm Night Action (Plays 3D skill cast cutscene first without ever short-circuiting resolveNightActions!)
  const handleConfirmNightAction = useCallback(() => {
    if (
      phase === 'night' &&
      me.isAlive &&
      me.roleId === 'cupid' &&
      currentNightStep?.key === 'cupid' &&
      !(cupidLovers && cupidLovers[0] && cupidLovers[1] && cupidLovers[0] !== cupidLovers[1])
    ) {
      const picked = (cupidLovers || []).filter(Boolean).length;
      showActionWarning(
        lang === 'vi'
          ? `💘 Hãy chọn đủ 2 Tình Nhân khác nhau trước khi xác nhận (${picked}/2)!`
          : `💘 Please select 2 distinct Lovers before confirming (${picked}/2)!`
      );
      return;
    }

    const currentHumanActions: NightActions = {
      wolfTargetId:
        me.roleId === 'werewolf' || me.roleId === 'wolf_pup'
          ? tonightWolfVictimId || selectedTargetId
          : tonightWolfVictimId,
      secondWolfTargetId,
      guardTargetId:
        me.roleId === 'bodyguard' && !me.hasUsedPower
          ? guardTargetTonightId || selectedTargetId
          : guardTargetTonightId,
      hunterTargetId:
        me.roleId === 'hunter' && !me.hasUsedPower
          ? hunterTargetTonightId !== undefined
            ? hunterTargetTonightId
            : selectedTargetId
          : hunterTargetTonightId,
      witchHealTargetId: witchHealTargetTonightId,
      witchPoisonTargetId,
      seerTargetId:
        seerTargetTonightId || (me.roleId === 'seer' && !me.hasUsedPower ? selectedTargetId : null),
      cupidLovers,
      doppelgangerTargetId:
        doppelgangerTargetId || (me.roleId === 'doppelganger' ? selectedTargetId : null),
    };

    if (gameMode === 'online') {
      if (onlineMatchView?.hasConfirmedNightStep) return;
      sound.playSealStamp();
      realtimeClient.sendNightAction(roomId, { actionType: 'confirm_done' });
      if (me.isAlive && currentNightStep && currentNightStep.key !== 'seer') {
        const confirmCutscenes = buildNightSkillCutsceneForStep({
          stepKey: currentNightStep.key,
          players,
          actions: currentHumanActions,
          round,
          wolfPupFrenzy,
          includeSeerAlignment: false,
          lang,
        }).filter((ev) => !playedLocalCutscenesRef.current.has(ev.id));
        if (confirmCutscenes.length > 0) {
          confirmCutscenes.forEach((ev) => playedLocalCutscenesRef.current.add(ev.id));
          enqueueSkillCutscenes(confirmCutscenes);
        }
      }
      setEventBanner(
        lang === 'vi'
          ? '✅ Đã chốt lượt — giữ kín thời gian...'
          : '✅ Action locked — uniform timer...'
      );
      return;
    }

    if (pendingNightAdvanceRef.current !== null) return;
    sound.playSealStamp();
    setNightConfirmedRound(round);

    if (phase === 'night' && me.isAlive && currentNightStep) {
      const cutscenes = buildNightSkillCutsceneForStep({
        stepKey: currentNightStep.key,
        players,
        actions: currentHumanActions,
        round,
        wolfPupFrenzy,
        includeSeerAlignment: me.roleId === 'seer' && currentNightStep.key === 'seer',
        lang,
      }).filter((ev) => !playedLocalCutscenesRef.current.has(ev.id));
      if (cutscenes.length > 0) {
        cutscenes.forEach((ev) => playedLocalCutscenesRef.current.add(ev.id));
        pendingNightAdvanceRef.current = 'resolve_night';
        enqueueSkillCutscenes(cutscenes);
        return;
      }
    }

    handleResolveNight();
  }, [
    phase,
    me.isAlive,
    me.roleId,
    me.hasUsedPower,
    currentNightStep,
    players,
    round,
    wolfPupFrenzy,
    tonightWolfVictimId,
    selectedTargetId,
    secondWolfTargetId,
    guardTargetTonightId,
    hunterTargetTonightId,
    witchHealTargetTonightId,
    witchPoisonTargetId,
    seerTargetTonightId,
    cupidLovers,
    doppelgangerTargetId,
    showActionWarning,
    gameMode,
    onlineMatchView?.hasConfirmedNightStep,
    roomId,
    lang,
    enqueueSkillCutscenes,
    handleResolveNight,
  ]);

  // Jump directly to the human player's waking night step (AI Practice only — never skips other humans in Online mode!)
  const handleJumpToMyNightTurn = useCallback(() => {
    if (phase !== 'night' || gameMode === 'online') return;
    if (waitForNightAi(() => handleJumpToMyNightTurnRef.current(), NIGHT_AI_SKIP_WAIT_MS)) return;
    sound.playCardFlip();
    if (myNightStepIdx > nightStepIndex) {
      // Simulate any intermediate bot steps so Witch/Seer/etc. have accurate wolfTargetId
      let simWolfTarget = tonightWolfVictimId;
      let simSecondTarget = secondWolfTargetId;
      let simGuardTarget = guardTargetTonightId;
      let simHunterTarget = hunterTargetTonightId;
      let simWitchHeal = witchHealTargetTonightId;
      let simWitchPoison = witchPoisonTargetId;
      let simLovers = cupidLovers;
      let simDoppel = doppelgangerTargetId;
      const suspectedIds = getPublicSuspectedIds(players);

      const startIdx = Math.min(nightStepIndex, myNightStepIdx);
      for (let i = startIdx; i < myNightStepIdx; i++) {
        const step = nightSchedule[i];
        if (!step) continue;
        if (step.key === 'witch') {
          botWitchActedTonightRef.current = true;
        }
        let botAct = computeAutoGMBotNightStepAction(
          step.key,
          players,
          {
            wolfTargetId: simWolfTarget,
            secondWolfTargetId: simSecondTarget,
            guardTargetId: simGuardTarget,
            hunterTargetId: simHunterTarget,
            witchHealTargetId: simWitchHeal,
            witchPoisonTargetId: simWitchPoison,
            cupidLovers: simLovers,
            doppelgangerTargetId: simDoppel,
          },
          {
            round,
            wolfPupFrenzy,
            humanPlayerId: me.id,
            knownWolfIdsByBotSeer: knownWolfIds,
            suspectedIds,
            brain: aiBrainRef.current,
          }
        );
        // The LLM decision for a skipped bot step (requested at night start) replaces the scripted one.
        const aiD = nightAiRef.current.key === `${matchInstanceIdRef.current}:${round}` ? nightAiRef.current.done.get(step.key) : undefined;
        if (aiD) {
          const u = nightDecisionToActions(aiD);
          if (step.key === 'werewolf') Object.assign(u, aiPackBites({ wolfTargetId: botAct.wolfTargetId ?? simWolfTarget, secondWolfTargetId: botAct.secondWolfTargetId ?? simSecondTarget }, u, wolfPupFrenzy));
          if (step.key === 'witch') {
            // "nothing" is a choice too: the script's potions, and any already put down for this step, go
            simWitchHeal = simWitchPoison = null;
            botAct = { ...botAct, witchHealTargetId: undefined, witchPoisonTargetId: undefined };
          }
          botAct = { ...botAct, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)) };
          if (step.key === 'witch' && botAct.witchHealTargetId && botAct.witchHealTargetId !== simWolfTarget && botAct.witchHealTargetId !== botAct.secondWolfTargetId && botAct.witchHealTargetId !== simSecondTarget) botAct = { ...botAct, witchHealTargetId: undefined };
        }
        if (botAct.wolfTargetId) simWolfTarget = botAct.wolfTargetId;
        if (botAct.secondWolfTargetId) simSecondTarget = botAct.secondWolfTargetId;
        if (botAct.guardTargetId) simGuardTarget = botAct.guardTargetId;
        if (botAct.hunterTargetId !== undefined) simHunterTarget = botAct.hunterTargetId;
        if (botAct.witchHealTargetId) simWitchHeal = botAct.witchHealTargetId;
        if (botAct.witchPoisonTargetId) simWitchPoison = botAct.witchPoisonTargetId;
        if (botAct.cupidLovers && !simLovers?.includes(me.id)) simLovers = botAct.cupidLovers;
        if (botAct.doppelgangerTargetId) simDoppel = botAct.doppelgangerTargetId;
      }

      if (simWolfTarget) setTonightWolfVictimId(simWolfTarget);
      if (simSecondTarget) setSecondWolfTargetId(simSecondTarget);
      if (simGuardTarget) setGuardTargetTonightId(simGuardTarget);
      if (simHunterTarget !== undefined) setHunterTargetTonightId(simHunterTarget);
      setWitchHealTargetTonightId(simWitchHeal);
      setWitchPoisonTargetId(simWitchPoison);
      if (simLovers) setCupidLovers(simLovers);
      if (simDoppel) setDoppelgangerTargetId(simDoppel);

      setNightStepIndex(myNightStepIdx);
    } else if (myNightStepIdx === nightStepIndex) {
    } else {
      handleResolveNight({ skip: true });
    }
  }, [
    phase,
    myNightStepIdx,
    nightStepIndex,
    nightSchedule,
    players,
    tonightWolfVictimId,
    secondWolfTargetId,
    guardTargetTonightId,
    hunterTargetTonightId,
    witchHealTargetTonightId,
    witchPoisonTargetId,
    cupidLovers,
    doppelgangerTargetId,
    round,
    wolfPupFrenzy,
    me.id,
    knownWolfIds,
    getPublicSuspectedIds,
    timerConfig.nightActionSec,
    handleResolveNight,
    gameMode,
  ]);

  // Enter Day Voting Phase & generate rule-compliant smart bot votes (or Host-only server advance in Online mode)
  // Bots cast their day votes shortly after voting opens (also re-armed when an F5-saved match resumes mid-vote).
  /** A pack bot's ballot: what I asked for, else along with the village when a packmate is going down anyway. */
  const soloPackVote = (botId: string, pick: string, mayor: string | null, votes: Array<{ voterId: string; targetId: string }>) => {
    const wish = soloWish();
    const own = soloWord(botId);
    const bus = !wish.target && !own.target && !own.spare.length && doomedMate({ me: botId, round, pack: soloPack().map((p) => p.id), lover: playersRef.current.find((p) => p.id === botId)?.loverId, votes, mayorId: mayor, living: playersRef.current.filter((p) => p.isAlive).length });
    return bus && !wish.spare.includes(bus) ? bus : packBallot(botId, round, pick, wish, soloPrey(), votes, own, soloLiving());
  };
  const scheduleBotDayVotes = useCallback(
    (mayor: string | null, wolfIds: string[]) => {
      const mid = matchInstanceIdRef.current;
      const key = `${mid}:${round}`;
      if (botVoteSlotsRef.current.key === key) return; // already armed for this vote
      aiVotesRef.current = { key, byBot: new Map() };
      for (const t of botVoteTimersRef.current) window.clearTimeout(t);
      botVoteTimersRef.current = [];
      // Bots do NOT vote together: each one gets its own slot. At its slot the LLM is asked with the table talk as it is then
      // (so a plea made before the slot counts); if no answer comes in time the scripted pick is cast instead.
      const aiOn = soloAiOn();
      const bots = playersRef.current.filter((p) => p.isBot && p.isAlive && !votesRef.current.some((v) => v.voterId === p.id && v.targetId));
      const slots = planBotVoteSlots(bots.length, timerConfig.dayVoteSec, aiOn, Math.random, aiOn && soloTable.byBrain());
      botVoteSlotsRef.current = { key, pending: new Set(bots.map((b) => b.id)) };
      // a vote just opened: nobody has skipped on yet
      if (botMindsRef.current.talk) delete botMindsRef.current.talk.hurried;
      const stale = () => phaseRef.current !== 'day_voting' || matchInstanceIdRef.current !== mid || botVoteSlotsRef.current.key !== key;
      const scriptedPick = (botId: string): string | null => {
        const currentPlayers = playersRef.current;
        const existing = votesRef.current;
        const humanVoteTarget = existing.find((v) => v.voterId === me.id)?.targetId ?? null;
        const picks = computeSmartBotDayVotes(botEyes(currentPlayers, round), wolfIds, humanVoteTarget, extractChatVoteSignals(messagesRef.current, currentPlayers), aiBrainRef.current, { currentVotes: existing, mayorId: mayor, round, sideOf });
        const pick = picks.find((v) => v.voterId === botId)?.targetId ?? null;
        // A pack bot takes into account what I asked the pack for today.
        return pick && soloPack().some((p) => p.id === botId) ? soloPackVote(botId, pick, mayor, existing) : pick;
      };
      let defenseDone = false;
      const cast = (botId: string, targetId: string, d?: BotAiDecision | null) => {
        botVoteSlotsRef.current.pending.delete(botId);
        const names = (id: string) => plainName(playersRef.current.find((p) => p.id === id)?.name ?? '?');
        const secret = (playersRef.current.find((p) => p.id === botId)?.roleId ?? 'villager') !== 'villager';
        recordVote(botMindsRef.current, botId, round, targetId, { ...ballotWords(d, targetId), secret, names, en: aiCtxRef.current.lang === 'en' });
        if (targetId !== CAMPFIRE_ABSTAIN_ID && shoutsVote(names(botId), Math.random)) soloTable.ask(botId, { t: 'voted', at: names(targetId), id: targetId }, 200);
        setVotes((prev) => [...prev.filter((v) => v.voterId !== botId), { voterId: botId, targetId }]);
        // Once about half of the table has voted, the bot leading the vote gets its scripted gallows defence (as before).
        if (!defenseDone && botVoteSlotsRef.current.pending.size <= bots.length / 2 && aiBrainRef.current && gallowsDefenseScheduledRoundRef.current !== round) {
          defenseDone = true;
          gallowsDefenseScheduledRoundRef.current = round;
          const defenseBeat = generateGallowsDefenseBeat(aiBrainRef.current, {
            players: botEyes(playersRef.current, round),
            votes: [...votesRef.current.filter((v) => v.voterId !== botId), { voterId: botId, targetId }],
            mayorId: mayor,
            round,
            lang,
          });
          // the script only says whether a role is claimed; any other defence is the table's
          if (defenseBeat?.claimedRole) {
            soloTable.seeds([defenseBeat], 0);
            soloTable.defended(defenseBeat.speakerId);
          }
        }
      };
      // Pause holds the voters: only unpaused time counts, so order and spacing survive and no ballot is lost.
      const after = (ms: number, fn: () => void) => pausableTimeout(fn, ms, isPaused, (id) => botVoteTimersRef.current.push(id));
      const asking = new Map<string, Promise<string | undefined>>();
      const legal = (botId: string, to: string) => to === CAMPFIRE_ABSTAIN_ID || playersRef.current.some((p) => p.id === to && p.isAlive && p.id !== botId);
      // One bot decides: LLM answer if it arrives within waitMs (the table talk as it is NOW), else the scripted pick.
      const decideAndCast = async (botId: string, waitMs: number, via: 'slot' | 'chot' = 'slot') => {
        if (stale() || !botVoteSlotsRef.current.pending.has(botId)) return;
        const botNow = playersRef.current.find((p) => p.id === botId && p.isAlive);
        if (!botNow) return void botVoteSlotsRef.current.pending.delete(botId);
        let target: string | null = null;
        let decided: BotAiDecision | null = null;
        // a head of its own votes on its own turn: nothing picks for it while it can still answer
        const own = aiOn && soloTable.byBrain();
        const turn = aiOn && !own ? soloTable.turn(botId) : { ask: false, head: undefined };
        if (own) {
          // one call a bot: a second waiter joins the first. Its ballot counts whenever it comes back while the vote is
          // open, whether or not anyone is still waiting for the call
          let call = asking.get(botId);
          if (!call) {
            call = soloTable.ballot(botId).then((to) => {
              asking.delete(botId);
              if (to && legal(botId, to)) after(0, () => !stale() && botVoteSlotsRef.current.pending.has(botId) && cast(botId, to, null));
              return to;
            });
            asking.set(botId, call);
          }
          const picked = await Promise.race([call, new Promise<null>((r) => window.setTimeout(() => r(null), via === 'chot' ? FAST_FORWARD_MS : 30_000))]);
          // holding its ballot back took it out of `pending` (soloTable's hold)
          if (stale() || !botVoteSlotsRef.current.pending.has(botId)) return;
          // the call gave nothing: a ballot it cast earlier stands, else the stock pick below
          if (!picked && votesRef.current.some((v) => v.voterId === botId)) return void botVoteSlotsRef.current.pending.delete(botId);
          // nothing is picked for it before time is up or the player ends the vote (handleResolveDayVoting)
          // (the model gone in the meantime reads as switched off: the stock pick below votes at its slot)
          if (!picked && soloTable.byBrain()) return;
          if (picked && legal(botId, picked)) target = picked;
        }
        if (turn.ask) {
          const c = aiCtxRef.current;
          const view = soloTable.dress(buildSoloView('vote', {
            ...factCtx(),
            lang: c.lang,
            round: c.round,
            bot: botNow,
            players: playersRef.current,
            messages: messagesRef.current,
            brain: aiBrainRef.current,
            mayorId: mayor,
            votes: votesRef.current,
            mem: botNightMemRef.current.round === c.round ? botNightMemRef.current.byBot[botId] : undefined,
          }), botId);
          const d = await Promise.race([askSoloAi(view), new Promise<null>((r) => window.setTimeout(() => r(null), Math.max(500, waitMs)))]);
          if (stale() || !botVoteSlotsRef.current.pending.has(botId)) return;
          if (d?.kind === 'vote' && (d.target === CAMPFIRE_ABSTAIN_ID || playersRef.current.some((p) => p.id === d.target && p.isAlive && p.id !== botId))) {
            target = d.target;
            decided = d;
            aiVotesRef.current.byBot.set(botId, d.target);
          }
        }
        if (target === null && aiOn && import.meta.env?.DEV) {
          // QA trace: the LLM answer did not arrive in time (or was unusable), so the scripted pick votes instead.
          const w = window as unknown as { __voteFallback?: Array<{ round: number; bot: string; via: string; waitMs: number }> };
          (w.__voteFallback ??= []).push({ round, bot: botId, via, waitMs });
        }
        // The answer can arrive while paused: cast once the game is running again.
        after(0, () => {
          if (stale() || !botVoteSlotsRef.current.pending.has(botId)) return;
          // what the pack was asked for moves an AI ballot by name: its words are in no question. A head of its own has
          // read the pack's channel itself
          const held = target ?? turn.head;
          const pick = held && !own && soloPack().some((p) => p.id === botId) ? soloPackVote(botId, held, mayor, votesRef.current) : (held ?? scriptedPick(botId));
          if (pick) cast(botId, pick, decided);
        });
      };
      bots.forEach((bot, i) => {
        const { askAt, castAt } = slots[i];
        after(askAt, () => void decideAndCast(bot.id, castAt - askAt));
      });
      // "Chốt": the player ends the vote. Bots that have not voted yet still decide (AI first, a few seconds at most, then the script),
      // one after another instead of all at once.
      botVoteCtrlRef.current = {
        fastForward: () =>
          new Promise<void>((resolve) => {
            const ids = [...botVoteSlotsRef.current.pending].sort(() => Math.random() - 0.5);
            for (const t of botVoteTimersRef.current) window.clearTimeout(t);
            botVoteTimersRef.current = [];
            if (ids.length === 0 || stale()) return resolve();
            let left = ids.length;
            let at = 0;
            // heads of their own are all asked at the press, together: the wait is one wait, not one per bot
            const together = aiOn && soloTable.byBrain();
            for (const id of ids) {
              after(at, () => void decideAndCast(id, CHOT_AI_WAIT_MS, 'chot').finally(() => --left <= 0 && resolve()));
              if (!together) at += 700 + Math.random() * 900;
            }
            pausableTimeout(resolve, together ? FAST_FORWARD_MS + 500 : CHOT_AI_WAIT_MS + at + 1500, isPaused, () => {}); // never hang the end of the vote
          }),
      };
    },
    [round, lang, soloTable, me.id, timerConfig.dayVoteSec]
  );

  const handleStartDayVoting = useCallback(() => {
    if (gameMode === 'online') return;
    sound.playVoteDrum();
    clearScheduledBotChats();
    isResolvingVoteRef.current = false;
    setActivePropTool(null);
    setActiveToolPopover('none');
    setSecondWolfTargetId(null);
    setPhase('day_voting');
    setTimerSeconds(timerConfig.dayVoteSec);
    setVotes([]);
    setHasVoted(false);
    setSelectedTargetId(null);
    setEventBanner(
      lang === 'vi'
        ? `🤖 Quản Trò Máy: ⚖️ ${t.dayVoteTitle(round)} — Chọn duy nhất 1 người để bỏ phiếu treo cổ!`
        : `🤖 Auto-GM: ⚖️ ${t.dayVoteTitle(round)}`
    );

    scheduleBotDayVotes(mayorId, knownWolfIds);
  }, [
    gameMode,
    me.isHost,
    me.id,
    mayorId,
    roomId,
    t,
    round,
    lang,
    knownWolfIds,
    timerConfig.dayVoteSec,
    clearScheduledBotChats,
    scheduleBotDayVotes,
  ]);

  // Agrou-style Campfire Abstention Vote (Click 3D Campfire or DayActionBar button)
  const handleVoteCampfireAbstain = useCallback(() => {
    if (phase !== 'day_voting' || !me.isAlive || onlineGateRef.current) return;
    sound.playCardFlip();
    if (selectedTargetId === CAMPFIRE_ABSTAIN_ID) {
      setSelectedTargetId(null);
      setHasVoted(false);
      setVotes((prev) => castSingleDayVote(prev, me.id, null));
      if (gameMode === 'online') {
        realtimeClient.sendVote(roomId, me.id, '');
      }
      setEventBanner(
        lang === 'vi'
          ? '🔥 Đã hủy phiếu trắng — bạn có thể chọn nghi phạm khác!'
          : '🔥 Abstention cleared — you can pick another suspect!'
      );
      return;
    }
    setSelectedTargetId(CAMPFIRE_ABSTAIN_ID);
    setHasVoted(true);
    setVotes((prev) => castSingleDayVote(prev, me.id, CAMPFIRE_ABSTAIN_ID));
    if (gameMode === 'online') {
      realtimeClient.sendVote(roomId, me.id, CAMPFIRE_ABSTAIN_ID);
    }
    setEventBanner(
      lang === 'vi'
        ? '🔥 Bạn đã bỏ phiếu trắng vào Lửa Trại (không treo cổ ai)!'
        : '🔥 You cast an Abstain vote into the Campfire!'
    );
  }, [phase, me.isAlive, me.id, selectedTargetId, gameMode, roomId, lang]);

  // Resolve Day Voting -> Show Authentic GM Dusk Verdict before entering Next Night (Online auto-resolves on server)
  const handleResolveDayVoting = useCallback(
    (overrideVotes?: VoteRecord[]) => {
      if (gameMode === 'online') return;
      if (
        phaseRef.current !== 'day_voting' ||
        isResolvingVoteRef.current ||
        Boolean(gmAnnouncement)
      ) {
        return;
      }
      isResolvingVoteRef.current = true;

      const beforeVotePlayers = players;
      let activeVotes = overrideVotes || votes;
      // Bots that have not voted yet (human locked early / timer ended): the scripted pick fills in, bots that already voted keep their vote.
      if (botVoteSlotsRef.current.pending.size > 0) {
        for (const t of botVoteTimersRef.current) window.clearTimeout(t);
        botVoteTimersRef.current = [];
        const pendingIds = new Set(botVoteSlotsRef.current.pending);
        botVoteSlotsRef.current.pending.clear();
        const humanVoteTarget = activeVotes.find((v) => v.voterId === me.id)?.targetId ?? null;
        const chatSignals = extractChatVoteSignals(messagesRef.current, beforeVotePlayers);
        // with heads of their own, the ballot cast for a bot follows what it said, and it is told
        const heads = soloAiOn() && soloTable.byBrain();
        const botVotes = heads
          ? [...pendingIds]
              .filter((id) => beforeVotePlayers.some((p) => p.id === id && p.isAlive))
              .map((id) => ({ voterId: id, targetId: saidBallot(messagesRef.current, beforeVotePlayers, id, dayStartedAtRef.current) }))
          : computeSmartBotDayVotes(
          botEyes(beforeVotePlayers, round),
          knownWolfIds,
          humanVoteTarget,
          chatSignals,
          aiBrainRef.current,
          { currentVotes: activeVotes, mayorId, round, sideOf }
        );
        activeVotes = fillBallots(activeVotes, pendingIds, botVotes);
        if (heads) for (const v of activeVotes) if (botVotes.includes(v)) (mindOf(botMindsRef.current, v.voterId).nights ??= []).push(standInNote(round, v.targetId, beforeVotePlayers));
        setVotes(activeVotes);
      }
      const tally = tallyVotesWithMayor(activeVotes, mayorId);
      const playerTargetVotes = activeVotes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID);

      if (tally.isTie || !tally.targetId) {
        if (storyRef.current) storyRef.current = recordDay(storyRef.current, { round, before: beforeVotePlayers, after: beforeVotePlayers, votes: activeVotes, lynchedId: null, counts: tally.counts, isTie: tally.isTie, mayorId });
        if (aiBrainRef.current) {
          recordRoundPublicOutcome(aiBrainRef.current, {
            round,
            votes: playerTargetVotes,
            lynchedId: null,
          });
        }
        const tieAnnouncement = enrichDuskAnnouncementVotes(
          buildDuskGMAnnouncement({
            round,
            beforePlayers: beforeVotePlayers,
            afterPlayers: beforeVotePlayers,
            lynchedVictim: null,
            voteCounts: tally.counts,
            votes: playerTargetVotes,
            isTie: tally.isTie,
            blankWins: tally.abstainCount > 0 && !tally.isTie,
            humanPlayerId: me.id,
            lang,
            lastDeathRound: lastDeathRoundRef.current,
          }),
          activeVotes,
          beforeVotePlayers,
          mayorId,
          lang
        );
        setNotebook((prevNb) =>
          appendNotebookTimelineEvent(prevNb, {
            round,
            phaseLabel: lang === 'vi' ? `Ngày ${round}` : `Day ${round}`,
            text:
              lang === 'vi'
                ? `⚖️ Không ai bị treo cổ (${tally.abstainCount > 0 && !tally.isTie ? `${tally.abstainCount} phiếu trắng` : 'hòa phiếu'}).`
                : `⚖️ No execution (${tally.abstainCount > 0 && !tally.isTie ? `${tally.abstainCount} abstain` : 'tied vote'}).`,
            tone: 'info',
            detail: announcementTimelineEvent(tieAnnouncement, lang).detail,
          })
        );
        const tieMsg: ChatMessage = {
          id: `tie_${Date.now()}_${round}`,
          senderId: 'sys',
          senderName: lang === 'vi' ? '🎙️ Quản Trò Máy' : '🎙️ Auto-GM',
          text: tieAnnouncement.chatMessageText,
          timestamp: Date.now(),
          isSystem: true,
        };
        setMessages((prev) => [...prev, tieMsg]);
        setEventBanner(tieAnnouncement.headline);
        const quietEnd = checkWinCondition(beforeVotePlayers, undefined, { lang, quietRounds: round - lastDeathRoundRef.current });
        if (quietEnd.winner) setPendingSoloFinish({ winner: quietEnd.winner, reason: quietEnd.reason, players: beforeVotePlayers, round });
        else
          setPendingNightTransition({
            nextPlayers: beforeVotePlayers,
            nextRound: round + 1,
            nextFrenzy: wolfPupFrenzy,
          });
        setGmAnnouncement(tieAnnouncement);
        sound.playGMAnnouncement('dusk', false, tieAnnouncement.spokenNarration, lang);
        return;
      }

      const victim = beforeVotePlayers.find((p) => p.id === tally.targetId);
      if (!victim) {
        isResolvingVoteRef.current = false;
        return;
      }

      const {
        updatedPlayers,
        wolfPupTriggeredNextNight,
        elderLynchedPenalty,
      } = applyDayLynch(beforeVotePlayers, victim.id, { elderSealActive, lang });
      if (storyRef.current) storyRef.current = recordDay(storyRef.current, { round, before: beforeVotePlayers, after: updatedPlayers, votes: activeVotes, lynchedId: victim.id, counts: tally.counts, elderPenalty: elderLynchedPenalty, mayorId });

      if (elderLynchedPenalty) {
        setElderSealActive(true);
      }

      let effectivePlayers = updatedPlayers;
      const nextFrenzy = Boolean(wolfPupTriggeredNextNight || wolfPupFrenzy);

      const mayorCheck = mayorId
        ? resolveNextMayorIfNeeded(effectivePlayers, mayorId)
        : { nextMayorId: null };
      if (mayorCheck.nextMayorId !== mayorId) {
        setMayorId(mayorCheck.nextMayorId);
        effectivePlayers = effectivePlayers.map((p) => ({
          ...p,
          isMayor: Boolean(mayorCheck.nextMayorId && p.id === mayorCheck.nextMayorId),
        }));
      }

      if (aiBrainRef.current) {
        recordRoundPublicOutcome(aiBrainRef.current, {
          round,
          votes: playerTargetVotes,
          lynchedId: victim.id,
          mayorTransferredToId: mayorCheck.transferredToName ? mayorCheck.nextMayorId : null,
        });
      }

      setPlayers(effectivePlayers);
      setWolfPupFrenzy(nextFrenzy);

      const updatedMe = effectivePlayers.find((p) => p.id === me.id);
      if (me.isAlive && updatedMe && !updatedMe.isAlive) {
        sound.playGhostWail(5);
      }

      const duskAnnouncement = enrichDuskAnnouncementVotes(
        buildDuskGMAnnouncement({
          round,
          beforePlayers: beforeVotePlayers,
          afterPlayers: effectivePlayers,
          lynchedVictim: victim,
          voteCounts: tally.counts,
          votes: playerTargetVotes,
          isTie: false,
          elderLynchedPenalty,
          humanPlayerId: me.id,
          lang,
        }),
        activeVotes,
        beforeVotePlayers,
        mayorId,
        lang
      );

      setNotebook((prevNb) => {
        let nextNb = appendNotebookTimelineEvent(prevNb, announcementTimelineEvent(duskAnnouncement, lang));
        if (mayorCheck.transferredToName) {
          nextNb = appendNotebookTimelineEvent(nextNb, {
            round,
            phaseLabel: lang === 'vi' ? 'Thị Trưởng' : 'Mayor',
            text:
              lang === 'vi'
                ? `👑 Vương miện Thị Trưởng chuyển sang ${mayorCheck.transferredToName}.`
                : `👑 Mayor crown passed to ${mayorCheck.transferredToName}.`,
            tone: 'mayor',
          });
        }
        return nextNb;
      });

      const duskMsg: ChatMessage = {
        id: `lynch_${Date.now()}_${round}`,
        senderId: 'sys',
        senderName: lang === 'vi' ? '🎙️ Quản Trò Máy' : '🎙️ Auto-GM',
        text: mayorCheck.transferredToName
          ? `${duskAnnouncement.chatMessageText}\n👑 ${
              lang === 'vi'
                ? `Thị Trưởng mới: ${mayorCheck.transferredToName} (phiếu bầu x2).`
                : `New Mayor: ${mayorCheck.transferredToName} (x2 vote).`
            }`
          : duskAnnouncement.chatMessageText,
        timestamp: Date.now(),
        isSystem: true,
      };
      setMessages((prev) => [...prev, duskMsg]);

      const winCheck = checkWinCondition(effectivePlayers, victim.id, { lang });
      if (winCheck.isOver) {
        // The lynch announcement (and who died) plays first, then the result screen.
        setEventBanner(duskAnnouncement.headline);
        setGmAnnouncement(duskAnnouncement);
        sound.playGMAnnouncement('dusk', duskAnnouncement.victims.length > 0, duskAnnouncement.spokenNarration, lang, duskAnnouncement.victims);
        setPendingSoloFinish({
          winner: winCheck.winner || 'villagers',
          reason:
            victim.roleId === 'tanner'
              ? `${victim.name} (${ROLES.tanner.name[lang]}) — ${t.winTanner}`
              : winCheck.reason,
          players: effectivePlayers,
          round,
        });
      } else {
        setEventBanner(duskAnnouncement.headline);
        setPendingNightTransition({
          nextPlayers: effectivePlayers,
          nextRound: round + 1,
          nextFrenzy,
        });
        setGmAnnouncement(duskAnnouncement);
        sound.playGMAnnouncement(
          'dusk',
          duskAnnouncement.victims.length > 0,
          duskAnnouncement.spokenNarration,
          lang,
          duskAnnouncement.victims
        );
      }
    },
    [
      votes,
      mayorId,
      players,
      me,
      round,
      wolfPupFrenzy,
      elderSealActive,
      knownWolfIds,
      gameMode,
      roomId,
      finishGame,
      triggerNightRoleCallout,
      gmAnnouncement,
      t,
      lang,
    ]
  );

  // "Chốt" / fast-forward of the vote (Solo): the player is done, but the table is not. Wait (bounded) for bots still answering the player's
  // plea, let the bots that have not voted yet decide one after another (AI first, script after a few seconds), then end the vote.
  // Bot votes land during the waits below, so the resolver must be read at the END (its closure holds the votes it was rendered with).
  const handleResolveDayVotingRef = useRef(handleResolveDayVoting);
  handleResolveDayVotingRef.current = handleResolveDayVoting;
  const handleConfirmVoteEarly = useCallback(async () => {
    if (gameMode === 'online' || phaseRef.current !== 'day_voting' || voteFastForwardingRef.current) return;
    // Ending the vote without having voted is a blank vote, the same as letting the timer run out.
    if (me.isAlive && !votesRef.current.some((v) => v.voterId === me.id && v.targetId)) {
      votesRef.current = castSingleDayVote(votesRef.current, me.id, CAMPFIRE_ABSTAIN_ID, true);
      setVotes(votesRef.current);
      setHasVoted(true);
    }
    const mid = matchInstanceIdRef.current;
    const live = () => phaseRef.current === 'day_voting' && matchInstanceIdRef.current === mid;
    voteFastForwardingRef.current = true;
    try {
      if (soloAiOn() || botVoteSlotsRef.current.pending.size > 0) {
        soloTable.tick(); // the last thing typed is on the table before it is waited for
        soloTable.hurry();
        const pressed = Date.now();
        const nap = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
        // heads of their own are asked at once; the stock talk first answers the player, then votes
        const together = soloAiOn() && soloTable.byBrain();
        const replies = async () => {
          for (let i = 0; i < 30 && (soloTable.pending() || replyLanesRef.current.main?.busy() || replyLanesRef.current.wolf?.busy()) && live(); i++) await nap(300);
        };
        const ballots = async () => {
          if (live() && botVoteSlotsRef.current.pending.size > 0) await botVoteCtrlRef.current?.fastForward();
        };
        if (together) {
          await ballots();
          // every line a head has written goes up before the vote is closed, within the same wait from the press
          while (soloTable.writing() && Date.now() - pressed < FAST_FORWARD_MS && live()) await nap(250);
        } else {
          await replies();
          await ballots();
        }
        if (live()) await nap(1200); // let the table see the final board
      }
      if (isPaused()) await whenResumed();
    } finally {
      voteFastForwardingRef.current = false;
    }
    if (live()) handleResolveDayVotingRef.current(votesRef.current);
  }, [gameMode, me.id, me.isAlive]);

  // A verdict no gate holds (the match ended on it) still folds by itself, whatever is going on: a resting pointer, a
  // private note (kept in the notebook). Only the narrator is waited for, a few seconds at most. The result waits for it.
  const verdictUngated = gameMode === 'online' && gmAnnouncement?.kind === 'dusk' && !onlineMatchView?.gate && gmAnnouncement.id !== deathNewsIdRef.current;
  useEffect(() => {
    if (!verdictUngated) return;
    return foldVerdict(() => sound.isSpeaking(), () => setGmAnnouncement(null));
  }, [verdictUngated, gmAnnouncement?.id]);

  // Dismiss Active GM Announcement (and trigger pending transition to next Night if Dusk in local mode)
  const handleDismissGMAnnouncement = useCallback(() => {
    setGmAnnouncement(null);
    if (gameMode === 'online') return pressGate(gmAnnouncement?.kind === 'dusk' ? 'night' : 'talk', gmAnnouncement?.round);
    if (pendingNightTransition) {
      const { nextPlayers, nextRound, nextFrenzy } = pendingNightTransition;
      setPendingNightTransition(null);
      sound.playNightBell();
      beginNewNight(nextPlayers, nextRound, nextFrenzy);
    }
  }, [gameMode, pendingNightTransition, beginNewNight, gmAnnouncement]);

  // Drain deferred Solo AI night step / night resolve once active skill cutscene queue empties
  useEffect(() => {
    if (skillCutsceneQueue.length > 0 || shellState === 'paused') return;
    if (pendingNightAdvanceRef.current) {
      const action = pendingNightAdvanceRef.current;
      pendingNightAdvanceRef.current = null;
      if (shellState === 'playing' && phase === 'night') {
        if (action === 'resolve_night') {
          handleResolveNight();
        } else if (action === 'advance_night_step') {
          handleAdvanceNightStep();
        }
      }
      return;
    }
  }, [
    skillCutsceneQueue.length,
    shellState,
    phase,
    handleResolveNight,
    handleAdvanceNightStep,
  ]);

  // Handle clicking a 3D character in the Village Circle or Bottom Dock
  const handleSelect3DPlayer = useCallback(
    (targetId: string) => {
      const target = players.find((p) => p.id === targetId);
      if (!target) return;
      if (netDown) return;

      if (
        activePropTool &&
        (phase === 'day_discussion' || phase === 'day_voting')
      ) {
        if (!me.isAlive) {
          setActivePropTool(null);
          return;
        }
        if (!target.isAlive || targetId === me.id) {
          return;
        }
        handleThrowProp(me.id, targetId, activePropTool);
        return;
      }

      if (!target.isAlive) return;
      if (phase === 'day_voting' && (onlineGateRef.current || voteLockKey === `${matchInstanceId}:${round}`)) return;
      // every pick is a stamp: the dock presses the seal in time with this thud
      if (phase === 'day_voting' || phase === 'night') sound.playSealStamp();
      else sound.playCardFlip();

      if (phase === 'day_voting') {
        if (!me.isAlive || targetId === me.id) return;
        // Toggle off if clicking the currently voted player; otherwise switch immediately in 1 click!
        if (selectedTargetId === targetId) {
          setSelectedTargetId(null);
          setHasVoted(false);
          setVotes((prev) => castSingleDayVote(prev, me.id, null));
          if (gameMode === 'online') {
            realtimeClient.sendVote(roomId, me.id, '');
          }
          setEventBanner(
            lang === 'vi'
              ? '⚖️ Đã hủy phiếu bầu — bạn có thể chọn người khác!'
              : '⚖️ Vote cleared — you can pick another player!'
          );
          return;
        }
        const myVoteWeight = me.id === mayorId ? 2 : 1;
        setSelectedTargetId(targetId);
        setVotes((prev) => castSingleDayVote(prev, me.id, targetId));
        setHasVoted(true);
        if (gameMode === 'online') {
          realtimeClient.sendVote(roomId, me.id, targetId);
        }
        setEventBanner(
          `⚖️ ${target.name} (+${myVoteWeight} ${t.votesUnit(myVoteWeight)}${myVoteWeight === 2 ? ' 👑' : ''})`
        );
        return;
      }

      if (phase === 'night' && me.isAlive) {
        pendingNightPickUntilRef.current = Date.now() + 1500;
        if (!isPlayerAwakeAtNight) {
          setEventBanner(`🛡️ ${t.antiCheatNightBadge}`);
          return;
        }
        if (nightLocked) {
          return;
        }

        // Elder Lynch Power-Loss Rule Check
        if (
          me.hasUsedPower &&
          (me.roleId === 'seer' || me.roleId === 'bodyguard' || me.roleId === 'witch')
        ) {
          setEventBanner(
            lang === 'vi'
              ? '⚠️ Quyền năng đã bị phong ấn do dân làng treo cổ nhầm Già Làng!'
              : '⚠️ Your special power is sealed because the village executed the Elder!'
          );
          return;
        }

        if (me.roleId === 'seer' && currentNightStep?.key === 'seer') {
          if (targetId === me.id) return;
          if (hasInspectedTonight) {
            setEventBanner(
              lang === 'vi'
                ? '🔮 Mỗi đêm Tiên Tri chỉ được soi 1 người duy nhất!'
                : '🔮 The Seer may only inspect 1 player per night!'
            );
            return;
          }
          // 2-step Seer confirmation: click to aim, then press "Xác Nhận Soi" to inspect
          setSeerTargetTonightId(targetId);
          setSelectedTargetId(targetId);
          setEventBanner(
            lang === 'vi'
              ? `🔮 Đã chọn ${target.name} — Bấm "Xác Nhận Soi" ở bảng điều khiển để xem phe!`
              : `🔮 Selected ${target.name} — Press "Confirm Inspect" in the console to reveal!`
          );
        } else if (
          (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') &&
          currentNightStep?.key === 'werewolf'
        ) {
          if (wolfPupFrenzy) {
            if (targetId === tonightWolfVictimId) {
              if (secondWolfTargetId) {
                const promoted = players.find((p) => p.id === secondWolfTargetId);
                setTonightWolfVictimId(secondWolfTargetId);
                setSelectedTargetId(secondWolfTargetId);
                setSecondWolfTargetId(null);
                setEventBanner(`🐺 ${promoted?.name || ''}!`);
                if (gameMode === 'online') {
                  realtimeClient.sendNightAction(roomId, {
                    actionType: 'wolf_bite',
                    targetId: secondWolfTargetId,
                  });
                  realtimeClient.sendNightAction(roomId, {
                    actionType: 'wolf_second_bite',
                    targetId: null,
                  });
                }
              } else {
                setTonightWolfVictimId(null);
                setSelectedTargetId(null);
                setEventBanner(lang === 'vi' ? '🐺 Đã bỏ chọn mục tiêu.' : '🐺 Target cleared.');
                if (gameMode === 'online') {
                  realtimeClient.sendNightAction(roomId, {
                    actionType: 'wolf_bite',
                    targetId: null,
                  });
                }
              }
            } else if (targetId === secondWolfTargetId) {
              setSecondWolfTargetId(null);
              const primary = players.find((p) => p.id === tonightWolfVictimId);
              setEventBanner(primary ? `🐺 ${primary.name}!` : '🐺');
              if (gameMode === 'online') {
                realtimeClient.sendNightAction(roomId, {
                  actionType: 'wolf_second_bite',
                  targetId: null,
                });
              }
            } else if (!tonightWolfVictimId) {
              setTonightWolfVictimId(targetId);
              setSelectedTargetId(targetId);
              setEventBanner(`🐺 ${target.name}!`);
              if (gameMode === 'online') {
                realtimeClient.sendNightAction(roomId, {
                  actionType: 'wolf_bite',
                  targetId,
                });
              }
            } else {
              setSecondWolfTargetId(targetId);
              setEventBanner(`🐺 2x: ${target.name}!`);
              if (gameMode === 'online') {
                realtimeClient.sendNightAction(roomId, {
                  actionType: 'wolf_second_bite',
                  targetId,
                });
              }
            }
          } else {
            setTonightWolfVictimId(targetId);
            setSelectedTargetId(targetId);
            setEventBanner(`🐺 ${target.name}!`);
            if (gameMode === 'online') {
              realtimeClient.sendNightAction(roomId, {
                actionType: 'wolf_bite',
                targetId,
              });
            }
          }
        } else if (me.roleId === 'bodyguard' && currentNightStep?.key === 'bodyguard') {
          if (target.protectedLastNight) {
            showActionWarning(
              lang === 'vi'
                ? `🛡️ Không thể bảo vệ cùng một người 2 đêm liên tiếp (${target.name})!`
                : `🛡️ Cannot protect the same player two nights in a row (${target.name})!`
            );
            return;
          }
          setGuardTargetTonightId(targetId);
          setSelectedTargetId(targetId);
          setEventBanner(`🛡️ ${target.name}!`);
          if (gameMode === 'online') {
            realtimeClient.sendNightAction(roomId, {
              actionType: 'guard',
              targetId,
            });
          }
        } else if (me.roleId === 'hunter' && currentNightStep?.key === 'hunter') {
          if (target.id === me.id) {
            showActionWarning(
              lang === 'vi'
                ? '🎯 Thợ Săn không thể tự ghim chính mình!'
                : '🎯 The Hunter cannot mark themselves!'
            );
            return;
          }
          const nextMark = hunterTargetTonightId === targetId ? null : targetId;
          setHunterTargetTonightId(nextMark);
          setSelectedTargetId(nextMark);
          setEventBanner(nextMark ? `🎯 ${target.name}!` : '🎯 —');
          if (gameMode === 'online') {
            realtimeClient.sendNightAction(roomId, {
              actionType: 'hunter_mark',
              targetId: nextMark,
            });
          }
        } else if (me.roleId === 'witch' && currentNightStep?.key === 'witch') {
          if (targetId === me.id) return;
          if (targetId === witchHealTargetTonightId) {
            showActionWarning(
              lang === 'vi'
                ? '🧪 Không thể vừa cứu vừa đầu độc cùng một người!'
                : '🧪 You cannot heal and poison the same player!'
            );
            return;
          }
          if (!witchCanPoison(round, players.length)) {
            showActionWarning(lang === 'vi' ? '🧪 Đêm đầu chưa dùng được' : '🧪 Not on the first night');
          } else if (!me.hasUsedPoison) {
            const nextPoison = witchPoisonTargetId === targetId ? null : targetId;
            setWitchPoisonTargetId(nextPoison);
            setSelectedTargetId(nextPoison);
            if (nextPoison) setEventBanner(`🧪 ${target.name}!`);
            if (gameMode === 'online') {
              realtimeClient.sendNightAction(roomId, {
                actionType: 'witch_poison',
                targetId: nextPoison,
              });
            }
          }
        } else if (me.roleId === 'cupid' && round === 1 && currentNightStep?.key === 'cupid') {
          if (cupidLovers && cupidLovers[0] === targetId && !cupidLovers[1]) {
            setCupidLovers(null);
            setSelectedTargetId(null);
            setEventBanner(
              lang === 'vi' ? '💘 Đã bỏ chọn — hãy chọn 2 Tình Nhân!' : '💘 Cleared — pick 2 Lovers!'
            );
          } else if (!cupidLovers || (cupidLovers[0] && cupidLovers[1])) {
            setCupidLovers([targetId, '']);
            setSelectedTargetId(targetId);
            setEventBanner(
              lang === 'vi'
                ? `💘 Đã chọn 1/2: ${target.name} — Hãy chọn thêm 1 người nữa!`
                : `💘 Selected 1/2: ${target.name} — Pick 1 more player!`
            );
          } else if (cupidLovers[0] && !cupidLovers[1] && cupidLovers[0] !== targetId) {
            const pair: [string, string] = [cupidLovers[0], targetId];
            setCupidLovers(pair);
            setSelectedTargetId(pair[0]);
            setEventBanner(`💘 2/2: ${target.name}!`);
            if (gameMode === 'online') {
              realtimeClient.sendNightAction(roomId, {
                actionType: 'cupid_link',
                targetId: pair[0],
                secondTargetId: pair[1],
              });
            }
          }
        } else if (
          me.roleId === 'doppelganger' &&
          round === 1 &&
          currentNightStep?.key === 'doppelganger'
        ) {
          if (targetId === me.id) return;
          setDoppelgangerTargetId(targetId);
          setSelectedTargetId(targetId);
          setNotebook((prevNb) =>
            appendNotebookTimelineEvent(prevNb, {
              round,
              phaseLabel: lang === 'vi' ? 'Nhân Bản' : 'Doppelgänger',
              text:
                lang === 'vi'
                  ? `🪞 Đã chọn ${target.name} làm hình mẫu sao chép vai trò.`
                  : `🪞 Picked ${target.name} as your role model.`,
              tone: 'clue',
            })
          );
          setEventBanner(
            lang === 'vi'
              ? `🪞 Đã chọn hình mẫu: ${target.name}!`
              : `🪞 Selected model: ${target.name}!`
          );
          if (gameMode === 'online') {
            realtimeClient.sendNightAction(roomId, {
              actionType: 'doppelganger_pick',
              targetId,
            });
          }
        }
      } else if (phase !== 'night') {
        setSelectedTargetId(targetId);
      }
    },
    [
      players,
      activePropTool,
      phase,
      me,
      selectedTargetId,
      votes,
      gameMode,
      roomId,
      isPlayerAwakeAtNight,
      currentNightStep,
      hasInspectedTonight,
      wolfPupFrenzy,
      tonightWolfVictimId,
      secondWolfTargetId,
      nightLocked,
      witchHealTargetTonightId,
      witchPoisonTargetId,
      cupidLovers,
      round,
      handleThrowProp,
      showActionWarning,
      enqueueSkillCutscenes,
      mayorId,
      t,
      lang,
      netDown,
      voteLockKey,
      matchInstanceId,
    ]
  );

  // Confirm 2-step Seer inspection after selecting a target (BUG-25, BUG-27, BUG-38)
  // Night-Aim Hunter "Không ghim": explicit empty mark (null) so bots never fill it in and no bullet is armed
  const handleHunterNoMark = useCallback(() => {
    if (phase !== 'night' || me.roleId !== 'hunter' || currentNightStep?.key !== 'hunter') return;
    if (nightLocked) return;
    sound.playCardFlip();
    setHunterTargetTonightId(null);
    setSelectedTargetId(null);
    if (gameMode === 'online') {
      realtimeClient.sendNightAction(roomId, { actionType: 'hunter_mark', targetId: null });
    }
  }, [phase, me.roleId, currentNightStep, gameMode, roomId, nightLocked]);

  const handleConfirmSeerInspect = useCallback(() => {
    if (
      phase !== 'night' ||
      !me.isAlive ||
      me.roleId !== 'seer' ||
      me.hasUsedPower ||
      currentNightStep?.key !== 'seer' ||
      hasInspectedTonight ||
      isSeerInspectPending ||
      nightLocked
    ) {
      return;
    }
    const targetId = seerTargetTonightId || selectedTargetId;
    if (!targetId || targetId === me.id) return;
    const target = players.find((p) => p.id === targetId && p.isAlive);
    if (!target) return;
    sound.playSealStamp();

    if (gameMode === 'online') {
      setIsSeerInspectPending(true);
      setSeerTargetTonightId(targetId);
      setSelectedTargetId(targetId);
      setEventBanner(
        lang === 'vi'
          ? `🔮 Đang soi thân phận ${target.name}...`
          : `🔮 Inspecting ${target.name}...`
      );
      realtimeClient.sendNightAction(roomId, {
        actionType: 'seer_inspect',
        targetId,
      });
      return;
    }

    setHasInspectedTonight(true);
    setSeerTargetTonightId(targetId);
    setSelectedTargetId(targetId);
    const isWolf = target.roleId === 'werewolf' || target.roleId === 'wolf_pup';
    setSuspectTags((prev) => ({
      ...prev,
      [targetId]: isWolf ? 'wolf_suspect' : 'trusted',
    }));
    const resText = `${target.name}: ${
      isWolf ? `🐺 ${ROLES.werewolf.name[lang]}` : `🛡️ ${ROLES.villager.name[lang]}`
    }`;
    setNotebook((prevNb) => {
      const withEntry = updateNotebookPlayerEntry(prevNb, targetId, {
        trust: isWolf ? 'wolf_lock' : 'trusted',
        guessedRole: isWolf ? 'werewolf' : 'unknown',
      });
      return appendNotebookTimelineEvent(withEntry, {
        round,
        phaseLabel: lang === 'vi' ? `Đêm ${round}` : `Night ${round}`,
        text: `🔮 ${isWolf ? resText : HUD[lang].notWolf(target.name)}`,
        tone: 'clue',
      });
    });
    setSeerInspectResult(resText);
    setEventBanner(`🔮 ${resText}`);
    const seerCutscenes = buildNightSkillCutsceneForStep({
      stepKey: 'seer',
      players,
      actions: { seerTargetId: targetId },
      round,
      includeSeerAlignment: true,
      lang,
    }).filter((ev) => !playedLocalCutscenesRef.current.has(ev.id));
    if (seerCutscenes.length > 0) {
      seerCutscenes.forEach((ev) => playedLocalCutscenesRef.current.add(ev.id));
      enqueueSkillCutscenes(seerCutscenes);
    }
  }, [
    phase,
    me,
    currentNightStep,
    hasInspectedTonight,
    isSeerInspectPending,
    seerTargetTonightId,
    selectedTargetId,
    players,
    round,
    lang,
    gameMode,
    roomId,
    onlineMatchView?.hasConfirmedNightStep,
    triggerNightRoleCallout,
    enqueueSkillCutscenes,
  ]);

  handleResolveNightRef.current = handleResolveNight;
  handleJumpToMyNightTurnRef.current = handleJumpToMyNightTurn;

  // Fast-Forward / Advance Phase Handler (AI Practice only; Online mode is server-paced with consensus Day Ready)
  const handleAdvancePhaseFast = useCallback(() => {
    if (gameMode === 'online') return;
    if (phase === 'night') {
      if (myNightStepIdx !== -1 && nightStepIndex < myNightStepIdx) {
        handleJumpToMyNightTurn();
      } else {
        handleResolveNight({ skip: true });
      }
    } else if (phase === 'day_discussion') {
      handleStartDayVoting();
    } else if (phase === 'day_voting') {
      void handleConfirmVoteEarly();
    }
  }, [
    phase,
    myNightStepIdx,
    nightStepIndex,
    handleJumpToMyNightTurn,
    handleResolveNight,
    handleStartDayVoting,
    handleConfirmVoteEarly,
    gameMode,
    me.isHost,
    roomId,
    lang,
  ]);

  // Quick helper to switch to an active night role if the player was dealt a passive role in AI Practice
  const handleSwitchToActiveNightRole = useCallback(() => {
    const activeRoles: RoleId[] = ['seer', 'witch', 'werewolf', 'bodyguard'];
    const nextRole = activeRoles.find((r) => r !== me.roleId) || 'seer';
    sound.playCardFlip();
    setPreferredRole(nextRole);
    handleStartMatch(villageSize, nextRole, gameMode);
  }, [me.roleId, villageSize, gameMode, handleStartMatch]);

  // Toggle Suspect / Trusted tag on a player seat (and sync to Agrou Deduction Notebook)
  const handleTogglePlayerSuspectTag = useCallback(
    (playerId: string, forcedTag?: 'wolf_suspect' | 'trusted') => {
      sound.playCardFlip();
      setSuspectTags((prev) => {
        const current = prev[playerId];
        const next: 'wolf_suspect' | 'trusted' | undefined = forcedTag
          ? current === forcedTag
            ? undefined
            : forcedTag
          : current === 'wolf_suspect'
          ? 'trusted'
          : current === 'trusted'
          ? undefined
          : 'wolf_suspect';
        setNotebook((prevNb) =>
          updateNotebookPlayerEntry(prevNb, playerId, {
            trust:
              next === 'wolf_suspect'
                ? 'suspicious'
                : next === 'trusted'
                ? 'trusted'
                : 'unknown',
          })
        );
        return { ...prev, [playerId]: next };
      });
    },
    []
  );

  // Server-Authoritative Online Countdown Interval (500ms tick synced to server clock offset)
  useEffect(() => {
    if ((shellState !== 'playing' && shellState !== 'paused') || gameMode !== 'online' || !onlineMatchView) return;
    const syncTimer = () => {
      const endsAt = onlinePhaseEndsAtRef.current;
      if (!endsAt) {
        setTimerSeconds(0);
        return;
      }
      const remaining = Math.max(
        0,
        Math.ceil((endsAt - (Date.now() + onlineClockOffsetRef.current)) / 1000)
      );
      setTimerSeconds(capOnlineCountdown(remaining, onlineStepCapSecRef.current));
    };
    syncTimer();
    const id = window.setInterval(syncTimer, 500);
    return () => window.clearInterval(id);
  }, [shellState, gameMode, onlineMatchView]);

  // Countdown Timer Effect (AI Practice / local only — disabled in server-authoritative Online mode)
  useEffect(() => {
    const isBeginnerUiPaused =
      gameMode === 'ai_practice' && (isNotebookOpen || activeDrawer !== 'none');
    clockHeldRef.current = isBeginnerUiPaused;
    if (
      gameMode === 'online' ||
      shellState !== 'playing' ||
      phase === 'game_over' ||
      phase === 'lobby' ||
      showOnboardingTour ||
      showMyRoleModal ||
      showRoleList ||
      isBeginnerUiPaused ||
      Boolean(gmAnnouncement) ||
      Boolean(nightDeathCinematic) ||
      Boolean(activeNightScene)
    )
      return;
    const timer = setInterval(() => {
      setTimerSeconds((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [
    shellState,
    gameMode,
    phase,
    showOnboardingTour,
    showMyRoleModal,
    showRoleList,
    isNotebookOpen,
    activeDrawer,
    gmAnnouncement,
    nightDeathCinematic,
    activeNightScene,
  ]);

  const canAutoAdvanceOnZero = shouldAutoAdvanceOnTimerZero({
    shellState,
    phase,
    showOnboardingTour,
    isPlayerAwakeAtNight,
    isHumanAlive: Boolean(me?.isAlive),
    hasHumanVoted: hasVoted,
    hasActiveGMAnnouncement:
      Boolean(gmAnnouncement) || Boolean(nightDeathCinematic) || Boolean(activeNightScene) || Boolean(pendingSoloFinish),
  });

  // Trigger step-by-step Auto-GM progression when timer reaches 0 (NEVER runs in server-authoritative Online mode!)
  useEffect(() => {
    if (gameMode === 'online') return;
    if (shellState !== 'playing' || !timeUp || !canAutoAdvanceOnZero) {
      return;
    }
    const stepGuardKey = `${matchInstanceId}-${round}-${phase}-${nightStepIndex}`;
    if (lastAutoAdvancedKeyRef.current === stepGuardKey) {
      return;
    }
    lastAutoAdvancedKeyRef.current = stepGuardKey;

    if (phase === 'night') {
      const nextHunterTarget = resolveHunterTimeoutTarget(
        currentNightStep?.key,
        isPlayerAwakeAtNight && me.roleId === 'hunter' && me.isAlive && !me.hasUsedPower,
        hunterTargetTonightId
      );
      if (nextHunterTarget !== hunterTargetTonightId) {
        setHunterTargetTonightId(nextHunterTarget);
        handleAdvanceNightStep({ hunterTargetId: nextHunterTarget });
      } else {
        handleAdvanceNightStep();
      }
    } else if (phase === 'day_discussion') {
      handleStartDayVoting();
    } else if (phase === 'day_voting') {
      if (me.isAlive && !hasVoted) {
        const autoVotes = castSingleDayVote(votes, me.id, CAMPFIRE_ABSTAIN_ID, true);
        setVotes(autoVotes);
        setHasVoted(true);
        handleResolveDayVoting(autoVotes);
      } else {
        handleResolveDayVoting();
      }
    } else {
      handleAdvancePhaseFast();
    }
  }, [
    gameMode,
    shellState,
    timeUp,
    canAutoAdvanceOnZero,
    matchInstanceId,
    round,
    phase,
    nightStepIndex,
    currentNightStep?.key,
    isPlayerAwakeAtNight,
    me.isAlive,
    me.id,
    me.roleId,
    me.hasUsedPower,
    hunterTargetTonightId,
    hasVoted,
    votes,
    handleAdvanceNightStep,
    handleStartDayVoting,
    handleResolveDayVoting,
    handleAdvancePhaseFast,
  ]);

  // Persist active AI Practice match snapshot to sessionStorage so F5 reload can offer instant resume (BUG-09)
  const lastSnapshotPhaseKeyRef = useRef('');
  const flushSnapshotRef = useRef<(() => void) | null>(null);
  // A phone closes or hides a tab with no warning: write what the debounce below still holds.
  useEffect(() => {
    const flush = (e: Event) => {
      if (e.type === 'pagehide' || document.hidden) flushSnapshotRef.current?.();
      if (e.type === 'pagehide') flushSnapshotRef.current = null; // the visibilitychange that follows writes nothing more
    };
    addEventListener('pagehide', flush);
    addEventListener('visibilitychange', flush);
    return () => (removeEventListener('pagehide', flush), removeEventListener('visibilitychange', flush));
  }, []);
  useEffect(() => {
    if (shellState !== 'paused') flushSnapshotRef.current = null; // a finished or abandoned match is not written back
    // Recorded: drop the snapshot. This effect runs in the same commit as finishGame and may have just rewritten it.
    if (gameMode === 'ai_practice' && phase === 'game_over') return clearSavedAIMatchSnapshot();
    if (
      shellState !== 'playing' ||
      gameMode !== 'ai_practice' ||
      phase === 'lobby' ||
      showOnboardingTour
    ) {
      return;
    }
    const save = () => {
    try {
      const snap: SavedAIMatchSnapshot = {
        savedAt: Date.now(),
        dawnKilledNames: lastDawnAnnouncement?.victims.map((v) => v.name),
        dawnKilledIds: lastDawnAnnouncement?.victims.map((v) => v.id),
        lastDawn: lastDawnAnnouncement ?? undefined,
        players,
        phase,
        round,
        nightStepIndex,
        roleDeck: soloRoleDeck,
        seerTargetTonightId,
        botWitchActed: botWitchActedTonightRef.current,
        timerSeconds: countdown.get(),
        mayorId,
        wolfPupFrenzy,
        elderSealActive,
        votes,
        hasVoted,
        voteLocked: voteLockKey === `${matchInstanceId}:${round}` || undefined,
        // a long day of a big village is well past sixty lines
        messages: messages.slice(-200),
        dayStartedAt: dayStartedAtRef.current || undefined,
        notebook,
        suspectTags,
        doppelgangerTargetId,
        cupidLovers,
        tonightWolfVictimId,
        secondWolfTargetId,
        guardTargetTonightId,
        hunterTargetTonightId,
        witchHealTargetTonightId,
        witchPoisonTargetId,
        hasInspectedTonight,
        nightConfirmed: (phase === 'night' && nightConfirmedRound === round) || undefined,
        seerInspectResult,
        knownWolfIds,
        villageSize,
        preferredRole,
        preferredStoryline,
        aiBrain: aiBrainRef.current,
        cursedWolfSince: serializeCursedWolfSince(),
        eventBanner,
        roleCardUnread: isRoleCardInitialOpen || undefined,
        dawnBoard: (!pendingNightTransition && (gmAnnouncement ?? pendingDawnAfterDeath)) || undefined,
        tutorial: tutorialTipsOn(),
        pendingNight: pendingNightTransition ?? undefined,
        verdict: (pendingNightTransition && gmAnnouncement) || undefined,
        finished: pendingSoloFinish ?? undefined,
        story: storyRef.current,
        botMinds: botMindsRef.current,
        roomId,
      };
      sessionStorage.setItem(ACTIVE_MATCH_SNAPSHOT_KEY, JSON.stringify(snap));
    } catch {
      // ignore quota errors
    }
    };
    flushSnapshotRef.current = save;
    // Phase/round/step changes, every ballot and a verdict are saved right away; other state changes are debounced.
    const nightKey = [tonightWolfVictimId, secondWolfTargetId, guardTargetTonightId, hunterTargetTonightId, witchHealTargetTonightId, witchPoisonTargetId, seerTargetTonightId, hasInspectedTonight, nightConfirmedRound, doppelgangerTargetId, cupidLovers].join();
    const phaseKey = `${nightKey}|${phase}|${round}|${nightStepIndex}|${pendingNightTransition ? 'verdict' : ''}|${pendingSoloFinish ? 'finished' : ''}|${isRoleCardInitialOpen}|${(gmAnnouncement ?? pendingDawnAfterDeath)?.id}|${voteLockKey}|${votes.map((v) => v.voterId + v.targetId).join()}`;
    if (phaseKey !== lastSnapshotPhaseKeyRef.current) {
      lastSnapshotPhaseKeyRef.current = phaseKey;
      save();
      return;
    }
    const tid = window.setTimeout(save, 3000);
    return () => window.clearTimeout(tid);
  }, [
    shellState,
    gameMode,
    showOnboardingTour,
    isRoleCardInitialOpen,
    pendingNightTransition,
    gmAnnouncement,
    pendingDawnAfterDeath,
    pendingSoloFinish,
    players,
    phase,
    round,
    nightStepIndex,
    mayorId,
    wolfPupFrenzy,
    elderSealActive,
    votes,
    hasVoted,
    messages,
    notebook,
    suspectTags,
    doppelgangerTargetId,
    cupidLovers,
    tonightWolfVictimId,
    secondWolfTargetId,
    guardTargetTonightId,
    hunterTargetTonightId,
    witchHealTargetTonightId,
    witchPoisonTargetId,
    hasInspectedTonight,
    seerTargetTonightId,
    nightConfirmedRound,
    soloRoleDeck,
    seerInspectResult,
    knownWolfIds,
    villageSize,
    preferredRole,
    preferredStoryline,
    eventBanner,
    voteLockKey,
  ]);

  const resumeVoteRef = useRef<{ mayorId: string | null; wolfIds: string[]; locked?: boolean } | null>(null);
  useEffect(() => {
    const resume = resumeVoteRef.current;
    if (!resume) return;
    resumeVoteRef.current = null;
    scheduleBotDayVotes(resume.mayorId, resume.wolfIds);
    if (resume.locked) void handleConfirmVoteEarly();
  });
  const handleResumeSavedMatch = useCallback(() => {
    if (!savedMatchSnapshot) return;
    sound.playCardFlip();
    const restoredWitchHeal =
      savedMatchSnapshot.witchHealTargetTonightId !== undefined
        ? savedMatchSnapshot.witchHealTargetTonightId
        : savedMatchSnapshot.witchSaveUsedTonight
        ? savedMatchSnapshot.tonightWolfVictimId
        : null;
    botWitchActedTonightRef.current =
      savedMatchSnapshot.botWitchActed ?? Boolean(restoredWitchHeal || savedMatchSnapshot.witchPoisonTargetId);
    const resumedMe =
      savedMatchSnapshot.players.find((p) => p.id === currentUser.id) ||
      savedMatchSnapshot.players[0];
    const restoredSelectedTarget =
      savedMatchSnapshot.phase === 'day_voting'
        ? savedMatchSnapshot.votes.find((v) => v.voterId === resumedMe?.id)?.targetId ?? null
        : savedMatchSnapshot.phase !== 'night' || !resumedMe
        ? null
        : resumedMe.roleId === 'werewolf' || resumedMe.roleId === 'wolf_pup'
        ? savedMatchSnapshot.tonightWolfVictimId
        : resumedMe.roleId === 'bodyguard'
        ? savedMatchSnapshot.guardTargetTonightId
        : resumedMe.roleId === 'seer'
        ? savedMatchSnapshot.seerTargetTonightId ?? null
        : resumedMe.roleId === 'hunter'
        ? savedMatchSnapshot.hunterTargetTonightId ?? null
        : resumedMe.roleId === 'witch'
        ? savedMatchSnapshot.witchPoisonTargetId ?? restoredWitchHeal
        : resumedMe.roleId === 'doppelganger'
        ? savedMatchSnapshot.doppelgangerTargetId
        : drewThePair(resumedMe)
        ? savedMatchSnapshot.cupidLovers?.[1] ?? savedMatchSnapshot.cupidLovers?.[0] ?? null
        : null;
    const restoredStoryline = savedMatchSnapshot.preferredStoryline || preferredStoryline;
    aiBrainRef.current =
      savedMatchSnapshot.aiBrain ??
      createAIMatchBrain(savedMatchSnapshot.players, restoredStoryline, currentUser.id);
    restoreCursedWolfSince(savedMatchSnapshot.cursedWolfSince);
    // ponytail: tips already read can show once more; save the seen set if that grates.
    setTutorialTips(Boolean(savedMatchSnapshot.tutorial));
    storyRef.current = savedMatchSnapshot.story ?? null;
    botMindsRef.current = savedMatchSnapshot.botMinds ?? emptyMinds();
    dropLostCalls(botMindsRef.current);
    if (botMindsRef.current.table) tableReload(botMindsRef.current.table);
    gallowsDefenseScheduledRoundRef.current = -1;
    setGameMode('ai_practice');
    setOnlineMatchView(null);
    setActiveOnlineRoomCode(null);
    setPlayers(savedMatchSnapshot.players);
    setPhase(savedMatchSnapshot.phase);
    setRound(savedMatchSnapshot.round);
    setNightStepIndex(savedMatchSnapshot.nightStepIndex);
    setTimerSeconds(Math.max(5, savedMatchSnapshot.timerSeconds));
    setSelectedTargetId(restoredSelectedTarget);
    setMayorId(savedMatchSnapshot.mayorId);
    setWolfPupFrenzy(savedMatchSnapshot.wolfPupFrenzy);
    setElderSealActive(Boolean(savedMatchSnapshot.elderSealActive));
    setVotes(savedMatchSnapshot.votes);
    setHasVoted(savedMatchSnapshot.hasVoted);
    setVoteLockKey(savedMatchSnapshot.voteLocked ? `${matchInstanceIdRef.current}:${savedMatchSnapshot.round}` : '');
    setMessages(savedMatchSnapshot.messages);
    // the day goes on from where it was: a reload must neither hide what was said today nor bring yesterday back
    dayStartedAtRef.current = savedMatchSnapshot.dayStartedAt ?? [...savedMatchSnapshot.messages].reverse().find((m) => m.isSystem && m.id.startsWith('sys_dawn_'))?.timestamp ?? 0;
    if (savedMatchSnapshot.phase === 'day_discussion' || savedMatchSnapshot.phase === 'day_voting') dayKeyRef.current = `${matchInstanceIdRef.current}:${savedMatchSnapshot.round}`;
    setNotebook(savedMatchSnapshot.notebook || createInitialNotebook());
    setSuspectTags(savedMatchSnapshot.suspectTags || {});
    setDoppelgangerTargetId(savedMatchSnapshot.doppelgangerTargetId);
    setCupidLovers(savedMatchSnapshot.cupidLovers);
    setTonightWolfVictimId(savedMatchSnapshot.tonightWolfVictimId);
    setSecondWolfTargetId(savedMatchSnapshot.secondWolfTargetId || null);
    setGuardTargetTonightId(savedMatchSnapshot.guardTargetTonightId);
    setHunterTargetTonightId(savedMatchSnapshot.hunterTargetTonightId);
    setWitchHealTargetTonightId(restoredWitchHeal);
    setWitchPoisonTargetId(savedMatchSnapshot.witchPoisonTargetId);
    setHasInspectedTonight(Boolean(savedMatchSnapshot.hasInspectedTonight));
    setSeerInspectResult(savedMatchSnapshot.seerInspectResult || null);
    setKnownWolfIds(
      Array.isArray(savedMatchSnapshot.knownWolfIds) ? savedMatchSnapshot.knownWolfIds : []
    );
    setSoloRoleDeck(savedMatchSnapshot.roleDeck?.length ? savedMatchSnapshot.roleDeck : savedMatchSnapshot.players.map((p) => p.roleId));
    setSeerTargetTonightId(savedMatchSnapshot.seerTargetTonightId ?? null);
    setVillageSize(savedMatchSnapshot.villageSize || savedMatchSnapshot.players.length);
    setPreferredRole(savedMatchSnapshot.preferredRole || 'random');
    if (savedMatchSnapshot.preferredStoryline) {
      setPreferredStoryline(savedMatchSnapshot.preferredStoryline);
    }
    setEventBanner(savedMatchSnapshot.eventBanner || '');
    setSavedMatchSnapshot(null);
    resumingNightRef.current = savedMatchSnapshot.phase === 'night';
    setNightConfirmedRound(savedMatchSnapshot.nightConfirmed ? savedMatchSnapshot.round : 0);
    // the drain effect below resolves the night once the restored table has rendered
    if (savedMatchSnapshot.nightConfirmed) pendingNightAdvanceRef.current = 'resolve_night';
    setLastDawnAnnouncement(savedMatchSnapshot.lastDawn ?? null);
    setShellState('playing');
    if (savedMatchSnapshot.roleCardUnread) {
      setIsRoleCardInitialOpen(true);
      setShowMyRoleModal(true);
    }
    if (!savedMatchSnapshot.finished && savedMatchSnapshot.dawnBoard) setGmAnnouncement(savedMatchSnapshot.dawnBoard);
    if (savedMatchSnapshot.finished) {
      // Straight to the result: finishGame records it once and drops the snapshot.
      if (savedMatchSnapshot.roomId) setRoomId(savedMatchSnapshot.roomId);
      setPendingSoloFinish(savedMatchSnapshot.finished);
    } else if (savedMatchSnapshot.pendingNight) {
      // Decided already: put the board back up; "continue" starts the night as it would have.
      isResolvingVoteRef.current = true;
      setPendingNightTransition(savedMatchSnapshot.pendingNight);
      setGmAnnouncement(savedMatchSnapshot.verdict ?? null);
    } else if (savedMatchSnapshot.phase === 'day_voting') {
      // Armed after the restored players/round/votes have rendered: this closure still sees the boot-time village.
      resumeVoteRef.current = { mayorId: savedMatchSnapshot.mayorId, wolfIds: savedMatchSnapshot.knownWolfIds ?? [], locked: savedMatchSnapshot.voteLocked };
    }
    // A day resumed mid-talk needs nothing lined up: the bots' table starts talking again by itself.
  }, [savedMatchSnapshot, preferredStoryline, currentUser.id, scheduleBotDayVotes, lang]);

  // A decided match has nothing to offer on the title screen: open its result at once.
  useEffect(() => {
    // Not over an Online match that this reload is about to rejoin, nor over an invite link.
    if (savedMatchSnapshot?.finished && !readActiveOnlineRoomCode() && !openedFromLink()) handleResumeSavedMatch();
  }, []);

  const handleDismissSavedMatch = useCallback(() => {
    clearSavedAIMatchSnapshot();
    setSavedMatchSnapshot(null);
  }, []);

  const showCameraToast = useCallback((text: string) => {
    setCameraModeToast(text);
    if (cameraToastTimerRef.current) window.clearTimeout(cameraToastTimerRef.current);
    cameraToastTimerRef.current = window.setTimeout(() => setCameraModeToast(null), 1800);
  }, []);

  // Only the player changes this. While the game holds the camera (sleep, death film, verdict, result) the 3D rig
  // overrides the view, and the choice shows as soon as the game lets go. B is for sleep only: at the other three
  // moments the key does nothing, or it would name a view nobody can see.
  const cameraHeldRef = useRef(false);
  const chooseCamera = useCallback((view: CameraViewPreset) => {
    sound.playCardFlip();
    if (!isDirectLookCameraPreset(view) && document.pointerLockElement) document.exitPointerLock();
    setCameraPreset(view);
    setCameraPicks((n) => n + 1);
    showCameraToast(`${MENU_TEXT[lang].views[view]} · ${CAMERA_VIEWS.indexOf(view) + 1}/${CAMERA_VIEWS.length}`);
  }, [lang, showCameraToast]);

  // Return to own wooden stool around the campfire (Button / Click own stool / [X])
  // Phones: the thumbstick and jump stay off the village until the player gets up ("walk" beside the emotes).
  const [walkPad, setWalkPad] = useState(false);
  useEffect(() => setWalkPad(false), [phase, round]);
  const walking = walkPad || isUserRoaming;
  const handleReturnToSeat = useCallback(() => {
    setWalkPad(false);
    sound.playCardFlip();
    setReturnToSeatTrigger((n) => n + 1);
    setReturnToSeatSeq((n) => n + 1);
    setIsUserRoaming(false);
    setAimedOwnSeat(false);
  }, []);

  // Mutually exclusive panel/drawer/popover controls (BUG-11)
  const toggleNotebookPanel = useCallback(() => {
    setIsNotebookOpen((open) => {
      const next = !open;
      if (next) {
        setActiveDrawer('none');
        setActiveToolPopover('none');
      }
      return next;
    });
  }, []);

  const toggleDrawerPanel = useCallback((drawer: DrawerTool) => {
    setActiveDrawer((cur) => {
      const next = cur === drawer ? 'none' : drawer;
      if (next !== 'none') {
        setIsNotebookOpen(false);
        setActiveToolPopover('none');
      }
      return next;
    });
  }, []);

  const toggleToolPopoverPanel = useCallback((popover: 'props') => {
    setActiveToolPopover((cur) => {
      const next = cur === popover ? 'none' : popover;
      if (next !== 'none') {
        setIsNotebookOpen(false);
        setActiveDrawer('none');
      }
      return next;
    });
  }, []);

  const openRoleCardModal = useCallback(() => {
    sound.playCardFlip();
    setActiveToolPopover('none');
    setIsNotebookOpen(false);
    setIsRoleCardInitialOpen(false);
    setShowMyRoleModal(true);
  }, []);

  const openPauseModal = useCallback(() => {
    // the sheet does not render beside a drawer: with the chat open the match paused behind nothing
    setActiveDrawer('none');
    setActiveToolPopover('none');
    setIsNotebookOpen(false);
    setShellState('paused');
  }, []);

  // Back never leaves a match: it opens the pause sheet, and the sheet itself closes on the next one.
  useBack(shellState === 'playing' || shellState === 'paused' || shellState === 'gameover', () => {
    if (shellState === 'playing') openPauseModal();
    else if (shellState === 'paused') setShellState('playing');
  }, true);
  useBack(activeToolPopover !== 'none', () => setActiveToolPopover('none'));

  // Silent on purpose: only the wolves' and the victim's screens have a film, so any sound here names them.
  const handleDismissNightDeathCinematic = useCallback(() => {
    setNightDeathCinematic(null);
    if (pendingDawnAfterDeath) {
      const nextDawn = pendingDawnAfterDeath;
      setPendingDawnAfterDeath(null);
      setGmAnnouncement(withoutToldReason(nextDawn, nightDeathCinematic?.reasonText));
    }
  }, [pendingDawnAfterDeath, nightDeathCinematic]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const isEscape = e.key === 'Escape' || e.code === 'Escape';

      // Handle Escape even when focus is inside an input/textarea/select so modals & drawers always close cleanly.
      if (isEscape) {
        if (shellState === 'gm_host' || shellState === 'gm_player') {
          if (activeDrawer !== 'none') {
            e.preventDefault();
            setActiveDrawer('none');
          }
          return;
        }
        if (nightDeathCinematic) {
          e.preventDefault();
          handleDismissNightDeathCinematic();
          return;
        }
        if (gmAnnouncement) {
          e.preventDefault();
          if (!verdictHeldRef.current) handleDismissGMAnnouncement();
          return;
        }
        e.preventDefault();
        if (freeLook360 || document.pointerLockElement) {
          setFreeLook360(false);
          if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
            document.exitPointerLock();
          }
          return;
        }
        if (showOnboardingTour) {
          try {
            localStorage.setItem('werewolf_3d_tour_done', '1');
          } catch {
            // storage blocked: still close the tour
          }
          setShowOnboardingTour(false);
        } else if (showAvatarLocker) {
          setShowAvatarLocker(false);
        } else if (isNotebookOpen) {
          setIsNotebookOpen(false);
        } else if (showProfileModal) {
          setShowProfileModal(false);
          setInitialAccountTab(null);
        } else if (showMyRoleModal && shellState !== 'paused') {
          setShowMyRoleModal(false);
        } else if (lobbyModalState.isOpen) {
          // RoomLobbyModal closes itself on Escape, and refuses while a match is starting.
        } else if (showRoleList) {
          setShowRoleList(false);
        } else if (activeDrawer !== 'none') {
          setActiveDrawer('none');
        } else if (activeToolPopover !== 'none') {
          setActiveToolPopover('none');
        } else if (activePropTool !== null) {
          setActivePropTool(null);
        } else if (shellState === 'playing') {
          openPauseModal();
        } else if (shellState === 'paused') {
          setShellState('playing');
        }
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;

      // In standalone real-life GM mode, ignore 3D game shortcuts
      if (shellState === 'gm_host' || shellState === 'gm_player') {
        return;
      }

      // Camera: also with chat, notes or the role card open, and while the game holds the view.
      if (e.code === 'KeyB') {
        if (!e.repeat && shellState !== 'title' && !cameraHeldRef.current && !flatVillage && !showOnboardingTour && !showAvatarLocker && !showProfileModal && !lobbyModalState.isOpen) {
          chooseCamera(getNextCameraPreset(cameraPreset));
        }
        return;
      }

      if (shellState === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        const activeEl = document.activeElement as HTMLElement | null;
        const activeTag = activeEl?.tagName;
        const isInteractiveFocused =
          activeTag === 'BUTTON' ||
          activeTag === 'A' ||
          activeTag === 'INPUT' ||
          activeTag === 'TEXTAREA' ||
          activeTag === 'SELECT' ||
          Boolean(activeEl?.closest('[role="dialog"], [role="menu"]'));
        const isTitleModalOrMenuOpen =
          lobbyModalState.isOpen ||
          showAvatarLocker ||
          showProfileModal ||
          activeDrawer !== 'none' ||
          showOnboardingTour ||
          Boolean(document.querySelector('[role="dialog"], [data-testid="guide-options-menu"]'));
        // Never start over an unfinished match from the keyboard: the buttons ask first.
        if (!isInteractiveFocused && !isTitleModalOrMenuOpen && !savedMatchSnapshot) {
          e.preventDefault();
          giveUpLobbySeat();
          handleStartMatch(
            villageSize,
            preferredRole,
            'ai_practice',
            undefined,
            undefined,
            undefined,
            undefined,
            true
          );
        }
        return;
      }

      // A button focused inside an open dialog (replay voice, mute...) keeps its own Enter/Space.
      if ((e.code === 'Enter' || e.code === 'Space') && targetEl?.closest('button') && targetEl.closest('[aria-modal="true"]')) return;

      if (shellState === 'playing' && nightDeathCinematic && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        if (!midTyping()) handleDismissNightDeathCinematic();
        return;
      }

      if (shellState === 'playing' && gmAnnouncement && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        if (!verdictHeldRef.current && !midTyping()) handleDismissGMAnnouncement();
        return;
      }

      if (e.code === 'KeyP') {
        if (
          showOnboardingTour ||
          showAvatarLocker ||
          showProfileModal ||
          lobbyModalState.isOpen ||
          (shellState !== 'paused' && Boolean(gmAnnouncement || nightDeathCinematic))
        ) {
          return;
        }
        e.preventDefault();
        if (shellState === 'playing') {
          // The first card, not yet acknowledged, only steps aside: it is back after the pause.
          if (!isRoleCardInitialOpen) setShowMyRoleModal(false);
          setActiveDrawer('none');
          openPauseModal();
        } else if (shellState === 'paused') {
          setShellState('playing');
        }
        return;
      }

      const hasBlockingModal =
        shellState !== 'playing' ||
        showOnboardingTour ||
        showAvatarLocker ||
        showProfileModal ||
        lobbyModalState.isOpen ||
        Boolean(gmAnnouncement) ||
        Boolean(nightDeathCinematic);

      if (e.code === 'KeyM') {
        const m = sound.toggleMute();
        setIsMuted(m);
        return;
      }

      if (shellState === 'gameover') {
        if (e.code === 'KeyC' || e.key.toLowerCase() === 'c') {
          e.preventDefault();
          setActiveDrawer((d) => (d === 'chat' ? 'none' : 'chat'));
        } else if (e.code === 'KeyN' || e.key.toLowerCase() === 'n') {
          e.preventDefault();
          toggleNotebookPanel();
        }
        return;
      }

      if (hasBlockingModal) return;

      if (e.code === 'KeyC') {
        if (showMyRoleModal) {
          setShowMyRoleModal(false);
        } else {
          openRoleCardModal();
        }
      } else if (e.code === 'KeyN' && !showMyRoleModal) {
        toggleNotebookPanel();
      } else if (showMyRoleModal || isNotebookOpen || activeDrawer !== 'none') {
        return;
      } else if (e.code === 'KeyH') {
        setIsDockCollapsed((c) => !c);
      } else if (e.code === 'KeyT' && phase !== 'night' && me.isAlive) {
        toggleToolPopoverPanel('props');
      } else if (e.code === 'KeyE' && isDirectLookCameraPreset(cameraPreset)) {
        if (e.repeat) return;
        if (aimedOwnSeat && isUserRoaming) {
          e.preventDefault();
          handleReturnToSeat();
        } else if (aimedPlayerId) {
          e.preventDefault();
          handleSelect3DPlayer(aimedPlayerId);
        } else if (aimedCampfire && phase === 'day_voting') {
          e.preventDefault();
          handleVoteCampfireAbstain();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shellState,
    phase,
    me.isAlive,
    activeDrawer,
    activeToolPopover,
    activePropTool,
    lobbyModalState,
    showOnboardingTour,
    showAvatarLocker,
    isNotebookOpen,
    showProfileModal,
    showMyRoleModal,
    isRoleCardInitialOpen,
    showRoleList,
    freeLook360,
    nightDeathCinematic,
    handleDismissNightDeathCinematic,
    gmAnnouncement,
    handleDismissGMAnnouncement,
    villageSize,
    preferredRole,
    handleStartMatch,
    chooseCamera,
    flatVillage,
    handleReturnToSeat,
    toggleNotebookPanel,
    toggleToolPopoverPanel,
    openRoleCardModal,
    openPauseModal,
    cameraPreset,
    aimedOwnSeat,
    isUserRoaming,
    aimedPlayerId,
    aimedCampfire,
    handleSelect3DPlayer,
    handleVoteCampfireAbstain,
    savedMatchSnapshot,
    // giveUpLobbySeat reads these
    lobbyRoomCode,
    roomSuperseded,
    currentUser.id,
    lang,
  ]);

  // Subscribe to server-authoritative Online 3D match state, chat, props, votes & rematches
  // Stays mounted while Online lobby is open OR during active/paused/gameover Online matches so initial match_state is never dropped!
  useEffect(() => {
    const isOnlineSessionActive =
      gameMode === 'online' &&
      (shellState === 'playing' || shellState === 'paused' || shellState === 'gameover');
    // Open, or folded with a seat: the first match_state must not be dropped either way.
    const isOnlineLobbyOpen = lobbyModalState.mode === 'online' && (lobbyModalState.isOpen || Boolean(lobbyRoomCode));
    if (!isOnlineSessionActive && !isOnlineLobbyOpen) return;

    return realtimeClient.subscribe((evt) => {
      const targetCode = activeOnlineRoomCodeRef.current || roomId;

      if (evt.type === 'room:match_state') {
        lastReceivedMatchStateRef.current = {
          code: evt.code,
          view: evt.view,
          serverNow: evt.serverNow,
        };
        if (targetCode && evt.code === targetCode && evt.code !== leftRoomCodeRef.current) {
          applyOnlineMatchView(evt.view, evt.serverNow);
        }
      } else if (evt.type === 'room:match_started' && targetCode && evt.room.code === targetCode) {
        applyRoomConfig(isValidMapBiome(evt.room.mapBiome) ? evt.room.mapBiome : 'san_dinh', evt.room.rolePool);
        if (isOnlineSessionActive) {
          // Rematch started by Host while players are on Game Over / Playing
          remotePlayerPosesRef.current = {};
          mergeOnlineChatMessages(evt.room.chatMessages, true);
          setShellState('playing');
        }
      } else if (evt.type === 'room:state' && targetCode && evt.room.code === targetCode) {
        // The host setting up the next match must not redraw the scene behind somebody still reading this one.
        if (!(isOnlineSessionActive && evt.room.reviewing)) applyRoomConfig(isValidMapBiome(evt.room.mapBiome) ? evt.room.mapBiome : 'san_dinh', evt.room.rolePool);
        if (isOnlineSessionActive) {
          mergeOnlineChatMessages(evt.room.chatMessages);
          setPlayers((prev) =>
            prev.map((p) => ({
              ...p,
              isHost: p.id === evt.room.hostId,
            }))
          );
        }
      } else if (evt.type === 'room:chat' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive) {
          setMessages((prev) => joinChat(prev, [evt.message as ChatMessage], (m) => landedChatRef.current(m)));
        }
      } else if (evt.type === 'room:emote' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive && evt.event.playerId !== currentUserRef.current.id) {
          handleTriggerEmote(evt.event.emote, evt.event.playerId, evt.event);
        }
      } else if (evt.type === 'room:prop' && targetCode && evt.code === targetCode) {
        // One that arrives old (a frozen page, a room read again over HTTP) would sound on this device alone.
        const age = Date.now() + onlineClockOffsetRef.current - evt.event.timestamp;
        if (isOnlineSessionActive && evt.event.fromPlayerId !== currentUserRef.current.id && age < LATE_SOUND_MS && lastOnlinePhaseRef.current !== 'night') {
          handleThrowProp(
            evt.event.fromPlayerId,
            evt.event.targetPlayerId,
            evt.event.propType,
            true
          );
        }
      } else if (evt.type === 'room:pose' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive && evt.pose.userId !== currentUserRef.current.id) {
          remotePlayerPosesRef.current[evt.pose.userId] = { ...evt.pose, updatedAt: Date.now() };
        }
      } else if (evt.type === 'room:poses' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive) {
          const now = Date.now();
          const nextPoses: Record<string, RealtimePlayerPose> = {};
          for (const [uid, pose] of Object.entries(evt.poses)) {
            if (uid !== currentUserRef.current.id) {
              nextPoses[uid] = { ...pose, updatedAt: now };
            }
          }
          remotePlayerPosesRef.current = nextPoses;
        }
      } else if (evt.type === 'room:votes' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive) {
          const synced: VoteRecord[] = Object.entries(evt.votes).map(([voterId, targetId]) => ({
            voterId,
            targetId,
          }));
          // the room's ballot map has no marks: keep the one the match view gave for the same ballot
          setVotes((prev) => synced.map((v) => (prev.some((p) => p.auto && p.voterId === v.voterId && p.targetId === v.targetId) ? { ...v, auto: true } : v)));
          const myV = synced.find((v) => v.voterId === currentUserRef.current.id);
          setHasVoted(Boolean(myV));
          if (phaseRef.current === 'day_voting') {
            setSelectedTargetId(myV ? myV.targetId : null);
          }
        }
      } else if (
        evt.type === 'room:host_changed' &&
        ((targetCode && evt.code === targetCode) || (!lobbyModalState.isOpen && evt.code === lobbyRoomCode))
      ) {
        setPlayers((prev) =>
          prev.map((p) => ({
            ...p,
            isHost: p.id === evt.newHostId,
          }))
        );
        const isMeNewHost = evt.newHostId === currentUserRef.current.id;
        if (isMeNewHost) {
          sound.playCardFlip();
          const msg =
            lang === 'vi'
              ? `👑 Chủ phòng cũ (${evt.previousHostName}) đã rời đi — Bạn vừa trở thành Chủ phòng mới!`
              : `👑 Previous host (${evt.previousHostName}) left — You are now the new Room Host!`;
          setRoomStatusNotice({ tone: 'host', text: msg, ofRoom: true });
          setEventBanner(msg);
        } else if (isOnlineSessionActive) {
          const msg =
            lang === 'vi'
              ? `👑 ${evt.newHostName} vừa trở thành Chủ phòng mới.`
              : `👑 ${evt.newHostName} is now the new Room Host.`;
          setRoomStatusNotice({ tone: 'host', text: msg, ofRoom: true });
          setEventBanner(msg);
        }
      } else if (evt.type === 'room:closed' && (!targetCode || evt.code === targetCode)) {
        if (isOnlineSessionActive) {
          sound.playGavel();
          setActiveOnlineRoomCode(null);
          lastRoleCardMatchIdRef.current = 0;
          remotePlayerPosesRef.current = {};
          setOnlineMatchView(null);
          resetMatchUiState();
          setLobbyResetKey((k) => k + 1);
          setShellState('title');
          setRoomStatusNotice({
            tone: 'closed',
            text:
              evt.reason ||
              (lang === 'vi'
                ? 'Phòng đã bị hủy vì tất cả người chơi đã rời đi.'
                : 'Room was cancelled because all players left.'),
          });
        }
      } else if (
        isOnlineSessionActive &&
        ((evt.type === 'room:kicked' && evt.targetId === currentUserRef.current.id) ||
          // The chair was given away while this device was asleep: the screen on show belongs to no seat any more.
          (evt.type === 'error' && evt.lapsed))
      ) {
        if (evt.type === 'error') realtimeClient.forgetSeat();
        setActiveOnlineRoomCode(null);
        lastRoleCardMatchIdRef.current = 0;
        remotePlayerPosesRef.current = {};
        setOnlineMatchView(null);
        resetMatchUiState();
        setLobbyResetKey((k) => k + 1);
        setShellState('title');
        setRoomStatusNotice({
          tone: 'closed',
          text:
            evt.type === 'error'
              ? MENU_TEXT[lang].seatExpired(targetCode)
              : evt.reason ||
                (lang === 'vi' ? 'Chủ phòng đã mời bạn ra khỏi phòng.' : 'You were removed from the room by the host.'),
        });
      } else if (
        evt.type === 'error' &&
        (isOnlineSessionActive || evt.code === 'SERVER_FULL' || evt.code === 'QUOTA_EXCEEDED')
      ) {
        const { chatId } = evt;
        if (chatId && isOnlineSessionActive) {
          // Nobody else got it: mark it, and give the words back to the box of the channel they were typed in.
          setMessages((prev) => {
            const lost = prev.find((m) => m.id === chatId);
            if (!lost) return prev;
            if (!resentChatIdsRef.current.has(chatId)) refusedChatRef.current(lost);
            return prev.map((m) => (m === lost ? { ...m, unsent: true } : m));
          });
        }
        if (evt.code === 'SERVER_FULL' || evt.code === 'QUOTA_EXCEEDED') {
          showServerLimitNotice(evt.message);
        }
        if (isOnlineSessionActive) {
          // a failed action is followed by the server's last view: the local pick must not outlive it
          pendingNightPickUntilRef.current = 0;
          // Said beside the buttons, without a sound: see matchNote for what is worth saying.
          const note = evt.type === 'error' ? matchNote(evt, phaseRef.current === 'night', lang) : '';
          if (note) setMicNote(note);
        }
      }
    });
  }, [
    shellState,
    gameMode,
    roomId,
    lang,
    lobbyModalState.isOpen,
    lobbyModalState.mode,
    applyOnlineMatchView,
    mergeOnlineChatMessages,
    handleThrowProp,
    handleTriggerEmote,
    resetMatchUiState,
    showServerLimitNotice,
  ]);

  // Send Chat Message (Strict Dead Ghost Isolation + Online Living Night Chat Lock!)
  // The pack tab only exists at night for living wolves; post-game ('game_over') reunites everyone in 'main'.
  useEffect(() => {
    if (phase === 'game_over' && chatTab !== 'main') {
      setChatTab('main');
    }
  }, [phase, chatTab]);

  const activeChatTab = openChannel(chatTab, chatMe, phase);
  const packLast = lastPackLine(messages, chatMe);
  const [packSeen, setPackSeen] = useState(packLast);
  useEffect(() => {
    if ((activeDrawer === 'chat' && activeChatTab === 'wolf') || !packLast) setPackSeen(packLast);
  }, [activeDrawer, activeChatTab, packLast]);
  const chooseChatTab = (tab: SetStateAction<'main' | 'ghost' | 'wolf'>) => {
    // Opening the pack tab: the village stops hearing inside this click, before anything else.
    if (tab === 'wolf' && canSeeWolfChat(chatMe) && phase !== 'game_over') onlineVoice.cutMain();
    setChatTab(tab);
  };
  const chatMatch = `${gameMode}:${roomId}:${onlineMatchView?.matchId ?? ''}`;
  // The box shows, and Enter sends, the draft of the channel that is open in this very render.
  const chatInput = readDraft(chatDrafts, chatMatch, activeChatTab);
  const setChatInput = (next: SetStateAction<string>) =>
    setChatDrafts((d) => writeDraft(d, chatMatch, activeChatTab, typeof next === 'function' ? next(readDraft(d, chatMatch, activeChatTab)) : next));
  refusedChatRef.current = (lost) => setChatDrafts((d) => returnRefused(d, chatMatch, lost, chatMe, phase));
  // It did arrive: its words leave the box again, or Enter would say them twice.
  landedChatRef.current = (m) =>
    setChatDrafts((d) => (readDraft(d, chatMatch, channelOfMessage(m)) === m.text ? writeDraft(d, chatMatch, channelOfMessage(m), '') : d));

  // Send a refused line again, straight into its own channel: the input box is not touched.
  const handleRetryMessage = (msg: ChatMessage) => {
    if (netDown || !canWriteTo(channelOfMessage(msg), chatMe, phase)) return;
    // The same id: if the line did arrive and only the answer was lost, the server knows it and says it once.
    const again: ChatMessage = { ...msg, timestamp: Date.now(), unsent: undefined };
    resentChatIdsRef.current.add(again.id);
    setMessages((prev) => [...prev.filter((m) => m.id !== msg.id), again]);
    realtimeClient.sendChat(roomId, again);
  };

  const handleSendMessage = () => {
    if (netDown) return; // keep the typed text until the connection is back
    // Wolf pack channel: living wolves, all match long. Everything else at night is locked (Solo and Online alike).
    const toWolfChannel = activeChatTab === 'wolf' && canSeeWolfChat(chatMe);
    if (phase === 'night' && me.isAlive && !toWolfChannel) {
      setChatNotice(
        lang === 'vi'
          ? '🌙 Ban đêm người sống không thể gửi chat công khai.'
          : '🌙 Living players cannot send public chat at night.'
      );
      setChatInput('');
      return;
    }
    if (toWolfChannel) {
      const text = chatInput.trim();
      if (!text) return;
      setChatNotice('');
      const wolfMsg: ChatMessage = {
        id: messages.find((m) => m.unsent && m.text === text && channelOfMessage(m) === 'wolf')?.id ?? `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: me.id,
        senderName: me.name,
        text,
        timestamp: Date.now(),
        isGhost: false,
        isWolf: true,
      };
      setMessages((prev) => [...prev.filter((m) => m.id !== wolfMsg.id && !(m.unsent && m.text === text)), wolfMsg]);
      if (gameMode === 'online') realtimeClient.sendChat(roomId, wolfMsg);
      else triggerWolfPackReplies(text);
      setChatInput('');
      return;
    }
    const canSendInCurrentTab =
      me.isAlive || phase === 'game_over' ? activeChatTab === 'main' : activeChatTab === 'ghost';
    if (!canSendInCurrentTab) {
      setChatNotice(
        lang === 'vi'
          ? '🔒 Bạn đã thành Hồn Ma — Phòng Chính đã khóa! Hãy chuyển sang Khu Vực Ma để trò chuyện riêng.'
          : '🔒 You are a Ghost — Main Room is locked! Switch to Ghost Realm to chat with other ghosts.'
      );
      setChatInput('');
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    const isGhostMsg = !me.isAlive && activeChatTab === 'ghost';
    const msgId = messages.find((m) => m.unsent && m.text === text && channelOfMessage(m) === activeChatTab)?.id ?? `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setChatNotice('');
    const nextMsg: ChatMessage = {
      id: msgId,
      senderId: me.id,
      senderName: isGhostMsg ? `👻 ${me.name}` : me.name,
      text,
      timestamp: Date.now(),
      isGhost: isGhostMsg,
    };
    // Sending the same words again replaces the refused copy.
    setMessages((prev) => [...prev.filter((m) => m.id !== msgId && !(m.unsent && m.text === text)), nextMsg]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, nextMsg);
    } else if (isGhostMsg) {
      triggerGhostReplies(text);
    } else {
      triggerSmartBotRepliesToHuman(text);
    }
    setChatInput('');
  };

  const handleTriggerUserSpeech = (transcript: string) => {
    if (phase === 'night' && me.isAlive) {
      // Night speech is never public: a wolf's transcript goes to the pack channel, anyone else's is dropped.
      if (!canSeeWolfChat(me)) return;
      const wolfMsg: ChatMessage = {
        id: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        senderId: me.id,
        senderName: `🎙️ ${me.name}`,
        text: transcript,
        timestamp: Date.now(),
        isGhost: false,
        isWolf: true,
      };
      setMessages((prev) => [...prev, wolfMsg]);
      if (gameMode === 'online') realtimeClient.sendChat(roomId, wolfMsg);
      else triggerWolfPackReplies(transcript);
      return;
    }
    const isGhostSpeech = !me.isAlive;
    const speechMsg: ChatMessage = {
      id: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      senderId: me.id,
      senderName: isGhostSpeech ? `👻🎙️ ${me.name}` : `🎙️ ${me.name}`,
      text: transcript,
      timestamp: Date.now(),
      isGhost: isGhostSpeech,
    };
    setMessages((prev) => [...prev, speechMsg]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, speechMsg);
    } else if (isGhostSpeech) {
      triggerGhostReplies(transcript);
    } else {
      triggerSmartBotRepliesToHuman(transcript);
    }
  };

  // Compute Mayor-Weighted Vote Counts, Campfire Abstentions & Voter Labels for 3D Nameplates and Bottom Dock
  const voteTallyEntries = buildVoteTallyEntries(players, votes);
  const weightedVoteTally = tallyVotesWithMayor(votes, mayorId);
  const votesMap: Record<string, number> = {};
  const votersByTargetLabels: Record<string, string[]> = {};
  for (const entry of voteTallyEntries) {
    votesMap[entry.playerId] = weightedVoteTally.counts[entry.playerId] ?? entry.votes;
    votersByTargetLabels[entry.playerId] = entry.voters.map((v) => {
      const crownTag = v.id === mayorId ? '👑' : '';
      return v.id === me.id
        ? `#${v.seatNumber} ${lang === 'vi' ? 'Bạn' : 'You'}${crownTag}`
        : `#${v.seatNumber} ${v.name}${crownTag}`;
    });
  }
  if (weightedVoteTally.abstainCount > 0) {
    votesMap[CAMPFIRE_ABSTAIN_ID] = weightedVoteTally.abstainCount;
  }


  // The pack's second bite target (Wolf Pup frenzy) is highlighted for wolves and ghosts only, never for living villagers.
  const visibleSecondWolfTargetId =
    !me.isAlive || me.roleId === 'werewolf' || me.roleId === 'wolf_pup' ? secondWolfTargetId : null;

  const dyingWolfVictimIds =
    gameMode === 'online' && onlineMatchView
      ? onlineMatchView.dyingWolfVictimIds
      : phase === 'night' && me.roleId === 'witch' && me.isAlive && !me.hasUsedHeal && !me.hasUsedPower
      ? getDyingWolfVictimsForWitch(
          players,
          {
            wolfTargetId: tonightWolfVictimId,
            secondWolfTargetId,
            guardTargetId: guardTargetTonightId,
          },
          wolfPupFrenzy
        )
      : [];

  // The title backdrop must not show the finished match's corpses.
  // Solo: a Cursed bitten last night meets the pack only from the next night, so neither side sees the other yet.
  // Online views already arrive filtered this way from the server.
  const uiPlayers = useMemo(() => {
    const self = players.find((p) => p.id === currentUser.id) || players[0];
    if (gameMode === 'online' || phase === 'game_over' || !self?.isAlive || !isPackRole(self.roleId)) return players;
    const isNew = (p: Player) => (cursedWolfSince.get(p.id) ?? 0) >= round;
    const hidden = (p: Player) => p.id !== self.id && isPackRole(p.roleId) && (isNew(self) || isNew(p));
    return players.some(hidden) ? players.map((p) => (hidden(p) ? { ...p, roleId: 'villager' as RoleId } : p)) : players;
  }, [players, currentUser.id, gameMode, phase, round]);
  // Waiting room: the scene behind the panel seats the real room members; free chairs stay empty.
  const [lobbyRoom, setLobbyRoom] = useState<RealtimeRoomState | null>(null);
  const lobbySeatsRef = useRef<Array<string | null>>([]);
  useEffect(() => realtimeClient.subscribe((evt) => { if ('room' in evt && evt.room && 'participants' in evt.room) setLobbyRoom(evt.room); }), []);

  // Result screen -> this room's lobby, once the server says so (`reviewing` no longer lists me). Leaving the lobby
  // then works like any lobby; the next deal comes through it like a first one.
  useEffect(() => {
    const room = lobbyRoom;
    if (shellState !== 'gameover' || gameMode !== 'online' || room?.code !== roomId || !room.reviewing) return;
    if (room.reviewing.includes(currentUser.id) || !room.participants.some((p) => p.id === currentUser.id)) return;
    setTalkRoom(room.code);
    activeOnlineRoomCodeRef.current = null; // the stored code stays: a reload finds the lobby
    lastReceivedMatchStateRef.current = null;
    setOnlineMatchView(null);
    resetMatchUiState();
    setLobbyResetKey((k) => k + 1);
    setRestoreRoomCode(room.code);
    setLobbyJoinCode(room.code);
    setLobbyModalState({ isOpen: true, mode: 'online' });
    setShellState('title');
  }, [lobbyRoom, shellState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Who else gets the voice: anyone seated in a lobby that follows a match, until they leave it.
  const seatedCodeRef = useRef<string | null>(null);
  useEffect(() => {
    const was = seatedCodeRef.current;
    seatedCodeRef.current = lobbyRoomCode;
    if (lobbyRoomCode && lobbyRoom?.code === lobbyRoomCode) setTalkRoom(lobbyRoom.reviewing ? lobbyRoomCode : null);
    else if (was && !lobbyRoomCode) setTalkRoom(null);
  }, [lobbyRoomCode, lobbyRoom]);
  /** Online: the gate's button or waiting note, where the phase keeps its one button. */
  const onlineGate = gameMode === 'online' ? onlineMatchView?.gate : undefined;
  const gateButton = (className: string) => onlineGate && (
    <GateButton
      gate={onlineGate}
      countdown={countdown}
      lang={lang}
      offline={netDown}
      className={`pointer-events-auto ${className}`}
      waitingSeats={onlineGate.waitingIds?.map((id) => players.findIndex((p) => p.id === id) + 1).filter(Boolean)}
      onReady={() => pressGate(onlineGate.kind)}
    />
  );
  const scenePlayers = useMemo(() => {
    const room = shellState === 'title' && lobbyModalState.isOpen && lobbyRoomCode === lobbyRoom?.code ? lobbyRoom : null;
    if (room) {
      lobbySeatsRef.current = seatLobby(lobbySeatsRef.current, room.participants.map((p) => p.id), room.villageSize);
      return lobbySeatsRef.current.map((id, i): Player => {
        const p = room.participants.find((m) => m.id === id);
        return { id: p?.id ?? `${EMPTY_SEAT}${i}`, name: p?.name ?? '', avatar: p?.avatar ?? '', hat: p?.hat as Player['hat'], cloakColor: p?.cloakColor, roleId: 'villager', isAlive: true };
      });
    }
    lobbySeatsRef.current = [];
    return shellState === 'title' ? titleCast(uiPlayers) : uiPlayers;
  }, [shellState, uiPlayers, lobbyRoom, lobbyRoomCode, lobbyModalState.isOpen]);

  // Leaving the title, the camera flies into the ring for 900ms before the role card covers it.
  const [flyingIn, setFlyingIn] = useState(false);
  const wasTitleRef = useRef(shellState === 'title');
  useLayoutEffect(() => {
    const left = wasTitleRef.current && shellState === 'playing';
    wasTitleRef.current = shellState === 'title';
    if (!left || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setFlyingIn(true);
    let rest = 0;
    const land = () => (rest = window.setTimeout(() => setFlyingIn(false), FLIGHT.restMs));
    window.addEventListener('village:arrived', land, { once: true });
    // no camera (2D) or a stalled one: the card must still come
    const cap = window.setTimeout(() => setFlyingIn(false), document.querySelector('canvas[data-engine]') ? FLIGHT.capMs : FLIGHT.ms);
    return () => {
      window.removeEventListener('village:arrived', land);
      window.clearTimeout(cap);
      window.clearTimeout(rest);
      setFlyingIn(false); // paused mid-flight: nothing else would ever let the role card open again
    };
  }, [shellState]);

  // A public death plays before the dusk poster: who it names, if this page saw them alive (a reload or rejoin
  // must not replay it). `verdictIds` also keeps the night, and its blindfold, waiting behind the poster.
  const verdict = shellState === 'playing' && gmAnnouncement?.kind === 'dusk' ? gmAnnouncement : null;
  const seenAliveRef = useRef(new Set<string>());
  const verdictIds = useMemo(
    () => (verdict ? verdict.victims.map((v) => v.id).filter((id) => seenAliveRef.current.has(id)) : null),
    [verdict?.id]
  );
  useEffect(() => {
    for (const p of players) if (p.isAlive) seenAliveRef.current.add(p.id);
    if (shellState !== 'playing') seenAliveRef.current.clear();
  }, [players, shellState]);
  const [releasedVerdict, setReleasedVerdict] = useState('');
  const holdMs = verdictIds?.length && document.querySelector('canvas[data-engine]') // 2D shows the poster at once
    ? verdictHoldMs(verdict, window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    : 0;
  const verdictHeld = holdMs > 0 && releasedVerdict !== verdict?.id;
  const verdictHeldRef = useRef(verdictHeld);
  verdictHeldRef.current = verdictHeld;
  useEffect(() => {
    if (!verdictHeld || !verdict) return;
    const id = window.setTimeout(() => setReleasedVerdict(verdict.id), holdMs);
    return () => window.clearTimeout(id);
  }, [verdictHeld, verdict?.id, holdMs]);

  coveredRef.current = Boolean(nightDeathCinematic || gmAnnouncement);

  // Dawn/dusk announcement, death film, role card and result screen own the screen: everything behind them is hidden.
  const hudHidden = shellState === 'gameover' || (shellState === 'playing' && Boolean(gmAnnouncement || nightDeathCinematic || showMyRoleModal));

  // "Eyes shut": on my own turn, draw exactly what a sleeper sees. Display only, the turn and its clock run on.
  const nightTurnKey = `${matchInstanceId}:${round}:${currentNightStep?.key}`;
  const eyesShut = isPlayerAwakeAtNight && shutEyesKey === nightTurnKey;
  const awakeOnScreen = isPlayerAwakeAtNight && !eyesShut;
  const shutEyes = () => {
    // a sleeper has no open mic, open drawer or list
    if (isMicOn) handleToggleMicSafe();
    setActiveDrawer('none');
    setIsNotebookOpen(false);
    setShowRoleList(false);
    setShutEyesKey(nightTurnKey);
  };

  const isNightBlindfolded =
    (shellState === 'playing' || shellState === 'paused' || eyesShut) &&
    phase === 'night' &&
    me.isAlive &&
    !awakeOnScreen &&
    !nightDeathCinematic &&
    !verdict;
  usePhaseFocus(`${phase}:${nightStepIndex}:${hudHidden}:${isNightBlindfolded}`);
  // the result shot, the bite film, the verdict board (also under the pause menu)
  cameraHeldRef.current = shellState === 'gameover' || Boolean(nightDeathCinematic) || gmAnnouncement?.kind === 'dusk';

  // Whatever right-hand drawer is open: the HUD steps left of it.
  const openDrawer = isNotebookOpen || showRoleList ? 'wide' : activeDrawer === 'chat' ? 'chat' : activeDrawer !== 'none' ? 'wide' : null;
  // Somebody reading does not want paper falling on the words.
  useEffect(() => {
    if (openDrawer) confetti.reset();
  }, [openDrawer, shellState]);
  const isDirectLookCam = isDirectLookCameraPreset(cameraPreset);

  const isUiOverlayOpen =
    shellState !== 'playing' ||
    showOnboardingTour ||
    showAvatarLocker ||
    showFriendsModal ||
    isNotebookOpen ||
    showProfileModal ||
    showMyRoleModal ||
    lobbyModalState.isOpen ||
    activeDrawer !== 'none' ||
    Boolean(gmAnnouncement);

  // Seat row: a vertical mouse wheel scrolls it sideways (passive:false so the page/3D canvas does not also react)
  const seatStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = seatStripRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [players.length, shellState, isDockCollapsed, phase, isNightBlindfolded, nightDeathCinematic, isNotebookOpen]);

  useEffect(() => {
    const sync = () => setFreeLook360(Boolean(document.pointerLockElement));
    const refused = () => {
      sync();
      showCameraToast(MENU_TEXT[lang].mouseNotLocked); // a browser refuses a new lock right after Esc
    };
    document.addEventListener('pointerlockchange', sync);
    document.addEventListener('pointerlockerror', refused);
    return () => {
      document.removeEventListener('pointerlockchange', sync);
      document.removeEventListener('pointerlockerror', refused);
    };
  }, [lang, showCameraToast]);

  /** Desktop: look around without holding a button; Esc gives the mouse back and keeps the view. */
  const lockMouseLook = () => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="village-3d-canvas"] canvas');
    if (isNightBlindfolded || !canvas) return chooseCamera(cameraPreset); // the toast says it waits
    // a promise in Chrome only; the refusal also fires `pointerlockerror`
    (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
  };

  const wakingActorIds: string[] = (() => {
    if (gameMode === 'online' && !me.isAlive && onlineGhostNightState) {
      return onlineGhostNightState.wakingActorIds;
    }
    if (phase !== 'night' || !currentNightStep) return [];
    if (!me.isAlive) {
      return players
        .filter((p) => isPlayerAwakeForNightStep(p, currentNightStep.key, round))
        .map((p) => p.id);
    }
    if (awakeOnScreen) {
      if (currentNightStep.key === 'werewolf') {
        return players
          .filter((p) => isPlayerAwakeForNightStep(p, 'werewolf', round))
          .map((p) => p.id);
      }
      return [me.id];
    }
    return [];
  })();

  const wakingActors: Player[] = wakingActorIds
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  const effectiveGhostNightState: GhostNightSpectatorView | null = (() => {
    if (me.isAlive) return null;
    if (gameMode === 'online') return onlineGhostNightState;
    if (phase !== 'night') return null;
    const soloLiveActions: NightActions = {
      wolfTargetId: tonightWolfVictimId,
      secondWolfTargetId,
      guardTargetId: guardTargetTonightId,
      hunterTargetId: hunterTargetTonightId,
      witchHealTargetId: witchHealTargetTonightId,
      witchPoisonTargetId,
      seerTargetId: seerTargetTonightId,
      cupidLovers,
      doppelgangerTargetId,
    };
    const ghostDyingIds = getDyingWolfVictimsForWitch(
      players,
      {
        wolfTargetId: tonightWolfVictimId,
        secondWolfTargetId,
        guardTargetId: guardTargetTonightId,
      },
      wolfPupFrenzy
    );
    const seerPlayer = players.find((p) => p.isAlive && p.roleId === 'seer' && !p.hasUsedPower);
    const seerTargetPlayer = seerTargetTonightId
      ? players.find((p) => p.id === seerTargetTonightId)
      : null;
    return {
      wakingActorIds,
      liveActions: soloLiveActions,
      wolfPackPicks: {},
      dyingWolfVictimIds: ghostDyingIds,
      seerInspectionTonight:
        seerPlayer && seerTargetPlayer
          ? {
              seerId: seerPlayer.id,
              targetId: seerTargetPlayer.id,
              roleId: seerTargetPlayer.roleId,
              isWerewolf:
                seerTargetPlayer.roleId === 'werewolf' || seerTargetPlayer.roleId === 'wolf_pup',
            }
          : null,
      skillCutscenes: skillCutsceneQueue,
    };
  })();

  // This night turn is decided: confirmed online, or (Solo) the player's skill film is playing before the night moves on.
  const nightTurnDone = nightDecided || (gameMode !== 'online' && skillCutsceneQueue.length > 0 && pendingNightAdvanceRef.current !== null);

  const visibleWolfPackPicks =
    gameMode === 'online'
      ? onlineMatchView?.wolfPackPicks ?? null
      : me.isAlive && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && tonightWolfVictimId
      ? Object.fromEntries(
          uiPlayers
            .filter((p) => p.id !== me.id && p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup'))
            .map((p) => [p.id, { primary: tonightWolfVictimId, secondary: secondWolfTargetId ?? undefined }])
        )
      : null;

  const canUseVirtualDpad =
    shellState === 'playing' &&
    !isNightBlindfolded &&
    !nightDeathCinematic &&
    (!me.isAlive || phase === 'day_discussion');

  // Reset mobile D-Pad / turn / ghost vertical rates whenever controls disable or phase changes (BUG-06)
  useEffect(() => {
    setMoveVector({ x: 0, z: 0 });
    setFpvLookTurnRate(0);
    setGhostVerticalRate(0);
  }, [canUseVirtualDpad, isDockCollapsed, phase, shellState]);

  const aimedPlayer = aimedPlayerId ? players.find((p) => p.id === aimedPlayerId) || null : null;

  const fpvPrompt =
    shellState === 'playing' && isDirectLookCam && !isNightBlindfolded && !nightDeathCinematic
      ? getContextualInteractionPrompt({
          phase,
          me,
          target: aimedPlayer
            ? { id: aimedPlayer.id, name: aimedPlayer.name, isAlive: aimedPlayer.isAlive }
            : null,
          isCampfireTarget: aimedCampfire,
          isOwnSeatTarget: aimedOwnSeat,
          isUserRoaming,
          activePropTool,
          currentNightStep: currentNightStep?.roleId ?? null,
          isPlayerAwakeAtNight,
          lang,
          poisonBarred: !witchCanPoison(round, players.length),
        })
      : null;

  const launchGmHost = (code: string, size: number, deckMode: GMDeckMode) => {
    try {
      sessionStorage.setItem(ACTIVE_GM_HOST_KEY, JSON.stringify({ code, deckMode, size }));
    } catch {
      // storage unavailable: a reload simply lands on the title screen
    }
    sound.stopBGM();
    setActiveOnlineRoomCode(null);
    setOnlineMatchView(null);
    setLobbyModalState({ isOpen: false, mode: 'gm' });
    setGameMode('gm');
    setGmDeckMode(deckMode);
    setRoomId(code);
    setVirtualCardRoomId(code);
    setVillageSize(size);
    setActiveDrawer('none');
    setGmAnnouncement(null);
    setGameResult(null);
    setShellState('gm_host');
  };
  const heldGmMark = () => {
    const held = readActiveGmHost();
    return held ? heldGMTable(held.code, lang) : null;
  };
  const openHeldGmTable = () => {
    const held = readActiveGmHost();
    if (!held || !heldGMTable(held.code, lang)) return false;
    launchGmHost(held.code, held.size, held.deckMode);
    return true;
  };

  // =========================================================================
  // STANDALONE REAL-LIFE GM COMPANION SHELL (COMPLETELY ISOLATED FROM 3D/BOT GAME)
  // =========================================================================
  if (shellState === 'gm_host' || shellState === 'gm_player') {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 bg-bg" />}>
        <GmShell
          isHostShell={shellState === 'gm_host'}
          lang={lang}
          t={t}
          activeDrawer={activeDrawer}
          setActiveDrawer={setActiveDrawer}
          isMuted={isMuted}
          setIsMuted={setIsMuted}
          handleChangeLanguage={handleChangeLanguage}
          gmHostStorageKey={ACTIVE_GM_HOST_KEY}
          onRoomCodeChange={(code) => {
            try {
              const active = JSON.parse(sessionStorage.getItem(ACTIVE_GM_HOST_KEY) || '{}');
              sessionStorage.setItem(ACTIVE_GM_HOST_KEY, JSON.stringify({ ...active, code }));
            } catch {
              // storage unavailable: a reload simply lands on the title screen
            }
            setRoomId(code);
            setVirtualCardRoomId(code);
          }}
          setGameMode={setGameMode}
          setLobbyResetKey={setLobbyResetKey}
          setShellState={setShellState}
          currentUser={currentUser}
          virtualCardRoomId={virtualCardRoomId}
          roomId={roomId}
          villageSize={villageSize}
          gmDeckMode={gmDeckMode}
        />
      </React.Suspense>
    );
  }

  // Theme phase for CSS: public information only (a blindfolded player always gets night).
  const uiPhase =
    shellState === 'gameover'
      ? 'gameover'
      : shellState === 'title' || isNightBlindfolded
      ? 'night'
      : gmAnnouncement?.kind === 'dawn' && !nightDeathCinematic
      ? 'dawn'
      : phase === 'night' || phase === 'lobby'
      ? 'night'
      : phase === 'day_voting' && !gateKind
      ? 'voting'
      : phase === 'game_over'
      ? 'gameover'
      : 'day';

  const inviteToast = incomingRoomInvite && !holdInvite({ online: gameMode === 'online', shell: shellState, phase, alive: me.isAlive, fromTable: players.some((p) => p.id === incomingRoomInvite.fromUserId) }) && (
    <IncomingInviteToast
      lang={lang}
      incomingRoomInvite={incomingRoomInvite}
      setIncomingRoomInvite={setIncomingRoomInvite}
      // a finished match is nothing to "leave", and its buttons must stay free
      inMatch={shellState !== 'title' && shellState !== 'gameover'}
      stacked={shellState === 'gameover'}
      onJoin={(code) => void joinRoomByCode(code)}
    />
  );

  return (
    <div data-phase={uiPhase} data-ghost={(shellState !== 'title' && !me.isAlive) || undefined} className="relative w-screen h-dvh overflow-hidden select-none bg-indigo-950 text-ivory">
      {/* 1. FULL-VIEWPORT INTERACTIVE AGROU LOW-POLY 3D VILLAGE SCENE */}
      <React.Suspense fallback={<div className="fixed inset-0 bg-indigo-950" />}>
      <WerewolfVillage3D
        key={graphicsQuality}
        graphicsQuality={graphicsQuality}
        players={scenePlayers}
        userPlayerId={me.id}
        phase={phase}
        votingClosed={Boolean(gateKind)}
        round={round}
        lang={lang}
        isTitleScreen={shellState === 'title'}
        allowTitleOrbit={shellState === 'title' && isTitleMenuMinimized}
        gameWinner={shellState === 'gameover' && farewell !== 'sky' ? gameResult?.winner : null}
        farewell={farewell}
        isUiOverlayOpen={isUiOverlayOpen}
        isPlayerAwakeAtNight={awakeOnScreen}
        freeLook360={freeLook360}
        moveVector={moveVector}
        thrownProps={thrownProps}
        selectedTargetId={eyesShut ? null : selectedTargetId}
        secondaryTargetId={
          phase === 'day_voting' || eyesShut
            ? null
            : phase === 'night' && me.roleId === 'cupid' && round === 1
            ? cupidLovers?.[1] || null
            : visibleSecondWolfTargetId
        }
        cupidLovers={
          shellState !== 'title' && !eyesShut &&
          (drewThePair(me) ||
          Boolean(me.loverId) ||
          !me.isAlive ||
          shellState === 'gameover')
            ? cupidLovers
            : null
        }
        votesMap={votesMap}
        votes={votes}
        activeSpeakers={activeSpeakers}
        packSpeakers={packSpeakers}
        revealAllRoles={shellState !== 'title' && (shellState === 'gameover' || !me.isAlive)}
        cameraPreset={cameraPreset}
        cameraPickSeq={cameraPicks}
        activePropTool={activePropTool}
        fpvLookTurnRate={fpvLookTurnRate}
        ghostVerticalRate={ghostVerticalRate}
        jumpTriggerSeq={jumpTriggerSeq}
        returnToSeatSeq={returnToSeatSeq}
        mapBiome={activeBiome}
        mayorId={shellState === 'title' ? null : mayorId}
        emoteEvents={emoteEvents}
        deathCinematic={nightDeathCinematic}
        verdictIds={verdictIds}
        activeNightScene={eyesShut ? null : activeNightScene}
        wakingActorIds={wakingActorIds}
        returnToSeatTrigger={returnToSeatTrigger}
        remotePlayerPosesRef={remotePlayerPosesRef}
        onLocalPlayerPose={handleLocalPlayerPose}
        onFlatChange={setFlatVillage}
        onAimedPlayerChange={setAimedPlayerId}
        onAimedCampfireChange={setAimedCampfire}
        onAimedOwnSeatChange={setAimedOwnSeat}
        onRoamingStateChange={setIsUserRoaming}
        onReturnToSeat={handleReturnToSeat}
        onSelectPlayer={handleSelect3DPlayer}
        onSelectCampfire={handleVoteCampfireAbstain}
        onVoteCampfireAbstain={handleVoteCampfireAbstain}
      />
      </React.Suspense>

      {/* DIRECT-LOOK (FIRST-PERSON & BEHIND-THE-BACK) CENTER CROSSHAIR & CONTEXTUAL INTERACTION PROMPT */}
      {shellState === 'playing' &&
        cameraPreset === 'first_person' &&
        !flatVillage &&
        !isNightBlindfolded &&
        !hudHidden && (
          <FpvCrosshair can={Boolean(fpvPrompt?.canInteract)} />
        )}

      {/* ANTI-CHEAT NIGHT BLINDFOLD OVERLAY — PITCH DARK EXCEPT THE GLOWING CAMPFIRE IN THE CENTER */}
      {isNightBlindfolded && (
        <NightBlindfold
          offline={netDown}
          lang={lang}
          t={t}
          round={round}
          myWakeGuidance={myWakeGuidance}
          myNightStepIdx={myNightStepIdx}
          nightStepIndex={nightStepIndex}
          currentNightStep={currentNightStep}
          gameMode={gameMode}
          preferredRole={preferredRole}
          handleSwitchToActiveNightRole={handleSwitchToActiveNightRole}
          handleJumpToMyNightTurn={handleJumpToMyNightTurn}
          waiting={nightAiWaiting}
          handleAdvancePhaseFast={handleAdvancePhaseFast}
          onOpenChat={() => toggleDrawerPanel('chat')}
          covered={showMyRoleModal}
          gateSlot={gateButton('flex-1 sm:flex-none sm:w-[240px]')}
        />
      )}

      {/* Invisible, over everything: any tap opens the eyes again and nothing underneath can be pressed. */}
      {eyesShut && (
        <button type="button" data-testid="open-eyes-btn" aria-label={HUD[lang].openEyes} autoFocus onClick={() => setShutEyesKey(null)} className="fixed inset-0 z-[60] cursor-pointer !outline-none" />
      )}

      {shellState !== 'title' && <Subtitle />}

      {/* 2. TITLE SCREEN OVERLAY (Agrou Wood & Campfire Styling + Biome & Avatar Locker) */}
      {shellState === 'title' && (
        <TitleScreenOverlay
          rolePool={rolePool}
          onChangeRolePool={setRolePool}
          lang={lang}
          graphicsQuality={graphicsQuality}
          onChangeGraphicsQuality={handleChangeGraphicsQuality}
          isMuted={isMuted}
          currentUser={currentUser}
          villageSize={villageSize}
          preferredRole={preferredRole}
          preferredStoryline={preferredStoryline}
          timerConfig={timerConfig}
          isTitleMenuMinimized={isTitleMenuMinimized}
          avatarConfig={avatarConfig}
          onChangeBiome={handleChangeBiome}
          onOpenAvatarLocker={() => setShowAvatarLocker(true)}
          onToggleMinimize={() => setIsTitleMenuMinimized((m) => !m)}
          onMinimizedChange={setIsTitleMenuMinimized}
          onToggleMute={() => {
            const m = sound.toggleMute();
            setIsMuted(m);
          }}
          onChangeLanguage={handleChangeLanguage}
          onChangeVillageSize={(nextSize) => {
            setVillageSize(nextSize);
            const previewRoles = generateBalancedRoster(nextSize, undefined, Math.random, rolePool);
            setPlayers([
              {
                id: currentUser.id,
                name: currentUser.name,
                avatar: currentUser.avatar,
                roleId: previewRoles[0],
                isAlive: true,
                isHost: true,
                hat: avatarConfig.hat,
                cloakColor: avatarConfig.cloakColor,
              },
              ...BOT_NAMES.slice(0, nextSize - 1).map((name, i) => {
                const botLook = getBotCosmetics(i);
                return {
                  id: `bot_${i + 1}`,
                  name,
                  avatar: BOT_AVATARS[i % BOT_AVATARS.length],
                  roleId: previewRoles[i + 1],
                  isAlive: true,
                  isBot: true,
                  hat: botLook.hat,
                  cloakColor: botLook.cloakColor,
                };
              }),
            ]);
          }}
          onChangePreferredRole={setPreferredRole}
          onChangePreferredStoryline={setPreferredStoryline}
          onUpdateTimerConfig={handleUpdateTimerConfig}
          onOpenAccountModal={(tab) => {
            setInitialAccountTab(tab);
            setShowProfileModal(true);
          }}
          onlineFriendCount={friendsOverview?.onlineFriendCount ?? 0}
          pendingFriendRequestCount={friendsOverview?.incomingRequests.length ?? 0}
          onOpenFriendsModal={() => {
            void refreshFriendsOverview();
            setShowFriendsModal(true);
          }}
          gmHeld={heldGmMark()}
          roomSeat={lobbyRoomCode && lobbySeats ? { code: lobbyRoomCode, seats: lobbySeats } : rejoinCode ? { code: rejoinCode } : null}
          onOpenLobbyModal={(mode) => {
            if (mode === 'gm') giveUpLobbySeat();
            // After the waiting room is left, or its match would pull the moderator off the table.
            if (mode === 'gm' && openHeldGmTable()) return;
            if (mode === 'online' && rejoinCode) {
              // The same road as after a reload: a fresh lobby that asks for the seat back, and says why if it cannot.
              setRejoin(null);
              leftRoomCodeRef.current = null;
              setRestoreRoomCode(rejoinCode);
              setLobbyJoinCode(rejoinCode);
              setLobbyResetKey((k) => k + 1);
              setLobbyModalState({ isOpen: true, mode });
              return;
            }
            setLobbyJoinCode(null);
            setLobbyModalState({ isOpen: true, mode });
          }}
          onStartAIPractice={() => {
            giveUpLobbySeat();
            handleStartMatch(
              villageSize,
              preferredRole,
              'ai_practice',
              undefined,
              undefined,
              undefined,
              undefined,
              true
            );
          }}
          onStartOnboardingTour={() => {
            giveUpLobbySeat();
            // The Bodyguard is easy to grasp and, without Cupid or the Doppelgänger in the deck, is called first,
            // so the tour never starts behind the blindfold.
            handleStartMatch(villageSize, 'bodyguard', 'ai_practice', undefined, undefined, undefined, undefined, false, undefined, undefined, undefined, ['seer', 'bodyguard', 'witch']);
            setShowOnboardingTour(true);
          }}
          onOpenRulesEncyclopedia={() => setActiveDrawer('encyclopedia')}
          onOpenLeaderboard={() => setActiveDrawer('leaderboard')}
          onOpenHistory={() => setActiveDrawer('history')}
          resumeBanner={
            savedMatchSnapshot ? (
              <ResumeMatchBanner
                lang={lang}
                round={savedMatchSnapshot.round}
                players={savedMatchSnapshot.players}
                handleResumeSavedMatch={() => {
                  giveUpLobbySeat();
                  handleResumeSavedMatch();
                }}
                handleDismissSavedMatch={handleDismissSavedMatch}
              />
            ) : null
          }
        />
      )}

      {/* 3. PLAYING HUD (Streamlined Perimeter + Single-Focus Action Console + Unified Bottom Dock) */}
      {hudHidden && shellState !== 'gameover' && (
        // 3D name tags and emote bubbles live in the scene component: hide their layer from here.
        // Not on the result screen: the scene itself leaves only the name on the winner's tombstone there.
        <style>{'*:has(> [data-testid="player-nameplate"]){opacity:0!important}'}</style>
      )}
      {shellState !== 'title' && (
        // Online keeps counting behind an announcement, so its clock stays.
        <GameTopHud
          lang={lang}
          phase={phase}
          gate={gateKind}
          round={round}
          countdown={countdown}
          offline={netDown}
          drawer={openDrawer}
          only={!hudHidden ? null : gameMode === 'online' && !nightDeathCinematic && shellState === 'playing' ? 'clock' : 'none'}
          paused={shellState === 'paused' && gameMode !== 'online'}
          live={gameMode === 'online'}
          aliveTotal={players.filter((p) => p.isAlive).length}
          totalPlayers={players.length}
          roleKindCount={new Set(matchRoleDeck).size}
          // The head-count button opens the one lookup sheet, on its log tab.
          onOpenRoleList={() => (showRoleList ? setShowRoleList(false) : toggleNotebookPanel())}
          onOpenNotebook={toggleNotebookPanel}
          onOpenRoleCard={openRoleCardModal}
          onPause={openPauseModal}
        />
      )}
      {isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId) && shellState !== 'title' && (isNightBlindfolded || hudHidden || showRoleList || shellState === 'paused' || (isNotebookOpen && window.innerWidth < 640)) && (
        <MicLiveButton lang={lang} audience={voice.audience} connecting={onlineVoice.isMicConnecting} quiet={isNightBlindfolded} onMute={handleToggleMicSafe} />
      )}
      {shellState !== 'title' && (
        <HudFrame reserveBadge={RESERVE_NETLIFY_BADGE} hidden={hudHidden}>

          {/* TOP-CENTER SINGLE-FOCUS ACTION CONSOLE (Never stacks 4 bars over villagers!) */}
          <ActionColumn>
            {/* Compact Non-Blocking Floating Pill During Active 3D Skill Cutscene */}
            {activeNightScene && !nightDeathCinematic && !gmAnnouncement && (!isNightBlindfolded || (!eyesShut && activeNightScene.actorIds.includes(me.id))) && (
              <SkillCutscenePill
                lang={lang}
                t={t}
                activeNightScene={activeNightScene}
                // Only the one acting and the dead are told where the skill goes.
                targets={
                  !me.isAlive || activeNightScene.actorIds.includes(me.id)
                    ? [activeNightScene.primaryTargetId, activeNightScene.secondaryTargetId]
                        .map((id) => players.find((p) => p.id === id))
                        .flatMap((p) => (p ? [p.id === me.id ? HUD[lang].you : p.name] : []))
                        .join(', ')
                    : ''
                }
                skipActiveSkillCutscene={skipActiveSkillCutscene}
              />
            )}

            <HudToasts
              lang={lang}
              t={t}
              shellState={shellState}
              phase={phase}
              me={me}
              actionWarningToast={actionWarningToast}
              nightDeathCinematic={nightDeathCinematic}
              gmAnnouncement={gmAnnouncement}
              onlineVoice={onlineVoice}
              activePropTool={activePropTool}
              setActivePropTool={setActivePropTool}
              cameraModeToast={cameraModeToast}
              isNightBlindfolded={isNightBlindfolded}
              isDirectLookCam={isDirectLookCam}
              cameraPreset={cameraPreset}
            />
          </ActionColumn>

          {/* MOBILE & TOUCH 360° FOOTBALL-STYLE ANALOG THUMBSTICK (Hidden on lg desktop) */}
          {canUseVirtualDpad && walking && !(phase === 'day_voting' && !me.isAlive) && activeToolPopover === 'none' && !showOnboardingTour && (
            <VirtualThumbstick
              lang={lang}
              isAlive={me.isAlive}
              showLivingActions={isDirectLookCam || isUserRoaming || phase !== 'night'}
              onMoveVector={setMoveVector}
              onJump={() => setJumpTriggerSeq((n) => n + 1)}
              onReturnToSeat={handleReturnToSeat}
              onGhostVerticalRate={setGhostVerticalRate}
            />
          )}

          {/* BOTTOM BAR: seats, tools and the one primary button (hidden while blindfolded or during a death film) */}
          {!isNightBlindfolded && !nightDeathCinematic && (
            <HudBottom voting={phase === 'day_voting'} drawer={openDrawer}>
              <BottomSeatDock voiceAudience={voice.audience} micNote={micNote} walking={walking} onReturnToSeat={isUserRoaming && me.isAlive && phase !== 'night' && shellState === 'playing' ? handleReturnToSeat : undefined} onToggleWalk={canUseVirtualDpad && !(phase === 'day_voting' && !me.isAlive) ? () => (walking ? handleReturnToSeat() : setWalkPad(true)) : undefined} drawer={openDrawer} healTargetId={witchHealTargetTonightId} renderQuickFriend={renderQuickFriend} activeDrawer={activeDrawer} activePropTool={activePropTool} activeSpeakers={activeSpeakers} packSpeakers={packSpeakers} outs={gameMode === 'online' ? onlineMatchView?.outs : undefined} activeToolPopover={activeToolPopover} cupidLovers={cupidLovers} currentNightStep={currentNightStep} doppelgangerTargetId={doppelgangerTargetId} gameMode={gameMode} handleSelect3DPlayer={handleSelect3DPlayer} handleToggleMicSafe={handleToggleMicSafe} handleTogglePlayerSuspectTag={handleTogglePlayerSuspectTag} handleTriggerEmote={handleTriggerEmote} handleTriggerUserSpeech={handleTriggerUserSpeech} isDockCollapsed={isDockCollapsed} isMicOn={isMicOn} isPlayerAwakeAtNight={isPlayerAwakeAtNight} lang={lang} mayorId={mayorId} me={me} messages={messages} notebook={notebook} onlineVoice={onlineVoice} phase={phase} players={uiPlayers} roomId={roomId} round={round} seatStripRef={seatStripRef} secondWolfTargetId={visibleSecondWolfTargetId} selectedTargetId={selectedTargetId} setActivePropTool={setActivePropTool} setActiveToolPopover={setActiveToolPopover} showOnboardingTour={showOnboardingTour} suspectTags={suspectTags} t={t} toggleDrawerPanel={toggleDrawerPanel} toggleToolPopoverPanel={toggleToolPopoverPanel} votes={votes} wolfPackPicks={visibleWolfPackPicks} nightLocked={Boolean(seerInspectResult) || nightTurnDone} voteLocked={Boolean(gateKind) || voteLockKey === `${matchInstanceId}:${round}`} gateKind={gateKind} offline={netDown} votesMap={votesMap} />

            {phase === 'night' && currentNightStep && !hudHidden && !isNightBlindfolded && (
              <NightActionConsole
                lang={lang}
                scenePlaying={Boolean(activeNightScene && (!me.isAlive || activeNightScene.actorIds.includes(me.id)))}
                me={me}
                offline={netDown}
                players={players}
                round={round}
                currentNightStep={currentNightStep}
                isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                countdown={countdown}
                selectedTargetId={selectedTargetId}
                secondWolfTargetId={visibleSecondWolfTargetId}
                dyingWolfVictimIds={dyingWolfVictimIds}
                witchHealTargetId={witchHealTargetTonightId}
                witchPoisonTargetId={witchPoisonTargetId}
                seerInspectResult={seerInspectResult}
                cupidLovers={cupidLovers}
                isOnlineWaitingConfirm={nightTurnDone}
                isSeerInspectPending={isSeerInspectPending}
                waiting={nightAiWaiting}
                canAdvanceBotStep={gameMode !== 'online' && !isNightBlindfolded}
                wolfPackPicks={visibleWolfPackPicks}
                ghostNightState={effectiveGhostNightState}
                wolfPupFrenzy={wolfPupFrenzy}
                wakingActors={wakingActors}
                onShutEyes={isPlayerAwakeAtNight ? shutEyes : undefined}
                onSkipStepFast={() => {
                  clearSkillCutscenes();
                  handleAdvanceNightStep({ skip: true });
                }}
                onSelectWitchHealTarget={(victimId) => {
                  if (nightLocked) return;
                  if (victimId && victimId === witchPoisonTargetId) {
                    showActionWarning(
                      lang === 'vi'
                        ? '🧪 Không thể vừa cứu vừa đầu độc cùng một người!'
                        : '🧪 You cannot heal and poison the same player!'
                    );
                    return;
                  }
                  if (victimId) sound.playSealStamp();
                  else sound.playCardFlip();
                  setWitchHealTargetTonightId(victimId);
                  if (gameMode === 'online') {
                    realtimeClient.sendNightAction(roomId, {
                      actionType: 'witch_heal',
                      targetId: victimId,
                    });
                  }
                }}
                onConfirmSeerInspect={handleConfirmSeerInspect}
                onHunterNoMark={handleHunterNoMark}
                onConfirmNightAction={handleConfirmNightAction}
                onAdvanceBotStep={handleAdvanceNightStep}
                onOpenChat={gameMode === 'online' ? () => toggleDrawerPanel('chat') : undefined}
              />
            )}

            {phase !== 'night' && !hudHidden && (() => {
              const dayReadyIds = onlineMatchView?.dayReadyUserIds ?? [];
              const dayReadyRequired =
                onlineMatchView?.dayReadyRequiredCount ??
                players.filter((p) => p.isAlive && !p.isBot).length;
              const isMyDayReady = dayReadyIds.includes(me.id);

              return (
                <DayActionBar
                  gateSlot={gateButton('flex-1')}
                  gateKind={gateKind}
                  lang={lang}
                  phase={phase}
                  round={round}
                  eventBanner={eventBanner}
                  morningSummary={lastDawnAnnouncement?.dayBarSummary || null}
                  players={uiPlayers}
                  me={me}
                  votes={votes}
                  mayorId={mayorId}
                  hasVoted={hasVoted}
                  selectedTargetId={selectedTargetId}
                  canAdvancePhase={gameMode !== 'online'}
                  isOnlineMode={gameMode === 'online'}
                  dayReadyCount={dayReadyIds.length}
                  dayReadyRequired={dayReadyRequired}
                  isMyDayReady={isMyDayReady}
                  onToggleDayReady={
                    gameMode === 'online'
                      ? () => realtimeClient.sendDayReady(roomId, !isMyDayReady)
                      : undefined
                  }
                  onStartDayVoting={handleStartDayVoting}
                  offline={netDown}
                  voteLocked={voteLockKey === `${matchInstanceId}:${round}`}
                  onResolveDayVoting={() => {
                    setVoteLockKey(`${matchInstanceId}:${round}`);
                    void handleConfirmVoteEarly();
                  }}
                  onVoteCampfireAbstain={handleVoteCampfireAbstain}
                  onOpenChat={() => toggleDrawerPanel('chat')}
                  onReopenGMAnnouncement={
                    lastDawnAnnouncement
                      ? () => setGmAnnouncement(lastDawnAnnouncement)
                      : undefined
                  }
                />
              );
            })()}
            </HudBottom>
          )}
        </HudFrame>
      )}

      {/* 4. MODAL DRAWERS FOR CHAT, GM ASSISTANT, VIRTUAL CARDS, LEADERBOARD, HISTORY, ENCYCLOPEDIA */}
      {activeDrawer !== 'none' && (
        <ChatDrawerModal activeDrawer={activeDrawer} activeSpeakers={tabSpeakers(activeChatTab, gameMode === 'online', activeSpeakers, packSpeakers)} chatBottomRef={chatBottomRef} chatInput={chatInput} chatNotice={chatNotice || micNote} chatTab={activeChatTab} currentUser={currentUser} gameMode={gameMode} gmDeckMode={gmDeckMode} handleSendMessage={handleSendMessage} handleToggleMicSafe={handleToggleMicSafe} handleTriggerUserSpeech={handleTriggerUserSpeech} isMicOn={isMicOn} lang={lang} me={chatMe} messages={messages} onRetryMessage={handleRetryMessage} onlineVoice={onlineVoice} phase={phase} players={uiPlayers} roomId={roomId} setActiveDrawer={setActiveDrawer} setChatInput={setChatInput} packNew={packLast !== '' && packLast !== packSeen} setChatTab={chooseChatTab} setLobbyResetKey={setLobbyResetKey} setShellState={setShellState} t={t} villageSize={villageSize} virtualCardRoomId={virtualCardRoomId} onSignIn={() => { setActiveDrawer('none'); setInitialAccountTab('login'); setShowProfileModal(true); }} />
      )}

      {/* 5. PAUSE & SETTINGS MODAL (Includes Language, Sound & Camera Controls for Mobile & Desktop) */}
      {shellState === 'paused' && activeDrawer === 'none' && !showOnboardingTour && (
        <PauseModal roomCode={gameMode === 'online' ? roomId : null} leaveMatch={leaveMatch} clearSavedMatch={clearSavedAIMatchSnapshot} cameraPreset={cameraPreset} chooseCamera={chooseCamera} commitPauseTimerField={commitPauseTimerField} flatVillage={flatVillage} gameMode={gameMode} handleChangeLanguage={handleChangeLanguage} handleStartMatch={handleStartMatch} lockMouseLook={lockMouseLook} isBgmMuted={isBgmMuted} isSfxMuted={isSfxMuted} lang={lang} pauseTimerDraft={pauseTimerDraft} setActiveDrawer={setActiveDrawer} setIsBgmMuted={setIsBgmMuted} setIsSfxMuted={setIsSfxMuted} setPauseTimerDraft={setPauseTimerDraft} setShellState={setShellState} setShowOnboardingTour={setShowOnboardingTour} setTimerSeconds={setTimerSeconds} countdown={countdown} t={t} onSwitchNightRole={gameMode === 'ai_practice' && preferredRole === 'random' && !myWakeGuidance.wakesTonight ? handleSwitchToActiveNightRole : undefined} />
      )}

      {/* 6. OUTCOME-MATCHED VICTORY / GAME OVER MODAL */}
      {shellState === 'gameover' && gameResult && (
        <GameOverModal
          held={held}
          leaveMatch={leaveMatch}
          gameMode={gameMode}
          gameResult={gameResult}
          handleStartMatch={handleStartMatch}
          lang={lang}
          me={me}
          onOpenChat={() => setActiveDrawer('chat')}
          onBackToRoom={gameMode === 'online' && lobbyRoom?.code === roomId && lobbyRoom.reviewing ? () => realtimeClient.backToRoom(roomId) : undefined}
          onOpenNotebook={() => setIsNotebookOpen(true)}
          moments={notebook.timeline}
          players={players}
          story={gameMode === 'online' ? onlineMatchView?.story : storyRef.current}
          thoughts={gameMode === 'online' ? onlineMatchView?.thoughts : thoughtsForResult(botMindsRef.current, phase)}
          messages={messages}
          renderQuickFriend={renderQuickFriend}
          turnedCursedIds={gameMode === 'online' ? onlineMatchView?.gameResult?.turnedCursedIds : [...cursedWolfSince.keys()]}
          roomId={roomId}
          t={t}
        />
      )}

      {/* 7. ROOM CREATION & JOIN LOBBY MODAL */}
      <RoomLobbyModal
        key={lobbyResetKey}
        isOpen={lobbyModalState.isOpen}
        talk={{
          micOn: isMicOn,
          onToggleMic: () => {
            onlineVoice.unlockAudio();
            if (roomSuperseded) return;
            if (!isMicOn && realtimeClient.getTransportMode() === 'http') return setRoomStatusNotice({ tone: 'host', text: UI_TEXT[lang].voiceHttpUnavailable });
            setIsMicOn((on) => !on);
          },
        }}
        lang={lang}
        initialMode={lobbyModalState.mode}
        initialJoinCode={lobbyJoinCode}
        openRequest={lobbyModalState}
        onlineFriends={(friendsOverview?.friends ?? []).filter((f) => f.status !== 'offline')}
        renderQuickFriend={renderQuickFriend}
        onLeaveRoom={dropRoomNews}
        onLiveRoomCodeChange={(code, seats) => {
          setLobbyRoomCode(code);
          setLobbySeats(seats);
          if (!code) return;
          setRestoreRoomCode(null); // answered, as above
          joinLinkFlow.seated();
        }}
        restoreRoomCode={restoreRoomCode}
        onRestoreFailed={(why, reason) => {
          setActiveOnlineRoomCode(null);
          setRestoreRoomCode(null);
          setLobbyJoinCode(null);
          setLobbyModalState({ isOpen: false, mode: 'online' });
          setLobbyResetKey((k) => k + 1);
          if (joinLinkFlow.takeOver()) return;
          setRoomStatusNotice({
            tone: 'closed',
            text:
              reason ||
              (why === 'kicked'
                ? lang === 'vi' ? 'Chủ phòng đã mời bạn ra khỏi phòng.' : 'The host removed you from the room.'
                : lang === 'vi' ? 'Không vào lại được: phòng đã đóng hoặc đã bắt đầu.' : 'Could not rejoin: the room has closed or already started.'),
          });
        }}
        mapBiome={avatarConfig.mapBiome}
        avatarConfig={{ hat: avatarConfig.hat, cloakColor: avatarConfig.cloakColor }}
        onRoomBiomeChange={applyRoomConfig}
        onInviteFriend={(friendId, code) =>
          realtimeClient.sendFriendInvite(friendId, code, {
            name: currentUser.name,
            avatar: currentUser.avatar,
          })
        }
        currentUser={currentUser}
        villageSize={villageSize}
        timerConfig={timerConfig}
        onChangeVillageSize={setVillageSize}
        onChangeTimerConfig={handleUpdateTimerConfig}
        onClose={() => {
          setLobbyJoinCode(null);
          if (lobbyTalk) setIsMicOn(false); // its button is in the lobby: never live with it folded away
          // Closing the auto-reopened lobby after a reload means "don't resume": forget the saved room.
          if (!activeOnlineRoomCodeRef.current) setActiveOnlineRoomCode(null);
          setLobbyModalState({ ...lobbyModalState, isOpen: false });
        }}
        onLaunchOnlineRoom={(
          code,
          size,
          peers,
          matchRoles,
          serverTimers,
          initialMatchView,
          initialServerNow,
          initialChatMessages
        ) => {
          handleStartMatch(
            size,
            preferredRole,
            'online',
            code,
            peers,
            matchRoles,
            serverTimers,
            false,
            initialMatchView,
            initialServerNow,
            initialChatMessages
          );
        }}
        onLaunchGMHost={(code, size, deckMode) => {
          // A table left through Home is still the current one: go back to it instead.
          if (!openHeldGmTable()) launchGmHost(code, size, deckMode);
        }}
        onLaunchGMPlayerCard={(code) => {
          sound.stopBGM();
          setActiveOnlineRoomCode(null);
          setOnlineMatchView(null);
          setLobbyModalState({ isOpen: false, mode: 'gm' });
          setGameMode('gm');
          setVirtualCardRoomId(code);
          setActiveDrawer('none');
          setGmAnnouncement(null);
          setGameResult(null);
          setShellState('gm_player');
          try {
            replaceUrl(`?gm=${encodeURIComponent(code)}`);
          } catch {
            // ignore
          }
        }}
      />

      {/* 8. INTERACTIVE SPOTLIGHT ONBOARDING TOUR ("Guild hướng dẫn") */}
      <OnboardingTourModal
        isOpen={showOnboardingTour}
        lang={lang}
        onComplete={() => {
          try {
            localStorage.setItem('werewolf_3d_tour_done', '1');
          } catch {
            // storage blocked: still close the tour
          }
          setShowOnboardingTour(false);
        }}
      />

      {/* 9. SECRET 3D ROLE CARD MODAL */}
      {showRoleList && shellState === 'playing' && matchRoleDeck.length > 0 && (
        <RoleListModal
          lang={lang}
          roleIds={matchRoleDeck}
          onShowNotebook={() => {
            setShowRoleList(false);
            setIsNotebookOpen(true);
          }}
          onClose={() => setShowRoleList(false)}
        />
      )}
      {showMyRoleModal && !flyingIn && shellState !== 'paused' && (
        <RoleCardModal
          roleId={me.roleId}
          playerName={me.name}
          isAlive={me.isAlive}
          isMidMatch={!isRoleCardInitialOpen}
          privateSound={gameMode === 'ai_practice'}
          elderLives={me.roleId === 'elder' && me.isAlive ? (me.elderLives ?? 2) : null}
          nightTurn={
            phase === 'night' && me.isAlive && !isRoleCardInitialOpen && currentNightStep
              ? myNightStepIdx >= 0 ? HUD[lang].turnTonight(myNightStepIdx + 1, currentNightStep.totalSteps) : HUD[lang].noTurnTonight
              : null
          }
          lang={lang}
          onClose={() => {
            setShowMyRoleModal(false);
            setIsRoleCardInitialOpen(false);
            pressGate('start');
          }}
          onStartTour={() => {
            setShowMyRoleModal(false);
            setIsRoleCardInitialOpen(false);
            setShowOnboardingTour(true);
          }}
        />
      )}

      {/* 9A. END-OF-NIGHT SHORT-FILM KILL / DEATH CINEMATIC OVERLAY (ZERO EARLY TRIGGER & ZERO LEAK) */}
      {shellState === 'playing' && nightDeathCinematic && (
        <NightDeathCinematicOverlay
          cinematic={nightDeathCinematic}
          lang={lang}
          onContinue={handleDismissNightDeathCinematic}
        />
      )}

      {/* 9B. AUTHENTIC REAL-LIFE AI GAME MASTER DAWN / DUSK ANNOUNCEMENT OVERLAY */}
      {shellState === 'playing' && gmAnnouncement && !nightDeathCinematic && (
        <GMAnnouncementModal
          // The match is over: the button leads to the result screen, not to the next night.
          isMatchOver={Boolean(deferredGameOver || pendingSoloFinish)}
          announcement={gmAnnouncement}
          // Never folds by itself while it holds the table (online gate) or the next night (Solo).
          keepOpen={gameMode === 'ai_practice' ? !pendingSoloFinish : onlineMatchView?.gate?.mine === false && onlineMatchView.gate.kind === (gmAnnouncement.kind === 'dusk' ? 'night' : 'talk')}
          players={players}
          myName={me.name}
          held={verdictHeld}
          lang={lang}
          isMuted={isMuted}
          mayorId={mayorId}
          onReplayVoice={() =>
            sound.speakLocalized(gmAnnouncement.spokenNarration, lang, {
              pitch: gmAnnouncement.kind === 'dawn' ? 0.96 : 0.88,
              rate: 0.98,
              volume: 0.9,
              victims: gmAnnouncement.victims,
            })
          }
          onContinue={handleDismissGMAnnouncement}
        />
      )}

      {/* 10. ACCOUNT & PROFILE MODAL */}
      {showProfileModal && (
        <SocialLoginModal
          currentUser={currentUser}
          authToken={authToken}
          initialTab={initialAccountTab}
          lang={lang}
          onClose={() => {
            setShowProfileModal(false);
            setInitialAccountTab(null);
          }}
          onSaveProfile={(profile, token) => {
            // Signing out gives a held waiting-room chair back, while the account's token can still prove it is ours.
            if (token === null && currentUser.id.startsWith('acc_')) giveUpLobbySeat();
            if (token !== undefined) {
              setAuthToken(token);
              try {
                if (token) {
                  localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
                } else {
                  signInMovedRef.current = false; // signed out here: do not walk into the other tab's account
                  if (isOwnSignIn(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY), authToken)) localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
                }
              } catch {
                // ignore
              }
            }
            const isSignedIn =
              profile.provider &&
              profile.provider !== 'guest' &&
              Boolean(profile.handle && profile.handle.trim());
            const rawProfileId = (profile as { id?: string }).id;
            const nextId =
              typeof rawProfileId === 'string' && rawProfileId.trim().length > 0
                ? rawProfileId.trim()
                : isSignedIn
                ? `acc_${profile.handle!.trim().toLowerCase()}`
                : getOrCreateTabGuestIdentity(currentUser.id.startsWith('acc_')).id;
            const prevId = currentUser.id;
            const nextUser: UserProfileData = {
              ...currentUser,
              id: nextId,
              name: profile.name,
              avatar: profile.avatar,
              provider: profile.provider,
              handle: profile.handle,
              region: profile.region,
              elo: profile.elo ?? currentUser.elo,
              matchesPlayed: profile.matchesPlayed ?? currentUser.matchesPlayed ?? 0,
              wins: profile.wins ?? currentUser.wins ?? 0,
            };
            setCurrentUser(nextUser);
            try {
              // A guest who rolled (or typed) a pool name keeps it: it is this tab's name from now on.
              if (!isSignedIn && isVillageName(nextUser.name)) {
                sessionStorage.setItem('werewolf_guest_name', nextUser.name);
                rememberGuestName(nextId, nextUser.name);
              }
              localStorage.setItem('werewolf_user', JSON.stringify(nextUser));
            } catch {
              // storage full or blocked: keep the profile in memory
            }
            // Immediately sync updated profile id, name & avatar into 3D village players
            setPlayers((prev) =>
              prev.map((p) =>
                p.id === prevId
                  ? { ...p, id: nextId, name: profile.name, avatar: profile.avatar }
                  : p
              )
            );
          }}
        />
      )}

      {/* 11. AGROU AVATAR LOCKER & MAP BIOME CUSTOMIZER */}
      {showAvatarLocker && (
        <React.Suspense fallback={null}>
          <AgrouAvatarLockerModal
            isOpen={showAvatarLocker}
            lang={lang}
            config={avatarConfig}
            signedIn={currentUser.id.startsWith('acc_')}
            onChange={(next) => {
              handleUpdateAvatarConfig(next);
              saveOutfitToAccount(next);
            }}
            onClose={() => setShowAvatarLocker(false)}
          />
        </React.Suspense>
      )}

      {/* 12. AGROU PARCHMENT DEDUCTION NOTEBOOK DRAWER */}
      <AgrouNotebookDrawer
        isOpen={isNotebookOpen}
        lang={lang}
        players={uiPlayers}
        meId={me.id}
        isAlive={me.isAlive}
        isWolf={canSeeWolfChat(chatMe)}
        packOpen={chatTab === 'wolf'}
        mayorId={mayorId}
        phase={phase}
        selectedTargetId={selectedTargetId}
        notebook={notebook}
        onVotePlayer={gateKind ? undefined : handleSelect3DPlayer}
        onUpdatePlayerNote={handleUpdateNotebookPlayer}
        onUpdateFreeText={(freeText) =>
          setNotebook((prev) => ({ ...prev, freeText }))
        }
        onShareSummaryToChat={handleShareNotebookToChat}
        onShowRoles={
          shellState === 'playing' && matchRoleDeck.length > 0
            ? () => {
                setIsNotebookOpen(false);
                setShowRoleList(true);
              }
            : undefined
        }
        onClose={() => setIsNotebookOpen(false)}
      />

      {/* 13. FRIENDS & LIVE ONLINE PRESENCE MODAL */}
      <FriendsModal
        isOpen={showFriendsModal}
        lang={lang}
        currentUser={currentUser}
        authToken={authToken}
        activeOnlineRoomCode={
          gameMode === 'online' && shellState !== 'title'
            ? activeOnlineRoomCodeRef.current || roomId
            : lobbyRoomCode // the folded waiting room on the title screen
        }
        overview={friendsOverview}
        onRefreshOverview={refreshFriendsOverview}
        onJoinFriendRoom={(code) => {
          setShowFriendsModal(false);
          void joinRoomByCode(code);
        }}
        onInviteFriendToRoom={(friendUserId, code) =>
          realtimeClient.sendFriendInvite(friendUserId, code, {
            name: currentUser.name,
            avatar: currentUser.avatar,
          })
        }
        onClose={() => setShowFriendsModal(false)}
      />

      <RoomNotices
        overResult={shellState === 'gameover'}
        where={lobbyModalState.isOpen ? 'lobby' : shellState === 'title' ? 'title' : undefined}
        lang={lang}
        t={t}
        roomSuperseded={roomSuperseded}
        setRoomSuperseded={setRoomSuperseded}
        roomStatusNotice={(roomStatusNotice?.limit && lobbyModalState.isOpen && lobbyModalState.mode === 'online') || (roomStatusNotice?.expired && showProfileModal) || (roomStatusNotice?.tone === 'host' && roomStatusNotice.action && showMyRoleModal) ? null : roomStatusNotice?.ask && (roomStatusNotice.ask.held === lobbyRoomCode || shellState === 'gameover') ? { ...roomStatusNotice, text: roomStatusNotice.ask.lobbyText } : roomStatusNotice}
        setRoomStatusNotice={(next) => {
          if (roomStatusNotice?.expired) forgetSessionCut(); // dismissed: forget the seat too
          setRoomStatusNotice(next);
        }}
      >
        {shellState === 'gameover' && inviteToast}
      </RoomNotices>

      {/* 15. INCOMING FRIEND ROOM INVITATION TOAST (on the result screen it stacks with the notices above) */}
      {shellState !== 'gameover' && inviteToast}
    </div>
  );
}
