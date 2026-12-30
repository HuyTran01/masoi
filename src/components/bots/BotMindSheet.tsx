// "Trong đầu họ": after the match, what each bot said beside what it really thought, night by day.
import React from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Moon, Sun } from 'lucide-react';
import { chaptersOf, twoFaced, type MindTable } from '../../game/botStory';
import { plainName } from '../../game/botAi';
import type { BotThought } from '../../game/botMind';
import { ROLES } from '../../game/roles';
import { CAMPFIRE_ABSTAIN_ID } from '../../game/agrouMechanics';
import type { Language, Player } from '../../types/game';
import { PlayerPortrait } from '../PlayerPortrait';
import { RoleArt } from '../art/RoleArt';
import { IconButton } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { ThoughtMark } from './ThoughtMark';

const TEXT = {
  vi: { title: 'Trong đầu họ', close: 'Đóng', night: 'Đêm', day: 'Ngày', said: 'nói', thought: 'nghĩ', twoFaced: 'Nói một đằng, nghĩ một nẻo', vote: 'Phiếu', revote: 'Đổi phiếu', you: 'bạn', blank: 'trắng', prev: 'Người trước', next: 'Người kế' },
  en: { title: 'Inside their heads', close: 'Close', night: 'Night', day: 'Day', said: 'said', thought: 'thought', twoFaced: 'Said one thing, meant another', vote: 'Vote', revote: 'New vote', you: 'you', blank: 'blank', prev: 'Previous', next: 'Next' },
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

/** My own name, gilded wherever a bot wrote it. */
function withMe(text: string, name: string): React.ReactNode {
  const plain = plainName(name);
  if (!plain) return text;
  const at = new RegExp(`(?<![\\p{L}\\p{M}])(${plain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?![\\p{L}\\p{M}])`, 'giu');
  return text.split(at).map((part, i) => (i % 2 ? <mark key={i} className="bg-hoe text-ink px-0.5 rounded-cut not-italic font-bold">{part}</mark> : part));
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
    box.scrollTop = at ? Math.max(0, at.getBoundingClientRect().top - box.getBoundingClientRect().top - 40) : 0;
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
  const targetName = (t: BotThought) =>
    t.aboutId === meId ? tx.you : t.aboutId === CAMPFIRE_ABSTAIN_ID ? tx.blank : plainName(players.find((p) => p.id === t.aboutId)?.name ?? '');

  const neighbour = (by: number) => {
    const otherId = order[(index + by + count) % count];
    const otherSeat = players.findIndex((p) => p.id === otherId);
    return { seat: otherSeat, player: players[otherSeat] };
  };
  const turn = (by: -1 | 1) => {
    const n = neighbour(by);
    const label = `${by < 0 ? tx.prev : tx.next}: ${plainName(n.player?.name ?? '')}`;
    return (
      <IconButton label={label} data-testid={by < 0 ? 'mind-prev-btn' : 'mind-next-btn'} onClick={() => go(by)} className={`!inline-flex gap-1 !px-1.5 ${by < 0 ? '' : 'flex-row-reverse'}`}>
        {by < 0 ? <ChevronLeft className="w-5 h-5" strokeWidth={2.5} aria-hidden /> : <ChevronRight className="w-5 h-5" strokeWidth={2.5} aria-hidden />}
        {n.player && <PlayerPortrait seat={n.seat} avatar={n.player} alive={n.player.isAlive} size={34} />}
      </IconButton>
    );
  };

  return (
    // above the result panel, like the chat drawer
    <div className="relative z-[55]">
      <Sheet
        title={tx.title}
        closeLabel={tx.close}
        onClose={onClose}
        motif={<ThoughtMark />}
        data-testid="mind-sheet"
        footer={
          count > 1 ? (
            <div className="flex items-center justify-between gap-2">
              {turn(-1)}
              <span data-testid="mind-count" className="text-caption font-bold tabular-nums text-fg-muted">{index + 1}/{count}</span>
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
          className="min-h-[46dvh] [@media(max-height:500px)]:min-h-0 space-y-3 motion-safe:animate-toast-in"
          onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={(e) => {
            const from = touch.current;
            touch.current = null;
            if (!from || count < 2) return;
            const dx = e.changedTouches[0].clientX - from.x;
            if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(e.changedTouches[0].clientY - from.y)) go(dx < 0 ? 1 : -1);
          }}
        >
          {/* who: the puppet, and the card it held */}
          <header className="flex items-center gap-3">
            <span className="relative shrink-0">
              <PlayerPortrait seat={seat} avatar={who} alive={who.isAlive} size={76} className="block [@media(max-height:500px)]:w-14 [@media(max-height:500px)]:h-14" />
              <RoleArt role={who.roleId} className="absolute -right-2 -bottom-1 w-8 aspect-[300/380] rounded-cut border-2 border-ink rotate-6 [@media(max-height:500px)]:w-6" />
            </span>
            <p className="min-w-0 flex-1 pl-1 leading-tight">
              <span className="block truncate font-title text-name" title={name}>
                <span className="mr-1.5 font-sans font-bold text-caption tabular-nums text-fg-muted">{seat + 1}</span>
                {name}
              </span>
              <span className={`block text-body font-bold ${FACTION_TONE[role.faction]}`}>{role.name[lang] || role.name.vi}</span>
            </p>
          </header>

          {chaptersOf(thoughts, id).map((ch) => (
            <section key={`${ch.k}${ch.day}`} className="space-y-2">
              <h3 className={`flex items-center gap-1.5 rounded-cut px-2 py-1 font-title text-body ${ch.k === 'night' ? 'bg-indigo-900 text-ivory' : 'border-b-4 border-double border-accent/70 text-accent'}`}>
                {ch.k === 'night' ? <Moon className="w-4 h-4 text-hoe" aria-hidden /> : <Sun className="w-4 h-4" aria-hidden />}
                {ch.k === 'night' ? tx.night : tx.day} {ch.day}
              </h3>
              {ch.items.map((t) => {
                const split = twoFaced(t, table);
                const vote = (t.when === 'vote' || t.when === 'revote') && t.aboutId ? targetName(t) : '';
                return (
                  <div key={t.at} data-testid="mind-moment" data-at={t.at} data-two-faced={split || undefined} className="space-y-1">
                    {vote && (
                      <p className="flex items-center gap-1 text-caption font-bold text-fg-muted">
                        {t.when === 'vote' ? tx.vote : tx.revote}
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden />
                        <span className={t.aboutId === meId ? 'rounded-cut bg-hoe px-1 text-ink' : 'text-fg'}>{vote}</span>
                      </p>
                    )}
                    {t.said && (
                      // out loud: shell paper with an ink line and a tail, on the left like the chat
                      <p className="relative mr-8 w-fit max-w-[85%] rounded-[14px] rounded-bl-none border-2 border-ink bg-ivory px-3 py-1.5 text-body leading-snug text-ink [overflow-wrap:anywhere] line-clamp-4">
                        <span className="sr-only">{name} {tx.said}: </span>
                        {withMe(t.said, me?.name ?? '')}
                      </p>
                    )}
                    {t.think && (
                      // kept to itself: a night-coloured cloud, slanted, on the right
                      <div className="flex items-center justify-end gap-1.5">
                        {split && (
                          <span data-testid="mind-two-faced" role="img" aria-label={tx.twoFaced} title={tx.twoFaced} className="shrink-0 grid place-items-center w-7 h-7 rounded-full border-2 border-ink bg-son text-ivory text-body font-bold -rotate-6 motion-safe:animate-stamp-in">
                            ≠
                          </span>
                        )}
                        <div className={`relative mt-1.5 mb-0.5 max-w-[85%] rounded-[20px] border-2 bg-indigo-900 px-3.5 py-2 text-ivory ${split ? 'border-son outline outline-2 outline-son' : 'border-ink'}`}>
                          <span aria-hidden className={`absolute -top-2 left-4 w-3 h-3 rounded-full border-2 bg-indigo-900 ${split ? 'border-son' : 'border-ink'}`} />
                          <span aria-hidden className="absolute -top-3.5 left-2.5 w-1.5 h-1.5 rounded-full bg-indigo-900" />
                          <p className="text-body italic leading-snug [overflow-wrap:anywhere] line-clamp-4">
                            <span className="sr-only">{name} {tx.thought}: </span>
                            {withMe(t.think, me?.name ?? '')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
