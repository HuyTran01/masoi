// "Ông đồ cho chữ": the small red paper on the result screen and the sheet it opens. Loaded on demand.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send, X } from 'lucide-react';
import { dealtRoles, type MatchStory } from '../../game/matchStory';
import { useBack } from '../../hooks/useBack';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import type { Language, Player } from '../../types/game';
import splash from '../../styles/fonts/Splash-400-words.woff2?url';
import { SON } from '../art/kit.ts';
import { Button } from '../ui/Button';
import { deliverPng, fontFaces, svgToPng } from './exportPng';
import { giftFor, type Gift } from './giftWord';
import { BODY_FONT, type StoryPerson } from './puppet';
import { BrushWord, layoutWord, PRINT_H, PRINT_W, WordPrint, WORD_FONT, type Measure } from './WordPrint';

const TEXT = {
  vi: { button: 'Tờ chữ của bạn', title: 'Ông đồ cho chữ', send: 'Gửi bạn bè', close: 'Đóng', saved: 'Đã lưu ảnh.', again: 'Ảnh đã xong, bấm lần nữa để gửi.', failed: 'Không vẽ được ảnh, thử lại.' },
  en: { button: 'Your word', title: 'A word from the scholar', send: 'Send to friends', close: 'Close', saved: 'Picture saved.', again: 'The picture is ready, tap again to send it.', failed: 'Could not make the picture, try again.' },
} as const;

const CSS = `
@font-face{font-family:'Splash';font-display:block;src:url(${splash}) format('woff2')}
.gift-sheet svg{display:block;width:100%;height:100%;filter:drop-shadow(0 6px 0 rgb(0 0 0 / .35))}
.gift-sheet{animation:gift-drop .35s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes gift-drop{from{opacity:0;transform:translateY(-24px) rotate(-2deg)}to{opacity:1;transform:none}}
/* One shake once the result board has stopped: the only sign that the little paper opens. Not while the board is held back. */
.gift-nudge{animation:gift-nudge .7s ease-in-out 1.2s 1}
.invisible .gift-nudge{animation:none}
@keyframes gift-nudge{20%{transform:rotate(-10deg)}45%{transform:rotate(8deg)}70%{transform:rotate(-4deg)}}
@media (prefers-reduced-motion:reduce){.gift-sheet,.gift-nudge{animation:none}}
`;

const SITE = 'ma-soi-3d.ma-soi.workers.dev';
/** The address printed on the sheet: the one the player is on, or the public one from a dev machine. */
const site = () => (/^(localhost|127\.|\[::1\])/.test(location.hostname) ? SITE : location.host);

const canvasMeasure = (): Measure => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  return (text, size, font, weight = 400) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = 'center';
    const m = ctx.measureText(text);
    return { width: m.width, left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent };
  };
};

export default function WordGift({ story, players, winner, seat, lang }: { story: MatchStory; players: Player[]; winner: string; seat: number; lang: Language }) {
  const tx = TEXT[lang === 'en' ? 'en' : 'vi'];
  const gift = useMemo(() => giftFor(story, players, winner, seat, lang), [story, players, winner, seat, lang]);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const measure = useMeasure(gift);
  if (!gift) return null;
  const mini = measure && layoutWord(gift.word, measure);
  const person: StoryPerson = { name: gift.name, roleName: gift.role, hat: players[seat].hat, cloakColor: players[seat].cloakColor, beard: dealtRoles(story, players)[seat] === 'elder' };
  return (
    <>
      <style>{CSS}</style>
      {/* A strip of red paper with the word on it: 32 px tall with a 44 px touch area, like the button beside it. */}
      <button
        ref={button}
        type="button"
        data-testid="gift-word-btn"
        data-word={gift.key}
        aria-label={`${tx.button}: ${gift.word}`}
        onClick={() => setOpen(true)}
        className="gift-nudge relative shrink-0 min-w-11 h-8 -my-1 px-1 rounded-cut border-2 border-ink cursor-pointer text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-hoe after:absolute after:inset-x-0 after:-inset-y-1.5"
        style={{ background: SON }}
      >
        {mini && (
          <svg aria-hidden className="block mx-auto" height={26} width={(26 * (mini.left + mini.right)) / (mini.up + mini.down)} viewBox={`0 0 ${mini.left + mini.right} ${mini.up + mini.down}`}>
            <BrushWord word={gift.word} measure={measure!} x={0} y={0} w={mini.left + mini.right} h={mini.up + mini.down} />
          </svg>
        )}
      </button>
      {open &&
        createPortal(
          <Sheet
            measure={measure}
            gift={gift}
            person={person}
            seat={seat}
            lang={lang}
            onClose={() => {
              setOpen(false);
              requestAnimationFrame(() => button.current?.focus());
            }}
          />,
          document.body,
        )}
    </>
  );
}

/** Undefined until the fonts are in: the word and the lines are set by their real shapes. */
function useMeasure(gift: Gift | null): Measure | undefined {
  const [measure, setMeasure] = useState<Measure | undefined>();
  useEffect(() => {
    if (!gift) return;
    let live = true;
    const done = () => live && setMeasure(() => canvasMeasure());
    Promise.all([document.fonts.load(`40px ${WORD_FONT}`, gift.word.normalize('NFD') + 'ıơư'), document.fonts.load(`40px 'Protest Strike'`, gift.name), document.fonts.load(`600 20px ${BODY_FONT}`, gift.line)]).then(done, done);
    return () => {
      live = false;
    };
  }, [gift]);
  return measure;
}

function Sheet({ gift, person, seat, lang, measure, onClose }: { gift: Gift; person: StoryPerson; seat: number; lang: Language; measure?: Measure; onClose: () => void }) {
  const tx = TEXT[lang === 'en' ? 'en' : 'vi'];
  const dialog = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const png = useRef<Promise<Blob> | null>(null);
  const [status, setStatus] = useState<'idle' | 'again' | 'saved' | 'failed'>('idle');
  useFocusTrap(true, dialog);
  useBack(true, onClose);

  const draw = () =>
    (png.current ??= (async () => {
      const svg = paper.current!.querySelector('svg')!.cloneNode(true) as SVGSVGElement;
      svg.setAttribute('width', String(PRINT_W * 2.7));
      svg.setAttribute('height', String(PRINT_H * 2.7));
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent = await fontFaces([['Splash', 400, splash, 'U+0000-10FFFF']]);
      svg.prepend(style);
      return svgToPng(new XMLSerializer().serializeToString(svg), PRINT_W * 2.7, PRINT_H * 2.7);
    })().catch((e) => {
      png.current = null;
      throw e;
    }));

  // Drawn ahead, so the tap on "send" is still fresh when the share sheet is asked for.
  useEffect(() => {
    if (measure) void draw().catch(() => undefined);
  }, [measure]);

  const send = async () => {
    try {
      // The address again as text: the one inside the picture cannot be tapped.
      const how = await deliverPng(await draw(), tx.title, `${tx.title} · Ma Sói 3D https://${site()}`);
      setStatus(how === 'again' || how === 'saved' ? how : 'idle');
    } catch (e) {
      console.error('gift picture failed', e);
      setStatus('failed');
    }
  };

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={tx.title}
      data-testid="gift-sheet"
      tabIndex={-1}
      onKeyDown={(e) => {
        // The game's own shortcuts must not act behind the sheet.
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      className="fixed inset-0 z-[60] flex flex-col landscape:flex-row items-center justify-center gap-3 bg-ink/95 pointer-events-auto p-3 landscape:p-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {/* The sheet takes the height (or width) left over and keeps its 4:5 shape; sideways, the buttons stay beside it. */}
      <div className="flex-1 min-h-0 min-w-0 self-stretch landscape:flex-none landscape:aspect-[4/5] [container-type:size] grid place-items-center">
        <div ref={paper} className="gift-sheet" style={{ width: `min(100cqw, ${(100 * PRINT_W) / PRINT_H}cqh)`, aspectRatio: `${PRINT_W} / ${PRINT_H}` }}>
          <WordPrint gift={gift} person={person} seat={seat} english={lang === 'en'} site={site()} measure={measure} />
        </div>
      </div>
      <div className="shrink-0 flex landscape:flex-col items-center gap-3">
        <Button variant="primary" data-testid="gift-send-btn" onClick={() => void send()} className="!min-h-11 whitespace-nowrap">
          <Send className="w-4 h-4" aria-hidden />
          {tx.send}
        </Button>
        <Button data-testid="gift-close-btn" aria-label={tx.close} title={tx.close} onClick={onClose} className="!min-h-11 !min-w-11 !px-0">
          <X className="w-5 h-5" aria-hidden />
        </Button>
      </div>
      {/* Over the top edge, so the buttons do not move when it speaks. */}
      <p role="status" className={status === 'idle' ? 'sr-only' : 'absolute inset-x-0 top-[max(0.25rem,env(safe-area-inset-top))] mx-auto w-fit max-w-[90%] px-2 py-1 rounded-cut bg-surface text-fg text-caption text-center'}>
        {status === 'again' ? tx.again : status === 'saved' ? tx.saved : status === 'failed' ? tx.failed : ''}
      </p>
    </div>
  );
}
