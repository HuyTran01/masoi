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
  const [at, setAt] = React.useState<{ id: string; text: string; seat: number; side: 'left' | 'right'; edge: number; bottom: number } | null>(null);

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
    // it starts at the card's own edge and grows toward the middle of the panel, so it never hangs outside it
    const panel = card?.closest('ul')?.getBoundingClientRect();
    const side = visible && panel && picture.left + picture.width / 2 > panel.left + panel.width / 2 ? 'right' : 'left';
    setAt(
      visible
        ? { id: next.id, text: next.text, seat: players.findIndex((p) => p.id === next.senderId) + 1, side, edge: side === 'left' ? picture.left : window.innerWidth - picture.right, bottom: window.innerHeight - picture.bottom + 4 }
        : null
    );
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
          // never takes a tap
          style={{ [at.side]: at.edge, bottom: at.bottom }}
          className={`pointer-events-none fixed z-10 w-max max-w-[11rem] rounded-[14px] border-2 border-ink bg-ivory px-2.5 py-1 text-[12px] font-bold leading-snug text-ink shadow-[0_3px_0_var(--color-ink)] motion-safe:animate-toast-in`}
        >
          <span className="line-clamp-2 [overflow-wrap:anywhere]">
            <span className="mr-1 text-son">{at.seat}</span>
            {at.text}
          </span>
          {/* the tail, down to the speaker's name */}
          <span className={`absolute -bottom-[7px] w-3 h-3 rotate-45 border-b-2 border-r-2 border-ink bg-ivory ${at.side === 'left' ? 'left-5' : 'right-5'}`} />
        </p>
      )}
    </>
  );
}
