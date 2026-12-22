import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { hudKind } from './seatLogic';

const onResize = (cb: () => void) => {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
};
const readSize = () => `${window.innerWidth}x${window.innerHeight}`;

/** Current viewport and which of the three HUD layouts it gets. */
export function useHud() {
  const [w, h] = useSyncExternalStore(onResize, readSize).split('x').map(Number);
  return { w, h, kind: hudKind(w, h) };
}

/** Width the right-hand drawer takes (art bible 6.3 / 7.13); the dock moves left of it. */
export const drawerWidth = (w: number, h: number) => (w < 640 ? 0 : h <= 500 ? Math.max(320, Math.min(416, w - 484)) : 416);

/** Full-screen HUD layout: the top bar and toasts are pinned, the thumbstick and bottom bar stack from the floor. */
export function HudFrame({ reserveBadge, children }: { reserveBadge: boolean; children: ReactNode }) {
  return (
    <div className={`fixed-safe z-20 pointer-events-none flex flex-col justify-end gap-2 p-2 ${reserveBadge ? 'pb-[72px]' : ''} [@media(min-width:640px)_and_(min-height:501px)]:p-3`}>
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
export function HudBottom({ voting, drawerOpen, children }: { voting: boolean; drawerOpen: boolean; children: ReactNode }) {
  const { w, h, kind } = useHud();
  const style: CSSProperties =
    kind === 'P'
      ? { gridTemplateColumns: 'auto minmax(0,1fr)', gridTemplateAreas: voting ? '"extra extra" "tools action"' : '"extra extra" "seats seats" "tools action"' }
      : voting
      ? { gridTemplateColumns: `auto minmax(0, ${kind === 'S' ? 300 : 340}px)`, justifyContent: 'center', gridTemplateAreas: '"extra extra" "tools action"' }
      : kind === 'S'
      ? { gridTemplateColumns: 'minmax(0,1fr) auto minmax(0, 250px)', gridTemplateAreas: '"extra extra extra" "seats tools action"' }
      : { gridTemplateColumns: 'minmax(0,1fr) 276px', gridTemplateAreas: '"seats extra" "seats tools" "seats action"' };
  if (drawerOpen) style.paddingRight = drawerWidth(w, h);
  return (
    <div data-tour-id="bottom-dock" className="grid w-full items-end gap-x-2 gap-y-1.5 pb-[env(safe-area-inset-bottom)]" style={style}>
      {children}
    </div>
  );
}
