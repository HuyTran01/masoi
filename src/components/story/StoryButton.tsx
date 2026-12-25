// The button on the result screen and the scroll it opens. Kept out of GameOverModal so that file stays small.
import React from 'react';
import { createPortal } from 'react-dom';
import { ScrollText } from 'lucide-react';
import confetti from 'canvas-confetti';
import type { MatchStory } from '../../game/matchStory';
import type { Language, Player } from '../../types/game';
import { lazyPanel } from '../lazyPanel';
import { Button } from '../ui/Button';

// Loaded only when asked for: the pictures and the picture maker stay out of the first load.
const MatchScroll = lazyPanel(() => import('./MatchScroll').then((m) => m.default));
// Comes by itself with the result: a tab left open across a deploy simply has no gift, no alarm over the cards.
const WordGift = React.lazy(() =>
  import('./WordGift').catch(() => ({ default: (() => null) as unknown as typeof import('./WordGift').default }))
);

/** The player's own red paper: the word the scholar gives this seat. Nothing without a story or a seat. */
export function GiftButton(props: { story?: MatchStory | null; players: Player[]; winner: string; seat: number; lang: Language }) {
  if (!props.story?.ch.length || !props.players[props.seat]) return null;
  return (
    <React.Suspense fallback={null}>
      <WordGift {...props} story={props.story} />
    </React.Suspense>
  );
}

/** `wide`: a full-width button of its own, for a screen with no roster to sit in. */
export function StoryButton({ story, players, winner, lang, wide, coveredId }: { story?: MatchStory | null; players: Player[]; winner: string; lang: Language; wide?: boolean; coveredId?: string }) {
  const [open, setOpen] = React.useState(false);
  const button = React.useRef<HTMLButtonElement | null>(null);
  // Nothing recorded (an older room): no button.
  if (!story?.ch.length) return null;
  return (
    <>
      {/* In the free middle of the roster's title line: a 32px plaque with a 44px touch area (::after). It may stick
          out 4px past that line, less than the gap to the cards. */}
      <Button
        data-testid="gameover-story-btn"
        onClick={(e) => {
          button.current = e.currentTarget;
          confetti.reset(); // no paper falling on the tale
          setOpen(true);
        }}
        variant={wide ? 'primary' : undefined}
        className={wide ? 'w-full' : '!h-8 !min-h-8 -my-1 !px-2 !py-0 !gap-1 !text-caption !leading-4 whitespace-nowrap after:absolute after:inset-x-0 after:-inset-y-1.5'}
      >
        <ScrollText className="w-4 h-4 shrink-0" aria-hidden />
        {lang === 'en' ? 'See the tale' : 'Xem truyện ván này'}
      </Button>
      {open &&
        createPortal(
          <React.Suspense fallback={null}>
            <MatchScroll
              story={story}
              players={players}
              winner={winner}
              coveredId={coveredId}
              lang={lang}
              onClose={() => {
                setOpen(false);
                requestAnimationFrame(() => button.current?.focus());
              }}
            />
          </React.Suspense>,
          document.body,
        )}
    </>
  );
}
