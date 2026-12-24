import React from 'react';
import { Language, NightDeathCinematicState } from '../types/game';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { Button } from './ui/Button';
import { BITE } from './village3d/deathTimeline';

interface NightDeathCinematicOverlayProps {
  cinematic: NightDeathCinematicState;
  lang: Language;
  onContinue: () => void;
}

const TEXT = {
  vi: {
    title: 'Bạn đã chết',
    prey: (name: string) => `${name} đã gục ngã`,
    unknown: 'Màn đêm đã lấy mạng bạn.',
    next: 'Hồn ma xem được mọi vai và trò chuyện riêng với người đã chết.',
    ghost: 'Thành hồn ma',
    cont: 'Tiếp tục',
  },
  en: {
    title: 'You are dead',
    prey: (name: string) => `${name} has fallen`,
    unknown: 'The night took your life.',
    next: 'Ghosts see every role and have a private chat with the dead.',
    ghost: 'Rise as a ghost',
    cont: 'Continue',
  },
} as const;

/** Two ink bands over the 3D death film: who fell, why (only what the data allows), and what a ghost can still do. */
export const NightDeathCinematicOverlay: React.FC<NightDeathCinematicOverlayProps> = ({ cinematic, lang, onContinue }) => {
  const t = TEXT[lang] || TEXT.en;
  const isWolfKillFilm = cinematic.mode === 'wolf_kill';
  const title = isWolfKillFilm ? t.prey(cinematic.victimName) : t.title;
  // Victim films carry "what happened\nculprit: name" (only what the viewer may know).
  const [what, who] = (cinematic.reasonText || (isWolfKillFilm ? '' : t.unknown)).replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '').split('\n');

  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(true, dialogRef, { yieldToTyping: true });

  // The bite film ends by itself once the wolf has gone (the 3D stage says when; 2D keeps the button).
  React.useEffect(() => {
    if (!isWolfKillFilm) return;
    window.addEventListener('village:film-end', onContinue);
    return () => window.removeEventListener('village:film-end', onContinue);
  }, [isWolfKillFilm, onContinue]);
  // The name comes after the claw lands.
  const isBite = cinematic.causeType === 'werewolf' && Boolean(document.querySelector('canvas[data-engine]'));
  const afterClaw = isBite ? { animation: `film-name 0.15s ${BITE.title}s both` } : undefined;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="night-death-cinematic-overlay"
      data-cinematic-mode={isWolfKillFilm ? 'wolf_kill' : 'victim_death'}
      data-death-cause={cinematic.causeType}
      data-phase="night"
      // Above the match drawers (z-[55]): this film waits for its button, so it must never sit under a chat.
      className="fixed inset-0 z-[58] pointer-events-auto flex flex-col justify-between overflow-y-auto text-fg"
    >
      <div className="shrink-0 bg-bg border-b-4 border-ink px-4 py-3 [@media(max-height:500px)]:py-1 pt-[max(0.75rem,env(safe-area-inset-top))] text-center">
        <h2
          style={afterClaw}
          className="font-title text-title leading-[1.15] [@media(max-height:500px)]:text-name">{title}</h2>
      </div>

      <div className="shrink-0 bg-bg border-t-4 border-ink px-4 pt-3 [@media(max-height:500px)]:pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-xl flex flex-col items-center gap-1.5 [@media(max-height:500px)]:gap-1 text-center">
          {what && <p style={afterClaw} className="text-[0.9375rem] leading-snug text-balance">{what}</p>}
          {who && (
            <p data-testid="ghost-death-cause-reveal" className="text-[0.875rem] font-bold text-accent">
              {who}
            </p>
          )}
          {!isWolfKillFilm && <p className="text-caption text-fg-muted text-balance">{t.next}</p>}
          <Button
            variant="primary"
            data-testid="night-death-continue-btn"
            onClick={onContinue}
            className="mt-2.5 w-full max-w-[20rem] [@media(max-height:500px)]:!min-h-11"
          >
            {isWolfKillFilm ? t.cont : t.ghost}
          </Button>
        </div>
      </div>
    </div>
  );
};
