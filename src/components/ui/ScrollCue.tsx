import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * A scroll box that says so while there is more below: its last line fades and a chevron shows in a strip of its
 * own under the box, so it covers no picture or name.
 */
export function ScrollCue({ className = '', children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  // The strip stays while the content overflows at all: dropping it at the end would grow the box under the finger.
  const [over, setOver] = useState(false);
  const strip = useRef<HTMLSpanElement>(null);
  const check = () => {
    const el = ref.current;
    if (!el) return;
    // measured against the room without the strip, or the strip would keep itself once shown
    setOver(el.scrollHeight - el.clientHeight - (strip.current?.offsetHeight ?? 0) > 4);
    setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };
  // The strip takes its height from the foot of a box already scrolled (a button brought into view, a called
  // seat): move with it, so what sat on the bottom edge stays there.
  useLayoutEffect(() => {
    const el = ref.current;
    if (over && el && el.scrollTop > 0) el.scrollTop += strip.current!.offsetHeight;
  }, [over]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(check);
    for (const node of [el, ...el.children]) watch.observe(node);
    return () => watch.disconnect();
  });
  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div {...rest} ref={ref} onScroll={check} data-more={more || undefined} className={`relative flex-1 min-h-0 overflow-y-auto has-[[data-pinned]]:![mask-image:none] data-[more]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)] ${className}`}>
        {children}
      </div>
      {over && (
        <span ref={strip} aria-hidden className="shrink-0 flex h-5 justify-center">
          {more && (
            <span data-testid="scroll-more" className="grid h-5 w-11 place-items-center rounded-full border-2 border-ink bg-hoe text-ink motion-safe:animate-bounce">
              <ChevronDown className="w-4 h-4" strokeWidth={3} />
            </span>
          )}
        </span>
      )}
    </div>
  );
}
