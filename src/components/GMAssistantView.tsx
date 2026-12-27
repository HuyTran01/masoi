import React, { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Eye, EyeOff, Link2, Mail, Menu, QrCode, RotateCcw, Settings, Smartphone, Undo2, Users, X } from 'lucide-react';
import { Player, RoleId, Language, NightActions, NightResult } from '../types/game';
import {
  generateBalancedRoster,
  resolveNightActions,
  applyDayLynch,
  checkWinCondition,
  witchCanPoison,
} from '../game/rules';
import { emptyStory, recordDay, coupleHeld, coupleHeldLine, recordNight, type MatchStory } from '../game/matchStory';
import { StoryButton } from './story/StoryButton';
import { sound } from '../utils/sound';
import { TRANSLATIONS, UI_TEXT } from '../utils/i18n';
import { addMatchHistory, removeMatchHistory } from '../utils/storage';
import { realtimeClient } from '../utils/realtimeClient';
import { authHeaders } from '../utils/account';
import type { GMDeckMode, GMPlayerSeat, GMRoleSource, GMHostRequest, GMRoomHostState } from '../server/gmRooms';
import { discussDefault, readHostRoom } from '../utils/gmSync';
import { RoleRevealRoster, VICTORY_CONFETTI } from './RoleRevealRoster';
import { Button, IconButton } from './ui/Button';
import { Sheet } from './ui/Sheet';
import { GmSettings, GmSetup, type GmSetupProps } from './gm/GmSetup';
import { GmEaves, GmScene } from './gm/scene';
import { GmNight, type NightStepDef } from './gm/GmNight';
import { GmDay, dawnLine, leadingVote, type DayStage } from './gm/GmDay';
import { Stage } from './gm/Table';
import { RolesScreen, SeatRoles, useShowCalled, type SeatRole } from './gm/Roles';
import { FIND_ONLY, calledSeats, claimClash, deckProblem, fitDeck, pointOut, rememberDeck, roleSentence, savedDeck, withoutSelfTarget } from '../utils/gmRoles';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useBack } from '../hooks/useBack';
import { useWakeLock } from '../hooks/useWakeLock';
import { lazyPanel } from './lazyPanel';
import { MENU_TEXT } from '../utils/i18nMenu';
import { PRESSED, PrimaryCta, Qr, READ_TEXT, Screen, UndoButton, roleName, calledName, nameList } from './gm/shared';
import confetti from 'canvas-confetti';
import { drawVillageNames, rollVillageName } from '../game/villageNames';
import { GM_GAME_KEY, loadStoredGMGame, type GMStoredGame, type GMUndoSnapshot } from '../utils/gmTable';
import { serverText } from '../utils/serverText';

const FeedbackSheet = lazyPanel(() => import('./FeedbackSheet').then((m) => m.FeedbackSheet));

interface GMAssistantViewProps {
  lang: Language;
  hostId?: string;
  /** The room had to move to a new code: whoever remembers the old one for a reload must remember this one. */
  onRoomCodeChange?: (code: string) => void;
  initialRoomId?: string;
  initialPlayerCount?: number;
  initialDeckMode?: GMDeckMode;
  /** Rules, sound, language: the shell's controls, shown inside this screen's menu. */
  shellTools?: React.ReactNode;
  onExit?: () => void;
}

const SEAT_AVATARS = ['🙂', '😎', '🧑', '👩', '🧔', '👧', '👦', '🧓', '👱', '🧑‍🦰'];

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

function buildInitialSeats(count: number, mode: GMDeckMode): GMPlayerSeat[] {
  const clamped = Math.max(4, Math.min(20, count));
  const roles = mode === 'virtual_deck' ? generateBalancedRoster(clamped) : [];
  const names = drawVillageNames(clamped);
  return Array.from({ length: clamped }).map((_, i) => {
    const roleId: RoleId | null = mode === 'virtual_deck' ? roles[i] || 'villager' : null;
    return {
      id: `p_${i + 1}`,
      seatNumber: i + 1,
      name: names[i],
      avatar: SEAT_AVATARS[i % SEAT_AVATARS.length],
      roleId,
      roleSource: roleId ? 'auto_dealt' : 'unassigned',
      isAlive: true,
      claimedByUserId: null,
      elderLives: roleId === 'elder' ? 2 : undefined,
    };
  });
}

/** Living seats whose role changed in that night or hanging. */
const newRolesIn = (story: MatchStory, k: 'night' | 'day', r: number, players: Player[]) =>
  story.ch
    .filter((c) => c.k === k && c.r === r)
    .flatMap((c) => c.ev)
    .flatMap((e) => {
      const by = e.t === 'heir' ? e.by : e.t === 'bite' && e.out === 'turn' ? e.to : -1;
      return players[by]?.isAlive ? [{ by, role: e.t === 'heir' ? e.role : null, key: `${r}${k}:${by};`, player: players[by] }] : [];
    });

export const GMAssistantView: React.FC<GMAssistantViewProps> = ({
  lang,
  hostId = 'gm_host',
  onRoomCodeChange,
  initialRoomId,
  initialPlayerCount = 8,
  initialDeckMode = 'virtual_deck',
  shellTools,
  onExit,
}) => {
  const t = TRANSLATIONS[lang] || TRANSLATIONS.en;
  const ut = UI_TEXT[lang] || UI_TEXT.en;

  const [roomId, setRoomId] = useState<string>(
    () => (initialRoomId || 'GM-' + Math.floor(1000 + Math.random() * 9000)).trim().toUpperCase()
  );
  // Restore the table (host reload), seating or in play, BEFORE the first sync.
  const [stored] = useState<GMStoredGame | null>(() => loadStoredGMGame(roomId));
  const [deckMode, setDeckMode] = useState<GMDeckMode>(stored?.deckMode ?? initialDeckMode);
  const [rolePool, setRolePool] = useState<RoleId[] | undefined>(stored?.rolePool);
  // Until one sync succeeds, a restored host may be behind: the server's names and claims win.
  const resumedRef = React.useRef<boolean>(stored !== null);
  const [seats, setSeats] = useState<GMPlayerSeat[]>(() =>
    stored?.seats ?? buildInitialSeats(initialPlayerCount, initialDeckMode)
  );
  const [setupWarning, setSetupWarning] = useState<string>('');
  // Real cards: the deck is counted, not seated. Seats with no role at the start are found out on Night 1.
  const [cards, setCards] = useState<RoleId[]>(
    () => stored?.deck ?? (stored ? stored.seats.flatMap((s) => (s.roleId ? [s.roleId] : [])) : savedDeck(seats.length) ?? generateBalancedRoster(seats.length))
  );
  const [cardsEdited, setCardsEdited] = useState<boolean>(stored?.deckEdited ?? false);
  const [blind, setBlind] = useState<string[]>(stored?.blind ?? []);
  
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

  const [isGameStarted, setIsGameStarted] = useState<boolean>(stored?.isGameStarted ?? false);
  useWakeLock(isGameStarted);
  const [roundNumber, setRoundNumber] = useState<number>(stored?.roundNumber ?? 1);
  /** History row of the running game. */
  const [gameId, setGameId] = useState<string>(() => stored?.gameId ?? `match_${Date.now()}`);
  const [currentPhase, setCurrentPhase] = useState<'night' | 'day'>(stored?.currentPhase ?? 'night');
  const [nightStep, setNightStep] = useState<number>(stored?.nightStep ?? 0);
  const [players, setPlayers] = useState<Player[]>(stored?.players ?? []);
  const [wolfPupFrenzy, setWolfPupFrenzy] = useState<boolean>(stored?.wolfPupFrenzy ?? false);
  const [elderSealActive, setElderSealActive] = useState<boolean>(stored?.elderSealActive ?? false);
  const [lynchCascadeBanner, setLynchCascadeBanner] = useState<string | null>(stored?.lynchCascadeBanner ?? null);
  const [dayStage, setDayStage] = useState<DayStage>(stored?.dayStage ?? 'dawn');
  // What happened each night and day. Holds every secret: it leaves this device only with a result.
  const [story, setStory] = useState<MatchStory>(() => stored?.story ?? emptyStory());
  /** The inheritance the moderator has already passed on. */
  const [heirTold, setHeirTold] = useState<string>(stored?.heirTold ?? '');
  // "Roles in this game": 'intro' once between the deal and Night 1, 'lookup' from the menu.
  const [rolesView, setRolesView] = useState<'intro' | 'lookup' | null>(stored?.rolesView ?? null);
  // Seat roles by day: hidden again every time the day or night turns, a neighbour could read them.
  const [peekRoles, setPeekRoles] = useState(false);
  useEffect(() => setPeekRoles(false), [currentPhase, roundNumber, dayStage, lynchCascadeBanner]);
  useBack(rolesView === 'lookup', () => setRolesView(null));
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // The seat whose tap opened the drawer, if any.
  const [drawerSeat, setDrawerSeat] = useState<number | null>(null);

  const [copyToast, setCopyToast] = useState<string>('');
  const [hideRolesForPrivacy, setHideRolesForPrivacy] = useState<boolean>(stored?.covered ?? false);
  const [gameResult, setGameResult] = useState<{
    isOver: boolean;
    winner: string | null;
    reason: string;
    mvp?: string;
  } | null>(stored?.gameResult ?? null);

  const [showQrModal, setShowQrModal] = useState<boolean>(false);
  const qrRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(showQrModal, qrRef);
  // The menu is this mode's pause sheet: Back opens it (the sheet itself closes on the next Back).
  useBack(true, () => setMenuOpen(true), true);
  useBack(showQrModal, () => setShowQrModal(false));
  // Last 10 night/lynch resolutions, newest last, so a GM can step back more than once.
  const [undoStack, setUndoStack] = useState<GMUndoSnapshot[]>(stored?.undoStack ?? []);
  const [syncError, setSyncError] = useState<string>('');
  const [syncRetry, setSyncRetry] = useState<number>(0);
  const releaseSeatIdsRef = React.useRef<Set<string>>(new Set());
  /** Seats set back to "no role": said out loud to the server, which otherwise keeps a phone's own pick. */
  const clearedRoleIdsRef = React.useRef<Set<string>>(new Set());
  const undoSnapshot = undoStack[undoStack.length - 1] ?? null;
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  // Back answers the question in the menu before it closes the menu.
  useBack(menuOpen && confirmReset, () => setConfirmReset(false));
  const [hostSecret, setHostSecret] = useState<string>(() =>
    loadStoredGMHostSecret(roomId)
  );
  const hostSecretRef = React.useRef<string>(hostSecret);
  const syncQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const syncInFlightCountRef = React.useRef<number>(0);
  // "New match" the server has not heard of yet. Stored, or a reload forgets it and the server keeps the old match.
  const pendingResetMatchRef = React.useRef<boolean>(stored?.resetOwed ?? false);
  const [resetsHeard, setResetsHeard] = useState(0);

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

  const virtual = deckMode === 'virtual_deck';
  const known = seats.flatMap((s) => (s.roleId ? [s.roleId] : []));
  /** The roles in this match: by seat when the app deals, by count with a real deck. */
  const dealt = virtual ? known : isGameStarted || cardsEdited ? cards : fitDeck(cards, known);
  // A deck the moderator has not touched must not be reshaped by two phones claiming the same card.
  const problem =
    !virtual && !isGameStarted ? deckProblem(lang, dealt, known, seats.length) ?? (cardsEdited ? null : claimClash(lang, cards, seats)) : null;
  const discovering = !virtual && blind.length > 0 && isGameStarted && roundNumber === 1 && currentPhase === 'night';
  /** Cards of this role still to be pointed out tonight (0: every holder is already known). */
  const toFind = (role: RoleId) => {
    if (!discovering) return 0;
    const need = cards.filter((id) => id === role).length;
    return players.filter((p) => !blind.includes(p.id) && p.roleId === role).length < need ? need : 0;
  };
  // The suggestion follows the head count until the moderator changes a card.
  useEffect(() => {
    if (!isGameStarted && !cardsEdited && cards.length !== seats.length) setCards(savedDeck(seats.length) ?? generateBalancedRoster(seats.length));
  }, [isGameStarted, cardsEdited, cards.length, seats.length]);

  /** Takes over what phones did while this host was away, without touching anything else it typed. */
  const adoptServerClaims = React.useCallback((serverSeats: GMPlayerSeat[]) => {
    setSeats((prev) => {
      let changed = false;
      const next = prev.map((s) => {
        const inc = serverSeats.find((x) => x.id === s.id);
        if (!inc?.claimedByUserId || releaseSeatIdsRef.current.has(s.id)) return s;
        const own = inc.roleSource === 'self_input' && !s.roleId;
        if (inc.claimedByUserId === s.claimedByUserId && inc.name === s.name && !own) return s;
        changed = true;
        return { ...s, claimedByUserId: inc.claimedByUserId, name: inc.name, ...(own ? { roleId: inc.roleId, roleSource: inc.roleSource, elderLives: inc.elderLives } : {}) };
      });
      return changed ? next : prev;
    });
  }, []);

  /** The last sync failed: the server's table is older than this one. */
  const unsentRef = React.useRef<boolean>(false);
  // Stored, or a reload forgets which seats were removed while the server had not heard of it.
  const knownSeatsRef = React.useRef<Set<string>>(new Set(stored?.knownSeats));
  for (const s of seats) knownSeatsRef.current.add(s.id);
  const seatsRef = React.useRef(seats);
  seatsRef.current = seats;
  const resentRef = React.useRef<Map<string, number>>(new Map());

  /** The newest version of the room the server has shown this machine. */
  const seenRef = React.useRef<number>(0);

  const applyIncomingHostRoom = React.useCallback((room: GMRoomHostState) => {
    const read = readHostRoom(room, {
      seen: seenRef.current,
      started: isGameStartedRef.current,
      resetOwed: pendingResetMatchRef.current,
      unsent: unsentRef.current,
      released: releaseSeatIdsRef.current,
      known: knownSeatsRef.current,
      here: seatsRef.current,
      resent: resentRef.current,
    });
    if (!read) return;
    seenRef.current = room.updatedAt;
    const { behind, merge } = read;
    // Behind: no skip, so the render below sends ours again.
    skipNextSyncRef.current = !behind;
    setSeats(merge);
  }, []);

  // People asking to be let in. `until`: a request lapses here by itself, no message needed.
  const [requests, setRequests] = useState<Array<GMHostRequest & { until: number }>>([]);
  const takeRequests = React.useCallback((list: GMHostRequest[] | undefined) => {
    setRequests((list ?? []).map((r) => ({ ...r, until: Date.now() + r.ttlMs })));
  }, []);
  const roomOfRef = React.useRef(roomId);
  useEffect(() => {
    setRequests([]);
    if (roomOfRef.current === roomId) return; // a mount keeps what was stored
    roomOfRef.current = roomId;
    seenRef.current = 0; // another room counts its own versions
    knownSeatsRef.current = new Set(seatsRef.current.map((s) => s.id)); // and never saw the seats removed here
    resentRef.current = new Map();
  }, [roomId]);
  useEffect(() => {
    if (!requests.length) return;
    const wait = Math.max(0, Math.min(...requests.map((r) => r.until)) - Date.now()) + 50;
    const timer = window.setTimeout(() => setRequests((list) => list.filter((r) => r.until > Date.now())), wait);
    return () => window.clearTimeout(timer);
  }, [requests]);

  /** In line with the syncs, so no older table is written back over the seats this fills. */
  const decideRequests = (ids: string[], accept: boolean) => {
    const cleanCode = roomId.trim().toUpperCase();
    setRequests((list) => list.filter((r) => !ids.includes(r.id)));
    const run = async () => {
      syncInFlightCountRef.current += 1;
      try {
        const res = await fetch(`/api/gm-rooms/${encodeURIComponent(cleanCode)}/requests`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-gm-host-secret': hostSecretRef.current },
          body: JSON.stringify({ ids, accept }),
        });
        const data = await res.json();
        if (!data?.ok) throw new Error(data?.error);
        takeRequests(data.requests);
        if (accept && data.room?.seats) applyIncomingHostRoom(data.room);
      } catch {
        setSyncError(lang === 'vi' ? 'Chưa gửi được câu trả lời.' : 'Your answer did not get through.');
      } finally {
        syncInFlightCountRef.current = Math.max(0, syncInFlightCountRef.current - 1);
      }
    };
    syncQueueRef.current = syncQueueRef.current.then(run, run);
  };

  // Subscribe to real-time updates + resilient 2.5s HTTP polling fallback AFTER hostSecret is available (BUG-05)
  useEffect(() => {
    const cleanCode = roomId.trim().toUpperCase();
    if (cleanCode.length < 3) return;
    const activeSecret = hostSecret || hostSecretRef.current || loadStoredGMHostSecret(cleanCode);
    if (!activeSecret) return;

    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'gm:host_requests' && evt.code === cleanCode) takeRequests(evt.requests);
      if (evt.type === 'gm:host_state' && evt.room.code === cleanCode) {
        if (syncInFlightCountRef.current > 0) return;
        applyIncomingHostRoom(evt.room);
      }
    });

    realtimeClient.subscribeGMHost(cleanCode, activeSecret);

    const pollInterval = window.setInterval(async () => {
      if (realtimeClient.pacesGm() || (realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected')) {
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
          takeRequests(data.requests);
          applyIncomingHostRoom(data.room);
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
  }, [roomId, hostSecret, applyIncomingHostRoom]);

  // Somebody's role has changed (the Cursed bitten, the Doppelganger's model gone). Nothing the village hears says so:
  // they are told while every eye is shut, on a screen of its own, so that nobody called later can read it. A night's
  // changes at the end of that night, before the morning news; a hanging's as the next night starts.
  const heirs = (
    currentPhase === 'night'
      ? // last night's too: a table saved by an earlier build tells those here; the ones told at dawn are in heirTold
        [...newRolesIn(story, 'night', roundNumber - 1, players), ...newRolesIn(story, 'day', roundNumber - 1, players)]
      : dayStage === 'dawn'
        ? newRolesIn(story, 'night', roundNumber, players)
        : []
  ).filter((h) => !heirTold.includes(h.key));
  const heirPending = !lynchCascadeBanner && !gameResult?.isOver && heirs.length > 0;
  // Still the night: no gong, taps stay silent and no phone hears of the day until the last quiet word is given.
  const quietDawn = heirPending && currentPhase === 'day';

  // Sync GM room state to server (cross-device live sync + strict per-player privacy + hostSecret auth)
  useEffect(() => {
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    const cleanCode = roomId.trim().toUpperCase();
    if (cleanCode.length < 3) return;
    if (quietDawn) return; // the day is sent once, after the last quiet word

    const syncSeats = isGameStarted
      ? players.map((p, idx) => {
          const prevSeat = seats.find((s) => s.id === p.id);
          return {
            id: p.id,
            seatNumber: idx + 1,
            name: p.name,
            avatar: p.avatar,
            // While Night 1 finds the seats out, phones keep what they had: no update to notice with eyes shut.
            roleId: discovering ? prevSeat?.roleId ?? null : p.roleId,
            roleSource: (prevSeat?.roleSource || 'gm_assigned') as GMRoleSource,
            isAlive: p.isAlive,
            fellWith: p.fellWith,
            claimedByUserId: prevSeat?.claimedByUserId ?? null,
            ...(releaseSeatIdsRef.current.has(p.id) ? { releaseClaim: true } : {}),
          };
        })
      : seats.map((s) => ({
          ...s,
          ...(releaseSeatIdsRef.current.has(s.id) ? { releaseClaim: true } : {}),
          ...(clearedRoleIdsRef.current.has(s.id) && !s.roleId ? { roleSource: 'gm_assigned' as GMRoleSource } : {}),
        }));
    const syncResult = isGameStarted && gameResult?.isOver ? gameResult.winner : null;
    const tale = syncResult && story.ch.length
      ? { story, cast: players.map((p) => ({ name: calledName(lang, players, p.id), roleId: p.roleId, isAlive: p.isAlive })) }
      : undefined;

    let cancelled = false;
    const runSync = async () => {
      if (cancelled) return;
      const secret = hostSecretRef.current || loadStoredGMHostSecret(cleanCode);
      // The account token proves whose name the public list may show.
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...authHeaders() };
      if (secret) headers['x-gm-host-secret'] = secret;
      const shouldResetMatch = pendingResetMatchRef.current;
      const releasedIds = Array.from(releaseSeatIdsRef.current);
      const clearedIds = Array.from(clearedRoleIdsRef.current);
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
            // The deck as dealt, never by seat, while `players` changes role mid-match.
            deck: isGameStarted ? dealt : undefined,
            resetMatch: shouldResetMatch,
            result: syncResult,
            tale,
            resumed: resumedRef.current,
          }),
        });
        const data = await res.json().catch(() => null);
        unsentRef.current = !data?.ok;
        if (data?.ok) {
          // Anything asked before this answer is now out of date.
          seenRef.current = Math.max(seenRef.current, data.room?.updatedAt ?? 0);
          if (shouldResetMatch) {
            pendingResetMatchRef.current = false;
            setResetsHeard((n) => n + 1);
          }
          releasedIds.forEach((id) => releaseSeatIdsRef.current.delete(id));
          clearedIds.forEach((id) => clearedRoleIdsRef.current.delete(id));
          if (resumedRef.current) {
            resumedRef.current = false;
            if (!isGameStartedRef.current && data.room?.seats) adoptServerClaims(data.room.seats);
          }
          if (!cancelled) setSyncError('');
        } else if (!cancelled) {
          if (res.status === 403 && !secret && !isGameStarted) {
            // Not our room (code collision, or a reload lost the secret of the room we just made): take a fresh code.
            const fresh = 'GM-' + Math.floor(1000 + Math.random() * 9000);
            setRoomId(fresh);
            onRoomCodeChange?.(fresh);
          } else {
            setSyncError(data?.error ? serverText(data.error, lang) : lang === 'vi' ? 'Không đồng bộ được phòng.' : 'Room sync failed.');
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
        unsentRef.current = true;
        if (!cancelled) setSyncError(lang === 'vi' ? 'Mất kết nối máy chủ phòng.' : 'Lost connection to the room server.');
      } finally {
        syncInFlightCountRef.current = Math.max(0, syncInFlightCountRef.current - 1);
      }
    };

    syncQueueRef.current = syncQueueRef.current.then(runSync, runSync);
    return () => {
      cancelled = true;
    };
  }, [roomId, hostId, deckMode, seats, discovering ? null : players, isGameStarted, currentPhase, roundNumber, gameResult, syncRetry, quietDawn]);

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

  const [timerSeconds, setTimerSeconds] = useState<number>(stored?.timerSeconds ?? 60);
  const [customDiscussDefaultSec, setCustomDiscussDefaultSec] = useState<number>(stored?.discussSec ?? 90);
  /** Today's clock has been started: from then on a change of seconds is today's only. */
  const [clockRan, setClockRan] = useState<boolean>(stored?.clockRan ?? false);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(stored?.timerRunning ?? false);
  // One seat id per vote seal the moderator stamped.
  const [votes, setVotes] = useState<string[]>(stored?.votes ?? []);
  const selectedLynchTargetId = leadingVote(votes).id;

  const [lastNightSummary, setLastNightSummary] = useState<string[]>(stored?.lastNightSummary ?? []);
  const [lastNightResult, setLastNightResult] = useState<NightResult | null>(stored?.lastNightResult ?? null);
  useEffect(() => {
    try {
      sessionStorage.setItem(
        GM_GAME_KEY(roomId.trim().toUpperCase()),
        JSON.stringify({ players, seats, roundNumber, currentPhase, isGameStarted, deckMode, nightActions, undoStack, story, gameResult, nightStep, wolfPupFrenzy, elderSealActive, lastNightSummary, lastNightResult, dayStage, lynchCascadeBanner, timerSeconds, timerRunning: isTimerRunning, discussSec: customDiscussDefaultSec, votes, rolesView, gameId, deck: cards, deckEdited: cardsEdited, blind, heirTold, rolePool, covered: hideRolesForPrivacy, resetOwed: pendingResetMatchRef.current, knownSeats: [...knownSeatsRef.current], clockRan })
      );
    } catch {
      // ignore quota/private mode
    }
  }, [roomId, deckMode, players, seats, roundNumber, currentPhase, isGameStarted, nightActions, undoStack, gameResult, nightStep, wolfPupFrenzy, elderSealActive, lastNightSummary, lastNightResult, dayStage, lynchCascadeBanner, timerSeconds, isTimerRunning, customDiscussDefaultSec, votes, rolesView, gameId, cards, cardsEdited, blind, story, rolePool, hideRolesForPrivacy, resetsHeard, heirTold, clockRan]);

  // The moderator sits with the players: taps at night must not be audible.
  useEffect(() => {
    sound.setNight(currentPhase === 'night' || quietDawn);
    return () => sound.setNight(false);
  }, [currentPhase, quietDawn]);

  const triggerRoleVoice = (roleId: RoleId, line?: string) => {
    sound.playRoleCallout(roleId, lang, line);
  };

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?gm=${encodeURIComponent(roomId)}`
      : `?gm=${encodeURIComponent(roomId)}`;

  const showToast = (msg: string) => {
    setCopyToast(msg);
    window.setTimeout(() => setCopyToast((prev) => (prev === msg ? '' : prev)), 2500);
  };

  const handleCopyRoomCode = () => {
    sound.playCardFlip();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(roomId).catch(() => {});
    }
    showToast(lang === 'vi' ? `Đã sao chép mã phòng ${roomId}` : `Copied room code ${roomId}`);
  };

  const handleCopyJoinLink = () => {
    sound.playCardFlip();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(joinUrl).catch(() => {});
    }
    showToast(lang === 'vi' ? 'Đã sao chép link phòng' : 'Copied room invite link');
  };

  const handleResetForNewMatch = () => {
    setRolesView(null);
    sound.playCardFlip();
    pendingResetMatchRef.current = true;
    setIsGameStarted(false);
    setGameResult(null);
    setRoundNumber(1);
    setCurrentPhase('night');
    setNightStep(0);
    setWolfPupFrenzy(false);
    setElderSealActive(false);
    setUndoStack([]);
    setStory(emptyStory());
    setConfirmReset(false);
    setIsTimerRunning(false);
    setLynchCascadeBanner(null);
    setLastNightSummary([]);
    setLastNightResult(null);
    setVotes([]);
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
          name: rollVillageName(next.map((s) => s.name)),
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

  const handleAddPlayer = (newName: string) => {
    if (!newName.trim() || seats.length >= 20) return;
    sound.playCardFlip();
    setSetupWarning('');
    const nextSeat: GMPlayerSeat = {
      id: `p_${Date.now().toString(36)}_${seats.length + 1}`,
      seatNumber: seats.length + 1,
      name: newName.trim(),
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
  };

  const handleRemovePlayer = (index: number) => {
    if (seats.length <= 4) return;
    const updated = seats
      .filter((_, i) => i !== index)
      .map((s, idx) => ({ ...s, seatNumber: idx + 1 }));
    if (deckMode !== 'virtual_deck') return setSeats(updated);
    const roles = generateBalancedRoster(updated.length, undefined, Math.random, rolePool);
    setSeats(updated.map((s, i) => ({ ...s, roleId: roles[i] || 'villager', roleSource: 'auto_dealt', elderLives: roles[i] === 'elder' ? 2 : undefined })));
  };

  const handleUpdatePlayerName = (index: number, nextName: string) => {
    setSeats((prev) =>
      prev.map((s, idx) => (idx === index ? { ...s, name: nextName } : s))
    );
  };

  const handleUpdateRole = (index: number, newRole: RoleId | '') => {
    setSetupWarning('');
    if (newRole === '') clearedRoleIdsRef.current.add(seats[index].id);
    else clearedRoleIdsRef.current.delete(seats[index].id);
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
    if (problem) return; // the button already says why
    const missingSeats = deckMode === 'virtual_deck' ? seats.filter((s) => !s.roleId) : [];
    if (missingSeats.length > 0) {
      const sampleNames = `${missingSeats
        .map((s) => s.name)
        .slice(0, 3)
        .join(', ')}${missingSeats.length > 3 ? '...' : ''}`;
      setSetupWarning(
        lang === 'vi'
          ? `Còn ${missingSeats.length} người chơi chưa có vai trò (${sampleNames}). Hãy chọn vai cho họ hoặc chia lại trước khi bắt đầu Đêm 1!`
          : `${missingSeats.length} player(s) still have no role (${sampleNames}). Assign roles or reshuffle before starting Night 1!`
      );
      return;
    }

    const hasWolf = dealt.some((id) => id === 'werewolf' || id === 'wolf_pup');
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
    setRolesView('intro');
    setDayStage('dawn');
    const spare = drawVillageNames(seats.length, seats.map((s) => s.name));
    const initialPlayers: Player[] = seats.map((s, i) => ({
      id: s.id,
      name: s.name.trim() || spare[i],
      avatar: s.avatar,
      roleId: s.roleId || 'villager',
      isAlive: true,
      elderLives: s.roleId === 'elder' ? 2 : undefined,
    }));

    setPlayers(initialPlayers);
    setCards(dealt);
    if (deckMode !== 'virtual_deck') rememberDeck(dealt);
    setBlind(deckMode === 'virtual_deck' ? [] : seats.filter((s) => !s.roleId).map((s) => s.id));
    setIsGameStarted(true);
    setGameId(`match_${Date.now()}`);
    setRoundNumber(1);
    setCurrentPhase('night');
    setNightStep(0);
    setWolfPupFrenzy(false);
    setElderSealActive(false);
    setUndoStack([]);
    setStory(emptyStory());
    setHeirTold('');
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

  const vi = lang === 'vi';
  const call = (id: RoleId, say: [string, string], note: [string, string]): NightStepDef => ({
    id: id === 'werewolf' ? 'werewolves' : id,
    roleId: id,
    say: say[vi ? 0 : 1],
    note: note[vi ? 0 : 1],
    find: toFind(id) || undefined,
    // Dead or spent roles are still called, so nobody learns who is gone.
    isFakeCallout:
      !toFind(id) &&
      (id === 'bodyguard' || id === 'hunter' || id === 'witch' || id === 'seer') &&
      !players.some((p) => p.roleId === id && p.isAlive && !p.hasUsedPower),
  });
  const has = (id: RoleId) => toFind(id) > 0 || players.some((p) => p.roleId === id);
  const hasCupid = roundNumber === 1 && has('cupid');
  const hasDoppel = roundNumber === 1 && has('doppelganger');

  // BUG-12: Canonical wake order: #5 Nhân Bản → #10 Cupid → #15 Bảo Vệ → #18 Thợ Săn → #20 Ma Sói & Sói Con → #30 Phù Thủy → #40 Tiên Tri
  const nightSteps = [
    hasDoppel &&
      call('doppelganger', ['Nhân Bản thức dậy, chọn một người làm hình mẫu.', 'Doppelgänger, wake up and pick a role model.'], ['', '']),
    hasCupid &&
      call('cupid', ['Cupid thức dậy, chọn hai người làm tình nhân.', 'Cupid, wake up and link two Lovers.'], ['Vỗ vai hai người được chọn.', 'Touch the two on the shoulder.']),
    has('bodyguard') &&
      call('bodyguard', ['Bảo Vệ thức dậy, chọn một người để che chở đêm nay.', 'Bodyguard, wake up and pick someone to protect.'], ['', '']),
    has('hunter') &&
      call('hunter', ['Thợ Săn thức dậy, chỉ một người để ghim đạn, hoặc lắc đầu.', 'Hunter, wake up and mark a target, or shake your head.'], ['', '']),
    // Real cards, first night: a role with nothing to do still opens its eyes so the moderator knows the seat.
    ...FIND_ONLY.filter((id) => toFind(id)).map((id) =>
      call(id, [`${roleName(id, 'vi')} thức dậy.`, `${roleName(id, 'en')}, wake up.`], ['', ''])
    ),
    call(
      'werewolf',
      ['Ma Sói thức dậy, cùng chọn một người để cắn.', 'Werewolves, wake up and agree on a victim.'],
      wolfPupFrenzy
        ? ['Sói Con đã chết: được cắn 2 người. Đừng nói to.', 'The Wolf Pup fell: they may bite two. Do not say it aloud.']
        : ['', '']
    ),
    has('witch') &&
      call(
        'witch',
        // A small table's first night keeps the poison locked, so the line read out loud does not offer it.
        witchCanPoison(roundNumber, players.length)
          ? ['Phù Thủy thức dậy. Cứu người này không? Có đầu độc ai không?', 'Witch, wake up. Heal this one? Poison anyone?']
          : ['Phù Thủy thức dậy. Cứu người này không?', 'Witch, wake up. Heal this one?'],
        ['', '']
      ),
    has('seer') &&
      call('seer', ['Tiên Tri thức dậy, chọn một người để soi.', 'Seer, wake up and point at someone to inspect.'], ['', '']),
  ].filter((s): s is NightStepDef => Boolean(s));

  const safeNightStepIndex = Math.min(nightStep, Math.max(0, nightSteps.length - 1));
  const activeNightStep = nightSteps[safeNightStepIndex];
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
    timerSeconds,
    clockRan,
    story,
    heirTold,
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
    // A table stored by an older build has no story in its snapshots: keep what there is.
    setStory((now) => undoSnapshot.story ?? now);
    setVotes([]);
    // Lynch and skip are undone from the vote screen, so land there again.
    if (undoSnapshot.currentPhase === 'day') setDayStage('vote');
    setTimerSeconds(undoSnapshot.timerSeconds);
    setClockRan(undoSnapshot.clockRan ?? false);
    setIsTimerRunning(false);
    if (gameResult?.isOver) removeMatchHistory(gameId); // the ending is taken back
    setGameResult(null);
    setLynchCascadeBanner(null);
    // As it stood then: back before the hanging the news is told again, back into a night already told it is not.
    setHeirTold(undoSnapshot.heirTold ?? '');
    setUndoStack((stack) => stack.slice(0, -1));
    showToast(lang === 'vi' ? `Đã hoàn tác: ${undoSnapshot.label}` : `Undid: ${undoSnapshot.label}`);
  };

  // Written the moment the game is decided (not on "new match", which many tables never press). One row per game:
  // the id is kept with the result, so an undo, a reload or a re-decided ending rewrites it instead of adding one.
  useEffect(() => {
    if (!isGameStarted || !gameResult?.isOver) return;
    addMatchHistory({
      id: gameId,
      roomId,
      date: new Date().toISOString(),
      winner: (gameResult.winner as 'villagers' | 'werewolves' | 'lovers' | 'tanner' | 'draw') || 'villagers',
      rounds: roundNumber,
      playersCount: players.length,
      mvp: gameResult.mvp || '',
      roster: players.map((p) => ({ name: p.name, roleId: p.roleId, isAlive: p.isAlive })),
    });
  }, [isGameStarted, gameResult]);

  const recordVictory = (
    winCheck: { isOver: boolean; winner: string | null; reason: string },
    _rosterPlayers: Player[],
    mvpLabel: string
  ) => {
    setGameResult({ ...winCheck, mvp: mvpLabel });
    setIsTimerRunning(false);
    sound.playGavel(); // the moderator is a spectator
    if (winCheck.winner !== 'draw') confetti(VICTORY_CONFETTI);
  };

  // The rules write their sentences from player names, so they get the names as the moderator calls them;
  // the roster keeps the names as typed.
  const asCalled = (list: Player[]) => list.map((p) => ({ ...p, name: calledName(lang, list, p.id) }));
  const asTyped = (list: Player[]) => list.map((p) => ({ ...p, name: players.find((b) => b.id === p.id)?.name ?? p.name }));

  const handleResolveNight = () => {
    pushUndoSnapshot(lang === 'vi' ? `Kết thúc Đêm ${roundNumber}` : `End of Night ${roundNumber}`);
    if (discovering)
      setSeats((prev) =>
        prev.map((s) => {
          const found = players.find((p) => p.id === s.id);
          return found
            ? { ...s, roleId: found.roleId, roleSource: s.roleSource === 'self_input' ? s.roleSource : 'gm_assigned', elderLives: found.roleId === 'elder' ? 2 : undefined }
            : s;
        })
      );
    const { updatedPlayers, result } = resolveNightActions(asCalled(players), nightActions, {
      wolfPupTriggered: wolfPupFrenzy,
      roundNumber,
      elderSealActive,
      lang,
    });

    setPlayers(asTyped(updatedPlayers));
    const told = recordNight(story, { round: roundNumber, before: players, after: updatedPlayers, actions: nightActions, result, frenzy: wolfPupFrenzy });
    setStory(told);
    setLastNightSummary(result.summary);
    setLastNightResult(result);
    setDayStage('dawn');
    setWolfPupFrenzy(Boolean(result.wolfPupTriggeredNextNight));
    setCurrentPhase('day');
    setTimerSeconds(customDiscussDefaultSec);
    setClockRan(false);
    setIsTimerRunning(false);

    const winCheck = checkWinCondition(updatedPlayers, undefined, { lang });
    // The gong tells the table to open its eyes: not while somebody is still to be touched on the shoulder.
    if (winCheck.isOver || !newRolesIn(told, 'night', roundNumber, updatedPlayers).length) sound.playDayGong();
    if (winCheck.isOver) {
      recordVictory(winCheck, updatedPlayers, lang === 'vi' ? 'Quản Trò Vận Hành' : 'Game Master');
    }
  };

  const handleExecuteLynch = () => {
    if (!selectedLynchTargetId) return;

    const called = asCalled(players);
    const target = called.find((p) => p.id === selectedLynchTargetId);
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
    } = applyDayLynch(called, selectedLynchTargetId, { elderSealActive, lang });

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
    const fallen = updatedPlayers.filter((p) => !p.isAlive && p.id !== target.id && players.find((b) => b.id === p.id)?.isAlive);
    for (const p of fallen) p.fellWith = target.name; // their phones may say what is read out below, and no more
    const alsoFallen = fallen.map((p) => p.name);
    const cascadeNotice =
      [
        alsoFallen.length > 0
          ? lang === 'vi'
            ? `${target.name} bị treo cổ. Cùng chết theo: ${nameList(lang, alsoFallen)}.`
            : `${target.name} was executed. Also gone: ${nameList(lang, alsoFallen)}.`
          : '',
        elderLynchedPenalty
          ? lang === 'vi'
            ? 'Dân làng đã treo Già\u00a0Làng: từ nay phe Dân mất hết quyền năng.'
            : 'The village hanged the Elder: from now on the Village has no powers.'
          : '',
      ]
        .filter(Boolean)
        .join(' ') || null;

    setPlayers(asTyped(updatedPlayers));
    // The seals are a count, not a ballot: the story prints no voters and no numbers.
    setStory(recordDay(story, { round: roundNumber, before: players, after: updatedPlayers, votes: [], lynchedId: selectedLynchTargetId, counts: {}, elderPenalty: elderLynchedPenalty }));
    const lynchedId = selectedLynchTargetId;
    setVotes([]);

    // Tanner wins immediately on lynch (auto-fired Hunter mark already applied inside applyDayLynch)
    if (target.roleId === 'tanner') {
      const tannerWin = checkWinCondition(updatedPlayers, lynchedId, { lang });
      if (tannerWin.isOver) {
        setLynchCascadeBanner(cascadeNotice);
        recordVictory(tannerWin, updatedPlayers, target.name);
        return;
      }
    }

    const winCheck = checkWinCondition(updatedPlayers, lynchedId, { lang });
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
    setIsTimerRunning(false);
    setVotes([]);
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

  const winTitle =
    gameResult?.winner === 'draw'
      ? ut.winDraw
      : gameResult?.winner === 'werewolves'
        ? ut.winWerewolves
        : gameResult?.winner === 'lovers'
          ? ut.winLovers
          : gameResult?.winner === 'tanner'
            ? ut.winTanner
            : ut.winVillagers;
  const over = isGameStarted && Boolean(gameResult?.isOver);
  const stayQuiet = vi ? 'Đừng đọc to: cả làng vẫn nhắm mắt.' : 'Do not read this aloud: every eye is still shut.';
  const phaseSkin = !isGameStarted ? 'night' : over ? 'gameover' : currentPhase === 'night' || quietDawn ? 'night' : dayStage === 'vote' ? 'voting' : dayStage === 'dawn' ? 'dawn' : 'day';
  // The step the table is on, beside the night or day: public, the same for a live and a fake call.
  const stepName = lynchCascadeBanner
    ? vi ? 'Treo cổ' : 'Execution'
    : heirPending
      ? (hideRolesForPrivacy ? '' : vi ? 'Báo riêng' : 'Quietly')
      : currentPhase === 'night'
      ? activeNightStep && roleName(activeNightStep.roleId, lang)
      : { dawn: vi ? 'Công bố' : 'Dawn', talk: vi ? 'Bàn luận' : 'Talk', vote: vi ? 'Bỏ phiếu' : 'Vote' }[dayStage];
  const title = rolesView
    ? vi ? 'Vai trong ván này' : 'Roles in this game'
    : !isGameStarted
    ? t.gmAssistant
    : over
      ? vi ? 'Hết ván' : 'Game over'
      // The hanging is read out after the round has already turned: it still belongs to the day before.
      : lynchCascadeBanner
        ? `${vi ? 'Ngày' : 'Day'} ${roundNumber - 1} · ${stepName}`
        : [`${currentPhase === 'night' || heirPending ? (vi ? 'Đêm' : 'Night') : vi ? 'Ngày' : 'Day'} ${roundNumber}`, stepName].filter(Boolean).join(' · ');
  const aliveCount = players.filter((p) => p.isAlive).length;
  // What may be shown to anyone leaning in while the screen is covered.
  const publicLine = rolesView
    ? (!problem && roleSentence(lang, dealt)) || title
    : !isGameStarted
    ? vi ? `Mã phòng ${roomId}` : `Room code ${roomId}`
    : over
      ? winTitle
      : lynchCascadeBanner
        ? lynchCascadeBanner
        : heirPending
          ? quietDawn ? stayQuiet : (vi ? 'Cả làng nhắm mắt.' : 'Everyone, eyes closed.')
          : currentPhase === 'night'
          ? activeNightStep?.say
          : dayStage === 'dawn'
            ? dawnLine(lang, lastNightResult, players)
            : vi ? 'Cả làng đang bàn và bỏ phiếu.' : 'The village is talking and voting.';
  const closeMenuThen = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };
  const undoButton = undoSnapshot && <UndoButton label={vi ? 'Hoàn tác' : 'Undo'} count={undoStack.length} onClick={handleUndoLastStep} />;

  // By night every seat carries its role and the called ones light up; by day only on request.
  const nightNow = currentPhase === 'night' && !lynchCascadeBanner;
  const called = nightNow && !heirPending && activeNightStep ? calledSeats(activeNightStep.roleId, players) : null;
  const seatRole = (p: Player): SeatRole | null =>
    isGameStarted && !over && (nightNow || peekRoles) && !(discovering && blind.includes(p.id) && p.roleId === 'villager')
      ? { role: p.roleId, called: called?.has(p.id) ? (activeNightStep.isFakeCallout ? 'hollow' : 'live') : undefined }
      : null;
  useShowCalled(`${rolesView} ${hideRolesForPrivacy} ${currentPhase} ${roundNumber} ${safeNightStepIndex} ${lynchCascadeBanner} ${heirPending}`);
  const rolesButton = (
    <Button
      data-testid="gm-roles-btn"
      onClick={closeMenuThen(() => setRolesView('lookup'))}
      className="w-full"
    >
      <Users className="w-5 h-5" aria-hidden />
      {vi ? 'Vai trong ván này' : 'Roles in this game'}
    </Button>
  );

  const setupProps: GmSetupProps = {
    lang,
    t,
    roomId,
    joinUrl,
    onSettings: (seat) => {
      setDrawerSeat(seat);
      setMenuOpen(true);
    },
    onZoomQr: () => {
      sound.playCardFlip();
      setShowQrModal(true);
    },
    seats,
    deckMode,
    onDeckMode: handleSwitchDeckMode,
    onCount: handleSetCustomPlayerCount,
    rolePool,
    onRolePool: (pool) => {
      setRolePool(pool);
      handleRegenerateRoles(pool);
    },
    onShuffle: () => handleRegenerateRoles(),
    deck: dealt,
    onDeck: (next) => {
      setSetupWarning('');
      setCards(next);
      setCardsEdited(true);
    },
    onSuggest: () => {
      setCards(generateBalancedRoster(seats.length));
      setCardsEdited(false);
    },
    problem,
    onAdd: handleAddPlayer,
    onRemove: handleRemovePlayer,
    onRename: handleUpdatePlayerName,
    onRole: handleUpdateRole,
    onFreeSeat: (id) => {
      releaseSeatIdsRef.current.add(id);
      setSeats((prev) =>
        prev.map((x) =>
          x.id === id
            ? { ...x, claimedByUserId: null, ...(x.roleSource === 'self_input' ? { roleId: null, roleSource: 'unassigned' as GMRoleSource, elderLives: undefined } : {}) }
            : x
        )
      );
    },
    duplicateNames,
    warning: setupWarning,
    onStart: handleStartGame,
    requests,
    onDecide: decideRequests,
  };

  return (
    <div
      data-phase={phaseSkin}
      // Daylight is the dimmer sheet of shell paper: this screen is held in a dark room.
      style={phaseSkin === 'day' ? ({ '--bg': 'var(--color-paper-2)', '--surface': 'var(--color-paper)', '--surface-2': '#d3ba84' } as React.CSSProperties) : undefined}
      // Held sideways, the notch is on one side: the table keeps clear of both, inside its own light so no dark strip
      // shows by day.
      className="relative isolate flex-1 min-h-0 flex flex-col bg-bg text-fg pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div className="absolute inset-0 -z-10">
        <GmScene />
      </div>
      <header className="relative shrink-0 grid grid-cols-[minmax(5rem,1fr)_minmax(0,auto)_minmax(5rem,1fr)] items-center gap-2 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] [@media(max-height:500px)]:pb-1 [@media(max-height:500px)]:pt-[max(0.25rem,env(safe-area-inset-top))]">
        <GmEaves />
        {isGameStarted ? (
          <div className="justify-self-start self-start flex gap-1">
            <IconButton label={vi ? 'Mở menu' : 'Open menu'} data-testid="gm-menu-btn" onClick={() => setMenuOpen(true)}>
              <Menu className="w-6 h-6" strokeWidth={2.5} aria-hidden />
            </IconButton>
            {!over && !nightNow && !rolesView && (
              <IconButton label={vi ? 'Hiện vai trên ghế' : 'Show roles on seats'} data-testid="gm-peek-roles-btn" aria-pressed={peekRoles} onClick={() => setPeekRoles((v) => !v)} className={PRESSED}>
                <Users className="w-6 h-6" strokeWidth={2.5} aria-hidden />
              </IconButton>
            )}
          </div>
        ) : (
          // Before the match this is the drawer with everything that is set once.
          <IconButton label={vi ? 'Cài đặt' : 'Setup'} data-testid="gm-menu-btn" onClick={() => setupProps.onSettings(null)} className="justify-self-start self-start">
            <Settings className="w-6 h-6" strokeWidth={2.5} aria-hidden />
          </IconButton>
        )}
        {/* Before the match the room code lies in the middle of the table: the header needs no words. */}
        <h1 className={isGameStarted || rolesView ? 'min-w-0 text-center self-center text-lead leading-tight sm:text-name sm:leading-tight [@media(max-height:500px)]:!text-lead text-balance' : 'sr-only'}>{title}</h1>
        {/* Nothing is secret while phones are joining or once the match is over. */}
        {isGameStarted && !over && <IconButton
          data-testid="gm-privacy-shield-btn"
          aria-pressed={hideRolesForPrivacy}
          label={hideRolesForPrivacy ? (vi ? 'Mở lại màn hình' : 'Uncover screen') : vi ? 'Che màn hình' : 'Cover screen'}
          onClick={() => {
            sound.playCardFlip();
            setCopyToast('');
            setPeekRoles(false);
            setHideRolesForPrivacy((prev) => !prev);
          }}
          // Pinned to the corner: a title that wraps must not move it.
          className={`justify-self-end self-start ${PRESSED}`}
        >
          {hideRolesForPrivacy ? <Eye className="w-6 h-6" strokeWidth={2.5} aria-hidden /> : <EyeOff className="w-6 h-6" strokeWidth={2.5} aria-hidden />}
        </IconButton>}
      </header>

      {syncError && (
        <div role="alert" data-testid="gm-sync-error" className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b-2 border-danger text-sm font-bold">
          <span>{syncError}</span>
          <Button onClick={() => setSyncRetry((n) => n + 1)} className="shrink-0">
            {vi ? 'Thử lại' : 'Retry'}
          </Button>
        </div>
      )}

      {copyToast && (
        <div role="status" data-testid="gm-copy-toast" className="ui-panel p-3 fixed bottom-28 left-1/2 [transform:translateX(-50%)] z-[60] w-max max-w-[92vw] flex items-center gap-2 text-sm font-bold">
          <CheckCircle2 className="w-4 h-4 text-calm shrink-0" aria-hidden />
          <span>{copyToast}</span>
        </div>
      )}

      <SeatRoles.Provider value={seatRole}>
      {hideRolesForPrivacy ? (
        <button
          type="button"
          data-testid="gm-cover"
          onClick={() => setHideRolesForPrivacy(false)}
          className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-6 p-6 text-center cursor-pointer"
        >
          <EyeOff className="w-12 h-12 text-accent shrink-0" aria-hidden />
          <span className={`${READ_TEXT} max-w-xl first-letter:uppercase`}>{publicLine}</span>
          <span className="text-fg-muted underline underline-offset-4">{vi ? 'Đã che. Chạm để mở lại.' : 'Covered. Tap to show again.'}</span>
        </button>
      ) : rolesView ? (
        <RolesScreen
          lang={lang}
          deck={dealt}
          problem={problem}
          footer={
            rolesView === 'intro' ? (
              <PrimaryCta
                data-testid="gm-enter-night-btn"
                onClick={() => {
                  sound.playNightBell();
                  setRolesView(null);
                }}
              >
                {vi ? 'Vào Đêm 1' : 'Start Night 1'}
              </PrimaryCta>
            ) : (
              <PrimaryCta data-testid="gm-roles-close-btn" onClick={() => setRolesView(null)}>
                {vi ? 'Quay lại bàn' : 'Back to the table'}
              </PrimaryCta>
            )
          }
        />
      ) : !isGameStarted ? (
        <GmSetup {...setupProps} />
      ) : over ? (
        <Screen
          footer={
            <>
              {undoButton}
              <PrimaryCta data-testid="gm-play-new-match-btn" onClick={handleResetForNewMatch}>
                {vi ? 'Ván mới' : 'New match'}
              </PrimaryCta>
            </>
          }
        >
          {/* A sideways phone: every name and role without scrolling, so two rows of wide cards and short pictures. */}
          <div
            data-testid="gm-victory-modal"
            style={{ '--cols': Math.ceil(players.length / 2) } as React.CSSProperties}
            className={`space-y-3 [@media(max-height:500px)]:space-y-1 [@media(max-height:500px)]:[&_[data-testid=role-reveal-roster]]:space-y-1 [@media(max-height:400px)]:-my-1.5 text-center ${players.length > 8 ? '[@media(max-height:500px)]:[&_ul]:!grid-cols-[repeat(var(--cols),minmax(0,5.5rem))] [@media(max-height:500px)]:[&_ul]:!gap-x-1' : ''}`}
          >
            <div className="[@media(max-height:500px)]:flex flex-wrap items-baseline justify-center gap-x-2 [@media(max-height:400px)]:[&>*]:!leading-tight">
              <h2 className="text-title [@media(max-height:500px)]:!text-name">{winTitle}</h2>
              <p className="text-fg-muted [@media(max-height:500px)]:text-caption">{gameResult?.reason}</p>
            </div>
            {lynchCascadeBanner && <p className="font-bold first-letter:uppercase">{lynchCascadeBanner}</p>}
            {/* Ended by the night: the village is only now opening its eyes and has not heard who died. */}
            {currentPhase === 'day' && dayStage === 'dawn' && lastNightResult && <p className="font-bold">{dawnLine(lang, lastNightResult, players)}</p>}
            {/* Full role reveal roster at match end (BUG-24) */}
            {(() => {
              const couple = coupleHeld(story, players);
              return couple && <p data-testid="gameover-couple-held" className="font-bold text-balance">{coupleHeldLine(couple, asCalled(players), lang)}</p>;
            })()}
            <RoleRevealRoster players={players} headerAction={<StoryButton story={story} players={asCalled(players)} winner={gameResult?.winner ?? 'draw'} lang={lang} />} turnedCursedIds={players.filter((p) => p.roleId === 'werewolf' && seats.some((s) => s.id === p.id && s.roleId === 'cursed')).map((p) => p.id)} lang={lang} scroll={false} compact copiedIds={players.filter((p) => p.roleId !== 'doppelganger' && seats.some((s) => s.id === p.id && s.roleId === 'doppelganger')).map((p) => p.id)} />
          </div>
        </Screen>
      ) : lynchCascadeBanner ? (
        <Stage
          players={players}
          lang={lang}
          // Who fell just now: alive in the snapshot taken before the hanging.
          state={(p) => (!p.isAlive && undoSnapshot?.players.find((b) => b.id === p.id)?.isAlive ? { marks: ['fallen'] } : {})}
          center={null}
          read={
            <div role="alert" data-testid="gm-lynch-cascade-banner" data-phase="day" className="ui-panel !bg-none !bg-paper px-3 py-2 text-center shadow-[0_6px_0_rgb(0_0_0/.45)]">
              <p className={`${READ_TEXT} first-letter:uppercase`}>“{lynchCascadeBanner}”</p>
            </div>
          }
          footer={
            <>
              {undoButton}
              <PrimaryCta data-testid="gm-dismiss-lynch-banner-btn" onClick={() => setLynchCascadeBanner(null)}>
                {vi ? 'Đã đọc xong' : 'Done reading'}
              </PrimaryCta>
            </>
          }
        />
      ) : heirPending ? (
        <Stage
          testId="gm-heir-screen"
          players={players}
          lang={lang}
          state={(p) => ({ chosen: heirs.some((h) => h.player.id === p.id) })}
          read={
            <div data-phase="day" className="ui-panel !bg-none !bg-paper px-3 py-2 text-center space-y-1 shadow-[0_6px_0_rgb(0_0_0/.45)]">
              {quietDawn ? <p className="font-bold">{stayQuiet}</p> : <p className={READ_TEXT}>“{vi ? 'Cả làng nhắm mắt.' : 'Everyone, eyes closed.'}”</p>}
              {heirs.map((h) => (
                <p key={h.by} data-testid="gm-heir-note" className="font-bold text-accent text-balance">
                  {h.role === null
                    ? vi
                      ? `Chạm vai ghế ${h.by + 1}, báo riêng: Bán Sói ${h.player.name} đã bị cắn, giờ là Ma Sói, đêm sau thức cùng bầy.`
                      : `Tap seat ${h.by + 1} and tell them quietly: the Cursed ${h.player.name} was bitten, is now a Werewolf and wakes with the pack next night.`
                    : vi
                      ? `Chạm vai ghế ${h.by + 1}, báo riêng: Nhân Bản ${h.player.name} giờ là ${roleName(h.role, lang)}.`
                      : `Tap seat ${h.by + 1} and tell them quietly: the Doppelgänger ${h.player.name} is now the ${roleName(h.role, lang)}.`}
                </p>
              ))}
            </div>
          }
          footer={
            <>
              {undoButton}
              <PrimaryCta data-testid="gm-heir-done" onClick={() => {
                if (quietDawn) sound.playDayGong();
                setHeirTold((t) => t + heirs.map((h) => h.key).join(''));
              }}>
                {vi ? 'Đã báo' : 'Told'}
              </PrimaryCta>
            </>
          }
        />
      ) : currentPhase === 'night' ? (
        activeNightStep && (
          <GmNight
            lang={lang}
            round={roundNumber}
            steps={nightSteps}
            index={safeNightStepIndex}
            onStep={setNightStep}
            players={players}
            actions={nightActions}
            setActions={setNightActions}
            frenzy={wolfPupFrenzy}
            sealed={elderSealActive}
            blind={blind}
            onPointOut={(id) => {
              const role = activeNightStep.roleId;
              setPlayers((prev) => pointOut(prev, blind, id, role, activeNightStep.find ?? 0));
              setNightActions((prev) => withoutSelfTarget(prev, role, id));
            }}
            // The role lines of the night powers; a seat-finding call just reads its own sentence.
            onPlayCallout={(id) =>
              FIND_ONLY.includes(id)
                ? void sound.speakLocalized(activeNightStep.say, lang)
                // The Witch's own line offers the poison, which a small table's first night keeps locked.
                : triggerRoleVoice(id, id === 'witch' && !witchCanPoison(roundNumber, players.length) ? activeNightStep.say : undefined)
            }
            onResolve={handleResolveNight}
            undoCount={undoStack.length}
            onUndo={handleUndoLastStep}
          />
        )
      ) : (
        <GmDay
          key={roundNumber}
          lang={lang}
          t={t}
          stage={dayStage}
          onStage={setDayStage}
          players={players}
          result={lastNightResult}
          summary={lastNightSummary}
          // Why nobody has won yet: the morning after a couple first keeps a lost match going.
          note={(() => {
            const held = coupleHeld(story, players, true);
            return held && (held.k === 'night' ? held.r === roundNumber : held.r === roundNumber - 1) ? coupleHeldLine(held, asCalled(players), lang) : null;
          })()}
          seconds={timerSeconds}
          running={isTimerRunning}
          onRunning={(running) => {
            if (running) setClockRan(true);
            setIsTimerRunning(running);
          }}
          onSeconds={(s) => {
            setCustomDiscussDefaultSec((usual) => discussDefault(usual, { seconds: timerSeconds, running: isTimerRunning, ran: clockRan }, s));
            setTimerSeconds(s);
          }}
          votes={votes}
          onVotes={setVotes}
          onLynch={handleExecuteLynch}
          onSkipLynch={() => {
            pushUndoSnapshot(vi ? `Bỏ qua treo cổ (Ngày ${roundNumber})` : `Skip lynch (Day ${roundNumber})`);
            const tally = leadingVote(votes);
            setStory(recordDay(story, { round: roundNumber, before: players, after: players, votes: [], lynchedId: null, counts: tally.count, isTie: tally.tie }));
            handleNextNight();
          }}
          undoCount={undoStack.length}
          onUndo={handleUndoLastStep}
        />
      )}

      </SeatRoles.Provider>

      {menuOpen && (
        <Sheet title={isGameStarted ? 'Menu' : vi ? 'Bày bàn' : 'Set the table'} closeLabel={ut.closeEsc} onClose={() => setMenuOpen(false)} data-testid="gm-menu">
          <div className="space-y-4">
            {rolesView !== 'intro' && rolesButton}
            {!isGameStarted && <GmSettings {...setupProps} focusSeat={drawerSeat} />}
            {isGameStarted && (
              <p className="font-bold tabular-nums">
                {vi ? `Còn ${aliveCount}/${players.length} người · Phòng ${roomId}` : `${aliveCount}/${players.length} alive · Room ${roomId}`}
                {elderSealActive && <span className="block text-sm text-fg-muted">{vi ? 'Già Làng đã bị treo: phe Dân mất hết quyền năng.' : 'The Elder was hanged: the Village has lost every power.'}</span>}
              </p>
            )}
            <details>
              <summary className="flex items-center gap-2 min-h-12 font-bold cursor-pointer">
                <Smartphone className="w-5 h-5" aria-hidden />
                {vi ? 'Thêm máy người chơi' : 'Add a phone'}
              </summary>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button onClick={closeMenuThen(() => window.setTimeout(() => setShowQrModal(true), 50))} data-testid="gm-zoom-qr-btn">
                  <QrCode className="w-5 h-5" aria-hidden />
                  {vi ? 'Hiện QR' : 'Show QR'}
                </Button>
                <Button data-testid="gm-copy-join-link-btn" onClick={closeMenuThen(handleCopyJoinLink)}>
                  <Link2 className="w-5 h-5" aria-hidden />
                  {vi ? 'Chép link' : 'Copy link'}
                </Button>
                <a href={joinUrl} target="_blank" rel="noopener noreferrer" data-testid="gm-open-player-view-btn" className="ui-link col-span-2 flex items-center justify-center gap-2 font-bold">
                  {vi ? 'Mở thẻ người chơi' : 'Open player card'}
                </a>
              </div>
            </details>
            {shellTools}
            <Button data-testid="gm-feedback-btn" onClick={closeMenuThen(() => setFeedbackOpen(true))} className="w-full">
              <Mail className="w-5 h-5" aria-hidden />
              {MENU_TEXT[lang].feedback}
            </Button>
            <div className="border-t-2 border-edge pt-3 space-y-2">
              {undoSnapshot && (
                <Button onClick={closeMenuThen(handleUndoLastStep)} className="w-full">
                  <Undo2 className="w-5 h-5" aria-hidden />
                  {vi ? `Hoàn tác: ${undoSnapshot.label}` : `Undo: ${undoSnapshot.label}`}
                </Button>
              )}
              {isGameStarted &&
                (confirmReset ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="danger" data-testid="gm-confirm-reset-btn" onClick={closeMenuThen(handleResetForNewMatch)}>
                      <AlertTriangle className="w-5 h-5" aria-hidden />
                      {vi ? 'Bỏ ván này' : 'Drop match'}
                    </Button>
                    <Button data-testid="gm-cancel-reset-btn" autoFocus onClick={() => setConfirmReset(false)}>
                      {vi ? 'Ở lại' : 'Keep playing'}
                    </Button>
                  </div>
                ) : (
                  <Button variant="danger" data-testid="gm-reset-match-btn" onClick={() => setConfirmReset(true)} className="w-full">
                    <RotateCcw className="w-5 h-5" aria-hidden />
                    {vi ? 'Ván mới' : 'New match'}
                  </Button>
                ))}
              {onExit && (
                <Button variant="danger" data-testid="gm-exit-to-title-btn" onClick={onExit} className="w-full">
                  <X className="w-5 h-5" aria-hidden />
                  {vi ? 'Về trang chủ' : 'Home'}
                </Button>
              )}
            </div>
          </div>
        </Sheet>
      )}

      {feedbackOpen && (
        <React.Suspense fallback={null}>
          <FeedbackSheet lang={lang} where="gm" onClose={() => setFeedbackOpen(false)} />
        </React.Suspense>
      )}

      {showQrModal && (
        <div
          ref={qrRef}
          role="dialog"
          aria-modal="true"
          aria-label={`QR ${roomId}`}
          data-testid="gm-qr-modal"
          onClick={(e) => e.target === e.currentTarget && setShowQrModal(false)}
          className="fixed inset-0 z-[55] flex flex-col items-center justify-center gap-3 p-4 overflow-y-auto bg-bg text-fg"
        >
          <div data-testid="gm-qr-modal-room-code" className="font-title text-[3rem] leading-[1.15] tracking-[0.08em] text-accent">
            {roomId}
          </div>
          <div className="bg-ivory p-3 border-4 border-ink rounded-cut">
            <Qr url={joinUrl} label={vi ? `Mã QR phòng ${roomId}` : `QR code for room ${roomId}`} className="block w-[min(20rem,100vw-4rem,100dvh-14rem)] h-[min(20rem,100vw-4rem,100dvh-14rem)]" />
          </div>
          <div className="flex gap-2">
            <Button onClick={handleCopyRoomCode}>
              <Copy className="w-5 h-5" aria-hidden />
              {t.gmCopyCode}
            </Button>
            <Button data-testid="gm-qr-modal-close-btn" onClick={() => setShowQrModal(false)}>
              <X className="w-5 h-5" aria-hidden />
              {vi ? 'Đóng' : 'Close'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
