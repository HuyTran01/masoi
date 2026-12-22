import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ChevronDown, RefreshCw, LogOut, AlertCircle, CheckCircle2 } from 'lucide-react';
import { RoleId, Language } from '../types/game';
import { ROLES } from '../game/roles';
import { RoleArt } from './art/RoleArt';
import { CardBack } from './art/CardBack';
import { RoleEmblem } from './icons/RoleEmblems';
import { Button, IconButton } from './ui/Button';
import { sound } from '../utils/sound';
import { realtimeClient } from '../utils/realtimeClient';
import type { GMRoomPlayerView, GMRoomSummary } from '../server/gmRooms';

interface VirtualCardPlayerViewProps {
  initialRoomId?: string;
  currentUser: { id: string; name: string; avatar: string };
  lang: Language;
}

// ponytail: same sentences and card box as RoleCardModal on refresh-ui-cards; import them from there once merged.
const ROLE_JOB: Record<RoleId, Record<Language, string>> = {
  villager: { vi: 'Tìm ra Sói rồi bỏ phiếu treo cổ.', en: 'Find the wolves and vote them out.' },
  werewolf: { vi: 'Mỗi đêm cùng bầy cắn một người.', en: 'Each night the pack bites one player.' },
  seer: { vi: 'Mỗi đêm soi xem một người có phải Sói.', en: 'Each night check one player for wolf.' },
  bodyguard: { vi: 'Mỗi đêm che một người khỏi Sói.', en: 'Each night shield one player from wolves.' },
  witch: { vi: 'Một bình cứu người, một bình độc.', en: 'One potion saves, one poisons.' },
  hunter: { vi: 'Chết trong đêm thì bắn người đã ghim.', en: 'Die at night and your mark is shot.' },
  cupid: { vi: 'Đêm đầu ghép hai người thành cặp đôi.', en: 'First night, bind two lovers.' },
  wolf_pup: { vi: 'Bạn chết thì đêm sau bầy cắn hai người.', en: 'When you die the pack bites twice.' },
  tanner: { vi: 'Lừa cả làng treo cổ bạn là bạn thắng.', en: 'Get yourself hanged and you win.' },
  elder: { vi: 'Sói phải cắn hai lần mới hạ được bạn.', en: 'Wolves must bite you twice.' },
  doppelganger: { vi: 'Đêm đầu chọn một người để thế vai.', en: 'First night, pick whose role to inherit.' },
  cursed: { vi: 'Bị Sói cắn thì bạn hóa Sói.', en: 'Bitten by wolves, you turn wolf.' },
  traitor: { vi: 'Che cho bầy Sói. Soi ra vẫn là Dân.', en: 'Cover the wolves. You read as villager.' },
};
const CARD_BOX =
  'relative block shrink-0 aspect-[3/5] h-[clamp(18rem,100dvh-19rem,28rem)] [@media(max-height:500px)]:h-[max(16rem,100dvh-9rem)] rounded-[5px] border-4 border-ink overflow-hidden transition-transform duration-200 ease-carve';
const FACTION = {
  villager: { vi: 'Phe Dân', en: 'Village', tone: 'text-calm' },
  werewolf: { vi: 'Phe Sói', en: 'Wolves', tone: 'text-danger' },
  neutral: { vi: 'Phe riêng', en: 'On your own', tone: 'text-accent' },
};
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

const GM_ERR_EN: Record<string, string> = {
  ROOM_NOT_FOUND: 'GM room not found. Check the code with your Game Master.',
  MATCH_STARTED: 'The match already started — no new seats mid-match.',
  MATCH_IN_PROGRESS: 'The match is in progress — you cannot leave your seat yet.',
  SEAT_TAKEN: 'That seat is already taken.',
  SEAT_IN_USE: 'This seat is in use by another session.',
  ROOM_FULL: 'The room is full.',
};

export const VirtualCardPlayerView: React.FC<VirtualCardPlayerViewProps> = ({
  initialRoomId,
  currentUser,
  lang,
}) => {
  const playerUid = useMemo(() => getOrCreateGMPlayerUid(), []);
  const [roomIdInput, setRoomIdInput] = useState<string>(() =>
    (initialRoomId || '').trim().toUpperCase()
  );
  const [playerNameInput, setPlayerNameInput] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem('werewolf_gm_player_name');
      if (saved && saved.trim()) return saved;
    } catch {
      // ignore
    }
    return '';
  });

  const [playerView, setPlayerView] = useState<GMRoomPlayerView | null>(null);
  const [openGMRooms, setOpenGMRooms] = useState<GMRoomSummary[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [isRevealed, setIsRevealed] = useState<boolean>(false);
  const [turning, setTurning] = useState(false);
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
          }),
        });
        const data = await res.json();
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

        const view = data.view as GMRoomPlayerView;
        const issuedToken =
          typeof data.playerToken === 'string' && data.playerToken.trim()
            ? data.playerToken.trim()
            : loadStoredGMPlayerToken(view.code, playerUid);
        if (issuedToken) {
          saveStoredGMPlayerToken(view.code, playerUid, issuedToken);
          playerTokenRef.current = issuedToken;
          setPlayerToken(issuedToken);
        }
        setRoomIdInput(view.code);
        lastMatchIdRef.current = view.matchId || null;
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
    [playerNameInput, playerUid, currentUser.avatar, isVi]
  );

  // Prefill room code if initialRoomId was passed in; only auto-join if player already saved their real-life name in this session
  useEffect(() => {
    if (initialRoomId && initialRoomId.trim().length >= 3 && !playerView) {
      const cleanCode = initialRoomId.trim().toUpperCase();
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
      }
    });

    realtimeClient.subscribeGMPlayer(roomCode, playerUid, activeToken || undefined);

    const pollInterval = window.setInterval(async () => {
      if (realtimeClient.getTransportMode() === 'ws' && realtimeClient.getStatus() === 'connected') {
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
  }, [playerView?.code, playerUid, playerToken, applyIncomingPlayerView]);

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
      if (!res.ok || !data?.ok) {
        setErrorMsg(errText(data, isVi ? 'Không thể lưu lá bài của bạn.' : 'Could not save your card.'));
        return;
      }
      sound.playCardFlip();
      setPlayerView(data.view);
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

  const handleRefreshMyCard = async () => {
    if (!playerView?.code) return;
    try {
      const token =
        playerTokenRef.current ||
        playerToken ||
        loadStoredGMPlayerToken(playerView.code, playerUid);
      const headers: Record<string, string> = {};
      if (token) headers['x-gm-player-token'] = token;
      const res = await fetch(
        `/api/gm-rooms/${encodeURIComponent(playerView.code)}/player/${encodeURIComponent(playerUid)}`,
        { headers }
      );
      const data = await res.json();
      if (data?.ok && data.view) {
        applyIncomingPlayerView(data.view);
        sound.playCardFlip();
      }
    } catch {
      // ignore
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
      clearStoredGMPlayerToken(leavingCode, playerUid);
    }
    playerTokenRef.current = '';
    setPlayerToken('');
    setPlayerView(null);
    setSelectedSelfRole(null);
    setIsRevealed(false);
    setIsEditingOwnRole(false);
    setStatusNotice('');
    setErrorMsg('');
    fetchOpenRooms();
  };

  const mySeat = playerView?.mySeat || null;
  const myRoleDef = mySeat?.roleId ? ROLES[mySeat.roleId] : null;
  const showRoleInputUI = Boolean(
    playerView?.canSelfInputRole && (isEditingOwnRole || !mySeat?.roleId)
  );

  /** Covering is instant (someone is peeking); revealing turns the card. Same timing and sound for every role. */
  const flip = () => {
    if (turning) return;
    sound.playCardReveal();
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
          <h1 className="text-title text-center">{isVi ? 'Lấy thẻ vai' : 'Get your card'}</h1>
          <div className="space-y-1">
            <label htmlFor="gm-player-name-input" className="block text-sm font-bold">
              {isVi ? 'Tên của bạn' : 'Your name'}
            </label>
            <input
              ref={nameInputRef}
              id="gm-player-name-input"
              data-testid="gm-player-name-input"
              type="text"
              maxLength={32}
              value={playerNameInput}
              onChange={(e) => setPlayerNameInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !isLoading && joinRoom(roomIdInput)}
              placeholder={isVi ? 'VD: Đức Huy' : 'e.g. Alex'}
              className={FIELD}
            />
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
          {alert}
          <Button variant="primary" data-testid="gm-player-join-btn" busy={isLoading} onClick={() => joinRoom(roomIdInput)} className="w-full">
            {isVi ? 'Vào phòng' : 'Join room'}
          </Button>

          {/* Open rooms: codes and head counts only, never roles. */}
          {openGMRooms.length > 0 && (
            <section className="space-y-2 pt-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lead">{isVi ? 'Phòng đang mở' : 'Open rooms'}</h2>
                <IconButton label={isVi ? 'Làm mới' : 'Refresh'} onClick={fetchOpenRooms}>
                  <RefreshCw className="w-5 h-5" aria-hidden />
                </IconButton>
              </div>
              {openGMRooms.map((room) => (
                <Button
                  key={room.code}
                  onClick={() => {
                    setRoomIdInput(room.code);
                    joinRoom(room.code);
                  }}
                  className="w-full !justify-between"
                >
                  <span className="tabular-nums">{room.code}</span>
                  <span className="text-sm font-normal">
                    {room.claimedCount}/{room.playerCount} · {room.deckMode === 'physical_cards' ? (isVi ? 'bài thật' : 'real cards') : isVi ? 'bài trên máy' : 'phone cards'}
                  </span>
                </Button>
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <p data-testid="gm-player-seat-name" className="text-name font-title truncate">
                {mySeat ? `#${mySeat.seatNumber} ${mySeat.name}` : playerNameInput}
              </p>
              <p className="text-xs text-fg-muted">
                {playerView.code} ·{' '}
                {playerView.status === 'setup'
                  ? isVi ? 'chưa bắt đầu' : 'not started'
                  : playerView.result
                    ? isVi ? 'đã kết thúc' : 'finished'
                    : isVi ? `vòng ${playerView.round}` : `round ${playerView.round}`}
                {mySeat && !mySeat.isAlive && <strong className="text-danger whitespace-nowrap"> · {isVi ? 'Đã bị loại' : 'Eliminated'}</strong>}
              </p>
            </div>
            <IconButton label={isVi ? 'Đồng bộ lại thẻ bài' : 'Refresh my card'} onClick={handleRefreshMyCard}>
              <RefreshCw className="w-5 h-5" aria-hidden />
            </IconButton>
            {/* Seats stay locked while a match runs, so there is nothing to offer then. */}
            {!locked && (
              <Button onClick={handleLeaveRoom} className="shrink-0 !px-3 !text-sm">
                <LogOut className="w-4 h-4" aria-hidden />
                {isVi ? 'Rời phòng' : 'Leave'}
              </Button>
            )}
          </div>

          {playerView.result && (
            <p data-testid="gm-player-result-banner" role="status" className="ui-panel p-3 text-center font-title text-name text-accent">
              {
                {
                  villagers: isVi ? 'Dân Làng thắng' : 'Villagers win',
                  werewolves: isVi ? 'Ma Sói thắng' : 'Werewolves win',
                  lovers: isVi ? 'Tình Nhân thắng' : 'Lovers win',
                  tanner: isVi ? 'Chán Đời thắng' : 'Tanner wins',
                  draw: isVi ? 'Hòa' : 'Draw',
                }[playerView.result]
              }
            </p>
          )}
          {statusNotice && (
            <p role="status" className="ui-panel p-3 flex items-center gap-2 text-sm font-bold">
              <CheckCircle2 className="w-5 h-5 text-calm shrink-0" aria-hidden />
              <span>{statusNotice}</span>
            </p>
          )}
          {alert}

          {showRoleInputUI ? (
            <div data-testid="gm-self-role-input-panel" className="space-y-3">
              <h2 className="text-name">{isVi ? 'Bạn bốc được lá nào?' : 'Which card did you draw?'}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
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
              <button
                type="button"
                data-testid="gm-card-face"
                data-face={faceUp ? 'up' : 'down'}
                disabled={!myRoleDef}
                onClick={flip}
                aria-label={faceUp ? undefined : isVi ? 'Thẻ vai đang úp' : 'Face-down role card'}
                className={`${CARD_BOX} ${turning ? '[transform:rotateY(90deg)]' : ''} ${myRoleDef ? 'cursor-pointer' : ''}`}
              >
                {faceUp && myRoleDef ? (
                  <span data-phase="day" className="absolute inset-0 flex flex-col bg-surface text-fg">
                    <RoleArt role={myRoleDef.id} className="block w-full aspect-[300/380] shrink-0" />
                    <span className="flex-1 min-h-0 flex flex-col justify-center px-2.5 border-t-4 border-ink text-left">
                      <span className="flex items-baseline justify-between gap-1.5 flex-wrap">
                        <span data-testid="gm-revealed-role-name" className="font-title text-[1.375rem] leading-[1.15]">
                          {roleName(myRoleDef.id, lang)}
                        </span>
                        <span className={`text-xs font-bold whitespace-nowrap ${FACTION[myRoleDef.faction].tone}`}>{FACTION[myRoleDef.faction][lang]}</span>
                      </span>
                      <span className="block mt-0.5 text-[0.875rem] leading-[1.25] text-balance">{ROLE_JOB[myRoleDef.id][lang]}</span>
                    </span>
                  </span>
                ) : (
                  // Face down: the same markup for every role.
                  <CardBack className="absolute inset-0 w-full h-full" />
                )}
              </button>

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
                    <p className="text-center text-sm text-fg-muted">{isVi ? 'Che màn hình rồi hãy lật.' : 'Shield your screen, then flip.'}</p>
                    <Button variant="primary" data-testid="gm-reveal-my-card-btn" onClick={flip} className="w-full">
                      {isVi ? 'Xem vai của tôi' : 'Show my role'}
                    </Button>
                  </>
                ) : (
                  <>
                    <Button data-testid="gm-hide-my-card-btn" onClick={flip} className="w-full min-h-14">
                      {isVi ? 'Úp thẻ' : 'Hide card'}
                    </Button>
                    {/* Tips sit outside the card so the card never changes size. */}
                    <details className="w-full group">
                      <summary className="flex items-center justify-center gap-1.5 min-h-11 text-sm font-bold text-accent cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        {isVi ? 'Mẹo chơi' : 'Tips'}
                        <ChevronDown className="w-4 h-4 group-open:rotate-180" aria-hidden />
                      </summary>
                      <div className="space-y-2 text-sm leading-snug">
                        <p>{myRoleDef.description[lang] || myRoleDef.description.vi}</p>
                        <p className="text-fg-muted">{myRoleDef.guideForNewbie[lang] || myRoleDef.guideForNewbie.vi}</p>
                      </div>
                    </details>
                  </>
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
    </div>
  );
};
