import RolePoolPicker from './RolePoolPicker';
import { fitName, longestWord } from './RoleRevealRoster';
import { ALL_ROLE_IDS } from '../game/rules';
import React, { useState, useEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import { currentToken } from '../utils/account';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useBack } from '../hooks/useBack';
import {
  Plus,
  LogOut,
  Check,
  Smartphone,
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Layers,
  Share2,
  X,
  Bot,
  Minus,
  WifiOff,
  RefreshCw,
  Crown,
  LogIn,
  Settings,
  Lock,
  Hourglass,
} from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { AGROU_BIOMES, ALL_MAP_BIOMES, isValidMapBiome, type AgrouMapBiome } from '../game/agrouMechanics';
import { CustomTimerConfig, DEFAULT_TIMER_CONFIG, WOLF_PACK_BONUS_SEC } from '../game/autoGM';
import { UI_TEXT } from '../utils/i18n';
import { sound } from '../utils/sound';
import { MENU_TEXT } from '../utils/i18nMenu';
import { joinLink } from '../utils/joinLink';
import { fullRoomsLast, isFullRoom } from '../utils/openRooms';
import { BiomeThumbSvg } from './BiomeThumbSvg';
import type { PuppetCosmetics } from './village3d/puppet/puppetSpec';
import { PlayerPortrait } from './PlayerPortrait';
import { LobbyTalk } from './LobbyTalk';
import { Button, IconButton } from './ui/Button';
import { ScrollCue } from './ui/ScrollCue';
import { Tabs } from './menu/Tabs';
import { Sheet } from './ui/Sheet';
import { FactionSeal } from './art/FactionSeal';
import { isLinkErrorText, realtimeClient } from '../utils/realtimeClient';
import { serverText } from '../utils/serverText';
import type {
  OpenRoomSummary,
  RealtimeChatMessage,
  RealtimeRoomState,
  RealtimeTimerConfig,
} from '../server/realtimeRooms';
import type { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import type { GMDeckMode, GMRoomSummary } from '../server/gmRooms';
import { GM_PICK_KEY, gmRoomOwner, isFullGmRoom } from '../utils/gmTable';
import type { FriendWithPresence } from '../server/socialStore';

export interface LobbyParticipant {
  id: string;
  name: string;
  avatar: string;
  isBot: boolean;
  isHost?: boolean;
  hat?: string;
  cloakColor?: number;
  /** Seat held for someone whose connection is gone. */
  away?: boolean;
  /** Still on the last match's result screen. */
  reviewing?: boolean;
}

interface RoomLobbyModalProps {
  isOpen: boolean;
  lang: Language;
  initialMode: 'online' | 'gm';
  initialJoinCode?: string | null;
  onlineFriends?: FriendWithPresence[];
  renderQuickFriend?: (userId: string) => React.ReactNode;
  onInviteFriend?: (friendUserId: string, roomCode: string) => void | Promise<boolean>;
  /** Reports the joined Online lobby code (null when none) so App can advertise it in presence. */
  /** The waiting room we hold a seat in (also while the modal is folded), with its "2/8". */
  onLiveRoomCodeChange?: (code: string | null, seats?: string) => void;
  /** The player gave their seat up from here. */
  onLeaveRoom?: () => void;
  /** Room to take the seat back in after a page reload (equals initialJoinCode then). */
  restoreRoomCode?: string | null;
  /** A new value each time the app asks for the lobby: the same code asked twice must be joined twice. */
  openRequest?: object;
  /** A seat we held is gone: a reload restore refused, or kicked / closed while the modal was folded. */
  onRestoreFailed?: (why: 'kicked' | 'closed', reason?: string) => void;
  /** Host's own Title-screen map: used only when CREATING a room; the room's map then wins for everyone. */
  mapBiome?: AgrouMapBiome;
  /** Reports the joined room's server-side map so the 3D scene matches the host. */
  onRoomBiomeChange?: (biome: AgrouMapBiome, rolePool: RoleId[] | undefined) => void;
  avatarConfig?: { hat?: string; cloakColor?: number };
  currentUser: { id: string; name: string; avatar: string; elo: number };
  villageSize: number;
  timerConfig?: CustomTimerConfig;
  onChangeTimerConfig?: (next: CustomTimerConfig) => void;
  onChangeVillageSize: (size: number) => void;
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
  /** Voice for the lobby after a match (App owns the mic). */
  talk?: { micOn: boolean; onToggleMic: () => void };
}

function generateRoomCode(prefix: 'ONL-' | 'GM-'): string {
  return prefix + Math.floor(1000 + Math.random() * 9000);
}

const LABEL = 'block text-body font-bold mb-1';
// Phones held sideways: the waiting room is a side panel so the village stays in view (min-width skips a squashed portrait).
const SIDEWAYS = '(orientation: landscape) and (max-height: 500px) and (min-width: 560px) and (max-width: 1023px)';
/**
 * Which away seats have been gone for 10 s: brief blips are not worth a mark. Kept in the panel, not the
 * seat, so turning the phone (which rebuilds the grid) does not start the wait over.
 */
function useLateAway(ids: string[]) {
  const since = useRef(new Map<string, number>());
  const [, rerender] = useState(0);
  useEffect(() => {
    const now = Date.now();
    for (const id of since.current.keys()) if (!ids.includes(id)) since.current.delete(id);
    for (const id of ids) if (!since.current.has(id)) since.current.set(id, now);
    const waits = [...since.current.values()].map((t) => t + 10_000 - now).filter((ms) => ms > 0);
    if (!waits.length) return;
    const timer = window.setTimeout(() => rerender((n) => n + 1), Math.min(...waits));
    return () => window.clearTimeout(timer);
  });
  return (id: string) => Date.now() - (since.current.get(id) ?? Date.now()) >= 10_000;
}
/** The in-match mark (SeatTile). It follows the portrait in the column and is pulled up over its foot, taking no height. */
const AwayMark = ({ label, className }: { label: string; className: string }) => (
  <span role="img" aria-label={label} title={label} data-testid="lobby-seat-away" className={`pointer-events-none relative z-[5] shrink-0 grid place-items-center rounded-full border-2 border-ivory bg-son text-ivory ${className}`}>
    <WifiOff width="62%" height="62%" strokeWidth={3} aria-hidden />
  </span>
);
/** Same spot as AwayMark: this player has not come back from the result screen yet. */
const ReviewMark = ({ label, className }: { label: string; className: string }) => (
  <span role="img" aria-label={label} title={label} data-testid="lobby-seat-reviewing" className={`pointer-events-none relative z-[5] shrink-0 grid place-items-center rounded-full border-2 border-ink bg-hoe text-ink ${className}`}>
    <Hourglass width="62%" height="62%" strokeWidth={3} aria-hidden />
  </span>
);
const subscribeSideways = (onChange: () => void) => {
  const query = window.matchMedia?.(SIDEWAYS);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};
const useSideways = () => useSyncExternalStore(subscribeSideways, () => Boolean(window.matchMedia?.(SIDEWAYS).matches), () => false);
const NUMBER = 'bg-bg border-2 border-fg-muted rounded-cut text-center text-base font-bold text-fg [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

const getStoredAuthToken = (): string | undefined => currentToken() || undefined;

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
  onLeaveRoom,
  restoreRoomCode,
  openRequest,
  onRestoreFailed,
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
  talk,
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
  const [connectTimedOut, setConnectTimedOut] = useState<boolean>(false);
  const [quotaNote, setQuotaNote] = useState<string | null>(null);
  const [gameClosed, setGameClosed] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    let stale = false;
    fetch('/api/status')
      .then((r) => r.json())
      .then((d) => !stale && setGameClosed(d?.closed === true))
      .catch(() => {}); // the server still refuses the join itself
    return () => {
      stale = true;
    };
  }, [isOpen]);
  const [armedSeat, setArmedSeat] = useState<string | null>(null);
  const sideways = useSideways();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [invitedFriendIds, setInvitedFriendIds] = useState<Record<string, boolean>>({});
  const [inviteFailed, setInviteFailed] = useState(false);
  // Lines the server never took stay in the after-match talk, marked, until sent again.
  const talkSentRef = useRef(new Map<string, { code: string; message: RealtimeChatMessage }>());
  const [talkUnsent, setTalkUnsent] = useState<RealtimeChatMessage[]>([]);
  const sendTalk = (code: string, message: RealtimeChatMessage) => {
    talkSentRef.current.set(message.id, { code, message });
    setTalkUnsent((prev) => prev.filter((x) => x.id !== message.id));
    realtimeClient.sendChat(code, message);
  };
  // "Invited" lasts 30s, or until that friend has been in the room and left.
  const inviteTimersRef = useRef(new Map<string, number>());
  const forgetInvite = useCallback((id: string) => {
    window.clearTimeout(inviteTimersRef.current.get(id));
    inviteTimersRef.current.delete(id);
    setInvitedFriendIds((prev) => (prev[id] ? { ...prev, [id]: false } : prev));
  }, []);
  const markInvited = (id: string) => {
    window.clearTimeout(inviteTimersRef.current.get(id));
    inviteTimersRef.current.set(id, window.setTimeout(() => forgetInvite(id), 30_000));
    setInvitedFriendIds((prev) => ({ ...prev, [id]: true }));
  };
  useEffect(() => () => inviteTimersRef.current.forEach((t) => window.clearTimeout(t)), []);
  const presentIdsRef = useRef<string[]>([]);
  const presentKey = liveRoom?.participants.map((p) => p.id).join(',') ?? '';
  useEffect(() => {
    const present = presentKey.split(',').filter(Boolean);
    presentIdsRef.current.filter((id) => !present.includes(id)).forEach(forgetInvite);
    presentIdsRef.current = present;
  }, [presentKey, forgetInvite]);

  const launchedRef = useRef(false);
  const restoringRef = useRef(restoreRoomCode || null);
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
  const liveSeats = liveWaitingCode ? `${liveRoom!.participants.length}/${liveRoom!.villageSize}` : undefined;
  useEffect(() => {
    onLiveRoomCodeChange?.(liveWaitingCode, liveSeats);
    return () => onLiveRoomCodeChange?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveWaitingCode, liveSeats]);
  // Folding the modal keeps the seat, so it keeps listening to that room (BUG-26).
  // A chair asked for but not heard of yet counts: folded before the answer, the lobby would never learn it has one.
  const unheard = !liveRoom && !launchedRef.current && Boolean(autoCreatedCodeRef.current || restoringRef.current);
  const listening = isOpen || Boolean(liveWaitingCode) || unheard;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const onSeatLostRef = useRef(onRestoreFailed);
  onSeatLostRef.current = onRestoreFailed;
  const langRef = useRef(lang);
  langRef.current = lang;
  const liveBiome: AgrouMapBiome = isValidMapBiome(liveRoom?.mapBiome) ? liveRoom.mapBiome : 'san_dinh';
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

  /** Stop waiting for a join-by-code: the client must not send it (again) once the screen has given up. */
  const abandonPendingJoin = useCallback(() => {
    const code = pendingJoinCodeRef.current;
    pendingJoinCodeRef.current = null;
    clearJoinTimeout();
    setIsJoining(false);
    // A reload restore holds its seat already and keeps retrying on its own.
    if (code && code !== restoringRef.current) realtimeClient.withdrawJoin(code);
  }, [clearJoinTimeout]);

  const armJoinTimeout = (code: string) => {
    clearJoinTimeout();
    joinTimeoutRef.current = window.setTimeout(() => {
      if (pendingJoinCodeRef.current !== code) return;
      abandonPendingJoin();
      setJoinError(t.lbJoinTimeout(code));
    }, 10000);
  };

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
  // Same as the close button: fold the room, keep the seat.
  useBack(isOpen, () => {
    if (isStarting) return;
    abandonPendingJoin();
    onClose();
  }, true);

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
    setInviteFailed(false);
    const cleanJoin = initialJoinCode?.trim().toUpperCase() || '';
    // A restore given up before the server answered must not claim a later refusal as its own.
    if (restoringRef.current !== cleanJoin) restoringRef.current = null;
    if (cleanJoin) {
      setSettingsOpen(false); // the old room's rules sheet would cover the one being joined
      setModeTab('online');
      modeTabRef.current = 'online';
      setActionTab('join');
      setJoinCodeInput(cleanJoin);
      setJoinError('');
      setLobbyNotice('');
      pendingJoinCodeRef.current = cleanJoin;
      setIsJoining(true);
      if (restoringRef.current !== cleanJoin) armJoinTimeout(cleanJoin);
      realtimeClient.createOrJoinRoom({
        code: cleanJoin,
        user: {
          id: currentUser.id,
          name: currentUser.name,
          avatar: currentUser.avatar,
          elo: currentUser.elo,
        },
        createIfMissing: false,
        ...(restoringRef.current === cleanJoin ? { isReconnect: true } : {}),
        authToken: getStoredAuthToken(),
        avatarConfig,
        lang,
      });
    } else {
      // Back to a folded seat: ask again, so a start we never heard about takes us into the match.
      const held = liveRoomRef.current;
      if (initialMode === 'online' && held?.status === 'waiting') {
        realtimeClient.createOrJoinRoom({
          code: held.code,
          user: { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar, elo: currentUser.elo },
          createIfMissing: false,
          isReconnect: true,
          authToken: getStoredAuthToken(),
          avatarConfig,
          lang,
        });
        realtimeClient.requestRoomList();
      }
      setModeTab(initialMode);
      modeTabRef.current = initialMode;
      if (held?.status === 'waiting' && initialMode === 'online') setActionTab('create');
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
    openRequest,
    fetchOpenOnlineRooms,
    fetchOpenGMRooms,
    clearStartTimeout,
    currentUser.id,
    currentUser.name,
    currentUser.avatar,
    currentUser.elo,
    lang,
  ]);

  // Subscribe to real WebSocket/HTTP room events while modal is open or holds a seat
  useEffect(() => {
    if (!listening) return;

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
      sound.playPhaseMo();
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
      // The seat is a match now: stop listening, the match screen owns the room.
      setLiveRoom(null);
      liveRoomRef.current = null;
    };

    const unsubStatus = realtimeClient.subscribeStatus(setWsStatus);
    setQuotaNote(realtimeClient.quotaNotice());
    const unsubEvents = realtimeClient.subscribe((evt) => {
      setQuotaNote(realtimeClient.quotaNotice());
      // Reload restore that the server refuses for good: back to the title with one line of why.
      const restoring = restoringRef.current;
      if (restoring) {
        if (evt.type === 'room:state' && evt.room.code === restoring) {
          restoringRef.current = null;
        } else if (
          evt.type === 'room:closed' ||
          (evt.type === 'room:kicked' && evt.targetId === currentUser.id) ||
          (evt.type === 'error' && evt.code === 'JOIN_REJECTED')
        ) {
          restoringRef.current = null;
          clearJoinTimeout();
          realtimeClient.leaveRoom(restoring, currentUser.id);
          onRestoreFailed?.(
            evt.type === 'room:kicked' ? 'kicked' : 'closed',
            evt.type === 'error' && evt.lapsed ? MENU_TEXT[lang].seatExpired(restoring) : undefined
          );
          return;
        }
      }
      // A held seat the server no longer honours (it started or closed while we were away).
      if (evt.type === 'error' && evt.code === 'JOIN_REJECTED' && liveRoomRef.current && !pendingJoinCodeRef.current) {
        const lost = liveRoomRef.current.code;
        setLiveRoom(null);
        liveRoomRef.current = null;
        onSeatLostRef.current?.('closed', MENU_TEXT[langRef.current].seatExpired(lost));
        return;
      }
      if (evt.type === 'room:list') {
        setOpenRooms(evt.rooms);
      } else if (evt.type === 'gm:room_list') {
        setOpenGMRooms(evt.rooms);
      } else if (evt.type === 'room:state') {
        setGameClosed(false);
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
        // Not when the client goes back to the same room after a refused code: that message stays readable.
        if (prevRoom?.code !== evt.room.code) setJoinError('');
        // The room answers again: a "connection failed" line from before is no longer true.
        setJoinError((line) => (isLinkErrorText(line) ? '' : line));
        setLobbyNotice((line) => (isLinkErrorText(line) ? '' : line));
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
      } else if (evt.type === 'room:chat' && evt.code === liveRoomRef.current?.code) {
        setLiveRoom((room) =>
          room && !room.chatMessages.some((x) => x.id === evt.message.id) ? { ...room, chatMessages: [...room.chatMessages, evt.message] } : room
        );
      } else if (evt.type === 'room:host_changed') {
        if (evt.newHostId === currentUser.id) {
          isJoinedGuestRoomRef.current = false;
          sound.playPhaseMo();
          setLobbyNotice(
            lang === 'vi'
              ? `Chủ phòng cũ (${evt.previousHostName}) ${evt.reason === 'afk' ? 'treo máy quá lâu' : 'đã rời đi'} — Bạn vừa trở thành Chủ phòng mới!`
              : `Previous host (${evt.previousHostName}) ${evt.reason === 'afk' ? 'went AFK' : 'left'} — You are now the Room Host!`
          );
        } else {
          setLobbyNotice(
            lang === 'vi'
              ? `${evt.newHostName} vừa trở thành Chủ phòng mới.`
              : `${evt.newHostName} is now the new Room Host.`
          );
        }
      } else if (evt.type === 'room:closed') {
        const held = liveRoomRef.current?.code === evt.code;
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
        // A room we held a seat in is gone: home with the reason, not a waiting screen for nothing.
        if (held || !isOpenRef.current) onSeatLostRef.current?.('closed', evt.reason);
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
        if (!isOpenRef.current) onSeatLostRef.current?.('kicked', evt.reason);
      } else if (evt.type === 'room:match_started' && !launchedRef.current) {
        launchRoomMatch(evt.room);
      } else if (
        evt.type === 'room:match_state' &&
        !launchedRef.current &&
        liveRoomRef.current &&
        liveRoomRef.current.code === evt.code
      ) {
        launchRoomMatch(liveRoomRef.current, evt.view, evt.serverNow);
      } else if (evt.type === 'error' && evt.chatId) {
        // A refused line, not a lobby failure: nothing being joined or started is affected.
        const line = talkSentRef.current.get(evt.chatId)?.message;
        if (line) setTalkUnsent((prev) => [...prev.filter((x) => x.id !== line.id), line]);
      } else if (evt.type === 'error' && evt.codeTaken && !pendingJoinCodeRef.current && actionTabRef.current === 'create') {
        // The code drawn for a new room is somebody's private room: draw another.
        clearJoinTimeout();
        setCreatedRoomId(generateRoomCode('ONL-'));
      } else if (evt.type === 'error' && evt.code === 'GAME_CLOSED' && !liveRoomRef.current) {
        // The panel says it in its own line.
        clearJoinTimeout();
        if (pendingJoinCodeRef.current) abandonPendingJoin();
        setGameClosed(true);
      } else if (evt.type === 'error') {
        clearJoinTimeout();
        clearStartTimeout();
        setIsStarting(false);
        const wasJoining = Boolean(pendingJoinCodeRef.current);
        if (wasJoining) abandonPendingJoin();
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
    listening,
    currentUser.id,
    fetchOpenOnlineRooms,
    fetchOpenGMRooms,
    clearJoinTimeout,
    clearStartTimeout,
  ]);

  // Signed in while holding a guest seat (the lobby folded, or closed and reopened): join again so the server hands
  // that seat to the account. The effect below would not: it sees a room hosted by somebody else.
  const seatUserIdRef = useRef(currentUser.id);
  useEffect(() => {
    const held = seatUserIdRef.current;
    seatUserIdRef.current = currentUser.id;
    const room = liveRoomRef.current;
    if (!held.startsWith('usr_') || !currentUser.id.startsWith('acc_') || !room?.participants.some((p) => p.id === held)) return;
    realtimeClient.createOrJoinRoom({
      code: room.code,
      user: { id: currentUser.id, name: currentUser.name, avatar: currentUser.avatar, elo: currentUser.elo },
      createIfMissing: false,
      authToken: getStoredAuthToken(),
      avatarConfig,
      lang,
    });
  }, [currentUser.id]);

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
        abandonPendingJoin();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isStarting, abandonPendingJoin, onClose]);

  // Latest requested size, so rapid +/- clicks accumulate instead of reusing a stale render value.
  // (Declared before the early return below to keep hook order stable.)
  const latestSizeRef = useRef(villageSize);

  const isLateAway = useLateAway((liveRoom?.participants ?? []).filter((p) => p.connected === false && !p.isBot).map((p) => p.id));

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

  // Gave up waiting for the server: the error and its retry stand alone, with no code, seats or spinner beside them.
  const stuck = connectTimedOut && isHostSyncing && actionTab !== 'join' && !(gameClosed || quotaNote);

  const activeRoomCode = modeTab === 'online' ? liveRoom?.code || createdRoomId : createdRoomId;
  const participants: LobbyParticipant[] = liveRoom
    ? liveRoom.participants.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: Boolean(p.isBot),
        isHost: p.isHost,
        hat: p.hat,
        cloakColor: p.cloakColor,
        away: p.connected === false && !p.isBot,
        reviewing: liveRoom.reviewing?.includes(p.id),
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
  const backCount = liveRoom?.reviewing ? MENU_TEXT[lang].backCount(humanCount - participants.filter((p) => p.reviewing).length, humanCount) : null;

  const leaveActiveOnlineRoomIfAny = () => {
    abandonPendingJoin();
    clearStartTimeout();
    const activeCode = liveRoomRef.current?.code || autoCreatedCodeRef.current;
    if (activeCode && !launchedRef.current) {
      realtimeClient.leaveRoom(activeCode, currentUser.id);
      onLeaveRoom?.();
    }
    autoCreatedCodeRef.current = null;
    isJoinedGuestRoomRef.current = false;
    setIsStarting(false);
    setLiveRoom(null);
    liveRoomRef.current = null;
  };

  // BUG-26: Closing the modal preserves the active/created room code unless user clicks "Rời phòng"
  const handleCloseModal = () => {
    if (isStarting) return;
    abandonPendingJoin();
    onClose();
  };

  const handleRetryOnlineConnect = () => {
    sound.playCardFlip();
    setConnectTimedOut(false);
    // each try has its own ten seconds, or a second failure shows a room that is not there
    if (connectTimeoutRef.current !== null) window.clearTimeout(connectTimeoutRef.current);
    connectTimeoutRef.current = window.setTimeout(() => !liveRoomRef.current && setConnectTimedOut(true), 10000);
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

  // Both show before the server's room arrives: send for the code being created, the client holds it until room:join is out.
  const handleAddOneBot = () => {
    if (!isHost || participants.length >= effectiveSize) return;
    sound.playCardFlip();
    realtimeClient.addBot(activeRoomCode, currentUser.id);
    setLobbyNotice('');
  };

  const handleFillRemainingWithBots = () => {
    if (!isHost) return;
    sound.playCardFlip();
    realtimeClient.fillBots(activeRoomCode, currentUser.id);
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
          setJoinError(data.error ? serverText(data.error, lang) : t.lbGMRoomNotFound(clean));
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
    armJoinTimeout(clean);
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
      avatarConfig, // without it a guest sat in the room with the seat's default hat
      lang,
    });
  };

  const m = MENU_TEXT[lang];
  const isJoinTab = actionTab === 'join';
  const isOnline = modeTab === 'online';
  const hostName = participants.find((p) => p.isHost)?.name || currentUser.name;
  const title = isJoinTab ? m.joinTitle : isOnline ? m.roomOf(hostName) : m.gmTitle;
  const showTabs = !isGuestInOnlineRoom && !(isInJoinedOnlineRoom && (!isHost || participants.length >= 2));
  const compact = sideways && isOnline && !isJoinTab; // code, seats and start: nothing to scroll for
  const stretchSeats = compact && effectiveSize > 8; // crowded rooms share the free height instead of fixed rows
  const seatMarkClass = compact ? `h-5 w-5 self-end ${stretchSeats ? '-mt-5' : '-mt-[22px]'}` : 'h-6 w-6 -mt-[26px] max-sm:portrait:h-5 max-sm:portrait:w-5 max-sm:portrait:-mt-[22px] max-sm:portrait:self-end [@media(max-height:500px)]:h-5 [@media(max-height:500px)]:w-5 [@media(max-height:500px)]:-mt-[22px] [@media(max-height:500px)]:self-end';
  const canStart = isHost && !isHostSyncing && !isStarting && participants.length >= 4;
  const timerName =
    effectiveTimer.nightActionSec <= 15 ? t.lbTimerFast : effectiveTimer.nightActionSec >= 45 ? t.lbTimerRelaxed : t.lbTimerStandard;

  const openCreateTab = () => {
    sound.playCardFlip();
    abandonPendingJoin();
    if (isOnline) setCreatedRoomId(liveRoomRef.current?.code || preservedCodesRef.current.online);
    setActionTab('create');
    setJoinError('');
    setLobbyNotice('');
  };
  const openJoinTab = () => {
    sound.playCardFlip();
    // The auto-created empty room is useless once the host goes to join: drop it so it does not clutter the public list.
    const room = liveRoomRef.current;
    if (isOnline && room && room.code === autoCreatedCodeRef.current && room.hostId === currentUser.id && room.participants.length === 1) {
      leaveActiveOnlineRoomIfAny();
      const nextOnlineCode = generateRoomCode('ONL-');
      preservedCodesRef.current.online = nextOnlineCode;
      setCreatedRoomId(nextOnlineCode);
    }
    setActionTab('join');
    setJoinError('');
    setLobbyNotice('');
    realtimeClient.requestRoomList();
    fetchOpenGMRooms();
  };

  const askGmRoom = (room: GMRoomSummary) => {
    sound.playCardFlip();
    try {
      sessionStorage.setItem(GM_PICK_KEY, JSON.stringify(room));
    } catch {
      // storage unavailable: the card screen shows the list again
    }
    onLaunchGMPlayerCard('ASK');
  };

  const copyText = (text: string) => {
    sound.playCardFlip();
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => {}
    );
  };

  const handleShareCode = () => {
    const text = m.shareText(activeRoomCode, joinLink(window.location.origin, activeRoomCode));
    // Some in-app browsers have a share sheet that only refuses; closing a real one is not a failure.
    if (navigator.share) navigator.share({ text }).catch((e) => e?.name !== 'AbortError' && copyText(text));
    else copyText(text);
  };

  // Accepts a full invite message, a bare code, or just the four digits typed on a phone keypad.
  const handleCodeInput = (raw: string) => {
    const upper = raw.toUpperCase();
    setJoinCodeInput(upper.match(/(?:ONL|GM)-\d{3,}/)?.[0] ?? upper.trim());
    setJoinError('');
  };
  const submitJoin = () => {
    const typed = joinCodeInput.trim();
    handleJoinRoomSubmit(/^\d+$/.test(typed) ? `${isOnline ? 'ONL-' : 'GM-'}${typed}` : typed);
  };

  /** Why no room can be had right now: the owner closed the game, or the free allowance is spent. */
  const shutNote = gameClosed && !liveRoom ? t.lbGameClosed : isOnline ? quotaNote : null;

  const privateMark = liveRoom?.isPrivate && (
    <span role="img" aria-label={m.privateRoom} title={m.privateRoom} data-testid="lobby-private-mark" className="inline-block align-middle mr-1.5 text-accent">
      <Lock className="w-5 h-5" strokeWidth={2.5} aria-hidden />
    </span>
  );

  const codeBlock = (
    <div className="text-center max-sm:portrait:flex max-sm:portrait:items-center max-sm:portrait:gap-2 max-sm:portrait:text-left">
      <div className="max-sm:portrait:flex-1 max-sm:portrait:min-w-0">
        <span className="block text-caption text-fg-muted">{isGuestInOnlineRoom ? t.lbJoinedRoomCode : t.yourRoomCodeLabel}</span>
        <button type="button" title={t.copyCode} onClick={() => copyText(activeRoomCode)} className="block min-h-11 mx-auto max-sm:portrait:mx-0 cursor-pointer">
          {privateMark}
          <span data-testid="lobby-room-code" className="inline-block align-middle font-title text-clock max-sm:portrait:text-title leading-tight tracking-[0.1em] max-sm:portrait:tracking-[0.04em] text-accent whitespace-nowrap">
            {activeRoomCode}
          </span>
        </button>
        {copied && <span role="status" className="block text-caption font-bold text-calm">{t.copiedCode}</span>}
      </div>
      <div className="flex justify-center gap-2 mt-1 max-sm:portrait:mt-0 max-sm:portrait:[&>button]:flex-col max-sm:portrait:[&>button]:gap-0 max-sm:portrait:[&>button]:!px-2 max-sm:portrait:[&>button]:text-xs max-sm:portrait:[&>button]:flex-none max-sm:portrait:[&>button]:whitespace-nowrap">
        <Button onClick={handleShareCode} data-testid="lobby-share-code-btn" className="flex-1 max-w-[180px]">
          {copied ? <Check className="w-5 h-5" strokeWidth={2.5} aria-hidden /> : <Share2 className="w-5 h-5" strokeWidth={2.5} aria-hidden />}
          {copied ? t.copiedCode : m.share}
        </Button>
      </div>
    </div>
  );

  const sizePicker = (
    <div>
      <span className={LABEL}>{t.maxSeatsLabel(effectiveSize)}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-1">
          <IconButton
            label={t.decreasePlayersAria}
            data-testid="lobby-custom-size-dec"
            disabled={effectiveSize <= Math.max(4, isOnline ? humanCount : 4)}
            onClick={() => handleChangeSize(latestSizeRef.current - 1)}
          >
            <Minus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
          <NumericDraftInput
            min={isOnline ? Math.max(4, humanCount) : 4}
            max={20}
            data-testid="lobby-custom-size-input"
            aria-label={t.lbMaxSeats}
            value={effectiveSize}
            onCommit={handleChangeSize}
            className={`w-14 h-12 ${NUMBER}`}
          />
          <IconButton label={t.increasePlayersAria} data-testid="lobby-custom-size-inc" disabled={effectiveSize >= 20} onClick={() => handleChangeSize(latestSizeRef.current + 1)}>
            <Plus className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        </div>
        {/* In the sideways drawer the presets wrap together, not one orphan */}
        <div className={compact ? 'flex gap-1.5' : 'contents'}>
          {[6, 8, 12, 16].map((cnt) => (
            <Button key={cnt} aria-label={`${cnt} ${t.lbSeats}`} aria-pressed={effectiveSize === cnt} onClick={() => handleChangeSize(cnt)} className="!px-0 w-11">
              {cnt}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );

  // Friends already at this table are on the seats; only the others are worth inviting.
  const invitable = onlineFriends.filter((fr) => !participants.some((p) => p.id === fr.userId));
  const inviteBlock =
    onInviteFriend && invitable.length > 0 && liveRoom ? (
        <div>
          <span className={LABEL}>{m.inviteOnline(invitable.length)}</span>
          <div className="flex flex-wrap gap-2">
            {invitable.slice(0, 6).map((fr) => {
              const invited = Boolean(invitedFriendIds[fr.userId]);
              return (
                <Button
                  key={fr.userId}
                  disabled={invited}
                  onClick={async () => {
                    const code = liveRoom.code;
                    sound.playCardFlip();
                    setInviteFailed(false);
                    markInvited(fr.userId); // locked while the answer is on its way
                    if ((await onInviteFriend(fr.userId, code)) !== false || liveRoomRef.current?.code !== code) return;
                    forgetInvite(fr.userId);
                    setInviteFailed(true);
                  }}
                  className="!px-3 !text-caption"
                >
                  <span className="max-w-[120px] truncate">{fr.displayName}</span>
                  <span className="font-normal">{invited ? m.invited : `+ ${m.invite}`}</span>
                </Button>
              );
            })}
          </div>
          {inviteFailed && (
            <p role="alert" className="text-caption font-bold text-danger">{lang === 'vi' ? 'Chưa gửi được lời mời. Thử lại sau giây lát.' : 'The invite was not sent. Try again in a moment.'}</p>
          )}
        </div>
      ) : null;

  const seatsBlock = (
    <div className={`space-y-2 ${stretchSeats ? 'flex-1 flex flex-col' : ''}`}>
      <div data-testid="lobby-participant-summary" className="flex flex-wrap items-center gap-x-1.5 text-body font-bold">
        <span>{m.seated(participants.length, effectiveSize)}</span>
        <span aria-hidden>·</span>
        <span data-testid="lobby-human-count" className="text-caption font-normal text-fg-muted">
          {t.humanCountBadge(humanCount)}
        </span>
        {compact && isHost && !shutNote && participants.length < effectiveSize && (
          <span className="ml-auto flex items-center gap-1">
            <IconButton label={m.addBot} data-testid="lobby-add-bot-btn" onClick={handleAddOneBot}>
              <Plus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
            </IconButton>
            <IconButton label={m.fillBots} data-testid="lobby-fill-bots-btn" onClick={handleFillRemainingWithBots}>
              <Bot className="w-5 h-5" strokeWidth={2.5} aria-hidden />
            </IconButton>
          </span>
        )}
        {!compact && isHost && !shutNote && participants.length < effectiveSize && (
          <span className="ml-auto flex items-center gap-2">
            <Button variant="ghost" data-testid="lobby-add-bot-btn" onClick={handleAddOneBot} className="!px-1 !text-caption">
              <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              {m.addBot}
            </Button>
            <Button variant="ghost" data-testid="lobby-fill-bots-btn" onClick={handleFillRemainingWithBots} className="!px-1 !text-caption">
              <Bot className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              {m.fillBots}
            </Button>
          </span>
        )}
      </div>

      {/* Small rooms get three wide seats a row on phones, so the seats fill the sheet */}
      <ul data-testid="lobby-seats-grid" className={compact ? `grid gap-x-1 ${effectiveSize <= 12 ? 'grid-cols-4 gap-y-1' : 'grid-cols-5 gap-y-0.5'} ${stretchSeats ? 'flex-1 auto-rows-[minmax(46px,1fr)]' : ''}` : `grid ${effectiveSize <= 9 ? 'grid-cols-3' : 'grid-cols-4'} max-sm:portrait:!grid-cols-4 sm:grid-cols-5 [@media(max-height:500px)]:!grid-cols-4 gap-2`}>
        {Array.from({ length: effectiveSize }).map((_, i) => {
          const peer = participants[i];
          const isSelf = peer?.id === currentUser.id;
          const canKick = Boolean(peer && isHost && !peer.isHost);
          const armed = canKick && armedSeat === peer!.id;
          return (
            <li
              key={peer ? peer.id : `empty_${i}`}
              data-testid={peer ? `lobby-seat-filled-${i + 1}` : `lobby-seat-empty-${i + 1}`}
              className={`@container relative min-w-0 rounded-cut flex flex-col items-center justify-center ${
                compact
                  ? stretchSeats ? '' : 'px-0.5 h-[88px] gap-0.5'
                  : 'min-h-[124px] sm:min-h-[116px] max-sm:portrait:!min-h-[96px] max-sm:portrait:!py-1 max-sm:portrait:!px-px [@media(max-height:500px)]:!min-h-[78px] gap-0.5 px-1 py-2 [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-0'
              } ${
                peer ? `bg-surface-2 border-2 ${isSelf ? 'border-calm' : 'border-edge'}` : 'border-2 border-dashed border-fg-muted/40 text-fg-muted'
              }`}
            >
              {peer ? (
                <>
                  {/* Tapping a seat is what brings out its remove button */}
                  {canKick && (
                    <button type="button" aria-label={peer.name} aria-expanded={armed} onClick={() => setArmedSeat(armed ? null : peer.id)} className="ui-press absolute inset-0 rounded-cut cursor-pointer" />
                  )}
                  <PlayerPortrait seat={i} avatar={isSelf && !peer.hat ? avatarConfig : (peer as PuppetCosmetics)} size={stretchSeats ? 40 : compact ? 56 : 64} className={`pointer-events-none ${peer.reviewing ? 'opacity-60' : ''} ${stretchSeats ? 'w-full flex-1 basis-0 min-h-0' : 'shrink-0'} ${compact ? '' : 'max-sm:portrait:w-12 max-sm:portrait:h-12 [@media(max-height:500px)]:w-9 [@media(max-height:500px)]:h-9'}`} />
                  {/* -mt = own height + the column's gap. Narrow cards follow SeatTile: 20 px in the right corner, clear of the eyes. */}
                  {peer.away && !isSelf && isLateAway(peer.id) && <AwayMark label={m.lostLink(peer.name)} className={seatMarkClass} />}
                  {peer.reviewing && !(peer.away && isLateAway(peer.id)) && <ReviewMark label={m.viewingResult(peer.name)} className={`${seatMarkClass} self-end`} />}
                  <span className={`pointer-events-none relative w-full text-center text-xs tracking-tight leading-4 font-bold ${stretchSeats ? 'shrink-0 truncate' : '[font-size:var(--word,0.75rem)] break-words line-clamp-2'}`} style={stretchSeats || isSelf ? undefined : ({ '--word': fitName(longestWord(peer.name), 12) } as React.CSSProperties)} title={peer.name}>
                    {/* five a row: "AI Bot #15" would be cut to the same "AI Bot…" six times */}
                    {isSelf ? t.lbYou : peer.name.replace(/\s*\(Bot\)$/, '').replace(stretchSeats && effectiveSize > 12 ? /^AI (?=Bot)/ : /$^/, '')}
                  </span>
                  {peer.isHost ? (
                    <span className="absolute top-1 right-1 w-5 h-5 grid place-items-center rounded-full bg-hoe text-ink" title={t.hostRoleLabel}>
                      <Crown className="w-3 h-3" aria-label={t.hostRoleLabel} />
                    </span>
                  ) : peer.isBot ? (
                    <span className="absolute top-1 left-1 w-5 h-5 grid place-items-center rounded-full bg-bg text-fg-muted" title={t.botRoleLabel}>
                      <Bot className="w-3 h-3" aria-label={t.botRoleLabel} />
                    </span>
                  ) : null}
                  {!peer.isBot && !isSelf && renderQuickFriend && (
                    <span className="absolute top-1 left-1 z-10 *:before:!-top-1 *:before:!-left-1 *:before:!-right-5 *:before:!-bottom-5">{renderQuickFriend(peer.id)}</span>
                  )}
                  {armed && (
                    <button
                      type="button"
                      onClick={() => handleKickParticipant(peer.id)}
                      aria-label={m.kick(peer.name)}
                      className="absolute top-0 right-0 z-10 w-11 h-11 flex items-start justify-end p-0.5 cursor-pointer"
                    >
                      <span className="w-5 h-5 grid place-items-center rounded-cut bg-bg border-2 border-danger text-danger">
                        <X className="w-3.5 h-3.5" strokeWidth={3} aria-hidden />
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <span className="my-auto text-caption">{i + 1}</span>
              )}
            </li>
          );
        })}
      </ul>

      {!compact && inviteBlock}
    </div>
  );

  // Room rules stay folded: only the host can change them, guests read one summary line.
  const ruleControls = liveRoom && !isGuestInOnlineRoom && (
    <>
          {isHost && (
            <button type="button" role="switch" aria-checked={Boolean(liveRoom.isPrivate)} data-testid="lobby-private-switch" onClick={() => realtimeClient.updateConfig(liveRoom.code, currentUser.id, { isPrivate: !liveRoom.isPrivate })} className="w-full min-h-[48px] flex items-center justify-between gap-2 text-body font-bold cursor-pointer">
              <span className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-accent" strokeWidth={2.5} aria-hidden />
                {m.privateRoom}
              </span>
              <span className={`w-7 h-7 shrink-0 grid place-items-center rounded-cut border-2 ${liveRoom.isPrivate ? 'bg-accent border-accent text-bg' : 'border-fg-muted'}`}>
                {liveRoom.isPrivate && <Check className="w-5 h-5" strokeWidth={3} aria-hidden />}
              </span>
            </button>
          )}
          {sizePicker}
          <div data-testid="room-map-picker">
            <span className={LABEL}>{m.scene}</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {ALL_MAP_BIOMES.map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={liveBiome === b}
                  data-testid={`room-map-${b}`}
                  onClick={() => realtimeClient.updateConfig(liveRoom.code, currentUser.id, { mapBiome: b })}
                  className={`min-w-0 rounded-cut border-2 overflow-hidden text-left cursor-pointer bg-surface-2 ${liveBiome === b ? 'border-accent ring-2 ring-accent' : 'border-edge'}`}
                >
                  <BiomeThumbSvg biome={b} className="block w-full aspect-[2/1]" />
                  <span className="block px-1.5 py-1 text-xs leading-4 font-bold">{AGROU_BIOMES[b].name[lang]}</span>
                </button>
              ))}
            </div>
          </div>
          <RolePoolPicker
            value={liveRoom.rolePool}
            playerCount={participants.length >= 4 ? participants.length : liveRoom.villageSize}
            disabled={!isHost}
            lang={lang}
            // Server maps the full role list back to "all" (undefined); an empty list would mean werewolf+villager only.
            onChange={(p) => realtimeClient.updateConfig(liveRoom.code, currentUser.id, { rolePool: p ?? ALL_ROLE_IDS })}
          />
          {onChangeTimerConfig && isHost && (
            <div data-testid="lobby-host-timer-controls" className="space-y-2">
              <span className={LABEL}>{t.lbPhaseTimers}</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'fast', label: t.lbTimerFast, cfg: { ...timerConfig, nightActionSec: 15, botStepSec: 3, dayDiscussSec: 25, dayVoteSec: 15 } },
                    { id: 'standard', label: t.lbTimerStandard, cfg: DEFAULT_TIMER_CONFIG },
                    { id: 'relaxed', label: t.lbTimerRelaxed, cfg: { ...timerConfig, nightActionSec: 45, botStepSec: 6, dayDiscussSec: 75, dayVoteSec: 45 } },
                  ] as const
                ).map((p) => (
                  <Button
                    key={p.id}
                    data-testid={`lobby-timer-preset-${p.id}`}
                    aria-pressed={
                      effectiveTimer.nightActionSec === p.cfg.nightActionSec &&
                      effectiveTimer.dayDiscussSec === p.cfg.dayDiscussSec &&
                      effectiveTimer.dayVoteSec === p.cfg.dayVoteSec
                    }
                    onClick={() => handleChangeTimers(p.cfg)}
                    className="!px-1"
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'nightActionSec', label: t.lbTimerNight, min: 15, max: 120 },
                    { key: 'dayDiscussSec', label: t.lbTimerDebate, min: 20, max: 300 },
                    { key: 'dayVoteSec', label: t.lbTimerVote, min: 15, max: 180 },
                  ] as const
                ).map((f) => (
                  <label key={f.key} className="text-caption text-fg-muted">
                    {f.label} (s)
                    <NumericDraftInput
                      min={f.min}
                      max={f.max}
                      value={effectiveTimer[f.key]}
                      onCommit={(v) => handleChangeTimers({ ...timerConfig, ...effectiveTimer, [f.key]: v })}
                      className={`w-full h-12 ${NUMBER}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
    </>
  );
  const rulesBlock =
    liveRoom && !isGuestInOnlineRoom ? (
      <details data-testid="lobby-room-rules" className="ui-panel px-3">
        <summary className="min-h-[48px] flex items-center gap-2 text-body font-bold cursor-pointer">
          <ChevronRight className="w-5 h-5 shrink-0 text-accent [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
          <span className="min-w-0 truncate">
            {m.roomRules}: {AGROU_BIOMES[liveBiome].name[lang]}, {timerName}
          </span>
        </summary>
        <div className="space-y-4 pt-1 pb-3">{ruleControls}</div>
      </details>
    ) : isGuestInOnlineRoom ? (
      <details data-testid="lobby-guest-room-settings-summary" className="ui-panel px-3">
        <summary className="min-h-[48px] flex items-center gap-2 text-body font-bold cursor-pointer">
          <ChevronRight className="w-5 h-5 shrink-0 text-accent [details[open]_&]:rotate-90" strokeWidth={2.5} aria-hidden />
          <span className="min-w-0 truncate">
            {AGROU_BIOMES[liveBiome].name[lang]}, {timerName}
          </span>
        </summary>
        <p className="pb-3 text-caption text-fg-muted">
          {t.lbTimerNight} {effectiveTimer.nightActionSec}s ({m.wolves} {effectiveTimer.nightActionSec + WOLF_PACK_BONUS_SEC}s) · {t.lbTimerDebate}{' '}
          {effectiveTimer.dayDiscussSec}s · {t.lbTimerVote} {effectiveTimer.dayVoteSec}s
        </p>
      </details>
    ) : null;

  // A player of a running match who reopened the browser still needs the code tab's button: the server knows the seat.
  const footer = stuck ? null : shutNote && !liveRoom && !(isJoinTab && gameClosed) ? (
    // No room is coming: a spinner or a join button would promise one.
    <Button variant="primary" data-cta data-testid="lobby-quota-back-btn" onClick={onClose} className="w-full [@media(max-height:500px)]:!min-h-[48px]">
      {t.lbPlayBotsInstead}
    </Button>
  ) : isJoinTab ? (
    <Button variant="primary" data-cta data-testid="lobby-join-submit-btn" busy={isJoining} disabled={!joinCodeInput.trim()} onClick={submitJoin} className="w-full [@media(max-height:500px)]:!min-h-[48px]">
      {isJoining ? (isOnline ? t.lbJoining : t.lbChecking) : isOnline ? m.enterRoom : t.joinGMCardBtn}
    </Button>
  ) : !isOnline ? (
    <Button variant="primary" data-cta data-testid="lobby-open-gm-panel-btn" onClick={() => onLaunchGMHost(createdRoomId, villageSize, gmDeckMode)} className="w-full [@media(max-height:500px)]:!min-h-[48px]">
      {m.openGmTable}
    </Button>
  ) : isGuestInOnlineRoom ? (
    <p data-testid="lobby-waiting-host" role="status" className="min-h-[48px] flex items-center justify-center gap-2 text-lead font-bold">
      <RefreshCw className="w-5 h-5 animate-spin text-accent" strokeWidth={2.5} aria-hidden />
      {m.waitHost}
    </p>
  ) : (
    <Button
      variant="primary"
      data-cta
      data-testid="lobby-start-online-btn"
      disabled={!canStart}
      busy={isStarting || isHostSyncing}
      lockedLabel={m.needPlayers}
      onClick={handleStartOnlineClick}
      className="w-full [@media(max-height:500px)]:!min-h-[48px]"
    >
      {isStarting ? t.lbStarting : isHostSyncing ? t.lbSyncingRoom : backCount ? `${t.startOnlineMatchBtn} · ${backCount}` : t.startOnlineMatchBtn}
    </Button>
  );

  // After a match the room keeps talking: people here and people still on the result screen.
  const footerRow = talk && isOnline && !isJoinTab && liveRoom?.reviewing ? (
    <div className="flex items-center gap-1.5">
      <LobbyTalk
        lang={lang}
        messages={liveRoom.chatMessages}
        unsent={talkUnsent.filter((x) => talkSentRef.current.get(x.id)?.code === liveRoom.code && !liveRoom.chatMessages.some((y) => y.id === x.id))}
        onRetry={(message) => sendTalk(liveRoom.code, message)}
        onDrop={(message) => setTalkUnsent((prev) => prev.filter((x) => x.id !== message.id))}
        meId={currentUser.id}
        micOn={talk.micOn}
        onToggleMic={talk.onToggleMic}
        onSend={(text) =>
          sendTalk(liveRoom.code, {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            senderId: currentUser.id,
            senderName: liveRoom.participants.find((p) => p.id === currentUser.id)?.name ?? currentUser.name,
            text,
            timestamp: Date.now(),
          })
        }
      />
      <div className="flex-1 min-w-0">{footer}</div>
    </div>
  ) : (
    footer
  );

  const openList = isOnline ? fullRoomsLast(openRooms) : openGMRooms;

  // Folds the lobby away. Seated, it says the seat is kept, so it cannot be mistaken for "Leave".
  const backBtn =
    isInJoinedOnlineRoom && !isJoinTab ? (
      <Button aria-label={`${m.back}, ${m.keepSeat}`} disabled={isStarting} onClick={handleCloseModal} className="!px-2 !text-caption whitespace-nowrap">
        <ArrowLeft className="w-5 h-5" strokeWidth={2.5} aria-hidden />
        {m.keepSeat}
      </Button>
    ) : (
      <IconButton label={m.back} disabled={isStarting} onClick={handleCloseModal}>
        <ArrowLeft className="w-6 h-6" strokeWidth={2.5} aria-hidden />
      </IconButton>
    );

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={isOnline ? t.lobbyOnlineTitle : t.lobbyGMTitle}
      className={`fixed inset-0 z-50 flex pointer-events-auto ${compact ? 'bg-transparent' : 'bg-bg/50 sm:bg-bg/[.17] max-sm:portrait:bg-transparent'}`}
      data-testid="room-lobby-modal"
    >
      {/* data-side tells the camera to aim into the space left of this panel */}
      <div
        data-side={compact ? '' : undefined}
        className={`ui-panel flex flex-col min-h-0 overflow-hidden ${compact ? 'w-[min(460px,58vw)]' : 'w-full sm:w-[520px] [@media(max-height:500px)]:!w-full max-sm:portrait:mt-auto max-sm:portrait:max-h-[72dvh]'}`}
      >
        {compact ? (
          <header className="shrink-0 flex items-center gap-1 px-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] pb-1 pl-[max(0.375rem,env(safe-area-inset-left))]">
            {backBtn}
            <h3 className="sr-only">{title}</h3>
            {shutNote || stuck ? (
              <span className="flex-1" />
            ) : (
            <>
            <button type="button" title={t.copyCode} onClick={() => copyText(activeRoomCode)} className="flex-1 min-w-0 min-h-11 text-center cursor-pointer">
              {privateMark}
              <span data-testid="lobby-room-code" className="inline-block align-middle font-title text-name leading-tight text-accent whitespace-nowrap">
                {activeRoomCode}
              </span>
              {copied && <span role="status" className="block text-xs leading-3 font-bold text-calm">{t.copiedCode}</span>}
            </button>
            <IconButton label={copied ? t.copiedCode : m.share} data-testid="lobby-share-code-btn" onClick={handleShareCode}>
              {copied ? <Check className="w-5 h-5" strokeWidth={2.5} aria-hidden /> : <Share2 className="w-5 h-5" strokeWidth={2.5} aria-hidden />}
            </IconButton>
            </>
            )}
            {isInJoinedOnlineRoom && (
              <Button variant="danger" aria-label={t.lbLeaveRoom} data-testid="lobby-leave-room-btn" disabled={isStarting} onClick={handleLeaveJoinedRoom} className="!px-2 !text-caption whitespace-nowrap">
                <LogOut className="w-4 h-4" strokeWidth={2.5} aria-hidden />
                {m.leaveShort}
              </Button>
            )}
          </header>
        ) : (
        // Keyboard up on a sideways phone: only the code field and its button fit
        <header className={`shrink-0 flex items-center gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] max-sm:portrait:pt-2 pb-2 max-sm:portrait:pb-1 ${isJoinTab ? '[@media(max-height:260px)]:hidden' : ''}`}>
          {/* Only folds the lobby away (the room stays), so it is a back arrow, apart from "Leave" */}
          {backBtn}
          <h3 className="@container flex-1 min-w-0 font-title text-name max-sm:text-lead text-accent">
            {/* A name in the title is not broken in two on a narrow phone: smaller letters first. */}
            <span className="block line-clamp-2 break-words max-sm:[font-size:var(--word)]" style={{ '--word': fitName(longestWord(title), 17) } as React.CSSProperties}>{title}</span>
          </h3>
          {isInJoinedOnlineRoom && !isJoinTab && (
            <Button variant="danger" data-testid="lobby-leave-room-btn" disabled={isStarting} onClick={handleLeaveJoinedRoom} className="!px-3 !text-caption whitespace-nowrap sm:[@media(min-height:501px)]:!min-h-[48px]">
              <LogOut className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              <span className="max-[400px]:sr-only">{t.lbLeaveRoom}</span>
              <span className="min-[401px]:hidden" aria-hidden>{m.leaveShort}</span>
            </Button>
          )}
        </header>
        )}

        {showTabs && !compact && (
          <div className={`shrink-0 ${isJoinTab ? '[@media(max-height:260px)]:hidden' : ''}`}>
            <Tabs
              label={title}
              tabs={[
                ['create', t.subTabCreate, 'lobby-subtab-create'],
                ['join', t.subTabJoin, 'lobby-subtab-join'],
              ]}
              active={actionTab}
              onSelect={(id) => (id === 'create' ? openCreateTab() : openJoinTab())}
            />
          </div>
        )}

        <ScrollCue className={`overscroll-contain ${compact ? `px-2 py-1 space-y-1 ${stretchSeats ? 'flex flex-col' : ''}` : 'px-4 py-3 max-sm:portrait:py-2 space-y-3 max-sm:portrait:space-y-2 [@media(max-height:500px)]:py-2'}`}>
          {isOnline && wsStatus !== 'connected' && !stuck && (
            <p data-testid="ws-connection-badge" className="flex items-center gap-1.5 text-caption text-fg-muted">
              <WifiOff className="w-4 h-4" aria-hidden />
              {t.lbConnecting}
            </p>
          )}
          {isGuestInOnlineRoom && (
            <p data-testid="lobby-guest-readonly-badge" className="sr-only">
              {t.lbGuestReadonly}
            </p>
          )}
          {shutNote && (
            <p role="alert" data-testid="lobby-quota-banner" className="border-2 border-danger rounded-cut p-2 text-body font-bold text-danger">
              {shutNote}
            </p>
          )}
          {stuck && (
            <div role="alert" data-testid="lobby-connect-timeout-banner" className="flex flex-wrap items-center justify-between gap-2 border-2 border-danger rounded-cut p-2 text-body">
              <span className="text-danger">{t.lbConnectTimeout}</span>
              <Button onClick={handleRetryOnlineConnect}>
                <RefreshCw className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                {t.lbRetry}
              </Button>
            </div>
          )}
          {lobbyNotice && !shutNote && !isJoinTab && !(stuck && isLinkErrorText(lobbyNotice)) && (
            <p role="status" className="border-2 border-accent rounded-cut px-3 py-2 text-body font-bold">
              {lobbyNotice}
            </p>
          )}

          {stuck ? null : isJoinTab ? (
            <>
              <div>
                <label htmlFor="lobby-join-code-input" className={`${LABEL} [@media(max-height:300px)]:sr-only`}>
                  {m.enterCode}
                </label>
                <input
                  id="lobby-join-code-input"
                  data-testid="lobby-join-code-input"
                  type="text"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="off"
                  aria-describedby={joinError ? 'lobby-join-error' : undefined}
                  value={joinCodeInput}
                  onChange={(e) => handleCodeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !isJoining && submitJoin()}
                  placeholder={isOnline ? 'ONL-4829' : 'GM-7391'}
                  className={`w-full h-16 [@media(max-height:320px)]:h-12 font-title text-title tracking-[0.12em] uppercase text-center bg-bg border-2 rounded-cut text-fg placeholder:text-fg-muted/50 ${joinError ? 'border-danger' : 'border-fg-muted'}`}
                />
                {joinError && (
                  <p id="lobby-join-error" role="alert" data-testid="lobby-join-error" className="flex items-center gap-1.5 mt-1 text-caption font-bold text-danger">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden />
                    {joinError}
                  </p>
                )}
              </div>

              {!shutNote && (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-body font-bold">{isOnline ? t.lbOpenOnlineRooms : t.lbOpenGMRooms}</span>
                  <IconButton
                    label={t.lbRefresh}
                    onClick={() => {
                      if (isOnline) {
                        realtimeClient.requestRoomList();
                        fetchOpenOnlineRooms();
                      } else fetchOpenGMRooms();
                    }}
                  >
                    <RefreshCw className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                  </IconButton>
                </div>
                {openList.length === 0 ? (
                  <p className="text-caption text-fg-muted py-2">{isOnline ? t.lbNoOpenRooms : t.lbNoGMRooms}</p>
                ) : (
                  <ul className="divide-y-2 divide-edge" data-testid={isOnline ? 'lobby-open-rooms-list' : 'lobby-open-gm-rooms-list'}>
                    {openList.map((r) => (
                      <li key={'ref' in r ? r.ref : r.code} className="flex items-center justify-between gap-2 min-h-[56px] py-1">
                        <span className="min-w-0 text-caption">
                          {'code' in r && <span className="font-title text-lead text-accent mr-2">{r.code}</span>}
                          {'code' in r ? (
                            `${r.hostName} · ${r.playerCount}/${r.villageSize}${r.status === 'in_match' ? ` (${t.lbInMatch})` : ''}`
                          ) : (
                            <>
                              <span className="block truncate font-title text-lead text-accent">{gmRoomOwner(r, lang === 'vi')}</span>
                              {`${r.deckMode === 'physical_cards' ? t.lbPhysical : t.lbVirtual} · ${r.claimedCount}/${r.playerCount}`}
                            </>
                          )}
                        </span>
                        {/* A moderator room has no code here: the card screen asks its host to let us in. */}
                        <Button disabled={isJoining || ('ref' in r ? isFullGmRoom(r) : r.status === 'in_match' || isFullRoom(r))} onClick={() => ('ref' in r ? askGmRoom(r) : handleJoinRoomSubmit(r.code))} className={`disabled:opacity-50 ${'ref' in r ? 'shrink-0 whitespace-nowrap' : ''}`}>
                          {('ref' in r ? isFullGmRoom(r) : isFullRoom(r)) ? (lang === 'vi' ? 'Đủ người' : 'Full') : 'ref' in r ? (lang === 'vi' ? 'Xin vào' : 'Ask to join') : t.lbJoin}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              )}
            </>
          ) : compact ? (
            seatsBlock
          ) : isOnline ? (
            <div className="flex flex-col gap-3 [&>*]:min-w-0 max-sm:portrait:gap-2 [@media(max-height:500px)]:min-[640px]:grid [@media(max-height:500px)]:min-[640px]:grid-cols-2 [@media(max-height:500px)]:min-[640px]:grid-rows-[auto_1fr] [@media(max-height:500px)]:min-[640px]:items-start">
              {!shutNote && codeBlock}
              <div className="[@media(max-height:500px)]:min-[640px]:col-start-2 [@media(max-height:500px)]:min-[640px]:row-start-1 [@media(max-height:500px)]:min-[640px]:row-span-2">{seatsBlock}</div>
              {rulesBlock}
            </div>
          ) : (
            // Sideways phone: the code beside the two cards, so which one is chosen reads without scrolling.
            <div className="flex flex-col gap-3 [&>*]:min-w-0 max-sm:portrait:gap-2 [@media(max-height:500px)]:min-[640px]:grid [@media(max-height:500px)]:min-[640px]:grid-cols-2 [@media(max-height:500px)]:min-[640px]:items-start">
              {!shutNote && codeBlock}
              <div role="radiogroup" aria-label={t.tabGMOffline} className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['virtual_deck', 'lobby-gm-virtual-deck-btn', Smartphone, t.lbNoPhysicalDeck, t.lbNoPhysicalDeckDesc],
                    ['physical_cards', 'lobby-gm-physical-cards-btn', Layers, t.lbHavePhysicalDeck, t.lbHavePhysicalDeckDesc],
                  ] as const
                ).map(([mode, testId, Icon, name, desc]) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={gmDeckMode === mode}
                    data-testid={testId}
                    onClick={() => {
                      sound.playCardFlip();
                      setGmDeckMode(mode);
                    }}
                    className={`flex flex-col items-start p-3 rounded-cut border-2 text-left cursor-pointer ${gmDeckMode === mode ? 'border-accent bg-surface-2' : 'border-edge'}`}
                  >
                    <Icon className="w-7 h-7 text-accent" aria-hidden />
                    <span className="block text-body font-bold mt-1">{name}</span>
                    <span className="block text-caption text-fg-muted">{desc}</span>
                  </button>
                ))}
              </div>
              {sizePicker}
              {!shutNote && (
                <p className="text-caption text-fg-muted">
                  {t.lbCompanionStep1(createdRoomId)}
                  <br />
                  {t.lbCompanionStep2(createdRoomId)}
                </p>
              )}
            </div>
          )}
        </ScrollCue>

        {compact ? (
          <footer className="shrink-0 flex items-center gap-1.5 border-t-2 border-edge px-1.5 py-1.5 pl-[max(0.375rem,env(safe-area-inset-left))] pb-[max(0.375rem,env(safe-area-inset-bottom))]">
            {showTabs && (
              <IconButton label={t.subTabJoin} data-testid="lobby-subtab-join" onClick={openJoinTab}>
                <LogIn className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            )}
            <IconButton label={m.roomRules} data-testid="lobby-settings-btn" aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
              <Settings className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            </IconButton>
            <div className="flex-1 min-w-0">{footerRow}</div>
          </footer>
        ) : (
          footerRow && <footer className="shrink-0 border-t-2 border-edge px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">{footerRow}</footer>
        )}
      </div>

      {compact && settingsOpen && (
        <Sheet title={m.roomRules} motif={<FactionSeal faction="villager" />} closeLabel={m.close} onClose={() => setSettingsOpen(false)} data-testid="lobby-settings-sheet">
          <div className="space-y-4">
            {inviteBlock}
            {ruleControls || rulesBlock}
          </div>
        </Sheet>
      )}
    </div>
  );
};
