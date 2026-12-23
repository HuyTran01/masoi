import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { AppWindow, X } from 'lucide-react';
import type { Language } from '../../types/game';
import type { UITranslationSchema } from '../../utils/i18n';
import { realtimeClient } from '../../utils/realtimeClient';
import { Button, IconButton } from '../ui/Button';

interface RoomNoticesProps {
  /** Other toasts that must stack with these instead of covering them. */
  children?: ReactNode;
  lang: Language;
  t: UITranslationSchema;
  roomSuperseded: boolean;
  setRoomSuperseded: Dispatch<SetStateAction<boolean>>;
  roomStatusNotice: { text: string; tone: 'host' | 'closed' | string; action?: { label: string; run: () => void } } | null;
  setRoomStatusNotice: (value: null) => void;
  /** The result screen is up: its cards fill the middle, so notices go over the 3D scene (above or right of it). */
  overResult?: boolean;
}

const note = 'ui-panel !bg-none pointer-events-auto flex items-center gap-2 w-max max-w-[min(92vw,420px)] px-3 py-2 text-body font-semibold leading-snug';

export function RoomNotices({
  children,
  lang,
  t,
  roomSuperseded,
  setRoomSuperseded,
  roomStatusNotice,
  setRoomStatusNotice,
  overResult,
}: RoomNoticesProps) {
  return (
    // Under the countdown dial: the middle of the screen stays empty.
    <div
      className={`fixed inset-x-0 z-[66] flex flex-col items-center gap-2 pointer-events-none ${
        overResult
          ? 'top-[max(0.5rem,env(safe-area-inset-top))] sm:left-auto sm:right-2 sm:items-end sm:[&>*]:!max-w-[min(38vw,420px)]'
          : 'top-[6.5rem] [@media(max-height:500px)]:top-[5.25rem] [@media(min-width:640px)_and_(min-height:501px)]:top-32'
      }`}
    >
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
          {roomStatusNotice.action && (
            <Button data-testid="room-status-action" onClick={roomStatusNotice.action.run} className="shrink-0">
              {roomStatusNotice.action.label}
            </Button>
          )}
          <IconButton label={lang === 'vi' ? 'Đóng thông báo' : 'Dismiss notification'} onClick={() => setRoomStatusNotice(null)}>
            <X className="w-5 h-5" strokeWidth={2.5} aria-hidden />
          </IconButton>
        </div>
      )}
      {children}
    </div>
  );
}
