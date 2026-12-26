import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogIn, Send, UserMinus, UserPlus } from 'lucide-react';
import type { Language } from '../types/game';
import type {
  FriendRequestRecord,
  FriendWithPresence,
  SocialOverviewResponse,
  SocialSearchResult,
} from '../server/socialStore';
import { sound } from '../utils/sound';
import { MENU_TEXT } from '../utils/i18nMenu';
import { PlayerPortrait } from './PlayerPortrait';
import { Tabs } from './menu/Tabs';
import { Button, IconButton } from './ui/Button';
import { RoleEmblem } from './icons/RoleEmblems';
import { RoleArt } from './art/RoleArt';
import { Sheet } from './ui/Sheet';

interface FriendsModalProps {
  isOpen: boolean;
  lang: Language;
  currentUser: {
    id: string;
    name: string;
    avatar: string;
    handle?: string;
    elo: number;
  };
  authToken?: string | null;
  activeOnlineRoomCode?: string | null;
  overview: SocialOverviewResponse | null;
  /** Resolves false when the server could not be reached. */
  onRefreshOverview: () => Promise<boolean | void> | void;
  onJoinFriendRoom: (roomCode: string) => void;
  onInviteFriendToRoom: (friendUserId: string, roomCode: string) => void | Promise<boolean>;
  onClose: () => void;
}

/** A request the network swallows must not keep the rows locked. */
const FRIEND_TIMEOUT_MS = 8000;

/** Resolves when `work` does, or after `ms`, and never rejects: the action it follows has already gone through. */
export const settleWithin = (ms: number, work: () => unknown) =>
  Promise.race([Promise.resolve().then(work).catch(() => undefined), new Promise<void>((resolve) => window.setTimeout(resolve, ms))]);

type FriendsTab = 'friends' | 'requests' | 'search';

type Text = (typeof MENU_TEXT)['vi'];

/** Stable portrait seat for someone who is not at a table. */
const seatOf = (id: string) => Array.from(id).reduce((n, c) => (n + c.charCodeAt(0)) % 20, 0);

function statusText(status: FriendWithPresence['status'], roomCode: string | undefined, lastSeenAt: number | undefined, m: Text) {
  const room = roomCode ? ` · ${roomCode}` : '';
  if (status === 'in_match') return m.inMatch + room;
  if (status === 'in_lobby') return m.inLobby + room;
  if (status === 'online') return m.onlineNow;
  if (!lastSeenAt) return m.offline;
  const mins = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 60_000));
  return m.offlineFor(mins);
}

function PersonRow({ id, name, detail, live, testId, children }: { id: string; name: string; detail: string; live?: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <li data-testid={testId} className="flex flex-wrap items-center justify-end gap-2 min-h-[56px] py-1.5">
      <PlayerPortrait seat={seatOf(id)} size={40} className="shrink-0" />
      <div className="flex-1 min-w-[120px]">
        <div className="text-body font-bold truncate" title={name}>{name}</div>
        <div className={`text-caption truncate ${live ? 'text-calm' : 'text-fg-muted'}`}>{detail}</div>
      </div>
      {children}
    </li>
  );
}

/** A framed print from the card art fills an empty tab. */
const EMPTY_PRINT = 'block w-40 mx-auto rounded-cut border-4 border-double border-ink [@media(max-height:500px)]:hidden';

export const FriendsModal: React.FC<FriendsModalProps> = ({
  isOpen,
  lang,
  currentUser,
  authToken,
  activeOnlineRoomCode,
  overview,
  onRefreshOverview,
  onJoinFriendRoom,
  onInviteFriendToRoom,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<FriendsTab>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SocialSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  /** `quiet`: said to a screen reader only, the button already shows it. */
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string; quiet?: boolean } | null>(null);
  useEffect(() => {
    // a failure stays until it is tapped or something else is pressed
    if (!notice || notice.tone === 'err') return;
    const id = window.setTimeout(() => setNotice(null), 5000); // it lies over the last row: not for long
    return () => window.clearTimeout(id);
  }, [notice]);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});
  const roomRef = React.useRef(activeOnlineRoomCode);
  roomRef.current = activeOnlineRoomCode;
  const [removingId, setRemovingId] = useState<string | null>(null);
  const m = MENU_TEXT[lang];
  // One action at a time, and the rows stay locked a moment after the list has changed: a row that goes brings the next
  // one up under the finger, and the second tap of a double tap would act on that person.
  const release = () => window.setTimeout(() => setBusyKey(null), 400);
  // The list after an action. A failed or slow refresh says nothing: the action's own line stays, and the list is
  // asked for again every 10 s.
  const reload = (then?: () => unknown) => settleWithin(FRIEND_TIMEOUT_MS, async () => {
    await onRefreshOverview();
    await then?.();
  });
  // Server error strings are Vietnamese only, so English shows its own message.
  const serverError = (error: unknown, fallback: string) => (lang === 'vi' && typeof error === 'string' && error) || fallback;

  const authHeaders = useMemo(() => {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    if (authToken) h.authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const searchSeqRef = useRef(0);
  const runSearch = useCallback(
    async (q: string) => {
      if (!currentUser.id) return;
      const seq = ++searchSeqRef.current;
      setIsSearching(true);
      try {
        const qs = new URLSearchParams({
          userId: currentUser.id,
          q: q.trim(),
          limit: '30',
        });
        const res = await fetch(`/api/social/search?${qs.toString()}`, { headers: authHeaders, signal: AbortSignal.timeout(FRIEND_TIMEOUT_MS) });
        const data = await res.json();
        if (seq !== searchSeqRef.current) return; // a newer keyword is on its way
        if (data?.ok && Array.isArray(data.players)) {
          setSearchResults(data.players);
          setNotice((n) => (n?.text === m.serverDown ? null : n)); // reached the server again
        }
      } catch {
        // ignore transient errors
      } finally {
        setIsSearching(false);
      }
    },
    [currentUser.id, authHeaders]
  );

  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    void onRefreshOverview();
    void runSearch(searchQuery);
    const id = window.setInterval(() => void onRefreshOverview(), 10_000);
    return () => window.clearInterval(id);
  }, [isOpen, onRefreshOverview]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'search') return;
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [isOpen, activeTab, searchQuery, runSearch]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const friends: FriendWithPresence[] = overview?.friends ?? [];
  const incomingRequests: FriendRequestRecord[] = overview?.incomingRequests ?? [];
  const outgoingRequests: FriendRequestRecord[] = overview?.outgoingRequests ?? [];
  const onlineCount = overview?.onlineFriendCount ?? 0;
  const totalOnlineCount = overview?.totalOnlineCount ?? 0;

  const handleSendRequest = async (targetUserId: string) => {
    setBusyKey(`req:${targetUserId}`);
    setNotice(null);
    sound.playCardFlip();
    try {
      const res = await fetch('/api/social/friends/request', {
        method: 'POST',
        signal: AbortSignal.timeout(FRIEND_TIMEOUT_MS),
        headers: authHeaders,
        body: JSON.stringify({
          sender: {
            userId: currentUser.id,
            displayName: currentUser.name,
            avatar: currentUser.avatar,
            elo: currentUser.elo,
          },
          targetUserId,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setNotice({ tone: 'err', text: serverError(data?.error, m.requestFailed) });
      } else {
        setNotice({
          tone: 'ok',
          text:
            data.status === 'accepted'
              ? lang === 'vi'
                ? 'Đã trở thành bạn bè!'
                : 'You are now friends!'
              : lang === 'vi'
              ? 'Đã gửi lời mời kết bạn!'
              : 'Friend request sent!',
        });
        await reload(() => runSearch(searchQuery));
      }
    } catch {
      setNotice({ tone: 'err', text: m.serverDown });
    } finally {
      release();
    }
  };

  const handleRespondRequest = async (
    requestId: string,
    decision: 'accept' | 'decline' | 'cancel'
  ) => {
    setBusyKey(`resp:${requestId}`);
    setNotice(null);
    sound.playCardFlip();
    try {
      const res = await fetch('/api/social/friends/respond', {
        method: 'POST',
        signal: AbortSignal.timeout(FRIEND_TIMEOUT_MS),
        headers: authHeaders,
        body: JSON.stringify({
          userId: currentUser.id,
          requestId,
          decision,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setNotice({ tone: 'err', text: serverError(data?.error, m.respondFailed) });
      } else {
        setNotice({
          tone: 'ok',
          text:
            decision === 'accept'
              ? lang === 'vi'
                ? 'Đã chấp nhận kết bạn!'
                : 'Friend request accepted!'
              : decision === 'decline'
              ? lang === 'vi'
                ? 'Đã từ chối lời mời.'
                : 'Friend request declined.'
              : lang === 'vi'
              ? 'Đã thu hồi lời mời.'
              : 'Friend request cancelled.',
        });
        await reload(() => (activeTab === 'search' ? runSearch(searchQuery) : undefined));
      }
    } catch {
      setNotice({ tone: 'err', text: m.serverDown });
    } finally {
      release();
    }
  };

  const handleRemoveFriend = async (friendUserId: string) => {
    setBusyKey(`rem:${friendUserId}`);
    setNotice(null);
    sound.playCardFlip();
    try {
      const res = await fetch('/api/social/friends/remove', {
        method: 'POST',
        signal: AbortSignal.timeout(FRIEND_TIMEOUT_MS),
        headers: authHeaders,
        body: JSON.stringify({
          userId: currentUser.id,
          friendUserId,
        }),
      });
      const data = await res.json();
      if (data?.ok) {
        setNotice({
          tone: 'ok',
          text: lang === 'vi' ? 'Đã xóa khỏi danh sách bạn bè.' : 'Removed from friends.',
        });
        await reload();
      } else {
        setNotice({ tone: 'err', text: serverError(data?.error, m.removeFailed) });
      }
    } catch {
      setNotice({ tone: 'err', text: m.serverDown });
    } finally {
      release();
    }
  };

  const handleInviteFriend = async (friendUserId: string) => {
    if (!activeOnlineRoomCode) return;
    sound.playCardFlip();
    setNotice(null);
    const key = `${activeOnlineRoomCode} ${friendUserId}`;
    setInvitedIds((prev) => ({ ...prev, [key]: true })); // locked while the answer is on its way
    const sent = (await onInviteFriendToRoom(friendUserId, activeOnlineRoomCode)) !== false;
    if (!sent) setInvitedIds((prev) => ({ ...prev, [key]: false }));
    if (roomRef.current !== activeOnlineRoomCode) return; // another room by now: not its news
    if (!sent) {
      setNotice({ tone: 'err', text: lang === 'vi' ? 'Chưa gửi được lời mời. Thử lại sau giây lát.' : 'The invite was not sent. Try again in a moment.' });
      return;
    }
    setNotice({
      tone: 'ok',
      quiet: true,
      text:
        lang === 'vi'
          ? `Đã gửi lời mời vào phòng ${activeOnlineRoomCode}!`
          : `Invited to room ${activeOnlineRoomCode}!`,
    });
  };

  const acceptBtn = (onClick: () => void) => (
    <Button disabled={Boolean(busyKey)} onClick={onClick} className="!px-3">
      {m.accept}
    </Button>
  );

  return (
    <Sheet title={m.friends} motif={<RoleEmblem roleId="cupid" />} closeLabel={m.close} onClose={onClose} data-testid="friends-modal">
      <div className="space-y-2 max-sm:min-h-[55dvh]">
        {/* Keyboard up on a sideways phone: the search box needs the room under the title */}
        <div className={`sticky -top-2 z-10 bg-surface ${activeTab === 'search' ? '[@media(max-height:260px)]:hidden' : ''}`}>
          <Tabs
            label={m.friends}
            tabs={[
              ['friends', m.friends, 'friends-tab-list'],
              ['requests', incomingRequests.length > 0 ? `${m.requests} ${incomingRequests.length}` : m.requests, 'friends-tab-requests'],
              ['search', m.find, 'friends-tab-search'],
            ]}
            active={activeTab}
            onSelect={(tab) => {
              setNotice(null);
              setActiveTab(tab);
            }}
          />
          {/* The viewer is online too, so 0 only means "not counted yet": say nothing rather than a false zero */}
          {totalOnlineCount > 0 && (
            <p data-testid="friends-presence" className="py-2 text-caption text-fg-muted">
              {m.presence(onlineCount, friends.length, totalOnlineCount)}
            </p>
          )}
        </div>

        {activeTab === 'friends' &&
          (friends.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <RoleArt role="cupid" className={EMPTY_PRINT} />
              <p className="text-body text-fg-muted">{m.noFriends}</p>
              <Button onClick={() => setActiveTab('search')}>
                <UserPlus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                {m.findPlayers}
              </Button>
            </div>
          ) : (
            <ul className="divide-y-2 divide-edge">
              {friends.map((f) => (
                <PersonRow
                  key={f.userId}
                  testId={`friend-row-${f.userId}`}
                  id={f.userId}
                  name={f.displayName}
                  detail={`${statusText(f.status, f.roomCode, f.lastSeenAt, m)} · ELO ${f.elo}`}
                  live={f.status !== 'offline'}
                >
                  {removingId === f.userId ? (
                    <div className="basis-full flex items-center justify-end gap-2" role="alert">
                      <span className="flex-1 text-caption font-bold">{m.unfriendAsk(f.displayName)}</span>
                      <Button
                        variant="danger"
                        disabled={Boolean(busyKey)}
                        onClick={() => {
                          setRemovingId(null);
                          void handleRemoveFriend(f.userId);
                        }}
                      >
                        {m.unfriend}
                      </Button>
                      <Button autoFocus onClick={() => setRemovingId(null)}>
                        {m.keep}
                      </Button>
                    </div>
                  ) : (
                    <>
                      {f.status === 'in_lobby' && f.roomCode && (
                        <Button
                          disabled={Boolean(busyKey)}
                          onClick={() => {
                            sound.playCardFlip();
                            onJoinFriendRoom(f.roomCode!);
                            onClose();
                          }}
                          className="!px-3"
                        >
                          <LogIn className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                          {m.join}
                        </Button>
                      )}
                      {activeOnlineRoomCode && f.status !== 'offline' && f.roomCode !== activeOnlineRoomCode && (
                        <Button disabled={Boolean(busyKey) || Boolean(invitedIds[`${activeOnlineRoomCode} ${f.userId}`])} onClick={() => handleInviteFriend(f.userId)} className="!px-3">
                          <Send className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                          {invitedIds[`${activeOnlineRoomCode} ${f.userId}`] ? m.invited : m.invite}
                        </Button>
                      )}
                      <IconButton label={`${m.unfriend}: ${f.displayName}`} disabled={Boolean(busyKey)} onClick={() => setRemovingId(f.userId)}>
                        <UserMinus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                      </IconButton>
                    </>
                  )}
                </PersonRow>
              ))}
            </ul>
          ))}

        {activeTab === 'requests' && (
          <div className="space-y-3">
            <div>
              <h3 className="text-body font-bold">{m.incoming(incomingRequests.length)}</h3>
              {incomingRequests.length === 0 ? (
                <p className="text-caption text-fg-muted">{m.noIncoming}</p>
              ) : (
                <ul className="divide-y-2 divide-edge">
                  {incomingRequests.map((req) => (
                    <PersonRow key={req.id} testId={`incoming-req-${req.id}`} id={req.senderId} name={req.senderName} detail={m.wantsFriend}>
                      {acceptBtn(() => void handleRespondRequest(req.id, 'accept'))}
                      <Button variant="ghost" disabled={Boolean(busyKey)} onClick={() => void handleRespondRequest(req.id, 'decline')}>
                        {m.decline}
                      </Button>
                    </PersonRow>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-body font-bold">{m.sent(outgoingRequests.length)}</h3>
              {outgoingRequests.length === 0 ? (
                <p className="text-caption text-fg-muted">{m.noSent}</p>
              ) : (
                <ul className="divide-y-2 divide-edge">
                  {outgoingRequests.map((req) => (
                    <PersonRow key={req.id} id={req.receiverId} name={req.receiverName} detail={m.pending}>
                      <Button variant="ghost" disabled={Boolean(busyKey)} onClick={() => void handleRespondRequest(req.id, 'cancel')}>
                        {m.cancel}
                      </Button>
                    </PersonRow>
                  ))}
                </ul>
              )}
            </div>
            {incomingRequests.length + outgoingRequests.length === 0 && <RoleArt role="villager" className={EMPTY_PRINT} />}
          </div>
        )}

        {activeTab === 'search' && (
          <div className="space-y-2">
            <input
              type="text"
              data-testid="friends-search-input"
              aria-label={m.searchByName}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={m.searchByName}
              className="w-full h-12 px-3 bg-bg border-2 border-fg-muted rounded-cut text-base text-fg placeholder:text-fg-muted"
            />
            {isSearching ? (
              <p className="text-caption text-fg-muted text-center py-4">{m.searching}</p>
            ) : searchResults.length === 0 ? (
              <p className="text-caption text-fg-muted text-center py-4">{searchQuery.trim() ? m.noResults : m.nobodyElse}</p>
            ) : (
              <ul className="divide-y-2 divide-edge">
                {searchResults.map((p) => (
                  <PersonRow
                    key={p.userId}
                    testId={`social-search-row-${p.userId}`}
                    id={p.userId}
                    name={p.displayName}
                    detail={`${statusText(p.status, p.roomCode, p.lastSeenAt, m)} · ELO ${p.elo}`}
                    live={p.status !== 'offline'}
                  >
                    {p.relation === 'friend' ? (
                      <span className="text-caption font-bold text-calm">{m.alreadyFriend}</span>
                    ) : p.relation === 'outgoing_pending' ? (
                      <span className="text-caption text-fg-muted">{m.pending}</span>
                    ) : p.relation === 'incoming_pending' ? (
                      acceptBtn(() => void handleSendRequest(p.userId))
                    ) : (
                      <Button data-testid={`add-friend-btn-${p.userId}`} disabled={Boolean(busyKey)} onClick={() => void handleSendRequest(p.userId)} className="!px-3">
                        <UserPlus className="w-5 h-5" strokeWidth={2.5} aria-hidden />
                        {m.addFriend}
                      </Button>
                    )}
                  </PersonRow>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Takes no room, so no row moves under a second tap. The line takes its own taps: nobody may press the button it hides. */}
        <div className="sticky bottom-0 z-10 h-0 !mt-0 pointer-events-none">
          {notice && (
            <p role={notice.tone === 'err' ? 'alert' : 'status'} onClick={() => setNotice(null)} className={notice.quiet ? 'sr-only' : `pointer-events-auto absolute inset-x-0 bottom-0 bg-surface border-2 rounded-cut px-3 py-2 text-body font-bold ${notice.tone === 'ok' ? 'border-calm' : 'border-danger text-danger'}`}>
              {notice.text}
            </p>
          )}
        </div>
      </div>
    </Sheet>
  );
};
