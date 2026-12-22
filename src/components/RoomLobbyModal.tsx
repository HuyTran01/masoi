import RolePoolPicker from './RolePoolPicker';
import { ALL_ROLE_IDS } from '../game/rules';
import { createPortal } from 'react-dom';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  Users,
  Plus,
  LogIn,
  LogOut,
  Copy,
  Check,
  Shield,
  Smartphone,
  Zap,
  Turtle,
  Timer,
  Scale,
  Moon,
  Sun,
  Layers,
  Play,
  X,
  Sparkles,
  Globe,
  Bot,
  Minus,
  Wifi,
  WifiOff,
  RefreshCw,
  Lock,
  Crown,
} from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { AGROU_BIOMES, ALL_MAP_BIOMES, isValidMapBiome, type AgrouMapBiome } from '../game/agrouMechanics';
import { CustomTimerConfig, DEFAULT_TIMER_CONFIG, WOLF_PACK_BONUS_SEC } from '../game/autoGM';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { realtimeClient } from '../utils/realtimeClient';
import type {
  OpenRoomSummary,
  RealtimeChatMessage,
  RealtimeRoomState,
  RealtimeTimerConfig,
} from '../server/realtimeRooms';
import type { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import type { GMDeckMode, GMRoomSummary } from '../server/gmRooms';
import type { FriendWithPresence } from '../server/socialStore';

export interface LobbyParticipant {
  id: string;
  name: string;
  avatar: string;
  isBot: boolean;
  isHost?: boolean;
}

interface RoomLobbyModalProps {
  isOpen: boolean;
  lang: Language;
  initialMode: 'online' | 'gm';
  initialJoinCode?: string | null;
  onlineFriends?: FriendWithPresence[];
  renderQuickFriend?: (userId: string) => React.ReactNode;
  onInviteFriend?: (friendUserId: string, roomCode: string) => void;
  /** Reports the joined Online lobby code (null when none) so App can advertise it in presence. */
  onLiveRoomCodeChange?: (code: string | null) => void;
  /** Host's own Title-screen map: used only when CREATING a room; the room's map then wins for everyone. */
  mapBiome?: AgrouMapBiome;
  /** Reports the joined room's server-side map so the 3D scene matches the host. */
  onRoomBiomeChange?: (biome: AgrouMapBiome, rolePool: RoleId[] | undefined) => void;
  avatarConfig?: { hat?: string; cloakColor?: number };
  currentUser: { id: string; name: string; avatar: string; elo: number };
  villageSize: number;
  preferredRole: RoleId | 'random';
  timerConfig?: CustomTimerConfig;
  onChangeTimerConfig?: (next: CustomTimerConfig) => void;
  onChangeVillageSize: (size: number) => void;
  onChangePreferredRole: (role: RoleId | 'random') => void;
  onClose: () => void;
  onLaunchOnlineRoom: (
    roomId: string,
    size: number,
    participants: LobbyParticipant[],
    matchRoles?: Record<string, RoleId>,
    serverTimerConfig?: RealtimeTimerConfig,
    initialMatchView?: OnlinePlayerMatchView,
    initialServerNow?: number,
    initialChatMessages?: RealtimeChatMessage[]
  ) => void;
  onLaunchGMHost: (roomId: string, size: number, deckMode: GMDeckMode) => void;
  onLaunchGMPlayerCard: (roomId: string) => void;
}

function generateRoomCode(prefix: 'ONL-' | 'GM-'): string {
  return prefix + Math.floor(1000 + Math.random() * 9000);
}

function getStoredAuthToken(): string | undefined {
  try {
    return localStorage.getItem('werewolf_auth_token') || undefined;
  } catch {
    return undefined;
  }
}

interface NumericDraftInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
}

const NumericDraftInput: React.FC<NumericDraftInputProps> = ({
  value,
  min,
  max,
  onCommit,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState<boolean>(false);
  const skipNextBlurRef = useRef<boolean>(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={(e) => {
        skipNextBlurRef.current = false;
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        setFocused(false);
        if (skipNextBlurRef.current) {
          skipNextBlurRef.current = false;
        } else {
          commit(e.currentTarget.value);
        }
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          skipNextBlurRef.current = true;
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          skipNextBlurRef.current = true;
          setDraft(String(value));
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
};

export const RoomLobbyModal: React.FC<RoomLobbyModalProps> = ({
  isOpen,
  lang,
  initialMode,
  initialJoinCode = null,
  onlineFriends = [],
  renderQuickFriend,
  onInviteFriend,
  onLiveRoomCodeChange,
  mapBiome,
  onRoomBiomeChange,
  avatarConfig,
  currentUser,
  villageSize,
  timerConfig = DEFAULT_TIMER_CONFIG,
  onChangeTimerConfig,
  onChangeVillageSize,
  onClose,
  onLaunchOnlineRoom,
  onLaunchGMHost,
  onLaunchGMPlayerCard,
}) => {
  const [modeTab, setModeTab] = useState<'online' | 'gm'>(initialMode);
  const [actionTab, setActionTab] = useState<'create' | 'join'>('create');
  const [createdRoomId, setCreatedRoomId] = useState<string>(() =>
    generateRoomCode(initialMode === 'online' ? 'ONL-' : 'GM-')
  );
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [joinError, setJoinError] = useState<string>('');
  const [lobbyNotice, setLobbyNotice] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [liveRoom, setLiveRoom] = useState<RealtimeRoomState | null>(null);
  const [openRooms, setOpenRooms] = useState<OpenRoomSummary[]>([]);
  const [openGMRooms, setOpenGMRooms] = useState<GMRoomSummary[]>([]);
  const [gmDeckMode, setGmDeckMode] = useState<GMDeckMode>('virtual_deck');
  const [isJoining, setIsJoining] = useState<boolean>(false);
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);
  const [connectTimedOut, setConnectTimedOut] = useState<boolean>(false);
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, boolean>>({});

  const launchedRef = useRef(false);
  const pendingJoinCodeRef = useRef<string | null>(null);
  const isJoinedGuestRoomRef = useRef(false);
  const autoCreatedCodeRef = useRef<string | null>(null);
  const actionTabRef = useRef<'create' | 'join'>(actionTab);
  actionTabRef.current = actionTab;
  // Effects run before setModeTab re-renders; this ref lets the auto-create effect see the mode the modal is opening in.
  const modeTabRef = useRef<'online' | 'gm'>(modeTab);
  modeTabRef.current = modeTab;
  const liveRoomRef = useRef<RealtimeRoomState | null>(null);
  liveRoomRef.current = liveRoom;
  const liveWaitingCode = liveRoom && liveRoom.status === 'waiting' ? liveRoom.code : null;
  useEffect(() => {
    onLiveRoomCodeChange?.(liveWaitingCode);
    return () => onLiveRoomCodeChange?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveWaitingCode]);
  const liveBiome: AgrouMapBiome = isValidMapBiome(liveRoom?.mapBiome) ? liveRoom.mapBiome : 'forest';
  useEffect(() => {
    if (liveRoom) onRoomBiomeChange?.(liveBiome, liveRoom.rolePool);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRoom?.code, liveBiome, liveRoom?.rolePool?.join()]);
  const preservedCodesRef = useRef<{ online: string; gm: string }>({
    online: initialMode === 'online' ? createdRoomId : generateRoomCode('ONL-'),
    gm: initialMode === 'gm' ? createdRoomId : generateRoomCode('GM-'),
  });
  const joinTimeoutRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const startTimeoutRef = useRef<number | null>(null);

  const t = UI_TEXT[lang];

  const clearJoinTimeout = useCallback(() => {
    if (joinTimeoutRef.current !== null) {
      window.clearTimeout(joinTimeoutRef.current);
      joinTimeoutRef.current = null;
    }
  }, []);

  const clearStartTimeout = useCallback(() => {
    if (startTimeoutRef.current !== null) {
      window.clearTimeout(startTimeoutRef.current);
      startTimeoutRef.current = null;
    }
  }, []);

  const onLaunchOnlineRoomRef = useRef(onLaunchOnlineRoom);
  onLaunchOnlineRoomRef.current = onLaunchOnlineRoom;
  const lastOnlineRoomsFetchAtRef = useRef<number>(0);
  const lastGmRoomsFetchAtRef = useRef<number>(0);

  const isWsLive = () =>
    realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected';

  const fetchOpenOnlineRooms = useCallback(async () => {
    const now = Date.now();
    if (now < lastOnlineRoomsFetchAtRef.current) return;
    lastOnlineRoomsFetchAtRef.current = now + 4_000;
    try {
      const res = await fetch('/api/rooms');
      if (res.status === 429 || res.status === 503) {
        lastOnlineRoomsFetchAtRef.current = Date.now() + 30_000;
        return;
      }
      const data = await res.json();
      if (data?.ok && Array.isArray(data.rooms)) {
        setOpenRooms(data.rooms);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const fetchOpenGMRooms = useCallback(async () => {
    const now = Date.now();
    if (now < lastGmRoomsFetchAtRef.current) return;
    lastGmRoomsFetchAtRef.current = now + 4_000;
    try {
      const res = await fetch('/api/gm-rooms');
      if (res.status === 429 || res.status === 503) {
        lastGmRoomsFetchAtRef.current = Date.now() + 30_000;
        return;
      }
      const data = await res.json();
      if (data?.ok && Array.isArray(data.rooms)) {
        setOpenGMRooms(data.rooms);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, dialogRef);

  // Preserve active room code across close/reopen instead of wiping it (BUG-26), or honor initialJoinCode from friend invite
  useEffect(() => {
    if (!isOpen) return;
    launchedRef.current = false;
    pendingJoinCodeRef.current = null;
    clearStartTimeout();
    setIsJoining(false);
    setIsStarting(false);
    setConnectTimedOut(false);
    setInvitedFriendIds({});
    const cleanJoin = initialJoinCode?.trim().toUpperCase() || '';
    if (cleanJoin) {
      setModeTab('online');
      modeTabRef.current = 'online';
      setActionTab('join');
      setJoinCodeInput(cleanJoin);
      setJoinError('');
      setLobbyNotice('');
      pendingJoinCodeRef.current = cleanJoin;
      setIsJoining(true);
      realtimeClient.createOrJoinRoom({
        code: cleanJoin,
        user: {
          id: currentUser.id,
          name: currentUser.name,
          avatar: currentUser.avatar,
          elo: currentUser.elo,
        },
        createIfMissing: false,
        authToken: getStoredAuthToken(),
        avatarConfig,
        lang,
      });
    } else {
      setModeTab(initialMode);
      modeTabRef.current = initialMode;
      if (initialMode === 'gm' || !liveRoomRef.current) {
        setActionTab('create');
        const nextCode =
          initialMode === 'online'
            ? preservedCodesRef.current.online
            : preservedCodesRef.current.gm;
        setCreatedRoomId(nextCode);
      }
      setLobbyNotice('');
      setJoinError('');
    }
    // Hub WS answers room:list with both lists; HTTP only when WS is not live (fallback transport).
    if (!isWsLive()) {
      fetchOpenOnlineRooms();
      fetchOpenGMRooms();
    }
  }, [
    initialMode,
    initialJoinCode,
    isOpen,
    fetchOpenOnlineRooms,
    fetchOpenGMRooms,
    clearStartTimeout,
    currentUser.id,
    currentUser.name,
    currentUser.avatar,
    currentUser.elo,
    lang,
  ]);

  // Subscribe to real WebSocket/HTTP room events while modal is open
  useEffect(() => {
    if (!isOpen) return;

    const launchRoomMatch = (
      room: RealtimeRoomState,
      initialView?: OnlinePlayerMatchView,
      initialServerNow?: number
    ) => {
      if (launchedRef.current) return;
      clearJoinTimeout();
      clearStartTimeout();
      setIsStarting(false);
      launchedRef.current = true;
      sound.playNightBell();
      const mapped: LobbyParticipant[] = room.participants.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: Boolean(p.isBot),
        isHost: p.isHost,
      }));
      onLaunchOnlineRoomRef.current(
        room.code,
        Math.max(4, mapped.length),
        mapped,
        room.matchRoles,
        room.timerConfig,
        initialView,
        initialServerNow,
        room.chatMessages
      );
    };

    const unsubStatus = realtimeClient.subscribeStatus(setWsStatus);
    const unsubEvents = realtimeClient.subscribe((evt) => {
      if (evt.type === 'room:list') {
        setOpenRooms(evt.rooms);
      } else if (evt.type === 'gm:room_list') {
        setOpenGMRooms(evt.rooms);
      } else if (evt.type === 'room:state') {
        clearJoinTimeout();
        const prevRoom = liveRoomRef.current;
        if (
          pendingJoinCodeRef.current &&
          evt.room.code === pendingJoinCodeRef.current &&
          prevRoom &&
          prevRoom.code !== evt.room.code
        ) {
          realtimeClient.leaveRoom(prevRoom.code, currentUser.id);
        }
        setConnectTimedOut(false);
        setLiveRoom(evt.room);
        liveRoomRef.current = evt.room;
        setJoinError('');
        if (evt.room.hostId === currentUser.id) {
          isJoinedGuestRoomRef.current = false;
          preservedCodesRef.current.online = evt.room.code;
          if (modeTabRef.current === 'online') {
            setCreatedRoomId(evt.room.code);
          }
        }
        if (pendingJoinCodeRef.current && evt.room.code === pendingJoinCodeRef.current) {
          pendingJoinCodeRef.current = null;
          isJoinedGuestRoomRef.current = evt.room.hostId !== currentUser.id;
          setIsJoining(false);
          setModeTab('online');
          setActionTab('create');
        }
        if (
          evt.room.status === 'in_match' &&
          evt.room.participants.some((p) => p.id === currentUser.id) &&
          !launchedRef.current
        ) {
          launchRoomMatch(evt.room);
        }
      } else if (evt.type === 'room:host_changed') {
        if (evt.newHostId === currentUser.id) {
          isJoinedGuestRoomRef.current = false;
          sound.playNightBell();
          setLobbyNotice(
            lang === 'vi'
              ? `👑 Chủ phòng cũ (${evt.previousHostName}) ${evt.reason === 'afk' ? 'treo máy quá lâu' : 'đã rời đi'} — Bạn vừa trở thành Chủ Phòng mới!`
              : `👑 Previous host (${evt.previousHostName}) ${evt.reason === 'afk' ? 'went AFK' : 'left'} — You are now the Room Host!`
          );
        } else {
          setLobbyNotice(
            lang === 'vi'
              ? `👑 ${evt.newHostName} vừa trở thành Chủ Phòng mới.`
              : `👑 ${evt.newHostName} is now the new Room Host.`
          );
        }
      } else if (evt.type === 'room:closed') {
        clearJoinTimeout();
        clearStartTimeout();
        isJoinedGuestRoomRef.current = false;
        pendingJoinCodeRef.current = null;
        autoCreatedCodeRef.current = null;
        setIsJoining(false);
        setIsStarting(false);
        setLiveRoom(null);
        liveRoomRef.current = null;
        setActionTab('join');
        setJoinError(evt.reason);
        setLobbyNotice('');
        realtimeClient.requestRoomList();
        fetchOpenOnlineRooms();
      } else if (evt.type === 'room:kicked' && evt.targetId === currentUser.id) {
        clearJoinTimeout();
        clearStartTimeout();
        isJoinedGuestRoomRef.current = false;
        pendingJoinCodeRef.current = null;
        setIsJoining(false);
        setIsStarting(false);
        setLiveRoom(null);
        liveRoomRef.current = null;
        setActionTab('join');
        setJoinError(evt.reason);
        setLobbyNotice('');
        realtimeClient.requestRoomList();
      } else if (evt.type === 'room:match_started' && !launchedRef.current) {
        launchRoomMatch(evt.room);
      } else if (
        evt.type === 'room:match_state' &&
        !launchedRef.current &&
        liveRoomRef.current &&
        liveRoomRef.current.code === evt.code
      ) {
        launchRoomMatch(liveRoomRef.current, evt.view, evt.serverNow);
      } else if (evt.type === 'error') {
        clearJoinTimeout();
        clearStartTimeout();
        setIsStarting(false);
        const wasJoining = Boolean(pendingJoinCodeRef.current);
        if (pendingJoinCodeRef.current) {
          pendingJoinCodeRef.current = null;
          setIsJoining(false);
        }
        if (actionTabRef.current === 'join' || wasJoining) {
          setJoinError(evt.message);
        } else {
          setLobbyNotice(evt.message);
        }
      }
    });

    realtimeClient.requestRoomList();
    if (!isWsLive()) {
      fetchOpenOnlineRooms();
      fetchOpenGMRooms();
    }

    return () => {
      clearJoinTimeout();
      clearStartTimeout();
      unsubStatus();
      unsubEvents();
    };
  }, [
    isOpen,
    currentUser.id,
    fetchOpenOnlineRooms,
    fetchOpenGMRooms,
    clearJoinTimeout,
    clearStartTimeout,
  ]);

  // Automatically create the Host's own online room ONLY when on Create tab and NOT already in that room
  useEffect(() => {
    if (!isOpen || modeTabRef.current !== 'online' || actionTab !== 'create') return;
    if (isJoinedGuestRoomRef.current || pendingJoinCodeRef.current) return;
    if (liveRoomRef.current && liveRoomRef.current.hostId !== currentUser.id) return;
    if (!createdRoomId.startsWith('ONL-')) return;
    if (
      liveRoomRef.current &&
      liveRoomRef.current.code === createdRoomId &&
      liveRoomRef.current.participants.some((p) => p.id === currentUser.id)
    ) {
      return;
    }

    preservedCodesRef.current.online = createdRoomId;
    autoCreatedCodeRef.current = createdRoomId;
    setConnectTimedOut(false);
    realtimeClient.createOrJoinRoom({
      code: createdRoomId,
      user: {
        id: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        elo: currentUser.elo,
      },
      villageSize,
      mapBiome,
      timerConfig,
      createIfMissing: true,
      authToken: getStoredAuthToken(),
      avatarConfig,
      lang,
    });

    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
    }
    connectTimeoutRef.current = window.setTimeout(() => {
      if (!liveRoomRef.current) {
        setConnectTimedOut(true);
      }
    }, 10000);

    return () => {
      if (connectTimeoutRef.current !== null) {
        window.clearTimeout(connectTimeoutRef.current);
        connectTimeoutRef.current = null;
      }
    };
  }, [
    isOpen,
    modeTab,
    actionTab,
    createdRoomId,
    currentUser.id,
    currentUser.name,
    currentUser.avatar,
    currentUser.elo,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isStarting) {
        clearJoinTimeout();
        setIsJoining(false);
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isStarting, clearJoinTimeout, onClose]);

  // Latest requested size, so rapid +/- clicks accumulate instead of reusing a stale render value.
  // (Declared before the early return below to keep hook order stable.)
  const latestSizeRef = useRef(villageSize);

  if (!isOpen) return null;

  const isInJoinedOnlineRoom = modeTab === 'online' && Boolean(liveRoom);
  const isGuestInOnlineRoom =
    modeTab === 'online' && Boolean(liveRoom) && liveRoom!.hostId !== currentUser.id;
  // BUG-11 fix: Host creating a room is recognized as Host immediately (not misclassified as Guest while WS handshake completes)
  const isHost =
    modeTab === 'gm'
      ? true
      : liveRoom
      ? liveRoom.hostId === currentUser.id
      : actionTab === 'create' && !isJoinedGuestRoomRef.current && !pendingJoinCodeRef.current;
  const isHostSyncing = modeTab === 'online' && isHost && !liveRoom;

  const activeRoomCode = modeTab === 'online' ? liveRoom?.code || createdRoomId : createdRoomId;
  const participants: LobbyParticipant[] = liveRoom
    ? liveRoom.participants.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: Boolean(p.isBot),
        isHost: p.isHost,
      }))
    : [
        {
          id: currentUser.id,
          name: currentUser.name,
          avatar: currentUser.avatar,
          isBot: false,
          isHost: true,
        },
      ];
  const effectiveSize = liveRoom ? liveRoom.villageSize : villageSize;
  const effectiveTimer: RealtimeTimerConfig = liveRoom
    ? liveRoom.timerConfig
    : {
        nightActionSec: timerConfig.nightActionSec,
        dayDiscussSec: timerConfig.dayDiscussSec,
        dayVoteSec: timerConfig.dayVoteSec,
      };
  const botCount = participants.filter((p) => p.isBot).length;
  const humanCount = participants.length - botCount;

  const leaveActiveOnlineRoomIfAny = () => {
    clearJoinTimeout();
    clearStartTimeout();
    const activeCode = liveRoomRef.current?.code || autoCreatedCodeRef.current;
    if (activeCode && !launchedRef.current) {
      realtimeClient.leaveRoom(activeCode, currentUser.id);
    }
    autoCreatedCodeRef.current = null;
    isJoinedGuestRoomRef.current = false;
    pendingJoinCodeRef.current = null;
    setIsJoining(false);
    setIsStarting(false);
    setLiveRoom(null);
    liveRoomRef.current = null;
  };

  // BUG-26: Closing the modal preserves the active/created room code unless user clicks "Rời phòng"
  const handleCloseModal = () => {
    if (isStarting) return;
    clearJoinTimeout();
    setIsJoining(false);
    onClose();
  };

  const handleRetryOnlineConnect = () => {
    sound.playCardFlip();
    setConnectTimedOut(false);
    setLobbyNotice('');
    setJoinError('');
    realtimeClient.forceReconnect();
    autoCreatedCodeRef.current = createdRoomId;
    realtimeClient.createOrJoinRoom({
      code: createdRoomId,
      user: {
        id: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        elo: currentUser.elo,
      },
      villageSize,
      mapBiome,
      timerConfig,
      createIfMissing: true,
      authToken: getStoredAuthToken(),
      avatarConfig,
      lang,
    });
  };

  const handleLeaveJoinedRoom = () => {
    sound.playCardFlip();
    leaveActiveOnlineRoomIfAny();
    const nextOnlineCode = generateRoomCode('ONL-');
    preservedCodesRef.current.online = nextOnlineCode;
    setCreatedRoomId(nextOnlineCode);
    setLobbyNotice('');
    setJoinError('');
    setActionTab('join');
    realtimeClient.requestRoomList();
  };

  const handleCopyCode = () => {
    sound.playCardFlip();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(activeRoomCode).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  latestSizeRef.current = effectiveSize;

  const handleChangeSize = (nextSize: number) => {
    if (modeTab === 'online' && !isHost) return;
    const minAllowed = modeTab === 'online' ? Math.max(4, humanCount) : 4;
    const clamped = Math.max(minAllowed, Math.min(20, nextSize));
    latestSizeRef.current = clamped;
    onChangeVillageSize(clamped);
    if (modeTab === 'online' && isHost && liveRoom) {
      realtimeClient.updateConfig(liveRoom.code, currentUser.id, { villageSize: clamped });
    }
  };

  const handleChangeTimers = (next: CustomTimerConfig) => {
    if (modeTab === 'online' && !isHost) return;
    onChangeTimerConfig?.(next);
    if (modeTab === 'online' && isHost && liveRoom) {
      realtimeClient.updateConfig(liveRoom.code, currentUser.id, { timerConfig: next });
    }
  };

  const handleAddOneBot = () => {
    if (!isHost || !liveRoom || participants.length >= effectiveSize) return;
    sound.playCardFlip();
    realtimeClient.addBot(liveRoom.code, currentUser.id);
    setLobbyNotice('');
  };

  const handleFillRemainingWithBots = () => {
    if (!isHost || !liveRoom) return;
    sound.playCardFlip();
    realtimeClient.fillBots(liveRoom.code, currentUser.id);
    setLobbyNotice('');
  };

  const handleKickParticipant = (targetId: string) => {
    if (!isHost || !liveRoom) return;
    sound.playCardFlip();
    realtimeClient.kickParticipant(liveRoom.code, currentUser.id, targetId);
  };

  const handleStartOnlineClick = () => {
    if (isStarting) return;
    if (!isHost || !liveRoom) {
      setLobbyNotice(
        t.lbWaitingHostStart
      );
      return;
    }
    if (participants.length < 4) {
      setLobbyNotice(t.minPlayersWarning(participants.length));
      return;
    }
    setIsStarting(true);
    setLobbyNotice('');
    clearStartTimeout();
    startTimeoutRef.current = window.setTimeout(() => {
      setIsStarting(false);
    }, 8000);
    realtimeClient.startMatch(liveRoom.code, currentUser.id);
  };

  const handleJoinRoomSubmit = async (overrideCode?: string) => {
    const clean = (overrideCode ?? joinCodeInput).trim().toUpperCase();
    if (!clean || clean.length < 3) {
      setJoinError(
        modeTab === 'online' ? t.lbEnterCodeOnline : t.lbEnterCodeGM
      );
      return;
    }
    sound.playCardFlip();

    const isGMRoomTarget =
      clean.startsWith('GM-') || (modeTab === 'gm' && !clean.startsWith('ONL-'));

    if (isGMRoomTarget) {
      setIsJoining(true);
      setJoinError('');
      try {
        const res = await fetch(
          `/api/gm-rooms/${encodeURIComponent(clean)}/exists`
        );
        const data = await res.json().catch(() => ({ exists: false }));
        if (!res.ok || !data.exists) {
          setJoinError(
            t.lbGMRoomNotFound(clean)
          );
          setIsJoining(false);
          return;
        }
        setIsJoining(false);
        onLaunchGMPlayerCard(clean);
      } catch {
        setJoinError(
          t.lbGMUnreachable
        );
        setIsJoining(false);
      }
      return;
    }

    // Online 3D room join: NEVER auto-create a missing room; wait for server room:state confirmation with 10s timeout (BUG-01)
    setModeTab('online');
    setJoinError('');
    setLobbyNotice('');
    setIsJoining(true);
    pendingJoinCodeRef.current = clean;
    clearJoinTimeout();
    joinTimeoutRef.current = window.setTimeout(() => {
      if (pendingJoinCodeRef.current === clean) {
        pendingJoinCodeRef.current = null;
        setIsJoining(false);
        setJoinError(
          t.lbJoinTimeout(clean)
        );
      }
    }, 10000);
    realtimeClient.createOrJoinRoom({
      code: clean,
      user: {
        id: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        elo: currentUser.elo,
      },
      createIfMissing: false,
      authToken: getStoredAuthToken(),
      lang,
    });
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={modeTab === 'online' ? t.lobbyOnlineTitle : t.lobbyGMTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isStarting) {
          handleCloseModal();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 pointer-events-auto"
      style={{ backgroundColor: 'rgba(12, 8, 5, 0.9)' }}
      data-testid="room-lobby-modal"
    >
      <div className={`w-full max-w-2xl ${modeTab === 'online' && actionTab === 'create' ? 'lg:max-w-5xl' : ''} bg-wood-900 border border-wood-border rounded-3xl shadow-2xl max-h-[92dvh] [@media(max-height:450px)]:max-h-[97dvh] flex flex-col overflow-hidden`}>
        {/* Dedicated Header outside scroll body so it never clips tabs or content on 844×390 */}
        <div className="shrink-0 px-4 sm:px-6 [@media(max-height:450px)]:px-3 pt-4 sm:pt-5 [@media(max-height:450px)]:pt-2 pb-3 [@media(max-height:450px)]:pb-1.5 bg-wood-900 flex items-center justify-between border-b border-wood-border gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2.5 rounded-2xl bg-amber-500/15 border border-wood-border text-amber-400 shrink-0">
              {modeTab === 'online' ? <Globe className="w-5 h-5" /> : <Shield className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-amber-400">
                  {t.lobbyBadge}
                </span>
                {modeTab === 'online' && (
                  <span
                    data-testid="ws-connection-badge"
                    className={`px-1.5 py-0.5 rounded text-xs font-bold flex items-center gap-1 whitespace-nowrap ${
                      wsStatus === 'connected'
                        ? 'bg-emerald-950 border border-emerald-500/50 text-emerald-300'
                        : 'bg-wood-900 border border-wood-border text-parchment-200'
                    }`}
                  >
                    {wsStatus === 'connected' ? (
                      <Wifi className="w-2.5 h-2.5" />
                    ) : (
                      <WifiOff className="w-2.5 h-2.5" />
                    )}
                    <span>
                      {wsStatus === 'connected'
                        ? t.lbLiveServer
                        : t.lbConnecting}
                    </span>
                  </span>
                )}
              </div>
              <h3 className="sr-only">
                {modeTab === 'online' ? t.lobbyOnlineTitle : t.lobbyGMTitle}
              </h3>
            </div>
          </div>

          <button
            type="button"
            disabled={isStarting}
            onClick={handleCloseModal}
            className="p-2 rounded-xl bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-parchment-200 cursor-pointer shrink-0"
            aria-label={t.closeAria}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 [@media(max-height:450px)]:p-2.5 [@media(max-height:450px)]:pt-2.5 [@media(max-height:450px)]:pb-4 space-y-3.5 [@media(max-height:450px)]:space-y-2">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2 bg-wood-800/50 p-1 sm:p-1.5 rounded-2xl border border-wood-border">
          <button
            type="button"
            onClick={() => {
              sound.playCardFlip();
              if (modeTab === 'online') return;
              setModeTab('online');
              setActionTab('create');
              setCreatedRoomId(liveRoomRef.current?.code || preservedCodesRef.current.online);
              setJoinError('');
              setLobbyNotice('');
            }}
            className={`min-h-[44px] sm:min-h-[36px] py-2 px-2 sm:py-2.5 sm:px-3 rounded-xl text-xs sm:text-xs font-extrabold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap ${
              modeTab === 'online'
                ? 'bg-gold-400/15 border border-wood-border-active text-gold-400'
                : 'text-parchment-200 hover:text-parchment-100'
            }`}
          >
            <Globe className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">{t.tabOnline3DShort}</span>
            <span className="hidden sm:inline truncate">{t.tabOnline3D}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sound.playCardFlip();
              if (modeTab === 'gm') return;
              setModeTab('gm');
              setActionTab('create');
              setCreatedRoomId(preservedCodesRef.current.gm);
              setJoinError('');
              setLobbyNotice('');
              fetchOpenGMRooms();
            }}
            className={`min-h-[44px] sm:min-h-[36px] py-2 px-2 sm:py-2.5 sm:px-3 rounded-xl text-xs sm:text-xs font-extrabold flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap ${
              modeTab === 'gm'
                ? 'bg-gold-400/15 border border-wood-border-active text-gold-400'
                : 'text-parchment-200 hover:text-parchment-100'
            }`}
          >
            <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="sm:hidden">{t.lbGMToolShort}</span>
            <span className="hidden sm:inline truncate">{t.tabGMOffline}</span>
          </button>
        </div>

        {/* Action Sub-Tabs (Hidden when Guest is inside a joined room; replaced by Guest Status + Leave button) */}
        {isGuestInOnlineRoom ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-wood-border pb-3">
            <div
              data-testid="lobby-guest-readonly-badge"
              className="px-3 py-1.5 rounded-xl bg-sky-950/70 border border-sky-500/50 text-xs font-bold text-sky-200 flex items-center gap-1.5"
            >
              <Lock className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>
                {t.lbGuestReadonly}
              </span>
            </div>

            <button
              type="button"
              data-testid="lobby-leave-room-btn"
              onClick={handleLeaveJoinedRoom}
              className="px-3 py-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-xs font-bold text-parchment-100 flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.lbLeaveRoom}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-wood-border pb-3">
            {!(isInJoinedOnlineRoom && (!isHost || participants.length >= 2)) ? (
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                data-testid="lobby-subtab-create"
                onClick={() => {
                  sound.playCardFlip();
                  clearJoinTimeout();
                  pendingJoinCodeRef.current = null;
                  setIsJoining(false);
                  if (modeTab === 'online') {
                    setCreatedRoomId(liveRoomRef.current?.code || preservedCodesRef.current.online);
                  }
                  setActionTab('create');
                  setJoinError('');
                  setLobbyNotice('');
                }}
                className={`min-h-[44px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  actionTab === 'create'
                    ? 'bg-gold-400/15 border border-wood-border-active text-gold-400'
                    : 'bg-wood-900 border border-wood-border text-parchment-200 hover:text-parchment-100'
                }`}
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>{t.subTabCreate}</span>
              </button>

              <button
                type="button"
                data-testid="lobby-subtab-join"
                onClick={() => {
                  sound.playCardFlip();
                  // The auto-created empty room is useless once the host goes to join: drop it so it does not clutter the public list.
                  const room = liveRoomRef.current;
                  if (
                    modeTab === 'online' &&
                    room &&
                    room.code === autoCreatedCodeRef.current &&
                    room.hostId === currentUser.id &&
                    room.participants.length === 1
                  ) {
                    leaveActiveOnlineRoomIfAny();
                    setLiveRoom(null);
                    liveRoomRef.current = null;
                    const nextOnlineCode = generateRoomCode('ONL-');
                    preservedCodesRef.current.online = nextOnlineCode;
                    setCreatedRoomId(nextOnlineCode);
                  }
                  setActionTab('join');
                  setJoinError('');
                  setLobbyNotice('');
                  realtimeClient.requestRoomList();
                  fetchOpenGMRooms();
                }}
                className={`min-h-[44px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs sm:text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  actionTab === 'join'
                    ? 'bg-gold-400/15 border border-wood-border-active text-gold-400'
                    : 'bg-wood-900 border border-wood-border text-parchment-200 hover:text-parchment-100'
                }`}
              >
                <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>{t.subTabJoin}</span>
              </button>
            </div>
            ) : null}

            {isInJoinedOnlineRoom && isHost && actionTab === 'create' && (
              <div className="flex items-center gap-1.5">
                <span
                  data-testid="lobby-host-badge"
                  className="px-2.5 py-1 rounded-lg bg-amber-950/70 border border-wood-border text-xs font-bold text-amber-300 flex items-center gap-1"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>{t.lbRoomHost}</span>
                </span>
                <button
                  type="button"
                  data-testid="lobby-leave-room-btn"
                  disabled={isStarting}
                  onClick={handleLeaveJoinedRoom}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-wood-800 hover:bg-wood-700 disabled:opacity-40 border border-wood-border text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>{t.lbLeaveRoom}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* CREATE / ACTIVE ROOM LOBBY CONTENT */}
        {actionTab === 'create' ? (
          <div className={modeTab === 'online' ? 'grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-start' : 'space-y-3.5'}>
            {/* Room Code + Size Banner (online: two cards, code left / size right on desktop) */}
            <div className={modeTab === 'online' ? 'contents' : 'bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3'}>
              <div className={modeTab === 'online' ? 'bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 lg:col-start-1 lg:row-start-1' : undefined}>
                <span className="text-xs font-bold uppercase tracking-wider text-parchment-200 block">
                  {isGuestInOnlineRoom
                    ? t.lbJoinedRoomCode
                    : t.yourRoomCodeLabel}
                </span>
                <div className="flex items-center gap-2.5 mt-1">
                  <span
                    data-testid="lobby-room-code"
                    className="text-xl sm:text-2xl font-mono font-bold text-amber-300 tracking-widest"
                  >
                    {activeRoomCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="px-2.5 py-1 min-h-[44px] sm:min-h-[32px] rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t.copiedCode}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t.copyCode}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {isHost ? (
                <div className={modeTab === 'online' ? 'bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 lg:col-start-2 lg:row-start-1' : undefined}>
                  <span className="text-xs font-bold uppercase tracking-wider text-parchment-200 block mb-1">
                    {t.maxSeatsLabel(effectiveSize)}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[6, 8, 10, 12].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => handleChangeSize(cnt)}
                        className={`min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                          effectiveSize === cnt
                            ? 'bg-amber-500 text-wood-950 border-amber-400'
                            : 'bg-wood-900 text-parchment-200 border-wood-border'
                        }`}
                      >
                        {cnt}
                      </button>
                    ))}

                    <div className="flex items-center gap-1 bg-wood-900 border border-wood-border rounded-lg px-1.5 py-1">
                      <button
                        type="button"
                        data-testid="lobby-custom-size-dec"
                        disabled={effectiveSize <= Math.max(4, modeTab === 'online' ? humanCount : 4)}
                        onClick={() => handleChangeSize(latestSizeRef.current - 1)}
                        className="p-1 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center rounded bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-parchment-100 cursor-pointer"
                        aria-label={t.decreasePlayersAria}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <NumericDraftInput
                        min={modeTab === 'online' ? Math.max(4, humanCount) : 4}
                        max={20}
                        data-testid="lobby-custom-size-input"
                        aria-label={t.lbMaxSeats}
                        value={effectiveSize}
                        onCommit={handleChangeSize}
                        className="w-10 px-0 min-h-[44px] sm:min-h-0 text-center bg-wood-950 border border-wood-border rounded py-0.5 text-xs font-mono font-extrabold text-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        data-testid="lobby-custom-size-inc"
                        disabled={effectiveSize >= 20}
                        onClick={() => handleChangeSize(latestSizeRef.current + 1)}
                        className="p-1 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center rounded bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-parchment-100 cursor-pointer"
                        aria-label={t.increasePlayersAria}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="lobby-guest-room-settings-summary"
                  className="bg-wood-950/80 border border-wood-border rounded-xl px-3.5 py-2 text-right space-y-0.5 lg:col-start-2 lg:row-start-1"
                >
                  <div className="text-xs font-bold uppercase tracking-wider text-parchment-200">
                    {t.lbRoomHost}
                  </div>
                  <div className="text-xs font-extrabold text-amber-300">
                    {effectiveSize} {t.lbSeats} · <Moon className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{effectiveTimer.nightActionSec}s ({effectiveTimer.nightActionSec + WOLF_PACK_BONUS_SEC}s) · <Sun className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{effectiveTimer.dayDiscussSec}s · <Scale className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{effectiveTimer.dayVoteSec}s
                  </div>
                </div>
              )}
            </div>



            {modeTab === 'online' ? (
              <>
                <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 space-y-3 lg:col-start-1 lg:row-start-2 lg:row-span-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      data-testid="lobby-participant-summary"
                      className="text-xs font-bold text-parchment-100 flex flex-wrap items-center gap-1.5"
                    >
                      <Users className="w-4 h-4 text-rose-400" />
                      <span>{t.roomListHeader(participants.length, effectiveSize)}</span>
                      <span
                        data-testid="lobby-human-count"
                        className="px-2 py-0.5 rounded-md bg-emerald-950/90 border border-emerald-500/40 text-xs text-emerald-300"
                      >
                        {t.humanCountBadge(humanCount)}
                      </span>
                      {botCount > 0 && (
                        <span
                          data-testid="lobby-bot-count"
                          className="px-2 py-0.5 rounded-md bg-sky-950/90 border border-sky-500/40 text-xs text-sky-300"
                        >
                          {t.botCountBadge(botCount)}
                        </span>
                      )}
                    </div>

                    {isHost && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="lobby-add-bot-btn"
                          onClick={handleAddOneBot}
                          disabled={participants.length >= effectiveSize}
                          className="px-2.5 py-1 min-h-[44px] sm:min-h-[32px] rounded-lg bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-xs font-bold text-sky-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>{t.addOneBotBtn}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="lobby-fill-bots-btn"
                          onClick={handleFillRemainingWithBots}
                          disabled={participants.length >= effectiveSize}
                          className="px-2.5 py-1 min-h-[44px] sm:min-h-[32px] rounded-lg bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-xs font-bold text-amber-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t.fillBotsBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {!isHost && <p className="text-xs text-parchment-200">{t.lbRoomHost}</p>}

                  {connectTimedOut && isHostSyncing && (
                    <div
                      role="alert"
                      data-testid="lobby-connect-timeout-banner"
                      className="px-3 py-2.5 rounded-xl bg-rose-950/70 border border-rose-500/60 text-xs text-rose-200 font-semibold flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>
                        {t.lbConnectTimeout}
                      </span>
                      <button
                        type="button"
                        onClick={handleRetryOnlineConnect}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{t.lbRetry}</span>
                      </button>
                    </div>
                  )}

                  {lobbyNotice && (
                    <div className="px-3 py-2 rounded-xl bg-amber-950/60 border border-amber-500/50 text-xs text-parchment-100 font-semibold">
                      {lobbyNotice}
                    </div>
                  )}

                  {/* Real-time Synchronized Seats Grid */}
                  <div className="grid grid-cols-2 gap-2 auto-rows-fr" data-testid="lobby-seats-grid">
                    {Array.from({ length: effectiveSize }).map((_, i) => {
                      const peer = participants[i];
                      const isSelf = peer?.id === currentUser.id;
                      return (
                        <div
                          key={peer ? peer.id : `empty_${i}`}
                          data-testid={peer ? `lobby-seat-filled-${i + 1}` : `lobby-seat-empty-${i + 1}`}
                          className={`p-2 min-h-[60px] rounded-xl border text-xs flex items-center justify-between gap-1.5 ${
                            peer
                              ? peer.isBot
                                ? 'bg-wood-800/50 border-sky-500/40 text-parchment-100 font-bold'
                                : isSelf
                                ? 'bg-[#261b14] border-emerald-400 text-emerald-100 font-bold'
                                : 'bg-[#261b14] border-emerald-500/50 text-emerald-100 font-bold'
                              : 'bg-wood-950/60 border-wood-border/80 text-parchment-muted border-dashed'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-amber-400 font-mono text-xs shrink-0">
                              #{i + 1}
                            </span>
                            {peer ? (
                              <>
                                <span className="shrink-0">{peer.avatar}</span>
                                <div className="min-w-0">
                                  <div className="truncate text-xs leading-tight">
                                    {peer.name}
                                    {isSelf && (
                                      <span className="ml-1 text-xs text-amber-300">
                                        ({t.lbYou})
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs font-normal text-parchment-200">
                                    {peer.isHost
                                      ? t.hostRoleLabel
                                      : peer.isBot
                                      ? t.botRoleLabel
                                      : t.humanRoleLabel}
                                  </div>
                                </div>
                              </>
                            ) : (
                              <span className="truncate text-xs">{t.emptySeat}</span>
                            )}
                          </div>

                          {peer && !peer.isBot && !isSelf && renderQuickFriend?.(peer.id)}

                          {peer && isHost && !peer.isHost && (
                            <button
                              type="button"
                              onClick={() => handleKickParticipant(peer.id)}
                              aria-label={`Remove ${peer.name}`}
                              className="p-1 rounded-lg bg-rose-950/80 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 shrink-0 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick Invite Online Friends Strip */}
                  {onInviteFriend && onlineFriends.length > 0 && liveRoom && (
                    <div className="pt-2 border-t border-wood-border space-y-1.5">
                      <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                        {lang === 'vi'
                          ? `Mời bạn đang online (${onlineFriends.length})`
                          : `Invite Online Friends (${onlineFriends.length})`}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {onlineFriends.slice(0, 6).map((fr) => {
                          const alreadyInRoom = participants.some((p) => p.id === fr.userId);
                          const invited = Boolean(invitedFriendIds[fr.userId]);
                          return (
                            <button
                              key={fr.userId}
                              type="button"
                              disabled={alreadyInRoom || invited}
                              onClick={() => {
                                sound.playCardFlip();
                                onInviteFriend(fr.userId, liveRoom.code);
                                setInvitedFriendIds((prev) => ({ ...prev, [fr.userId]: true }));
                              }}
                              className="px-2.5 py-1 rounded-xl bg-emerald-950/70 hover:bg-emerald-900 disabled:opacity-45 border border-emerald-500/40 text-xs font-bold text-emerald-200 flex items-center gap-1.5 cursor-pointer"
                            >
                              <span>{fr.avatar}</span>
                              <span className="max-w-[90px] truncate">{fr.displayName}</span>
                              <span className="text-xs text-emerald-400">
                                {alreadyInRoom
                                  ? '✓'
                                  : invited
                                  ? lang === 'vi'
                                    ? 'Đã mời'
                                    : 'Sent'
                                  : `+ ${lang === 'vi' ? 'Mời' : 'Invite'}`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                </div>

            {liveRoom && (
              <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 lg:col-start-2 lg:row-start-2">
              <div data-testid="room-map-picker" className="mb-3 space-y-1.5">
                <div className="text-xs font-bold text-parchment-100">{lang === 'vi' ? 'Bản đồ' : 'Map'}</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_MAP_BIOMES.map((b) => (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={liveBiome === b}
                      disabled={!isHost}
                      data-testid={`room-map-${b}`}
                      data-compact-touch
                      onClick={() => realtimeClient.updateConfig(liveRoom.code, currentUser.id, { mapBiome: b })}
                      className={`px-2 py-1 rounded-lg border text-xs font-semibold cursor-pointer disabled:cursor-default ${
                        liveBiome === b ? 'bg-wood-800 border-gold-400 text-parchment-100' : 'bg-wood-950 border-wood-border text-parchment-muted opacity-70'
                      }`}
                    >
                      {AGROU_BIOMES[b].icon} {AGROU_BIOMES[b].name[lang]}
                    </button>
                  ))}
                </div>
              </div>
              <RolePoolPicker
                value={liveRoom.rolePool}
                playerCount={liveRoom.villageSize}
                disabled={!isHost}
                lang={lang}
                // Server maps the full role list back to "all" (undefined); an empty list would mean werewolf+villager only.
                onChange={(p) => realtimeClient.updateConfig(liveRoom.code, currentUser.id, { rolePool: p ?? ALL_ROLE_IDS })}
              />
              </div>
            )}

                  {/* Host-Only Phase Timers (Guests never see editable controls) */}
                  {onChangeTimerConfig && isHost && (
                    <div
                      data-testid="lobby-host-timer-controls"
                      className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 sm:p-4 lg:col-start-2 lg:row-start-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between flex-wrap gap-1">
                          <span className="text-xs font-extrabold text-amber-300">
                            <Timer className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbPhaseTimers}
                          </span>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { id: 'fast', label: t.lbTimerFast, Icon: Zap, cfg: { ...timerConfig, nightActionSec: 15, botStepSec: 3, dayDiscussSec: 25, dayVoteSec: 15 } },
                                { id: 'standard', label: t.lbTimerStandard, Icon: Scale, cfg: DEFAULT_TIMER_CONFIG },
                                { id: 'relaxed', label: t.lbTimerRelaxed, Icon: Turtle, cfg: { ...timerConfig, nightActionSec: 45, botStepSec: 6, dayDiscussSec: 75, dayVoteSec: 45 } },
                              ] as const
                            ).map((p) => {
                              const active =
                                effectiveTimer.nightActionSec === p.cfg.nightActionSec &&
                                effectiveTimer.dayDiscussSec === p.cfg.dayDiscussSec &&
                                effectiveTimer.dayVoteSec === p.cfg.dayVoteSec;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  data-testid={`lobby-timer-preset-${p.id}`}
                                  aria-pressed={active}
                                  onClick={() => handleChangeTimers(p.cfg)}
                                  className={`px-2 py-1 min-h-[44px] sm:min-h-[32px] rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                                    active
                                      ? 'bg-gold-400/15 border-wood-border-active text-gold-400'
                                      : 'bg-wood-800 border-wood-border text-parchment-200 hover:text-parchment-100'
                                  }`}
                                >
                                  <p.Icon className="w-3.5 h-3.5" aria-hidden />
                                  {p.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                          <label className="flex items-center justify-between gap-1 bg-wood-900 border border-wood-border rounded-lg pl-1.5 pr-3 py-1">
                            <span className="text-parchment-200 font-semibold whitespace-nowrap">
                              <Moon className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbTimerNight}
                            </span>
                            <span className="inline-flex items-center gap-0.5"><NumericDraftInput
                              min={15}
                              max={120}
                              value={effectiveTimer.nightActionSec}
                              onCommit={(v) =>
                                handleChangeTimers({
                                  ...timerConfig,
                                  ...effectiveTimer,
                                  nightActionSec: v,
                                })
                              }
                              className="w-12 text-center bg-wood-950 border border-wood-border rounded py-0.5 font-mono font-bold text-amber-300"
                            /><span className="text-parchment-200">s</span></span>
                          </label>
                          <label className="flex items-center justify-between gap-1 bg-wood-900 border border-wood-border rounded-lg pl-1.5 pr-3 py-1">
                            <span className="text-parchment-200 font-semibold whitespace-nowrap">
                              <Sun className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbTimerDebate}
                            </span>
                            <span className="inline-flex items-center gap-0.5"><NumericDraftInput
                              min={20}
                              max={300}
                              value={effectiveTimer.dayDiscussSec}
                              onCommit={(v) =>
                                handleChangeTimers({
                                  ...timerConfig,
                                  ...effectiveTimer,
                                  dayDiscussSec: v,
                                })
                              }
                              className="w-12 text-center bg-wood-950 border border-wood-border rounded py-0.5 font-mono font-bold text-amber-300"
                            /><span className="text-parchment-200">s</span></span>
                          </label>
                          <label className="flex items-center justify-between gap-1 bg-wood-900 border border-wood-border rounded-lg pl-1.5 pr-3 py-1">
                            <span className="text-parchment-200 font-semibold whitespace-nowrap">
                              <Scale className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbTimerVote}
                            </span>
                            <span className="inline-flex items-center gap-0.5"><NumericDraftInput
                              min={15}
                              max={180}
                              value={effectiveTimer.dayVoteSec}
                              onCommit={(v) =>
                                handleChangeTimers({
                                  ...timerConfig,
                                  ...effectiveTimer,
                                  dayVoteSec: v,
                                })
                              }
                              className="w-12 text-center bg-wood-950 border border-wood-border rounded py-0.5 font-mono font-bold text-amber-300"
                            /><span className="text-parchment-200">s</span></span>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                {footerEl && createPortal(
                <button
                  type="button"
                  data-cta
                  data-testid="lobby-start-online-btn"
                  disabled={!isHost || isHostSyncing || isStarting}
                  onClick={handleStartOnlineClick}
                  className={`w-full min-h-[44px] [@media(max-height:450px)]:min-h-[36px] py-3.5 [@media(max-height:450px)]:py-2 rounded-2xl font-bold text-sm shadow-xl flex items-center justify-center gap-2 ${
                    isHost && !isHostSyncing && !isStarting
                      ? 'bg-ember-600 hover:bg-ember-500 text-parchment-100 cursor-pointer'
                      : 'bg-wood-800 text-parchment-200 border border-wood-border cursor-not-allowed'
                  }`}
                >
                  {isHost && !isHostSyncing && !isStarting ? (
                    <Play className="w-4 h-4 fill-white" />
                  ) : isHostSyncing || isStarting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                  <span>
                    {isStarting
                      ? t.lbStarting
                      : isHostSyncing
                      ? t.lbSyncingRoom
                      : isHost
                      ? t.startOnlineMatchBtn(participants.length, effectiveSize)
                      : t.lbWaitingHostStart}
                  </span>
                </button>,
                footerEl
                )}
              </>
            ) : (
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="lobby-gm-virtual-deck-btn"
                    onClick={() => {
                      sound.playCardFlip();
                      setGmDeckMode('virtual_deck');
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      gmDeckMode === 'virtual_deck'
                        ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                        : 'bg-wood-800/50 border-wood-border text-parchment-200 hover:text-parchment-100'
                    }`}
                  >
                    <div className="text-xs font-bold">
                      <Smartphone className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbNoPhysicalDeck}
                    </div>
                    <p className="text-xs text-parchment-200 mt-1 leading-relaxed">
                      {t.lbNoPhysicalDeckDesc}
                    </p>
                  </button>

                  <button
                    type="button"
                    data-testid="lobby-gm-physical-cards-btn"
                    onClick={() => {
                      sound.playCardFlip();
                      setGmDeckMode('physical_cards');
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                      gmDeckMode === 'physical_cards'
                        ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                        : 'bg-wood-800/50 border-wood-border text-parchment-200 hover:text-parchment-100'
                    }`}
                  >
                    <div className="text-xs font-bold">
                      <Layers className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{t.lbHavePhysicalDeck}
                    </div>
                    <p className="text-xs text-parchment-200 mt-1 leading-relaxed">
                      {t.lbHavePhysicalDeckDesc}
                    </p>
                  </button>
                </div>

                <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 text-xs text-parchment-200 space-y-1.5 leading-relaxed">
                  <p className="font-bold text-amber-300">
                    {t.lbCompanionTitle}
                  </p>
                  <p>
                    {t.lbCompanionStep1(createdRoomId)}
                  </p>
                  <p>
                    {t.lbCompanionStep2(createdRoomId)}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="lobby-open-gm-panel-btn"
                  onClick={() => onLaunchGMHost(createdRoomId, villageSize, gmDeckMode)}
                  className="w-full min-h-[44px] py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-wood-950 font-extrabold text-xs sm:text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Shield className="w-4 h-4" />
                  <span>{t.openGMPanelBtn(createdRoomId)}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          /* JOIN EXISTING ROOM */
          <div className="space-y-4">
            <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-4 space-y-3">
              <label
                htmlFor="lobby-join-code-input"
                className="text-xs font-bold text-amber-300 block"
              >
                {t.enterRoomCodeLabel}
              </label>
              <input
                id="lobby-join-code-input"
                data-testid="lobby-join-code-input"
                type="text"
                value={joinCodeInput}
                onChange={(e) => {
                  setJoinCodeInput(e.target.value.toUpperCase());
                  setJoinError('');
                }}
                onKeyDown={(e) => e.key === 'Enter' && !isJoining && handleJoinRoomSubmit()}
                placeholder={modeTab === 'online' ? 'ONL-4829' : 'GM-7391'}
                className="w-full bg-wood-950 border-2 border-wood-border focus:border-amber-400 rounded-xl px-4 py-3 text-base font-mono font-extrabold text-parchment-100 uppercase tracking-widest focus:outline-none"
              />
              {joinError && (
                <p role="alert" data-testid="lobby-join-error" className="text-xs text-rose-400 font-semibold">
                  {joinError}
                </p>
              )}
            </div>

            {modeTab === 'online' ? (
              <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-parchment-200">
                    {t.lbOpenOnlineRooms}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      realtimeClient.requestRoomList();
                      fetchOpenOnlineRooms();
                    }}
                    className="px-2 py-1 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-bold text-sky-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t.lbRefresh}</span>
                  </button>
                </div>

                {openRooms.length === 0 ? (
                  <p className="text-xs text-parchment-muted py-2 text-center">
                    {t.lbNoOpenRooms}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto" data-testid="lobby-open-rooms-list">
                    {openRooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between bg-wood-900 border border-wood-border rounded-xl px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-amber-300">{r.code}</span>
                          <span className="text-parchment-200 ml-2">
                            {r.hostName} · {r.playerCount}/{r.villageSize}
                            {r.status === 'in_match' && (
                              <span className="ml-1.5 text-rose-400 font-bold">
                                ({t.lbInMatch})
                              </span>
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isJoining || r.status === 'in_match'}
                          onClick={() => handleJoinRoomSubmit(r.code)}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                        >
                          {t.lbJoin}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-wood-800/50 border border-wood-border rounded-2xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-parchment-200">
                    {t.lbOpenGMRooms}
                  </span>
                  <button
                    type="button"
                    onClick={fetchOpenGMRooms}
                    className="px-2 py-1 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-bold text-amber-300 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t.lbRefresh}</span>
                  </button>
                </div>

                {openGMRooms.length === 0 ? (
                  <p className="text-xs text-parchment-muted py-2 text-center">
                    {t.lbNoGMRooms}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto" data-testid="lobby-open-gm-rooms-list">
                    {openGMRooms.map((r) => (
                      <div
                        key={r.code}
                        className="flex items-center justify-between bg-wood-900 border border-wood-border rounded-xl px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-bold text-amber-300">{r.code}</span>
                          <span className="text-parchment-200 ml-2">
                            {r.deckMode === 'physical_cards'
                              ? t.lbPhysical
                              : t.lbVirtual}{' '}
                            · {r.claimedCount}/{r.playerCount}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isJoining}
                          onClick={() => handleJoinRoomSubmit(r.code)}
                          className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-wood-950 font-bold text-xs cursor-pointer"
                        >
                          {t.lbJoin}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              data-testid="lobby-join-submit-btn"
              disabled={isJoining}
              onClick={() => handleJoinRoomSubmit()}
              className="w-full min-h-[44px] py-3.5 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-wood-950 font-extrabold text-xs sm:text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer"
            >
              {modeTab === 'online' ? (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>
                    {isJoining
                      ? t.lbJoining
                      : t.joinOnlineBtn}
                  </span>
                </>
              ) : (
                <>
                  <Smartphone className="w-4 h-4" />
                  <span>
                    {isJoining
                      ? t.lbChecking
                      : t.joinGMCardBtn}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
        </div>
        <div ref={setFooterEl} className="shrink-0 bg-[#18110d] border-t border-[rgba(232,188,128,0.16)] px-4 sm:px-6 [@media(max-height:450px)]:px-3 py-3 [@media(max-height:450px)]:py-1.5 empty:hidden" />
      </div>
    </div>
  );
};

