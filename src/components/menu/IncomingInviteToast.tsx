import { X } from 'lucide-react';
import type { Language } from '../../types/game';

interface IncomingInviteToastProps {
  lang: Language;
  incomingRoomInvite: { fromName: string; fromAvatar: string; roomCode: string };
  setIncomingRoomInvite: (value: null) => void;
  setLobbyJoinCode: (code: string) => void;
  setLobbyModalState: (state: { isOpen: boolean; mode: 'online' }) => void;
}

export function IncomingInviteToast({
  lang,
  incomingRoomInvite,
  setIncomingRoomInvite,
  setLobbyJoinCode,
  setLobbyModalState,
}: IncomingInviteToastProps) {
  return (
    <div
      data-testid="incoming-room-invite-toast"
      role="dialog"
      aria-label={lang === 'vi' ? 'Lời mời vào phòng' : 'Room invitation'}
      className="fixed bottom-4 right-4 z-[65] pointer-events-auto w-[min(340px,92vw)] rounded-2xl bg-[#11192b]/98 border-2 border-emerald-400/70 p-3.5 shadow-2xl space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-slate-800 border border-emerald-400/40 flex items-center justify-center text-lg shrink-0">
            {incomingRoomInvite.fromAvatar}
          </span>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-emerald-300 truncate">
              {incomingRoomInvite.fromName}
            </div>
            <div className="text-[11px] text-slate-200">
              {lang === 'vi'
                ? `Mời bạn vào phòng ${incomingRoomInvite.roomCode}`
                : `Invited you to room ${incomingRoomInvite.roomCode}`}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIncomingRoomInvite(null)}
          aria-label={lang === 'vi' ? 'Bỏ qua lời mời' : 'Dismiss invite'}
          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="accept-room-invite-btn"
          onClick={() => {
            const code = incomingRoomInvite.roomCode;
            setIncomingRoomInvite(null);
            setLobbyJoinCode(code);
            setLobbyModalState({ isOpen: true, mode: 'online' });
          }}
          className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
        >
          {lang === 'vi' ? `Vào phòng ${incomingRoomInvite.roomCode}` : `Join ${incomingRoomInvite.roomCode}`}
        </button>
        <button
          type="button"
          onClick={() => setIncomingRoomInvite(null)}
          className="py-1.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
        >
          {lang === 'vi' ? 'Để sau' : 'Later'}
        </button>
      </div>
    </div>
  );
}
