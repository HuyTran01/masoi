import { Mic } from 'lucide-react';
import { HUD } from '../../utils/i18nHud';
import type { Language } from '../../types/game';
import { IconButton } from '../ui/Button';

/**
 * Shown while the mic is open and the dock's own mic is covered (blindfold, announcement, film, result, modal).
 * One tap mutes. Deliberately plain: nothing on it hints at which voice channel is live.
 */
export function MicLiveButton({ lang, onMute }: { lang: Language; onMute: () => void }) {
  return (
    <IconButton
      label={HUD[lang].micOff}
      data-testid="hud-mic-live-btn"
      aria-pressed
      onClick={onMute}
      className="fixed left-2 top-[66px] z-[70] !w-11 !h-11 !min-w-[44px] !min-h-[44px] !p-0 pointer-events-auto mt-[env(safe-area-inset-top)]"
    >
      <Mic className="w-6 h-6 motion-safe:animate-pulse" strokeWidth={2.5} aria-hidden />
    </IconButton>
  );
}
