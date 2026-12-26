import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RefreshCw, LogOut, AlertCircle, CheckCircle2, Hourglass } from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { ROLES } from '../game/roles';
import { CardBack } from './art/CardBack';
import { CARD_FRAME, RoleCardFace } from './RoleCardModal';
import { RoleEmblem } from './icons/RoleEmblems';
import { Button, IconButton } from './ui/Button';
import { RoleListModal } from './RoleListModal';
import { GiftButton, StoryButton } from './story/StoryButton';
import { sound } from '../utils/sound';
import { realtimeClient } from '../utils/realtimeClient';
import type { GMRoomPlayerView, GMRoomSummary } from '../server/gmRooms';
import { replaceUrl } from '../hooks/useBack';
import { GM_PICK_KEY, gmRoomOwner, isFullGmRoom } from '../utils/gmTable';
import { isOldView } from '../utils/gmSync';
import { rollVillageName } from '../game/villageNames';
import { RollNameButton } from './RollNameButton';
import { useWakeLock } from '../hooks/useWakeLock';

interface VirtualCardPlayerViewProps {
  initialRoomId?: string;
  currentUser: { id: string; name: string; avatar: string };
  lang: Language;
}

const CARD_BOX = `${CARD_FRAME} h-[clamp(18rem,100dvh-19rem,28rem)] [@media(max-height:500px)]:h-[max(13rem,100dvh-10rem)]`;
// Short landscape: the face lies down (art left, words right). The face-down back keeps 3:5 inside a slot
// of the same width, so the buttons beside it never move.
// ponytail: styles RoleCardFace's children from outside; give it a `lying` prop if that markup changes.
const CARD_SLOT = 'flex justify-center shrink-0 [@media(max-height:500px)_and_(min-width:560px)]:w-[25rem]';
const CARD_LYING = [
  '[@media(max-height:500px)_and_(min-width:560px)]:!aspect-auto [@media(max-height:500px)_and_(min-width:560px)]:w-full [@media(max-height:500px)_and_(min-width:560px)]:!h-[clamp(12rem,100dvh-9.5rem,20rem)]',
  '[@media(max-height:500px)_and_(min-width:560px)]:[&>span]:flex-row',
  '[@media(max-height:500px)_and_(min-width:560px)]:[&>span>svg]:h-full [@media(max-height:500px)_and_(min-width:560px)]:[&>span>svg]:w-auto',
  '[@media(max-height:500px)_and_(min-width:560px)]:[&>span>span]:border-t-0 [@media(max-height:500px)_and_(min-width:560px)]:[&>span>span]:border-l-4',
].join(' ');
const roleName = (id: RoleId, lang: Language) => (ROLES[id].name[lang] || ROLES[id].name.vi).replace(/\s*\(.*\)$/, '');
const FIELD = 'w-full min-h-12 bg-bg border-2 border-fg-muted rounded-cut px-3 text-base font-bold text-fg';

function getOrCreateGMPlayerUid(): string {
  try {
    const existing = sessionStorage.getItem('werewolf_gm_player_uid');
    if (existing) return existing;
    const created = `gmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    sessionStorage.setItem('werewolf_gm_player_uid', created);
    return created;
  } catch {
    return `gmp_${Date.now().toString(36)}`;
  }
}

function loadStoredGMPlayerToken(code: string, userId: string): string {
  try {
    return sessionStorage.getItem(`gm_player_token_${code}_${userId}`) || '';
  } catch {
    return '';
  }
}

function saveStoredGMPlayerToken(code: string, userId: string, token: string): void {
  try {
    sessionStorage.setItem(`gm_player_token_${code}_${userId}`, token);
  } catch {
    // ignore
  }
}

function clearStoredGMPlayerToken(code: string, userId: string): void {
  try {
    sessionStorage.removeItem(`gm_player_token_${code}_${userId}`);
  } catch {
    // ignore
  }
}

// Waiting to be let in from the list. Survives a reload of this tab.
const ASK_KEY = 'werewolf_gm_ask';
/** The room this tab was let into from the list: it was never handed the code, so no screen shows it one. */
const ASKED_KEY = 'werewolf_gm_asked_in';
type Asking = GMRoomSummary & { token: string };

function readStored<T>(key: string): T | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null') as T | null;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: unknown): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage unavailable: a reload forgets the request
  }
}

/** One per browser, so a second tab replaces this tab's request instead of adding one. */
function deviceId(): string {
  try {
    const existing = localStorage.getItem('werewolf_gm_device');
    if (existing) return existing;
    const created = crypto.randomUUID?.() ?? `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem('werewolf_gm_device', created);
    return created;
  } catch {
    return '';
  }
}

/** Why a request ended, in one line. */
const ASK_END: Record<string, [string, string]> = {
  declined: ['Quản trò chưa nhận. Vài phút nữa hãy xin lại.', 'The Game Master said no. Ask again in a few minutes.'],
  full: ['Phòng đã đủ người.', 'The room is full.'],
  started: ['Ván đã bắt đầu.', 'The match has started.'],
  closed: ['Phòng đã đóng.', 'The room is closed.'],
  gone: ['Bạn đã xin từ một cửa sổ khác.', 'You asked again from another window.'],
  expired: ['Quản trò chưa trả lời.', 'The Game Master did not answer.'],
};

const GM_ERR_EN: Record<string, string> = {
  NETWORK_SEATS: 'This network already holds too many seats here.',
  TOO_MANY: 'Too many requests are waiting. Try again later.',
  RATE_LIMITED: 'Too fast. Wait a moment.',
  ROOM_NOT_FOUND: 'GM room not found. Check the code with your Game Master.',
  MATCH_STARTED: 'The match already started — no new seats mid-match.',
  MATCH_IN_PROGRESS: 'The match is in progress — you cannot leave your seat yet.',
  SEAT_TAKEN: 'That seat is already taken.',
  SEAT_IN_USE: 'This seat is in use by another session.',
  ROOM_FULL: 'The room is full.',
  CODES_LOCKED: 'Too many wrong codes. Try again in a few minutes.',
  GAME_CLOSED: 'The game is closed for now.',
  BUSY: 'Server busy. Try again.',
  ROOM_BUSY: 'The room is busy. Try again.',
  QUOTA_EXCEEDED: 'The server reached its limit for today.',
};

export const VirtualCardPlayerView: React.FC<VirtualCardPlayerViewProps> = ({
  initialRoomId,
  currentUser,
  lang,
}) => {
  const playerUid = useMemo(() => getOrCreateGMPlayerUid(), []);
  // 'ASK': opened from the lobby's room list, which names no code.
  const linked = (initialRoomId || '').trim().toUpperCase();
  const initialCode = linked === 'ASK' ? '' : linked;
  const [roomIdInput, setRoomIdInput] = useState<string>(initialCode);
  const [asking, setAsking] = useState<Asking | null>(() => (initialCode ? null : readStored<Asking>(ASK_KEY)));
  const [hostAway, setHostAway] = useState(false);
  const [askUntil, setAskUntil] = useState(0);
  /** Tapped in a list while the name was still empty. */
  const [picked, setPicked] = useState<GMRoomSummary | null>(null);
  const [playerNameInput, setPlayerNameInput] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('werewolf_gm_player_name');
      if (saved && saved.trim()) return saved;
    } catch {
      // ignore
    }
    return currentUser.name; // somebody who never named themselves already has a village name
  });

  const [playerView, setPlayerView] = useState<GMRoomPlayerView | null>(null);
  /** The view on screen, for the answers that arrive before the next render. */
  const shownRef = useRef<GMRoomPlayerView | null>(null);
  shownRef.current = playerView;
  const [openGMRooms, setOpenGMRooms] = useState<GMRoomSummary[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string>('');
  // News, not a state: it leaves by itself (and at once when the card is touched).
  useEffect(() => {
    if (!statusNotice) return;
    const timer = window.setTimeout(() => setStatusNotice(''), 6000);
    return () => window.clearTimeout(timer);
  }, [statusNotice]);
  const [isRevealed, setIsRevealed] = useState<boolean>(false);
  const [turning, setTurning] = useState(false);
  const [showDeck, setShowDeck] = useState(false);
  const flipTimer = useRef<number>(0);
  // Cover the card whenever the phone is put away or the app is switched.
  useEffect(() => {
    const cover = () => {
      if (!document.hidden) return;
      window.clearTimeout(flipTimer.current);
      setTurning(false);
      setIsRevealed(false);
    };
    document.addEventListener('visibilitychange', cover);
    return () => {
      window.clearTimeout(flipTimer.current);
      document.removeEventListener('visibilitychange', cover);
    };
  }, []);
  // Everyone at the table holds a phone: stay quiet while the room sleeps.
  useEffect(() => {
    sound.setNight(playerView?.phase === 'night');
    return () => sound.setNight(false);
  }, [playerView?.phase]);

  // Physical-card self-input state
  const [isEditingOwnRole, setIsEditingOwnRole] = useState<boolean>(false);
  const [selectedSelfRole, setSelectedSelfRole] = useState<RoleId | null>(null);
  const [isSavingRole, setIsSavingRole] = useState<boolean>(false);
  const [playerToken, setPlayerToken] = useState<string>('');
  const playerTokenRef = useRef<string>('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const lastMatchIdRef = useRef<string | null>(null);

  const isVi = lang === 'vi';
  const errText = (d: { error?: string; code?: string } | null, fb: string) =>
    isVi ? d?.error || fb : GM_ERR_EN[d?.code || ''] || fb;

  const applyIncomingPlayerView = useCallback(
    (nextView: GMRoomPlayerView) => {
      if (isOldView(shownRef.current, nextView)) return;
      shownRef.current = nextView;
      const prevMatchId = lastMatchIdRef.current;
      const matchChanged =
        Boolean(prevMatchId) &&
        Boolean(nextView.matchId) &&
        prevMatchId !== nextView.matchId;

      if (nextView.matchId) {
        lastMatchIdRef.current = nextView.matchId;
      }

      setPlayerView(nextView);

      if (matchChanged) {
        setIsRevealed(false);
        if (nextView.mySeat?.roleId) {
          setSelectedSelfRole(nextView.mySeat.roleId);
          setIsEditingOwnRole(false);
        } else if (nextView.canSelfInputRole) {
          setSelectedSelfRole(null);
          setIsEditingOwnRole(true);
        } else {
          setSelectedSelfRole(null);
          setIsEditingOwnRole(false);
        }
        setStatusNotice(
          isVi
            ? 'Quản Trò đã khởi tạo ván mới! Thẻ bài của bạn đã được làm mới.'
            : 'The Game Master started a new match! Your role card has been refreshed.'
        );
      } else if (!nextView.canSelfInputRole) {
        setIsEditingOwnRole(false);
      } else if (!nextView.mySeat?.roleId) {
        setIsRevealed(false);
      }
    },
    [isVi]
  );

  /** Back to the join screen: nothing of the seat is kept on this phone. */
  const forgetSeat = useCallback(
    (code: string) => {
      clearStoredGMPlayerToken(code, playerUid);
      window.clearTimeout(flipTimer.current);
      playerTokenRef.current = '';
      setPlayerToken('');
      shownRef.current = null;
      setPlayerView(null);
      setSelectedSelfRole(null);
      setTurning(false);
      setIsRevealed(false);
      setIsEditingOwnRole(false);
      setStatusNotice('');
      setErrorMsg('');
    },
    [playerUid]
  );

  const removedByGM = useCallback(
    (code: string, seat: number) => {
      forgetSeat(code);
      const asked = readStored<string>(ASKED_KEY) === code;
      setRoomIdInput(asked ? '' : code);
      if (asked) replaceUrl('?gm=ASK');
      try {
        // A reload must not take a seat again by itself.
        sessionStorage.removeItem('werewolf_gm_player_name');
      } catch {
        // storage unavailable: nothing was saved either
      }
      setErrorMsg(isVi ? `Quản trò đã gỡ máy này khỏi ghế ${seat}.` : `The Game Master removed this phone from seat ${seat}.`);
    },
    [forgetSeat, isVi]
  );

  const fetchOpenRooms = useCallback(async () => {
    try {
      const res = await fetch('/api/gm-rooms');
      const data = await res.json();
      if (data?.ok && Array.isArray(data.rooms)) {
        setOpenGMRooms(data.rooms);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchOpenRooms();
    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'gm:room_list') {
        setOpenGMRooms(evt.rooms);
      }
    });
    return () => {
      unsub();
    };
  }, [fetchOpenRooms]);

  const joinRoom = useCallback(
    async (rawCode: string, rawName?: string) => {
      const code = rawCode.trim().toUpperCase();
      const name = (rawName ?? playerNameInput).trim();
      if (code.length < 3) {
        setErrorMsg(
          isVi
            ? 'Vui lòng nhập mã phòng Quản Trò hợp lệ (VD: GM-4821).'
            : 'Please enter a valid GM room code (e.g. GM-4821).'
        );
        return;
      }
      if (!name) {
        setErrorMsg(
          isVi ? 'Vui lòng nhập tên của bạn trước khi vào phòng.' : 'Please enter your name.'
        );
        nameInputRef.current?.focus();
        nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      setIsLoading(true);
      setErrorMsg('');
      setStatusNotice('');
      try {
        try {
          sessionStorage.setItem('werewolf_gm_player_name', name);
        } catch {
          // ignore
        }
        const existingToken = loadStoredGMPlayerToken(code, playerUid);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (existingToken) headers['x-gm-player-token'] = existingToken;
        const res = await fetch(`/api/gm-rooms/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            user: {
              id: playerUid,
              name,
              avatar: currentUser.avatar || '🐺',
            },
            ...(existingToken ? { playerToken: existingToken } : {}),
            device: deviceId(),
          }),
        });
        const data = await res.json();
        // Taken off earlier, or too many seats on this network: the code no longer seats this phone, the Game Master decides.
        if ((data?.code === 'NEEDS_HOST' || data?.code === 'NETWORK_SEATS') && data.ask) {
          setRoomIdInput('');
          replaceUrl('?gm=ASK'); // a reload keeps waiting instead of joining again
          askRoom(data.ask);
          return;
        }
        if (data?.code === 'SEAT_REMOVED') {
          removedByGM(code, data.seat);
          return;
        }
        if (!res.ok || !data?.ok) {
          setErrorMsg(
            errText(
              data,
              isVi
                ? `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã từ Quản Trò.`
                : `GM room "${code}" not found. Check the code with your Game Master.`
            )
          );
          setIsLoading(false);
          return;
        }

        enterSeat(data.view as GMRoomPlayerView, data.playerToken);
      } catch {
        setErrorMsg(
          isVi
            ? 'Không thể kết nối máy chủ phòng Quản Trò. Vui lòng thử lại.'
            : 'Could not reach GM room server. Please try again.'
        );
      } finally {
        setIsLoading(false);
      }
    },
    [playerNameInput, playerUid, currentUser.avatar, isVi, removedByGM]
  );

  const enterSeat = (view: GMRoomPlayerView, token: unknown) => {
    const issuedToken =
      typeof token === 'string' && token.trim() ? token.trim() : loadStoredGMPlayerToken(view.code, playerUid);
    if (issuedToken) {
      saveStoredGMPlayerToken(view.code, playerUid, issuedToken);
      playerTokenRef.current = issuedToken;
      setPlayerToken(issuedToken);
    }
    setRoomIdInput(view.code);
    lastMatchIdRef.current = view.matchId || null;
    shownRef.current = view;
    setPlayerView(view);
    setIsRevealed(false);
    if (view.mySeat?.roleId) {
      setSelectedSelfRole(view.mySeat.roleId);
      setIsEditingOwnRole(false);
    } else if (view.canSelfInputRole) {
      setSelectedSelfRole(null);
      setIsEditingOwnRole(true);
    } else {
      setSelectedSelfRole(null);
      setIsEditingOwnRole(false);
    }
    sound.playCardFlip();
  };

  // ---- Asking to be let in from the list ----

  const postAsk = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/gm-rooms/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user: { id: playerUid, name: playerNameInput.trim(), avatar: currentUser.avatar || '🐺' },
        ...body,
      }),
    });
    return res.json();
  };

  const stopAsking = (end?: string) => {
    writeStored(ASK_KEY, null);
    setAsking(null);
    setAskUntil(0);
    setErrorMsg(end ? ASK_END[end]?.[isVi ? 0 : 1] ?? '' : '');
  };

  const cancelAsk = () => {
    if (!asking) return;
    stopAsking();
    void postAsk({ action: 'cancel', ref: asking.ref, token: asking.token }).catch(() => {});
  };

  /** One answer handler for the reply, the socket push and the fallback poll. */
  const onAsked = (room: GMRoomSummary, token: string, answer: { state?: string; ttlMs?: number; away?: boolean; view?: GMRoomPlayerView; playerToken?: string }) => {
    if (answer.state === 'pending') {
      setHostAway(Boolean(answer.away));
      const next: Asking = { ...room, token };
      writeStored(ASK_KEY, next);
      setAsking(next);
      setAskUntil(Date.now() + (answer.ttlMs ?? 0));
    } else if (answer.state === 'seated' && answer.view) {
      stopAsking();
      writeStored(ASKED_KEY, answer.view.code);
      enterSeat(answer.view, answer.playerToken);
      replaceUrl(`?gm=${encodeURIComponent(answer.view.code)}`); // a reload comes back to the seat
    } else if (answer.state) {
      stopAsking(answer.state);
      if (answer.state === 'full') void postAsk({ action: 'cancel', ref: room.ref, token }).catch(() => {});
    }
  };
  const onAskedRef = useRef(onAsked);
  onAskedRef.current = onAsked;

  const askRoom = async (room: GMRoomSummary) => {
    const name = playerNameInput.trim();
    setPicked(room);
    if (!name) {
      setErrorMsg(isVi ? 'Vui lòng nhập tên của bạn trước khi vào phòng.' : 'Please enter your name.');
      nameInputRef.current?.focus();
      return;
    }
    setIsLoading(true);
    setErrorMsg('');
    try {
      try {
        sessionStorage.setItem('werewolf_gm_player_name', name);
      } catch {
        // ignore
      }
      const data = await postAsk({ action: 'ask', ref: room.ref, device: deviceId() });
      if (!data?.ok) {
        setErrorMsg(errText(data, isVi ? 'Không xin vào được.' : 'Could not ask to join.'));
        return;
      }
      setPicked(null);
      onAsked(room, data.token || '', data);
    } catch {
      setErrorMsg(isVi ? 'Không thể kết nối máy chủ phòng Quản trò. Vui lòng thử lại.' : 'Could not reach GM room server. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // A room tapped in the lobby's list.
  useEffect(() => {
    const room = readStored<GMRoomSummary>(GM_PICK_KEY);
    writeStored(GM_PICK_KEY, null);
    if (room && !initialCode) askRoom(room);
  }, []);

  useEffect(() => {
    if (!asking) return;
    const { ref, token } = asking;
    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'gm:request_state' && evt.ref === ref) onAskedRef.current(asking, token, evt);
    });
    realtimeClient.subscribeGMRequest(ref, playerUid, token);
    // Same fallback as the seat below: only while the socket is down.
    const poll = window.setInterval(async () => {
      if (realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected') return;
      try {
        const data = await postAsk({ action: 'status', ref, token });
        if (data?.ok) onAskedRef.current(asking, token, data);
      } catch {
        // ignore transient network glitches
      }
    }, 3000);
    return () => {
      window.clearInterval(poll);
      unsub();
      realtimeClient.unsubscribeGM();
    };
  }, [asking?.ref, asking?.token]);

  useEffect(() => {
    if (!askUntil) return;
    const timer = window.setTimeout(() => stopAsking('expired'), Math.max(0, askUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [askUntil]);

  // Prefill room code if initialRoomId was passed in; only auto-join if player already saved their real-life name in this session
  useEffect(() => {
    if (initialCode.length >= 3 && !playerView) {
      const cleanCode = initialCode;
      setRoomIdInput(cleanCode);
      try {
        const savedName = sessionStorage.getItem('werewolf_gm_player_name');
        if (savedName && savedName.trim()) {
          joinRoom(cleanCode, savedName.trim());
        }
      } catch {
        // wait for user to enter their name
      }
    }
  }, [initialRoomId]);

  // Real-time WebSocket subscription + resilient HTTP polling fallback for live updates ONLY for this player's own seat (BUG-05)
  useEffect(() => {
    if (!playerView?.code) return;
    const roomCode = playerView.code;
    const activeToken =
      playerToken || playerTokenRef.current || loadStoredGMPlayerToken(roomCode, playerUid);

    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'gm:player_state' && evt.view.code === roomCode) {
        applyIncomingPlayerView(evt.view);
      } else if (evt.type === 'gm:player_removed' && evt.code === roomCode) {
        removedByGM(roomCode, evt.seat);
      }
    });

    realtimeClient.subscribeGMPlayer(roomCode, playerUid, activeToken || undefined);

    const pollInterval = window.setInterval(async () => {
      if (realtimeClient.pacesGm() || (realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected')) {
        return;
      }
      try {
        const token =
          playerTokenRef.current || activeToken || loadStoredGMPlayerToken(roomCode, playerUid);
        const headers: Record<string, string> = {};
        if (token) headers['x-gm-player-token'] = token;
        const res = await fetch(
          `/api/gm-rooms/${encodeURIComponent(roomCode)}/player/${encodeURIComponent(playerUid)}`,
          { headers }
        );
        const data = await res.json();
        if (data?.ok && data.view) {
          applyIncomingPlayerView(data.view);
        } else if (data?.code === 'SEAT_REMOVED') {
          removedByGM(roomCode, data.seat);
        }
      } catch {
        // ignore transient network glitches
      }
    }, 3000);

    return () => {
      window.clearInterval(pollInterval);
      unsub();
      realtimeClient.unsubscribeGM();
    };
  }, [playerView?.code, playerUid, playerToken, applyIncomingPlayerView, removedByGM]);

  const handleSubmitSelfRole = async () => {
    if (!playerView?.code || !selectedSelfRole) return;
    setIsSavingRole(true);
    setErrorMsg('');
    setStatusNotice('');
    try {
      const token =
        playerTokenRef.current ||
        playerToken ||
        loadStoredGMPlayerToken(playerView.code, playerUid);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['x-gm-player-token'] = token;
      const res = await fetch(
        `/api/gm-rooms/${encodeURIComponent(playerView.code)}/self-role`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            userId: playerUid,
            roleId: selectedSelfRole,
            ...(token ? { playerToken: token } : {}),
          }),
        }
      );
      const data = await res.json();
      // The chair was given up while this was on its way: the answer must not seat the page again.
      if (shownRef.current?.code !== playerView.code) return;
      if (!res.ok || !data?.ok) {
        setErrorMsg(errText(data, isVi ? 'Không thể lưu lá bài của bạn.' : 'Could not save your card.'));
        return;
      }
      sound.playCardFlip();
      // The socket may already have shown a newer card than this answer.
      if (!isOldView(shownRef.current, data.view)) {
        shownRef.current = data.view;
        setPlayerView(data.view);
      }
      setIsEditingOwnRole(false);
      setIsRevealed(false);
      setStatusNotice(
        isVi
          ? 'Đã gửi lá bài của bạn về bảng Quản Trò! Màn hình đã tự ẩn để chống nhìn trộm.'
          : 'Your card has been sent to the Game Master and hidden for privacy!'
      );
    } catch {
      setErrorMsg(
        isVi ? 'Lỗi kết nối khi lưu lá bài.' : 'Connection error while saving your role.'
      );
    } finally {
      setIsSavingRole(false);
    }
  };

  const handleLeaveRoom = async () => {
    const leavingCode = playerView?.code;
    realtimeClient.unsubscribeGM();
    if (leavingCode) {
      const token =
        playerTokenRef.current ||
        playerToken ||
        loadStoredGMPlayerToken(leavingCode, playerUid);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['x-gm-player-token'] = token;
        await fetch(`/api/gm-rooms/${encodeURIComponent(leavingCode)}/leave`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            userId: playerUid,
            ...(token ? { playerToken: token } : {}),
          }),
        });
      } catch {
        // ignore network errors during leave
      }
      forgetSeat(leavingCode);
      if (readStored<string>(ASKED_KEY) === leavingCode) {
        writeStored(ASKED_KEY, null);
        setRoomIdInput('');
        replaceUrl('?gm=ASK');
      }
    }
    fetchOpenRooms();
  };

  const mySeat = playerView?.mySeat || null;
  const deckName = (mode: GMRoomSummary['deckMode']) =>
    mode === 'physical_cards' ? (isVi ? 'Bài thật' : 'Real cards') : isVi ? 'Chia bài qua máy' : 'Cards on phones';
  const submit = () => (picked && !roomIdInput.trim() ? askRoom(picked) : joinRoom(roomIdInput));
  const myRoleDef = mySeat?.roleId ? ROLES[mySeat.roleId] : null;
  const showRoleInputUI = Boolean(
    playerView?.canSelfInputRole && (isEditingOwnRole || !mySeat?.roleId)
  );

  /** Covering is instant (someone is peeking); revealing turns the card. Same timing and sound for every role. */
  const flip = () => {
    if (turning) return;
    sound.playCardReveal();
    setStatusNotice(''); // they are at their card: the news has been read
    if (isRevealed || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setIsRevealed(!isRevealed);
      return;
    }
    setTurning(true);
    flipTimer.current = window.setTimeout(() => {
      setIsRevealed(true);
      setTurning(false);
    }, 200);
  };

  const locked = playerView?.status === 'in_match' && !playerView.result;
  useWakeLock(playerView?.status === 'in_match');
  const faceUp = Boolean(myRoleDef) && isRevealed;
  const editSelf = () => {
    setSelectedSelfRole(mySeat?.roleId ?? null);
    setIsEditingOwnRole(true);
  };
  const alert = errorMsg && (
    <p role="alert" className="ui-panel p-3 border-danger flex items-center gap-2 text-sm font-bold">
      <AlertCircle className="w-5 h-5 text-danger shrink-0" aria-hidden />
      <span>{errorMsg}</span>
    </p>
  );

  return (
    <div data-testid="gm-player-card-view" className="max-w-md [@media(max-height:500px)]:max-w-2xl mx-auto space-y-3 pb-4">
      {!playerView ? (
        <>
          <h1 className="text-title text-center [@media(max-height:500px)]:sr-only">{isVi ? 'Lấy thẻ vai' : 'Get your card'}</h1>
          {asking ? (
            <div data-testid="gm-ask-waiting" className="ui-panel p-4 [@media(max-height:500px)]:p-3 flex flex-col items-center gap-3 [@media(max-height:500px)]:gap-2 text-center max-w-md mx-auto">
              <Hourglass className="w-10 h-10 text-accent motion-safe:animate-pulse [@media(max-height:500px)]:hidden" aria-hidden />
              <p role="status" className="font-title text-name">{isVi ? 'Đang chờ Quản trò' : 'Waiting for the Game Master'}</p>
              <p className="text-sm font-bold text-fg-muted break-words max-w-full">
                {gmRoomOwner(asking, isVi)} · {deckName(asking.deckMode)} · {asking.claimedCount}/{asking.playerCount}
              </p>
              {/* Always in the tree, so a screen reader hears it appear */}
              <p role="status" data-testid="gm-ask-host-away" className="text-sm font-bold text-accent empty:hidden">
                {hostAway && (isVi ? 'Quản trò đang vắng, chưa ai nhận được bạn.' : 'The Game Master is away, so nobody can let you in yet.')}
              </p>
              <Button data-testid="gm-ask-cancel-btn" onClick={cancelAsk} className="w-full">
                {isVi ? 'Hủy' : 'Cancel'}
              </Button>
            </div>
          ) : (
          <>
          <div className="space-y-3 [@media(max-height:500px)_and_(min-width:560px)]:space-y-0 [@media(max-height:500px)_and_(min-width:560px)]:grid [@media(max-height:500px)_and_(min-width:560px)]:grid-cols-[1fr_1fr_auto] [@media(max-height:500px)_and_(min-width:560px)]:items-end [@media(max-height:500px)_and_(min-width:560px)]:gap-2">
          <div className="space-y-1">
            <label htmlFor="gm-player-name-input" className="block text-sm font-bold">
              {isVi ? 'Tên của bạn' : 'Your name'}
            </label>
            <div className="relative">
            <input
              ref={nameInputRef}
              id="gm-player-name-input"
              data-testid="gm-player-name-input"
              type="text"
              maxLength={32}
              value={playerNameInput}
              onChange={(e) => setPlayerNameInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !isLoading && submit()}
              placeholder={isVi ? 'VD: Đức Huy' : 'e.g. Alex'}
              className={`${FIELD} !pr-12`}
            />
            <RollNameButton lang={isVi ? 'vi' : 'en'} onRoll={() => setPlayerNameInput(rollVillageName([playerNameInput]))} />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="gm-player-room-code-input" className="block text-sm font-bold">
              {isVi ? 'Mã phòng của Quản trò' : 'Room code from the GM'}
            </label>
            <input
              id="gm-player-room-code-input"
              data-testid="gm-player-room-code-input"
              type="text"
              value={roomIdInput}
              onChange={(e) => {
                setRoomIdInput(e.target.value.toUpperCase());
                setErrorMsg('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && !isLoading && joinRoom(roomIdInput)}
              placeholder="GM-4821"
              className={`${FIELD} font-title !font-normal !text-[1.625rem] uppercase tracking-[0.1em] text-center`}
            />
          </div>
          <Button variant="primary" data-testid="gm-player-join-btn" busy={isLoading} onClick={submit} className="w-full">
            {picked && !roomIdInput.trim() ? (isVi ? 'Xin vào' : 'Ask to join') : isVi ? 'Vào phòng' : 'Join room'}
          </Button>
          </div>
          {alert}

          {/* Open rooms: head counts only, never a code or a role. A link or QR already names the room. */}
          {(!initialCode || readStored<string>(ASKED_KEY) === initialCode) && openGMRooms.length > 0 && (
            <section className="space-y-2 pt-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lead">{isVi ? 'Phòng đang mở' : 'Open rooms'}</h2>
                <IconButton label={isVi ? 'Làm mới' : 'Refresh'} onClick={fetchOpenRooms}>
                  <RefreshCw className="w-5 h-5" aria-hidden />
                </IconButton>
              </div>
              {openGMRooms.map((room) => (
                <Button key={room.ref} data-testid="gm-ask-room-btn" disabled={isLoading || isFullGmRoom(room)} onClick={() => askRoom(room)} className="w-full !justify-between text-left">
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate">{gmRoomOwner(room, isVi)}</span>
                    <span className="block text-sm font-normal tabular-nums">
                      {deckName(room.deckMode)} · {room.claimedCount}/{room.playerCount}
                    </span>
                  </span>
                  <span className="text-sm font-normal shrink-0">{isFullGmRoom(room) ? (isVi ? 'Đủ người' : 'Full') : isVi ? 'Xin vào' : 'Ask to join'}</span>
                </Button>
              ))}
            </section>
          )}
          </>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <p data-testid="gm-player-seat-name" className="text-name font-title leading-tight break-words text-balance">
                {mySeat ? `#${mySeat.seatNumber} ${mySeat.name}` : playerNameInput}
              </p>
              {mySeat && !mySeat.isAlive && (
                <p data-testid="gm-player-out" className="text-sm font-bold text-danger">
                  {mySeat.fellWith ? (isVi ? `Cùng chết theo ${mySeat.fellWith}` : `Also gone with ${mySeat.fellWith}`) : isVi ? 'Đã bị loại' : 'Eliminated'}
                </p>
              )}
            {playerView.result && (
              <p data-testid="gm-player-result-banner" role="status" className="font-title text-name leading-tight text-accent">
                {
                  {
                    villagers: isVi ? 'Dân Làng thắng' : 'Villagers win',
                    werewolves: isVi ? 'Ma Sói thắng' : 'Werewolves win',
                    lovers: isVi ? 'Tình Nhân thắng' : 'Lovers win',
                    tanner: isVi ? 'Kẻ Chán Đời thắng' : 'Tanner wins',
                    draw: isVi ? 'Hòa' : 'Draw',
                  }[playerView.result]
                }
              </p>
            )}
            </div>
            {/* Seats stay locked while a match runs, so there is nothing to offer then. */}
            {!locked && (
              <Button onClick={handleLeaveRoom} className="shrink-0 !px-3 !text-sm">
                <LogOut className="w-4 h-4" aria-hidden />
                {isVi ? 'Rời phòng' : 'Leave'}
              </Button>
            )}
          </div>

          {statusNotice && (
            <p role="status" className="ui-panel p-3 flex items-center gap-2 text-sm font-bold">
              <CheckCircle2 className="w-5 h-5 text-calm shrink-0" aria-hidden />
              <span>{statusNotice}</span>
            </p>
          )}
          {alert}

          {/* The moderator's undo takes the tale away, and the open scroll with it. */}
          {playerView.result && playerView.tale && (
            <div className="flex items-center gap-2">
              <GiftButton
                story={playerView.tale.story}
                players={playerView.tale.cast.map((c, i) => ({ ...c, id: `s${i}`, avatar: '' }))}
                winner={playerView.result}
                seat={(mySeat?.seatNumber ?? 0) - 1}
                lang={lang}
              />
              <StoryButton
                wide
                story={playerView.tale.story}
                players={playerView.tale.cast.map((c, i) => ({ ...c, id: `s${i}`, avatar: '' }))}
                winner={playerView.result}
                lang={lang}
              />
            </div>
          )}

          {showRoleInputUI ? (
            <div data-testid="gm-self-role-input-panel" className="space-y-3">
              <h2 className="text-name">{isVi ? 'Bạn bốc được lá nào?' : 'Which card did you draw?'}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 [@media(max-height:500px)_and_(min-width:560px)]:grid-cols-4 gap-2">
                {Object.values(ROLES).map((role) => (
                  <Button
                    key={role.id}
                    data-testid={`self-role-option-${role.id}`}
                    aria-pressed={selectedSelfRole === role.id}
                    onClick={() => {
                      sound.playCardFlip();
                      setSelectedSelfRole(role.id);
                    }}
                    className="!justify-start !px-2 !text-sm text-left leading-tight aria-pressed:bg-accent aria-pressed:text-bg"
                  >
                    <RoleEmblem roleId={role.id} className="w-7 h-7 shrink-0" />
                    <span className="min-w-0">{roleName(role.id, lang)}</span>
                  </Button>
                ))}
              </div>
              <div className="sticky bottom-0 flex gap-2 bg-bg py-2">
                {mySeat?.roleId && <Button onClick={() => setIsEditingOwnRole(false)}>{isVi ? 'Hủy' : 'Cancel'}</Button>}
                <Button
                  variant="primary"
                  data-testid="gm-submit-self-role-btn"
                  busy={isSavingRole}
                  disabled={!selectedSelfRole}
                  lockedLabel={isVi ? 'Chọn lá trên tay bạn' : 'Pick the card in your hand'}
                  onClick={handleSubmitSelfRole}
                  className="flex-1"
                >
                  {selectedSelfRole && (isVi ? `Tôi là ${roleName(selectedSelfRole, lang)}` : `I am the ${roleName(selectedSelfRole, lang)}`)}
                </Button>
              </div>
            </div>
          ) : (
            <div
              data-testid="gm-private-role-card"
              className="flex flex-col items-center gap-3 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-start [@media(max-height:500px)]:justify-center [@media(max-height:500px)]:gap-6"
            >
              <div className={CARD_SLOT}>
              <button
                type="button"
                data-testid="gm-card-face"
                data-face={faceUp ? 'up' : 'down'}
                disabled={!myRoleDef}
                onClick={flip}
                aria-label={faceUp ? undefined : isVi ? 'Thẻ vai đang úp' : 'Face-down role card'}
                className={`${CARD_BOX} ${faceUp ? CARD_LYING : ''} ${turning ? '[transform:rotateY(90deg)]' : ''} ${myRoleDef ? 'cursor-pointer' : ''}`}
              >
                {faceUp && myRoleDef ? (
                  <RoleCardFace roleId={myRoleDef.id} lang={lang} nameTestId="gm-revealed-role-name" />
                ) : (
                  // Face down: the same markup for every role.
                  <CardBack className="absolute inset-0 w-full h-full" />
                )}
              </button>
              </div>

              <div className="w-full max-w-xs flex flex-col gap-2">
                {!myRoleDef ? (
                  <p
                    data-testid={playerView.status === 'setup' && playerView.deckMode === 'virtual_deck' ? 'gm-waiting-for-deal-card' : undefined}
                    role="status"
                    className="text-center font-bold"
                  >
                    {playerView.status === 'setup' && playerView.deckMode === 'virtual_deck'
                      ? isVi ? 'Đã giữ ghế. Chờ Quản trò chia bài.' : 'Seat taken. Waiting for the deal.'
                      : isVi ? 'Chờ Quản trò cho vai của bạn.' : 'Waiting for the GM to give you a role.'}
                  </p>
                ) : !isRevealed ? (
                  <>
                    <Button variant="primary" data-testid="gm-reveal-my-card-btn" onClick={flip} className="w-full">
                      {isVi ? 'Xem vai của tôi' : 'Show my role'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button data-testid="gm-hide-my-card-btn" onClick={flip} className="w-full min-h-14">
                      {isVi ? 'Úp thẻ' : 'Hide card'}
                    </Button>
                  </>
                )}
                {/* The same for every player: which roles are in the match, never who holds them. */}
                {playerView.roleDeck && (
                  <Button variant="ghost" data-testid="gm-player-roles-btn" onClick={() => setShowDeck(true)}>
                    {isVi ? 'Vai trong ván' : 'Roles in this game'}
                  </Button>
                )}
                {myRoleDef && playerView.canSelfInputRole && (
                  <Button variant="ghost" data-testid="gm-edit-self-role-btn" onClick={editSelf}>
                    {isVi ? 'Đổi lá đã nhập' : 'Change my card'}
                  </Button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {showDeck && playerView?.roleDeck && <RoleListModal lang={lang} roleIds={playerView.roleDeck} onClose={() => setShowDeck(false)} />}
    </div>
  );
};
