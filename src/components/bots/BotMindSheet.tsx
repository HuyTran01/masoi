// "Trong đầu họ": after the match, what each bot said beside what it really thought, night by day.
import React from 'react';
import { ChevronLeft, ChevronRight, Moon, Skull, Sun } from 'lucide-react';
import { ballot, chaptersOf, twoFaced, type MindTable } from '../../game/botStory';
import { plainName } from '../../game/botAi';
import type { BotThought } from '../../game/botMind';
import { ROLES } from '../../game/roles';
import type { Language, Player } from '../../types/game';
import { PlayerPortrait } from '../PlayerPortrait';
import { IconButton } from '../ui/Button';
import { Sheet } from '../ui/Sheet';

const TEXT = {
  vi: { title: 'Trong đầu họ', close: 'Đóng', night: 'Đêm', day: 'Ngày', said: 'nói', thought: 'nghĩ', act: 'Diễn', twoFaced: 'Nói một đằng, nghĩ một nẻo', vote: 'Đã vote', still: 'Vẫn vote', switch: 'Đổi phiếu sang', you: 'bạn', died: 'chết', prev: 'Người trước', next: 'Người kế' },
  en: { title: 'Inside their heads', close: 'Close', night: 'Night', day: 'Day', said: 'said', thought: 'thought', act: 'Act', twoFaced: 'Said one thing, meant another', vote: 'Voted for', still: 'Still on', switch: 'Switched to', you: 'you', died: 'died', prev: 'Previous', next: 'Next' },
} as const;

const FACTION_TONE = { villager: 'text-calm', werewolf: 'text-danger', neutral: 'text-accent' } as const;

export interface BotMindSheetProps {
  table: MindTable & { players: readonly Player[] };
  /** Bots in the order worth reading (readingOrder). */
  order: string[];
  lang: Language;
  startId: string;
  /** The thought to bring into view when the sheet opens from the teaser. */
  startAt?: number;
  onClose: () => void;
}

/** Who left the table in that night or day, so a thought reads against what it did. */
function fallen(table: MindTable, k: 'night' | 'day', day: number): string[] {
  const ev = table.story?.ch?.find((c) => c.k === k && c.r === day)?.ev ?? [];
  const seats = ev.flatMap((e) => (e.t === 'poison' || e.t === 'shot' || e.t === 'grief' || e.t === 'lynch' || e.t === 'fell' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : []));
  return [...new Set(seats)].flatMap((s) => (table.players[s] ? [plainName(table.players[s].name)] : []));
}

/** My own name, gilded wherever a bot thought of me. */
function withMe(text: string, name: string): React.ReactNode {
  const plain = plainName(name);
  if (!plain) return text;
  const at = new RegExp(`(?<![\\p{L}\\p{M}])(${plain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\p{M}])`, 'giu');
  return text.split(at).map((part, i) => (i % 2 ? <b key={i} className="text-hoe underline underline-offset-2">{part}</b> : part));
}

export function BotMindSheet({ table, order, lang, startId, startAt, onClose }: BotMindSheetProps) {
  const tx = TEXT[lang] || TEXT.en;
  const { players, meId, thoughts } = table;
  const [index, setIndex] = React.useState(() => Math.max(0, order.indexOf(startId)));
  const body = React.useRef<HTMLDivElement>(null);
  const count = order.length;
  const go = React.useCallback((by: number) => setIndex((i) => (i + by + count) % count), [count]);
  const id = order[index] ?? order[0];
  const seat = players.findIndex((p) => p.id === id);
  const who = players[seat];
  const me = players.find((p) => p.id === meId);

  // A new person starts at the top; the teaser lands on its own line, once.
  const landing = React.useRef(startAt);
  React.useEffect(() => {
    const box = body.current?.closest('.sheet-body');
    if (!box) return;
    const at = landing.current === undefined ? null : body.current!.querySelector<HTMLElement>(`[data-at="${landing.current}"]`);
    landing.current = undefined;
    box.scrollTop = 0;
    if (!at) return;
    const view = box.getBoundingClientRect();
    const line = at.getBoundingClientRect();
    // only when it is not already whole on the first screen; 40px: the day's label sticks above it
    if (line.bottom > view.bottom) box.scrollTop = line.top - view.top - 40;
  }, [id]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  // swipe: a clear sideways stroke, so scrolling never turns the page
  const touch = React.useRef<{ x: number; y: number } | null>(null);

  if (!who) return null;
  const role = ROLES[who.roleId];
  const name = plainName(who.name);
  const turn = (by: -1 | 1) => {
    const name = plainName(players.find((p) => p.id === order[(index + by + count) % count])?.name ?? '');
    const label = `${by < 0 ? tx.prev : tx.next}: ${name}`;
    return (
      <IconButton label={label} data-testid={by < 0 ? 'mind-prev-btn' : 'mind-next-btn'} onClick={() => go(by)} className={`!inline-flex !justify-start gap-0.5 !px-1 min-w-0 w-[44%] ${by < 0 ? '' : 'flex-row-reverse'}`}>
        {by < 0 ? <ChevronLeft className="shrink-0 w-5 h-5" strokeWidth={2.5} aria-hidden /> : <ChevronRight className="shrink-0 w-5 h-5" strokeWidth={2.5} aria-hidden />}
        <span className="min-w-0 truncate text-caption font-bold">{name}</span>
      </IconButton>
    );
  };

  return (
    // above the result panel, like the chat drawer
    <div className="relative z-[55]">
      <Sheet
        title={
          // whose head this is stays on top however far the reader scrolls
          <span className="block leading-tight">
            <span className="block font-sans text-caption font-bold text-fg-muted [@media(max-height:500px)]:sr-only">{tx.title}</span>
            <span className="block truncate" title={name}>
              {name} <span className={`font-sans text-caption font-bold ${FACTION_TONE[role.faction]}`}>{role.name[lang] || role.name.vi}</span>
            </span>
          </span>
        }
        closeLabel={tx.close}
        onClose={onClose}
        motif={
          <span className="grid place-items-center">
            <PlayerPortrait seat={seat} avatar={who} alive size={40} />
          </span>
        }
        data-testid="mind-sheet"
        footer={
          count > 1 ? (
            <div className="flex items-center justify-between gap-2">
              {turn(-1)}
              <span data-testid="mind-count" className="shrink-0 text-caption font-bold tabular-nums text-fg-muted">{index + 1}/{count}</span>
              {turn(1)}
            </div>
          ) : undefined
        }
      >
        <div
          ref={body}
          key={id}
          data-testid="mind-person"
          data-player-id={id}
          // on a phone every head opens a sheet of one height, so the pager stays under the thumb
          className="max-sm:portrait:min-h-[calc(88dvh-10.5rem)] space-y-3 motion-safe:animate-toast-in"
          onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={(e) => {
            const from = touch.current;
            touch.current = null;
            if (!from || count < 2) return;
            const dx = e.changedTouches[0].clientX - from.x;
            if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(e.changedTouches[0].clientY - from.y)) go(dx < 0 ? 1 : -1);
          }}
        >
          {chaptersOf(thoughts, id).map((ch) => {
            const dead = fallen(table, ch.k, ch.day);
            return (
              <section key={`${ch.k}${ch.day}`} className="space-y-2">
                <h3 className={`sticky -top-2 z-10 flex items-center gap-1.5 rounded-cut px-2 py-1 font-title text-body ${ch.k === 'night' ? 'bg-indigo-950 text-ivory' : 'bg-surface-2 text-fg'}`}>
                  {ch.k === 'night' ? <Moon className="shrink-0 w-4 h-4 text-hoe" aria-hidden /> : <Sun className="shrink-0 w-4 h-4" aria-hidden />}
                  {ch.k === 'night' ? tx.night : tx.day} {ch.day}
                  {dead.length > 0 && (
                    <span className="ml-auto flex min-w-0 items-center gap-1 font-sans text-caption font-bold">
                      <Skull className="shrink-0 w-3.5 h-3.5" aria-hidden />
                      <span className="truncate">{dead.join(', ')} {tx.died}</span>
                    </span>
                  )}
                </h3>
                {ch.items.map((t, i) => {
                  const split = twoFaced(t, table);
                  const voted = ballot(ch.items, i);
                  return (
                    <div key={t.at} data-testid="mind-moment" data-at={t.at} data-two-faced={split || undefined} className="space-y-1">
                      {voted && (
                        <p className="text-caption font-bold text-fg-muted">
                          <span className={t.aboutId === meId ? 'rounded-cut bg-hoe px-1 text-ink' : ''}>
                            {tx[voted]} {t.aboutId === meId ? tx.you : plainName(players.find((p) => p.id === t.aboutId)?.name ?? '')}
                          </span>
                        </p>
                      )}
                      {t.said && (
                        // out loud: shell paper with an ink line and a tail, on the left like the chat
                        <div className="flex items-center gap-2">
                          <p className={`min-w-0 max-w-[85%] rounded-[14px] rounded-bl-none border-2 border-ink bg-ivory px-3 py-1.5 text-body leading-snug text-ink [overflow-wrap:anywhere] line-clamp-5 ${split ? 'border-dashed' : ''}`}>
                            <span className="sr-only">{name} {tx.said}: </span>
                            {t.said}
                          </p>
                          {split && (
                            <span data-testid="mind-two-faced" title={tx.twoFaced} className="shrink-0 grid place-items-center w-11 h-11 rounded-full border-2 border-ink bg-son text-ivory font-title text-caption leading-none -rotate-12 outline outline-1 -outline-offset-4 outline-ivory/70 motion-safe:animate-stamp-in">
                              <span aria-hidden>{tx.act}</span>
                              <span className="sr-only">{tx.twoFaced}</span>
                            </span>
                          )}
                        </div>
                      )}
                      {t.think && (
                        // kept to itself: a night-coloured cloud, slanted, on the right
                        <div className="flex justify-end">
                          <div className={`relative mb-2 max-w-[85%] rounded-[20px] border-2 bg-indigo-900 px-3.5 py-2 text-ivory ${split ? 'border-son outline outline-2 outline-son' : 'border-ink'}`}>
                            <p className="text-body italic leading-snug [overflow-wrap:anywhere] line-clamp-5">
                              <span className="sr-only">{name} {tx.thought}: </span>
                              {withMe(t.think, me?.name ?? '')}
                            </p>
                            {/* a thought's tail: two puffs trailing off */}
                            <span aria-hidden className="absolute -bottom-2 right-5 w-2.5 h-2.5 rounded-full bg-indigo-900" />
                            <span aria-hidden className="absolute -bottom-3.5 right-2.5 w-1.5 h-1.5 rounded-full bg-indigo-900" />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}
