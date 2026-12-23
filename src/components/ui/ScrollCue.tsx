import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

/** A scroll box that says so while there is more below: the last rows fade out and a chevron sits on them. */
export function ScrollCue({ className = '', children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const check = () => {
    const el = ref.current;
    if (el) setMore(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(check);
    for (const node of [el, ...el.children]) watch.observe(node);
    return () => watch.disconnect();
  });
  return (
    <div className="relative flex-1 min-h-0 flex flex-col has-[[data-pinned]]:[&>span]:bottom-16">
      <div {...rest} ref={ref} onScroll={check} data-more={more || undefined} className={`relative flex-1 min-h-0 overflow-y-auto has-[[data-pinned]]:![mask-image:none] data-[more]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-3.5rem),transparent_calc(100%-0.5rem))] ${className}`}>
        {children}
      </div>
      {more && (
        <span data-testid="scroll-more" aria-hidden className="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 grid h-6 w-11 place-items-center rounded-full border-2 border-ink bg-hoe text-ink motion-safe:animate-bounce">
          <ChevronDown className="w-5 h-5" strokeWidth={3} />
        </span>
      )}
    </div>
  );
}
