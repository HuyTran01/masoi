import type { Dispatch, SetStateAction } from 'react';
import { AppWindow, X } from 'lucide-react';
import type { Language } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { realtimeClient } from '../../utils/realtimeClient';
import { Button, IconButton } from '../ui/Button';

interface RoomNoticesProps {
  lang: Language;
  t: UITranslationSchema;
  roomSuperseded: boolean;
  setRoomSuperseded: Dispatch<SetStateAction<boolean>>;
  roomStatusNotice: { text: string; tone: 'host' | 'closed' | string } | null;
  setRoomStatusNotice: (value: null) => void;
}

const note = 'ui-panel !bg-none pointer-events-auto flex items-center gap-2 w-max max-w-[min(92vw,420px)] px-3 py-2 text-body font-semibold leading-snug';

export function RoomNotices({
  lang,
  t,
  roomSuperseded,
  setRoomSuperseded,
  roomStatusNotice,
  setRoomStatusNotice,
}: RoomNoticesProps) {
  return (
    // A third of the way down: the top of the screen belongs to the countdown dial.
    <div className="fixed inset-x-0 top-1/3 z-[66] flex flex-col items-center gap-2 pointer-events-none">
      {roomSuperseded && (
        <div data-testid="room-superseded-notice" role="alert" className={`${note} !border-danger`}>
          <AppWindow className="w-5 h-5 shrink-0" aria-hidden />
          <span>{t.roomOtherTab}</span>
          <Button
            data-testid="room-superseded-takeover-btn"
            onClick={() => {
              setRoomSuperseded(false);
              realtimeClient.takeOverRoom();
            }}
            className="shrink-0"
          >
            {t.roomUseThisTab}
          </Button>
        </div>
      )}

      {/* Host migration / room cancelled */}
      {roomStatusNotice && (
        <div
          data-testid="room-status-notice"
          role="status"
          aria-live="assertive"
          className={`${note} ${roomStatusNotice.tone === 'host' ? '!border-accent' : '!border-danger'}`}
        >
          <span>{roomStatusNotice.text}</span>
          <IconButton label={lang === 'vi' ? 'Đóng thông báo' : 'Dismiss notification'} onClick={() => setRoomStatusNotice(null)}>
            <X className="w-5 h-5" strokeWidth={2.5} aria-hidden />
          </IconButton>
        </div>
      )}
    </div>
  );
}
