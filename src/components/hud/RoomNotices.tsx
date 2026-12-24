import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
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
  /** What is under the notices when it is not a match: the title screen, or the waiting room over it. */
  where?: 'title' | 'lobby';
}

const note = 'ui-panel !bg-none pointer-events-auto flex items-center gap-2 w-max max-w-[min(92vw,420px)] px-3 py-2 text-body font-semibold leading-snug';

/** Clear of what each screen keeps up there: the dial and its board in a match, the logo on the title, the panel of the
 *  waiting room. A sideways phone has no room up there, so title and waiting room use the bottom right. */
const PLACE = {
  match: 'top-[13rem] lg:top-20 lg:left-auto lg:right-3 lg:items-end lg:[&>*]:!max-w-[min(32vw,420px)] [@media(max-height:500px)]:!top-[4.5rem] [@media(max-height:500px)]:left-auto [@media(max-height:500px)]:right-3 [@media(max-height:500px)]:items-end [@media(max-height:500px)]:[&>*]:!max-w-[44vw]',
  title: 'top-[10.5rem] sm:top-64 [@media(min-width:900px)]:top-3 [@media(max-height:500px)]:!top-auto [@media(max-height:500px)]:bottom-2 [@media(max-height:500px)]:left-auto [@media(max-height:500px)]:right-3 [@media(max-height:500px)]:items-end [@media(max-height:500px)]:[&>*]:!max-w-[44vw]',
  lobby: 'top-[6.5rem] sm:left-auto sm:right-3 sm:items-end [@media(max-height:500px)]:!top-auto [@media(max-height:500px)]:bottom-2 [@media(max-height:500px)]:[&>*]:!max-w-[44vw]',
};

export function RoomNotices({
  children,
  lang,
  t,
  roomSuperseded,
  setRoomSuperseded,
  roomStatusNotice,
  setRoomStatusNotice,
  overResult,
  where,
}: RoomNoticesProps) {
  // The title screen says up front that the game is shut; the waiting room and the server say it again on a tap.
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (where !== 'title') return;
    let stale = false;
    fetch('/api/status')
      .then((r) => r.json())
      .then((d) => !stale && setClosed(d?.closed === true))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [where]);
  return (
    // Under the countdown dial: the middle of the screen stays empty.
    <div
      className={`fixed inset-x-0 z-[66] flex flex-col items-center gap-2 pointer-events-none ${
        overResult
          ? 'top-[max(0.5rem,env(safe-area-inset-top))] sm:left-auto sm:right-2 sm:items-end sm:[&>*]:!max-w-[min(38vw,420px)]'
          : PLACE[where ?? 'match']
      }`}
    >
      {where === 'title' && closed && (
        <p data-testid="title-game-closed" role="status" className={`${note} !border-danger !text-caption`}>
          {t.lbGameClosed}
        </p>
      )}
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
