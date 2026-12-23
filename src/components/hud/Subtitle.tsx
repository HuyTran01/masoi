import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { sound } from '../../utils/sound';

const CAPTION = 'rounded-cut bg-ink/90 px-3 py-1.5 text-center text-[0.875rem] leading-snug text-ivory pointer-events-none animate-toast-in';

/** A narrator line as captions of at most two lines on a 360px phone: by sentence, a long one at commas. */
export function captionChunks(text: string, max = 76): string[] {
  const pieces = text
    .split(/(?<=[.!?…])\s+/)
    .flatMap((s) => (s.length <= max ? [s] : s.split(/(?<=[,:;])\s+/)))
    .flatMap((s) => (s.length <= max ? [s] : s.split(' ')));
  const out: string[] = [];
  for (const piece of pieces) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + piece.length <= max) out[out.length - 1] = `${last} ${piece}`;
    else out.push(piece);
  }
  return out;
}

/** The narrator's line as captions, one at a time, only while the player has sound off (sound.onMutedLine). */
export function Subtitle() {
  const [line, setLine] = useState<{ chunks: string[]; i: number; at: number } | null>(null);
  const [place, setPlace] = useState<{ slot: Element | null; bottom: number }>({ slot: null, bottom: 16 });
  useEffect(() => sound.onMutedLine((text) => setLine({ chunks: captionChunks(text), i: 0, at: Date.now() })), []);
  // Measured after the commit, and again while the line shows: a board may open late (held behind a death shot).
  useLayoutEffect(() => {
    if (!line) return;
    let seated = false;
    const measure = () => {
      // an open announcement board makes room for it above its button; otherwise it sits above the bottom buttons
      const board = document.querySelector('[data-subtitle-slot]');
      const slot = board && getComputedStyle(board).visibility === 'visible' ? board : null;
      seated ||= Boolean(slot);
      // the player moved on from that board, or the match is over: the line is stale and would cover buttons
      if ((seated && !board) || document.querySelector('[data-testid="game-over-modal"]')) return setLine(null);
      const tops = [...document.querySelectorAll('[data-tour-id="bottom-dock"], [data-testid^="blindfold-"], [data-testid="toggle-notebook-btn"]')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.height > 0)
        .map((r) => r.top);
      const bottom = slot ? 0 : Math.min(tops.length ? window.innerHeight - Math.min(...tops) + 8 : 16, window.innerHeight * 0.45);
      setPlace((was) => (was.slot === slot && was.bottom === bottom ? was : { slot, bottom }));
    };
    measure();
    const id = window.setInterval(measure, 200);
    return () => window.clearInterval(id);
  }, [line?.at]); // once per narrator line, not per caption: `seated` must survive the next one
  useEffect(() => {
    if (!line) return;
    // reading time, about the pace of the spoken line
    const ms = Math.max(line.chunks.length > 1 ? 2000 : 3500, line.chunks[line.i].length * 75);
    const id = window.setTimeout(() => setLine(line.i + 1 < line.chunks.length ? { ...line, i: line.i + 1 } : null), ms);
    return () => window.clearTimeout(id);
  }, [line]);
  if (!line) return null;
  const caption = (className: string, style?: { bottom: number }) => (
    <p key={`${line.at}-${line.i}`} role="status" data-testid="narrator-subtitle" className={`${CAPTION} text-balance ${className}`} style={style}>
      {line.chunks[line.i]}
    </p>
  );
  return place.slot?.isConnected
    ? createPortal(caption('order-first w-full mb-1.5'), place.slot)
    : caption('fixed inset-x-3 z-[70] mx-auto w-fit max-w-[min(40rem,calc(100vw-1.5rem))]', { bottom: place.bottom });
}
