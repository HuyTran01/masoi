import { useState } from 'react';
import { UserPlus, Clock, UserCheck } from 'lucide-react';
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

/** Tiny "+" to friend a real player met in an Online room. Hidden for self, bots and existing friends. */
export default function QuickFriendButton({ ctx, targetId, big }: { ctx: QuickFriendCtx; targetId: string; big?: boolean }) {
  const { overview, currentUser, authToken, lang, onChanged, onNotice } = ctx;
  const [busy, setBusy] = useState(false);
  if (!targetId || targetId === currentUser.id) return null;
  const vi = lang === 'vi';
  if (overview?.friends.some((f) => f.userId === targetId)) return null;
  const incoming = overview?.incomingRequests.find((r) => r.senderId === targetId);
  const outgoing = overview?.outgoingRequests.some((r) => r.receiverId === targetId);

  const label = incoming
    ? vi ? 'Chấp nhận lời mời kết bạn' : 'Accept friend request'
    : outgoing
    ? vi ? 'Đã gửi lời mời kết bạn' : 'Friend request sent'
    : vi ? 'Kết bạn' : 'Add friend';
  const Icon = incoming ? UserCheck : outgoing ? Clock : UserPlus;

  const act = async (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (busy || outgoing) return;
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
      data-state={incoming ? 'incoming' : outgoing ? 'sent' : 'none'}
      aria-label={label}
      aria-disabled={busy || outgoing}
      title={label}
      onClick={act}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') void act(e);
        else e.stopPropagation();
      }}
      className={`relative ${big ? 'w-8 h-8 before:-inset-2' : 'w-5 h-5 before:inset-0'} aspect-square rounded-full border-2 border-ink flex items-center justify-center shrink-0 pointer-events-auto before:absolute before:content-[''] ${
        outgoing
          ? 'bg-surface-2 text-fg-muted cursor-default'
          : incoming
          ? 'bg-celadon text-ink cursor-pointer motion-safe:animate-pulse'
          : 'bg-ink text-ivory cursor-pointer'
      }`}
    >
      <Icon className={big ? 'w-5 h-5' : 'w-3.5 h-3.5'} />
    </span>
  );
}
