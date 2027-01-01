// After the match, on the result screen: what the bots say, a line at a time for the panel's own strip, and (where the
// teaser line has no room) the one thought worth reading, grown out of that card's cloud.
import React from 'react';
import type { ChatMessage, Player } from '../../types/game';

/** Room for the marks above and below a Vietnamese line: a clamped box cuts what overflows it. */
const LINE_PX = 16;
const SMALL_PX = 28; // two 12px lines and the border

/** As many whole words as the clamped box holds, with an ellipsis where words were left out. */
function fitWords(el: HTMLElement, text: string) {
  const words = text.split(' ');
  el.textContent = text;
  while (words.length > 1 && el.scrollHeight > el.clientHeight + 1) {
    words.pop();
    el.textContent = `${words.join(' ')}…`;
  }
}
const SHOWN_MS = 4000;
/** A long line stays long enough to be read. */
const PER_CHAR_MS = 60;
const PEEK_MS = 5000;
/** The result panel is in and the seal has stamped. */
const PEEK_AFTER_MS = 900;

export interface Peek {
  playerId: string;
  text: string;
  label: string;
  /** Asked when the time comes: false where the teaser line is on screen. */
  needed: () => boolean;
  open: () => void;
}

/** The bot line on show now, or null. The chat keeps every line either way. */
export function useAfterLine(messages: ChatMessage[], players: readonly Player[], paused: boolean): { id: string; playerId: string; text: string } | null {
  // what was said before the result came up is old news
  const seen = React.useRef<Set<string>>(null);
  // (except the reactions to the result: they may land while the last film still plays)
  seen.current ??= new Set(messages.filter((m) => !(m.id.startsWith('bot_after_') && Date.now() - m.timestamp < 20_000)).map((m) => m.id));
  const [queue, setQueue] = React.useState<Array<{ id: string; playerId: string; text: string }>>([]);
  // the peek makes up its mind first: a line in the strip moves the cards it would be pinned to
  const [settled, setSettled] = React.useState(false);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), PEEK_AFTER_MS + 100);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    const fresh = messages.filter((m) => !seen.current!.has(m.id));
    fresh.forEach((m) => seen.current!.add(m.id));
    const said = fresh.filter((m) => !m.isSystem && !m.isGhost && !m.isWolf && players.some((p) => p.id === m.senderId && p.isBot));
    if (said.length) setQueue((q) => [...q, ...said.map((m) => ({ id: m.id, playerId: m.senderId, text: m.text }))].slice(-4));
  }, [messages]);

  const next = settled && !paused ? queue[0] : undefined;
  React.useEffect(() => {
    if (!next) return;
    const timer = window.setTimeout(() => setQueue((q) => q.filter((x) => x.id !== next.id)), Math.max(SHOWN_MS, next.text.length * PER_CHAR_MS));
    return () => window.clearTimeout(timer);
  }, [next?.id]);
  return next ?? null;
}

export function ThoughtPeek({ held, reading, peek, onUp }: { held: boolean; reading: boolean; peek?: Peek | null; onUp: (up: boolean) => void }) {
  const anchor = React.useRef<HTMLSpanElement>(null);
  const [next, setNext] = React.useState<Peek | null>(null);
  const [at, setAt] = React.useState<(Peek & { left: number; width: number; bottom: number; rows: number; small: boolean }) | null>(null);
  React.useEffect(() => onUp(Boolean(next)), [Boolean(next)]);

  // once per result, and not after they have opened a head
  const peeked = React.useRef(false);
  React.useEffect(() => {
    if (reading) {
      peeked.current = true;
      setNext(null);
      setAt(null);
    }
    if (held || reading || peeked.current || !peek) return;
    const timer = window.setTimeout(() => {
      peeked.current = true;
      if (peek.needed()) setNext(peek);
    }, PEEK_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [held, reading, Boolean(peek)]);

  React.useEffect(() => {
    if (!next || held || reading) return;
    const card = anchor.current?.parentElement?.querySelector<HTMLElement>(`[data-seat-card="${CSS.escape(next.playerId)}"]`);
    const scroller = card?.closest('.overflow-y-auto');
    let gone = false;
    const done = () => {
      gone = true; // a frame may come between this and React's clean-up, and would put the bubble back for good
      setAt(null);
      setNext(null);
    };
    let timer = 0;
    let frame = 0;
    // it follows its card for as long as it is up: the panel goes on laying itself out after the first look
    const place = () => {
      if (gone) return;
      if (!next.needed()) return done(); // the line under the verdict found room after all: one place for it, not two
      const picture = card?.firstElementChild?.getBoundingClientRect();
      const box = scroller?.getBoundingClientRect();
      if (!picture || picture.height < 36 || (box && (picture.top < box.top - 1 || picture.bottom > box.bottom + 1))) return done();
      const { left, width } = card!.getBoundingClientRect();
      // It may take what the picture holds under the seat number: two lines cut a real sentence before its point. Where
      // that is not two full-size lines, two small ones sit on the picture's foot; a lower picture still gets two big.
      const room = picture.bottom - (card!.firstElementChild!.children[1]?.getBoundingClientRect().bottom ?? picture.top);
      const full = Math.floor((room - 12) / LINE_PX);
      const small = full < 2 && room >= SMALL_PX;
      const rows = small ? 2 : Math.min(4, full >= 2 ? full : Math.max(2, Math.floor((picture.height - 12) / LINE_PX)));
      const bottom = window.innerHeight - picture.bottom + (small ? 0 : 4);
      setAt((a) => (a?.left === left && a.width === width && a.bottom === bottom && a.rows === rows && a.small === small ? a : { ...next, left, width, bottom, rows, small }));
      timer ||= window.setTimeout(done, PEEK_MS);
      frame = requestAnimationFrame(place);
    };
    // the panel may still be sliding in: measured then, the bubble is left off the screen
    const moving = document.getAnimations().filter((a) => card && (a.effect as KeyframeEffect | null)?.target?.contains(card) && a.effect!.getTiming().iterations !== Infinity);
    if (moving.length) void Promise.allSettled(moving.map((a) => a.finished)).then(place);
    else place();
    return () => {
      gone = true;
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [next?.playerId, held, reading]);

  return (
    <>
      <span ref={anchor} hidden />
      {at && !reading && (
        <button
          type="button"
          data-testid="mind-peek"
          data-compact-touch
          aria-haspopup="dialog"
          aria-label={`${at.label}: ${at.text}`}
          onClick={at.open}
          style={{ left: at.left, width: at.width, bottom: at.bottom }}
          className={`fixed z-10 rounded-[12px] border-2 border-ink text-center tracking-tight shadow-[0_3px_0_var(--color-ink)] cursor-pointer bg-indigo-900 text-ivory italic origin-bottom-left motion-safe:animate-peek ${at.small ? 'px-px text-[10px] leading-[12px]' : 'px-1 py-0.5 text-[12px] leading-[16px]'}`}
        >
          {/* filled by hand: the clamp's own ellipsis cuts inside a word */}
          <span ref={(el) => { if (el) fitWords(el, at.text); }} className="line-clamp-2 [overflow-wrap:anywhere]" style={{ WebkitLineClamp: at.rows }} />
          {/* the tail, down to the speaker's name */}
          <span aria-hidden className={`absolute left-1/2 rotate-45 border-b-2 border-r-2 border-ink bg-indigo-900 ${at.small ? '-bottom-[4px] -ml-1 w-2 h-2' : '-bottom-[6px] -ml-[5px] w-2.5 h-2.5'}`} />
        </button>
      )}
    </>
  );
}
