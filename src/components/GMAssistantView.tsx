import RolePoolPicker from './RolePoolPicker';
import React, { useState, useEffect } from 'react';
import {
  Shield,
  Moon,
  Sun,
  Users,
  Shuffle,
  Volume2,
  ChevronRight,
  ChevronLeft,
  Skull,
  Heart,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Timer,
  Play,
  RotateCcw,
  Smartphone,
  Layers,
  Crosshair,
  FlaskConical,
  PawPrint,
  type LucideIcon,
  Sparkles,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Info,
  Copy,
  Check,
  Link2,
  ZoomIn,
  Undo2,
  X,
} from 'lucide-react';
import { Player, RoleId, Language, NightActions, NightResult } from '../types/game';
import { getRoleBadge, ROLES } from '../game/roles';
import {
  generateBalancedRoster,
  ROLE_BALANCE,
  BALANCE_TOLERANCE,
  rosterBalance,
  resolveNightActions,
  applyDayLynch,
  checkWinCondition, getDyingWolfVictimsForWitch,
} from '../game/rules';
import { sound, ROLE_CALLOUT_LINES } from '../utils/sound';
import { TRANSLATIONS, UI_TEXT } from '../utils/i18n';
import { addMatchHistory } from '../utils/storage';
import { realtimeClient } from '../utils/realtimeClient';
import type { GMDeckMode, GMPlayerSeat, GMRoleSource } from '../server/gmRooms';
import { generateQrMatrix } from '../utils/qrSvg';
import { RoleRevealRoster } from './RoleRevealRoster';
import confetti from 'canvas-confetti';

interface GMAssistantViewProps {
  lang: Language;
  hostId?: string;
  initialRoomId?: string;
  initialPlayerCount?: number;
  initialDeckMode?: GMDeckMode;
  onOpenVirtualCards?: (roomId: string) => void;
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
  const skipNextBlurRef = React.useRef<boolean>(false);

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

const DEFAULT_PLAYERS: string[] = [
  'Bảo An',
  'Tuấn Kiệt',
  'Minh Hoàng',
  'Thảo My',
  'Hữu Phước',
  'Kim Ngân',
  'Đức Huy',
  'Quỳnh Anh',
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

const SEAT_AVATARS = ['🙂', '😎', '🧑', '👩', '🧔', '👧', '👦', '🧓', '👱', '🧑‍🦰'];

interface GMUndoSnapshot {
  label: string;
  players: Player[];
  roundNumber: number;
  currentPhase: 'night' | 'day';
  nightStep: number;
  wolfPupFrenzy: boolean;
  elderSealActive: boolean;
  nightActions: NightActions;
  lastNightSummary: string[];
  lastNightResult: NightResult | null;
  selectedLynchTargetId: string;
  timerSeconds: number;
}

function loadStoredGMHostSecret(code: string): string {
  try {
    return sessionStorage.getItem(`gm_host_secret_${code}`) || '';
  } catch {
    return '';
  }
}

function saveStoredGMHostSecret(code: string, secret: string): void {
  try {
    sessionStorage.setItem(`gm_host_secret_${code}`, secret);
  } catch {
    // ignore
  }
}

const GM_GAME_KEY = (code: string) => `gm_host_game_${code}`;

interface GMStoredGame {
  players: Player[];
  seats: GMPlayerSeat[];
  roundNumber: number;
  currentPhase: 'night' | 'day';
  isGameStarted: boolean;
  nightActions: NightActions;
  undoStack: GMUndoSnapshot[];
  gameResult: { isOver: boolean; winner: string | null; reason: string; mvp?: string } | null;
  // Optional: games stored by an older build do not have them.
  nightStep?: number;
  wolfPupFrenzy?: boolean;
  elderSealActive?: boolean;
  lastNightSummary?: string[];
  lastNightResult?: NightResult | null;
}

function loadStoredGMGame(code: string): GMStoredGame | null {
  try {
    const raw = sessionStorage.getItem(GM_GAME_KEY(code));
    const g = raw ? (JSON.parse(raw) as GMStoredGame) : null;
    return g?.isGameStarted && Array.isArray(g.players) ? g : null;
  } catch {
    return null;
  }
}

function buildInitialSeats(count: number, mode: GMDeckMode, lang: Language = 'vi'): GMPlayerSeat[] {
  const clamped = Math.max(4, Math.min(20, count));
  const roles = mode === 'virtual_deck' ? generateBalancedRoster(clamped) : [];
  return Array.from({ length: clamped }).map((_, i) => {
    const roleId: RoleId | null = mode === 'virtual_deck' ? roles[i] || 'villager' : null;
    return {
      id: `p_${i + 1}`,
      seatNumber: i + 1,
      name: DEFAULT_PLAYERS[i] || (lang === 'vi' ? `Người Chơi #${i + 1}` : `Player #${i + 1}`),
      avatar: SEAT_AVATARS[i % SEAT_AVATARS.length],
      roleId,
      roleSource: roleId ? 'auto_dealt' : 'unassigned',
      isAlive: true,
      claimedByUserId: null,
      elderLives: roleId === 'elder' ? 2 : undefined,
    };
  });
}

export const GMAssistantView: React.FC<GMAssistantViewProps> = ({
  lang,
  hostId = 'gm_host',
  initialRoomId,
  initialPlayerCount = 8,
  initialDeckMode = 'virtual_deck',
}) => {
  const t = TRANSLATIONS[lang] || TRANSLATIONS.en;
  const ut = UI_TEXT[lang] || UI_TEXT.en;

  const [roomId, setRoomId] = useState<string>(
    () => (initialRoomId || 'GM-' + Math.floor(1000 + Math.random() * 9000)).trim().toUpperCase()
  );
  const [deckMode, setDeckMode] = useState<GMDeckMode>(initialDeckMode);
  const [rolePool, setRolePool] = useState<RoleId[] | undefined>(undefined);
  // Restore an ongoing game (host reload) BEFORE the first sync so it cannot overwrite the live room.
  const [stored] = useState<GMStoredGame | null>(() => loadStoredGMGame(roomId));
  const [seats, setSeats] = useState<GMPlayerSeat[]>(() =>
    stored?.seats ?? buildInitialSeats(initialPlayerCount, initialDeckMode, lang)
  );
  const [newNameInput, setNewNameInput] = useState<string>('');
  const [setupWarning, setSetupWarning] = useState<string>('');
  const [copiedType, setCopiedType] = useState<'none' | 'code' | 'link'>('none');

  const duplicateNames = React.useMemo(() => {
    const counts = new Map<string, { display: string; count: number }>();
    for (const s of seats) {
      const trimmed = s.name.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { display: trimmed, count: 1 });
    }
    return Array.from(counts.values())
      .filter((entry) => entry.count > 1)
      .map((entry) => entry.display);
  }, [seats]);

  const duplicateNameKeySet = React.useMemo(
    () => new Set(duplicateNames.map((n) => n.toLowerCase())),
    [duplicateNames]
  );

  const [isGameStarted, setIsGameStarted] = useState<boolean>(stored?.isGameStarted ?? false);
  const [roundNumber, setRoundNumber] = useState<number>(stored?.roundNumber ?? 1);
  const [currentPhase, setCurrentPhase] = useState<'night' | 'day'>(stored?.currentPhase ?? 'night');
  const [nightStep, setNightStep] = useState<number>(stored?.nightStep ?? 0);
  const [players, setPlayers] = useState<Player[]>(stored?.players ?? []);
  const [wolfPupFrenzy, setWolfPupFrenzy] = useState<boolean>(stored?.wolfPupFrenzy ?? false);
  const [elderSealActive, setElderSealActive] = useState<boolean>(stored?.elderSealActive ?? false);
  const defaultCalloutHint =
    lang === 'vi'
      ? 'Bấm các nút Âm Hiệu bên dưới để phát tiếng Sói Hú, Phù Thủy Ma Mị hoặc Thợ Săn "Tao có súng đó nha!"'
      : 'Tap the soundboard buttons below to play Wolf Howl, Witch Chime, or Hunter callouts!';
  const [activeCalloutBanner, setActiveCalloutBanner] = useState<string>('');
  const [lynchCascadeBanner, setLynchCascadeBanner] = useState<string | null>(null);

  const [copyToast, setCopyToast] = useState<string>('');
  const [hideRolesForPrivacy, setHideRolesForPrivacy] = useState<boolean>(false);
  const [gameResult, setGameResult] = useState<{
    isOver: boolean;
    winner: string | null;
    reason: string;
    mvp?: string;
  } | null>(stored?.gameResult ?? null);

  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  // Last 10 night/lynch resolutions, newest last, so a GM can step back more than once.
  const [undoStack, setUndoStack] = useState<GMUndoSnapshot[]>(stored?.undoStack ?? []);
  const [syncError, setSyncError] = useState<string>('');
  const [syncRetry, setSyncRetry] = useState<number>(0);
  const releaseSeatIdsRef = React.useRef<Set<string>>(new Set());
  const [decoyKey, setDecoyKey] = useState<string>('');
  const undoSnapshot = undoStack[undoStack.length - 1] ?? null;
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [hostSecret, setHostSecret] = useState<string>(() =>
    loadStoredGMHostSecret(roomId)
  );
  const hostSecretRef = React.useRef<string>(hostSecret);
  const syncQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const syncInFlightCountRef = React.useRef<number>(0);
  const pendingResetMatchRef = React.useRef<boolean>(false);

  const skipNextSyncRef = React.useRef<boolean>(false);
  const isGameStartedRef = React.useRef<boolean>(isGameStarted);
  isGameStartedRef.current = isGameStarted;

  useEffect(() => {
    if (initialRoomId) {
      const clean = initialRoomId.trim().toUpperCase();
      setRoomId(clean);
      const stored = loadStoredGMHostSecret(clean);
      hostSecretRef.current = stored;
      setHostSecret(stored);
    }
  }, [initialRoomId]);

  useEffect(() => {
    if (!showQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQrModal(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showQrModal]);

  useEffect(() => {
    if (!confirmReset) return;
    const timer = window.setTimeout(() => setConfirmReset(false), 6000);
    return () => window.clearTimeout(timer);
  }, [confirmReset]);

  const applyIncomingHostSeats = React.useCallback((incomingSeats: GMPlayerSeat[]) => {
    if (!isGameStartedRef.current) {
      skipNextSyncRef.current = true;
      setSeats(incomingSeats);
    } else {
      skipNextSyncRef.current = true;
      setSeats((prev) =>
        prev.map((s) => {
          const incoming = incomingSeats.find((inc) => inc.id === s.id);
          return incoming ? { ...s, claimedByUserId: incoming.claimedByUserId } : s;
        })
      );
    }
  }, []);

  // Subscribe to real-time updates + resilient 2.5s HTTP polling fallback AFTER hostSecret is available (BUG-05)
  useEffect(() => {
    const cleanCode = roomId.trim().toUpperCase();
    if (cleanCode.length < 3) return;
    const activeSecret = hostSecret || hostSecretRef.current || loadStoredGMHostSecret(cleanCode);
    if (!activeSecret) return;

    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'gm:host_state' && evt.room.code === cleanCode) {
        if (syncInFlightCountRef.current > 0) return;
        applyIncomingHostSeats(evt.room.seats);
      }
    });

    realtimeClient.subscribeGMHost(cleanCode, activeSecret);

    const pollInterval = window.setInterval(async () => {
      if (realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected') {
        return;
      }
      if (syncInFlightCountRef.current > 0) return;
      const secret = hostSecretRef.current || activeSecret;
      if (!secret) return;
      try {
        const res = await fetch(`/api/gm-rooms/${encodeURIComponent(cleanCode)}/host`, {
          headers: { 'x-gm-host-secret': secret },
        });
        const data = await res.json();
        if (syncInFlightCountRef.current === 0 && data?.ok && data.room?.seats) {
          applyIncomingHostSeats(data.room.seats);
        }
      } catch {
        // ignore transient network errors
      }
    }, 2500);

    return () => {
      window.clearInterval(pollInterval);
      unsub();
      realtimeClient.unsubscribeGM();
    };
  }, [roomId, hostSecret, applyIncomingHostSeats]);

  // Sync GM room state to server (cross-device live sync + strict per-player privacy + hostSecret auth)
  useEffect(() => {
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    const cleanCode = roomId.trim().toUpperCase();
    if (cleanCode.length < 3) return;

    const syncSeats = isGameStarted
      ? players.map((p, idx) => {
          const prevSeat = seats.find((s) => s.id === p.id);
          return {
            id: p.id,
            seatNumber: idx + 1,
            name: p.name,
            avatar: p.avatar,
            roleId: p.roleId,
            roleSource: (prevSeat?.roleSource || 'gm_assigned') as GMRoleSource,
            isAlive: p.isAlive,
            claimedByUserId: prevSeat?.claimedByUserId ?? null,
            ...(releaseSeatIdsRef.current.has(p.id) ? { releaseClaim: true } : {}),
          };
        })
      : seats.map((s) => (releaseSeatIdsRef.current.has(s.id) ? { ...s, releaseClaim: true } : s));
    const syncResult = isGameStarted && gameResult?.isOver ? gameResult.winner : null;

    let cancelled = false;
    const runSync = async () => {
      if (cancelled) return;
      const secret = hostSecretRef.current || loadStoredGMHostSecret(cleanCode);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (secret) headers['x-gm-host-secret'] = secret;
      const shouldResetMatch = pendingResetMatchRef.current;
      const releasedIds = Array.from(releaseSeatIdsRef.current);
      syncInFlightCountRef.current += 1;
      try {
        const res = await fetch(`/api/gm-rooms/${encodeURIComponent(cleanCode)}/sync`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            hostId,
            ...(secret ? { hostSecret: secret } : {}),
            deckMode,
            status: isGameStarted ? 'in_match' : 'setup',
            round: roundNumber,
            phase: isGameStarted ? currentPhase : 'setup',
            seats: syncSeats,
            resetMatch: shouldResetMatch,
            result: syncResult,
          }),
        });
        const data = await res.json().catch(() => null);
        if (data?.ok) {
          if (shouldResetMatch) pendingResetMatchRef.current = false;
          releasedIds.forEach((id) => releaseSeatIdsRef.current.delete(id));
          if (!cancelled) setSyncError('');
        } else if (!cancelled) {
          if (res.status === 403 && !secret && !isGameStarted) {
            // Room code collision with another host: take a fresh code.
            setRoomId('GM-' + Math.floor(1000 + Math.random() * 9000));
          } else {
            setSyncError(data?.error || (lang === 'vi' ? 'Không đồng bộ được phòng.' : 'Room sync failed.'));
          }
        }
        if (data?.ok && typeof data.hostSecret === 'string' && data.hostSecret) {
          saveStoredGMHostSecret(cleanCode, data.hostSecret);
          hostSecretRef.current = data.hostSecret;
          if (!cancelled) {
            setHostSecret((prev) => (prev === data.hostSecret ? prev : data.hostSecret));
          }
        }
      } catch {
        if (!cancelled) setSyncError(lang === 'vi' ? 'Mất kết nối máy chủ phòng.' : 'Lost connection to the room server.');
      } finally {
        syncInFlightCountRef.current = Math.max(0, syncInFlightCountRef.current - 1);
      }
    };

    syncQueueRef.current = syncQueueRef.current.then(runSync, runSync);
    return () => {
      cancelled = true;
    };
  }, [roomId, hostId, deckMode, seats, players, isGameStarted, currentPhase, roundNumber, gameResult, syncRetry]);

  const [nightActions, setNightActions] = useState<NightActions>(
    () =>
      stored?.nightActions ?? {
        wolfTargetId: null,
        secondWolfTargetId: null,
        guardTargetId: null,
        seerTargetId: null,
        witchHealTargetId: null,
        witchPoisonTargetId: null,
        cupidLovers: null,
        doppelgangerTargetId: null,
        hunterTargetId: null,
      }
  );

  const [timerSeconds, setTimerSeconds] = useState<number>(60);
  const [customDiscussDefaultSec, setCustomDiscussDefaultSec] = useState<number>(90);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);
  const [selectedLynchTargetId, setSelectedLynchTargetId] = useState<string>('');

  const [lastNightSummary, setLastNightSummary] = useState<string[]>(stored?.lastNightSummary ?? []);
  const [lastNightResult, setLastNightResult] = useState<NightResult | null>(stored?.lastNightResult ?? null);
  const [showSecretGMLog, setShowSecretGMLog] = useState<boolean>(false);
  useEffect(() => {
    const key = GM_GAME_KEY(roomId.trim().toUpperCase());
    try {
      if (isGameStarted) {
        sessionStorage.setItem(
          key,
          JSON.stringify({ players, seats, roundNumber, currentPhase, isGameStarted, nightActions, undoStack, gameResult, nightStep, wolfPupFrenzy, elderSealActive, lastNightSummary, lastNightResult })
        );
      } else {
        sessionStorage.removeItem(key);
      }
    } catch {
      // ignore quota/private mode
    }
  }, [roomId, players, seats, roundNumber, currentPhase, isGameStarted, nightActions, undoStack, gameResult, nightStep, wolfPupFrenzy, elderSealActive, lastNightSummary, lastNightResult]);

  // The moderator sits with the players: taps at night must not be audible.
  useEffect(() => {
    sound.setNight(currentPhase === 'night');
    return () => sound.setNight(false);
  }, [currentPhase]);

  const triggerRoleVoice = (roleId: RoleId) => {
    const info = sound.playRoleCallout(roleId, lang);
    setActiveCalloutBanner(`${info.sfxLabel}: "${info.quote}"`);
  };

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?gm=${encodeURIComponent(roomId)}`
      : `?gm=${encodeURIComponent(roomId)}`;

  const qrMatrix = React.useMemo(() => generateQrMatrix(joinUrl), [joinUrl]);

  const showToast = (msg: string) => {
    setCopyToast(msg);
    window.setTimeout(() => setCopyToast((prev) => (prev === msg ? '' : prev)), 2500);
  };

  const handleCopyRoomCode = () => {
    sound.playCardFlip();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(roomId).catch(() => {});
    }
    setCopiedType('code');
    showToast(lang === 'vi' ? `Đã sao chép mã phòng ${roomId}` : `Copied room code ${roomId}`);
    setTimeout(() => setCopiedType('none'), 2000);
  };

  const handleCopyJoinLink = () => {
    sound.playCardFlip();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(joinUrl).catch(() => {});
    }
    setCopiedType('link');
    showToast(lang === 'vi' ? 'Đã sao chép link phòng' : 'Copied room invite link');
    setTimeout(() => setCopiedType('none'), 2000);
  };

  const handleResetForNewMatch = () => {
    sound.playCardFlip();
    if (gameResult?.isOver) {
      addMatchHistory({
        id: 'match_' + Date.now(),
        roomId,
        date: new Date().toISOString(),
        winner: (gameResult.winner as 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw') || 'villagers',
        rounds: roundNumber,
        playersCount: players.length,
        mvp: gameResult.mvp || '',
        roster: players.map((p) => ({ name: p.name, roleId: p.roleId, isAlive: p.isAlive })),
      });
    }
    pendingResetMatchRef.current = true;
    setIsGameStarted(false);
    setGameResult(null);
    setRoundNumber(1);
    setCurrentPhase('night');
    setNightStep(0);
    setWolfPupFrenzy(false);
    setElderSealActive(false);
    setUndoStack([]);
    setConfirmReset(false);
    setLynchCascadeBanner(null);
    setLastNightSummary([]);
    setLastNightResult(null);
    setSelectedLynchTargetId('');
    setSeats((prev) => {
      if (deckMode === 'virtual_deck') {
        const roles = generateBalancedRoster(prev.length, undefined, Math.random, rolePool);
        return prev.map((s, idx) => ({
          ...s,
          isAlive: true,
          roleId: roles[idx] || 'villager',
          roleSource: 'auto_dealt' as GMRoleSource,
          elderLives: roles[idx] === 'elder' ? 2 : undefined,
        }));
      }
      return prev.map((s) => ({
        ...s,
        isAlive: true,
        roleId: null,
        roleSource: 'unassigned' as GMRoleSource,
        elderLives: undefined,
      }));
    });
  };

  const handleSwitchDeckMode = (nextMode: GMDeckMode) => {
    if (nextMode === deckMode) return;
    sound.playCardFlip();
    setDeckMode(nextMode);
    setSetupWarning('');
    if (nextMode === 'virtual_deck') {
      const roles = generateBalancedRoster(seats.length, undefined, Math.random, rolePool);
      setSeats((prev) =>
        prev.map((s, idx) => ({
          ...s,
          roleId: roles[idx] || 'villager',
          roleSource: 'auto_dealt',
          elderLives: roles[idx] === 'elder' ? 2 : undefined,
        }))
      );
    } else {
      // Physical deck mode: clear all non-self-input (stale auto_dealt) roles so players see a clean un-prefilled picker
      setSeats((prev) =>
        prev.map((s) =>
          s.roleSource === 'self_input'
            ? s
            : { ...s, roleId: null, roleSource: 'unassigned', elderLives: undefined }
        )
      );
    }
  };

  const handleSetCustomPlayerCount = (rawCount: number) => {
    const clamped = Math.max(4, Math.min(20, Math.round(rawCount) || 8));
    sound.playCardFlip();
    setSetupWarning('');
    setSeats((prev) => {
      const next = prev.slice(0, clamped);
      while (next.length < clamped) {
        const idx = next.length;
        next.push({
          id: `p_${Date.now().toString(36)}_${idx + 1}`,
          seatNumber: idx + 1,
          name: DEFAULT_PLAYERS[idx] || (lang === 'vi' ? `Người Chơi #${idx + 1}` : `Player #${idx + 1}`),
          avatar: SEAT_AVATARS[idx % SEAT_AVATARS.length],
          roleId: null,
          roleSource: 'unassigned',
          isAlive: true,
          claimedByUserId: null,
        });
      }
      if (deckMode === 'virtual_deck') {
        const roles = generateBalancedRoster(clamped, undefined, Math.random, rolePool);
        return next.map((s, i) => ({
          ...s,
          seatNumber: i + 1,
          roleId: roles[i] || 'villager',
          roleSource: 'auto_dealt',
          elderLives: roles[i] === 'elder' ? 2 : undefined,
        }));
      }
      return next.map((s, i) => ({ ...s, seatNumber: i + 1 }));
    });
  };

  const handleRegenerateRoles = (pool: RoleId[] | undefined = rolePool) => {
    sound.playCardFlip();
    setSetupWarning('');
    const newRoles = generateBalancedRoster(seats.length, undefined, Math.random, pool);
    setSeats((prev) =>
      prev.map((s, idx) => ({
        ...s,
        roleId: newRoles[idx] || 'villager',
        roleSource: 'auto_dealt',
        elderLives: newRoles[idx] === 'elder' ? 2 : undefined,
      }))
    );
  };

  const handleFillEmptyAsVillager = () => {
    sound.playCardFlip();
    setSetupWarning('');
    setSeats((prev) =>
      prev.map((s) =>
        s.roleId === null
          ? { ...s, roleId: 'villager', roleSource: 'gm_assigned' }
          : s
      )
    );
  };

  const handleAddPlayer = () => {
    if (!newNameInput.trim() || seats.length >= 20) return;
    sound.playCardFlip();
    setSetupWarning('');
    const nextSeat: GMPlayerSeat = {
      id: `p_${Date.now().toString(36)}_${seats.length + 1}`,
      seatNumber: seats.length + 1,
      name: newNameInput.trim(),
      avatar: SEAT_AVATARS[seats.length % SEAT_AVATARS.length],
      roleId: deckMode === 'virtual_deck' ? 'villager' : null,
      roleSource: deckMode === 'virtual_deck' ? 'auto_dealt' : 'unassigned',
      isAlive: true,
      claimedByUserId: null,
    };
    const updated = [...seats, nextSeat];
    if (deckMode === 'virtual_deck') {
      const roles = generateBalancedRoster(updated.length, undefined, Math.random, rolePool);
      setSeats(
        updated.map((s, idx) => ({
          ...s,
          seatNumber: idx + 1,
          roleId: roles[idx] || 'villager',
          roleSource: 'auto_dealt',
          elderLives: roles[idx] === 'elder' ? 2 : undefined,
        }))
      );
    } else {
      setSeats(updated);
    }
    setNewNameInput('');
  };

  const handleRemovePlayer = (index: number) => {
    if (seats.length <= 4) return;
    const updated = seats
      .filter((_, i) => i !== index)
      .map((s, idx) => ({ ...s, seatNumber: idx + 1 }));
    setSeats(updated);
  };

  const handleUpdatePlayerName = (index: number, nextName: string) => {
    setSeats((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, name: nextName } : s))
    );
  };

  const handleUpdateRole = (index: number, newRole: RoleId | '') => {
    setSetupWarning('');
    setSeats((prev) =>
      prev.map((s, idx) =>
        idx === index
          ? {
              ...s,
              roleId: newRole === '' ? null : newRole,
              roleSource: newRole === '' ? 'unassigned' : 'gm_assigned',
              elderLives: newRole === 'elder' ? 2 : undefined,
            }
          : s
      )
    );
  };

  const handleStartGame = () => {
    const missingSeats = seats.filter((s) => !s.roleId);
    if (missingSeats.length > 0) {
      const sampleNames = `${missingSeats
        .map((s) => s.name)
        .slice(0, 3)
        .join(', ')}${missingSeats.length > 3 ? '...' : ''}`;
      setSetupWarning(
        lang === 'vi'
          ? `Còn ${missingSeats.length} người chơi chưa có vai trò (${sampleNames}). Hãy chờ họ tự nhập bài trên máy hoặc Quản Trò chọn hộ trước khi bắt đầu Đêm 1!`
          : `${missingSeats.length} player(s) still have no role (${sampleNames}). Wait for them to self-pick on their phone or assign roles before starting Night 1!`
      );
      return;
    }

    const hasWolf = seats.some((s) => s.roleId === 'werewolf' || s.roleId === 'wolf_pup');
    if (!hasWolf) {
      setSetupWarning(
        lang === 'vi'
          ? 'Ván đấu cần có ít nhất 1 Ma Sói (hoặc Sói Con) để bắt đầu Đêm 1!'
          : 'The match needs at least 1 Werewolf (or Wolf Pup) before starting Night 1!'
      );
      return;
    }

    setSetupWarning('');
    setLynchCascadeBanner(null);
    sound.playNightBell();
    const initialPlayers: Player[] = seats.map((s) => ({
      id: s.id,
      name: s.name.trim() || (lang === 'vi' ? `Người Chơi #${s.seatNumber}` : `Player #${s.seatNumber}`),
      avatar: s.avatar,
      roleId: s.roleId || 'villager',
      isAlive: true,
      elderLives: s.roleId === 'elder' ? 2 : undefined,
    }));

    setPlayers(initialPlayers);
    setIsGameStarted(true);
    setRoundNumber(1);
    setCurrentPhase('night');
    setNightStep(0);
    setWolfPupFrenzy(false);
    setElderSealActive(false);
    setUndoStack([]);
    setConfirmReset(false);
    setNightActions({
      wolfTargetId: null,
      secondWolfTargetId: null,
      guardTargetId: null,
      seerTargetId: null,
      witchHealTargetId: null,
      witchPoisonTargetId: null,
      cupidLovers: null,
      doppelgangerTargetId: null,
      hunterTargetId: null,
    });
    setLastNightSummary([]);
    setLastNightResult(null);
    setGameResult(null);
  };

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isTimerRunning && timerSeconds > 0) {
      interval = setInterval(() => {
        setTimerSeconds((prev) => prev - 1);
      }, 1000);
    } else if (timerSeconds === 0 && isTimerRunning) {
      setIsTimerRunning(false);
      sound.playGavel();
    }
    return () => clearInterval(interval);
  }, [isTimerRunning, timerSeconds]);

  const hasCupid = roundNumber === 1 && players.some((p) => p.roleId === 'cupid');
  const hasDoppel = roundNumber === 1 && players.some((p) => p.roleId === 'doppelganger');

  interface NightStepDef {
    id: string;
    roleId: RoleId;
    title: string;
    description: string;
    prompt: string;
    isFakeCallout?: boolean;
  }

  // BUG-12: Canonical wake order: #5 Nhân Bản → #10 Cupid → #15 Bảo Vệ → #18 Thợ Săn → #20 Ma Sói & Sói Con → #30 Phù Thủy → #40 Tiên Tri
  const nightSteps: NightStepDef[] = [];

  if (hasDoppel) {
    nightSteps.push({
      id: 'doppelganger',
      roleId: 'doppelganger',
      title: lang === 'vi' ? 'Nhân Bản Thức Dậy' : 'Doppelganger Wakes Up',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Nhân Bản thức dậy, chọn 1 người làm hình mẫu."'
          : 'GM calls: "Doppelganger, wake up and choose 1 player as your role model."',
      prompt:
        lang === 'vi'
          ? 'Quản trò ghi nhớ người được chọn.'
          : 'GM records the chosen player.',
    });
  }

  if (hasCupid) {
    nightSteps.push({
      id: 'cupid',
      roleId: 'cupid',
      title: lang === 'vi' ? 'Cupid (Thần Tình Yêu) Thức Dậy' : 'Cupid Wakes Up',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Cupid thức dậy, chọn 2 người làm tình nhân."'
          : 'GM calls: "Cupid, wake up and link 2 players as Lovers."',
      prompt:
        lang === 'vi'
          ? 'Sau đó quản trò cho Cupid đi ngủ và chạm vai 2 tình nhân để họ biết nhau.'
          : 'Then put Cupid to sleep and tap the 2 Lovers on the shoulder so they recognize each other.',
    });
  }

  if (players.some((p) => p.roleId === 'bodyguard')) {
    nightSteps.push({
      id: 'bodyguard',
      roleId: 'bodyguard',
      isFakeCallout: !players.some((p) => p.roleId === 'bodyguard' && p.isAlive && !p.hasUsedPower),
      title: lang === 'vi' ? 'Bảo Vệ Thức Dậy' : 'Bodyguard Wakes Up',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Bảo Vệ thức dậy, chọn 1 người để che chở đêm nay."'
          : 'GM calls: "Bodyguard, wake up and choose 1 player to protect tonight."',
      prompt:
        lang === 'vi'
          ? 'Lưu ý: Không được bảo vệ cùng 1 người 2 đêm liên tiếp!'
          : 'Note: Cannot protect the same player two nights in a row!',
    });
  }

  if (players.some((p) => p.roleId === 'hunter')) {
    nightSteps.push({
      id: 'hunter',
      roleId: 'hunter',
      isFakeCallout: !players.some((p) => p.roleId === 'hunter' && p.isAlive && !p.hasUsedPower),
      title: lang === 'vi' ? 'Thợ Săn Thức Dậy (Ghim Đạn)' : 'Hunter Wakes Up (Night Aim)',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Thợ Săn thức dậy, chỉ 1 người để ghim đạn hoặc lắc đầu Không ghim."'
          : 'GM calls: "Hunter, wake up and mark 1 target, or shake your head for No Mark."',
      prompt:
        lang === 'vi'
          ? 'Chỉ nếu Thợ Săn chết TRONG ĐÊM NAY, người bị ghim chết theo (xuyên Bảo Vệ & Bình Cứu). Bị treo cổ ban ngày thì súng không nổ.'
          : 'Only if the Hunter dies TONIGHT does the marked target fall with them (pierces Guard & Heal). If lynched by day, the gun does not fire.',
    });
  }

  nightSteps.push({
    id: 'werewolves',
    roleId: 'werewolf',
    title:
      wolfPupFrenzy && !hideRolesForPrivacy
        ? lang === 'vi'
          ? 'Đàn Ma Sói Cuồng Nộ (Cắn 2 Nạn Nhân)'
          : 'Werewolf Pack Frenzy (Bite 2 Victims)'
        : lang === 'vi'
        ? 'Đàn Ma Sói & Sói Con Thức Dậy'
        : 'Werewolves & Wolf Pup Wake Up',
    description:
      lang === 'vi'
        ? 'Quản trò gọi: "Ma sói thức dậy, cùng thống nhất chọn nạn nhân (có thể tự cắn Sói để hack não)."'
        : 'GM calls: "Werewolves, wake up and agree on a victim tonight."',
    prompt:
      wolfPupFrenzy && !hideRolesForPrivacy
        ? lang === 'vi'
          ? "Sói Con đã chết vòng trước! Chọn tới 2 nạn nhân bị cắn đêm nay (🤫 Không đọc to 'Cuồng Nộ' cho cả làng nghe!):"
          : "The Wolf Pup fell last round! Pick up to 2 victims tonight (🤫 Do not announce 'Frenzy' out loud to the village!):"
        : lang === 'vi'
        ? 'Chọn người bị bầy sói thống nhất cắn đêm nay:'
        : 'Select the player bitten by the Werewolf pack tonight:',
  });

  if (players.some((p) => p.roleId === 'witch')) {
    nightSteps.push({
      id: 'witch',
      roleId: 'witch',
      isFakeCallout: !players.some((p) => p.roleId === 'witch' && p.isAlive && !p.hasUsedPower),
      title: lang === 'vi' ? 'Phù Thủy Thức Dậy' : 'Witch Wakes Up',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Phù Thủy thức dậy, người này bị sói cắn. Có cứu không? Có đầu độc ai không?"'
          : 'GM calls: "Witch, wake up — this player was bitten. Use Heal? Use Poison?"',
      prompt:
        lang === 'vi'
          ? 'Ghi nhận quyết định dùng bình Cứu / bình Độc (mỗi bình 1 lần):'
          : 'Record Heal / Poison potion usage (1 use each per match):',
    });
  }

  if (players.some((p) => p.roleId === 'seer')) {
    nightSteps.push({
      id: 'seer',
      roleId: 'seer',
      isFakeCallout: !players.some((p) => p.roleId === 'seer' && p.isAlive && !p.hasUsedPower),
      title: lang === 'vi' ? 'Tiên Tri Thức Dậy' : 'Seer Wakes Up',
      description:
        lang === 'vi'
          ? 'Quản trò gọi: "Tiên Tri thức dậy, chọn 1 người muốn soi."'
          : 'GM calls: "Seer, wake up and point to 1 player to inspect."',
      prompt:
        lang === 'vi'
          ? 'Quản trò ra dấu: Ngón cái lên = Dân Làng, Chỉ xuống = Ma Sói:'
          : 'GM signals: Thumbs up = Villager, Thumbs down = Werewolf:',
    });
  }

  const privacyToast = (specific: string) =>
    showToast(hideRolesForPrivacy ? (lang === 'vi' ? '⚠️ Lựa chọn không hợp lệ' : '⚠️ Invalid choice') : specific);

  const safeNightStepIndex = Math.min(nightStep, Math.max(0, nightSteps.length - 1));
  const activeNightStep = nightSteps[safeNightStepIndex];
  useEffect(() => setDecoyKey(''), [activeNightStep?.id, roundNumber]);

  const captureUndoSnapshot = (label: string): GMUndoSnapshot => ({
    label,
    players: players.map((p) => ({ ...p })),
    roundNumber,
    currentPhase,
    nightStep: safeNightStepIndex,
    wolfPupFrenzy,
    elderSealActive,
    nightActions: {
      ...nightActions,
      cupidLovers: nightActions.cupidLovers
        ? ([...nightActions.cupidLovers] as [string, string])
        : null,
    },
    lastNightSummary: [...lastNightSummary],
    lastNightResult,
    selectedLynchTargetId,
    timerSeconds,
  });

  const pushUndoSnapshot = (label: string) =>
    setUndoStack((stack) => [...stack, captureUndoSnapshot(label)].slice(-10));

  const handleUndoLastStep = () => {
    if (!undoSnapshot) return;
    sound.playCardFlip();
    setPlayers(undoSnapshot.players);
    setRoundNumber(undoSnapshot.roundNumber);
    setCurrentPhase(undoSnapshot.currentPhase);
    setNightStep(undoSnapshot.nightStep);
    setWolfPupFrenzy(undoSnapshot.wolfPupFrenzy);
    setElderSealActive(undoSnapshot.elderSealActive);
    setNightActions(undoSnapshot.nightActions);
    setLastNightSummary(undoSnapshot.lastNightSummary);
    setLastNightResult(undoSnapshot.lastNightResult);
    setSelectedLynchTargetId('');
    setTimerSeconds(undoSnapshot.timerSeconds);
    setIsTimerRunning(false);
    setGameResult(null);
    setLynchCascadeBanner(null);
    setUndoStack((stack) => stack.slice(0, -1));
    showToast(lang === 'vi' ? `Đã hoàn tác: ${undoSnapshot.label}` : `Undid: ${undoSnapshot.label}`);
  };

  const recordVictory = (
    winCheck: { isOver: boolean; winner: string | null; reason: string },
    _rosterPlayers: Player[],
    mvpLabel: string
  ) => {
    setGameResult({ ...winCheck, mvp: mvpLabel });
    sound.playGavel(); // the moderator is a spectator
    confetti({ particleCount: 95, spread: 75 });
  };

  const handleResolveNight = () => {
    pushUndoSnapshot(lang === 'vi' ? `Kết thúc Đêm ${roundNumber}` : `End of Night ${roundNumber}`);
    sound.playDayGong();
    const { updatedPlayers, result } = resolveNightActions(players, nightActions, {
      wolfPupTriggered: wolfPupFrenzy,
      roundNumber,
      elderSealActive,
    });

    setPlayers(updatedPlayers);
    setLastNightSummary(result.summary);
    setLastNightResult(result);
    setShowSecretGMLog(false);
    setWolfPupFrenzy(Boolean(result.wolfPupTriggeredNextNight));
    setCurrentPhase('day');
    setTimerSeconds(customDiscussDefaultSec);
    setIsTimerRunning(false);

    const winCheck = checkWinCondition(updatedPlayers);
    if (winCheck.isOver) {
      recordVictory(winCheck, updatedPlayers, lang === 'vi' ? 'Quản Trò Vận Hành' : 'Game Master');
    }
  };

  const handleExecuteLynch = () => {
    if (!selectedLynchTargetId) return;

    const target = players.find((p) => p.id === selectedLynchTargetId);
    if (!target) return;

    pushUndoSnapshot(
      lang === 'vi'
        ? `Treo cổ ${target.name} (Ngày ${roundNumber})`
        : `Execute ${target.name} (Day ${roundNumber})`
    );
    sound.playGavel();

    const {
      updatedPlayers,
      wolfPupTriggeredNextNight,
      elderLynchedPenalty,
      cascadeMessages,
    } = applyDayLynch(players, selectedLynchTargetId, { elderSealActive });

    if (elderLynchedPenalty) {
      setElderSealActive(true);
    }
    if (wolfPupTriggeredNextNight) {
      setWolfPupFrenzy(true);
    }
    if (cascadeMessages.length > 0) {
      setLastNightSummary((prev) => [...prev, ...cascadeMessages]);
    }

    // Public cue for the narrator: who else fell with the lynched player (Hunter bullet / Lover). Cause stays secret.
    const alsoFallen = updatedPlayers
      .filter((p) => !p.isAlive && p.id !== target.id && players.find((b) => b.id === p.id)?.isAlive)
      .map((p) => p.name);
    const cascadeNotice =
      alsoFallen.length > 0
        ? lang === 'vi'
          ? `💀 Đọc to cho cả làng: ${target.name} bị treo cổ — đồng thời tử trận theo: ${alsoFallen.join(', ')} (không nêu nguyên nhân ẩn).`
          : `💀 Read aloud to the village: ${target.name} was executed — also eliminated: ${alsoFallen.join(', ')} (keep hidden cause secret).`
        : null;

    setPlayers(updatedPlayers);
    const lynchedId = selectedLynchTargetId;
    setSelectedLynchTargetId('');

    // Tanner wins immediately on lynch (auto-fired Hunter mark already applied inside applyDayLynch)
    if (target.roleId === 'tanner') {
      const tannerWin = checkWinCondition(updatedPlayers, lynchedId);
      if (tannerWin.isOver) {
        setLynchCascadeBanner(cascadeNotice);
        recordVictory(tannerWin, updatedPlayers, target.name);
        return;
      }
    }

    const winCheck = checkWinCondition(updatedPlayers, lynchedId);
    if (winCheck.isOver) {
      setLynchCascadeBanner(cascadeNotice);
      recordVictory(winCheck, updatedPlayers, target.name);
    } else {
      handleNextNight({ preserveLynchBanner: Boolean(cascadeNotice) });
      setLynchCascadeBanner(cascadeNotice);
    }
  };

  const handleNextNight = (options?: { preserveLynchBanner?: boolean }) => {
    sound.playNightBell();
    setSelectedLynchTargetId('');
    if (!options?.preserveLynchBanner) {
      setLynchCascadeBanner(null);
    }
    setRoundNumber((r) => r + 1);
    setCurrentPhase('night');
    setNightStep(0);
    setNightActions({
      wolfTargetId: null,
      secondWolfTargetId: null,
      guardTargetId: null,
      seerTargetId: null,
      witchHealTargetId: null,
      witchPoisonTargetId: null,
      cupidLovers: null,
      doppelgangerTargetId: null,
      hunterTargetId: null,
    });
    setLastNightSummary([]);
    setLastNightResult(null);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 text-parchment-100">
      {/* Header Banner */}
      <div className="bg-wood-900 border border-wood-border rounded-2xl p-4 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Shield className="w-5 h-5" />
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold text-parchment-100">
              {t.gmAssistant}
            </h2>
            <button
              type="button"
              data-testid="gm-privacy-shield-btn"
              aria-pressed={hideRolesForPrivacy}
              aria-label={hideRolesForPrivacy ? t.gmShowRoles : t.gmHideRoles}
              onClick={() => {
                sound.playCardFlip();
                setHideRolesForPrivacy((prev) => {
                  const next = !prev;
                  if (next) setShowSecretGMLog(false);
                  return next;
                });
              }}
              className={`px-3 py-1.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors ${
                hideRolesForPrivacy
                  ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                  : 'bg-wood-800 hover:bg-wood-700 border-amber-500/50 text-parchment-100'
              }`}
            >
              {hideRolesForPrivacy ? (
                <>
                  <Eye className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>{t.gmShowRoles.replace(/^👁️\s*/, '')}</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>{t.gmHideRoles.replace(/^🙈\s*/, '')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="bg-wood-950 border border-wood-border rounded-xl px-4 py-2.5 flex items-center gap-3.5">
          {/* BUG-16: Real scannable offline QR code pointing directly to ?gm=ROOM_CODE */}
          <button
            type="button"
            data-testid="gm-room-qr"
            onClick={() => {
              sound.playCardFlip();
              setShowQrModal(true);
            }}
            title={`${t.gmZoomQr} (${roomId})`}
            aria-label={`${t.gmZoomQr} (${roomId})`}
            className="bg-white p-1.5 rounded-lg shrink-0 border border-amber-400/50 shadow cursor-pointer hover:ring-2 hover:ring-amber-400 transition-all"
          >
            <svg
              width={64}
              height={64}
              viewBox={`0 0 ${qrMatrix.length + 2} ${qrMatrix.length + 2}`}
              shapeRendering="crispEdges"
              role="img"
              aria-label={`QR ${roomId}`}
            >
              <rect
                x={0}
                y={0}
                width={qrMatrix.length + 2}
                height={qrMatrix.length + 2}
                fill="#ffffff"
              />
              {qrMatrix.map((row, y) =>
                row.map((cell, x) =>
                  cell ? (
                    <rect
                      key={`${x}-${y}`}
                      x={x + 1}
                      y={y + 1}
                      width={1}
                      height={1}
                      fill="#18110d"
                    />
                  ) : null
                )
              )}
            </svg>
          </button>

          <div className="text-left space-y-1.5">
            <span className="text-xs uppercase font-bold text-parchment-200 tracking-wider block">
              {t.gmRoomCodeQrLabel}
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                data-testid="gm-host-room-code"
                className="text-base font-mono font-extrabold text-amber-300 tracking-widest"
              >
                {roomId}
              </span>
              <button
                type="button"
                onClick={handleCopyRoomCode}
                className="px-2 py-0.5 rounded bg-wood-800 hover:bg-wood-700 text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
              >
                {copiedType === 'code' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedType === 'code' ? t.gmCopied : t.gmCopyCode}</span>
              </button>
              <button
                type="button"
                data-testid="gm-zoom-qr-btn"
                onClick={() => {
                  sound.playCardFlip();
                  setShowQrModal(true);
                }}
                className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-bold text-parchment-100 flex items-center gap-1 cursor-pointer"
              >
                <ZoomIn className="w-3 h-3" />
                <span>{t.gmZoomQr.replace(/^🔍\s*/, '')}</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="gm-copy-join-link-btn"
                onClick={handleCopyJoinLink}
                className="text-xs text-sky-300 hover:text-sky-200 flex items-center gap-1 font-semibold cursor-pointer"
              >
                {copiedType === 'link' ? <Check className="w-3 h-3 text-emerald-400" /> : <Link2 className="w-3 h-3" />}
                <span>{copiedType === 'link' ? t.gmCopiedLink : t.gmCopyLink}</span>
              </button>
              <span className="text-parchment-muted">·</span>
              <a
                href={joinUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="gm-open-player-view-btn"
                className="text-xs text-amber-400 hover:text-gold-400 underline flex items-center gap-1 font-semibold cursor-pointer"
              >
                <Smartphone className="w-3 h-3" />
                <span>{t.gmPlayerViewBtn}</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {copyToast && (
        <div
          role="status"
          data-testid="gm-copy-toast"
          className="fixed top-4 left-1/2 [transform:translateX(-50%)] z-50 px-4 py-2.5 rounded-xl bg-emerald-950/95 border border-emerald-400/70 text-xs font-extrabold text-emerald-100 shadow-2xl flex items-center gap-2 max-w-[92vw]"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{copyToast}</span>
        </div>
      )}

      {lynchCascadeBanner && (
        <div
          role="alert"
          data-testid="gm-lynch-cascade-banner"
          className="px-4 py-3 rounded-2xl bg-rose-950/90 border-2 border-rose-400/80 text-xs sm:text-sm font-extrabold text-rose-100 shadow-xl flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2 leading-snug">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <span>{lynchCascadeBanner}</span>
          </div>
          <button
            type="button"
            data-testid="gm-dismiss-lynch-banner-btn"
            aria-label={lang === 'vi' ? 'Đóng thông báo' : 'Dismiss banner'}
            onClick={() => setLynchCascadeBanner(null)}
            className="p-1 rounded-lg bg-rose-900/80 hover:bg-rose-800 text-rose-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {syncError && (
        <div role="alert" data-testid="gm-sync-error" className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 font-semibold flex items-center justify-between gap-2">
          <span>{syncError}</span>
          <button type="button" onClick={() => setSyncRetry((n) => n + 1)} className="px-2.5 py-1 rounded-lg bg-rose-800 hover:bg-rose-700 text-rose-50 cursor-pointer">
            {lang === 'vi' ? 'Thử lại' : 'Retry'}
          </button>
        </div>
      )}

      {/* Soundboard & Role Voice Callouts Bar for Real-Life GM */}
      <div className="bg-wood-950 border border-wood-border rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Volume2 className="w-4 h-4 text-rose-400" />
            {t.gmSoundboardTitle}
          </span>
        </div>

        <div className="px-3 py-2 rounded-xl bg-rose-950/40 border border-rose-800/50 text-xs text-parchment-100 font-medium flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{activeCalloutBanner || defaultCalloutHint}</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { role: 'werewolf', Icon: PawPrint, viLabel: 'Gọi Sói Hú' },
              { role: 'witch', Icon: FlaskConical, viLabel: 'Gọi Phù Thủy Ma Mị' },
              { role: 'hunter', Icon: Crosshair, viLabel: 'Thợ Săn: "Tao có súng!"' },
              { role: 'seer', Icon: Eye, viLabel: 'Gọi Tiên Tri' },
              { role: 'bodyguard', Icon: Shield, viLabel: 'Gọi Bảo Vệ' },
              { role: 'cupid', Icon: Heart, viLabel: 'Gọi Cupid' },
            ] as { role: RoleId; Icon: LucideIcon; viLabel: string }[]
          ).map((item) => (
            <button
              key={item.role}
              type="button"
              onClick={() => triggerRoleVoice(item.role)}
              className="px-3 py-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border hover:border-wood-border-active text-xs font-semibold text-parchment-100 transition-all cursor-pointer inline-flex items-center gap-1.5"
            >
              <item.Icon className="w-3.5 h-3.5 text-gold-400" aria-hidden />
              {lang === 'vi' ? item.viLabel : ROLES[item.role].name[lang] || ROLES[item.role].name.en}
            </button>
          ))}
        </div>
      </div>

      {!isGameStarted ? (
        <div
          data-testid="gm-setup-panel"
          className="bg-wood-900 border border-wood-border rounded-2xl p-5 shadow-xl space-y-5"
        >
          {/* Real-Life Deck Mode Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3 bg-wood-950 border border-wood-border rounded-2xl p-2">
            <button
              type="button"
              data-testid="gm-mode-virtual-deck-btn"
              onClick={() => handleSwitchDeckMode('virtual_deck')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                deckMode === 'virtual_deck'
                  ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                  : 'bg-wood-900/60 border-wood-border text-parchment-200 hover:text-parchment-100'
              }`}
            >
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-gold-400" aria-hidden />
                <span>{t.gmVirtualDeckTitle}</span>
              </div>
              <p className="text-xs text-parchment-200 mt-1 leading-relaxed">
                {t.virtualCardsDesc} (<strong className="text-amber-300 font-mono">{roomId}</strong>)
              </p>
            </button>

            <button
              type="button"
              data-testid="gm-mode-physical-cards-btn"
              onClick={() => handleSwitchDeckMode('physical_cards')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                deckMode === 'physical_cards'
                  ? 'bg-gold-400/15 border-wood-border-active text-parchment-100'
                  : 'bg-wood-900/60 border-wood-border text-parchment-200 hover:text-parchment-100'
              }`}
            >
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-forest-500" aria-hidden />
                <span>{t.gmPhysicalCardsTitle}</span>
              </div>
              <p className="text-xs text-parchment-200 mt-1 leading-relaxed">
                {t.roomId}: <strong className="text-emerald-300 font-mono">{roomId}</strong>
              </p>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between border-b border-wood-border pb-3 gap-3">
            <div>
              <h3 className="text-base font-bold text-parchment-100 flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                <span>{t.gmPlayerListTitle} ({seats.length})</span>
                <span className="text-xs font-mono text-emerald-300 bg-emerald-950/80 border border-emerald-500/40 px-2 py-0.5 rounded-lg">
                  <Smartphone className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{seats.filter((s) => Boolean(s.claimedByUserId)).length}/{seats.length}
                </span>
              </h3>
            </div>

            {deckMode === 'virtual_deck' && (<RolePoolPicker value={rolePool} onChange={(pool) => { setRolePool(pool); handleRegenerateRoles(pool); }} lang={lang} playerCount={seats.length} />)}
            {/* Quick Presets + Custom Player Count Selector (4..20 players) */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-wood-950 border border-wood-border rounded-xl p-1">
                {[6, 8, 10, 12].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleSetCustomPlayerCount(cnt)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                      seats.length === cnt
                        ? 'bg-amber-500 text-wood-950 shadow'
                        : 'text-parchment-200 hover:text-gold-400'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>

              {/* Custom Number Stepper & Input */}
              <div className="flex items-center gap-1 bg-wood-950 border border-amber-500/40 rounded-xl px-2 py-1">
                <span className="text-xs font-bold uppercase text-amber-400 mr-1">
                  {t.gmCustomCount}
                </span>
                <button
                  type="button"
                  data-testid="gm-custom-count-dec"
                  onClick={() => handleSetCustomPlayerCount(seats.length - 1)}
                  disabled={seats.length <= 4}
                  className="p-1 rounded bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-parchment-100 cursor-pointer"
                  aria-label="-1"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <NumericDraftInput
                  min={4}
                  max={20}
                  data-testid="gm-custom-count-input"
                  aria-label={t.gmPlayerListTitle}
                  value={seats.length}
                  onCommit={handleSetCustomPlayerCount}
                  className="w-11 text-center bg-wood-950 border border-wood-border rounded-lg py-0.5 text-xs font-mono font-extrabold text-amber-300 focus:outline-none focus:border-wood-border-active"
                />
                <button
                  type="button"
                  data-testid="gm-custom-count-inc"
                  onClick={() => handleSetCustomPlayerCount(seats.length + 1)}
                  disabled={seats.length >= 20}
                  className="p-1 rounded bg-wood-800 hover:bg-wood-700 disabled:opacity-40 text-parchment-100 cursor-pointer"
                  aria-label="+1"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {(() => {
                const assigned = seats.filter((x) => x.roleId).map((x) => x.roleId as RoleId);
                const sc = rosterBalance(assigned);
                const vi = lang === 'vi';
                const [label, cls] =
                  Math.abs(sc) <= BALANCE_TOLERANCE
                    ? [vi ? 'Cân bằng' : 'Balanced', 'text-emerald-300 border-emerald-600/50']
                    : sc > 0
                    ? [vi ? 'Lợi Dân' : 'Village-favored', 'text-sky-300 border-sky-600/50']
                    : [vi ? 'Lợi Sói' : 'Wolf-favored', 'text-rose-300 border-rose-600/50'];
                return (
                  <span
                    data-testid="gm-balance-score"
                    aria-live="polite"
                    className={`px-2.5 py-1.5 rounded-xl bg-wood-950 border text-xs font-bold ${cls}`}
                  >
                    ⚖️ {vi ? 'Cân bằng' : 'Balance'}: {sc > 0 ? '+' : ''}{sc} · {label}
                    {assigned.length < seats.length ? (vi ? ' (chưa đủ vai)' : ' (incomplete)') : ''}
                  </span>
                );
              })()}

              {deckMode === 'virtual_deck' ? (
                <button
                  type="button"
                  onClick={() => handleRegenerateRoles()}
                  className="px-3 py-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 text-xs font-semibold text-amber-300 border border-wood-border flex items-center gap-1.5 cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>{t.gmReshuffleRoles}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleFillEmptyAsVillager}
                  className="px-3 py-1.5 rounded-xl bg-wood-800 hover:bg-wood-700 text-xs font-semibold text-emerald-300 border border-wood-border flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t.gmFillVillagers}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={newNameInput}
              onChange={(e) => setNewNameInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddPlayer()}
              placeholder={t.gmAddPlayerPlaceholder}
              className="flex-1 bg-wood-950 border border-wood-border rounded-xl px-3 py-2 text-xs text-parchment-100 focus:outline-none focus:border-amber-500"
            />
            <button
              type="button"
              onClick={handleAddPlayer}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-wood-950 font-bold rounded-xl text-xs flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t.gmAddBtn}</span>
            </button>
          </div>

          {duplicateNames.length > 0 && (
            <div
              role="alert"
              data-testid="gm-duplicate-names-warning"
              className="px-3 py-2 rounded-xl bg-amber-950/75 border border-amber-400/70 text-xs text-parchment-100 font-bold"
            >
              {lang === 'vi'
                ? `⚠️ Tên trùng lặp: ${duplicateNames.join(', ')} — Hãy đổi tên để tránh nhầm lẫn khi gọi vai & treo cổ.`
                : `⚠️ Duplicate names: ${duplicateNames.join(', ')} — Rename players to avoid confusion during callouts & lynching.`}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {seats.map((seat, idx) => {
              const roleDef = seat.roleId ? ROLES[seat.roleId] : null;
              const isJoined = Boolean(seat.claimedByUserId);
              const isDuplicateName = duplicateNameKeySet.has(seat.name.trim().toLowerCase());

              return (
                <div
                  key={seat.id}
                  data-testid={`gm-seat-card-${idx + 1}`}
                  className={`bg-wood-950 border rounded-xl p-3 flex flex-col justify-between gap-2 ${
                    isDuplicateName
                      ? 'border-amber-400/80'
                      : seat.roleId === null
                      ? 'border-amber-500/40'
                      : isJoined
                      ? 'border-emerald-500/45'
                      : 'border-wood-border'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold font-mono text-amber-400">#{idx + 1}</span>
                      {isJoined && (
                        <span
                          className="text-xs px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/50 font-bold"
                          title={
                            lang === 'vi'
                              ? 'Người chơi đã mở thẻ trên điện thoại'
                              : 'Player has opened their card on mobile'
                          }
                        >
                          <Smartphone className="w-3.5 h-3.5 inline -mt-0.5 mr-1" aria-hidden />{lang === 'vi' ? 'Đã vào' : 'Joined'}
                        </span>
                      )}
                      {seat.roleSource === 'self_input' && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-600/50 font-bold">
                          {lang === 'vi' ? '✍️ Tự nhập' : '✍️ Self-pick'}
                        </span>
                      )}
                    </div>
                    {isJoined && (
                      <button
                        type="button"
                        onClick={() => {
                          releaseSeatIdsRef.current.add(seat.id);
                          setSeats((prev) => prev.map((x) => (x.id === seat.id ? { ...x, claimedByUserId: null, ...(x.roleSource === 'self_input' ? { roleId: null, roleSource: 'unassigned' as GMRoleSource, elderLives: undefined } : {}) } : x)));
                        }}
                        className="text-xs px-1.5 py-0.5 rounded bg-wood-900 text-parchment-200 border border-wood-border font-bold cursor-pointer"
                      >
                        {lang === 'vi' ? 'Gỡ ghế' : 'Free seat'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemovePlayer(idx)}
                      disabled={seats.length <= 4}
                      className="text-parchment-muted hover:text-rose-400 disabled:opacity-30 p-1 rounded cursor-pointer"
                      title={lang === 'vi' ? 'Xóa người này' : 'Remove player'}
                      aria-label={lang === 'vi' ? `Xóa ${seat.name}` : `Remove ${seat.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <input
                      type="text"
                      value={seat.name}
                      onChange={(e) => handleUpdatePlayerName(idx, e.target.value)}
                      aria-label={
                        lang === 'vi' ? `Tên người chơi #${idx + 1}` : `Player #${idx + 1} name`
                      }
                      className={`w-full bg-wood-950/90 border focus:border-amber-500 rounded-lg px-2 py-1 font-semibold text-xs text-parchment-100 focus:outline-none ${
                        isDuplicateName ? 'border-amber-400' : 'border-wood-border'
                      }`}
                    />
                    {hideRolesForPrivacy ? (
                      <div className="w-full bg-wood-900/90 border border-wood-border text-xs font-mono font-bold text-parchment-200 rounded-lg px-2 py-1.5">
                        {t.gmHiddenMask}
                      </div>
                    ) : (
                      <select
                        value={seat.roleId || ''}
                        onChange={(e) => handleUpdateRole(idx, e.target.value as RoleId | '')}
                        aria-label={`${seat.name}`}
                        className={`w-full bg-wood-900 border text-xs font-bold rounded-lg px-2 py-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 ${
                          seat.roleId
                            ? 'border-wood-border text-amber-300'
                            : 'border-amber-500/60 text-parchment-200'
                        }`}
                      >
                        <option value="">{t.gmSelectRolePlaceholder}</option>
                        {Object.values(ROLES).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name[lang] || r.name.en} ({ROLE_BALANCE[r.id] > 0 ? '+' : ''}{ROLE_BALANCE[r.id]})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <span className="text-xs text-parchment-200 font-mono">
                    {hideRolesForPrivacy
                      ? t.gmHiddenMask
                      : roleDef
                      ? getRoleBadge(roleDef.id, lang)
                      : t.gmUnassignedRole}
                  </span>
                </div>
              );
            })}
          </div>

          {setupWarning && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-950/60 border border-amber-500/60 text-xs text-parchment-100 font-semibold flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{setupWarning}</span>
            </div>
          )}

          {/* Spacer so fixed mobile CTA bar never hides the last player card */}
          <div className="h-20 sm:hidden" aria-hidden="true" />

          <div className="fixed bottom-2 inset-x-3 z-30 px-3 py-2.5 rounded-2xl bg-wood-900/95 backdrop-blur-sm border border-amber-500/40 shadow-2xl sm:static sm:inset-auto sm:mx-0 sm:px-0 sm:py-0 sm:pt-3 sm:rounded-none sm:bg-transparent sm:backdrop-blur-none sm:border-0 sm:border-t sm:border-wood-border sm:shadow-none flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="text-xs text-parchment-200">
              {t.roomId}: <strong className="text-amber-300 font-mono">{roomId}</strong>
            </div>

            <button
              type="button"
              data-testid="gm-start-match-btn"
              onClick={handleStartGame}
              className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 font-extrabold text-xs shadow-lg flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-wood-950" />
              <span>{t.gmStartMatchBtn}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-wood-900 border border-wood-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                  currentPhase === 'night'
                    ? 'bg-rose-950 border-rose-500/50 text-rose-300'
                    : 'bg-amber-950 border-amber-500/50 text-amber-300'
                }`}
              >
                {currentPhase === 'night' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-base text-parchment-100">
                    {currentPhase === 'night'
                      ? `${t.gmNightTitlePrefix} ${roundNumber}`
                      : `${t.gmDayTitlePrefix} ${roundNumber}`}
                  </span>
                </div>
                <p className="text-xs text-parchment-200">
                  {currentPhase === 'night' ? t.gmNightOrderHint : t.gmDayPhaseHint}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {undoSnapshot && (
                <button
                  type="button"
                  data-testid="gm-undo-btn"
                  onClick={handleUndoLastStep}
                  title={t.gmUndoBtn}
                  className="px-3 py-1.5 rounded-lg bg-amber-950/80 hover:bg-amber-900/80 border border-amber-500/50 text-xs font-bold text-parchment-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>
                    {t.gmUndoBtn.replace(/^↩️\s*/, '')}
                    {undoStack.length > 1 ? ` (${undoStack.length})` : ''}
                  </span>
                </button>
              )}

              {confirmReset ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="gm-confirm-reset-btn"
                    onClick={handleResetForNewMatch}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 border border-rose-400 text-xs font-extrabold text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{t.gmConfirmResetBtn}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="gm-cancel-reset-btn"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-semibold text-parchment-200 cursor-pointer"
                  >
                    {t.gmCancelBtn}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="gm-reset-match-btn"
                  onClick={() => setConfirmReset(true)}
                  className="px-3 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs text-parchment-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t.gmResetMatchBtn}
                </button>
              )}
            </div>
          </div>

          {currentPhase === 'night' && (
            <div className="bg-wood-900 border border-rose-950/80 rounded-2xl p-5 shadow-xl space-y-4">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {nightSteps.map((step, idx) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => {
                      setNightStep(idx);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                      safeNightStepIndex === idx
                        ? 'bg-rose-700 text-white'
                        : 'bg-wood-800 text-parchment-200 hover:text-white'
                    }`}
                  >
                    <span>#{idx + 1}</span>
                    <span>{ROLES[step.roleId].name[lang] || ROLES[step.roleId].name.vi}</span>
                  </button>
                ))}
              </div>

              {activeNightStep && (
                <div className="bg-wood-950 border border-wood-border rounded-xl p-4 space-y-4">
                  <div className="flex items-center justify-between border-b border-wood-border pb-3">
                    <div>
                      <span className="text-xs font-bold text-rose-400 uppercase tracking-widest">
                        {t.gmStepLabel} {safeNightStepIndex + 1} / {nightSteps.length}
                      </span>
                      <h4 className="text-base font-bold text-parchment-100">
                        {lang === 'vi'
                          ? activeNightStep.title
                          : ROLES[activeNightStep.roleId].name[lang] || activeNightStep.title}
                      </h4>
                    </div>
                    <button
                      type="button"
                      data-testid="gm-play-callout-btn"
                      onClick={() => triggerRoleVoice(activeNightStep.roleId)}
                      className="px-3 py-1.5 rounded-lg bg-rose-900/60 hover:bg-rose-800 border border-rose-500/40 text-xs font-bold text-rose-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-rose-300" />
                      <span>{t.gmPlayCalloutBtn.replace(/^🔊\s*/, '')}</span>
                    </button>
                  </div>

                  <div className="bg-rose-950/40 border border-rose-900/50 rounded-xl p-3 text-xs text-rose-200 space-y-1">
                    <p className="font-semibold">{activeNightStep.description}</p>
                    <p className="text-amber-300 italic">
                      🎙️ {lang === 'vi' ? 'Thoại mẫu' : 'Sample callout'}: &ldquo;
                      {ROLE_CALLOUT_LINES[activeNightStep.roleId]?.quotes?.[lang] ||
                        ROLE_CALLOUT_LINES[activeNightStep.roleId]?.quote}
                      &rdquo;
                    </p>
                    <p className="text-parchment-200 mt-1">{activeNightStep.prompt}</p>
                  </div>

                  {activeNightStep.isFakeCallout && !hideRolesForPrivacy && (
                    <div
                      data-testid="gm-fake-callout-banner"
                      className={`rounded-xl p-3 text-xs font-semibold border ${
                        hideRolesForPrivacy
                          ? 'bg-wood-900/80 border-wood-border text-parchment-200'
                          : 'bg-amber-950/60 border-amber-500/60 text-parchment-100'
                      }`}
                    >
                      {hideRolesForPrivacy
                        ? lang === 'vi'
                          ? '🎭 Bước gọi đêm (chế độ chống nhìn trộm)'
                          : '🎭 Night callout step (privacy mode)'
                        : lang === 'vi'
                        ? '🎭 GỌI GIẢ CHỐNG LỘ VAI: Vai này đã bị loại hoặc mất năng lực — Quản Trò vẫn hãy gọi to và đếm nhẩm 5–10 giây như bình thường để không làm lộ danh tính người chết, rồi bấm Bước Tiếp Theo!'
                        : '🎭 FAKE CALLOUT (ANTI-LEAK): This role is eliminated or sealed — still call it aloud and pause 5–10 seconds normally so dead roles stay hidden, then press Next Step!'}
                    </div>
                  )}

                  {activeNightStep.roleId === 'cupid' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {players.map((p) => {
                        const isSelected = nightActions.cupidLovers?.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            onClick={() => {
                              const current = nightActions.cupidLovers;
                              if (isSelected) {
                                setNightActions({ ...nightActions, cupidLovers: null });
                              } else if (!current || !current[0]) {
                                setNightActions({
                                  ...nightActions,
                                  cupidLovers: [p.id, ''] as unknown as [string, string],
                                });
                              } else if (current[0] && !current[1]) {
                                setNightActions({
                                  ...nightActions,
                                  cupidLovers: [current[0], p.id],
                                });
                              } else {
                                setNightActions({
                                  ...nightActions,
                                  cupidLovers: [p.id, ''] as unknown as [string, string],
                                });
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-rose-900/70 border-rose-500 text-rose-100'
                                : 'bg-wood-900 border-wood-border text-parchment-200'
                            }`}
                          >
                            <Heart className="w-3.5 h-3.5 text-rose-400" />
                            <span>{p.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeNightStep.roleId === 'doppelganger' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {players
                        .filter((p) => p.isAlive)
                        .map((p) => {
                          const isSelected = nightActions.doppelgangerTargetId === p.id;
                          return (
                            <button
                              key={p.id}
                              onClick={() => {
                                if (p.roleId === 'doppelganger') {
                                  privacyToast(
                                    lang === 'vi'
                                      ? '🪞 Nhân Bản không thể tự chọn chính mình!'
                                      : '🪞 Doppelganger cannot select themselves!'
                                  );
                                  return;
                                }
                                setNightActions({
                                  ...nightActions,
                                  doppelgangerTargetId: isSelected ? null : p.id,
                                });
                              }}
                              className={`p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                                isSelected
                                  ? 'bg-purple-950 border-purple-500 text-purple-200'
                                  : 'bg-wood-900 border-wood-border text-parchment-200'
                              }`}
                            >
                              {p.name}
                            </button>
                          );
                        })}
                    </div>
                  )}

                  {activeNightStep.roleId === 'werewolf' && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {players
                        .filter((p) => p.isAlive)
                        .map((p) => {
                          const isPrimary = nightActions.wolfTargetId === p.id;
                          const isSecondary = nightActions.secondWolfTargetId === p.id;
                          return (
                            <button
                              key={p.id}
                              onClick={() => {
                                setNightActions((prev) => {
                                  let nextWolf = prev.wolfTargetId;
                                  let nextSecond = prev.secondWolfTargetId;
                                  if (isPrimary) {
                                    nextWolf = null;
                                  } else if (isSecondary) {
                                    nextSecond = null;
                                  } else if (!prev.wolfTargetId) {
                                    nextWolf = p.id;
                                  } else if (wolfPupFrenzy && !prev.secondWolfTargetId) {
                                    nextSecond = p.id;
                                  } else {
                                    nextWolf = p.id;
                                  }
                                  const keepHeal =
                                    prev.witchHealTargetId &&
                                    (prev.witchHealTargetId === nextWolf ||
                                      (wolfPupFrenzy && prev.witchHealTargetId === nextSecond))
                                      ? prev.witchHealTargetId
                                      : null;
                                  return {
                                    ...prev,
                                    wolfTargetId: nextWolf,
                                    secondWolfTargetId: nextSecond,
                                    witchHealTargetId: keepHeal,
                                  };
                                });
                              }}
                              className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between cursor-pointer ${
                                isPrimary || isSecondary
                                  ? 'bg-red-950 border-red-500 text-red-200'
                                  : 'bg-wood-900 border-wood-border text-parchment-200'
                              }`}
                            >
                              <span className="flex items-center gap-1.5">
                                <Skull className="w-3.5 h-3.5 text-red-400" />
                                <span>{p.name}</span>
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  )}

                  {activeNightStep.roleId === 'witch' && (() => {
                    const isFake = Boolean(activeNightStep.isFakeCallout);
                    // Privacy shield: a fake step must look like a live one; clicks are still ignored below.
                    const maskFake = isFake && hideRolesForPrivacy;
                    const witchObj = players.find(
                      (p) => p.roleId === 'witch' && p.isAlive && !p.hasUsedPower
                    );
                    const healUsed = !maskFake && (isFake || !witchObj || Boolean(witchObj.hasUsedHeal || witchObj.hasUsedPower));
                    const poisonUsed = !maskFake && (isFake || !witchObj || Boolean(witchObj.hasUsedPoison || witchObj.hasUsedPower));
                    // Same rule as Online: only someone who would really die can be healed (not shielded, not an Elder with a life left).
                    const dying = getDyingWolfVictimsForWitch(players, nightActions, wolfPupFrenzy);
                    const primaryVictim = players.find((p) => p.id === nightActions.wolfTargetId && dying.includes(p.id));
                    const secondaryVictim = players.find((p) => p.id === nightActions.secondWolfTargetId && dying.includes(p.id));
                    const handleToggleHeal = (victimId: string | null | undefined) => {
                      if (isFake) {
                        if (hideRolesForPrivacy) setDecoyKey((k) => (k === 'heal' ? '' : 'heal'));
                        return;
                      }
                      if (!victimId) return;
                      const nextHeal = nightActions.witchHealTargetId === victimId ? null : victimId;
                      if (nextHeal && nextHeal === nightActions.witchPoisonTargetId) {
                        privacyToast(
                          lang === 'vi'
                            ? '🧪 Không thể vừa cứu vừa đầu độc cùng một người!'
                            : '🧪 Cannot heal and poison the same player!'
                        );
                        return;
                      }
                      setNightActions({ ...nightActions, witchHealTargetId: nextHeal });
                    };
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            disabled={healUsed || !primaryVictim}
                            onClick={() => handleToggleHeal(primaryVictim?.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              (maskFake ? decoyKey === 'heal' : nightActions.witchHealTargetId === nightActions.wolfTargetId &&
                              nightActions.wolfTargetId)
                                ? 'bg-emerald-950 border-emerald-500 text-emerald-300'
                                : 'bg-wood-900 border-wood-border text-parchment-200'
                            }`}
                          >
                            {healUsed
                              ? lang === 'vi'
                                ? 'Đã Dùng Hết Bình Cứu'
                                : 'Heal Potion Used'
                              : nightActions.witchHealTargetId === nightActions.wolfTargetId &&
                                nightActions.wolfTargetId
                              ? lang === 'vi'
                                ? `Đã Cứu: ${primaryVictim?.name || 'Nạn nhân 1'}`
                                : `Healed: ${primaryVictim?.name || 'Victim 1'}`
                              : lang === 'vi'
                              ? `Dùng Bình Cứu (${primaryVictim?.name || 'Chưa có nạn nhân'})`
                              : `Use Heal Potion (${primaryVictim?.name || 'No victim yet'})`}
                          </button>

                          {wolfPupFrenzy && secondaryVictim && !healUsed && (
                            <button
                              onClick={() => handleToggleHeal(secondaryVictim.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                                nightActions.witchHealTargetId === secondaryVictim.id
                                  ? 'bg-emerald-950 border-emerald-500 text-emerald-300'
                                  : 'bg-wood-900 border-wood-border text-parchment-200'
                              }`}
                            >
                              {nightActions.witchHealTargetId === secondaryVictim.id
                                ? lang === 'vi'
                                  ? `Đã Cứu: ${secondaryVictim.name}`
                                  : `Healed: ${secondaryVictim.name}`
                                : lang === 'vi'
                                ? `Cứu Nạn Nhân 2 (${secondaryVictim.name})`
                                : `Heal Victim 2 (${secondaryVictim.name})`}
                            </button>
                          )}

                          <select
                            disabled={poisonUsed}
                            value={(maskFake ? decoyKey.replace('p:', '') : nightActions.witchPoisonTargetId) || ''}
                            onChange={(e) => {
                              if (isFake) {
                                if (hideRolesForPrivacy) setDecoyKey(e.target.value ? 'p:' + e.target.value : '');
                                return;
                              }
                              const targetId = e.target.value || null;
                              if (targetId && targetId === nightActions.witchHealTargetId) {
                                privacyToast(
                                  lang === 'vi'
                                    ? '🧪 Không thể vừa cứu vừa đầu độc cùng một người!'
                                    : '🧪 Cannot heal and poison the same player!'
                                );
                                return;
                              }
                              if (
                                targetId &&
                                players.find((p) => p.id === targetId)?.roleId === 'witch'
                              ) {
                                privacyToast(
                                  lang === 'vi'
                                    ? '🧪 Phù Thủy không thể tự đầu độc chính mình!'
                                    : '🧪 Witch cannot poison themselves!'
                                );
                                return;
                              }
                              setNightActions({
                                ...nightActions,
                                witchPoisonTargetId: targetId,
                              });
                            }}
                            className="bg-wood-900 border border-wood-border text-xs rounded-lg px-3 py-1.5 text-parchment-100 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <option value="">
                              {poisonUsed
                                ? lang === 'vi'
                                  ? 'Đã Dùng Hết Bình Độc'
                                  : 'Poison Potion Used'
                                : lang === 'vi'
                                ? 'Không dùng bình độc'
                                : 'Do not use poison'}
                            </option>
                            {players
                              .filter((p) => p.isAlive)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {lang === 'vi' ? `Đầu độc: ${p.name}` : `Poison: ${p.name}`}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    );
                  })()}

                  {activeNightStep.roleId === 'seer' && (() => {
                    const isFake = Boolean(activeNightStep.isFakeCallout);
                    const activeSeer = !isFake
                      ? players.find((p) => p.roleId === 'seer' && p.isAlive && !p.hasUsedPower)
                      : undefined;
                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {players
                          .filter((p) => p.isAlive)
                          .map((p) => {
                            const isSelected = nightActions.seerTargetId === p.id;
                            const isWolf = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
                            return (
                              <button
                                key={p.id}
                                disabled={!activeSeer && !(isFake && hideRolesForPrivacy)}
                                onClick={() => {
                                  if (!activeSeer) {
                                    if (isFake && hideRolesForPrivacy) setDecoyKey(p.id);
                                    return;
                                  }
                                  setNightActions({
                                    ...nightActions,
                                    seerTargetId: isSelected ? null : p.id,
                                  });
                                }}
                                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                  isSelected || (isFake && hideRolesForPrivacy && decoyKey === p.id)
                                    ? 'bg-purple-950 border-purple-500 text-purple-200'
                                    : 'bg-wood-900 border-wood-border text-parchment-200'
                                }`}
                              >
                                <span className="flex items-center gap-1.5">
                                  <Eye className="w-3.5 h-3.5 text-purple-400" />
                                  {p.name}
                                </span>
                                {((isSelected && activeSeer) || (isFake && hideRolesForPrivacy && decoyKey === p.id)) && (
                                  <span className="text-xs font-bold">
                                    {hideRolesForPrivacy
                                      ? t.gmHiddenMask
                                      : isWolf
                                      ? `👎 ${t.factionWerewolf}`
                                      : `👍 ${t.factionVillager}`}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    );
                  })()}

                  {activeNightStep.roleId === 'bodyguard' && (() => {
                    const isFake = Boolean(activeNightStep.isFakeCallout);
                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {players
                          .filter((p) => p.isAlive)
                          .map((p) => {
                            const isSelected = nightActions.guardTargetId === p.id;
                            const wasGuarded = Boolean(p.protectedLastNight);
                            return (
                              <button
                                key={p.id}
                                disabled={!hideRolesForPrivacy && (isFake || wasGuarded)}
                                onClick={() => {
                                  if (isFake) {
                                    if (hideRolesForPrivacy) setDecoyKey(p.id);
                                    return;
                                  }
                                  if (wasGuarded) {
                                    privacyToast(
                                      lang === 'vi'
                                        ? `🛡️ Không thể bảo vệ ${p.name} 2 đêm liên tiếp!`
                                        : `🛡️ Cannot protect ${p.name} two nights in a row!`
                                    );
                                    return;
                                  }
                                  setNightActions({
                                    ...nightActions,
                                    guardTargetId: isSelected ? null : p.id,
                                  });
                                }}
                                className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                                  isSelected || (isFake && hideRolesForPrivacy && decoyKey === p.id)
                                    ? 'bg-emerald-950 border-emerald-500 text-emerald-200'
                                    : 'bg-wood-900 border-wood-border text-parchment-200'
                                }`}
                              >
                                <span>{p.name}</span>
                                {wasGuarded && !hideRolesForPrivacy && (
                                  <span className="text-xs text-amber-400">
                                    {lang === 'vi' ? 'Đêm trước' : 'Last night'}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    );
                  })()}

                  {activeNightStep.roleId === 'hunter' && (() => {
                    const isFake = Boolean(activeNightStep.isFakeCallout);
                    return (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {players
                            .filter((p) => p.isAlive)
                            .map((p) => {
                              const isSelected = nightActions.hunterTargetId === p.id;
                              return (
                                <button
                                  key={p.id}
                                  disabled={isFake && !hideRolesForPrivacy}
                                  onClick={() => {
                                    if (isFake) {
                                      if (hideRolesForPrivacy) setDecoyKey(p.id);
                                      return;
                                    }
                                    if (p.roleId === 'hunter') {
                                      privacyToast(
                                        lang === 'vi'
                                          ? '🎯 Thợ Săn không thể tự ghim chính mình!'
                                          : '🎯 Hunter cannot mark themselves!'
                                      );
                                      return;
                                    }
                                    setNightActions({
                                      ...nightActions,
                                      hunterTargetId: isSelected ? null : p.id,
                                    });
                                  }}
                                  className={`p-2.5 rounded-xl border text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                    isSelected || (isFake && hideRolesForPrivacy && decoyKey === p.id)
                                      ? 'bg-yellow-950 border-yellow-500 text-yellow-200'
                                      : 'bg-wood-900 border-wood-border text-parchment-200'
                                  }`}
                                >
                                  🎯 {p.name}
                                </button>
                              );
                            })}
                        </div>
                        <button
                          type="button"
                          data-testid="gm-hunter-no-mark-btn"
                          disabled={isFake && !hideRolesForPrivacy}
                          onClick={() => {
                            if (isFake) return;
                            setNightActions({ ...nightActions, hunterTargetId: null });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 text-xs font-semibold text-parchment-100 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {lang === 'vi' ? '🚫 Không ghim' : '🚫 No Mark'}
                        </button>
                      </div>
                    );
                  })()}

                  <div className="flex items-center justify-between pt-3 border-t border-wood-border">
                    <button
                      type="button"
                      disabled={safeNightStepIndex === 0}
                      onClick={() => {
                        setNightStep(Math.max(0, safeNightStepIndex - 1));
                      }}
                      className="px-3 py-1.5 rounded-lg bg-wood-800 text-xs font-semibold text-parchment-200 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      {t.gmPrevStep}
                    </button>

                    {safeNightStepIndex < nightSteps.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setNightStep(Math.min(nightSteps.length - 1, safeNightStepIndex + 1));
                        }}
                        className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                      >
                        {t.gmNextStep}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResolveNight}
                        disabled={hasCupid && !(nightActions.cupidLovers?.[0] && nightActions.cupidLovers?.[1])}
                        title={hasCupid && !(nightActions.cupidLovers?.[0] && nightActions.cupidLovers?.[1]) ? (lang === 'vi' ? 'Cupid chưa chọn đủ 2 tình nhân' : 'Cupid has not linked 2 lovers yet') : undefined}
                        className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-wood-950 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sun className="w-4 h-4" />
                        {t.gmResolveNight}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {currentPhase === 'day' && (
            <div className="bg-wood-900 border border-amber-950/60 rounded-2xl p-4 sm:p-5 shadow-xl space-y-4">
              {/* TWO-TIER MORNING RESOLUTION CARD FOR GAME MASTER */}
              <div
                data-testid="gm-morning-resolution-card"
                className="bg-wood-950 border border-wood-border rounded-2xl p-4 space-y-4"
              >
                {/* TIER 1: CLEAR PUBLIC ANNOUNCEMENT OF WHO DIED LAST NIGHT */}
                <div
                  data-testid="gm-public-deaths-announcement"
                  className={`p-3.5 sm:p-4 rounded-xl border-2 ${
                    (lastNightResult?.killedDetails?.length || 0) > 0
                      ? 'bg-rose-950/45 border-rose-500/60'
                      : 'bg-emerald-950/40 border-emerald-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                    <span className="text-xs font-mono uppercase tracking-widest px-2 py-0.5 rounded bg-amber-500 text-wood-950 font-bold">
                      {lang === 'vi'
                        ? '📢 Phần 1: Lời Quản Trò Đọc To Cho Cả Làng Khi Thức Dậy'
                        : '📢 Part 1: Game Master Dawn Announcement (Read Aloud)'}
                    </span>
                    <span className="text-xs font-mono font-bold text-amber-300">
                      {lang === 'vi' ? `Sáng Ngày Thứ ${roundNumber}` : `Morning — Day ${roundNumber}`}
                    </span>
                  </div>

                  {lastNightResult &&
                  lastNightResult.killedDetails &&
                  lastNightResult.killedDetails.length > 0 ? (
                    <div className="space-y-3">
                      <h4 className="text-sm sm:text-base font-bold text-rose-200 leading-snug">
                        {lang === 'vi' ? (
                          <>
                            🌅 &ldquo;Trời đã sáng, cả làng thức dậy! Đêm qua có{' '}
                            <span className="text-amber-300 underline">
                              {lastNightResult.killedDetails.length} người
                            </span>{' '}
                            đã thiệt mạng là:{' '}
                            <span className="text-white">
                              {[...lastNightResult.killedDetails]
                                .sort(
                                  (a, b) =>
                                    players.findIndex((p) => p.id === a.playerId) -
                                    players.findIndex((p) => p.id === b.playerId)
                                )
                                .map((d) => d.name)
                                .join(', ')}
                            </span>
                            !&rdquo;
                          </>
                        ) : (
                          <>
                            🌅 &ldquo;Dawn breaks — everyone wake up! Last night,{' '}
                            <span className="text-amber-300 underline">
                              {lastNightResult.killedDetails.length} villager(s)
                            </span>{' '}
                            perished:{' '}
                            <span className="text-white">
                              {[...lastNightResult.killedDetails]
                                .sort(
                                  (a, b) =>
                                    players.findIndex((p) => p.id === a.playerId) -
                                    players.findIndex((p) => p.id === b.playerId)
                                )
                                .map((d) => d.name)
                                .join(', ')}
                            </span>
                            !&rdquo;
                          </>
                        )}
                      </h4>

                      {/* Public Victim Cards — STRICT ZERO-LEAK: NO death causes (Cupid/Witch/Wolf) & NO secret roles */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {[...lastNightResult.killedDetails]
                          .sort(
                            (a, b) =>
                              players.findIndex((p) => p.id === a.playerId) -
                              players.findIndex((p) => p.id === b.playerId)
                          )
                          .map((victim) => {
                            const seatIdx = players.findIndex((p) => p.id === victim.playerId) + 1;
                            return (
                              <div
                                key={victim.playerId}
                                className="p-3 rounded-xl bg-wood-900 border border-rose-500/50 flex items-center justify-between gap-2"
                              >
                                <span className="text-sm font-bold text-rose-200 flex items-center gap-1.5">
                                  <Skull className="w-4 h-4 text-rose-400 shrink-0" />
                                  <span className="text-amber-400 font-mono">#{seatIdx}</span>
                                  <span>{victim.name}</span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-rose-950/90 border border-rose-700/60 text-xs font-extrabold text-rose-200">
                                  {lang === 'vi' ? '💀 Tử trận đêm qua' : '💀 Fallen last night'}
                                </span>
                              </div>
                            );
                          })}
                      </div>

                      <p className="text-xs text-parchment-100/90 font-semibold">
                        {lang === 'vi'
                          ? '🔒 Đúng luật Ma Sói: Quản Trò chỉ công bố tên người chết, KHÔNG công bố nguyên nhân chết (Sói cắn, Bình Độc, Cupid...) hay vai trò!'
                          : '🔒 Official Werewolf Rule: Only announce who died — NEVER reveal the hidden cause of death (Wolf bite, Poison, Cupid...) or secret roles!'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5 text-emerald-300">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <h4 className="text-sm sm:text-base font-bold">
                        {lang === 'vi'
                          ? '🌅 "Trời đã sáng, cả làng thức dậy! Đêm qua là một đêm bình yên — KHÔNG AI CHẾT!"'
                          : '🌅 "Dawn breaks — everyone wake up! Last night was peaceful — NOBODY DIED!"'}
                      </h4>
                    </div>
                  )}
                </div>

                {/* TIER 2: DETAILED CAUSAL LOGIC EXPLANATION FOR THE GAME MASTER (SPOILER-GUARDED) */}
                <div
                  data-testid="gm-night-logic-explanation"
                  className="p-3.5 sm:p-4 rounded-xl bg-wood-900 border border-wood-border space-y-3"
                >
                  <div className="flex items-center justify-between flex-wrap gap-2 border-b border-wood-border pb-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                      <Info className="w-4 h-4 text-amber-400" />
                      <span>
                        {lang === 'vi'
                          ? '🧠 Phần 2: Sổ Tay Bí Mật Quản Trò (Nguyên Nhân & Logic — Ẩn Với Người Chơi)'
                          : '🧠 Part 2: Secret GM Notebook (Causes & Logic — Hidden from Players)'}
                      </span>
                    </span>
                    <button
                      type="button"
                      data-testid="gm-toggle-secret-log-btn"
                      onClick={() => setShowSecretGMLog((v) => !v)}
                      className="px-2.5 py-1 rounded-lg bg-wood-800 hover:bg-wood-700 border border-amber-500/40 text-xs font-bold text-parchment-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-amber-400" />
                      <span>
                        {showSecretGMLog
                          ? lang === 'vi'
                            ? 'Ẩn Chi Tiết Bí Mật'
                            : 'Hide Secret Details'
                          : lang === 'vi'
                          ? 'Mở Chi Tiết Bí Mật (Chỉ Quản Trò)'
                          : 'Reveal Secret Details (GM Only)'}
                      </span>
                    </button>
                  </div>

                  {!showSecretGMLog || hideRolesForPrivacy ? (
                    <p className="text-xs text-parchment-200 italic">
                      {hideRolesForPrivacy
                        ? lang === 'vi'
                          ? '••• (Đã ẩn — Chế độ chống nhìn trộm đang bật)'
                          : '••• (Hidden — Anti-peek privacy mode is enabled)'
                        : lang === 'vi'
                        ? '🔒 Nguyên nhân chết (Sói cắn, Phù Thủy, Cupid...) và vai trò thật đang được che để tránh lộ thông tin cho người chơi. Bấm nút trên nếu Quản Trò cần đối chiếu riêng.'
                        : '🔒 Hidden death causes (Werewolf bite, Witch, Cupid...) and true roles are masked to prevent leaks. Click above if the GM needs private verification.'}
                    </p>
                  ) : (
                    <>
                      {/* Secret victim roles & causes for GM reference only */}
                      {lastNightResult?.killedDetails && lastNightResult.killedDetails.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {lastNightResult.killedDetails.map((victim) => {
                            const roleDef = ROLES[victim.roleId];
                            return (
                              <div
                                key={victim.playerId}
                                className="p-2.5 rounded-xl bg-wood-900/90 border border-wood-border space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs font-bold">
                                  <span className="text-rose-200">{victim.name}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-wood-950 border border-wood-border text-xs text-amber-300">
                                    {lang === 'vi' ? 'Vai' : 'Role'}: {roleDef.name[lang] || roleDef.name.en}
                                  </span>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {victim.causes.map((c, idx) => (
                                    <span
                                      key={idx}
                                      className="px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-700/60 text-xs font-bold text-rose-200"
                                    >
                                      {c}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Step-by-step causal logic cards */}
                      {lastNightResult?.logicExplanations &&
                      lastNightResult.logicExplanations.length > 0 ? (
                        <div className="space-y-2">
                          {lastNightResult.logicExplanations.map((step, idx) => {
                            const styleMap = {
                              death:
                                'bg-rose-950/35 border-rose-500/40 text-rose-100',
                              saved:
                                'bg-emerald-950/35 border-emerald-500/40 text-emerald-100',
                              special:
                                'bg-amber-950/35 border-amber-500/40 text-parchment-100',
                              info: 'bg-wood-900/90 border-wood-border text-parchment-100',
                            }[step.category];

                            return (
                              <div
                                key={idx}
                                className={`p-2.5 sm:p-3 rounded-xl border text-xs space-y-1 ${styleMap}`}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded bg-black/50 border border-white/15 text-xs font-mono font-extrabold text-amber-300">
                                    {lang === 'vi' ? `Bước logic #${idx + 1}` : `Logic step #${idx + 1}`} · {step.badge}
                                  </span>
                                  <span className="font-extrabold text-white">{step.title}</span>
                                </div>
                                <p className="text-parchment-200 leading-relaxed pl-1">{step.detail}</p>
                              </div>
                            );
                          })}
                        </div>
                      ) : lastNightSummary.length > 0 ? (
                        <ul className="space-y-1 text-xs text-parchment-100">
                          {lastNightSummary.map((msg, i) => (
                            <li key={i}>• {msg}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-parchment-200">
                          {lang === 'vi'
                            ? 'Không có hành động đặc biệt nào được ghi nhận trong đêm qua.'
                            : 'No special night actions were recorded last night.'}
                        </p>
                      )}

                      {/* Extra Cascade Messages from Day / Hunter Shot if any */}
                      {lastNightSummary.length > 0 && (
                        <div className="pt-2 border-t border-wood-border/80">
                          <span className="text-xs font-bold uppercase text-parchment-200 block mb-1">
                            {lang === 'vi' ? 'Tóm tắt nhật ký hệ thống:' : 'System log summary:'}
                          </span>
                          <ul className="space-y-0.5 text-xs text-parchment-200">
                            {lastNightSummary.map((msg, i) => (
                              <li key={i}>• {msg}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="bg-wood-950 border border-wood-border rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Timer className="w-5 h-5 text-amber-400" />
                  <div>
                    <span className="text-xs font-bold text-parchment-200 block">
                      {t.gmDiscussTimerTitle}
                    </span>
                    <span className="text-xl font-mono font-extrabold text-amber-300">
                      {Math.floor(timerSeconds / 60)}:{(timerSeconds % 60).toString().padStart(2, '0')}{' '}
                      <span className="text-xs text-parchment-200">({timerSeconds}s)</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsTimerRunning(!isTimerRunning)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    {isTimerRunning ? t.gmTimerPause : t.gmTimerStart}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimerSeconds((s) => Math.max(5, s - 15))}
                    className="px-2 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 text-rose-300 font-mono text-xs font-bold cursor-pointer"
                  >
                    -15s
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimerSeconds((s) => Math.min(600, s + 15))}
                    className="px-2 py-1.5 rounded-lg bg-wood-800 hover:bg-wood-700 text-emerald-300 font-mono text-xs font-bold cursor-pointer"
                  >
                    +15s
                  </button>
                  {[30, 60, 90, 120, 180].map((presetSec) => (
                    <button
                      key={presetSec}
                      type="button"
                      onClick={() => {
                        setCustomDiscussDefaultSec(presetSec);
                        setTimerSeconds(presetSec);
                        setIsTimerRunning(false);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        customDiscussDefaultSec === presetSec
                          ? 'bg-amber-500 text-wood-950'
                          : 'bg-wood-800 text-parchment-200 hover:text-gold-400'
                      }`}
                    >
                      {presetSec}s
                    </button>
                  ))}
                  <NumericDraftInput
                    min={5}
                    max={600}
                    value={timerSeconds}
                    onCommit={(clamped) => {
                      setTimerSeconds(clamped);
                      setCustomDiscussDefaultSec(clamped);
                    }}
                    aria-label={lang === 'vi' ? 'Số giây hẹn giờ Quản Trò' : 'Custom GM timer seconds'}
                    className="w-16 text-center bg-wood-950 border border-amber-500/40 rounded-lg py-1 text-xs font-mono font-extrabold text-amber-300"
                  />
                </div>
              </div>

              <div className="bg-wood-950 border border-wood-border rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-bold text-parchment-100">
                  {t.gmLynchPrompt}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {players
                    .filter((p) => p.isAlive)
                    .map((p) => {
                      const isSelected = selectedLynchTargetId === p.id;
                      return (
                        <button
                          key={p.id}
                          onClick={() => setSelectedLynchTargetId(isSelected ? '' : p.id)}
                          className={`p-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                            isSelected
                              ? 'bg-rose-950 border-rose-500 text-rose-200'
                              : 'bg-wood-900 border-wood-border text-parchment-200'
                          }`}
                        >
                          <span>{p.name}</span>
                        </button>
                      );
                    })}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    pushUndoSnapshot(lang === 'vi' ? `Bỏ qua treo cổ (Ngày ${roundNumber})` : `Skip lynch (Day ${roundNumber})`);
                    handleNextNight();
                  }}
                  className="px-3 py-2 rounded-xl bg-wood-800 hover:bg-wood-700 text-xs font-semibold text-parchment-200 cursor-pointer"
                >
                  {t.gmSkipLynchBtn}
                </button>
                  <button
                    disabled={!selectedLynchTargetId}
                    onClick={handleExecuteLynch}
                    className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 text-white font-bold text-xs cursor-pointer"
                  >
                    {t.gmConfirmLynchBtn}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {gameResult && gameResult.isOver && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'vi' ? 'Kết Quả Ván Đấu' : 'Match Result'}
          data-testid="gm-victory-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(12, 8, 5, 0.92)' }}
        >
          <div className="w-full max-w-2xl bg-wood-900 border border-wood-border rounded-2xl p-6 text-center space-y-4 max-h-[90dvh] overflow-y-auto">
            <h3 className="text-xl font-extrabold text-parchment-100">
              {gameResult.winner === 'draw'
                ? `🤝 ${ut.winDraw}`
                : gameResult.winner === 'werewolves'
                ? `🐺 ${ut.winWerewolves}`
                : gameResult.winner === 'lovers'
                ? `💘 ${ut.winLovers}`
                : gameResult.winner === 'tanner'
                ? `🎭 ${ut.winTanner}`
                : `🏆 ${ut.winVillagers}`}
            </h3>
            <p className="text-xs text-parchment-200">{gameResult.reason}</p>

            {/* BUG-24: Full role reveal roster at match end */}
            <RoleRevealRoster players={players} lang={lang} />

            <div className="flex flex-wrap items-center gap-2">
              {undoSnapshot && (
                <button
                  type="button"
                  onClick={handleUndoLastStep}
                  className="px-4 py-2.5 rounded-xl bg-wood-800 hover:bg-wood-700 border border-amber-500/40 text-parchment-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>
                    {t.gmUndoBtn.replace(/^↩️\s*/, '')}
                    {undoStack.length > 1 ? ` (${undoStack.length})` : ''}
                  </span>
                </button>
              )}
              <button
                type="button"
                data-testid="gm-play-new-match-btn"
                onClick={handleResetForNewMatch}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 font-extrabold text-xs cursor-pointer"
              >
                {t.gmPlayNewMatchBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {showQrModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`QR ${roomId}`}
          data-testid="gm-qr-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQrModal(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: '#100c09' }}
        >
          <div className="w-full max-w-md bg-wood-900 border border-wood-border rounded-3xl p-6 text-center space-y-5 shadow-2xl relative">
            <button
              type="button"
              data-testid="gm-qr-modal-close-btn"
              aria-label={ut.closeEsc}
              onClick={() => setShowQrModal(false)}
              className="absolute top-4 right-4 p-2 rounded-xl bg-wood-800 hover:bg-wood-700 text-parchment-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 px-10">
              <span className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold block">
                {t.gmScanQrTitle}
              </span>
              <div
                data-testid="gm-qr-modal-room-code"
                className="text-4xl sm:text-5xl font-mono font-bold text-amber-300 tracking-widest"
              >
                {roomId}
              </div>
            </div>

            <div className="inline-block bg-white p-3.5 rounded-2xl border-4 border-amber-400/70 shadow-xl">
              <svg
                width={240}
                height={240}
                viewBox={`0 0 ${qrMatrix.length + 2} ${qrMatrix.length + 2}`}
                shapeRendering="crispEdges"
                role="img"
                aria-label={lang === 'vi' ? `Mã QR phóng to phòng ${roomId}` : `Enlarged QR code for room ${roomId}`}
              >
                <rect
                  x={0}
                  y={0}
                  width={qrMatrix.length + 2}
                  height={qrMatrix.length + 2}
                  fill="#ffffff"
                />
                {qrMatrix.map((row, y) =>
                  row.map((cell, x) =>
                    cell ? (
                      <rect
                        key={`${x}-${y}`}
                        x={x + 1}
                        y={y + 1}
                        width={1}
                        height={1}
                        fill="#18110d"
                      />
                    ) : null
                  )
                )}
              </svg>
            </div>

            <p className="text-xs text-parchment-200 leading-relaxed">
              {lang === 'vi' ? (
                <>
                  Màn hình này che kín hoàn toàn danh sách vai trò. Người chơi có thể giơ camera quét trực tiếp hoặc nhập mã{' '}
                  <strong className="text-amber-300 font-mono">{roomId}</strong>.
                </>
              ) : (
                <>
                  This screen completely hides the role list. Players can scan the QR code directly or enter room code{' '}
                  <strong className="text-amber-300 font-mono">{roomId}</strong>.
                </>
              )}
            </p>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyRoomCode}
                className="flex-1 py-2.5 rounded-xl bg-wood-800 hover:bg-wood-700 border border-wood-border text-parchment-100 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{t.gmCopyCode}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyJoinLink}
                className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{t.gmCopyLink}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
