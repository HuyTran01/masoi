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
 * Friend a real player met in an Online room. Tiny "+" on a seat (hidden once friends); `big` is the labelled
 * strip across a result card, which also says when the two already are friends.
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
  const short = {
    none: vi ? 'Kết bạn' : 'Add',
    incoming: vi ? 'Đồng ý' : 'Accept',
    sent: vi ? 'Đã mời' : 'Sent',
    friends: vi ? 'Bạn bè' : 'Friends',
  }[state];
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
      className={`relative flex items-center justify-center shrink-0 pointer-events-auto border-ink before:absolute before:content-[''] ${
        big
          ? // Something to press is a raised button (touch area 46px, reaching up into the picture); a state is a flat strip.
            `w-full h-7 gap-1 text-xs font-bold leading-none whitespace-nowrap ${
              done ? 'border-t-2' : 'mx-0.5 mb-0.5 border-2 rounded-cut before:-inset-x-0.5 before:-bottom-1 before:-top-[18px]'
            }`
          : 'w-5 h-5 aspect-square rounded-full border-2 before:inset-0'
      } ${
        state === 'friends'
          ? 'bg-calm text-bg cursor-default'
          : state === 'sent'
          ? 'bg-fg-muted text-surface cursor-default' // darker than the name box right under it
          : state === 'incoming'
          ? 'bg-celadon text-ink cursor-pointer motion-safe:animate-pulse'
          : big
          ? 'bg-hoe text-ink cursor-pointer'
          : 'bg-ink text-ivory cursor-pointer'
      }`}
    >
      {/* The narrowest cards (20 seats) keep the word and drop the icon. */}
      <Icon className={big ? 'w-3.5 h-3.5 shrink-0 @max-[4.25rem]:hidden' : 'w-3.5 h-3.5'} aria-hidden />
      {big && short}
    </span>
  );
}
