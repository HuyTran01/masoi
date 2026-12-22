import { X } from 'lucide-react';
import type { Language } from '../../types/game';
import { MENU_TEXT } from '../../utils/i18nMenu';
import { Button, IconButton } from '../ui/Button';

interface IncomingInviteToastProps {
  lang: Language;
  incomingRoomInvite: { fromName: string; fromAvatar: string; roomCode: string };
  setIncomingRoomInvite: (value: null) => void;
  setLobbyJoinCode: (code: string) => void;
  setLobbyModalState: (state: { isOpen: boolean; mode: 'online' }) => void;
  setIsMicOn: (on: boolean) => void;
}

export function IncomingInviteToast({
  lang,
  incomingRoomInvite,
  setIncomingRoomInvite,
  setLobbyJoinCode,
  setLobbyModalState,
  setIsMicOn,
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
      className="ui-panel fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-[65] pointer-events-auto w-[min(360px,calc(100vw-2rem))] p-3 space-y-2"
    >
      <p className="text-body">
        <b>{incomingRoomInvite.fromName}</b> {m.invitesYou(code)}
      </p>
      <div className="flex items-center gap-2">
        <Button
          data-testid="accept-room-invite-btn"
          onClick={() => {
            setIncomingRoomInvite(null);
            setIsMicOn(false); // joining that room leaves this one before roomId changes
            setLobbyJoinCode(code);
            setLobbyModalState({ isOpen: true, mode: 'online' });
          }}
          className="flex-1"
        >
          {m.enterRoom}
        </Button>
        <IconButton label={m.dismissInvite} onClick={() => setIncomingRoomInvite(null)}>
          <X className="w-6 h-6" strokeWidth={2.5} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
