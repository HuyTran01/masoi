import { Play, Trash2 } from 'lucide-react';
import type { Language, Player } from '../../types/game';
import { MENU_TEXT } from '../../utils/i18nMenu';
import { Button, IconButton } from '../ui/Button';

interface ResumeMatchBannerProps {
  lang: Language;
  round: number;
  players: Player[];
  handleResumeSavedMatch: () => void;
  handleDismissSavedMatch: () => void;
}

export function ResumeMatchBanner({ lang, round, players, handleResumeSavedMatch, handleDismissSavedMatch }: ResumeMatchBannerProps) {
  const m = MENU_TEXT[lang];
  // Short screens put the two side by side so the whole button column still fits.
  return (
    <div data-testid="resume-match-banner" className="flex flex-col gap-1.5 [@media(max-height:500px)]:flex-row">
      <div className="ui-panel flex items-center gap-2 pl-3 [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:min-w-0 [@media(max-height:500px)]:pl-2 [@media(max-height:500px)]:gap-0">
        <span className="flex-1 min-w-0 py-1 text-caption font-bold leading-snug">
          {m.resumeTitle(round, players.filter((p) => p.isAlive).length, players.length)}
        </span>
        <IconButton label={m.forget} data-testid="dismiss-saved-match-btn" onClick={handleDismissSavedMatch}>
          <Trash2 className="w-5 h-5" strokeWidth={2.5} aria-hidden />
        </IconButton>
      </div>
      <Button
        variant="primary"
        data-cta
        data-testid="resume-match-btn"
        onClick={handleResumeSavedMatch}
        className="w-full !min-h-[62px] sm:!min-h-[74px] [@media(max-height:500px)]:!min-h-[50px] [@media(max-height:500px)]:w-auto [@media(max-height:500px)]:!px-3 !text-name"
      >
        <Play className="w-6 h-6 shrink-0" strokeWidth={2.5} aria-hidden />
        {m.resume}
      </Button>
    </div>
  );
}
