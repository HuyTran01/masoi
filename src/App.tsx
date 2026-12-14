import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Moon,
  Sun,
  Shield,
  Skull,
  Eye,
  EyeOff,
  Send,
  MessageSquare,
  Camera,
  ChevronDown,
  ChevronUp,
  FastForward,
  Mic,
  MicOff,
  Trophy,
  History,
  BookOpen,
  Smartphone,
  FlaskConical,
  Play,
  X,
  Compass,
  HelpCircle,
  Globe,
  Bot,
  Ghost,
  Volume2,
  VolumeX,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Plus,
  Minus,
  Crosshair,
  UserRound,
  View,
  RotateCcw,
  RotateCw,
  BookMarked,
  Crown,
  Lock,
} from 'lucide-react';
import type { GraphicsQuality } from './components/TitleScreenOverlay';

// Landing/lobby/GM screens must not download Three.js (~640 kB) before a match scene is needed.
const WerewolfVillage3D = React.lazy(() =>
  import('./components/WerewolfVillage3D').then((m) => ({ default: m.WerewolfVillage3D }))
);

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
  CameraViewPreset,
  getContextualInteractionPrompt,
  getNextCameraPreset,
  isDirectLookCameraPreset,
} from './game/fpvCamera';
import { GMAssistantView } from './components/GMAssistantView';
import { VirtualCardPlayerView } from './components/VirtualCardPlayerView';
import { LeaderboardView } from './components/LeaderboardView';
import { MatchHistoryView } from './components/MatchHistoryView';
import { RoleEncyclopediaView } from './components/RoleEncyclopediaView';
import { RoleCardModal } from './components/RoleCardModal';
import {
  SocialLoginModal,
  UserProfileData,
  AuthProviderId,
  AccountModalTab,
} from './components/SocialLoginModal';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { RoomLobbyModal, LobbyParticipant } from './components/RoomLobbyModal';
import { VoiceChatBar } from './components/VoiceChatBar';
import { TitleScreenOverlay } from './components/TitleScreenOverlay';
import { GameTopHud } from './components/GameTopHud';
import { NightActionConsole } from './components/NightActionConsole';
import { DayActionBar } from './components/DayActionBar';
import { GMAnnouncementModal } from './components/GMAnnouncementModal';
const AgrouAvatarLockerModal = React.lazy(() =>
  import('./components/AgrouAvatarLockerModal').then((m) => ({ default: m.AgrouAvatarLockerModal }))
);
import { AgrouNotebookDrawer } from './components/AgrouNotebookDrawer';
import { AgrouEmoteWheel } from './components/AgrouEmoteWheel';
import { NightDeathCinematicOverlay } from './components/NightDeathCinematicOverlay';
import { RoleRevealRoster } from './components/RoleRevealRoster';
import { FriendsModal } from './components/FriendsModal';
import { realtimeClient } from './utils/realtimeClient';
import { useOnlineVoice } from './utils/useOnlineVoice';
import type {
  RealtimeChatMessage,
  RealtimePlayerPose,
  RealtimeTimerConfig,
} from './server/realtimeRooms';
import type { OnlinePlayerMatchView } from './server/onlineMatchEngine';
import type { GMDeckMode } from './server/gmRooms';
import type { SocialOverviewResponse } from './server/socialStore';
import {
  Player,
  RoleId,
  Language,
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
  sanitizeRolePool,
  getDyingWolfVictimsForWitch,
  resolveNightActions,
  applyDayLynch,
  castSingleDayVote,
  buildVoteTallyEntries,
  checkWinCondition,
  computeFactionAliveCounts,
} from './game/rules';
import {
  AgrouAvatarConfig,
  AgrouEmoteEvent,
  AgrouEmoteId,
  AgrouMapBiome,
  AgrouNotebookState,
  CAMPFIRE_ABSTAIN_ID,
  PlayerNotebookNote,
  appendNotebookTimelineEvent,
  createInitialNotebook,
  electMayorForVillage,
  formatNotebookShareSummary,
  getBotCosmetics,
  isVoiceMicLockedAtNight,
  loadAgrouAvatarConfig,
  localizeAutoGuestName,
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
  stripMarkdownAsterisks,
  buildBotDayDiscussionLines,
  getStepInitialTimerSeconds,
  prepareNightStartForHuman,
  buildNightSkillCutsceneForStep,
  shouldAutoAdvanceOnTimerZero,
  resolveHunterTimeoutTarget,
  buildDawnGMAnnouncement,
  buildDuskGMAnnouncement,
  determineEndOfNightCinematic,
  GMAnnouncementData,
  CustomTimerConfig,
  DEFAULT_TIMER_CONFIG,
} from './game/autoGM';
import {
  AIMatchBrain,
  ScheduledBotBeat,
  STORYLINE_CATALOG,
  applyStorylineRoleSetup,
  createAIMatchBrain,
  recordBotSeerInspection,
  recordRoundPublicOutcome,
  generateScheduledDiscussionBeats,
  generateGallowsDefenseBeat,
  generateHumanChatResponses,
} from './game/smartAI';
import { UI_TEXT } from './utils/i18n';
import { sound } from './utils/sound';
import { addMatchHistory } from './utils/storage';
import confetti from 'canvas-confetti';

// Keyboard-shortcut hints ([E]/[T]) are meaningless on touch screens.
const tr = (lang: Language, m: Record<Language, string>): string => m[lang] ?? m.en;

const IS_TOUCH_DEVICE =
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

const ACTIVE_MATCH_SNAPSHOT_KEY = 'werewolf_active_match_v1';
const AUTH_TOKEN_STORAGE_KEY = 'werewolf_auth_token';

interface SavedAIMatchSnapshot {
  savedAt: number;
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
  seerInspectResult?: string | null;
  knownWolfIds?: string[];
  villageSize: number;
  preferredRole: RoleId | 'random';
  preferredStoryline?: StorylineId;
  aiBrain?: AIMatchBrain | null;
  dawnKilledNames?: string[];
  dawnKilledIds?: string[];
  eventBanner: string;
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
    return parsed as SavedAIMatchSnapshot;
  } catch {
    return null;
  }
}

const ACTIVE_ONLINE_ROOM_KEY = 'werewolf_active_online_room';
// A GM host who reloads mid-game must land back in the SAME room (GMAssistantView restores its state by room code).
const ACTIVE_GM_HOST_KEY = 'werewolf_active_gm_host';
function readActiveGmHost(): { code: string; deckMode: GMDeckMode; size: number } | null {
  try {
    if (new URLSearchParams(window.location.search).get('gm')) return null;
    const raw = sessionStorage.getItem(ACTIVE_GM_HOST_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { code?: string; deckMode?: GMDeckMode; size?: number };
    if (!v.code || !/^GM-\d{3,}$/.test(v.code)) return null;
    return { code: v.code, deckMode: v.deckMode === 'physical_cards' ? 'physical_cards' : 'virtual_deck', size: Number(v.size) || 8 };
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

const VILLAGE_BADGE_CLASSES: Record<number, { badgeClass: string; stars: string }> = {
  6: {
    badgeClass: 'text-emerald-400 bg-emerald-950/90 border-emerald-500/50',
    stars: '★☆☆☆',
  },
  8: {
    badgeClass: 'text-sky-400 bg-sky-950/90 border-sky-500/50',
    stars: '★★☆☆',
  },
  10: {
    badgeClass: 'text-amber-400 bg-amber-950/90 border-amber-500/50',
    stars: '★★★☆',
  },
  12: {
    badgeClass: 'text-rose-400 bg-rose-950/90 border-rose-500/50',
    stars: '★★★★',
  },
};

type DrawerTool =
  | 'none'
  | 'chat'
  | 'gm'
  | 'cards'
  | 'leaderboard'
  | 'history'
  | 'encyclopedia';

function getOrCreateTabGuestIdentity(): { id: string; defaultName: string } {
  const randomSuffix = () => Math.floor(100 + Math.random() * 900);
  try {
    let uid = sessionStorage.getItem('werewolf_client_uid');
    if (!uid || uid === 'usr_me') {
      uid = `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      sessionStorage.setItem('werewolf_client_uid', uid);
    }
    const savedLang = localStorage.getItem('werewolf_lang') as Language | null;
    const prefix = UI_TEXT[savedLang && UI_TEXT[savedLang] ? savedLang : 'vi'].guestPlayerPrefix;
    let guestName = sessionStorage.getItem('werewolf_guest_name');
    if (!guestName || guestName === 'Thợ Săn Đêm' || /^Thợ Săn #\d+$/.test(guestName)) {
      guestName = `${prefix} #${randomSuffix()}`;
      sessionStorage.setItem('werewolf_guest_name', guestName);
    }
    return { id: uid, defaultName: guestName };
  } catch {
    const suf = randomSuffix();
    return {
      id: `usr_${Date.now().toString(36)}_${suf}`,
      defaultName: `${UI_TEXT.vi.guestPlayerPrefix} #${suf}`,
    };
  }
}

/** Grace before a night step is reading time, not action time: never show more than the step length (cap 0 = no cap). */
function capOnlineCountdown(remaining: number, capSec: number): number {
  return capSec > 0 ? Math.min(remaining, capSec) : remaining;
}

export default function App() {
  // Game Shell State ('title' | 'playing' | 'paused' | 'gameover' | 'gm_host' | 'gm_player')
  const [shellState, setShellState] = useState<
    'title' | 'playing' | 'paused' | 'gameover' | 'gm_host' | 'gm_player'
  >(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('gm') || params.get('gmroom') || params.get('room')) return 'gm_player';
    if (params.get('autostart') === '1') return 'playing';
    if (readActiveGmHost()) return 'gm_host';
    return 'title';
  });

  const [gameMode, setGameMode] = useState<GameMode>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('gm') || params.get('gmroom') || params.get('room')) return 'gm';
    if (readActiveGmHost()) return 'gm';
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
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [initialAccountTab, setInitialAccountTab] = useState<AccountModalTab | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });
  const [showFactionHints, setShowFactionHints] = useState<boolean>(false);
  const [activeToolPopover, setActiveToolPopover] = useState<'none' | 'props' | 'voice'>('none');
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
  const [freeLook360, setFreeLook360] = useState<boolean>(false);
  const [aimedPlayerId, setAimedPlayerId] = useState<string | null>(null);
  const [aimedOwnSeat, setAimedOwnSeat] = useState<boolean>(false);
  const [isUserRoaming, setIsUserRoaming] = useState<boolean>(false);
  const [returnToSeatTrigger, setReturnToSeatTrigger] = useState<number>(0);
  const [returnToSeatSeq, setReturnToSeatSeq] = useState<number>(0);
  const [jumpTriggerSeq, setJumpTriggerSeq] = useState<number>(0);
  const [fpvLookTurnRate, setFpvLookTurnRate] = useState<number>(0);
  const [ghostVerticalRate, setGhostVerticalRate] = useState<-1 | 0 | 1>(0);
  const preFreeLookCameraRef = useRef<CameraViewPreset | null>(null);
  const isResolvingVoteRef = useRef<boolean>(false);

  // Room Creation / Join Lobby Modal State
  const [lobbyModalState, setLobbyModalState] = useState<{
    isOpen: boolean;
    mode: 'online' | 'gm';
  }>(() => ({ isOpen: Boolean(readActiveOnlineRoomCode()), mode: 'online' }));

  // Interactive Spotlight Onboarding Guide ("Guild hướng dẫn")
  const [showOnboardingTour, setShowOnboardingTour] = useState<boolean>(false);

  // Mobile / Open-World Virtual D-Pad Vector
  const [moveVector, setMoveVector] = useState<{ x: number; z: number }>({ x: 0, z: 0 });

  // Fun Day Discussion Props (Tomatoes, Rotten Eggs, Roses, Water) & Agrou 3D Emotes
  const [activePropTool, setActivePropTool] = useState<PropType | null>(null);
  const [thrownProps, setThrownProps] = useState<ThrownPropEvent[]>([]);
  const [avatarConfig, setAvatarConfig] = useState<AgrouAvatarConfig>(() =>
    loadAgrouAvatarConfig()
  );
  const [showAvatarLocker, setShowAvatarLocker] = useState<boolean>(false);
  const [isNotebookOpen, setIsNotebookOpen] = useState<boolean>(false);
  const [notebook, setNotebook] = useState<AgrouNotebookState>(() => createInitialNotebook());
  const [emoteEvents, setEmoteEvents] = useState<AgrouEmoteEvent[]>([]);

  // Role Callout Voice Toast Banner & Non-Blocking Action Warning Toast
  const [roleCalloutToast, setRoleCalloutToast] = useState<{
    roleId: RoleId;
    quote: string;
    sfxLabel: string;
  } | null>(null);
  const [actionWarningToast, setActionWarningToast] = useState<string | null>(null);
  const [isSeerInspectPending, setIsSeerInspectPending] = useState<boolean>(false);
  const [isRoleCardInitialOpen, setIsRoleCardInitialOpen] = useState<boolean>(false);

  // Anti-Cheat Night Blindfold Override (allows player to close eyes after acting)
  const [hasClosedEyesTonight, setHasClosedEyesTonight] = useState<boolean>(false);
  const [lobbyResetKey, setLobbyResetKey] = useState<number>(0);

  // Authentic Real-Life AI Game Master Dawn/Dusk Announcements & Night Death Cinematic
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
          const isAutoGuestName =
            typeof parsed.name === 'string' &&
            (parsed.name.trim() === 'Thợ Săn Đêm' ||
              /^Thợ Săn #\d+$/.test(parsed.name.trim()) ||
              Object.values(UI_TEXT).some((tx) =>
                new RegExp(`^${tx.guestPlayerPrefix} #\\d+$`).test(parsed.name.trim())
              ));
          const resolvedName =
            typeof parsed.name === 'string' &&
            parsed.name.trim() &&
            (isSignedInAccount || !isAutoGuestName)
              ? parsed.name
              : fallback.name;
          return {
            ...fallback,
            ...parsed,
            id: resolvedId,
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
            nightActionSec: Math.max(5, Math.min(120, Number(parsed.nightActionSec) || 20)),
            botStepSec: Math.max(2, Math.min(20, Number(parsed.botStepSec) || 4)),
            dayDiscussSec: Math.max(10, Math.min(300, Number(parsed.dayDiscussSec) || 35)),
            dayVoteSec: Math.max(10, Math.min(180, Number(parsed.dayVoteSec) || 25)),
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
    return 'night';
  });
  const [round, setRound] = useState<number>(1);
  const [timerSeconds, setTimerSeconds] = useState<number>(20);
  const [wolfPupFrenzy, setWolfPupFrenzy] = useState<boolean>(false);
  const [elderSealActive, setElderSealActive] = useState<boolean>(false);
  const [matchInstanceId, setMatchInstanceId] = useState<number>(1);
  const lastAutoAdvancedKeyRef = useRef<string>('');
  const botVoteTimeoutRef = useRef<number | null>(null);
  const botPropTimeoutRef = useRef<number | null>(null);
  const phaseRef = useRef<Phase>(phase);
  const matchInstanceIdRef = useRef<number>(matchInstanceId);
  const onlineClockOffsetRef = useRef<number>(0);
  const onlinePhaseEndsAtRef = useRef<number>(0);
  // Night step length: server phaseEndsAt includes reading grace, but players must never see more than the step itself.
  const onlineStepCapSecRef = useRef<number>(0);
  const activeOnlineRoomCodeRef = useRef<string | null>(null);
  // Persisted per tab so an F5 mid-match can rejoin the same room/seat (server keeps playerSecret).
  const setActiveOnlineRoomCode = (code: string | null) => {
    activeOnlineRoomCodeRef.current = code;
    try {
      if (code) sessionStorage.setItem(ACTIVE_ONLINE_ROOM_KEY, code);
      else sessionStorage.removeItem(ACTIVE_ONLINE_ROOM_KEY);
    } catch {
      // storage unavailable (private mode): reload simply lands on title
    }
  };
  const lastReceivedMatchStateRef = useRef<{
    code: string;
    view: OnlinePlayerMatchView;
    serverNow: number;
  } | null>(null);
  const lastOnlineMatchIdRef = useRef<number>(0);
  const lastRoleCardMatchIdRef = useRef<number>(0);
  const lastOnlinePhaseRef = useRef<Phase | null>(null);
  const lastOnlineStepKeyRef = useRef<string>('');
  const lastSeenAnnouncementKeyRef = useRef<string>('');
  const lastSeenCinematicKeyRef = useRef<string>('');
  const lastSeenGameOverMatchIdRef = useRef<number>(0);
  // night pick just clicked: ignore stale room:match_state selections until it lands (ms timestamp)
  const pendingNightPickUntilRef = useRef(0);
  const lastNotebookSeerKeyRef = useRef<string>('');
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
    const initialMayorId = electMayorForVillage(
      readyPlayers,
      readyPlayers[Math.floor(Math.random() * readyPlayers.length)]?.id
    );
    readyPlayers = readyPlayers.map((p) => ({
      ...p,
      isMayor: Boolean(initialMayorId && p.id === initialMayorId),
    }));
    return { readyPlayers, prepared, initialMayorId };
  });

  const [players, setPlayers] = useState<Player[]>(() => initialBootState.readyPlayers);
  const [mayorId, setMayorId] = useState<string | null>(() => initialBootState.initialMayorId);
  const playersRef = useRef<Player[]>(players);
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
  const lastNightStepRunRef = useRef<string>('');
  const [witchPoisonTargetId, setWitchPoisonTargetId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.witchPoisonTargetId || null
  );
  const [tonightWolfVictimId, setTonightWolfVictimId] = useState<string | null>(
    () => initialBootState.prepared.preSimulatedActions.wolfTargetId || null
  );
  const [seerInspectResult, setSeerInspectResult] = useState<string | null>(null);
  const [showMyRoleModal, setShowMyRoleModal] = useState<boolean>(false);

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
  const [isMicOn, setIsMicOn] = useState<boolean>(false);
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);
  const prevAliveForMicRef = useRef<boolean>(true);

  // Real-time Multiplayer 3D Poses, Friends & Presence, and Room Lifecycle Notices
  const remotePlayerPosesRef = useRef<Record<string, RealtimePlayerPose>>({});
  const [showFriendsModal, setShowFriendsModal] = useState<boolean>(false);
  const [friendsOverview, setFriendsOverview] = useState<SocialOverviewResponse | null>(null);
  const lastFriendsFetchedUserIdRef = useRef<string | null>(null);
  const [lobbyJoinCode, setLobbyJoinCode] = useState<string | null>(() => readActiveOnlineRoomCode());
  const [incomingRoomInvite, setIncomingRoomInvite] = useState<{
    fromName: string;
    fromAvatar: string;
    roomCode: string;
    sentAt: number;
  } | null>(null);
  const [roomStatusNotice, setRoomStatusNotice] = useState<{
    tone: 'host' | 'closed';
    text: string;
  } | null>(null);

  const t = UI_TEXT[lang];

  // Chat & Anti-cheat Ghost Channel
  const [chatTab, setChatTab] = useState<'main' | 'ghost'>('main');
  const [chatInput, setChatInput] = useState<string>('');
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

  const clearScheduledBotChats = useCallback(() => {
    for (const id of botChatTimeoutsRef.current) {
      window.clearTimeout(id);
    }
    botChatTimeoutsRef.current = [];
  }, []);

  const scheduleBotBeats = useCallback(
    (beats: ScheduledBotBeat[], allowedPhases: Phase[], scheduledMatchId: number) => {
      for (const beat of beats) {
        const tid = window.setTimeout(() => {
          botChatTimeoutsRef.current = botChatTimeoutsRef.current.filter((x) => x !== tid);
          if (
            matchInstanceIdRef.current !== scheduledMatchId ||
            !allowedPhases.includes(phaseRef.current)
          ) {
            return;
          }
          const speakerNow = playersRef.current.find((p) => p.id === beat.speakerId);
          if (!speakerNow || !speakerNow.isAlive) return;
          setMessages((prev) => [
            ...prev,
            {
              id: `bot_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              senderId: beat.speakerId,
              senderName: beat.speakerName,
              text: beat.text,
              timestamp: Date.now(),
            },
          ]);
        }, Math.max(0, beat.delayMs));
        botChatTimeoutsRef.current.push(tid);
      }
    },
    []
  );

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
  const nightSchedulePills =
    gameMode === 'online' && onlineMatchView
      ? onlineMatchView.nightScheduleSummary.map((s) => ({
          key: s.key,
          roleId: s.roleId,
          isHumanTurn: s.isMyTurn,
        }))
      : localNightSchedule.map((s) => ({
          key: s.key,
          roleId: s.roleId,
          isHumanTurn: s.isHumanTurn,
        }));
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
    eloDelta: number;
    survivors: number;
  } | null>(null);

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
    phase === 'night' && me.isAlive && isMyTurnInNightStep && !hasClosedEyesTonight;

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
      if (authToken) {
        localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, authToken);
      } else {
        localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [authToken]);

  useEffect(() => {
    const token = authToken;
    if (!token) return;
    let cancelled = false;
    fetch('/api/accounts/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 401 || res.status === 404) {
          setAuthToken(null);
          try {
            localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
          } catch {
            // ignore
          }
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.ok || !data?.account) return;
        const acc = data.account as {
          id: string;
          username: string;
          displayName: string;
          avatar: string;
          region?: string;
          elo?: number;
          matchesPlayed?: number;
          wins?: number;
        };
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
  }, []);

  // Ensure living players can never view the dead-only Ghost chat tab
  useEffect(() => {
    if (me.isAlive && chatTab === 'ghost') {
      setChatTab('main');
    }
  }, [me.isAlive, chatTab]);

  // Cancel pending delayed bot vote / prop / chat timers & cutscenes whenever phase, match, or shell changes
  useEffect(() => {
    if (phase !== 'day_voting' && botVoteTimeoutRef.current !== null) {
      window.clearTimeout(botVoteTimeoutRef.current);
      botVoteTimeoutRef.current = null;
    }
    if (phase !== 'day_discussion' && botPropTimeoutRef.current !== null) {
      window.clearTimeout(botPropTimeoutRef.current);
      botPropTimeoutRef.current = null;
    }
    if (shellState !== 'playing' || (phase !== 'day_discussion' && phase !== 'day_voting')) {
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

  // Sync Ambient BGM with current phase (strictly ONLY during 3D 'playing' mode)
  useEffect(() => {
    if (shellState === 'playing') {
      sound.setBGMMode(phase === 'night' ? 'night' : 'day');
    } else {
      sound.stopBGM();
    }
  }, [shellState, phase]);

  // Sync spatial biome audio soundscape whenever mapBiome changes (Title, Locker, live matches)
  useEffect(() => {
    sound.setBiome(avatarConfig.mapBiome);
  }, [avatarConfig.mapBiome]);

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

  // Trigger dramatic Role Callout sound + voice quote when Quản Trò Máy calls a role
  const triggerNightRoleCallout = useCallback(
    (roleId: RoleId) => {
      const callRole = ROLES[roleId].wakeOrder > 0 ? roleId : 'werewolf';
      const info = sound.playRoleCallout(callRole, lang);
      setRoleCalloutToast({
        roleId: callRole,
        quote: info.quote,
        sfxLabel: info.sfxLabel,
      });
    },
    [lang]
  );

  // Auto-dismiss roleCalloutToast after 4s so it never blocks the 3D screen
  useEffect(() => {
    if (!roleCalloutToast) return;
    const timer = window.setTimeout(() => {
      setRoleCalloutToast(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [roleCalloutToast]);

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
      setRoleCalloutToast(null);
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

  // Auto-scroll chat drawer to bottom when new messages arrive or drawer opens (BUG-24)
  useEffect(() => {
    if (activeDrawer !== 'chat') return;
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeDrawer, chatTab]);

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
      setHasClosedEyesTonight(false);
      setActivePropTool(null);
      setActiveToolPopover('none');
      setSelectedTargetId(null);
      setSeerInspectResult(null);
      setIsUserRoaming(false);
      setAimedOwnSeat(false);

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

  // Automated Game Master ("Quản Trò Máy") sequential night step orchestrator
  // STRICTLY ONLY runs when shellState === 'playing' in local modes (NEVER in server-authoritative Online mode!)
  useEffect(() => {
    if (gameMode === 'online') return;
    if (shellState !== 'playing' || phase !== 'night' || !currentNightStep) return;
    const nightStepRunKey = `${matchInstanceId}:${round}:${nightStepIndex}`;
    if (resumingNightRef.current) {
      resumingNightRef.current = false;
      lastNightStepRunRef.current = nightStepRunKey;
      return;
    }
    // Pause/resume or tour close re-runs this effect; run each night step only once
    if (lastNightStepRunRef.current === nightStepRunKey) return;
    lastNightStepRunRef.current = nightStepRunKey;

    const awakeNow = isPlayerAwakeForNightStep(me, currentNightStep.key, round);
    setHasClosedEyesTonight(false);
    setSelectedTargetId(null); // a previous step's dock selection must not stay [pressed]
    setTimerSeconds(
      getStepInitialTimerSeconds(currentNightStep, myNightStepIdx, nightStepIndex, !me.isAlive)
    );

    setEventBanner(
      awakeNow
        ? `${currentNightStep.gmNarration[lang]} · ${currentNightStep.playerInstruction[lang]}`
        : currentNightStep.gmNarration[lang]
    );

    if (shellState === 'playing' && !(awakeNow && currentNightStep.key === 'seer')) {
      triggerNightRoleCallout(currentNightStep.roleId);
    }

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
      if (botUpdates.cupidLovers) {
        const [l1, l2] = botUpdates.cupidLovers;
        setCupidLovers([l1, l2]);
        setPlayers((prev) =>
          prev.map((p) => {
            if (p.id === l1) return { ...p, loverId: l2 };
            if (p.id === l2) return { ...p, loverId: l1 };
            return p;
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

  // Simulate ambient voice speakers in the village (AI Practice only — Online uses real WebRTC/SFU speakers)
  useEffect(() => {
    if (shellState !== 'playing') return;
    if (gameMode === 'online') {
      setActiveSpeakers([]);
      return;
    }
    const interval = setInterval(() => {
      if (phase === 'night') {
        const isWolf = me.roleId === 'werewolf' || me.roleId === 'wolf_pup';
        if (!isWolf || !me.isAlive) {
          setActiveSpeakers([]);
          return;
        }
        const otherLivingWolves = players.filter(
          (p) =>
            p.isAlive &&
            p.id !== me.id &&
            (p.roleId === 'werewolf' || p.roleId === 'wolf_pup')
        );
        const speakers: string[] = [];
        if (otherLivingWolves.length > 0) {
          const pick =
            otherLivingWolves[Math.floor(Math.random() * otherLivingWolves.length)];
          speakers.push(pick.name);
        }
        if (isMicOn && me.isAlive) speakers.push(me.name);
        setActiveSpeakers(speakers);
        return;
      }

      const alive = players.filter((p) => p.isAlive);
      if (alive.length === 0) return;
      const pick = alive[Math.floor(Math.random() * alive.length)];
      const speakers = [pick.name];
      if (isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)) {
        speakers.push(me.isAlive ? me.name : `👻 ${me.name}`);
      }
      setActiveSpeakers(speakers);
    }, 3000);
    return () => clearInterval(interval);
  }, [shellState, gameMode, phase, players, isMicOn, me]);

  // Auto-mute living mic on alive -> dead transition OR entering night; dead players keep Ghost Voice Channel open
  useEffect(() => {
    if (shellState !== 'playing') {
      prevAliveForMicRef.current = true;
      return;
    }
    if ((prevAliveForMicRef.current && !me.isAlive) || isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)) {
      setIsMicOn(false);
    }
    prevAliveForMicRef.current = me.isAlive;
  }, [shellState, me.isAlive, phase, me.roleId]);

  const onlineVoiceChannel = !me.isAlive
    ? 'ghost'
    : phase === 'night' && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup')
    ? 'wolf'
    : 'living';
  const onlineVoiceNightMuted = isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId);
  const onlineVoice = useOnlineVoice({
    enabled: shellState === 'playing',
    onlineRoomCode: gameMode === 'online' ? roomId : null,
    userPlayerId: me.id,
    channel: onlineVoiceChannel,
    isMicOn,
    isNightMuted: onlineVoiceNightMuted,
  });

  const handleToggleMicSafe = useCallback(() => {
    onlineVoice.unlockAudio();
    if (isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)) {
      return;
    }
    if (!me.isAlive) {
      setIsMicOn((prev) => {
        const next = !prev;
        setEventBanner(
          next
            ? lang === 'vi'
              ? '👻 Đã bật Mic Kênh Voice Hồn Ma — chỉ các Hồn Ma mới nghe được!'
              : '👻 Private Ghost Voice Channel ON — only Ghosts can hear you!'
            : lang === 'vi'
            ? '👻 Đã tắt Mic Kênh Hồn Ma.'
            : '👻 Ghost Voice Channel muted.'
        );
        return next;
      });
      return;
    }
    setIsMicOn((prev) => !prev);
  }, [me.isAlive, phase, me.roleId, lang, onlineVoice.unlockAudio]);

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
        `/api/social/overview?userId=${encodeURIComponent(currentUser.id)}`,
        { headers }
      );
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
    } catch {
      // ignore transient network errors
    }
  }, [currentUser.id, authToken]);

  // Auto-dismiss room lifecycle notices (Host Migration / Room Cancelled)
  useEffect(() => {
    if (!roomStatusNotice) return;
    const tid = window.setTimeout(() => setRoomStatusNotice(null), 6500);
    return () => window.clearTimeout(tid);
  }, [roomStatusNotice]);

  const showServerLimitNotice = useCallback((message: string) => {
    const text = `⚠️ ${message}`;
    setRoomStatusNotice((prev) =>
      prev?.tone === 'closed' && prev.text === text ? prev : { tone: 'closed', text }
    );
  }, []);

  // Identify live presence to server via WS + periodic HTTP heartbeat fallback
  useEffect(() => {
    if (!currentUser.id) return;
    const status: 'online' | 'in_lobby' | 'in_match' =
      shellState === 'playing' || shellState === 'paused' || shellState === 'gameover'
        ? gameMode === 'online'
          ? 'in_match'
          : 'online'
        : lobbyModalState.isOpen && lobbyModalState.mode === 'online'
        ? 'in_lobby'
        : 'online';
    const activeCode =
      gameMode === 'online' &&
      (shellState === 'playing' || shellState === 'paused' || shellState === 'gameover')
        ? activeOnlineRoomCodeRef.current || roomId
        : undefined;

    const identity = {
      userId: currentUser.id,
      username: currentUser.handle,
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
        await fetch('/api/presence/heartbeat', {
          method: 'POST',
          // acc_ ids must prove ownership, otherwise the server answers 401
          headers: {
            'content-type': 'application/json',
            ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({
            userId: identity.userId,
            username: identity.username,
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
    authToken,
    refreshFriendsOverview,
  ]);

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
      if (evt.type === 'presence:update' || evt.type === 'friend:updated') {
        scheduleRefresh();
      } else if (evt.type === 'friend:invite') {
        sound.playMysticChime();
        setIncomingRoomInvite({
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
    },
    [gameMode, roomId]
  );

  // Agrou Cosmetic Locker & Map Biome Persistence + Live 3D Avatar Sync
  const handleUpdateAvatarConfig = useCallback(
    (next: AgrouAvatarConfig) => {
      setAvatarConfig(next);
      saveAgrouAvatarConfig(next);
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
    [currentUser.id, gameMode, roomId, shellState, phase, me.isAlive]
  );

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

  const triggerSmartBotRepliesToHuman = useCallback(
    (text: string) => {
      if (
        gameMode === 'online' ||
        !me.isAlive ||
        !aiBrainRef.current ||
        (phaseRef.current !== 'day_discussion' && phaseRef.current !== 'day_voting')
      ) {
        return;
      }
      const brain = aiBrainRef.current;
      const snapshotPlayers = playersRef.current;
      const replies = generateHumanChatResponses(brain, text, snapshotPlayers, round, lang);
      if (replies.length === 0) return;

      scheduleBotBeats(replies, ['day_discussion', 'day_voting'], matchInstanceIdRef.current);
    },
    [gameMode, me.isAlive, round, lang, scheduleBotBeats]
  );

  const handleShareNotebookToChat = useCallback(() => {
    if (!me.isAlive) {
      setEventBanner(
        lang === 'vi'
          ? '🔒 Bạn đã chết thành Hồn Ma — Không thể gửi tin nhắn vào khung chat!'
          : '🔒 You are dead (Ghost) — Chat sending is locked!'
      );
      return;
    }
    const summaryText = formatNotebookShareSummary(notebook, players, lang);
    const nextMsg: ChatMessage = {
      id: `nb_share_${Date.now()}`,
      senderId: me.id,
      senderName: me.name,
      text: summaryText,
      timestamp: Date.now(),
      isGhost: false,
    };
    setMessages((prev) => [...prev, nextMsg]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, nextMsg);
    } else {
      triggerSmartBotRepliesToHuman(summaryText);
    }
    setEventBanner(
      lang === 'vi'
        ? '📒 Đã gửi tóm tắt Sổ Tay Suy Luận vào chat làng!'
        : '📒 Shared your Deduction Notebook summary to village chat!'
    );
    setIsNotebookOpen(false);
    setActiveDrawer('chat');
  }, [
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
      if (replaceExisting) {
        setMessages(
          incoming
            .filter((m) => m && m.id)
            .slice()
            .sort((a, b) => a.timestamp - b.timestamp)
        );
        return;
      }
      if (incoming.length === 0) return;
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const additions = incoming.filter((m) => m && m.id && !seen.has(m.id));
        if (additions.length === 0) return prev;
        return [...prev, ...additions].sort((a, b) => a.timestamp - b.timestamp);
      });
    },
    []
  );

  // Authoritatively reconcile client 3D state from a server-sanitized OnlinePlayerMatchView
  const applyOnlineMatchView = useCallback(
    (view: OnlinePlayerMatchView, serverNow?: number) => {
      const effectiveServerNow = typeof serverNow === 'number' ? serverNow : view.serverNow;
      onlineClockOffsetRef.current = effectiveServerNow - Date.now();
      onlinePhaseEndsAtRef.current = view.phaseEndsAt;
      onlineStepCapSecRef.current =
        view.phase === 'night' && typeof view.currentNightStep?.humanDurationSec === 'number'
          ? view.currentNightStep.humanDurationSec
          : 0;

      const isRematch =
        lastOnlineMatchIdRef.current !== 0 && view.matchId !== lastOnlineMatchIdRef.current;
      if (isRematch) {
        lastSeenAnnouncementKeyRef.current = '';
        lastSeenCinematicKeyRef.current = '';
        lastSeenGameOverMatchIdRef.current = 0;
        lastOnlineStepKeyRef.current = '';
        lastOnlinePhaseRef.current = null;
        lastNotebookSeerKeyRef.current = '';
        processedOnlineCutscenesRef.current.clear();
        playedLocalCutscenesRef.current.clear();
        clearSkillCutscenes();
        setOnlineGhostNightState(null);
        setGmAnnouncement(null);
        setLastDawnAnnouncement(null);
        setNightDeathCinematic(null);
        setPendingDawnAfterDeath(null);
        setGameResult(null);
        setSuspectTags({});
        setNotebook(createInitialNotebook());
        setHasClosedEyesTonight(false);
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
        sound.playNightBell();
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

      const myId = currentUserRef.current.id;
      const myCosmetics = avatarConfigRef.current;
      const syncedPlayers: Player[] = view.players.map((p) =>
        p.id === myId ? { ...p, hat: myCosmetics.hat, cloakColor: myCosmetics.cloakColor } : p
      );
      setPlayers(syncedPlayers);
      const viewer = syncedPlayers.find((p) => p.id === myId) || syncedPlayers[0];

      // Reliably open Role Card once per authoritative Online match start or rematch
      if (
        view.phase !== 'game_over' &&
        viewer?.roleId &&
        view.matchId !== lastRoleCardMatchIdRef.current &&
        (isRematch || (view.round === 1 && view.phase === 'night' && lastRoleCardMatchIdRef.current === 0))
      ) {
        lastRoleCardMatchIdRef.current = view.matchId;
        setIsRoleCardInitialOpen(true);
        setShowMyRoleModal(true);
      }

      const prevPhase = lastOnlinePhaseRef.current;
      const phaseChanged = prevPhase !== null && prevPhase !== view.phase;
      lastOnlinePhaseRef.current = view.phase;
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
        setHasClosedEyesTonight(false);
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
          setRoleCalloutToast(null);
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

      if (view.mySeerInspection && view.mySeerInspection.round === view.round) {
        const inspected = syncedPlayers.find((p) => p.id === view.mySeerInspection!.playerId);
        if (inspected) {
          const isWolf = view.mySeerInspection.isWerewolf;
          const resText = `${inspected.name}: ${
            isWolf ? `🐺 ${ROLES.werewolf.name[curLang]}` : `🛡️ ${ROLES.villager.name[curLang]}`
          }`;
          setSeerInspectResult(resText);
          setSuspectTags((prev) => {
            const nextTag = isWolf ? 'wolf_suspect' : 'trusted';
            return prev[inspected.id] === nextTag ? prev : { ...prev, [inspected.id]: nextTag };
          });
          const seerNbKey = `${view.matchId}:${view.round}:${inspected.id}`;
          if (lastNotebookSeerKeyRef.current !== seerNbKey) {
            lastNotebookSeerKeyRef.current = seerNbKey;
            setNotebook((prevNb) => {
              const withEntry = updateNotebookPlayerEntry(prevNb, inspected.id, {
                trust: isWolf ? 'wolf_lock' : 'trusted',
                guessedRole: isWolf ? 'werewolf' : 'villager',
              });
              return appendNotebookTimelineEvent(withEntry, {
                round: view.round,
                phaseLabel: curLang === 'vi' ? `Soi Đêm #${view.round}` : `Seer #${view.round}`,
                text: `🔮 ${resText}`,
                tone: 'clue',
              });
            });
            const seerCutsceneKey = `online_seer_${seerNbKey}`;
            if (viewer?.isAlive && !processedOnlineCutscenesRef.current.has(seerCutsceneKey)) {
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
        }
      } else if (stepChanged || view.phase !== 'night') {
        setSeerInspectResult(null);
      }

      if (stepChanged) {
        if (view.phase === 'night' && view.currentNightStep) {
          if (phaseChanged) {
            sound.playNightBell();
          }
          if (!(view.isMyNightTurn && view.currentNightStep.key === 'seer')) {
            triggerNightRoleCallout(view.currentNightStep.roleId);
          }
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
        } else if (view.phase === 'day_voting') {
          if (phaseChanged) {
            sound.playGavel();
          }
          setEventBanner(
            curLang === 'vi'
              ? `⚖️ ${curT.dayVoteTitle(view.round)} — Chọn 1 người hoặc bấm Lửa Trại để bỏ phiếu trắng!`
              : `⚖️ ${curT.dayVoteTitle(view.round)}`
          );
        }
      }

      if (view.phase !== 'day_discussion') {
        setNightDeathCinematic(null);
        setPendingDawnAfterDeath(null);
      }
      setGmAnnouncement((prev) => {
        if (!prev) return null;
        if (prev.kind === 'dawn' && view.phase !== 'day_discussion') return null;
        if (prev.kind === 'dusk' && (view.phase === 'day_discussion' || view.phase === 'day_voting')) {
          return null;
        }
        return prev;
      });

      const annKey = view.announcement
        ? `${view.matchId}:${view.round}:${view.announcement.kind}:${view.announcement.headline}`
        : '';
      const cinKey = view.deathCinematic
        ? `${view.matchId}:${view.round}:${view.deathCinematic.causeType}:${view.deathCinematic.victimName}`
        : '';
      const isNewCinematic = Boolean(cinKey && cinKey !== lastSeenCinematicKeyRef.current);
      const isNewAnnouncement = Boolean(annKey && annKey !== lastSeenAnnouncementKeyRef.current);

      if (view.announcement?.kind === 'dawn') {
        setLastDawnAnnouncement(view.announcement);
      }

      const appendAnnouncementToNotebook = (ann: NonNullable<typeof view.announcement>) => {
        setNotebook((prevNb) =>
          appendNotebookTimelineEvent(prevNb, {
            round: view.round,
            phaseLabel:
              ann.kind === 'dawn'
                ? curLang === 'vi'
                  ? `Bình Minh #${view.round}`
                  : `Dawn #${view.round}`
                : curLang === 'vi'
                ? `Hoàng Hôn #${view.round}`
                : `Dusk #${view.round}`,
            text: ann.dayBarSummary || ann.headline,
            tone: ann.victims.length > 0 ? 'death' : 'info',
          })
        );
      };

      if (isNewCinematic && view.deathCinematic) {
        lastSeenCinematicKeyRef.current = cinKey;
        if (view.deathCinematic.causeType === 'witch_poison') {
          sound.playWitchCauldron();
        } else if (view.deathCinematic.causeType === 'cupid_lover') {
          sound.playCupidHarp();
        } else if (view.deathCinematic.causeType === 'hunter_shot') {
          sound.playShotgunCock();
        } else {
          sound.playDeath();
        }
        if (viewer && !viewer.isAlive) {
          sound.playGhostWail();
        }
        setNightDeathCinematic(view.deathCinematic);
        if (isNewAnnouncement && view.announcement) {
          lastSeenAnnouncementKeyRef.current = annKey;
          setPendingDawnAfterDeath(view.announcement);
          appendAnnouncementToNotebook(view.announcement);
        }
      } else if (isNewAnnouncement && view.announcement) {
        lastSeenAnnouncementKeyRef.current = annKey;
        setGmAnnouncement(view.announcement);
        sound.playGMAnnouncement(
          view.announcement.kind,
          view.announcement.victims.length > 0,
          view.announcement.spokenNarration,
          curLang
        );
        appendAnnouncementToNotebook(view.announcement);
      }

      if (
        view.phase === 'game_over' &&
        view.gameResult &&
        lastSeenGameOverMatchIdRef.current !== view.matchId
      ) {
        lastSeenGameOverMatchIdRef.current = view.matchId;
        // once per matchId+room, persisted so a reload on game-over cannot re-apply ELO/history
        const appliedKey = `werewolf_applied_${activeOnlineRoomCodeRef.current || roomId}_${view.matchId}`;
        let alreadyApplied = false;
        try {
          alreadyApplied = localStorage.getItem(appliedKey) === '1';
          localStorage.setItem(appliedKey, '1');
        } catch {
          // ignore
        }
        sound.playVictory();
        confetti({ particleCount: 100, spread: 75 });

        const eloDelta = view.gameResult.myEloDelta;
        const userNow = currentUserRef.current;
        const nextElo = Math.max(1000, userNow.elo + eloDelta);
        const nextMatches = (userNow.matchesPlayed || 0) + 1;
        const nextWins = (userNow.wins || 0) + (eloDelta > 0 ? 1 : 0);
        const updatedUser: UserProfileData = alreadyApplied
          ? userNow
          : { ...userNow, elo: nextElo, matchesPlayed: nextMatches, wins: nextWins };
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
          survivors: view.gameResult.survivors,
        });
        setEventBanner(view.gameResult.reason);
        setShellState('gameover');

        if (!alreadyApplied) addMatchHistory({
          id: `match_onl_${view.matchId}_${Date.now()}`,
          roomId: activeOnlineRoomCodeRef.current || roomId,
          date: new Date().toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US'),
          winner: view.gameResult.winner as any,
          rounds: view.gameResult.rounds,
          playersCount: syncedPlayers.length,
          mvp: userNow.name,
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

  // Clean reset of match-scoped UI overlays, popovers, pointer lock & movement (BUG-19)
  const resetMatchUiState = useCallback(() => {
    setIsNotebookOpen(false);
    setShowMyRoleModal(false);
    setIsRoleCardInitialOpen(false);
    setActiveDrawer('none');
    setActiveToolPopover('none');
    setActivePropTool(null);
    setFreeLook360(false);
    preFreeLookCameraRef.current = null;
    if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
    setGmAnnouncement(null);
    setNightDeathCinematic(null);
    setPendingDawnAfterDeath(null);
    setRoleCalloutToast(null);
    setActionWarningToast(null);
    setIsSeerInspectPending(false);
    isResolvingVoteRef.current = false;
    clearScheduledBotChats();
    clearSkillCutscenes();
    processedOnlineCutscenesRef.current.clear();
    playedLocalCutscenesRef.current.clear();
    setOnlineGhostNightState(null);
    remotePlayerPosesRef.current = {};
    setMoveVector({ x: 0, z: 0 });
    setFpvLookTurnRate(0);
    setGhostVerticalRate(0);
  }, [clearScheduledBotChats, clearSkillCutscenes]);

  // Reconcile Dusk vote breakdown with Mayor x2 weight and Campfire Abstain row (BUG-08)
  const enrichDuskAnnouncementVotes = useCallback(
    (
      announcement: GMAnnouncementData,
      allVotes: VoteRecord[],
      beforePlayers: Player[],
      currentMayorId: string | null,
      curLang: Language
    ): GMAnnouncementData => {
      const tally = tallyVotesWithMayor(allVotes, currentMayorId);
      const playerVotesOnly = allVotes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID);
      const weightedEntries = buildVoteTallyEntries(beforePlayers, playerVotesOnly).map((entry) => ({
        ...entry,
        votes: tally.counts[entry.playerId] ?? entry.votes,
      }));
      if (tally.abstainCount > 0) {
        const abstainVoters = tally.abstainerIds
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
            (v): v is { id: string; name: string; avatar: string; seatNumber: number } =>
              Boolean(v)
          );
        weightedEntries.push({
          playerId: CAMPFIRE_ABSTAIN_ID,
          name: UI_TEXT[curLang].campfireAbstain,
          avatar: '🔥',
          seatNumber: 0,
          votes: tally.abstainCount,
          voters: abstainVoters,
        });
      }
      weightedEntries.sort((a, b) => b.votes - a.votes || a.seatNumber - b.seatNumber);
      return { ...announcement, voteBreakdown: weightedEntries };
    },
    []
  );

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
      if (afterMe.roleId === 'cupid' && resolvedLovers && resolvedLovers[0] && resolvedLovers[1]) {
        const idx1 = effectivePlayers.findIndex((p) => p.id === resolvedLovers[0]);
        const idx2 = effectivePlayers.findIndex((p) => p.id === resolvedLovers[1]);
        if (idx1 >= 0 && idx2 >= 0) {
          const p1 = effectivePlayers[idx1];
          const p2 = effectivePlayers[idx2];
          extraNotices.push(
            tr(curLang, {
              vi: `💘 Mật báo Quản Trò: Bạn đã ghép đôi ${p1.name} (#${idx1 + 1}) và ${p2.name} (#${idx2 + 1}) thành Tình Nhân sinh tử!`,
              en: `💘 Secret GM Tap: You linked ${p1.name} (#${idx1 + 1}) and ${p2.name} (#${idx2 + 1}) as star-crossed Lovers!`,
            })
          );
        }
      } else if (
        afterMe.roleId !== 'cupid' &&
        afterMe.loverId &&
        !(announcement.privateNotice || '').includes('💘')
      ) {
        const partnerIdx = effectivePlayers.findIndex((p) => p.id === afterMe.loverId);
        if (partnerIdx >= 0) {
          const partner = effectivePlayers[partnerIdx];
          extraNotices.push(
            tr(curLang, {
              vi: `💘 Mật báo Quản Trò: Đêm qua mũi tên Cupid đã ghép đôi bạn với ${partner.name} (#${partnerIdx + 1}). Hai bạn cùng sống, cùng chết!`,
              en: `💘 Secret GM Tap: Cupid bound you as Lovers with ${partner.name} (#${partnerIdx + 1}). You live and die together!`,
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
      initialChatMessages?: RealtimeChatMessage[]
    ) => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      const nextMode = modeOverride || gameMode;
      setGameMode(nextMode);
      const count =
        customParticipants && customParticipants.length >= 4
          ? customParticipants.length
          : customCount || villageSize || 8;
      setVillageSize(count);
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
        setActiveOnlineRoomCode(effectiveRoomCode);
        onlineClockOffsetRef.current = 0;
        onlinePhaseEndsAtRef.current = 0;
        lastOnlineMatchIdRef.current = 0;
        lastRoleCardMatchIdRef.current = 0;
        lastOnlinePhaseRef.current = null;
        lastOnlineStepKeyRef.current = '';
        lastSeenAnnouncementKeyRef.current = '';
        lastSeenCinematicKeyRef.current = '';
        lastSeenGameOverMatchIdRef.current = 0;
        lastNotebookSeerKeyRef.current = '';
        setOnlineMatchView(null);
      } else {
        setActiveOnlineRoomCode(null);
        lastReceivedMatchStateRef.current = null;
        setOnlineMatchView(null);
      }

      const roleChoice = forcedRole ?? preferredRole;
      // shortcut: preferredRole/storyline may add a role outside rolePool (explicit choice wins)
      const baseDeck = assignPreferredRoleToDeck(generateBalancedRoster(count, undefined, Math.random, rolePool), roleChoice);
      const deck =
        nextMode === 'online'
          ? baseDeck
          : applyStorylineRoleSetup(baseDeck, preferredStoryline, count, roleChoice);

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

      const initialMayorId = electMayorForVillage(
        rawPlayers,
        rawPlayers[Math.floor(Math.random() * rawPlayers.length)]?.id
      );
      const freshPlayers: Player[] = rawPlayers.map((p) => ({
        ...p,
        isMayor: Boolean(initialMayorId && p.id === initialMayorId),
      }));

      resetMatchUiState();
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
      clearSavedAIMatchSnapshot();
      setSavedMatchSnapshot(null);

      if (nextMode === 'online') {
        aiBrainRef.current = null;
        gallowsDefenseScheduledRoundRef.current = -1;
        setPlayers(freshPlayers);
        setRound(1);
        setPhase('night');
        setNightStepIndex(0);
        setTimerSeconds(serverTimerConfig?.nightActionSec ?? timerConfig.nightActionSec);
        setHasInspectedTonight(false);
        setHasClosedEyesTonight(false);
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
          vi: `🤖 Quản Trò Máy: Ván đấu ${count} người bắt đầu! Vai trò bí mật của bạn là ${assignedDef.name.vi}.`,
          en: `🤖 Auto-GM: ${count}-player match started! Your secret role is ${assignedDef.name.en}.`,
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
      sound.playVictory();
      confetti({ particleCount: 100, spread: 75 });
      const finalMe = finalPlayers.find((p) => p.id === currentUser.id) || me;
      const userSide = ROLES[finalMe.roleId].faction;
      const didUserWin =
        (winner === 'villagers' && userSide === 'villager') ||
        (winner === 'werewolves' && userSide === 'werewolf') ||
        (winner === 'tanner' && finalMe.roleId === 'tanner') ||
        (winner === 'lovers' && Boolean(finalMe.loverId));

      const eloDelta = winner === 'draw' ? 0 : didUserWin ? 28 : -14;
      const nextElo = Math.max(1000, currentUser.elo + eloDelta);
      const nextMatches = (currentUser.matchesPlayed || 0) + 1;
      const nextWins = (currentUser.wins || 0) + (didUserWin ? 1 : 0);
      const updatedUser: UserProfileData = {
        ...currentUser,
        elo: nextElo,
        matchesPlayed: nextMatches,
        wins: nextWins,
      };
      setCurrentUser(updatedUser);
      localStorage.setItem('werewolf_user', JSON.stringify(updatedUser));

      // Solo ELO stays local; authoritative server ELO updates happen only on Online matches.
      clearSavedAIMatchSnapshot();
      setSavedMatchSnapshot(null);
      setPhase('game_over');
      setShellState('gameover');
      setGameResult({
        winner,
        reason,
        rounds: currentRound,
        eloDelta,
        survivors: finalPlayers.filter((p) => p.isAlive).length,
      });
      setEventBanner(reason);

      addMatchHistory({
        id: 'match_' + Date.now(),
        roomId,
        date: new Date().toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US'),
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
    [currentUser, me, roomId, authToken]
  );

  // Resolve Night Actions -> Transition to Day with Authentic Real-Life GM Morning Briefing
  const handleResolveNight = useCallback((overrides?: { hunterTargetId?: string | null }) => {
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
    const hasLivingAiPackmate = players.some(
      (p) => p.id !== me.id && p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'wolf_pup')
    );
    if ((!isHumanLivingWolf || hasLivingAiPackmate) && (!wolfTarget || (wolfPupFrenzy && !secondTarget))) {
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
        const fallbackPrey = players.filter(
          (p) => p.isAlive && p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup'
        );
        if (fallbackPrey.length > 0) {
          wolfTarget = fallbackPrey[Math.floor(Math.random() * fallbackPrey.length)].id;
        }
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

    const { updatedPlayers, result } = resolveNightActions(players, actions, {
      wolfPupTriggered: wolfPupFrenzy,
      roundNumber: round,
      elderSealActive,
    });

    // Only track bot Seer's inspections AFTER night deaths — dead Bot Seer NEVER leaks telepathy!
    const livingBotSeer = updatedPlayers.find(
      (p) => p.roleId === 'seer' && Boolean(p.isBot) && p.isAlive
    );
    const isBotSeerAlive = Boolean(livingBotSeer);
    if (livingBotSeer && result.seerInspection) {
      if (aiBrainRef.current) {
        recordBotSeerInspection(
          aiBrainRef.current,
          livingBotSeer.id,
          result.seerInspection.playerId,
          result.seerInspection.isWerewolf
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
    setRoleCalloutToast(null);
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

    if (deathRevealState) {
      if (humanDiedTonight) {
        if (deathRevealState.causeType === 'witch_poison') {
          sound.playWitchCauldron();
        } else if (deathRevealState.causeType === 'cupid_lover') {
          sound.playCupidHarp();
        } else if (deathRevealState.causeType === 'hunter_shot') {
          sound.playShotgunCock();
        } else {
          sound.playDeath();
        }
        sound.playGhostWail();
      } else {
        sound.playDeath();
      }
    }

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
        phaseLabel: lang === 'vi' ? `Bình Minh #${round}` : `Dawn #${round}`,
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
      id: `sys_dawn_${Date.now()}`,
      senderId: 'sys',
      senderName: lang === 'vi' ? '🎙️ Quản Trò AI' : '🎙️ AI Game Master',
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

    const winCheck = checkWinCondition(effectivePlayers);
    if (winCheck.isOver) {
      finishGame(winCheck.winner || 'villagers', winCheck.reason, effectivePlayers, round);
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
      sound.playGMAnnouncement(
        'dawn',
        dawnAnnouncement.victims.length > 0,
        dawnAnnouncement.spokenNarration,
        lang
      );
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
        players: effectivePlayers,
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
      scheduleBotBeats(scheduledBeats, ['day_discussion'], matchInstanceIdRef.current);
    } else if (gameMode !== 'online') {
      const botDiscussionLines = buildBotDayDiscussionLines(
        effectivePlayers,
        publicKilledNames,
        lang,
        isBotSeerAlive ? result.seerInspection : null,
        round
      );
      if (botDiscussionLines.length > 0) {
        const now = Date.now();
        setMessages((prev) => [
          ...prev,
          ...botDiscussionLines.map((line, idx) => ({
            id: `bot_chat_${now}_${idx}`,
            senderId: line.senderId,
            senderName: line.senderName,
            text: line.text,
            timestamp: now + idx + 1,
          })),
        ]);
      }
    }

    // Visual 3D prop teasing & expressive Agrou campfire emote between bots
    const aliveBots = effectivePlayers.filter((p) => p.isBot && p.isAlive);
    if (aliveBots.length >= 2) {
      const botPick = aliveBots[Math.floor(Math.random() * aliveBots.length)];
      const otherBot = aliveBots.find((b) => b.id !== botPick.id) || aliveBots[0];
      const scheduledMatchId = matchInstanceIdRef.current;
      if (botPropTimeoutRef.current !== null) {
        window.clearTimeout(botPropTimeoutRef.current);
      }
      botPropTimeoutRef.current = window.setTimeout(() => {
        botPropTimeoutRef.current = null;
        if (
          phaseRef.current !== 'day_discussion' ||
          matchInstanceIdRef.current !== scheduledMatchId
        ) {
          return;
        }
        handleThrowProp(botPick.id, otherBot.id, round % 2 === 0 ? 'egg' : 'tomato');
        handleTriggerEmote(dawnAnnouncement.victims.length > 0 ? 'panic' : 'wave', otherBot.id);
      }, 900);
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
    scheduleBotBeats,
    timerConfig,
    t,
    lang,
  ]);

  // Step-by-step Night Progression moderated by Quản Trò Máy (Online mode is server-paced; no Host skip)
  const handleAdvanceNightStep = useCallback((overrides?: { hunterTargetId?: string | null }) => {
    if (phase !== 'night') return;
    if (gameMode === 'online') return;
    const nextIdx = nightStepIndex + 1;
    if (nextIdx < nightSchedule.length) {
      const nextStep = nightSchedule[nextIdx] || null;
      const nextTimer = getStepInitialTimerSeconds(nextStep, myNightStepIdx, nextIdx, !me.isAlive);
      setHasClosedEyesTonight(false);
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
      sound.playCardFlip();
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
        const botAct = computeAutoGMBotNightStepAction(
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
        if (botAct.wolfTargetId) simWolfTarget = botAct.wolfTargetId;
        if (botAct.secondWolfTargetId) simSecondTarget = botAct.secondWolfTargetId;
        if (botAct.guardTargetId) simGuardTarget = botAct.guardTargetId;
        if (botAct.hunterTargetId !== undefined) simHunterTarget = botAct.hunterTargetId;
        if (botAct.witchHealTargetId) simWitchHeal = botAct.witchHealTargetId;
        if (botAct.witchPoisonTargetId) simWitchPoison = botAct.witchPoisonTargetId;
        if (botAct.cupidLovers) simLovers = botAct.cupidLovers;
        if (botAct.doppelgangerTargetId) simDoppel = botAct.doppelgangerTargetId;
      }

      if (simWolfTarget) setTonightWolfVictimId(simWolfTarget);
      if (simSecondTarget) setSecondWolfTargetId(simSecondTarget);
      if (simGuardTarget) setGuardTargetTonightId(simGuardTarget);
      if (simHunterTarget !== undefined) setHunterTargetTonightId(simHunterTarget);
      if (simWitchHeal) setWitchHealTargetTonightId(simWitchHeal);
      if (simWitchPoison) setWitchPoisonTargetId(simWitchPoison);
      if (simLovers) setCupidLovers(simLovers);
      if (simDoppel) setDoppelgangerTargetId(simDoppel);

      setHasClosedEyesTonight(false);
      setNightStepIndex(myNightStepIdx);
    } else if (myNightStepIdx === nightStepIndex) {
      setHasClosedEyesTonight(false);
    } else {
      handleResolveNight();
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
  const scheduleBotDayVotes = useCallback(
    (mayor: string | null, wolfIds: string[]) => {
      const scheduledMatchId = matchInstanceIdRef.current;
      if (botVoteTimeoutRef.current !== null) {
        window.clearTimeout(botVoteTimeoutRef.current);
      }
      botVoteTimeoutRef.current = window.setTimeout(() => {
        botVoteTimeoutRef.current = null;
        if (
          phaseRef.current !== 'day_voting' ||
          matchInstanceIdRef.current !== scheduledMatchId
        ) {
          return;
        }
        const currentPlayers = playersRef.current;
        const existingVotes = votesRef.current;
        const humanVoteTarget = existingVotes.find((v) => v.voterId === me.id)?.targetId ?? null;
        const chatSignals = extractChatVoteSignals(messagesRef.current, currentPlayers);
        const botVotes = computeSmartBotDayVotes(
          currentPlayers,
          wolfIds,
          humanVoteTarget,
          chatSignals,
          aiBrainRef.current,
          { currentVotes: existingVotes, mayorId: mayor, round }
        );
        const botIdSet = new Set(currentPlayers.filter((p) => p.isBot).map((p) => p.id));
        const mergedVotes = [
          ...existingVotes.filter((v) => !botIdSet.has(v.voterId)),
          ...botVotes,
        ];
        setVotes(mergedVotes);

        if (aiBrainRef.current && gallowsDefenseScheduledRoundRef.current !== round) {
          gallowsDefenseScheduledRoundRef.current = round;
          const defenseBeat = generateGallowsDefenseBeat(aiBrainRef.current, {
            players: currentPlayers,
            votes: mergedVotes,
            mayorId: mayor,
            round,
            lang,
          });
          if (defenseBeat) {
            scheduleBotBeats(
              [{ ...defenseBeat, delayMs: 2200 }],
              ['day_voting'],
              scheduledMatchId
            );
          }
        }
      }, 900);
    },
    [round, lang, scheduleBotBeats, me.id]
  );

  const handleStartDayVoting = useCallback(() => {
    if (gameMode === 'online') return;
    sound.playGavel();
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

  // Clear human player's current day vote so they can choose a different suspect
  const handleClearMyVote = useCallback(() => {
    if (phase !== 'day_voting' || !me.isAlive) return;
    sound.playCardFlip();
    setSelectedTargetId(null);
    setHasVoted(false);
    setVotes((prev) => castSingleDayVote(prev, me.id, null));
    if (gameMode === 'online') {
      realtimeClient.sendVote(roomId, me.id, '');
    }
    setEventBanner(
      lang === 'vi'
        ? '⚖️ Đã hủy lựa chọn — hãy chọn 1 người hoặc bấm Lửa Trại để bỏ phiếu trắng!'
        : '⚖️ Vote cleared — select 1 player or click the Campfire to abstain!'
    );
  }, [phase, me.isAlive, me.id, gameMode, roomId, lang]);

  // Agrou-style Campfire Abstention Vote (Click 3D Campfire or DayActionBar button)
  const handleVoteCampfireAbstain = useCallback(() => {
    if (phase !== 'day_voting' || !me.isAlive) return;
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
      // Flush pending 900ms bot votes synchronously if player locked vote early (BUG-27)
      if (botVoteTimeoutRef.current !== null) {
        window.clearTimeout(botVoteTimeoutRef.current);
        botVoteTimeoutRef.current = null;
        const humanVoteTarget = activeVotes.find((v) => v.voterId === me.id)?.targetId ?? null;
        const chatSignals = extractChatVoteSignals(messagesRef.current, beforeVotePlayers);
        const botVotes = computeSmartBotDayVotes(
          beforeVotePlayers,
          knownWolfIds,
          humanVoteTarget,
          chatSignals,
          aiBrainRef.current,
          { currentVotes: activeVotes, mayorId, round }
        );
        const botIdSet = new Set(beforeVotePlayers.filter((p) => p.isBot).map((p) => p.id));
        activeVotes = [
          ...activeVotes.filter((v) => !botIdSet.has(v.voterId)),
          ...botVotes,
        ];
        setVotes(activeVotes);
      }
      const tally = tallyVotesWithMayor(activeVotes, mayorId);
      const playerTargetVotes = activeVotes.filter((v) => v.targetId !== CAMPFIRE_ABSTAIN_ID);

      if (tally.isTie || !tally.targetId) {
        if (aiBrainRef.current) {
          recordRoundPublicOutcome(aiBrainRef.current, {
            round,
            votes: playerTargetVotes,
            lynchedId: null,
            lynchedRoleId: null,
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
            isTie: true,
            humanPlayerId: me.id,
            lang,
          }),
          activeVotes,
          beforeVotePlayers,
          mayorId,
          lang
        );
        setNotebook((prevNb) =>
          appendNotebookTimelineEvent(prevNb, {
            round,
            phaseLabel: lang === 'vi' ? `Hoàng Hôn #${round}` : `Dusk #${round}`,
            text:
              lang === 'vi'
                ? `⚖️ Không ai bị treo cổ (${tally.abstainCount > 0 ? `${tally.abstainCount} phiếu trắng` : 'hòa phiếu'}).`
                : `⚖️ No execution (${tally.abstainCount > 0 ? `${tally.abstainCount} abstain` : 'tied vote'}).`,
            tone: 'info',
          })
        );
        const tieMsg: ChatMessage = {
          id: `tie_${Date.now()}`,
          senderId: 'sys',
          senderName: lang === 'vi' ? '🎙️ Quản Trò AI' : '🎙️ AI Game Master',
          text: tieAnnouncement.chatMessageText,
          timestamp: Date.now(),
          isSystem: true,
        };
        setMessages((prev) => [...prev, tieMsg]);
        setEventBanner(tieAnnouncement.headline);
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
      } = applyDayLynch(beforeVotePlayers, victim.id, { elderSealActive });

      const nextElderSealActive = elderSealActive || elderLynchedPenalty;
      if (elderLynchedPenalty) {
        setElderSealActive(true);
      }

      let effectivePlayers = updatedPlayers;
      const nextFrenzy = Boolean(wolfPupTriggeredNextNight || wolfPupFrenzy);

      if (victim.roleId === 'tanner') {
        setPlayers(effectivePlayers);
        finishGame(
          'tanner',
          `${victim.name} (${ROLES.tanner.name[lang]}) — ${t.winTanner}`,
          effectivePlayers,
          round
        );
        return;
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

      if (aiBrainRef.current) {
        recordRoundPublicOutcome(aiBrainRef.current, {
          round,
          votes: playerTargetVotes,
          lynchedId: victim.id,
          lynchedRoleId: victim.roleId,
          mayorTransferredToId: mayorCheck.transferredToName ? mayorCheck.nextMayorId : null,
        });
      }

      setPlayers(effectivePlayers);
      setWolfPupFrenzy(nextFrenzy);

      const updatedMe = effectivePlayers.find((p) => p.id === me.id);
      if (me.isAlive && updatedMe && !updatedMe.isAlive) {
        sound.playGhostWail();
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
          hunterShots: [],
          humanPlayerId: me.id,
          lang,
        }),
        activeVotes,
        beforeVotePlayers,
        mayorId,
        lang
      );

      setNotebook((prevNb) => {
        let nextNb = appendNotebookTimelineEvent(prevNb, {
          round,
          phaseLabel: lang === 'vi' ? `Hoàng Hôn #${round}` : `Dusk #${round}`,
          text:
            lang === 'vi'
              ? `⚖️ ${victim.name} bị treo cổ (${tally.counts[victim.id] || 0} phiếu).`
              : `⚖️ ${victim.name} was eliminated (${tally.counts[victim.id] || 0} votes).`,
          tone: 'death',
        });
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
        id: `lynch_${Date.now()}`,
        senderId: 'sys',
        senderName: lang === 'vi' ? '🎙️ Quản Trò AI' : '🎙️ AI Game Master',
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

      const winCheck = checkWinCondition(effectivePlayers, victim.id);
      if (winCheck.isOver) {
        finishGame(winCheck.winner || 'villagers', winCheck.reason, effectivePlayers, round);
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
          lang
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
      enrichDuskAnnouncementVotes,
      gmAnnouncement,
      t,
      lang,
    ]
  );

  // Dismiss Active GM Announcement (and trigger pending transition to next Night if Dusk in local mode)
  const handleDismissGMAnnouncement = useCallback(() => {
    setGmAnnouncement(null);
    if (gameMode === 'online') return;
    if (pendingNightTransition) {
      const { nextPlayers, nextRound, nextFrenzy } = pendingNightTransition;
      setPendingNightTransition(null);
      sound.playNightBell();
      beginNewNight(nextPlayers, nextRound, nextFrenzy);
    }
  }, [gameMode, pendingNightTransition, beginNewNight]);

  // Drain deferred Solo AI night step / night resolve once active skill cutscene queue empties
  useEffect(() => {
    if (skillCutsceneQueue.length > 0) return;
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
      sound.playCardFlip();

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
          `⚖️ ${target.name} (+${myVoteWeight} ${t.votesUnit}${myVoteWeight === 2 ? ' 👑' : ''})`
        );
        return;
      }

      if (phase === 'night' && me.isAlive) {
        pendingNightPickUntilRef.current = Date.now() + 1500;
        if (!isPlayerAwakeAtNight) {
          setEventBanner(`🛡️ ${t.antiCheatNightBadge}`);
          return;
        }
        if (gameMode === 'online' && onlineMatchView?.hasConfirmedNightStep) {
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
          sound.playShieldClang();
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
          sound.playShotgunCock();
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
          if (!me.hasUsedPoison) {
            sound.playWitchCauldron();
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
          sound.playCupidHarp();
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
                  : `🪞 Selected ${target.name} as your role copy model.`,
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
      onlineMatchView?.hasConfirmedNightStep,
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
    ]
  );

  // Confirm 2-step Seer inspection after selecting a target (BUG-25, BUG-27, BUG-38)
  // Night-Aim Hunter "Không ghim": explicit empty mark (null) so bots never fill it in and no bullet is armed
  const handleHunterNoMark = useCallback(() => {
    if (phase !== 'night' || me.roleId !== 'hunter' || currentNightStep?.key !== 'hunter') return;
    if (gameMode === 'online' && onlineMatchView?.hasConfirmedNightStep) return;
    sound.playCardFlip();
    setHunterTargetTonightId(null);
    setSelectedTargetId(null);
    if (gameMode === 'online') {
      realtimeClient.sendNightAction(roomId, { actionType: 'hunter_mark', targetId: null });
    }
  }, [phase, me.roleId, currentNightStep, gameMode, roomId, onlineMatchView?.hasConfirmedNightStep]);

  const handleConfirmSeerInspect = useCallback(() => {
    if (
      phase !== 'night' ||
      !me.isAlive ||
      me.roleId !== 'seer' ||
      me.hasUsedPower ||
      currentNightStep?.key !== 'seer' ||
      hasInspectedTonight ||
      isSeerInspectPending ||
      (gameMode === 'online' && onlineMatchView?.hasConfirmedNightStep)
    ) {
      return;
    }
    const targetId = seerTargetTonightId || selectedTargetId;
    if (!targetId || targetId === me.id) return;
    const target = players.find((p) => p.id === targetId && p.isAlive);
    if (!target) return;

    if (gameMode === 'online') {
      setIsSeerInspectPending(true);
      sound.playMysticChime();
      triggerNightRoleCallout('seer');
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
    sound.playMysticChime();
    triggerNightRoleCallout('seer');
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
        guessedRole: isWolf ? 'werewolf' : 'villager',
      });
      return appendNotebookTimelineEvent(withEntry, {
        round,
        phaseLabel: lang === 'vi' ? `Soi Đêm #${round}` : `Seer #${round}`,
        text: `🔮 ${resText}`,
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

  // Fast-Forward / Advance Phase Handler (AI Practice only; Online mode is server-paced with consensus Day Ready)
  const handleAdvancePhaseFast = useCallback(() => {
    if (gameMode === 'online') return;
    if (phase === 'night') {
      if (myNightStepIdx !== -1 && nightStepIndex < myNightStepIdx) {
        handleJumpToMyNightTurn();
      } else {
        handleResolveNight();
      }
    } else if (phase === 'day_discussion') {
      handleStartDayVoting();
    } else if (phase === 'day_voting') {
      handleResolveDayVoting();
    }
  }, [
    phase,
    myNightStepIdx,
    nightStepIndex,
    handleJumpToMyNightTurn,
    handleResolveNight,
    handleStartDayVoting,
    handleResolveDayVoting,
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
    if (
      gameMode === 'online' ||
      shellState !== 'playing' ||
      phase === 'game_over' ||
      phase === 'lobby' ||
      showOnboardingTour ||
      showMyRoleModal ||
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
      Boolean(gmAnnouncement) || Boolean(nightDeathCinematic) || Boolean(activeNightScene),
  });

  // Trigger step-by-step Auto-GM progression when timer reaches 0 (NEVER runs in server-authoritative Online mode!)
  useEffect(() => {
    if (gameMode === 'online') return;
    if (shellState !== 'playing' || timerSeconds > 0 || !canAutoAdvanceOnZero) {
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
        const autoVotes = castSingleDayVote(votes, me.id, CAMPFIRE_ABSTAIN_ID);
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
    timerSeconds,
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
  useEffect(() => {
    if (
      shellState !== 'playing' ||
      gameMode !== 'ai_practice' ||
      phase === 'game_over' ||
      phase === 'lobby' ||
      showOnboardingTour ||
      Boolean(pendingNightTransition)
    ) {
      return;
    }
    try {
      const snap: SavedAIMatchSnapshot = {
        savedAt: Date.now(),
        dawnKilledNames: lastDawnAnnouncement?.victims.map((v) => v.name),
        dawnKilledIds: lastDawnAnnouncement?.victims.map((v) => v.id),
        players,
        phase,
        round,
        nightStepIndex,
        timerSeconds,
        mayorId,
        wolfPupFrenzy,
        elderSealActive,
        votes,
        hasVoted,
        messages: messages.slice(-60),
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
        seerInspectResult,
        knownWolfIds,
        villageSize,
        preferredRole,
        preferredStoryline,
        aiBrain: aiBrainRef.current,
        eventBanner,
      };
      sessionStorage.setItem(ACTIVE_MATCH_SNAPSHOT_KEY, JSON.stringify(snap));
    } catch {
      // ignore quota errors
    }
  }, [
    shellState,
    gameMode,
    showOnboardingTour,
    pendingNightTransition,
    players,
    phase,
    round,
    nightStepIndex,
    timerSeconds,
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
    seerInspectResult,
    knownWolfIds,
    villageSize,
    preferredRole,
    preferredStoryline,
    eventBanner,
  ]);

  const handleResumeSavedMatch = useCallback(() => {
    if (!savedMatchSnapshot) return;
    sound.playCardFlip();
    const restoredWitchHeal =
      savedMatchSnapshot.witchHealTargetTonightId !== undefined
        ? savedMatchSnapshot.witchHealTargetTonightId
        : savedMatchSnapshot.witchSaveUsedTonight
        ? savedMatchSnapshot.tonightWolfVictimId
        : null;
    // shortcut: snapshot omits potion-skip flag, add to SavedAIMatchSnapshot if needed.
    botWitchActedTonightRef.current = Boolean(
      restoredWitchHeal || savedMatchSnapshot.witchPoisonTargetId
    );
    const resumedMe =
      savedMatchSnapshot.players.find((p) => p.id === currentUser.id) ||
      savedMatchSnapshot.players[0];
    const restoredSelectedTarget =
      savedMatchSnapshot.phase !== 'night' || !resumedMe
        ? null
        : resumedMe.roleId === 'werewolf' || resumedMe.roleId === 'wolf_pup'
        ? savedMatchSnapshot.tonightWolfVictimId
        : resumedMe.roleId === 'bodyguard'
        ? savedMatchSnapshot.guardTargetTonightId
        : resumedMe.roleId === 'hunter'
        ? savedMatchSnapshot.hunterTargetTonightId ?? null
        : resumedMe.roleId === 'witch'
        ? savedMatchSnapshot.witchPoisonTargetId ?? restoredWitchHeal
        : resumedMe.roleId === 'doppelganger'
        ? savedMatchSnapshot.doppelgangerTargetId
        : resumedMe.roleId === 'cupid'
        ? savedMatchSnapshot.cupidLovers?.[1] ?? savedMatchSnapshot.cupidLovers?.[0] ?? null
        : null;
    const restoredStoryline = savedMatchSnapshot.preferredStoryline || preferredStoryline;
    aiBrainRef.current =
      savedMatchSnapshot.aiBrain ??
      createAIMatchBrain(savedMatchSnapshot.players, restoredStoryline, currentUser.id);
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
    setMessages(savedMatchSnapshot.messages);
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
    setVillageSize(savedMatchSnapshot.villageSize || savedMatchSnapshot.players.length);
    setPreferredRole(savedMatchSnapshot.preferredRole || 'random');
    if (savedMatchSnapshot.preferredStoryline) {
      setPreferredStoryline(savedMatchSnapshot.preferredStoryline);
    }
    setEventBanner(savedMatchSnapshot.eventBanner || '');
    setSavedMatchSnapshot(null);
    resumingNightRef.current = savedMatchSnapshot.phase === 'night';
    setShellState('playing');
    if (savedMatchSnapshot.phase === 'day_voting') {
      scheduleBotDayVotes(savedMatchSnapshot.mayorId, savedMatchSnapshot.knownWolfIds ?? []);
    } else if (savedMatchSnapshot.phase === 'day_discussion' && aiBrainRef.current) {
      scheduleBotBeats(
        generateScheduledDiscussionBeats(aiBrainRef.current, {
          players: savedMatchSnapshot.players,
          round: savedMatchSnapshot.round,
          lang,
          killedNames: savedMatchSnapshot.dawnKilledNames ?? [],
          killedIds: savedMatchSnapshot.dawnKilledIds ?? [],
          dayDiscussSec: Math.max(5, savedMatchSnapshot.timerSeconds),
          mayorId: savedMatchSnapshot.mayorId,
        }),
        ['day_discussion'],
        matchInstanceIdRef.current
      );
    }
  }, [savedMatchSnapshot, preferredStoryline, currentUser.id, scheduleBotDayVotes, scheduleBotBeats, lang]);

  const handleDismissSavedMatch = useCallback(() => {
    clearSavedAIMatchSnapshot();
    setSavedMatchSnapshot(null);
  }, []);

  // Toggle First-Person View Mode [V]
  const handleToggleFirstPerson = useCallback(() => {
    sound.playCardFlip();
    setCameraPreset((prev) => (prev === 'first_person' ? 'campfire' : 'first_person'));
  }, []);

  // Toggle Behind-the-Back (Third-Person) View Mode [B]
  const handleToggleThirdPerson = useCallback(() => {
    sound.playCardFlip();
    setCameraPreset((prev) => (prev === 'third_person' ? 'campfire' : 'third_person'));
  }, []);

  // Return to own wooden stool around the campfire (Button / Click own stool / [X])
  const handleReturnToSeat = useCallback(() => {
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

  const toggleToolPopoverPanel = useCallback((popover: 'props' | 'voice') => {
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
    setActiveToolPopover('none');
    setIsNotebookOpen(false);
    setShellState('paused');
  }, []);

  const handleDismissNightDeathCinematic = useCallback(() => {
    sound.playCardFlip();
    setNightDeathCinematic(null);
    if (pendingDawnAfterDeath) {
      const nextDawn = pendingDawnAfterDeath;
      setPendingDawnAfterDeath(null);
      setGmAnnouncement(nextDawn);
      sound.playGMAnnouncement(
        'dawn',
        nextDawn.victims.length > 0,
        nextDawn.spokenNarration,
        lang
      );
    }
  }, [pendingDawnAfterDeath, lang]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;

      // In standalone real-life GM mode, ignore 3D game shortcuts (except Escape to close rules modal)
      if (shellState === 'gm_host' || shellState === 'gm_player') {
        if (e.code === 'Escape' && activeDrawer !== 'none') {
          e.preventDefault();
          setActiveDrawer('none');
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
        if (!isInteractiveFocused && !isTitleModalOrMenuOpen) {
          e.preventDefault();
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

      if (nightDeathCinematic && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        handleDismissNightDeathCinematic();
        return;
      }

      if (gmAnnouncement && (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape')) {
        e.preventDefault();
        handleDismissGMAnnouncement();
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        if (freeLook360 || document.pointerLockElement) {
          setFreeLook360(false);
          if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
            document.exitPointerLock();
          }
          if (preFreeLookCameraRef.current) {
            setCameraPreset(preFreeLookCameraRef.current);
            preFreeLookCameraRef.current = null;
          }
          return;
        }
        if (showOnboardingTour) {
          localStorage.setItem('werewolf_3d_tour_done', '1');
          setShowOnboardingTour(false);
        } else if (showAvatarLocker) {
          setShowAvatarLocker(false);
        } else if (isNotebookOpen) {
          setIsNotebookOpen(false);
        } else if (showProfileModal) {
          setShowProfileModal(false);
          setInitialAccountTab(null);
        } else if (showMyRoleModal) {
          setShowMyRoleModal(false);
        } else if (lobbyModalState.isOpen) {
          setLobbyModalState({ ...lobbyModalState, isOpen: false });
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

      if (e.code === 'KeyP') {
        if (
          showOnboardingTour ||
          showAvatarLocker ||
          showProfileModal ||
          lobbyModalState.isOpen ||
          Boolean(gmAnnouncement) ||
          Boolean(nightDeathCinematic)
        ) {
          return;
        }
        e.preventDefault();
        if (shellState === 'playing') {
          setShowMyRoleModal(false);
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
      } else if (e.code === 'KeyV') {
        handleToggleFirstPerson();
      } else if (e.code === 'KeyB') {
        handleToggleThirdPerson();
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
    freeLook360,
    nightDeathCinematic,
    handleDismissNightDeathCinematic,
    gmAnnouncement,
    handleDismissGMAnnouncement,
    villageSize,
    preferredRole,
    handleStartMatch,
    handleToggleFirstPerson,
    handleToggleThirdPerson,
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
  ]);

  // Subscribe to server-authoritative Online 3D match state, chat, props, votes & rematches
  // Stays mounted while Online lobby is open OR during active/paused/gameover Online matches so initial match_state is never dropped!
  useEffect(() => {
    const isOnlineSessionActive =
      gameMode === 'online' &&
      (shellState === 'playing' || shellState === 'paused' || shellState === 'gameover');
    const isOnlineLobbyOpen = lobbyModalState.isOpen && lobbyModalState.mode === 'online';
    if (!isOnlineSessionActive && !isOnlineLobbyOpen) return;

    return realtimeClient.subscribe((evt) => {
      const targetCode = activeOnlineRoomCodeRef.current || roomId;

      if (evt.type === 'room:match_state') {
        lastReceivedMatchStateRef.current = {
          code: evt.code,
          view: evt.view,
          serverNow: evt.serverNow,
        };
        if (targetCode && evt.code === targetCode) {
          applyOnlineMatchView(evt.view, evt.serverNow);
        }
      } else if (evt.type === 'room:match_started' && targetCode && evt.room.code === targetCode) {
        if (isOnlineSessionActive) {
          // Rematch started by Host while players are on Game Over / Playing
          remotePlayerPosesRef.current = {};
          mergeOnlineChatMessages(evt.room.chatMessages, true);
          setShellState('playing');
        }
      } else if (evt.type === 'room:state' && targetCode && evt.room.code === targetCode) {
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
          setMessages((prev) =>
            prev.some((m) => m.id === evt.message.id) ? prev : [...prev, evt.message]
          );
        }
      } else if (evt.type === 'room:emote' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive && evt.event.playerId !== currentUserRef.current.id) {
          handleTriggerEmote(evt.event.emote, evt.event.playerId, evt.event);
        }
      } else if (evt.type === 'room:prop' && targetCode && evt.code === targetCode) {
        if (isOnlineSessionActive && evt.event.fromPlayerId !== currentUserRef.current.id) {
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
          setVotes(synced);
          const myV = synced.find((v) => v.voterId === currentUserRef.current.id);
          setHasVoted(Boolean(myV));
          if (phaseRef.current === 'day_voting') {
            setSelectedTargetId(myV ? myV.targetId : null);
          }
        }
      } else if (evt.type === 'room:host_changed' && targetCode && evt.code === targetCode) {
        setPlayers((prev) =>
          prev.map((p) => ({
            ...p,
            isHost: p.id === evt.newHostId,
          }))
        );
        const isMeNewHost = evt.newHostId === currentUserRef.current.id;
        if (isMeNewHost) {
          sound.playMysticChime();
          const msg =
            lang === 'vi'
              ? `👑 Chủ phòng cũ (${evt.previousHostName}) đã rời đi — Bạn vừa trở thành Chủ Phòng mới!`
              : `👑 Previous host (${evt.previousHostName}) left — You are now the new Room Host!`;
          setRoomStatusNotice({ tone: 'host', text: msg });
          setEventBanner(msg);
        } else if (isOnlineSessionActive) {
          const msg =
            lang === 'vi'
              ? `👑 ${evt.newHostName} vừa trở thành Chủ Phòng mới.`
              : `👑 ${evt.newHostName} is now the new Room Host.`;
          setRoomStatusNotice({ tone: 'host', text: msg });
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
        evt.type === 'room:kicked' &&
        isOnlineSessionActive &&
        evt.targetId === currentUserRef.current.id
      ) {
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
              ? 'Chủ phòng đã mời bạn ra khỏi phòng.'
              : 'You were removed from the room by the host.'),
        });
      } else if (
        evt.type === 'error' &&
        (isOnlineSessionActive || evt.code === 'SERVER_FULL' || evt.code === 'QUOTA_EXCEEDED')
      ) {
        if (evt.code === 'SERVER_FULL' || evt.code === 'QUOTA_EXCEEDED') {
          showServerLimitNotice(evt.message);
        }
        if (isOnlineSessionActive) {
          setEventBanner(`⚠️ ${evt.message}`);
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
  const handleSendMessage = () => {
    if (gameMode === 'online' && phase === 'night' && me.isAlive) {
      setChatNotice(
        lang === 'vi'
          ? '🌙 Ban đêm người sống không thể gửi chat công khai.'
          : '🌙 Living players cannot send public chat at night.'
      );
      setChatInput('');
      return;
    }
    const canSendInCurrentTab = me.isAlive ? chatTab === 'main' : chatTab === 'ghost';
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
    const isGhostMsg = !me.isAlive && chatTab === 'ghost';
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setChatNotice('');
    const nextMsg: ChatMessage = {
      id: msgId,
      senderId: me.id,
      senderName: isGhostMsg ? `👻 ${me.name}` : me.name,
      text,
      timestamp: Date.now(),
      isGhost: isGhostMsg,
    };
    setMessages((prev) => [...prev, nextMsg]);
    if (gameMode === 'online') {
      realtimeClient.sendChat(roomId, nextMsg);
    } else if (!isGhostMsg) {
      triggerSmartBotRepliesToHuman(text);
    }
    setChatInput('');
  };

  const handleTriggerUserSpeech = (transcript: string) => {
    if (gameMode === 'online' && phase === 'night' && me.isAlive) return;
    const isGhostSpeech = !me.isAlive;
    setActiveSpeakers((prev) => {
      const label = isGhostSpeech ? `👻 ${me.name}` : me.name;
      return prev.includes(label) ? prev : [label, ...prev];
    });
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
    } else if (!isGhostSpeech) {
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

  const factionCounts = computeFactionAliveCounts(players);
  const aliveWolvesCount = factionCounts.wolves;
  const aliveVillagersCount = factionCounts.villagers;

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
  const scenePlayers = useMemo(
    () => (shellState === 'title' ? players.map((p) => (p.isAlive ? p : { ...p, isAlive: true })) : players),
    [shellState, players]
  );

  const isNightBlindfolded =
    shellState === 'playing' &&
    phase === 'night' &&
    me.isAlive &&
    !isPlayerAwakeAtNight &&
    !nightDeathCinematic;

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

  const handlePointerLockChange = useCallback((locked: boolean) => {
    setFreeLook360(locked);
    if (locked) {
      if (preFreeLookCameraRef.current && !isDirectLookCameraPreset(preFreeLookCameraRef.current)) {
        setCameraPreset('first_person');
      }
    } else if (preFreeLookCameraRef.current) {
      setCameraPreset(preFreeLookCameraRef.current);
      preFreeLookCameraRef.current = null;
    }
  }, []);

  useEffect(() => {
    const syncLock = () => {
      const locked = Boolean(document.pointerLockElement);
      handlePointerLockChange(locked);
    };
    const onLockError = () => {
      handlePointerLockChange(false);
    };
    document.addEventListener('pointerlockchange', syncLock);
    document.addEventListener('pointerlockerror', onLockError);
    return () => {
      document.removeEventListener('pointerlockchange', syncLock);
      document.removeEventListener('pointerlockerror', onLockError);
    };
  }, [handlePointerLockChange]);

  const handleToggleFreeLook = (allowFromPause = false) => {
    if (freeLook360 || document.pointerLockElement) {
      if (document.pointerLockElement && typeof document.exitPointerLock === 'function') {
        try {
          document.exitPointerLock();
        } catch {
          // ignore
        }
      }
      handlePointerLockChange(false);
      return;
    }
    if ((!allowFromPause && isUiOverlayOpen) || isNightBlindfolded || Boolean(nightDeathCinematic)) return;
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="village-3d-canvas"] canvas');
    if (!canvas || typeof canvas.requestPointerLock !== 'function') {
      return;
    }
    preFreeLookCameraRef.current = cameraPreset;
    try {
      const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          preFreeLookCameraRef.current = null;
          setFreeLook360(false);
        });
      }
    } catch {
      preFreeLookCameraRef.current = null;
      setFreeLook360(false);
    }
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
    if (isPlayerAwakeAtNight) {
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
        })
      : null;

  // =========================================================================
  // STANDALONE REAL-LIFE GM COMPANION SHELL (COMPLETELY ISOLATED FROM 3D/BOT GAME)
  // =========================================================================
  if (shellState === 'gm_host' || shellState === 'gm_player') {
    const isHostShell = shellState === 'gm_host';
    return (
      <div
        data-testid={isHostShell ? 'gm-host-standalone-shell' : 'gm-player-standalone-shell'}
        className="min-h-screen w-screen overflow-y-auto bg-[#070a14] text-slate-100 flex flex-col"
      >
        {/* Minimal Real-Life Companion Header */}
        <header className="sticky top-0 z-30 bg-[#090d18]/95 border-b border-amber-600/35 px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 shrink-0">
              {isHostShell ? <Shield className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-amber-200 truncate">
                {isHostShell ? t.gmHostShellTitle : t.gmPlayerShellTitle}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {isHostShell ? t.gmHostShellSubtitle : t.gmPlayerShellSubtitle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label={t.drawerRulesTitle}
              title={t.drawerRulesTitle}
              onClick={() =>
                setActiveDrawer(activeDrawer === 'encyclopedia' ? 'none' : 'encyclopedia')
              }
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-emerald-300 flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.rulesShort}</span>
            </button>

            <button
              type="button"
              aria-pressed={isMuted}
              onClick={() => {
                const m = sound.toggleMute();
                setIsMuted(m);
              }}
              aria-label={t.toggleSound}
              className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-slate-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>

            <select
              value={lang}
              onChange={(e) => handleChangeLanguage(e.target.value as Language)}
              aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
              className="bg-slate-900 border border-slate-700 text-xs font-bold rounded-lg px-2 py-1.5 text-amber-100 cursor-pointer"
            >
              <option value="vi">🇻🇳 VI</option>
              <option value="en">🇬🇧 EN</option>
            </select>

            <button
              type="button"
              data-testid="gm-exit-to-title-btn"
              onClick={() => {
                try {
                  sessionStorage.removeItem(ACTIVE_GM_HOST_KEY);
                } catch {
                  // ignore
                }
                realtimeClient.unsubscribeGM();
                setActiveDrawer('none');
                setGameMode('ai_practice');
                setLobbyResetKey((k) => k + 1);
                setShellState('title');
                try {
                  if (window.location.search) {
                    window.history.replaceState(null, '', window.location.pathname);
                  }
                } catch {
                  // ignore
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-100 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t.homeBtn}</span>
            </button>
          </div>
        </header>

        {/* Main Standalone Real-Life Companion Content */}
        <main className="flex-1 w-full px-3 sm:px-6 py-4 sm:py-6">
          {isHostShell ? (
            <GMAssistantView
              lang={lang}
              hostId={currentUser.id}
              initialRoomId={virtualCardRoomId || (roomId.startsWith('GM-') ? roomId : undefined)}
              initialPlayerCount={villageSize}
              initialDeckMode={gmDeckMode}
              onOpenVirtualCards={(code) => {
                setVirtualCardRoomId(code);
                setShellState('gm_player');
                try {
                  window.history.replaceState(null, '', `?gm=${encodeURIComponent(code)}`);
                } catch {
                  // ignore
                }
              }}
            />
          ) : (
            <VirtualCardPlayerView
              initialRoomId={virtualCardRoomId}
              currentUser={currentUser}
              lang={lang}
            />
          )}
        </main>

        {/* Optional Role Encyclopedia Quick Reference Modal */}
        {activeDrawer === 'encyclopedia' && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.drawerRulesTitle}
            onClick={() => setActiveDrawer('none')}
            className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-5"
            style={{ backgroundColor: 'rgba(5, 8, 17, 0.88)' }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-4xl max-h-[86vh] bg-[#0b101e] border-2 border-amber-600/50 rounded-2xl p-4 sm:p-5 overflow-y-auto shadow-2xl"
            >
              <div className="sticky top-0 z-20 bg-[#0b101e]/95 -mx-4 sm:-mx-5 px-4 sm:px-5 pt-1 flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                  {t.drawerRulesTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveDrawer('none')}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>{t.closeEsc}<span className="hidden [@media(pointer:fine)]:inline"> [Esc]</span></span>
                </button>
              </div>
              <RoleEncyclopediaView lang={lang} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none bg-[#15100c] text-[#f6ebd8]">
      {/* 1. FULL-VIEWPORT INTERACTIVE AGROU LOW-POLY 3D VILLAGE SCENE */}
      <React.Suspense fallback={<div className="fixed inset-0 bg-[#15100c]" />}>
      <WerewolfVillage3D
        key={graphicsQuality}
        graphicsQuality={graphicsQuality}
        players={scenePlayers}
        userPlayerId={me.id}
        phase={phase}
        lang={lang}
        isTitleScreen={shellState === 'title'}
        allowTitleOrbit={shellState === 'title' && isTitleMenuMinimized}
        isUiOverlayOpen={isUiOverlayOpen}
        isPlayerAwakeAtNight={isPlayerAwakeAtNight}
        freeLook360={freeLook360}
        moveVector={moveVector}
        thrownProps={thrownProps}
        selectedTargetId={selectedTargetId}
        secondaryTargetId={
          phase === 'day_voting'
            ? null
            : phase === 'night' && me.roleId === 'cupid' && round === 1
            ? cupidLovers?.[1] || null
            : secondWolfTargetId
        }
        cupidLovers={
          shellState !== 'title' &&
          (me.roleId === 'cupid' ||
          Boolean(me.loverId) ||
          !me.isAlive ||
          shellState === 'gameover')
            ? cupidLovers
            : null
        }
        votesMap={votesMap}
        votersByTarget={votersByTargetLabels}
        votes={votes}
        activeSpeakers={activeSpeakers}
        revealAllRoles={shellState === 'gameover' || !me.isAlive}
        cameraPreset={cameraPreset}
        activePropTool={activePropTool}
        fpvLookTurnRate={fpvLookTurnRate}
        ghostVerticalRate={ghostVerticalRate}
        jumpTriggerSeq={jumpTriggerSeq}
        returnToSeatSeq={returnToSeatSeq}
        mapBiome={avatarConfig.mapBiome}
        mayorId={shellState === 'title' ? null : mayorId}
        emoteEvents={emoteEvents}
        deathCinematic={nightDeathCinematic}
        activeNightScene={activeNightScene}
        wakingActorIds={wakingActorIds}
        returnToSeatTrigger={returnToSeatTrigger}
        remotePlayerPosesRef={remotePlayerPosesRef}
        onLocalPlayerPose={handleLocalPlayerPose}
        onPointerLockChange={handlePointerLockChange}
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
        isDirectLookCam &&
        !isNightBlindfolded &&
        !nightDeathCinematic && (
          <div
            data-testid="fpv-crosshair-hud"
            className="fixed inset-0 z-15 pointer-events-none flex flex-col items-center justify-center"
          >
            <div
              className={`relative flex items-center justify-center transition-transform duration-150 ${
                fpvPrompt?.canInteract ? 'scale-125' : 'scale-100 opacity-80'
              }`}
            >
              <Crosshair
                className={`w-6 h-6 ${
                  fpvPrompt?.canInteract
                    ? fpvPrompt.tone === 'vote'
                      ? 'text-rose-400 drop-shadow-[0_0_8px_rgba(244,63,94,0.9)]'
                      : fpvPrompt.tone === 'night'
                      ? 'text-purple-400 drop-shadow-[0_0_8px_rgba(192,132,252,0.9)]'
                      : fpvPrompt.tone === 'prop'
                      ? 'text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                      : 'text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                    : 'text-sky-200/75'
                }`}
              />
              <span
                className={`absolute w-1.5 h-1.5 rounded-full ${
                  fpvPrompt?.canInteract ? 'bg-amber-300' : 'bg-white/80'
                }`}
              />
            </div>

            {fpvPrompt && (
              <button
                type="button"
                data-testid="fpv-interact-target-btn"
                disabled={!fpvPrompt.canInteract}
                onClick={() => {
                  if (!fpvPrompt.canInteract) return;
                  if (aimedOwnSeat && isUserRoaming) handleReturnToSeat();
                  else if (aimedPlayer) handleSelect3DPlayer(aimedPlayer.id);
                  else if (aimedCampfire && phase === 'day_voting') handleVoteCampfireAbstain();
                }}
                className={`mt-8 px-3.5 py-1.5 rounded-2xl border shadow-2xl flex flex-col items-center gap-0.5 transition-all max-w-[90vw] ${
                  !fpvPrompt.canInteract
                    ? 'pointer-events-none bg-[#090d18]/90 border-slate-600/80 text-slate-300 cursor-default'
                    : fpvPrompt.tone === 'vote'
                    ? 'pointer-events-auto bg-[#2a0c12]/95 border-rose-400 text-rose-100 hover:bg-rose-600 hover:text-white cursor-pointer'
                    : fpvPrompt.tone === 'night'
                    ? 'pointer-events-auto bg-[#1c102e]/95 border-purple-400 text-purple-100 hover:bg-purple-600 hover:text-white cursor-pointer'
                    : fpvPrompt.tone === 'prop'
                    ? 'pointer-events-auto bg-[#0c261b]/95 border-emerald-400 text-emerald-100 hover:bg-emerald-600 hover:text-white cursor-pointer'
                    : 'pointer-events-auto bg-[#22150a]/95 border-amber-400 text-amber-100 hover:bg-amber-500 hover:text-slate-950 cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <span>{fpvPrompt.icon}</span>
                  <span>{fpvPrompt.actionLabel}</span>
                </div>
                {!IS_TOUCH_DEVICE && (
                  <span className="text-[10px] font-mono opacity-90">{fpvPrompt.detail}</span>
                )}
              </button>
            )}
          </div>
        )}

      {/* ANTI-CHEAT NIGHT BLINDFOLD OVERLAY — PITCH DARK EXCEPT THE GLOWING CAMPFIRE IN THE CENTER */}
      {isNightBlindfolded && (
        <div
          data-testid="night-blindfold-overlay"
          className="fixed inset-0 z-10 pointer-events-none flex flex-col items-center justify-end pb-4 sm:pb-6 px-3 transition-opacity duration-500"
          style={{
            background:
              'radial-gradient(circle at 50% 48%, rgba(0,0,0,0) 0%, rgba(1,2,6,0.22) 34%, rgba(1,1,4,0.82) 78%, rgba(0,0,2,0.95) 100%)',
          }}
        >
          {/* Compact bottom bar so the glowing campfire embers remain starkly visible in the dark center! */}
          <div className="max-w-2xl w-full agrou-wood-panel !bg-[#120c08]/92 !border-[#6e4e31] rounded-2xl p-3 sm:p-3.5 shadow-2xl space-y-2 pointer-events-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#1b1420] border border-[#8e6bb5]/60 flex items-center justify-center text-[#d2b3ff] shrink-0">
                  <EyeOff className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black text-[#fce8c3] truncate">
                    {t.sleepingTitle(myRole.name[lang])}
                  </div>
                  <div
                    data-testid="blindfold-wake-guidance"
                    className="text-[10px] sm:text-[11px] text-[#d6be9c] leading-snug"
                  >
                    {myNightStepIdx !== -1 && myNightStepIdx < nightStepIndex
                      ? tr(lang, { vi: '✅ Lượt của bạn đã xong', en: '✅ Your turn is done' })
                      : myWakeGuidance.headline}{' '}
                    · {t.blindfoldEmbersSub}
                  </div>
                </div>
              </div>

              {currentNightStep && (
                <span className="px-2 py-0.5 rounded-lg bg-indigo-950/85 border border-indigo-500/50 text-[10px] font-extrabold text-amber-300 whitespace-nowrap">
                  {`${t.callingProgress} (${currentNightStep.stepIndex + 1}/${currentNightStep.totalSteps}): ${ROLES[currentNightStep.roleId].name[lang]}`}
                </span>
              )}
            </div>

            {currentNightStep && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#0a0812]/80 border border-indigo-500/30 rounded-xl px-2.5 py-1.5">
                <p className="text-[10px] sm:text-[11px] text-indigo-200 leading-snug max-w-full line-clamp-3">
                  <em>{stripMarkdownAsterisks(currentNightStep.gmNarration[lang])}</em>
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  {nightSchedulePills.map((st, idx) => (
                    <span
                      key={st.key}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                        idx === nightStepIndex
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
                          : st.isHumanTurn
                          ? 'bg-rose-950/90 text-rose-200 border-rose-400'
                          : idx < nightStepIndex
                          ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/50'
                          : 'bg-slate-900 text-slate-400 border-slate-800'
                      }`}
                    >
                      {ROLES[st.roleId].name[lang]}
                      {st.isHumanTurn ? ` ${t.youSuffix}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
              {!myWakeGuidance.wakesTonight && gameMode === 'ai_practice' && preferredRole === 'random' && (
                <button
                  type="button"
                  data-testid="blindfold-switch-active-role-btn"
                  onClick={handleSwitchToActiveNightRole}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                >
                  <span>🔮</span>
                  <span>{t.switchToNightRole}</span>
                </button>
              )}
              {gameMode === 'online' ? (
                <span className="px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700 text-slate-300 font-bold text-[11px]">
                  ⏳ {`${t.waitingNightTurn} (${Math.round(timerSeconds)}s)...`}
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="blindfold-skip-step-btn"
                    onClick={() => {
                      clearSkillCutscenes();
                      handleAdvanceNightStep();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#b84b10] hover:bg-[#d15916] border border-[#fbc266]/70 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                  >
                    <span>{t.skipNightStepBtn}</span>
                  </button>
                  {myNightStepIdx > nightStepIndex ? (
                    <button
                      type="button"
                      data-testid="blindfold-jump-my-turn-btn"
                      onClick={handleJumpToMyNightTurn}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5 fill-white" />
                      <span>{t.jumpToMyTurn(myRole.name[lang])}</span>
                    </button>
                  ) : hasClosedEyesTonight && myNightStepIdx === nightStepIndex ? (
                    <button
                      type="button"
                      data-testid="blindfold-open-eyes-btn"
                      onClick={() => setHasClosedEyesTonight(false)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                    >
                      <span>{tr(lang, { vi: '👁 Mở mắt', en: '👁 Wake up' })}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="blindfold-skip-night-btn"
                      onClick={handleAdvancePhaseFast}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-[11px] flex items-center gap-1 shadow-lg cursor-pointer"
                    >
                      <FastForward className="w-3.5 h-3.5 fill-slate-950" />
                      <span>{t.skipNightLongBtn}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
          showFactionHints={showFactionHints}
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
          onToggleFactionHints={() => setShowFactionHints((v) => !v)}
          onOpenAccountModal={(tab) => {
            setInitialAccountTab(tab);
            setShowProfileModal(true);
          }}
          onlineFriendCount={friendsOverview?.onlineFriendCount ?? 0}
          pendingFriendRequestCount={friendsOverview?.incomingRequests.length ?? 0}
          totalOnlineCount={friendsOverview?.totalOnlineCount ?? 0}
          onOpenFriendsModal={() => {
            void refreshFriendsOverview();
            setShowFriendsModal(true);
          }}
          onOpenLobbyModal={(mode) => {
            setLobbyJoinCode(null);
            setLobbyModalState({ isOpen: true, mode });
          }}
          onStartAIPractice={() =>
            handleStartMatch(
              villageSize,
              preferredRole,
              'ai_practice',
              undefined,
              undefined,
              undefined,
              undefined,
              true
            )
          }
          onStartOnboardingTour={() => {
            handleStartMatch(villageSize, preferredRole, 'ai_practice');
            setShowOnboardingTour(true);
          }}
          onOpenRulesEncyclopedia={() => setActiveDrawer('encyclopedia')}
          resumeBanner={
            savedMatchSnapshot ? (
              <div
                data-testid="resume-match-banner"
                className="flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-2xl agrou-wood-panel border-2 border-[#f4c062]/80 shadow-2xl"
              >
                <span className="text-xs font-bold text-[#ffebc2]">
                  {`💾 ${t.roundStat} ${savedMatchSnapshot.round} · ${savedMatchSnapshot.players.filter((p) => p.isAlive).length}/${savedMatchSnapshot.players.length} ${t.aliveStatus}`}
                </span>
                <button
                  type="button"
                  data-testid="resume-match-btn"
                  onClick={handleResumeSavedMatch}
                  className="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer shadow"
                >
                  {t.resumeMatchBtn}
                </button>
                <button
                  type="button"
                  data-testid="dismiss-saved-match-btn"
                  onClick={handleDismissSavedMatch}
                  className="px-2.5 py-1 rounded-xl bg-[#2a1d14] hover:bg-[#3d2a1c] border border-[#6a4c32] text-[#d6be9c] text-xs font-bold cursor-pointer"
                >
                  {t.dismissBtn}
                </button>
              </div>
            ) : null
          }
        />
      )}

      {/* 3. PLAYING HUD (Streamlined Perimeter + Single-Focus Action Console + Unified Bottom Dock) */}
      {shellState !== 'title' && (
        <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-1.5 pb-[72px] sm:p-3">
          {/* TOP PERIMETER BAR */}
          <GameTopHud
            lang={lang}
            phase={phase}
            round={round}
            timerSeconds={timerSeconds}
            gameMode={gameMode}
            roomId={roomId}
            aliveTotal={players.filter((p) => p.isAlive).length}
            totalPlayers={players.length}
            aliveWolvesCount={aliveWolvesCount}
            aliveVillagersCount={aliveVillagersCount}
            aliveThirdPartyCount={factionCounts.thirdParty}
            hasThirdPartyInMatch={factionCounts.hasThirdPartyInMatch}
            showFactionHints={showFactionHints}
            myRole={myRole}
            myElderLives={me.roleId === 'elder' && me.isAlive ? (me.elderLives ?? 2) : null}
            mayorName={players.find((p) => p.id === mayorId && p.isAlive)?.name || null}
            cameraPreset={cameraPreset}
            freeLook360={freeLook360}
            isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
            isDead={!me.isAlive && !nightDeathCinematic}
            isMuted={isMuted}
            onOpenRoleCard={openRoleCardModal}
            onToggleFirstPerson={handleToggleFirstPerson}
            onToggleMic={handleToggleMicSafe}
            onToggleMute={() => {
              const m = sound.toggleMute();
              setIsMuted(m);
            }}
            onPause={openPauseModal}
          />

          {/* TOP-CENTER SINGLE-FOCUS ACTION CONSOLE (Never stacks 4 bars over villagers!) */}
          <div
            data-tour-id="action-console"
            className={`mb-auto mt-1 max-w-lg w-full flex flex-col items-center gap-1 ${isNotebookOpen ? 'mx-auto lg:ml-2 lg:mr-auto' : 'mx-auto'}`}
          >
            {phase === 'night' && currentNightStep && !nightDeathCinematic && !isNightBlindfolded && (
              <NightActionConsole
                lang={lang}
                me={me}
                myRole={myRole}
                players={players}
                currentNightStep={currentNightStep}
                isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                timerSeconds={timerSeconds}
                selectedTargetId={selectedTargetId}
                secondWolfTargetId={secondWolfTargetId}
                dyingWolfVictimIds={dyingWolfVictimIds}
                witchHealTargetId={witchHealTargetTonightId}
                witchPoisonTargetId={witchPoisonTargetId}
                seerInspectResult={seerInspectResult}
                cupidLovers={cupidLovers}
                isOnlineWaitingConfirm={Boolean(
                  gameMode === 'online' && onlineMatchView?.hasConfirmedNightStep
                )}
                isSeerInspectPending={isSeerInspectPending}
                canAdvanceBotStep={gameMode !== 'online' && !isNightBlindfolded}
                wolfPackPicks={
                  gameMode === 'online'
                    ? onlineMatchView?.wolfPackPicks ?? null
                    : me.isAlive &&
                      (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') &&
                      tonightWolfVictimId
                    ? Object.fromEntries(
                        players
                          .filter(
                            (p) =>
                              p.id !== me.id &&
                              p.isAlive &&
                              (p.roleId === 'werewolf' || p.roleId === 'wolf_pup')
                          )
                          .map((p) => [
                            p.id,
                            {
                              primary: tonightWolfVictimId,
                              secondary: secondWolfTargetId ?? undefined,
                            },
                          ])
                      )
                    : null
                }
                ghostNightState={effectiveGhostNightState}
                wakingActors={wakingActors}
                onSkipStepFast={() => {
                  clearSkillCutscenes();
                  handleAdvanceNightStep();
                }}
                onSelectWitchHealTarget={(victimId) => {
                  if (gameMode === 'online' && onlineMatchView?.hasConfirmedNightStep) return;
                  if (victimId && victimId === witchPoisonTargetId) {
                    showActionWarning(
                      lang === 'vi'
                        ? '🧪 Không thể vừa cứu vừa đầu độc cùng một người!'
                        : '🧪 You cannot heal and poison the same player!'
                    );
                    return;
                  }
                  sound.playWitchCauldron();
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
                onCloseEyes={() => setHasClosedEyesTonight(true)}
              />
            )}

            {/* Compact Non-Blocking Floating Pill During Active 3D Skill Cutscene */}
            {activeNightScene && !nightDeathCinematic && !gmAnnouncement && (!isNightBlindfolded || activeNightScene.actorIds.includes(me.id)) && (
              <div
                data-testid="active-skill-cutscene-pill"
                className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded-full bg-[#1b1126]/95 border border-[#e89c3e] text-[11px] sm:text-xs font-extrabold text-[#fef3c7] shadow-2xl max-w-[92vw]"
              >
                <span className="truncate">{activeNightScene.label || ROLES[activeNightScene.kind.split('_')[0] as RoleId]?.name[lang] || ''}</span>
                <button
                  type="button"
                  data-testid="skip-skill-cutscene-btn"
                  onClick={skipActiveSkillCutscene}
                  className="px-2.5 py-0.5 rounded-full bg-[#b84b10] hover:bg-[#d15916] border border-[#fbc266]/70 text-white text-[10px] sm:text-[11px] font-black cursor-pointer shrink-0"
                >
                  {t.skipCutsceneBtn}
                </button>
              </div>
            )}

            {phase !== 'night' && !nightDeathCinematic && (() => {
              const dayReadyIds = onlineMatchView?.dayReadyUserIds ?? [];
              const dayReadyRequired =
                onlineMatchView?.dayReadyRequiredCount ??
                players.filter((p) => p.isAlive && !p.isBot).length;
              const isMyDayReady = dayReadyIds.includes(me.id);
              const dayVotedHumanCount =
                onlineMatchView?.dayVotedHumanCount ??
                votes.filter((v) => {
                  const voter = players.find((p) => p.id === v.voterId);
                  return Boolean(voter && voter.isAlive && !voter.isBot);
                }).length;

              return (
                <DayActionBar
                  lang={lang}
                  phase={phase}
                  round={round}
                  eventBanner={eventBanner}
                  morningSummary={lastDawnAnnouncement?.dayBarSummary || null}
                  messages={messages}
                  players={players}
                  me={me}
                  votes={votes}
                  mayorId={mayorId}
                  hasVoted={hasVoted}
                  selectedTargetId={selectedTargetId}
                  timerSeconds={timerSeconds}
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
                  dayVotedHumanCount={dayVotedHumanCount}
                  onStartDayVoting={handleStartDayVoting}
                  onResolveDayVoting={() => handleResolveDayVoting()}
                  onVoteCampfireAbstain={handleVoteCampfireAbstain}
                  onSelectPlayer={handleSelect3DPlayer}
                  onClearVote={handleClearMyVote}
                  onReopenGMAnnouncement={
                    lastDawnAnnouncement
                      ? () => setGmAnnouncement(lastDawnAnnouncement)
                      : undefined
                  }
                />
              );
            })()}

            {/* Non-blocking Action Warning Toast (e.g. Bodyguard repeat target / Cupid incomplete) */}
            {actionWarningToast && !nightDeathCinematic && !gmAnnouncement && (
              <div
                data-testid="action-warning-toast"
                role="alert"
                className="pointer-events-none px-3 py-1 rounded-full bg-[#4a1814]/95 border border-[#f87171] text-[10px] sm:text-[11px] font-extrabold text-[#fee2e2] shadow-xl max-w-[92vw] text-center"
              >
                {actionWarningToast}
              </div>
            )}

            {shellState === 'playing' && onlineVoice.audioBlocked && (
              <button
                type="button"
                data-testid="voice-unlock-audio-btn"
                onClick={onlineVoice.unlockAudio}
                className="pointer-events-auto px-3 py-1 rounded-full bg-amber-500 hover:bg-amber-400 border border-amber-200 text-slate-950 text-[11px] font-extrabold shadow-xl cursor-pointer"
              >
                {lang === 'vi' ? '🔊 Chạm để nghe' : '🔊 Tap to hear'}
              </button>
            )}

            {/* Non-blocking Floating Armed Prop Pill (BUG-01) */}
            {activePropTool &&
              me.isAlive &&
              phase !== 'night' &&
              !nightDeathCinematic &&
              !gmAnnouncement && (
                <div
                  data-testid="armed-prop-pill"
                  className="pointer-events-none flex items-center justify-center max-w-[94vw]"
                >
                  <div className="px-2.5 py-1 rounded-full bg-[#381d0c]/95 border border-[#f59e0b] text-[10px] sm:text-[11px] font-extrabold text-[#fef3c7] shadow-xl flex items-center gap-2">
                    <span className="truncate">
                      {t.holdingPropBanner(t.propButtons[activePropTool])}
                    </span>
                    <button
                      type="button"
                      data-testid="cancel-armed-prop-btn"
                      onClick={() => setActivePropTool(null)}
                      className="pointer-events-auto px-2 py-0.5 rounded-full bg-[#7c2d12] hover:bg-[#9a3412] border border-[#fdba74]/70 text-[#ffedd5] text-[10px] font-black cursor-pointer shrink-0"
                    >
                      × {t.dropPropBtn}
                      <span className="hidden sm:inline"> / Esc</span>
                    </button>
                  </div>
                </div>
              )}

            {/* Non-blocking Role Callout Audio/Quote Toast Pill */}
            {roleCalloutToast && !nightDeathCinematic && !gmAnnouncement && !showMyRoleModal && !isNightBlindfolded && (
              <div
                data-testid="role-callout-toast"
                aria-live="polite"
                className="pointer-events-none px-3 py-1.5 rounded-2xl bg-[#1a110a]/92 border border-[#e89c3e]/75 text-[10px] sm:text-[11px] font-bold text-[#fde7c3] shadow-lg max-w-[92vw] sm:max-w-md flex items-start gap-1.5"
              >
                <span className="text-[#f5b82e] font-extrabold shrink-0">
                  {ROLES[roleCalloutToast.roleId].name[lang]}:
                </span>
                <span className="line-clamp-2">{roleCalloutToast.quote}</span>
              </div>
            )}

            {/* Ghost Soul Free-Flight Banner when User is Dead (merged into direct-look banner when in FPV/TPV) */}
            {!me.isAlive && !isDirectLookCam && !nightDeathCinematic && (
              <div
                data-testid="ghost-locked-banner"
                className="pointer-events-none px-2.5 py-0.5 rounded-full bg-cyan-950/95 border border-cyan-400/60 text-[10px] font-bold text-cyan-200 flex items-center gap-1.5 shadow-lg max-w-[94vw]"
              >
                <span className="truncate">{t.ghostFloatingBadge}</span>
              </div>
            )}

            {/* Direct-Look (First-Person or Behind-the-Back) Active Status Pill */}
            {isDirectLookCam && !isNightBlindfolded && !nightDeathCinematic && (
              <div
                data-testid="fpv-active-banner"
                className={`pointer-events-none px-2.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1.5 shadow-lg max-w-[94vw] whitespace-nowrap border ${
                  !me.isAlive
                    ? 'bg-cyan-950/95 border-cyan-400/60 text-cyan-200'
                    : 'bg-emerald-950/95 border-emerald-400/60 text-emerald-200'
                }`}
              >
                {!me.isAlive ? (
                  <Ghost className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                ) : (
                  <View className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
                <span className="truncate">
                  {!me.isAlive
                    ? t.ghostFloatingBadge
                    : cameraPreset === 'third_person'
                    ? t.behindCamShort
                    : t.fpvShort}
                </span>
              </div>
            )}
          </div>

          {/* CLICKABLE RETURN-TO-SEAT BUTTON (Shown whenever the player stands up & walks around) */}
          {shellState === 'playing' &&
            isUserRoaming &&
            me.isAlive &&
            !isNightBlindfolded &&
            !nightDeathCinematic && (
              <div className="mx-auto mb-2 pointer-events-auto flex justify-center">
                <button
                  type="button"
                  data-testid="return-to-seat-btn"
                  onClick={handleReturnToSeat}
                  className="px-4 py-2 rounded-2xl bg-[#382313]/95 hover:bg-[#b84b10] border-2 border-[#f5b82e] text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-2xl transition-all active:scale-95 cursor-pointer"
                >
                  <span>🪑</span>
                  <span>{t.sitBackBtn}</span>
                </button>
              </div>
            )}

          {/* MOBILE & OPEN-WORLD VIRTUAL D-PAD (Hidden on lg desktop; raised cleanly above bottom dock when expanded) */}
          {canUseVirtualDpad && activeToolPopover === 'none' && !showOnboardingTour && (() => {
            const holdProps = (onStart: () => void, onEnd: () => void) => ({
              onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
                e.preventDefault();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore synthetic events
                }
                onStart();
              },
              onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // ignore
                }
                onEnd();
              },
              onPointerCancel: onEnd,
              onLostPointerCapture: onEnd,
              onPointerLeave: onEnd,
            });
            const showTurnBtns = isDirectLookCam || !me.isAlive;
            return (
              <div
                data-testid="virtual-dpad"
                className={`lg:hidden fixed ${
                  isDockCollapsed
                    ? 'bottom-[136px] right-2 sm:right-auto sm:bottom-20 sm:left-3'
                    : `${me.isAlive ? 'bottom-[216px]' : 'bottom-[172px]'} right-2 sm:right-auto sm:bottom-32 sm:left-3`
                } z-30 pointer-events-auto touch-none select-none flex flex-col items-center gap-1 agrou-wood-panel p-1.5 rounded-xl shadow-lg ${
                  !me.isAlive || (!isDirectLookCam && !isUserRoaming)
                    ? 'opacity-75 hover:opacity-100 focus-within:opacity-100 active:opacity-100'
                    : ''
                }`}
              >
                <span className="text-[10px] font-mono uppercase text-[#f2be6b] font-bold leading-tight">
                  {!me.isAlive
                    ? t.dpadFlyGhost
                    : cameraPreset === 'third_person'
                    ? t.behindCamShort
                    : t.dpadWalkFpv}
                </span>
                <div className="flex items-center gap-1">
                  {showTurnBtns && (
                    <button
                      type="button"
                      data-testid="fpv-turn-left-btn"
                      {...holdProps(
                        () => setFpvLookTurnRate(-1),
                        () => setFpvLookTurnRate(0)
                      )}
                      className="w-10 h-10 touch-none select-none rounded-lg bg-[#1d3a27] border border-emerald-500/40 text-emerald-300 active:bg-emerald-500 active:text-slate-950 flex items-center justify-center cursor-pointer"
                      aria-label={tr(lang, { vi: 'Xoay trái', en: 'Turn left' })}
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="dpad-up-btn"
                    {...holdProps(
                      () => setMoveVector({ x: 0, z: -1 }),
                      () => setMoveVector({ x: 0, z: 0 })
                    )}
                    className="w-10 h-10 touch-none select-none rounded-lg bg-[#352316] border border-[#6a4a2f] text-[#f5e6cc] active:bg-[#b84b10] active:text-white flex items-center justify-center cursor-pointer"
                    aria-label={tr(lang, { vi: 'Đi tới', en: 'Move forward' })}
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  {showTurnBtns && (
                    <button
                      type="button"
                      data-testid="fpv-turn-right-btn"
                      {...holdProps(
                        () => setFpvLookTurnRate(1),
                        () => setFpvLookTurnRate(0)
                      )}
                      className="w-10 h-10 touch-none select-none rounded-lg bg-[#1d3a27] border border-emerald-500/40 text-emerald-300 active:bg-emerald-500 active:text-slate-950 flex items-center justify-center cursor-pointer"
                      aria-label={tr(lang, { vi: 'Xoay phải', en: 'Turn right' })}
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="dpad-left-btn"
                    {...holdProps(
                      () => setMoveVector({ x: -1, z: 0 }),
                      () => setMoveVector({ x: 0, z: 0 })
                    )}
                    className="w-10 h-10 touch-none select-none rounded-lg bg-[#352316] border border-[#6a4a2f] text-[#f5e6cc] active:bg-[#b84b10] active:text-white flex items-center justify-center cursor-pointer"
                    aria-label={tr(lang, { vi: 'Đi sang trái', en: 'Move left' })}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="dpad-down-btn"
                    {...holdProps(
                      () => setMoveVector({ x: 0, z: 1 }),
                      () => setMoveVector({ x: 0, z: 0 })
                    )}
                    className="w-10 h-10 touch-none select-none rounded-lg bg-[#352316] border border-[#6a4a2f] text-[#f5e6cc] active:bg-[#b84b10] active:text-white flex items-center justify-center cursor-pointer"
                    aria-label={tr(lang, { vi: 'Đi lùi', en: 'Move back' })}
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    data-testid="dpad-right-btn"
                    {...holdProps(
                      () => setMoveVector({ x: 1, z: 0 }),
                      () => setMoveVector({ x: 0, z: 0 })
                    )}
                    className="w-10 h-10 touch-none select-none rounded-lg bg-[#352316] border border-[#6a4a2f] text-[#f5e6cc] active:bg-[#b84b10] active:text-white flex items-center justify-center cursor-pointer"
                    aria-label={tr(lang, { vi: 'Đi sang phải', en: 'Move right' })}
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Living FPV/TPV: Jump + Return to Seat */}
                {me.isAlive && isDirectLookCam && (
                  <div className="mt-0.5 flex items-center gap-1 w-full">
                    <button
                      type="button"
                      data-testid="dpad-jump-btn"
                      onClick={() => setJumpTriggerSeq((n) => n + 1)}
                      aria-label={lang === 'vi' ? 'Nhảy' : 'Jump'}
                      className="flex-1 min-h-[36px] touch-none select-none px-2 py-1 rounded-md bg-[#1d3a27] active:bg-emerald-500 active:text-slate-950 border border-emerald-400/60 text-[10px] font-extrabold text-emerald-200 whitespace-nowrap cursor-pointer"
                    >
                      ⬆ {lang === 'vi' ? 'Nhảy' : 'Jump'}
                    </button>
                    <button
                      type="button"
                      data-testid="dpad-return-seat-btn"
                      onClick={handleReturnToSeat}
                      aria-label={t.sitBackBtn}
                      className="flex-1 min-h-[36px] touch-none select-none px-2 py-1 rounded-md bg-[#4a2d17] active:bg-[#b84b10] border border-[#f5b82e]/70 text-[10px] font-extrabold text-white whitespace-nowrap cursor-pointer"
                    >
                      🪑 {t.sitShort}
                    </button>
                  </div>
                )}

                {me.isAlive && !isDirectLookCam && isUserRoaming && (
                  <button
                    type="button"
                    data-testid="dpad-return-seat-btn"
                    onClick={handleReturnToSeat}
                    className="mt-0.5 w-full min-h-[36px] touch-none select-none px-2 py-1 rounded-md bg-[#4a2d17] hover:bg-[#b84b10] border border-[#f5b82e]/70 text-[10px] font-extrabold text-white cursor-pointer"
                  >
                    🪑 {t.sitShort}
                  </button>
                )}

                {/* Ghost Flight Controls: Fly Up, Fly Down, Return to Grave */}
                {!me.isAlive && (
                  <div className="mt-0.5 flex flex-col gap-1 w-full">
                    <div className="flex items-center gap-1 w-full">
                      <button
                        type="button"
                        data-testid="dpad-fly-up-btn"
                        {...holdProps(
                          () => setGhostVerticalRate(1),
                          () => setGhostVerticalRate(0)
                        )}
                        aria-label={lang === 'vi' ? 'Bay Lên' : 'Fly Up'}
                        className="flex-1 min-h-[36px] touch-none select-none px-1.5 py-1 rounded-md bg-cyan-950/90 active:bg-cyan-500 active:text-slate-950 border border-cyan-400/60 text-[10px] font-extrabold text-cyan-200 cursor-pointer"
                      >
                        ↑ {lang === 'vi' ? 'Lên' : 'Up'}
                      </button>
                      <button
                        type="button"
                        data-testid="dpad-fly-down-btn"
                        {...holdProps(
                          () => setGhostVerticalRate(-1),
                          () => setGhostVerticalRate(0)
                        )}
                        aria-label={lang === 'vi' ? 'Bay Xuống' : 'Fly Down'}
                        className="flex-1 min-h-[36px] touch-none select-none px-1.5 py-1 rounded-md bg-cyan-950/90 active:bg-cyan-500 active:text-slate-950 border border-cyan-400/60 text-[10px] font-extrabold text-cyan-200 cursor-pointer"
                      >
                        ↓ {lang === 'vi' ? 'Xuống' : 'Down'}
                      </button>
                    </div>
                    <button
                      type="button"
                      data-testid="dpad-return-grave-btn"
                      onClick={handleReturnToSeat}
                      aria-label={lang === 'vi' ? 'Về Mộ' : 'Return to Grave'}
                      className="w-full min-h-[36px] touch-none select-none px-2 py-1 rounded-md bg-[#2a1d36] active:bg-purple-600 border border-purple-400/60 text-[10px] font-extrabold text-purple-100 cursor-pointer"
                    >
                      🪦 {lang === 'vi' ? 'Về Mộ' : 'Grave'}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* UNIFIED COLLAPSIBLE BOTTOM CONTROL DOCK (Hidden while Night Blindfolded or Night Death Cinematic active) */}
          {!isNightBlindfolded && !nightDeathCinematic && (
          <div className="mx-auto w-full max-w-[1220px] pointer-events-auto flex flex-col items-center">
            <button
              type="button"
              data-testid="toggle-dock-collapse-btn"
              onClick={() => setIsDockCollapsed(!isDockCollapsed)}
              aria-label={isDockCollapsed ? t.expandDock : t.collapseDock}
              title={isDockCollapsed ? t.expandDock : t.collapseDock}
              className="min-h-[32px] px-6 py-0.5 rounded-t-xl bg-[#261a12]/95 border-t border-x border-[#6a4a2f] text-[9px] sm:text-[10px] font-bold text-[#f2be6b] flex items-center gap-1 cursor-pointer"
            >
              {isDockCollapsed && !showOnboardingTour ? (
                <>
                  <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4" />
                </>
              )}
            </button>

            {(!isDockCollapsed || showOnboardingTour) && (
              <div className="w-full space-y-1.5">
                {/* Agrou 3D Campfire Emote Wheel & Fun Props Popover */}
                {activeToolPopover === 'props' && (
                  <div className="w-full mb-1.5">
                    <AgrouEmoteWheel
                      lang={lang}
                      isDayPhase={phase !== 'night'}
                      isAlive={me.isAlive}
                      activePropTool={activePropTool}
                      onTriggerEmote={(emote) => handleTriggerEmote(emote, me.id)}
                      onSelectPropTool={setActivePropTool}
                      onClose={() => setActiveToolPopover('none')}
                    />
                  </div>
                )}

                {/* Collapsible Voice Popover */}
                {activeToolPopover === 'voice' && (
                  <div className="w-full mb-1.5">
                    <VoiceChatBar
                      players={players}
                      userPlayerId={me.id}
                      phase={phase}
                      isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                      isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
                      onlineRoomCode={gameMode === 'online' ? roomId : null}
                      voicePeers={onlineVoice.voicePeers}
                      micLevel={onlineVoice.micLevel}
                      audioBlocked={onlineVoice.audioBlocked}
                      onUnlockAudio={onlineVoice.unlockAudio}
                      mutedPeerIds={onlineVoice.mutedPeerIds}
                      onTogglePeerMute={onlineVoice.togglePeerMute}
                      onToggleMic={handleToggleMicSafe}
                      activeSpeakers={activeSpeakers}
                      onTriggerUserSpeech={handleTriggerUserSpeech}
                      lang={lang}
                      compact={true}
                      onClose={() => setActiveToolPopover('none')}
                    />
                  </div>
                )}

                <div
                  data-tour-id="bottom-dock"
                  className="w-full agrou-wood-panel rounded-xl sm:rounded-2xl p-1.5 sm:p-2.5 space-y-1 sm:space-y-1.5"
                >
                {(me.loverId ||
                  (me.roleId === 'cupid' && cupidLovers?.[0] && cupidLovers?.[1])) && (
                  <div className="flex flex-wrap items-center gap-1 text-xs min-w-0 pb-0.5">
                    {/* Cupid Lover Partner Badge (for Lovers OR Cupid's linked pair) */}
                    {me.loverId ? (
                      <span className="px-1.5 py-0.5 rounded-lg bg-pink-950 border border-pink-500/60 text-pink-200 font-bold text-[10px] whitespace-nowrap max-w-[42vw] sm:max-w-none truncate">
                        💘 {players.find((p) => p.id === me.loverId)?.name || t.loverLabel}
                      </span>
                    ) : me.roleId === 'cupid' && cupidLovers?.[0] && cupidLovers?.[1] ? (
                      <span
                        data-testid="cupid-linked-pair-badge"
                        className="px-1.5 py-0.5 rounded-lg bg-pink-950 border border-pink-500/60 text-pink-200 font-bold text-[10px] whitespace-nowrap"
                      >
                        💘 {players.find((p) => p.id === cupidLovers[0])?.name || '?'} &amp;{' '}
                        {players.find((p) => p.id === cupidLovers[1])?.name || '?'}
                      </span>
                    ) : null}
                  </div>
                )}
                {(() => {
                  const isDenseDock = players.length >= 10;
                  const denseCols = Math.min(10, Math.max(5, Math.ceil(players.length / 2)));
                  const DENSE_GRID_CLS: Record<number, string> = {
                    5: 'sm:grid sm:grid-cols-5',
                    6: 'sm:grid sm:grid-cols-6',
                    7: 'sm:grid sm:grid-cols-7',
                    8: 'sm:grid sm:grid-cols-8',
                    9: 'sm:grid sm:grid-cols-9',
                    10: 'sm:grid sm:grid-cols-10',
                  };
                  const selectedSeatIdx = selectedTargetId
                    ? players.findIndex((pl) => pl.id === selectedTargetId)
                    : -1;
                  const selectedSeatPlayer = selectedSeatIdx >= 0 ? players[selectedSeatIdx] : null;
                  return (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 sm:gap-1.5">
                {/* Player Seat Strip (1 row <=9p, balanced 2-row grid >=10p on sm+, horizontal with short names on phones) */}
                <div
                  className={`order-2 sm:order-1 basis-full sm:basis-0 flex-1 min-w-0 flex items-stretch gap-1 overflow-x-auto ${
                    isDenseDock ? `${DENSE_GRID_CLS[denseCols]} sm:overflow-visible` : ''
                  } sm:gap-1.5`}
                >
                  {players.map((p, idx) => {
                    const isDayVoting = phase === 'day_voting';
                    const cupidSelectedIds =
                      me.roleId === 'cupid' ? (cupidLovers || []).filter(Boolean) : [];
                    const isCupidSelectingNight1 =
                      phase === 'night' && me.roleId === 'cupid' && round === 1;
                    const isSelected = isDayVoting
                      ? selectedTargetId === p.id
                      : isCupidSelectingNight1
                      ? cupidSelectedIds.includes(p.id)
                      : selectedTargetId === p.id || secondWolfTargetId === p.id;
                    const vCount = votesMap[p.id] || 0;
                    const voterLabels = votersByTargetLabels[p.id] || [];
                    const isMyLover = me.loverId === p.id;
                    const isCupidPairedSeat =
                      me.roleId === 'cupid' &&
                      Boolean(
                        cupidLovers &&
                          cupidLovers[0] &&
                          cupidLovers[1] &&
                          (cupidLovers[0] === p.id || cupidLovers[1] === p.id)
                      );
                    const isLoverIndicator = isMyLover || isCupidPairedSeat;
                    const isMyDoppelModel =
                      me.roleId === 'doppelganger' &&
                      (doppelgangerTargetId === p.id || me.targetPlayerId === p.id);
                    const isMayorSeat = mayorId === p.id && p.isAlive;
                    const isMyWolfPackmate =
                      p.id !== me.id &&
                      (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') &&
                      (p.roleId === 'werewolf' || p.roleId === 'wolf_pup');
                    const isBodyguardRepeatTarget =
                      phase === 'night' &&
                      me.isAlive &&
                      me.roleId === 'bodyguard' &&
                      currentNightStep?.key === 'bodyguard' &&
                      Boolean(p.protectedLastNight);
                    const suspectTag = suspectTags[p.id];
                    const nbTrust = notebook.playerNotes[p.id]?.trust;
                    const effectiveTrust: 'trusted' | 'suspicious' | 'wolf_lock' | undefined =
                      nbTrust && nbTrust !== 'unknown'
                        ? nbTrust
                        : suspectTag === 'trusted'
                        ? 'trusted'
                        : suspectTag === 'wolf_suspect'
                        ? 'wolf_lock'
                        : undefined;
                    const isPropInvalidTarget =
                      Boolean(activePropTool) &&
                      (phase === 'day_discussion' || phase === 'day_voting') &&
                      (!me.isAlive || !p.isAlive || p.id === me.id);
                    const isVoteLockedOut =
                      (isDayVoting && (!me.isAlive || !p.isAlive || p.id === me.id)) ||
                      (phase === 'night' && (!me.isAlive || !p.isAlive)) || // Ghosts only spectate; dead seats are never night targets
                      (phase === 'night' && p.id === me.id && currentNightStep?.key === 'seer') ||
                      isPropInvalidTarget;

                    const seatTooltip = [
                      p.name,
                      isBodyguardRepeatTarget
                        ? lang === 'vi'
                          ? '🛡️ Đã bảo vệ đêm qua (không thể chọn liên tiếp)'
                          : '🛡️ Protected last night (no consecutive repeat)'
                        : '',
                      isLoverIndicator ? `💘 ${t.loverLabel}` : '',
                      p.id === me.id || !me.isAlive ? ROLES[p.roleId].name[lang] : '',
                      isMyDoppelModel ? t.doppelModelLabel : '',
                      isMyWolfPackmate ? t.wolfAllyLabel : '',
                      vCount > 0 ? `${vCount} ${t.votesUnit}: ${voterLabels.join(', ')}` : '',
                    ]
                      .filter(Boolean)
                      .join(' — ');
                    const shortPhoneName =
                      p.id === me.id
                        ? tr(lang, { vi: 'Bạn', en: 'You' })
                        : p.name.trim().split(/\s+/).slice(-2).join(' ');

                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`dock-player-${p.id}`}
                        aria-pressed={isSelected}
                        aria-disabled={isVoteLockedOut || isBodyguardRepeatTarget}
                        disabled={isVoteLockedOut}
                        title={seatTooltip}
                        onClick={() => handleSelect3DPlayer(p.id)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          handleTogglePlayerSuspectTag(p.id);
                        }}
                        className={`${
                          isDenseDock ? 'max-sm:shrink-0 sm:w-full' : 'flex-1'
                        } ${
                          players.length <= 8 ? 'max-sm:min-w-[41px]' : 'max-sm:min-w-[48px]'
                        } relative min-h-[40px] px-1 py-1 sm:px-1.5 rounded-lg sm:rounded-xl border text-left transition-all flex max-sm:flex-col items-center justify-center sm:justify-start gap-0.5 sm:gap-1.5 ${
                          isVoteLockedOut || isBodyguardRepeatTarget
                            ? 'opacity-45 cursor-not-allowed'
                            : 'cursor-pointer'
                        } ${
                          !p.isAlive
                            ? 'bg-[#1a1512]/70 border-cyan-900/50 text-cyan-300/75'
                            : isBodyguardRepeatTarget
                            ? 'bg-[#1e1a18] border-slate-600/70 text-slate-400'
                            : isSelected
                            ? isCupidSelectingNight1
                              ? 'bg-[#7d1f4b] border-[#f472b6] ring-2 ring-pink-400/80 text-pink-50 shadow-lg'
                              : isDayVoting
                              ? 'bg-[#8f261e] border-[#f4c062] ring-2 ring-[#f4c062]/80 text-white shadow-lg'
                              : 'bg-[#73231d] border-[#e6786b] text-rose-100 shadow-md'
                            : isDayVoting
                            ? 'bg-[#2a1d14] border-[#5f432b] text-[#f4e7cf] hover:border-[#f2be6b]'
                            : effectiveTrust === 'wolf_lock'
                            ? 'bg-[#5a1e1a] border-[#d9534f] text-rose-100'
                            : effectiveTrust === 'suspicious'
                            ? 'bg-[#4d3012] border-[#d9912b] text-amber-100'
                            : effectiveTrust === 'trusted'
                            ? 'bg-[#19402b] border-[#42a870] text-emerald-100'
                            : p.id === me.id
                            ? 'bg-[#3b2919] border-[#e8a346] text-[#fff1d4]'
                            : isMyDoppelModel
                            ? 'bg-fuchsia-950/80 border-fuchsia-400/70 text-fuchsia-100'
                            : isLoverIndicator
                            ? 'bg-pink-950/80 border-pink-500/60 text-pink-100'
                            : isMyWolfPackmate
                            ? 'bg-[#4f1c19] border-[#c4453d] text-rose-100'
                            : 'bg-[#241911] border-[#4f3825] text-[#f0e3cb] hover:border-[#a87544]'
                        }`}
                      >
                        <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0 sm:flex-1 w-full max-sm:justify-center">
                          <span className="text-xs sm:text-sm shrink-0 leading-none">{p.isAlive ? p.avatar : '👻'}</span>
                          <div className="min-w-0 sm:flex-1">
                            <div className="text-[9px] sm:text-[11px] font-bold flex items-center gap-0.5 sm:gap-1 min-w-0">
                              <span className="text-[#f2be6b] font-mono shrink-0 whitespace-nowrap">#{idx + 1}</span>
                              <span className="hidden sm:block truncate leading-tight text-[10px] min-w-0 flex-1">{p.name}</span>
                              {isMayorSeat && (
                                <span
                                  className="inline-flex items-center text-[#f7cb66] shrink-0"
                                  title={t.mayorBadge}
                                >
                                  <Crown className="w-2.5 h-2.5" />
                                </span>
                              )}
                              {isDayVoting && isSelected && (
                                <span className="hidden sm:inline px-1 rounded bg-[#f4c062] text-[#221409] text-[8px] font-black uppercase shrink-0">
                                  ✓<span className="hidden xl:inline"> {t.voteAction}</span>
                                </span>
                              )}
                              {isBodyguardRepeatTarget && (
                                <span
                                  data-testid={`guard-repeat-badge-${p.id}`}
                                  className="px-1 rounded bg-slate-700 text-slate-200 text-[8px] font-extrabold shrink-0 whitespace-nowrap"
                                >
                                  🛡️ {t.nightLabel}
                                </span>
                              )}
                              {isMyDoppelModel && <span className="shrink-0" title={t.doppelModelLabel}>🪞</span>}
                              {(isLoverIndicator || (isCupidSelectingNight1 && isSelected)) && (
                                <span className="shrink-0 max-sm:absolute max-sm:top-0.5 max-sm:left-0.5 max-sm:z-10 max-sm:text-[9px] leading-none" title={t.loverLabel}>💘</span>
                              )}
                              {isMyWolfPackmate && <span className="shrink-0" title={t.wolfAllyLabel}>🐺</span>}
                              {effectiveTrust === 'wolf_lock' && (
                                <span
                                  className="hidden sm:inline px-1 rounded bg-rose-700 text-white text-[8px] font-extrabold shrink-0"
                                  title={t.suspectLabel}
                                >
                                  🐺!
                                </span>
                              )}
                              {effectiveTrust === 'suspicious' && (
                                <span
                                  className="hidden sm:inline px-1 rounded bg-amber-600 text-white text-[8px] font-extrabold shrink-0"
                                  title={t.suspectLabel}
                                >
                                  🤔?
                                </span>
                              )}
                              {effectiveTrust === 'trusted' && (
                                <span
                                  className="hidden sm:inline px-1 rounded bg-emerald-700 text-white text-[8px] font-extrabold shrink-0"
                                  title={t.trustedLabel}
                                >
                                  🛡️✓
                                </span>
                              )}
                              {vCount > 0 && (
                                <span className="max-sm:absolute max-sm:top-0.5 max-sm:right-0.5 max-sm:z-10 max-sm:ring-1 max-sm:ring-[#1a1208] px-1 rounded bg-[#b92e25] text-white text-[8px] font-mono leading-tight shrink-0">
                                  {vCount}
                                </span>
                              )}
                            </div>
                            {!me.isAlive && (
                              <div className="hidden 2xl:block text-[8px] font-mono text-[#d4bea1] leading-tight line-clamp-1">
                                {ROLES[p.roleId].name[lang]}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="sm:hidden text-[9px] font-bold leading-tight truncate max-w-full text-center">
                          {shortPhoneName}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="sm:hidden order-1 min-w-0 flex-1 flex items-center gap-1 px-1 text-[11px] font-bold truncate">
                  {selectedSeatPlayer ? (
                    <span className="truncate text-[#fde7c3]">
                      🎯 #{selectedSeatIdx + 1} {selectedSeatPlayer.name}
                    </span>
                  ) : phase === 'day_voting' && selectedTargetId === CAMPFIRE_ABSTAIN_ID ? (
                    <span className="truncate text-[#fde7c3]">🔥 {t.abstainShort}</span>
                  ) : (
                    <span className="truncate text-[#f5c879]">{myRole.name[lang]}</span>
                  )}
                </div>
                  {/* Tool Drawer & Popover Toggles */}
                  <div className="order-1 sm:order-2 ml-auto flex items-center gap-1 shrink-0">
                    {/* Agrou Parchment Deduction Notebook Toggle [N] */}
                    <button
                      type="button"
                      data-testid="toggle-notebook-btn"
                      aria-label={t.notebookBtn} title={t.notebookBtn}
                      onClick={() => {
                        sound.playCardFlip();
                        toggleNotebookPanel();
                      }}
                      className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                        isNotebookOpen
                          ? 'bg-[#e8c682] border-[#f6e2b4] text-[#2c1a0d]'
                          : 'bg-[#362417] border-[#785334] text-[#f2d08f] hover:bg-[#493120]'
                      }`}
                    >
                      <BookMarked className="w-4 h-4" />
                    </button>

                    {phase !== 'night' && me.isAlive && (
                      <button
                        type="button"
                        data-testid="toggle-props-popover-btn"
                        aria-label={t.emotesAndProps} title={t.emotesAndProps}
                        onClick={() => toggleToolPopoverPanel('props')}
                        className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                          activeToolPopover === 'props' || activePropTool
                            ? 'bg-[#b84b10] hover:bg-[#9e3f0c] border-[#ffc389] text-white'
                            : 'bg-[#362417] border-[#69482e] text-[#f3ca82] hover:bg-[#493120]'
                        }`}
                      >
                        <span>🎭</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid="toggle-voice-popover-btn"
                      aria-label={
                        !me.isAlive
                          ? lang === 'vi'
                            ? 'Kênh Voice Hồn Ma'
                            : 'Ghost Voice Channel'
                          : t.voiceBtn
                      }
                      onClick={() => toggleToolPopoverPanel('voice')}
                      className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                        !me.isAlive
                          ? activeToolPopover === 'voice' || isMicOn
                            ? 'bg-cyan-700 border-cyan-300 text-white'
                            : 'bg-[#102636] border-cyan-500/55 text-cyan-200 hover:bg-[#17364c]'
                          : activeToolPopover === 'voice' ||
                            (isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId))
                          ? 'bg-emerald-700 border-emerald-400 text-white'
                          : 'bg-[#302016] border-[#61422a] text-emerald-300 hover:bg-[#422c1e]'
                      }`}
                    >
                      <Mic className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      aria-label={t.drawerChatTitle} title={t.drawerChatTitle}
                      onClick={() => toggleDrawerPanel('chat')}
                      className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                        activeDrawer === 'chat'
                          ? 'bg-[#b33228] border-[#f4a296] text-white'
                          : 'bg-[#302016] border-[#61422a] text-[#efe0c4] hover:bg-[#422c1e]'
                      }`}
                    >
                      <MessageSquare className="w-4 h-4 text-[#f2955e]" />
                      {messages.length > 0 && (
                        <span className="px-1 rounded-full bg-[#1b120b]/70 text-[9px] font-mono">
                          {messages.length > 99 ? '99+' : messages.length}
                        </span>
                      )}
                    </button>

                    {gameMode === 'gm' && (
                      <>
                        <button
                          type="button"
                          aria-label={t.drawerGMTitle} title={t.drawerGMTitle}
                          onClick={() => toggleDrawerPanel('gm')}
                          className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            activeDrawer === 'gm'
                              ? 'bg-[#d9842c] border-[#f7cf86] text-[#211308]'
                              : 'bg-[#302016] border-[#61422a] text-[#f2be6b] hover:bg-[#422c1e]'
                          }`}
                        >
                          <Shield className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          aria-label={t.drawerCardsTitle} title={t.drawerCardsTitle}
                          onClick={() => toggleDrawerPanel('cards')}
                          className={`min-h-[40px] min-w-[40px] px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            activeDrawer === 'cards'
                              ? 'bg-purple-700 border-purple-400 text-white'
                              : 'bg-[#302016] border-[#61422a] text-purple-300 hover:bg-[#422c1e]'
                          }`}
                        >
                          <Smartphone className="w-4 h-4" />
                        </button>
                      </>
                    )}

                  </div>
                </div>
                  );
                })()}
              </div>
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* 4. MODAL DRAWERS FOR CHAT, GM ASSISTANT, VIRTUAL CARDS, LEADERBOARD, HISTORY, ENCYCLOPEDIA */}
      {activeDrawer !== 'none' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            activeDrawer === 'chat'
              ? t.drawerChatTitle
              : activeDrawer === 'gm'
              ? t.drawerGMTitle
              : activeDrawer === 'cards'
              ? t.drawerCardsTitle
              : activeDrawer === 'leaderboard'
              ? t.drawerLeaderboardTitle
              : activeDrawer === 'history'
              ? t.drawerHistoryTitle
              : t.drawerRulesTitle
          }
          onClick={() => {
            if (gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')) {
              setActiveDrawer('none');
              setLobbyResetKey((k) => k + 1);
              setShellState('title');
            } else {
              setActiveDrawer('none');
            }
          }}
          className="fixed inset-0 z-40 flex items-center justify-center p-2.5 sm:p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.84)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-5xl max-h-[88vh] agrou-wood-panel rounded-2xl p-3.5 sm:p-5 overflow-y-auto shadow-2xl"
          >
            <div className="sticky top-0 z-20 bg-[#231810]/95 -mx-3.5 sm:-mx-5 px-3.5 sm:px-5 pt-1 flex items-center justify-between border-b border-slate-800 pb-3 mb-4 gap-2">
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold line-clamp-2 break-words">
                {activeDrawer === 'chat'
                  ? t.drawerChatTitle
                  : activeDrawer === 'gm'
                  ? t.drawerGMTitle
                  : activeDrawer === 'cards'
                  ? t.drawerCardsTitle
                  : activeDrawer === 'leaderboard'
                  ? t.drawerLeaderboardTitle
                  : activeDrawer === 'history'
                  ? t.drawerHistoryTitle
                  : t.drawerRulesTitle}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')) {
                    setActiveDrawer('none');
                    setLobbyResetKey((k) => k + 1);
                    setShellState('title');
                  } else {
                    setActiveDrawer('none');
                  }
                }}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
                <span>
                  {gameMode === 'gm' && (activeDrawer === 'gm' || activeDrawer === 'cards')
                    ? t.backToTitleEsc
                    : t.closeEsc}
                </span>
              </button>
            </div>

            {activeDrawer === 'chat' && (
              <div className="flex flex-col h-[430px] sm:h-[460px]">
                <VoiceChatBar
                  players={players}
                  userPlayerId={me.id}
                  phase={phase}
                  isPlayerAwakeAtNight={isPlayerAwakeAtNight}
                  isMicOn={isMicOn && !isVoiceMicLockedAtNight(me.isAlive, phase, me.roleId)}
                  onlineRoomCode={gameMode === 'online' ? roomId : null}
                  voicePeers={onlineVoice.voicePeers}
                  micLevel={onlineVoice.micLevel}
                  audioBlocked={onlineVoice.audioBlocked}
                  onUnlockAudio={onlineVoice.unlockAudio}
                  mutedPeerIds={onlineVoice.mutedPeerIds}
                  onTogglePeerMute={onlineVoice.togglePeerMute}
                  onToggleMic={handleToggleMicSafe}
                  activeSpeakers={activeSpeakers}
                  onTriggerUserSpeech={handleTriggerUserSpeech}
                  lang={lang}
                  compact={false}
                />
                <div className="flex flex-wrap items-center justify-between pb-2 mb-2 border-b border-slate-800 gap-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      data-testid="chat-main-tab-btn"
                      onClick={() => setChatTab('main')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        chatTab === 'main'
                          ? 'bg-rose-800 text-white'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      {t.chatMainTab}
                    </button>
                    {!me.isAlive && (
                      <button
                        type="button"
                        data-testid="chat-ghost-tab-btn"
                        onClick={() => setChatTab('ghost')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                          chatTab === 'ghost'
                            ? 'bg-purple-800 text-white'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <Skull className="w-3.5 h-3.5" />
                        <span>{t.chatGhostTab}</span>
                      </button>
                    )}
                  </div>
                  {chatNotice && (
                    <span className="text-[11px] text-amber-400 font-semibold">
                      {chatNotice}
                    </span>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1 text-xs">
                  {messages
                    .filter((m) =>
                      !me.isAlive && chatTab === 'ghost' ? Boolean(m.isGhost) : !m.isGhost
                    )
                    .map((msg) => (
                      <div
                        key={msg.id}
                        className={`p-2.5 rounded-xl border ${
                          msg.isSystem
                            ? 'bg-rose-950/40 border-rose-800/50 text-rose-200'
                            : msg.isGhost
                            ? 'bg-purple-950/45 border-purple-700/60 text-purple-100'
                            : 'bg-[#0f172a] border-slate-800 text-slate-200'
                        }`}
                      >
                        <div className="flex justify-between text-[10px] text-amber-400 font-bold mb-0.5">
                          <span>{msg.senderId === 'sys' ? t.autoGmSenderName : msg.senderName}</span>
                          <span>
                            {new Date(msg.timestamp).toLocaleTimeString(lang === 'vi' ? 'vi-VN' : 'en-US', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="whitespace-pre-line">
                          {msg.isSystem
                            ? stripMarkdownAsterisks(msg.text).replace(/^🤖\s*Quản Trò Máy:\s*/, '')
                            : msg.text}
                        </p>
                      </div>
                    ))}
                  <div ref={chatBottomRef} />
                </div>

                {!me.isAlive && chatTab === 'main' ? (
                  <div
                    data-testid="dead-chat-locked-banner"
                    className="mt-3 rounded-xl bg-rose-950/75 border border-rose-500/60 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200 font-bold"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{t.deadChatLockedBanner}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setChatTab('ghost')}
                      className="px-2.5 py-1 rounded-lg bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-extrabold cursor-pointer shrink-0"
                    >
                      👻 {t.openGhostRealmBtn}
                    </button>
                  </div>
                ) : !me.isAlive && chatTab === 'ghost' ? (
                  <div
                    data-testid="ghost-chat-isolated-banner"
                    className="mt-3 rounded-xl bg-purple-950/75 border border-purple-500/60 px-3 py-2 flex items-center gap-2 text-xs text-purple-200 font-bold"
                  >
                    <Ghost className="w-4 h-4 text-purple-300 shrink-0" />
                    <span>{t.ghostChatIsolatedBanner}</span>
                  </div>
                ) : null}

                {(() => {
                  const isNightChatLocked =
                    gameMode === 'online' && phase === 'night' && me.isAlive && chatTab === 'main';
                  const isChatInputLocked = (!me.isAlive && chatTab === 'main') || isNightChatLocked;
                  return (
                    <div className="pt-3 flex gap-2">
                      <input
                        type="text"
                        data-testid="chat-message-input"
                        disabled={isChatInputLocked}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            handleSendMessage();
                          }
                        }}
                        placeholder={
                          isNightChatLocked
                            ? lang === 'vi'
                              ? '🌙 Ban đêm tắt chat công khai...'
                              : '🌙 Public chat locked at night...'
                            : isChatInputLocked
                            ? tr(lang, { vi: '👻 Hồn ma: chat ở Khu Vực Ma', en: '👻 Ghost: chat in the Ghost channel' })
                            : !me.isAlive
                            ? tr(lang, { vi: '👻 Chat riêng của hồn ma', en: '👻 Ghost-only chat' })
                            : t.chatPlaceholder
                        }
                        className={`flex-1 bg-[#070a14] border rounded-xl px-3 py-2 text-xs focus:outline-none ${
                          isChatInputLocked
                            ? 'border-rose-900/60 text-slate-500 cursor-not-allowed opacity-65'
                            : !me.isAlive
                            ? 'border-purple-600/80 text-purple-100 focus:border-purple-400'
                            : 'border-slate-700 text-slate-100 focus:border-amber-500'
                        }`}
                      />
                      <button
                        type="button"
                        data-testid="chat-send-btn"
                        disabled={isChatInputLocked}
                        onClick={handleSendMessage}
                        className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1 ${
                          isChatInputLocked
                            ? 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed'
                            : !me.isAlive
                            ? 'bg-purple-700 hover:bg-purple-600 text-white cursor-pointer'
                            : 'bg-rose-600 hover:bg-rose-500 text-white cursor-pointer'
                        }`}
                      >
                        {isChatInputLocked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{isChatInputLocked ? t.lockedBtn : t.sendBtn}</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            )}

            {activeDrawer === 'gm' && (
              <GMAssistantView
                lang={lang}
                hostId={currentUser.id}
                initialRoomId={virtualCardRoomId || (roomId.startsWith('GM-') ? roomId : undefined)}
                initialPlayerCount={villageSize}
                initialDeckMode={gmDeckMode}
                onOpenVirtualCards={(code) => {
                  setVirtualCardRoomId(code);
                  setActiveDrawer('none');
                  setShellState('gm_player');
                  try {
                    window.history.replaceState(null, '', `?gm=${encodeURIComponent(code)}`);
                  } catch {
                    // ignore
                  }
                }}
              />
            )}

            {activeDrawer === 'cards' && (
              <VirtualCardPlayerView
                initialRoomId={virtualCardRoomId}
                currentUser={currentUser}
                lang={lang}
              />
            )}

            {activeDrawer === 'leaderboard' && <LeaderboardView lang={lang} />}
            {activeDrawer === 'history' && <MatchHistoryView lang={lang} />}
            {activeDrawer === 'encyclopedia' && <RoleEncyclopediaView lang={lang} />}
          </div>
        </div>
      )}

      {/* 5. PAUSE & SETTINGS MODAL (Includes Language, Sound & Camera Controls for Mobile & Desktop) */}
      {shellState === 'paused' && activeDrawer === 'none' && !showOnboardingTour && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.pauseTitle}
          onClick={() => setShellState('playing')}
          onKeyDown={(e) => {
            // keep Tab inside the dialog: wrap around at both ends
            if (e.key !== 'Tab') return;
            const items = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>('button, select, input, [href], [tabindex]:not([tabindex="-1"])')
            ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
            if (items.length === 0) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (e.shiftKey && (active === first || !e.currentTarget.contains(active))) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && (active === last || !e.currentTarget.contains(active))) {
              e.preventDefault();
              first.focus();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(5, 8, 17, 0.88)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md md:max-w-3xl max-h-[92vh] overflow-y-auto bg-[#0d1322] border-2 border-amber-600/50 rounded-2xl p-4 sm:p-5 text-center space-y-3 md:space-y-0 md:grid md:grid-cols-2 md:gap-3 shadow-2xl"
          >
            <h3 className="md:col-span-2 text-xl sm:text-2xl font-black text-amber-200 tracking-wide">
              {t.pauseTitle}
            </h3>

            <div className="md:col-span-2 grid grid-cols-3 gap-2 bg-[#070a14] border border-slate-800 rounded-xl p-3">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.roundStat}
                </span>
                <span
                  className="text-lg font-black text-amber-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {round}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.aliveStat}
                </span>
                <span
                  className="text-lg font-black text-emerald-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {players.filter((p) => p.isAlive).length}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.eloStat}
                </span>
                <span
                  className="text-lg font-black text-sky-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {currentUser.elo}
                </span>
              </div>
            </div>

            {(() => {
              const card =
                'min-h-[48px] sm:min-h-[52px] rounded-xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold leading-tight text-center px-1 cursor-pointer transition-colors';
              const idle = 'bg-slate-900 border-slate-700 text-slate-200 hover:border-amber-400';
              const head = (vi: string, en: string) => (
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 text-left">
                  {tr(lang, { vi, en })}
                </div>
              );
              const onOff = (muted: boolean) =>
                muted ? tr(lang, { vi: 'Tắt', en: 'Off' }) : tr(lang, { vi: 'Bật', en: 'On' });
              return (
                <div className="space-y-3">
                  <section className="space-y-1.5">
                    {head('Góc nhìn', 'View')}
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        data-testid="pause-toggle-fpv-btn"
                        title={t.firstPersonShort}
                        aria-pressed={cameraPreset === 'first_person'}
                        onClick={() => {
                          handleToggleFirstPerson();
                          setShellState('playing');
                        }}
                        className={`${card} ${cameraPreset === 'first_person' ? 'bg-emerald-600 border-emerald-300 text-white' : idle}`}
                      >
                        <View className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Góc 1', en: 'First' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="pause-toggle-tpv-btn"
                        title={t.behindCamBtn}
                        aria-pressed={cameraPreset === 'third_person'}
                        onClick={() => {
                          handleToggleThirdPerson();
                          setShellState('playing');
                        }}
                        className={`${card} ${cameraPreset === 'third_person' ? 'bg-amber-600 border-amber-300 text-white' : idle}`}
                      >
                        <UserRound className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Sau lưng', en: 'Behind' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="switch-camera-preset-btn"
                        title={t.switchCamera}
                        onClick={() => {
                          setCameraPreset((prev) => getNextCameraPreset(prev));
                          setShellState('playing');
                        }}
                        className={`${card} ${idle}`}
                      >
                        <Camera className="w-4 h-4" />
                        <span>{tr(lang, { vi: 'Đổi cam', en: 'Camera' })}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="toggle-freelook-btn"
                        title={t.freeLookTooltip}
                        aria-pressed={freeLook360}
                        onClick={() => {
                          handleToggleFreeLook(true);
                          setShellState('playing');
                        }}
                        className={`${card} ${freeLook360 ? 'bg-sky-700 border-sky-300 text-white' : idle}`}
                      >
                        <Compass className="w-4 h-4" />
                        <span>360°</span>
                      </button>
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Công cụ', 'Tools')}
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { id: 'open-onboarding-tour-btn', icon: '❓', label: tr(lang, { vi: 'Hướng dẫn', en: 'Guide' }), run: () => { setShowOnboardingTour(true); setShellState('playing'); } },
                        { id: 'pause-open-rules-btn', icon: '📖', label: tr(lang, { vi: 'Luật', en: 'Rules' }), run: () => { setActiveDrawer('encyclopedia'); setShellState('playing'); } },
                        { id: 'pause-open-leaderboard-btn', icon: '🏆', label: tr(lang, { vi: 'BXH', en: 'Ranks' }), run: () => { setActiveDrawer('leaderboard'); setShellState('playing'); } },
                        { id: 'pause-open-history-btn', icon: '📜', label: tr(lang, { vi: 'Lịch sử', en: 'History' }), run: () => { setActiveDrawer('history'); setShellState('playing'); } },
                      ].map((b) => (
                        <button key={b.id} type="button" data-testid={b.id} onClick={b.run} className={`${card} ${idle}`}>
                          <span aria-hidden>{b.icon}</span>
                          <span>{b.label}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Âm thanh', 'Sound')}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="pause-toggle-bgm-btn"
                        title={t.bgmToggleLabel}
                        aria-pressed={isBgmMuted}
                        onClick={() => {
                          const m = sound.toggleBgmMute();
                          setIsBgmMuted(m);
                        }}
                        className={`${card} ${isBgmMuted ? 'bg-slate-900 border-slate-700 text-slate-400' : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'}`}
                      >
                        <span>🎵 {tr(lang, { vi: 'Nhạc nền', en: 'Music' })}</span>
                        <span className="text-[10px] opacity-80">{onOff(isBgmMuted)}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="pause-toggle-sfx-btn"
                        title={t.sfxToggleLabel}
                        aria-pressed={isSfxMuted}
                        onClick={() => {
                          const m = sound.toggleSfxMute();
                          setIsSfxMuted(m);
                        }}
                        className={`${card} ${isSfxMuted ? 'bg-slate-900 border-slate-700 text-slate-400' : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'}`}
                      >
                        <span>🔊 {tr(lang, { vi: 'Hiệu ứng', en: 'Effects' })}</span>
                        <span className="text-[10px] opacity-80">{onOff(isSfxMuted)}</span>
                      </button>
                    </div>
                  </section>

                  <section className="space-y-1.5">
                    {head('Ngôn ngữ', 'Language')}
                    <select
                      value={lang}
                      onChange={(e) => handleChangeLanguage(e.target.value as Language)}
                      aria-label={lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
                      className="w-full min-h-[40px] py-2 bg-slate-900 border border-slate-700 text-xs font-bold rounded-xl px-3 text-amber-100 cursor-pointer"
                    >
                      <option value="vi">🇻🇳 Tiếng Việt</option>
                      <option value="en">🇬🇧 English</option>
                    </select>
                  </section>
                </div>
              );
            })()}

            <div className="space-y-3">

            <p className="hidden md:block text-[10px] text-slate-400 leading-snug">
              {tr(lang, {
                vi: 'WASD đi · Kéo chuột xoay · Shift chạy · Space nhảy · X về ghế · V/B góc nhìn · N sổ tay · H thu gọn · M âm thanh',
                en: 'WASD walk · Drag look · Shift sprint · Space jump · X sit · V/B camera · N notebook · H collapse · M sound',
              })}
            </p>

            {/* Phase Timers inside Pause Modal (Local AI Practice only) */}
            {gameMode !== 'online' && (
            <div className="bg-[#070a14] border border-slate-800 rounded-xl p-3 text-left space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-400">
                  ⏱️ {t.phaseWaitTimersSec}
                </div>
                <div className="flex items-center gap-1.5">
                  {([-10, 15] as const).map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      data-testid={delta < 0 ? 'hud-timer-minus-10' : 'hud-timer-plus-15'}
                      title={`${lang === 'vi' ? 'Thời gian lượt hiện tại' : 'Current phase time'} ${delta > 0 ? '+' : ''}${delta}s`}
                      aria-label={`${lang === 'vi' ? 'Thời gian lượt hiện tại' : 'Current phase time'} ${delta > 0 ? '+' : ''}${delta}s`}
                      onClick={() => setTimerSeconds((v) => Math.max(0, Math.min(600, v + delta)))}
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-amber-400 text-[11px] font-mono font-bold text-amber-100 cursor-pointer"
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}s
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
                    {t.nightLabel}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.nightLabel}`}
                    value={pauseTimerDraft.nightActionSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, nightActionSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('nightActionSec', 5, 180)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('nightActionSec', 5, 180);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
                    {t.debateLabel}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={600}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.debateLabel}`}
                    value={pauseTimerDraft.dayDiscussSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, dayDiscussSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('dayDiscussSec', 10, 600)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('dayDiscussSec', 10, 600);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-0.5">
                    {t.voteLabel}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    aria-label={`${t.phaseWaitTimersSec}: ${t.voteLabel}`}
                    value={pauseTimerDraft.dayVoteSec}
                    onChange={(e) =>
                      setPauseTimerDraft((prev) => ({ ...prev, dayVoteSec: e.target.value }))
                    }
                    onBlur={() => commitPauseTimerField('dayVoteSec', 10, 300)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPauseTimerField('dayVoteSec', 10, 300);
                        e.currentTarget.blur();
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-amber-300 text-center"
                  />
                </div>
              </div>
            </div>
            )}

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setShellState('playing')}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                {t.resumeBtn}<span className="hidden [@media(pointer:fine)]:inline"> [Esc / P]</span>
              </button>
              {gameMode !== 'online' && (
                <button
                  type="button"
                  onClick={() => handleStartMatch()}
                  className="w-full py-3 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-bold text-xs cursor-pointer"
                >
                  {t.restartMatchBtn}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'online' && roomId) {
                    realtimeClient.leaveRoom(roomId, currentUser.id);
                    setActiveOnlineRoomCode(null);
                    remotePlayerPosesRef.current = {};
                    setOnlineMatchView(null);
                  }
                  resetMatchUiState();
                  setLobbyResetKey((k) => k + 1);
                  setShellState('title');
                }}
                className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs cursor-pointer"
              >
                {t.backToTitleBtn}
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. OUTCOME-MATCHED VICTORY / GAME OVER MODAL */}
      {shellState === 'gameover' && gameResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.finalResultBadge}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ backgroundColor: 'rgba(5, 8, 17, 0.9)' }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#0d1322] border-2 border-amber-500/60 rounded-2xl p-5 sm:p-6 text-center space-y-4 shadow-2xl">
            <div className="w-20 h-20 rounded-2xl bg-rose-950 border-2 border-amber-400 mx-auto flex items-center justify-center text-5xl shadow-xl">
              {gameResult.winner === 'werewolves'
                ? '🐺'
                : gameResult.winner === 'lovers'
                ? '💘'
                : gameResult.winner === 'tanner'
                ? '🎭'
                : gameResult.winner === 'draw'
                ? '🤝'
                : gameResult.eloDelta < 0
                ? '💀'
                : '🏆'}
            </div>

            <div>
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                {t.finalResultBadge}
              </span>
              <h3 className="text-2xl font-black text-amber-100 mt-1">
                {gameResult.winner === 'werewolves'
                  ? t.winWerewolves
                  : gameResult.winner === 'lovers'
                  ? t.winLovers
                  : gameResult.winner === 'tanner'
                  ? t.winTanner
                  : gameResult.winner === 'draw'
                  ? t.winDraw
                  : t.winVillagers}
              </h3>
              <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                {lang === 'vi'
                  ? gameResult.reason
                  : gameResult.winner === 'werewolves'
                  ? t.winReasonWerewolves
                  : gameResult.winner === 'lovers'
                  ? t.winReasonLovers
                  : gameResult.winner === 'tanner'
                  ? t.winReasonTanner
                  : gameResult.winner === 'draw'
                  ? t.winReasonDraw
                  : t.winReasonVillagers}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 bg-[#070a14] border border-slate-800 rounded-xl p-3 [&>div]:flex [&>div]:flex-col [&>div]:justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.totalRoundsStat}
                </span>
                <span
                  className="text-xl font-black text-amber-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.rounds}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.survivorsStat}
                </span>
                <span
                  className="text-xl font-black text-emerald-300 font-mono"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.survivors}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">
                  {t.eloDeltaStat}
                </span>
                <span
                  className={`text-xl font-black font-mono ${
                    gameResult.eloDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta}
                </span>
              </div>
            </div>

            {/* Full End-of-Match Role Reveal Roster (BUG-24) */}
            <RoleRevealRoster players={players} meId={me.id} lang={lang} />

            <div className="sticky bottom-0 -mb-1 pb-1 pt-2 bg-[#0d1322] flex flex-col sm:flex-row gap-2.5">
              {gameMode === 'online' ? (
                me.isHost ? (
                  <button
                    type="button"
                    data-testid="gameover-online-rematch-btn"
                    onClick={() => realtimeClient.restartMatch(roomId)}
                    className="flex-1 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-white" />
                    <span>{t.playAgainBtn}</span>
                  </button>
                ) : (
                  <div
                    data-testid="gameover-online-waiting-host"
                    className="flex-1 py-3 px-4 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 font-bold text-xs flex items-center justify-center"
                  >
                    {t.waitingHostRematch}
                  </div>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => handleStartMatch()}
                  className="flex-1 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-white" />
                  <span>{t.playAgainBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (gameMode === 'online' && roomId) {
                    realtimeClient.leaveRoom(roomId, currentUser.id);
                    setActiveOnlineRoomCode(null);
                    remotePlayerPosesRef.current = {};
                    setOnlineMatchView(null);
                  }
                  resetMatchUiState();
                  setLobbyResetKey((k) => k + 1);
                  setShellState('title');
                }}
                className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                {t.backToTitleBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. ROOM CREATION & JOIN LOBBY MODAL */}
      <RoomLobbyModal
        key={lobbyResetKey}
        isOpen={lobbyModalState.isOpen}
        lang={lang}
        initialMode={lobbyModalState.mode}
        initialJoinCode={lobbyJoinCode}
        onlineFriends={(friendsOverview?.friends ?? []).filter((f) => f.status !== 'offline')}
        onInviteFriend={(friendId, code) =>
          realtimeClient.sendFriendInvite(friendId, code, {
            name: currentUser.name,
            avatar: currentUser.avatar,
          })
        }
        currentUser={currentUser}
        villageSize={villageSize}
        preferredRole={preferredRole}
        timerConfig={timerConfig}
        onChangeVillageSize={setVillageSize}
        onChangePreferredRole={setPreferredRole}
        onChangeTimerConfig={handleUpdateTimerConfig}
        onClose={() => {
          setLobbyJoinCode(null);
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
          setRoleCalloutToast(null);
          setGameResult(null);
          setShellState('gm_host');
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
          setRoleCalloutToast(null);
          setGameResult(null);
          setShellState('gm_player');
          try {
            window.history.replaceState(null, '', `?gm=${encodeURIComponent(code)}`);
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
          localStorage.setItem('werewolf_3d_tour_done', '1');
          setShowOnboardingTour(false);
        }}
      />

      {/* 9. SECRET 3D ROLE CARD MODAL */}
      {showMyRoleModal && (
        <RoleCardModal
          roleId={me.roleId}
          playerName={me.name}
          isAlive={me.isAlive}
          isMidMatch={!isRoleCardInitialOpen}
          lang={lang}
          onClose={() => {
            setShowMyRoleModal(false);
            setIsRoleCardInitialOpen(false);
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
          announcement={gmAnnouncement}
          lang={lang}
          isMuted={isMuted}
          mayorId={mayorId}
          onReplayVoice={() =>
            sound.speakLocalized(gmAnnouncement.spokenNarration, lang, {
              pitch: gmAnnouncement.kind === 'dawn' ? 0.96 : 0.88,
              rate: 0.98,
              volume: 0.9,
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
            if (token !== undefined) {
              setAuthToken(token);
              try {
                if (token) {
                  localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
                } else {
                  localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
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
                : getOrCreateTabGuestIdentity().id;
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
            localStorage.setItem('werewolf_user', JSON.stringify(nextUser));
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
            playerName={currentUser.name}
            onChange={handleUpdateAvatarConfig}
            onClose={() => setShowAvatarLocker(false)}
          />
        </React.Suspense>
      )}

      {/* 12. AGROU PARCHMENT DEDUCTION NOTEBOOK DRAWER */}
      <AgrouNotebookDrawer
        isOpen={isNotebookOpen}
        lang={lang}
        players={players}
        meId={me.id}
        isAlive={me.isAlive}
        mayorId={mayorId}
        phase={phase}
        selectedTargetId={selectedTargetId}
        notebook={notebook}
        onVotePlayer={handleSelect3DPlayer}
        onUpdatePlayerNote={handleUpdateNotebookPlayer}
        onUpdateFreeText={(freeText) =>
          setNotebook((prev) => ({ ...prev, freeText }))
        }
        onShareSummaryToChat={handleShareNotebookToChat}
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
            : null
        }
        overview={friendsOverview}
        onRefreshOverview={refreshFriendsOverview}
        onJoinFriendRoom={(code) => {
          setShowFriendsModal(false);
          setLobbyJoinCode(code);
          setLobbyModalState({ isOpen: true, mode: 'online' });
        }}
        onInviteFriendToRoom={(friendUserId, code) => {
          realtimeClient.sendFriendInvite(friendUserId, code, {
            name: currentUser.name,
            avatar: currentUser.avatar,
          });
        }}
        onClose={() => setShowFriendsModal(false)}
      />

      {/* 14. LIVE ROOM STATUS TOAST (HOST MIGRATION / ROOM CANCELLED) */}
      {roomStatusNotice && (
        <div
          data-testid="room-status-notice"
          role="status"
          aria-live="assertive"
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-[65] pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border-2 shadow-2xl max-w-[92vw] ${
            roomStatusNotice.tone === 'host'
              ? 'bg-[#2a1b08]/95 border-amber-400 text-amber-100'
              : 'bg-[#2a0f12]/95 border-rose-400 text-rose-100'
          }`}
        >
          <span className="text-xs sm:text-sm font-extrabold leading-snug">
            {roomStatusNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setRoomStatusNotice(null)}
            aria-label={lang === 'vi' ? 'Đóng thông báo' : 'Dismiss notification'}
            className="p-1 rounded-lg bg-black/25 hover:bg-black/45 text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 15. INCOMING FRIEND ROOM INVITATION TOAST */}
      {incomingRoomInvite && (
        <div
          data-testid="incoming-room-invite-toast"
          role="dialog"
          aria-label={lang === 'vi' ? 'Lời mời vào phòng' : 'Room invitation'}
          className="fixed bottom-4 right-4 z-[65] pointer-events-auto w-[min(340px,92vw)] rounded-2xl bg-[#11192b]/98 border-2 border-emerald-400/70 p-3.5 shadow-2xl space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-9 h-9 rounded-xl bg-slate-800 border border-emerald-400/40 flex items-center justify-center text-lg shrink-0">
                {incomingRoomInvite.fromAvatar}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-emerald-300 truncate">
                  {incomingRoomInvite.fromName}
                </div>
                <div className="text-[11px] text-slate-200">
                  {lang === 'vi'
                    ? `Mời bạn vào phòng ${incomingRoomInvite.roomCode}`
                    : `Invited you to room ${incomingRoomInvite.roomCode}`}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIncomingRoomInvite(null)}
              aria-label={lang === 'vi' ? 'Bỏ qua lời mời' : 'Dismiss invite'}
              className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="accept-room-invite-btn"
              onClick={() => {
                const code = incomingRoomInvite.roomCode;
                setIncomingRoomInvite(null);
                setLobbyJoinCode(code);
                setLobbyModalState({ isOpen: true, mode: 'online' });
              }}
              className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
            >
              {lang === 'vi' ? `Vào phòng ${incomingRoomInvite.roomCode}` : `Join ${incomingRoomInvite.roomCode}`}
            </button>
            <button
              type="button"
              onClick={() => setIncomingRoomInvite(null)}
              className="py-1.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              {lang === 'vi' ? 'Để sau' : 'Later'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
