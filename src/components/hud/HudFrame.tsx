import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { hudKind, stackedDock } from './seatLogic';

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};
const readSize = () => `${window.innerWidth}x${window.innerHeight}`;

/** Current viewport and which of the three HUD layouts it gets. */
export function useHud() {
  const [w, h] = useSyncExternalStore(onResize, readSize, () => '1280x800').split('x').map(Number);
  return { w, h, kind: hudKind(w, h) };
}

/** Width the right-hand drawer takes (`Sheet`; the chat one is narrower on tall screens); the dock moves left of it. */
export const drawerWidth = (w: number, h: number, chat = false) =>
  w < 640 ? 0 : h <= 500 ? Math.max(320, Math.min(416, w - 484)) : Math.max(272, Math.min(chat ? 360 : 352, w / 2 - 64));

/** Full-screen HUD layout: the top bar and toasts are pinned, the thumbstick and bottom bar stack from the floor. */
export function HudFrame({ reserveBadge, hidden = false, children }: { reserveBadge: boolean; hidden?: boolean; children: ReactNode }) {
  return (
    // `hidden` keeps the dock mounted (unread count, open list) while something else owns the screen.
    <div className={`fixed-safe z-20 pointer-events-none ${hidden ? '!hidden' : ''} flex flex-col justify-end gap-2 p-2 ${reserveBadge ? 'pb-[72px]' : ''} [@media(min-width:640px)_and_(min-height:501px)]:p-3 [@media(min-height:501px)_and_(max-height:699px)]:!pb-1`}>
      {children}
    </div>
  );
}

/** Column under the wooden board that holds the floating toasts. */
export function ActionColumn({ children }: { children: ReactNode }) {
  const { kind } = useHud();
  const pos = kind === 'S' ? 'left-2 top-[4.5rem] items-start max-w-[300px]' : kind === 'P' ? 'inset-x-2 top-[11rem] items-center' : 'inset-x-3 top-[11.5rem] items-center';
  return <div className={`fixed z-20 flex flex-col gap-1.5 pointer-events-none ${pos}`}>{children}</div>;
}

/**
 * Bottom bar grid. Areas: seats, tools, action (the one primary button) and extra (potions, seer result, tip).
 * Children come from several components, each placing itself with `[grid-area:...]`.
 */
export function HudBottom({ voting, drawer, children }: { voting: boolean; drawer: 'chat' | 'wide' | null; children: ReactNode }) {
  const { w, h, kind } = useHud();
  const taken = drawer ? drawerWidth(w, h, drawer === 'chat') : 0;
  voting &&= kind === 'L'; // on a phone the vote uses the day's rows: the seats stay in the dock
  const style: CSSProperties =
    stackedDock(kind, w - taken)
      ? { gridTemplateColumns: 'auto minmax(0,1fr)', gridTemplateAreas: voting ? '"extra extra" "tools action"' : '"extra extra" "seats seats" "tools action"' }
      : voting
      // short screens: wide enough for "x/y voted" beside the buttons, so the bar does not grow up into the prints
      ? { gridTemplateColumns: `auto minmax(0, ${kind === 'S' ? 420 : 340}px)`, justifyContent: 'center', gridTemplateAreas: '"extra extra" "tools action"' }
      : kind === 'S'
      ? { gridTemplateColumns: 'minmax(0,1fr) auto minmax(0, 250px)', gridTemplateAreas: '"extra extra extra" "seats tools action"' }
      : { gridTemplateColumns: 'minmax(0,1fr) 276px', gridTemplateAreas: '"seats extra" "seats tools" "seats action"' };
  if (drawer) style.paddingRight = taken;
  return (
    <div data-tour-id="bottom-dock" className="grid w-full items-end gap-x-2 gap-y-1.5 pb-[env(safe-area-inset-bottom)] [@media(max-height:699px)]:gap-y-0.5" style={style}>
      {children}
    </div>
  );
}
