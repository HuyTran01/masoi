// After the match the bots still talk: a new line pops over its speaker's result card for a few seconds. The chat keeps
// it either way, so a card that is out of view or too low simply shows nothing.
import React from 'react';
import type { ChatMessage, Player } from '../../types/game';

const SHOWN_MS = 4000;

export function AfterTalk({ messages, players, held }: { messages: ChatMessage[]; players: readonly Player[]; held: boolean }) {
  const dialog = React.useRef<HTMLSpanElement>(null);
  // what was said before the result came up is old news
  const seen = React.useRef<Set<string>>(null);
  seen.current ??= new Set(messages.map((m) => m.id));
  const [queue, setQueue] = React.useState<ChatMessage[]>([]);
  const [at, setAt] = React.useState<{ id: string; text: string; x: number; bottom: number } | null>(null);

  React.useEffect(() => {
    const fresh = messages.filter((m) => !seen.current!.has(m.id));
    fresh.forEach((m) => seen.current!.add(m.id));
    const said = fresh.filter((m) => !m.isSystem && !m.isGhost && !m.isWolf && players.some((p) => p.id === m.senderId && p.isBot));
    if (said.length) setQueue((q) => [...q, ...said].slice(-4));
  }, [messages]);

  const next = queue[0];
  React.useEffect(() => {
    if (!next || held) return;
    const card = dialog.current?.parentElement?.querySelector<HTMLElement>(`[data-seat-card="${CSS.escape(next.senderId)}"]`);
    const picture = card?.firstElementChild?.getBoundingClientRect();
    const box = card?.closest('.overflow-y-auto')?.getBoundingClientRect();
    const visible = picture && picture.height >= 36 && (!box || (picture.top >= box.top - 1 && picture.bottom <= box.bottom + 1));
    setAt(visible ? { id: next.id, text: next.text, x: picture.left + picture.width / 2, bottom: window.innerHeight - picture.bottom + 2 } : null);
    const timer = window.setTimeout(() => {
      setAt(null);
      setQueue((q) => q.slice(1));
    }, visible ? SHOWN_MS : 0);
    return () => window.clearTimeout(timer);
  }, [next?.id, held]);

  return (
    <>
      <span ref={dialog} hidden />
      {at && (
        <p
          key={at.id}
          data-testid="after-talk-bubble"
          aria-hidden
          // never takes a tap; the clamp keeps a 12rem bubble on screen
          style={{ left: `clamp(6.25rem, ${at.x}px, calc(100vw - 6.25rem))`, bottom: at.bottom }}
          className="pointer-events-none fixed z-10 w-max max-w-[12rem] -translate-x-1/2 rounded-[14px] border-2 border-ink bg-ivory px-2.5 py-1 text-center text-[12px] font-bold leading-snug text-ink shadow-[0_3px_0_var(--color-ink)] motion-safe:animate-toast-in"
        >
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{at.text}</span>
        </p>
      )}
    </>
  );
}
