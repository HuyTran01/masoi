import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  Check,
  LogIn,
  RefreshCw,
  Search,
  Send,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Language } from '../types/game';
import type {
  FriendRequestRecord,
  FriendWithPresence,
  SocialOverviewResponse,
  SocialSearchResult,
} from '../server/socialStore';
import { sound } from '../utils/sound';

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
  onRefreshOverview: () => Promise<void> | void;
  onJoinFriendRoom: (roomCode: string) => void;
  onInviteFriendToRoom: (friendUserId: string, roomCode: string) => void;
  onClose: () => void;
}

type FriendsTab = 'friends' | 'requests' | 'search';

function formatRelativeOffline(lastSeenAt: number, lang: Language): string {
  if (!lastSeenAt) return lang === 'vi' ? 'Ngoại tuyến' : 'Offline';
  const diffSec = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 1000));
  if (diffSec < 60) return lang === 'vi' ? 'Vừa ngoại tuyến' : 'Just went offline';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'vi' ? `Ngoại tuyến ${mins} phút trước` : `Offline ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return lang === 'vi' ? `Ngoại tuyến ${hrs} giờ trước` : `Offline ${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return lang === 'vi' ? `Ngoại tuyến ${days} ngày trước` : `Offline ${days}d ago`;
}

function renderStatusBadge(
  status: 'online' | 'in_lobby' | 'in_match' | 'offline',
  roomCode: string | undefined,
  lastSeenAt: number,
  lang: Language
) {
  if (status === 'in_match') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
        <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
        <span>
          {lang === 'vi' ? 'Đang trong ván' : 'In match'}
          {roomCode ? ` · ${roomCode}` : ''}
        </span>
      </span>
    );
  }
  if (status === 'in_lobby') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300">
        <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
        <span>
          {lang === 'vi' ? 'Đang chờ phòng' : 'In lobby'}
          {roomCode ? ` · ${roomCode}` : ''}
        </span>
      </span>
    );
  }
  if (status === 'online') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
        <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
        <span>{lang === 'vi' ? 'Đang online' : 'Online'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-parchment-200">
      <span className="w-2 h-2 rounded-full bg-parchment-muted shrink-0" />
      <span>{formatRelativeOffline(lastSeenAt, lang)}</span>
    </span>
  );
}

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
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [invitedIds, setInvitedIds] = useState<Record<string, boolean>>({});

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
        const res = await fetch(`/api/social/search?${qs.toString()}`, { headers: authHeaders });
        const data = await res.json();
        if (seq !== searchSeqRef.current) return; // a newer keyword is on its way
        if (data?.ok && Array.isArray(data.players)) {
          setSearchResults(data.players);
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

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(isOpen, dialogRef);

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
        headers: authHeaders,
        body: JSON.stringify({
          sender: {
            userId: currentUser.id,
            username: currentUser.handle,
            displayName: currentUser.name,
            avatar: currentUser.avatar,
            elo: currentUser.elo,
          },
          targetUserId,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setNotice({ tone: 'err', text: data?.error || 'Không thể gửi lời mời kết bạn.' });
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
        await onRefreshOverview();
        await runSearch(searchQuery);
      }
    } catch {
      setNotice({ tone: 'err', text: 'Lỗi kết nối máy chủ.' });
    } finally {
      setBusyKey(null);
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
        headers: authHeaders,
        body: JSON.stringify({
          userId: currentUser.id,
          requestId,
          decision,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        setNotice({ tone: 'err', text: data?.error || 'Không thể xử lý lời mời.' });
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
        await onRefreshOverview();
        if (activeTab === 'search') await runSearch(searchQuery);
      }
    } catch {
      setNotice({ tone: 'err', text: 'Lỗi kết nối máy chủ.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveFriend = async (friendUserId: string) => {
    setBusyKey(`rem:${friendUserId}`);
    setNotice(null);
    sound.playCardFlip();
    try {
      const res = await fetch('/api/social/friends/remove', {
        method: 'POST',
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
        await onRefreshOverview();
      }
    } catch {
      setNotice({ tone: 'err', text: 'Lỗi kết nối máy chủ.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleInviteFriend = (friendUserId: string) => {
    if (!activeOnlineRoomCode) return;
    sound.playCardFlip();
    onInviteFriendToRoom(friendUserId, activeOnlineRoomCode);
    setInvitedIds((prev) => ({ ...prev, [friendUserId]: true }));
    setNotice({
      tone: 'ok',
      text:
        lang === 'vi'
          ? `Đã gửi lời mời vào phòng ${activeOnlineRoomCode}!`
          : `Invited to room ${activeOnlineRoomCode}!`,
    });
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'vi' ? 'Bạn bè & Trạng thái Online' : 'Friends & Online Presence'}
      data-testid="friends-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 pointer-events-auto"
      style={{ backgroundColor: 'rgba(5, 8, 16, 0.88)' }}
    >
      <div className="w-full max-w-xl bg-[#100c09] border border-wood-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#18110d] border-b border-wood-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-parchment-100 truncate">
                {lang === 'vi' ? 'Bạn Bè & Trạng Thái Online' : 'Friends & Online Status'}
              </h3>
              <p className="text-xs text-parchment-200 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  {onlineCount}/{friends.length} {lang === 'vi' ? 'bạn đang online' : 'friends online'}
                </span>
                <span className="text-parchment-muted">·</span>
                <span>
                  {totalOnlineCount} {lang === 'vi' ? 'người trong server' : 'online on server'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                sound.playCardFlip();
                void onRefreshOverview();
                if (activeTab === 'search') void runSearch(searchQuery);
              }}
              aria-label={lang === 'vi' ? 'Làm mới' : 'Refresh'}
              className="p-2 rounded-xl bg-wood-800 hover:bg-wood-700 text-sky-300 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              data-testid="close-friends-modal-btn"
              onClick={onClose}
              aria-label={lang === 'vi' ? 'Đóng' : 'Close'}
              className="p-2 rounded-xl bg-wood-800 hover:bg-wood-700 text-parchment-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-4 pt-3 pb-2 bg-[#100c09] border-b border-wood-border/80 grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid="friends-tab-list"
            onClick={() => setActiveTab('friends')}
            className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
              activeTab === 'friends'
                ? 'bg-amber-500 text-wood-950'
                : 'bg-wood-900 text-parchment-200 hover:bg-wood-800'
            }`}
          >
            {lang === 'vi' ? `Bạn bè (${friends.length})` : `Friends (${friends.length})`}
          </button>
          <button
            type="button"
            data-testid="friends-tab-requests"
            onClick={() => setActiveTab('requests')}
            className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'requests'
                ? 'bg-amber-500 text-wood-950'
                : 'bg-wood-900 text-parchment-200 hover:bg-wood-800'
            }`}
          >
            <span>{lang === 'vi' ? 'Lời mời' : 'Requests'}</span>
            {incomingRequests.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-xs font-bold">
                {incomingRequests.length}
              </span>
            )}
          </button>
          <button
            type="button"
            data-testid="friends-tab-search"
            onClick={() => setActiveTab('search')}
            className={`py-2 px-2 rounded-xl text-xs font-extrabold cursor-pointer transition-colors flex items-center justify-center gap-1 ${
              activeTab === 'search'
                ? 'bg-amber-500 text-wood-950'
                : 'bg-wood-900 text-parchment-200 hover:bg-wood-800'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{lang === 'vi' ? 'Kết bạn' : 'Add Friend'}</span>
          </button>
        </div>

        {/* Notice */}
        {notice && (
          <div
            role="status"
            className={`mx-4 mt-2.5 px-3 py-2 rounded-xl text-xs font-bold border ${
              notice.tone === 'ok'
                ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {activeTab === 'friends' && (
            <>
              {friends.length === 0 ? (
                <div className="py-10 text-center space-y-2.5">
                  <div className="text-3xl">🐺</div>
                  <p className="text-xs font-bold text-parchment-200">
                    {lang === 'vi'
                      ? 'Bạn chưa có bạn bè nào trong danh sách.'
                      : 'You have no friends added yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('search')}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{lang === 'vi' ? 'Tìm người chơi ngay' : 'Find players now'}</span>
                  </button>
                </div>
              ) : (
                friends.map((f) => (
                  <div
                    key={f.userId}
                    data-testid={`friend-row-${f.userId}`}
                    className="flex items-center justify-between gap-2 bg-[#261b14] border border-wood-border rounded-2xl px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative text-xl shrink-0 w-9 h-9 rounded-xl bg-wood-900 border border-wood-border flex items-center justify-center">
                        <span>{f.avatar}</span>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#261b14] ${
                            f.status === 'online'
                              ? 'bg-emerald-400'
                              : f.status === 'in_lobby'
                              ? 'bg-sky-400'
                              : f.status === 'in_match'
                              ? 'bg-amber-400'
                              : 'bg-parchment-muted'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-parchment-100 truncate">
                            {f.displayName}
                          </span>
                          {f.username && (
                            <span className="text-xs font-mono text-parchment-200 truncate">
                              @{f.username}
                            </span>
                          )}
                          <span className="text-xs font-mono text-amber-300">
                            ELO {f.elo}
                          </span>
                        </div>
                        <div className="mt-0.5">
                          {renderStatusBadge(f.status, f.roomCode, f.lastSeenAt, lang)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {f.status === 'in_lobby' && f.roomCode && (
                        <button
                          type="button"
                          onClick={() => {
                            sound.playCardFlip();
                            onJoinFriendRoom(f.roomCode!);
                            onClose();
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                        >
                          <LogIn className="w-3 h-3" />
                          <span>{lang === 'vi' ? 'Vào phòng' : 'Join'}</span>
                        </button>
                      )}
                      {activeOnlineRoomCode && f.status !== 'offline' && f.roomCode !== activeOnlineRoomCode && (
                        <button
                          type="button"
                          disabled={Boolean(invitedIds[f.userId])}
                          onClick={() => handleInviteFriend(f.userId)}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {invitedIds[f.userId]
                              ? lang === 'vi'
                                ? 'Đã mời'
                                : 'Invited'
                              : lang === 'vi'
                              ? 'Mời'
                              : 'Invite'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyKey === `rem:${f.userId}`}
                        onClick={() => void handleRemoveFriend(f.userId)}
                        title={lang === 'vi' ? 'Hủy kết bạn' : 'Unfriend'}
                        aria-label={lang === 'vi' ? 'Hủy kết bạn' : 'Unfriend'}
                        className="p-1.5 rounded-xl bg-wood-800 hover:bg-rose-700 text-parchment-200 hover:text-white cursor-pointer"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          )}

          {activeTab === 'requests' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  {lang === 'vi'
                    ? `Lời mời đến (${incomingRequests.length})`
                    : `Incoming Requests (${incomingRequests.length})`}
                </div>
                {incomingRequests.length === 0 ? (
                  <p className="text-xs text-parchment-muted py-2">
                    {lang === 'vi' ? 'Không có lời mời kết bạn mới.' : 'No incoming friend requests.'}
                  </p>
                ) : (
                  incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      data-testid={`incoming-req-${req.id}`}
                      className="flex items-center justify-between gap-2 bg-[#261b14] border border-amber-500/35 rounded-2xl px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl">{req.senderAvatar}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-parchment-100 truncate">
                            {req.senderName}
                          </div>
                          <div className="text-xs text-parchment-200">
                            {lang === 'vi' ? 'Muốn kết bạn với bạn' : 'Wants to be your friend'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyKey === `resp:${req.id}`}
                          onClick={() => void handleRespondRequest(req.id, 'accept')}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{lang === 'vi' ? 'Chấp nhận' : 'Accept'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `resp:${req.id}`}
                          onClick={() => void handleRespondRequest(req.id, 'decline')}
                          className="px-2.5 py-1.5 rounded-xl bg-wood-800 hover:bg-rose-700 text-parchment-100 text-xs font-bold cursor-pointer"
                        >
                          {lang === 'vi' ? 'Từ chối' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2 pt-2 border-t border-wood-border">
                <div className="text-xs font-extrabold uppercase tracking-wider text-parchment-200">
                  {lang === 'vi'
                    ? `Đã gửi (${outgoingRequests.length})`
                    : `Sent Requests (${outgoingRequests.length})`}
                </div>
                {outgoingRequests.length === 0 ? (
                  <p className="text-xs text-parchment-muted py-1">
                    {lang === 'vi' ? 'Chưa có lời mời đang chờ.' : 'No pending sent requests.'}
                  </p>
                ) : (
                  outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 bg-[#261b14] border border-wood-border rounded-2xl px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-lg">{req.receiverAvatar}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-parchment-100 truncate">
                            {req.receiverName}
                          </div>
                          <div className="text-xs text-parchment-200">
                            {lang === 'vi' ? 'Đang chờ phản hồi...' : 'Pending response...'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === `resp:${req.id}`}
                        onClick={() => void handleRespondRequest(req.id, 'cancel')}
                        className="px-2.5 py-1 rounded-xl bg-wood-800 hover:bg-wood-700 text-parchment-200 text-xs font-bold cursor-pointer"
                      >
                        {lang === 'vi' ? 'Thu hồi' : 'Cancel'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'search' && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-parchment-200 absolute left-3 top-1/2 [transform:translateY(-50%)]" />
                <input
                  type="text"
                  data-testid="friends-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    lang === 'vi'
                      ? 'Tìm theo tên hiển thị...'
                      : 'Search by display name...'
                  }
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-wood-950 border border-wood-border focus:border-amber-400 text-xs font-semibold text-parchment-100 placeholder:text-parchment-muted focus:outline-none"
                />
              </div>

              {isSearching ? (
                <p className="text-xs text-parchment-200 text-center py-6">
                  {lang === 'vi' ? 'Đang tìm người chơi...' : 'Searching players...'}
                </p>
              ) : searchResults.length === 0 ? (
                <p className="text-xs text-parchment-muted text-center py-6">
                  {lang === 'vi'
                    ? 'Không tìm thấy người chơi phù hợp.'
                    : 'No matching players found.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {searchResults.map((p) => (
                    <div
                      key={p.userId}
                      data-testid={`social-search-row-${p.userId}`}
                      className="flex items-center justify-between gap-2 bg-[#261b14] border border-wood-border rounded-2xl px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xl w-9 h-9 rounded-xl bg-wood-900 border border-wood-border flex items-center justify-center shrink-0">
                          {p.avatar}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold text-parchment-100 truncate">
                              {p.displayName}
                            </span>
                            {p.username && (
                              <span className="text-xs font-mono text-parchment-200">
                                @{p.username}
                              </span>
                            )}
                            <span className="text-xs font-mono text-amber-300">
                              ELO {p.elo}
                            </span>
                          </div>
                          <div className="mt-0.5">
                            {renderStatusBadge(p.status, p.roomCode, p.lastSeenAt, lang)}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {p.relation === 'friend' ? (
                          <span className="px-2.5 py-1 rounded-xl bg-emerald-950 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                            ✓ {lang === 'vi' ? 'Bạn bè' : 'Friends'}
                          </span>
                        ) : p.relation === 'outgoing_pending' ? (
                          <span className="px-2.5 py-1 rounded-xl bg-wood-800 border border-wood-border text-parchment-200 text-xs font-bold">
                            {lang === 'vi' ? 'Đã gửi' : 'Pending'}
                          </span>
                        ) : p.relation === 'incoming_pending' ? (
                          <button
                            type="button"
                            disabled={busyKey === `req:${p.userId}`}
                            onClick={() => void handleSendRequest(p.userId)}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
                          >
                            {lang === 'vi' ? 'Chấp nhận' : 'Accept'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-testid={`add-friend-btn-${p.userId}`}
                            disabled={busyKey === `req:${p.userId}`}
                            onClick={() => void handleSendRequest(p.userId)}
                            className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-wood-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{lang === 'vi' ? 'Kết bạn' : 'Add'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
