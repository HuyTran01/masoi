import { Trash2 } from 'lucide-react';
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
  return (
    <div data-testid="resume-match-banner" className="ui-panel flex items-center gap-2 p-2">
      <span className="flex-1 min-w-0 text-caption font-bold leading-snug">
        {m.resumeTitle(round, players.filter((p) => p.isAlive).length, players.length)}
      </span>
      <Button data-testid="resume-match-btn" onClick={handleResumeSavedMatch} className="!px-3 whitespace-nowrap">
        {m.resume}
      </Button>
      <IconButton label={m.forget} data-testid="dismiss-saved-match-btn" onClick={handleDismissSavedMatch}>
        <Trash2 className="w-5 h-5" strokeWidth={2.5} aria-hidden />
      </IconButton>
    </div>
  );
}
