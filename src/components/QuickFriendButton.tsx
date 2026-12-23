import { useState } from 'react';
import { UserPlus, Send, UserCheck, Users } from 'lucide-react';
import type { Language } from '../types/game';
import type { SocialOverviewResponse } from '../server/socialStore';

export interface QuickFriendCtx {
  overview: SocialOverviewResponse | null;
  currentUser: { id: string; handle?: string; name: string; avatar: string; elo: number };
  authToken?: string | null;
  lang: Language;
  onChanged: () => void | Promise<unknown>;
  onNotice: (text: string) => void;
}

/**
 * Friend a real player met in an Online room. Tiny "+" on a seat (hidden once friends); `big` sits in a corner of a
 * result card, and also shows when the two already are friends.
 */
export default function QuickFriendButton({ ctx, targetId, big }: { ctx: QuickFriendCtx; targetId: string; big?: boolean }) {
  const { overview, currentUser, authToken, lang, onChanged, onNotice } = ctx;
  const [busy, setBusy] = useState(false);
  if (!targetId || targetId === currentUser.id) return null;
  const vi = lang === 'vi';
  const isFriend = Boolean(overview?.friends.some((f) => f.userId === targetId));
  if (isFriend && !big) return null;
  const incoming = overview?.incomingRequests.find((r) => r.senderId === targetId);
  const outgoing = overview?.outgoingRequests.some((r) => r.receiverId === targetId);

  const state = isFriend ? 'friends' : incoming ? 'incoming' : outgoing ? 'sent' : 'none';
  const label = isFriend
    ? vi ? 'Đã là bạn bè' : 'Already friends'
    : incoming
    ? vi ? 'Chấp nhận lời mời kết bạn' : 'Accept friend request'
    : outgoing
    ? vi ? 'Đã gửi lời mời kết bạn' : 'Friend request sent'
    : vi ? 'Kết bạn' : 'Add friend';
  const Icon = isFriend ? Users : incoming ? UserCheck : outgoing ? Send : UserPlus;
  const done = state === 'sent' || state === 'friends';

  const act = async (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (busy || done) return;
    setBusy(true);
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (authToken) headers.authorization = `Bearer ${authToken}`;
      const res = incoming
        ? await fetch('/api/social/friends/respond', {
            method: 'POST',
            headers,
            body: JSON.stringify({ userId: currentUser.id, requestId: incoming.id, decision: 'accept' }),
          })
        : await fetch('/api/social/friends/request', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              sender: {
                userId: currentUser.id,
                username: currentUser.handle,
                displayName: currentUser.name,
                avatar: currentUser.avatar,
                elo: currentUser.elo,
              },
              targetUserId: targetId,
            }),
          });
      const data = await res.json().catch(() => null);
      if (!data?.ok) onNotice((vi && data?.error) || (vi ? 'Không thể gửi lời mời kết bạn.' : 'Could not send friend request.'));
      else if (incoming || data.status === 'accepted') onNotice(vi ? 'Đã trở thành bạn bè!' : 'You are now friends!');
      else onNotice(vi ? 'Đã gửi lời mời kết bạn!' : 'Friend request sent!');
      await onChanged();
    } catch {
      onNotice(vi ? 'Lỗi kết nối máy chủ.' : 'Server connection error.');
    } finally {
      setBusy(false);
    }
  };

  const tone = 
    state === 'friends'
      ? 'bg-calm text-bg'
      : state === 'sent'
      ? 'bg-fg-muted text-surface' // darker than the name box right under it
      : state === 'incoming'
      ? 'bg-celadon text-ink motion-safe:animate-pulse'
      : big
      ? 'bg-hoe text-ink'
      : 'bg-ink text-ivory';

  // span[role=button]: may sit inside a seat <button>, where a nested <button> is invalid HTML.
  return (
    <span
      role="button"
      data-compact-touch
      tabIndex={0}
      data-testid={`quick-friend-${targetId}`}
      data-state={state}
      aria-label={label}
      aria-disabled={busy || done}
      title={label}
      onClick={act}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') void act(e);
        else e.stopPropagation();
      }}
      className={`relative flex shrink-0 pointer-events-auto ${done ? 'cursor-default' : 'cursor-pointer'} ${
        // result card: a 44px touch square in the bottom-left corner, only the small disc drawn in it
        big ? 'w-11 h-11 items-end justify-start p-0.5' : `items-center justify-center w-5 h-5 aspect-square rounded-full border-2 border-ink before:absolute before:content-[''] before:inset-0 ${tone}`
      }`}
    >
      {big ? (
        <span className={`grid w-[22px] h-[22px] place-items-center rounded-full border-2 border-ink ${tone}`}>
          <Icon className="w-3.5 h-3.5" strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <Icon className="w-3.5 h-3.5" aria-hidden />
      )}
    </span>
  );
}
