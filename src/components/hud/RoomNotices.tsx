import type { Dispatch, SetStateAction } from 'react';
import { AppWindow, X } from 'lucide-react';
import type { Language } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { realtimeClient } from '../../utils/realtimeClient';

interface RoomNoticesProps {
  lang: Language;
  t: UITranslationSchema;
  roomSuperseded: boolean;
  setRoomSuperseded: Dispatch<SetStateAction<boolean>>;
  roomStatusNotice: { text: string; tone: 'host' | 'closed' | string } | null;
  setRoomStatusNotice: (value: null) => void;
}

export function RoomNotices({
  lang,
  t,
  roomSuperseded,
  setRoomSuperseded,
  roomStatusNotice,
  setRoomStatusNotice,
}: RoomNoticesProps) {
  return (
    <>
      {roomSuperseded && (
        <div
          data-testid="room-superseded-notice"
          role="alert"
          className="fixed top-1 inset-x-0 mx-auto w-fit z-[66] pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 shadow-2xl max-w-[96vw] bg-[#2a0f12]/95 border-rose-400 text-rose-100"
        >
          <AppWindow className="w-4 h-4 shrink-0" aria-hidden />
          <span className="text-xs sm:text-sm font-extrabold leading-snug">{t.roomOtherTab}</span>
          <button
            type="button"
            data-testid="room-superseded-takeover-btn"
            onClick={() => {
              setRoomSuperseded(false);
              realtimeClient.takeOverRoom();
            }}
            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold cursor-pointer shrink-0"
          >
            {t.roomUseThisTab}
          </button>
        </div>
      )}

      {/* 14. LIVE ROOM STATUS TOAST (HOST MIGRATION / ROOM CANCELLED) */}
      {roomStatusNotice && (
        <div
          data-testid="room-status-notice"
          role="status"
          aria-live="assertive"
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-[65] pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border-2 shadow-2xl max-w-[92vw] ${
            roomStatusNotice.tone === 'host'
              ? 'bg-[#2a1b08]/95 border-amber-400 text-amber-100'
              : 'bg-[#2a0f12]/95 border-rose-400 text-rose-100'
          }`}
        >
          <span className="text-xs sm:text-sm font-extrabold leading-snug">
            {roomStatusNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setRoomStatusNotice(null)}
            aria-label={lang === 'vi' ? 'Đóng thông báo' : 'Dismiss notification'}
            className="p-1 rounded-lg bg-black/25 hover:bg-black/45 text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
}
