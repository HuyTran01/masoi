// The story scroll: opened from the result screen, loaded on demand.
import React, { useMemo, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { buildScroll, dealtRoles, type MatchStory } from '../../game/matchStory';
import { ROLES } from '../../game/roles';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useBack } from '../../hooks/useBack';
import type { Language, Player } from '../../types/game';
import { Button } from '../ui/Button';
import { StoryArt } from './StoryArt';
import { deliverPng, renderStoryPng } from './exportPng';

const TEXT = {
  vi: { title: 'Truyện ván này', save: 'Lưu tranh', drawing: 'Đang vẽ…', close: 'Đóng cuộn tranh', again: 'Tranh đã xong, bấm lần nữa để gửi.', saved: 'Đã lưu ảnh.', failed: 'Không vẽ được ảnh, thử lại.', awards: 'Bảng vàng', scroll: 'Các bức tranh, dùng phím mũi tên để cuộn' },
  en: { title: 'The tale of this match', save: 'Save picture', drawing: 'Printing…', close: 'Close the scroll', again: 'The picture is ready, tap again to send it.', saved: 'Picture saved.', failed: 'Could not make the picture, try again.', awards: 'Honours', scroll: 'The prints, use the arrow keys to scroll' },
} as const;

const CSS = `
.story-track{flex:1;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;animation:story-unroll-y .6s cubic-bezier(.3,0,.1,1) both}
.story-track{-webkit-mask-image:linear-gradient(to bottom,#000 calc(100% - 2rem),transparent);mask-image:linear-gradient(to bottom,#000 calc(100% - 2rem),transparent)}
.story-paper{display:flex;flex-direction:column;gap:1rem;padding:1rem .75rem 2.5rem}
.story-panel{display:flex;flex-direction:column;width:100%;max-width:34rem;margin:0 auto}
@keyframes story-unroll-y{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0)}}
@keyframes story-unroll-x{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
@media (orientation:landscape){
  .story-track{overflow-x:auto;overflow-y:hidden;cursor:grab;user-select:none;animation-name:story-unroll-x;-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 3rem),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 3rem),transparent)}
  .story-paper{flex-direction:row;width:max-content;height:100%;padding:.75rem 3.5rem .75rem 1.25rem}
  .story-panel{flex:none;width:clamp(17rem,calc((100dvh - 15rem) * 4 / 3),72vw);max-width:none;margin:0;min-height:0}
  .story-panel[data-tall]{width:clamp(17rem,calc(100dvh - 14rem),72vw)}
  .story-caption{flex:1;min-height:0;overflow-y:auto}
}
/* A phone on its side: the print takes the height, its words stand beside it. */
@media (orientation:landscape) and (max-height:500px){
  .story-panel{flex-direction:row;gap:.75rem;width:auto}
  .story-art{width:calc((100dvh - 6rem) * 4 / 3);flex:none}
  .story-panel[data-tall]{width:auto}
  .story-panel[data-tall] .story-art{width:calc(100dvh - 6rem)}
  .story-caption{width:17rem;flex:none;padding-top:0}
  .story-verse{font-size:.875rem}
  .story-panel[data-testid="story-awards"]{flex-direction:column;width:16rem;overflow-y:auto}
}
@media (prefers-reduced-motion:reduce){.story-track{animation:none}}
`;

export default function MatchScroll({ story, players, winner, lang, coveredId, onClose }: { story: MatchStory; players: Player[]; winner: string; lang: Language; coveredId?: string; onClose: () => void }) {
  const tx = TEXT[lang === 'en' ? 'en' : 'vi'];
  const dialogRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const png = useRef<Promise<Blob> | null>(null);
  const [status, setStatus] = useState<'idle' | 'drawing' | 'again' | 'saved' | 'failed'>('idle');
  useFocusTrap(true, dialogRef);
  useBack(true, onClose);

  const scroll = useMemo(() => buildScroll(story, players, winner, lang, players.findIndex((p) => p.id === coveredId)), [story, players, winner, lang, coveredId]);
  const dealt = useMemo(() => dealtRoles(story, players), [story, players]);
  const people = useMemo(() => players.map((p, i) => ({ name: p.name, hat: p.hat, cloakColor: p.cloakColor, alive: p.isAlive, roleName: ROLES[dealt[i]].name[lang], beard: dealt[i] === 'elder' })), [players, lang, dealt]);

  const save = async () => {
    if (status === 'drawing') return;
    setStatus('drawing');
    try {
      png.current ??= renderStoryPng(dialogRef.current!, { pages: scroll.pages, awards: scroll.awards, lang, winnerLine: scroll.pages.at(-1)!.lines[0] });
      const how = await deliverPng(await png.current, tx.title);
      setStatus(how === 'again' || how === 'saved' ? how : 'idle');
    } catch (e) {
      console.error('story picture failed', e);
      png.current = null;
      setStatus('failed');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // The game's own shortcuts must not act behind the scroll.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const track = trackRef.current;
    if (!step || !track) return;
    e.preventDefault();
    const panel = track.querySelector<HTMLElement>('.story-panel');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({ left: step * ((panel?.offsetWidth ?? 300) + 16), top: step * track.clientHeight * 0.75, behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={tx.title}
      data-testid="story-scroll"
      // A click on the paper must keep focus inside, or Escape would go to the game.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[60] flex flex-col bg-wood pointer-events-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      <style>{CSS}</style>
      <header className="shrink-0 flex items-center gap-2 px-3 py-2 text-ivory">
        {/* Two lines before a cut: the English title is longer than a phone's header has room for. */}
        <h2 className="flex-1 min-w-0 line-clamp-2 font-title text-lead sm:text-name leading-tight">{tx.title}</h2>
        {/* Never `disabled`: a disabled button drops focus to the page, and Escape would miss the scroll. */}
        <Button variant="primary" data-testid="story-save-btn" onClick={() => void save()} aria-busy={status === 'drawing'} className="!min-h-11 whitespace-nowrap">
          <Download className="w-4 h-4" aria-hidden />
          {status === 'drawing' ? tx.drawing : tx.save}
        </Button>
        <Button data-testid="story-close-btn" aria-label={tx.close} title={tx.close} onClick={onClose} className="!min-h-11 !min-w-11 !px-0">
          <X className="w-5 h-5" aria-hidden />
        </Button>
      </header>
      <p role="status" className={`shrink-0 px-3 text-caption text-ivory ${status === 'idle' || status === 'drawing' ? 'sr-only' : 'pb-1'}`}>
        {status === 'again' ? tx.again : status === 'saved' ? tx.saved : status === 'failed' ? tx.failed : ''}
      </p>
      {/* The two wooden rods the paper is rolled on. */}
      <div aria-hidden className="shrink-0 h-3 mx-2 rounded-cut border-2 border-ink bg-hoe-lo landscape:hidden" />
      <div className="flex-1 min-h-0 flex px-2 pb-2 landscape:pb-3">
        <div aria-hidden className="hidden landscape:block shrink-0 w-3 -my-1 rounded-cut border-2 border-ink bg-hoe-lo" />
        <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-paper text-ink border-y-4 border-ink">
          <div
            ref={trackRef}
            className="story-track"
            tabIndex={0}
            role="group"
            aria-label={tx.scroll}
            data-testid="story-track"
            onPointerDown={(e) => {
              if (e.pointerType !== 'mouse' || e.button !== 0) return;
              drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (drag.current) e.currentTarget.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onWheel={(e) => {
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && window.matchMedia('(orientation: landscape)').matches && !(e.target as HTMLElement).closest('.story-caption')) e.currentTarget.scrollLeft += e.deltaY;
            }}
          >
            <ol className="story-paper">
              {scroll.pages.map((page) => (
                <li key={page.key} className="story-panel" data-testid="story-panel" data-tall={page.extras ? '' : undefined}>
                  <div className="story-art">
                    <StoryArt art={page.art} extras={page.extras} seats={page.seats} people={people} lang={lang} title={page.title} label={`${page.title}. ${page.alt ?? page.lines.join(' ')}`} />
                  </div>
                  <div className="story-caption pt-2 space-y-1">
                    {page.lines.map((line, i) => (
                      <p key={i} className="text-balance text-body font-bold leading-snug [overflow-wrap:anywhere]">{line.replace(/(\d\.?) /g, '$1\u00a0')}</p>
                    ))}
                    {page.verse && (
                      <p className="story-verse pt-1 text-center text-lead font-semibold leading-relaxed text-son-lo">
                        {page.verse[0]}
                        <br />
                        {page.verse[1]}
                      </p>
                    )}
                  </div>
                </li>
              ))}
              {scroll.awards.length > 0 && (
                <li className="story-panel justify-center text-center" data-testid="story-awards">
                  <h3 className="font-title text-title text-son">{tx.awards}</h3>
                  <ul className="space-y-3 pt-3">
                    {scroll.awards.map((a) => (
                      <li key={a.title} className="border-4 border-double border-ink rounded-cut bg-ivory p-3">
                        <b className="block font-title text-name text-hoe-lo">{a.title}</b>
                        <span className="text-body font-semibold [overflow-wrap:anywhere]">{a.text}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              )}
            </ol>
          </div>
        </div>
        <div aria-hidden className="hidden landscape:block shrink-0 w-3 -my-1 rounded-cut border-2 border-ink bg-hoe-lo" />
      </div>
      <div aria-hidden className="shrink-0 h-3 mx-2 mb-2 rounded-cut border-2 border-ink bg-hoe-lo landscape:hidden" />
    </div>
  );
}
