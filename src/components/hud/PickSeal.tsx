import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Seal } from '../ui/Seal';

/**
 * The viewer's own seal on the seat they chose: it drops onto the print, stays until the choice moves,
 * then lifts off. `icon` is null when this seat is not chosen.
 */
export function PickSeal({ icon, locked, size, style }: { icon: ReactNode; locked: boolean; size: number; style: CSSProperties }) {
  const on = Boolean(icon);
  const last = useRef<ReactNode>(null);
  const [, redraw] = useState(0);
  if (on) last.current = icon;
  useEffect(() => {
    if (on || !last.current) return;
    const id = window.setTimeout(() => {
      last.current = null;
      redraw((n) => n + 1);
    }, 200);
    return () => window.clearTimeout(id);
  }, [on]);
  if (!last.current) return null;
  return (
    <span
      // locking in stamps it down once more (the global reduced-motion rule stills it)
      key={locked ? 'locked' : 'picked'}
      aria-hidden
      data-pick-seal={on ? '' : undefined}
      className={`pointer-events-none absolute z-[2] leading-[0] ${on ? (locked ? 'animate-stamp' : 'animate-seal-press') : 'animate-seal-lift'}`}
      style={{ width: size, height: size, ...style }}
    >
      {/* pressed lightly until the choice is locked in */}
      <Seal size={size} className={locked ? 'brightness-90' : 'opacity-90'}>
        {last.current}
      </Seal>
    </span>
  );
}
