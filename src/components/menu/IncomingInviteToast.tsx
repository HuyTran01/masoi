import { X } from 'lucide-react';
import type { Language } from '../../types/game';
import { MENU_TEXT } from '../../utils/i18nMenu';
import { Button, IconButton } from '../ui/Button';

/**
 * An invite shows a name its sender picks. From somebody dealt into this match (a ghost who left and opened a room,
 * say) it waits until the living player reading it is dead or the match is over; friends from outside come through.
 */
export const holdInvite = (s: { online: boolean; shell: string; phase: string; alive: boolean; fromTable: boolean }): boolean =>
  s.fromTable && s.online && s.alive && (s.shell === 'playing' || s.shell === 'paused') && s.phase !== 'game_over';

interface IncomingInviteToastProps {
  lang: Language;
  incomingRoomInvite: { fromName: string; fromAvatar: string; roomCode: string };
  setIncomingRoomInvite: (value: null) => void;
  /** A match is on screen: joining gives it up, and the button says so. */
  inMatch: boolean;
  /** Listed with the room notices (result screen) instead of pinned over the bottom corner. */
  stacked?: boolean;
  onJoin: (code: string) => void;
}

export function IncomingInviteToast({
  lang,
  incomingRoomInvite,
  setIncomingRoomInvite,
  inMatch,
  stacked,
  onJoin,
}: IncomingInviteToastProps) {
  const m = MENU_TEXT[lang];
  const code = incomingRoomInvite.roomCode;
  return (
    <div
      data-testid="incoming-room-invite-toast"
      role="dialog"
      aria-label={m.inviteTitle}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        setIncomingRoomInvite(null);
      }}
      className={`ui-panel pointer-events-auto w-[min(360px,calc(100vw-2rem))] p-3 space-y-2 ${
        stacked ? '' : 'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-[65]'
      }`}
    >
      <p className="text-body">
        <b>{incomingRoomInvite.fromName}</b> {m.invitesYou(code)}
      </p>
      <div className="flex items-center gap-2">
        <Button
          data-testid="accept-room-invite-btn"
          onClick={() => {
            setIncomingRoomInvite(null);
            onJoin(code);
          }}
          className="flex-1"
        >
          {inMatch ? m.leaveAndJoin : m.enterRoom}
        </Button>
        <IconButton label={m.dismissInvite} onClick={() => setIncomingRoomInvite(null)}>
          <X className="w-6 h-6" strokeWidth={2.5} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
