import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Keeps a note on screen for the 180 ms it takes to leave. `children` is falsy when there is nothing to say. */
export function Fade({ children }: { children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  const [, redraw] = useState(0);
  const present = Boolean(children);
  if (present) last.current = children;
  useEffect(() => {
    if (present || !last.current) return;
    const id = window.setTimeout(() => {
      last.current = null;
      redraw((n) => n + 1);
    }, 180);
    return () => window.clearTimeout(id);
  }, [present]);
  return last.current ? <div className={present ? 'animate-toast-in' : 'animate-toast-out'}>{last.current}</div> : null;
}
